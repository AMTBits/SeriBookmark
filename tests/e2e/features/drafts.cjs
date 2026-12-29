const assert = require('node:assert/strict');
const { library, readDatabase, save, selectLanguage, series, start } = require('../integrity/helpers.cjs');

const keep = '#discard-dialog [value=keep]';
const discard = '#discard-dialog [value=discard]';

async function create(page, app) {
  await start(page, app);
  await page.click('#add-series');
  await page.locator('#editor').waitFor();
}

async function links(page, app) {
  await create(page, app);
  await page.fill('[name=notes]', 'Dos líneas\nsin título');
  await page.click('#add-service');
  await page.selectOption('[name=provider]', 'other');
  await page.fill('[name=customName]', 'Mi servicio');
  for (const link of ['.brand', '#editor-back', '.info-links a[data-i18n=overview]']) {
    await page.click(link);
    await page.locator(keep + ':focus').waitFor();
    assert.equal(await page.innerText('#discard-heading'), '¿Descartar los cambios?');
    await page.keyboard.press(link === '.brand' ? 'Escape' : 'Enter');
    await page.locator('#discard-dialog').waitFor({ state: 'hidden' });
    assert.equal(page.url(), app + '#new');
    assert.equal(await page.inputValue('[name=notes]'), 'Dos líneas\nsin título');
    assert.equal(await page.inputValue('[name=customName]'), 'Mi servicio');
  }
  await page.click('.brand');
  await page.click(discard);
  await library(page);
  assert.deepEqual((await readDatabase(page)).records, []);
}

async function back(page, app) {
  await page.setViewportSize({ width: 390, height: 844 });
  await create(page, app);
  await page.fill('[name=title]', 'Nueva');
  const length = await page.evaluate(() => history.length);
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await page.click(keep);
    assert.equal(page.url(), app + '#new');
    assert.equal(await page.inputValue('[name=title]'), 'Nueva');
    assert.equal(await page.evaluate(() => history.length), length);
  }
  await save(page);
  await page.goBack();
  await library(page);
  assert.equal(await page.innerText('.series-title'), 'Nueva');
}

async function forward(page, app) {
  await create(page, app);
  await page.click('#editor-back');
  await library(page);
  await page.goBack();
  await page.fill('[name=title]', 'Borrador');
  await page.goForward();
  await page.click(keep);
  assert.equal(page.url(), app + '#new');
  assert.equal(await page.inputValue('[name=title]'), 'Borrador');
  await page.goForward();
  await page.click(discard);
  await library(page);
  await page.goBack();
  assert.equal(await page.inputValue('[name=title]'), '');
}

async function reverted(page, app) {
  await start(page, app, [series('Original')]);
  await page.click('.series-card');
  await page.click('#edit-series');
  await page.fill('[name=notes]', 'Cambio');
  await page.fill('[name=notes]', '');
  await page.fill('[name=wikiQuery]', 'Consulta sin enlace');
  await page.click('#add-service');
  await page.click('#editor-back');
  await page.click(keep);
  await page.click('[data-remove-service]');
  await page.click('#editor-back');
  await page.locator('#detail').waitFor();
  await page.click('#edit-series');
  await page.check('[name=isMiniseries]');
  await page.click('#editor-back');
  await page.click(keep);
  await page.uncheck('[name=isMiniseries]');
  await page.click('#editor-back');
  await page.locator('#detail').waitFor();
}

async function overview(page, app) {
  await create(page, app);
  await page.setViewportSize({ width: 320, height: 640 });
  await selectLanguage(page, 'en');
  await page.fill('[name=wikipediaUrl]', 'https://en.wikipedia.org/wiki/Test');
  for (const hash of ['help', 'privacy', 'about']) {
    await page.click('.info-links a[href$="#' + hash + '"]');
    await page.click('#info-close');
    await page.locator('#info-dialog').waitFor({ state: 'hidden' });
  }
  await page.click('.info-links a[data-i18n=overview]');
  await page.locator(keep + ':focus').waitFor();
  assert.equal(await page.innerText(keep), 'Keep editing');
  assert.equal(await page.innerText(discard), 'Discard changes');
  assert.ok(await page.locator('#discard-dialog').evaluate(d => d.scrollWidth <= d.clientWidth));
  const native = [];
  page.on('dialog', d => { native.push(d.type()); return d.accept(); });
  await page.click(discard);
  await page.locator('.hero').waitFor();
  await page.goBack();
  await page.locator('#editor').waitFor();
  assert.equal(await page.inputValue('[name=wikipediaUrl]'), '');
  assert.deepEqual(native, []);
}

async function reload(page, app) {
  await create(page, app);
  await page.fill('[name=title]', 'Sin guardar');
  const pending = page.waitForEvent('dialog');
  await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
  const prompt = await pending;
  assert.equal(prompt.type(), 'beforeunload');
  await prompt.dismiss();
  assert.equal(await page.inputValue('[name=title]'), 'Sin guardar');
  const closing = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  const closePrompt = await closing;
  assert.equal(closePrompt.type(), 'beforeunload');
  await closePrompt.dismiss();
  assert.equal(await page.inputValue('[name=title]'), 'Sin guardar');
  await page.fill('[name=title]', '');
  const native = [];
  page.on('dialog', d => { native.push(d.type()); return d.accept(); });
  await page.reload();
  await page.locator('#editor').waitFor();
  assert.deepEqual(native, []);
}

async function direct(page, app) {
  await page.addInitScript(() => Object.defineProperty(window, 'navigation', { value: undefined }));
  await start(page, app);
  await page.goto(app + '#new');
  await page.fill('[name=notes]', 'Directo');
  await page.goBack();
  await page.click(keep);
  assert.equal(page.url(), app + '#new');
  assert.equal(await page.inputValue('[name=notes]'), 'Directo');
  await page.goBack();
  await page.click(discard);
  await library(page);
}

module.exports = [
  ['Draft · links, focus, Escape and incomplete fields', links],
  ['Draft · repeated Back and mobile save', back],
  ['Draft · Forward, continue and discard', forward],
  ['Draft · reverted changes and services', reverted],
  ['Draft · information and overview in English', overview],
  ['Draft · native warning only after changes', reload],
  ['Draft · direct link without the Navigation API', direct],
];
