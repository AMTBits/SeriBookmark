const assert = require('node:assert/strict');
const {
  start, series, backup, readDatabase, save, selectLanguage, selectFile, confirm, message, download,
} = require('../integrity/helpers.cjs');

async function create(page, origin, title) {
  await start(page, origin);
  await page.click('#add-series');
  await page.fill('[name=title]', title);
}

async function limits(page, origin) {
  await create(page, origin, 'Control');
  await page.click('#add-service');
  await page.selectOption('[name=provider]', 'netflix');
  await page.selectOption('[name=seasonMode]', 'range');
  for (const name of ['season', 'episode', 'seasonFrom', 'seasonTo']) {
    const input = page.locator('[name=' + name + ']');
    const max = name === 'episode' ? '99999' : '999';
    await input.pressSequentially(max + '7');
    assert.equal(await input.inputValue(), max);
    assert.equal(await input.getAttribute('inputmode'), 'numeric');
    await input.selectText();
    await input.pressSequentially('a-+e., 1');
    assert.equal(await input.inputValue(), '1');
    // Simulate paste without accessing the system clipboard.
    const allowed = value => input.evaluate((el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      return el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, value);
    assert.equal(await allowed(max), false, 'Do not truncate when pasting after 1');
    await input.selectText();
    for (const text of ['-2', '1e2', '3.5', '12a', max + '0']) assert.equal(await allowed(text), false);
    assert.equal(await input.inputValue(), '1');
    assert.equal(await allowed(max), true);
    await page.keyboard.insertText(max);
    assert.equal(await input.inputValue(), max);
  }
  await save(page);
  const [record] = (await readDatabase(page)).records;
  assert.deepEqual([record.season, record.episode, record.services[0].seasonFrom, record.services[0].seasonTo],
    [999, 99999, 999, 999]);
}

async function examples(page, origin) {
  await create(page, origin, 'House Hunters');
  await page.fill('[name=season]', '243');
  await page.click('#add-service');
  await page.selectOption('[name=provider]', 'filmin');
  await page.selectOption('[name=seasonMode]', 'range');
  await page.fill('[name=seasonFrom]', '0');
  await page.fill('[name=seasonTo]', '243');
  await save(page);
  for (const [title, episode] of [['General Hospital', '15000'], ['One Piece', '1000']]) {
    await page.click('#detail-back');
    await page.click('#add-series');
    await page.fill('[name=title]', title);
    await page.fill('[name=episode]', episode);
    await save(page);
  }
  const rows = (await readDatabase(page)).records;
  assert.deepEqual(rows.map(row => [row.season, row.episode]), [[243, null], [null, 15000], [null, 1000]]);
  assert.deepEqual([rows[0].services[0].seasonFrom, rows[0].services[0].seasonTo], [0, 243]);
}

async function mini(page, origin) {
  await page.setViewportSize({ width: 390, height: 700 });
  await create(page, origin, 'Mini');
  await page.check('[name=isMiniseries]');
  const episode = page.locator('[name=episode]');
  await episode.fill('0');
  await page.locator('[data-save-series]:visible').last().click();
  await page.locator('#form-error').filter({ hasText: /episodio.*99999/i }).waitFor();
  assert.equal(await episode.getAttribute('aria-invalid'), 'true');
  await selectLanguage(page, 'en');
  assert.match(await page.innerText('#form-error'), /episode.*99999/i);
  await episode.fill('15000');
  await save(page);
  const [row] = (await readDatabase(page)).records;
  assert.deepEqual([row.season, row.episode], [null, 15000]);
}

async function legacy(page, origin) {
  const services = [{ provider: 'netflix', customName: '', use: 'available', allSeasons: false,
    seasonFrom: 1000, seasonTo: 1234 }];
  const old = series('Anterior', { season: 1234, episode: 123456789012345, services });
  await start(page, origin);
  await selectFile(page, 'import', backup([old]));
  await confirm(page, 'import');
  await message(page, /1/);
  await page.click('.series-card');
  await page.click('#edit-series');
  await page.fill('[name=title]', 'Renombrada');
  await save(page);
  await page.click('#detail-back');
  assert.deepEqual((await download(page)).series, [{ ...old, title: 'Renombrada' }]);
  await page.click('.series-card');
  await page.click('#edit-series');
  for (const name of ['season', 'episode', 'seasonFrom', 'seasonTo']) {
    await page.fill('[name=' + name + ']', '12');
  }
  await save(page);
  const [updated] = (await readDatabase(page)).records;
  assert.deepEqual([updated.season, updated.episode, updated.services[0].seasonFrom, updated.services[0].seasonTo],
    [12, 12, 12, 12]);
}

module.exports = [
  ['Progress · limits, keyboard, selection and paste across four fields', limits],
  ['Progress · season 243, episodes 15000 and 1000 and specials', examples],
  ['Progress · minimum episode, translated warning and miniseries', mini],
  ['Progress · import, edit and export legacy values without truncation', legacy],
];
