const assert = require('node:assert/strict');
const {
  start, series, backup, readDatabase, selectLanguage, selectFile, message, download,
} = require('./helpers.cjs');

const local = series('Local');
const incoming = series('Peña');

async function localFilename(page, origin) {
  await start(page, origin, [local]);
  for (const [utc, name] of [
    ['2026-12-31T23:05:09.123Z', 'seribookmark-2027-01-01T00-05-09.json'],
    ['2026-07-28T22:15:00.000Z', 'seribookmark-2026-07-29T00-15-00.json'],
  ]) {
    await page.clock.setFixedTime(new Date(utc));
    const pending = page.waitForEvent('download');
    const copy = await download(page);
    assert.equal((await pending).suggestedFilename(), name);
    assert.equal(copy.exportedAt, utc);
    assert.deepEqual(copy.series, [local]);
  }
}

async function menu(page, origin) {
  const entry = series('Local', { notes: 'Nota de prueba' });
  await start(page, origin, [entry]);
  const toggle = page.locator('#backup-toggle');
  await page.locator('#desktop-backups details[open]').waitFor();
  await page.setViewportSize({ width: 750, height: 800 });
  await page.locator('#mobile-tools details:not([open])').waitFor();
  await toggle.click();
  await page.locator('#import-backup').press('Escape');
  assert.equal(await page.locator('#import-backup').isVisible(), false);
  assert.equal(await toggle.evaluate(node => node === document.activeElement), true);
  await toggle.click();
  await page.locator('#search').click();
  assert.equal(await page.locator('#export-backup').isVisible(), false);
  await toggle.click();
  assert.deepEqual((await download(page)).series, [entry]);
  await message(page, /^Descarga de la copia iniciada\. El archivo incluye tus notas y no está cifrado\. Guárdalo en un lugar seguro\.$/);
  assert.equal(await toggle.evaluate(node => node === document.activeElement), true);
  await page.setViewportSize({ width: 751, height: 390 });
  await page.locator('#desktop-backups details[open]').waitFor();
  await selectLanguage(page, 'en');
  assert.deepEqual((await download(page)).series, [entry]);
  await message(page, /^Backup download started\. The file includes your notes and is not encrypted\. Keep it in a safe place\.$/);
  const notice = await page.locator('#announcement:focus').boundingBox();
  assert.ok(notice.y >= 0 && notice.y + notice.height <= page.viewportSize().height);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#return-backups:focus').count(), 1);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#backup-toggle:focus').count(), 1);
}

function dialog(action) {
  return async (page, origin) => {
    await start(page, origin, [local]);
    const before = await readDatabase(page);
    const other = await page.context().newPage();
    await start(other, origin);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.locator('#backup-toggle').click();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#' + action + '-backup').click();
    const importing = action === 'import';
    const copy = backup(importing ? [incoming] : [incoming, local]);
    await (await chooser).setFiles({
      name: 'control.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copy)),
    });
    const prompt = page.locator('#' + action + '-description');
    await prompt.waitFor();
    assert.equal(await page.locator('#' + action + '-dialog [value=cancel]:focus').count(), 1);
    assert.equal(await page.locator('#backup-menu[open]').count(), 0);
    if (importing) await page.locator('#complete-fields').check();
    for (const lang of ['en', 'es']) {
      await selectLanguage(other, lang);
      await page.locator('html[lang=' + lang + ']').waitFor();
      const expected = importing
        ? { es: 'El archivo contiene 1 serie. Se añadirán las que falten en tu biblioteca.',
            en: 'The file contains 1 series. Only missing series will be added to your library.' }
        : { es: 'La copia contiene 2 series.', en: 'The backup contains 2 series.' };
      assert.equal(await prompt.innerText(), expected[lang]);
    }
    if (importing) assert.equal(await page.locator('#complete-fields').isChecked(), true);
    await page.keyboard.press('Escape');
    await message(page, importing ? /^Importación cancelada\.$/ : /^Restauración cancelada\.$/);
    assert.equal(await page.locator('#backup-toggle:focus').count(), 1);

    await selectFile(page, action, copy);
    await prompt.waitFor();
    if (importing) assert.equal(await page.locator('#complete-fields').isChecked(), false);
    await page.evaluate(() => { location.hash = 'new'; });
    await page.locator('#editor-heading').waitFor();
    await page.locator('#export-backup:enabled').waitFor({ state: 'attached' });
    assert.equal(await page.locator('dialog[open], #announcement:visible').count(), 0);
    assert.deepEqual(await readDatabase(page), before);
  };
}

function pendingRead(action, encoding) {
  return async (page, origin) => {
    await start(page, origin, [local]);
    const before = await readDatabase(page);
    // Delay the read until the editor is visible regardless of machine speed.
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        await new Promise(resolve => { window.resumeRead = resolve; });
        return read.call(this);
      };
      window.writes = 0;
      const transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) {
        if (args[1] === 'readwrite') window.writes++;
        return transaction.apply(this, args);
      };
    });
    await selectFile(page, action, backup([incoming]), encoding);
    await page.waitForFunction(() => !!window.resumeRead);
    assert.equal(await page.locator('#backup-menu button:disabled').count(), 3);
    await page.locator('#add-series').click();
    await page.locator('#editor-heading').waitFor();
    await page.evaluate(() => window.resumeRead());
    await page.locator('#export-backup:enabled').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#backup-menu button:enabled').count(), 3);
    assert.equal(await page.locator('dialog[open], #announcement:visible').count(), 0);
    assert.equal(await page.evaluate(() => window.writes), 0);
    assert.deepEqual(await readDatabase(page), before);
  };
}

module.exports = [
  ['CC-007 · Local filename and UTC contents in winter and summer', localFilename, { timezoneId: 'Europe/Madrid' }],
  ['Backup menu, focus and download', menu],
  ...['import', 'restore'].flatMap(action => [
    [action + ' · dialog, language, cancellation and view change', dialog(action)],
    [action + ' · leave while reading a valid backup', pendingRead(action, 'utf8')],
    [action + ' · leave while reading a corrupted backup', pendingRead(action, 'latin1')],
  ]),
];
