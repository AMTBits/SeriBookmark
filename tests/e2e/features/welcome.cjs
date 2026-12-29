const assert = require('node:assert/strict');
const {
  start, library, selectLanguage, save, backup, series, confirm, message, readDatabase,
} = require('../integrity/helpers.cjs');

async function checkWelcome(page, lang) {
  await page.locator('#empty-library').waitFor();
  assert.equal(await page.locator('h1:visible').count(), 1);
  assert.equal(await page.innerText('#library-heading'),
    lang === 'es' ? 'Crea tu biblioteca de series' : 'Build your series library');
  assert.equal(await page.locator('.sidebar:visible, .toolbar:visible, .app-bar #add-series:visible, #no-matches:visible').count(), 0);
  assert.deepEqual(await page.locator('.welcome-actions .btn').allInnerTexts(),
    lang === 'es' ? ['Añadir serie', 'Importar series'] : ['Add series', 'Import series']);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
}

async function addAndDelete(page, app) {
  await start(page, app);
  await checkWelcome(page, 'es');
  await page.locator('#add-series').press('Enter');
  await page.locator('[data-cancel-edit]:visible').first().click();
  await checkWelcome(page, 'es');
  await page.locator('#library-heading:focus').waitFor();
  await page.locator('#add-series').click();
  await page.fill('[name=title]', 'Serie de control');
  await save(page);
  await page.locator('#detail-back').click();
  await library(page);
  await page.locator('.app-bar #add-series').waitFor();
  await page.fill('#search', 'Ausente');
  await page.locator('#no-matches').waitFor();
  assert.equal(await page.innerText('#no-matches'), 'Ninguna serie coincide con la búsqueda o el filtro.');
  assert.equal(await page.isVisible('#empty-library'), false);
  await page.fill('#search', 'control');
  await page.locator('.series-card').click();
  await page.locator('#delete-series').click();
  await page.locator('#delete-dialog [value=delete]').click();
  await page.locator('#empty-message').waitFor();
  assert.equal(await page.innerText('#empty-message'), 'Todavía no tienes series. Usa «Añadir serie» para registrar la primera.');
  assert.equal(await page.isVisible('#empty-library'), false);
  assert.equal(await page.isVisible('#no-matches'), false);
  for (const selector of ['.app-bar #add-series', '#search', '#open-filters', '#export-backup']) {
    assert.ok(await page.isVisible(selector), selector);
  }
  await page.locator('#add-series').click();
  await page.fill('[name=title]', 'Otra');
  await save(page);
  await page.locator('#detail-back').click();
  await page.locator('.series-card').waitFor();
  assert.equal(await page.inputValue('#search'), '');
}

function importSeries(width, lang) {
  return async (page, app) => {
    await page.setViewportSize({ width, height: 844 });
    await start(page, app);
    await selectLanguage(page, lang);
    await checkWelcome(page, lang);
    const pick = async copy => {
      const chooser = page.waitForEvent('filechooser');
      await page.locator('#welcome-import').press('Enter');
      await (await chooser).setFiles({
        name: 'series.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copy)),
      });
    };
    const copy = backup([series('Prueba')]);
    await pick({});
    await message(page, /No se pudo abrir la copia|Couldn’t open the backup/);
    await page.locator('#welcome-import:focus').waitFor();
    await pick(copy);
    await page.locator('#import-dialog [value=cancel]:focus').waitFor();
    await page.keyboard.press('Escape');
    await message(page, /Importación cancelada|Import canceled/);
    await page.locator('#welcome-import:focus').waitFor();
    assert.deepEqual((await readDatabase(page)).records, []);
    await checkWelcome(page, lang);
    await pick(copy);
    await confirm(page, 'import');
    await message(page, /Series añadidas: 1|Series added: 1/);
    assert.equal(await page.innerText('.series-card .series-title'), 'Prueba');
    assert.equal(await page.isVisible('#empty-library'), false);
    assert.equal(await page.innerText('#library-heading'), lang === 'es' ? 'Biblioteca' : 'Library');
    await page.reload();
    await page.locator('.series-card').waitFor();
    assert.equal(await page.isVisible('#empty-library'), false);
  };
}

module.exports = [
  ['Welcome · cancel, save, search, delete and start again', addAndDelete],
  ['Welcome · desktop import in Spanish', importSeries(1440, 'es')],
  ['Welcome · mobile import in English', importSeries(390, 'en')],
];
