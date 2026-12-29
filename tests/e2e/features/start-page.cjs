const assert = require('node:assert/strict');
const {
  start, library, save, selectLanguage, series, backup, confirm, selectFile, message, readDatabase,
} = require('../integrity/helpers.cjs');

const root = app => new URL('../', app).href;
const marker = page => page.evaluate(() => localStorage.getItem('seribookmark.libraryUsed'));

async function presentation(page, app) {
  await page.goto(root(app));
  await page.locator('.hero .cta').waitFor();
  assert.equal(page.url(), root(app));
}

async function automatic(page, app) {
  await page.goto(root(app), { waitUntil: 'commit' });
  await library(page);
  assert.equal(page.url(), app);
  assert.equal(await page.isVisible('#empty-library'), false);
}

async function add(page) {
  await page.click('#add-series');
  await page.fill('[name=title]', 'Luna');
  await save(page);
}

async function remove(page) {
  await page.click('#delete-series');
  await page.click('#delete-dialog [value=delete]');
  await page.locator('#empty-message').waitFor();
}

async function navigation(page, app) {
  await presentation(page, app);
  await page.click('.hero .cta');
  await page.locator('#empty-library').waitFor();
  await page.click('#add-series');
  await page.locator('[data-cancel-edit]:visible').first().click();
  await page.locator('#empty-library').waitFor();
  assert.equal(await marker(page), null);
  await presentation(page, app);
  await start(page, app);
  await add(page);
  assert.equal(await marker(page), '1');

  const previous = app + 'information.html#privacy';
  await page.goto(previous);
  const length = await page.evaluate(() => history.length);
  await automatic(page, app);
  assert.equal(await page.innerText('.series-title'), 'Luna');
  assert.equal(await page.evaluate(() => history.length), length + 1);
  await page.goBack();
  assert.equal(page.url(), previous);
  await page.goto(app + '#new');
  await page.locator('#editor').waitFor();
  assert.equal(page.url(), app + '#new');
}

async function previousLibrary(page, app) {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, app, [series('Luna')]);
  assert.equal(await marker(page), '1');
  await page.click('.series-card');
  await remove(page);
  await selectLanguage(page, 'en');
  await automatic(page, app);
  assert.equal(await page.innerText('#empty-message'), 'Your library is empty. Select “Add series” to get started.');
  assert.equal(await page.innerText('#library-heading'), 'Library');
  for (const id of ['search', 'open-filters', 'backup-toggle', 'add-series']) assert.ok(await page.isVisible('#' + id));
  await page.click('#backup-toggle');
  await page.locator('#restore-backup').waitFor();
  assert.deepEqual((await readDatabase(page)).records, []);
}

function fromBackup(action) {
  return async (page, app) => {
    await start(page, app);
    const copy = backup([series('Luna')]);
    await selectFile(page, action, copy);
    await page.click('#' + action + '-dialog [value=cancel]');
    await message(page, /cancelada/);
    await selectFile(page, action, backup([]));
    await confirm(page, action);
    await message(page, /Series añadidas: 0|Copia restaurada/);
    assert.equal(await marker(page), null);
    await presentation(page, app);
    await start(page, app);
    await page.locator('#empty-library').waitFor();
    await selectFile(page, action, copy);
    await confirm(page, action);
    await page.locator('.series-card').waitFor();
    await automatic(page, app);
    assert.equal(await page.innerText('.series-title'), 'Luna');
    await selectFile(page, 'restore', backup([]));
    await confirm(page, 'restore');
    await page.locator('#empty-message').waitFor();
    await automatic(page, app);
    await page.locator('#empty-message').waitFor();
  };
}

async function rollback(page, app) {
  await start(page, app);
  // Abort after the request succeeds, before the transaction can commit.
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args);
      request.addEventListener('success', () => request.transaction.abort());
      return request;
    };
  });
  for (const action of ['import', 'restore']) {
    await selectFile(page, action, backup([series('Luna')]));
    await confirm(page, action);
    await message(page, action === 'import' ? /No se pudo importar/ : /No se pudo restaurar/);
    assert.equal(await marker(page), null);
  }
  await page.click('#add-series');
  await page.fill('[name=title]', 'Luna');
  await page.locator('[data-save-series]:visible').last().click();
  await page.locator('#form-error').filter({ hasText: /No se pudo guardar/ }).waitFor();
  assert.deepEqual((await readDatabase(page)).records, []);
  assert.equal(await marker(page), null);
  await presentation(page, app);
}

const choices = '#start-page-choices';

async function chooseStartPage(page, value) {
  const url = page.url();
  await page.click('.preferences-toggle');
  await page.click(choices + ' [value=' + value + ']');
  assert.ok(await page.isHidden('#preferences-panel'));
  assert.ok(await page.locator('.preferences-toggle:focus').count());
  assert.equal(page.url(), url);
  assert.equal(await page.getAttribute(choices + ' [aria-pressed=true]', 'value'), value);
}

function historyStart(mode) {
  return async (page, app) => {
    const previous = app + 'information.html#help';
    await page.goto(previous);
    await presentation(page, app);
    await page.click('.hero .cta');
    await library(page);
    if (mode !== 'auto') await chooseStartPage(page, mode);
    if (mode !== 'library') {
      await add(page);
      await page.goBack({ waitUntil: 'commit' });
      await library(page);
      assert.equal(await marker(page), '1');
    }

    // Both directions must restore the original entry, even after the start page changes.
    const overview = page.locator('.hero .cta');
    await page.goBack({ waitUntil: 'commit' });
    await overview.waitFor();
    assert.equal(page.url(), root(app));
    await page.goBack({ waitUntil: 'commit' });
    await page.locator('#help:target').waitFor();
    assert.equal(page.url(), previous);
    await page.goForward({ waitUntil: 'commit' });
    await overview.waitFor();
    assert.equal(page.url(), root(app));

    await page.reload({ waitUntil: 'commit' });
    if (mode === 'overview') await overview.waitFor();
    else await library(page);
    assert.equal(page.url(), mode === 'overview' ? root(app) : app);
    assert.equal(await page.getAttribute(choices + ' [aria-pressed=true]', 'value'), mode);
  };
}

async function manualStart(page, app) {
  await presentation(page, app);
  assert.equal(await page.textContent('#start-page-heading'), 'Página de inicio');
  assert.equal(await page.textContent(choices + ' [aria-pressed=true] span'), 'Automática');
  assert.equal(await page.textContent(choices + ' small'), '(Presentación)');
  await chooseStartPage(page, 'library');
  await page.goto(root(app), { waitUntil: 'commit' });
  await page.locator('#empty-library').waitFor();
  assert.equal(page.url(), app);
  assert.equal(await marker(page), null);
  await chooseStartPage(page, 'auto');
  await presentation(page, app);
  await chooseStartPage(page, 'overview');
  await start(page, app);
  await add(page);
  await page.click('.preferences-toggle');
  assert.equal(await page.textContent(choices + ' small'), '(Biblioteca)');
  assert.equal(await page.textContent(choices + ' [aria-pressed=true]'), 'Presentación');
  await page.keyboard.press('Escape');
  await presentation(page, app);
  await page.click('.hero .cta');
  await library(page);
  assert.equal(await page.innerText('.series-title'), 'Luna');
  await chooseStartPage(page, 'auto');
  assert.equal(await page.evaluate(() => localStorage.getItem('seribookmark.startPage')), null);
  await automatic(page, app);
  await page.evaluate(() => localStorage.setItem('seribookmark.startPage', 'unknown'));
  await automatic(page, app);
}

async function syncedStart(page, app) {
  await page.setViewportSize({ width: 320, height: 480 });
  await presentation(page, app);
  const other = await page.context().newPage();
  await start(other, app);
  await page.click('.preferences-toggle');
  await selectLanguage(other, 'en');
  await page.locator('html[lang=en]').waitFor();
  assert.equal(await page.innerText('#start-page-heading'), 'Start page');
  assert.equal(await page.innerText(choices + ' [value=auto] span'), 'Automatic');
  assert.equal(await page.innerText(choices + ' small'), '(Overview)');
  await chooseStartPage(other, 'overview');
  await page.locator(choices + ' [value=overview][aria-pressed=true]').waitFor();
  await add(other);
  await page.locator(choices + ' small').filter({ hasText: '(Library)' }).waitFor();
  await page.keyboard.press('End');
  assert.equal(await page.innerText(choices + ' :focus'), 'Library');
  await page.keyboard.press('Enter');
  await other.locator(choices + ' [value=library][aria-pressed=true]').waitFor({ state: 'attached' });
  assert.equal(page.url(), root(app));
  assert.ok(await other.isVisible('#detail-heading'));
  await other.close();
}

async function storageBlocked(page, app) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Blocked', 'SecurityError'); },
    });
  });
  await presentation(page, app);
  await chooseStartPage(page, 'library');
  await presentation(page, app);
  assert.equal(await page.getAttribute(choices + ' [aria-pressed=true]', 'value'), 'auto');
  await start(page, app);
  await add(page);
  await presentation(page, app);
  await start(page, app);
  await page.click('.series-card');
  await remove(page);
  assert.equal(await page.isVisible('#empty-library'), false);
}

module.exports = [
  ['Start page · Back, Forward and reload after first use', historyStart('auto')],
  ['Start page · Back, Forward and reload with Library selected before first use', historyStart('library')],
  ['Start page · Back, Forward and reload with Overview selected after first use', historyStart('overview')],
  ['Start page · manual selection, welcome, direct access and return to automatic', manualStart],
  ['Start page · English labels, keyboard and synchronization between home and library', syncedStart],
  ['Start page · first visit, cancel, save, Back and deep link', navigation],
  ['Start page · existing library, last deletion and mobile reopening in English', previousLibrary],
  ['Start page · import, empty backup and subsequent restore', fromBackup('import')],
  ['Start page · restore with and without series', fromBackup('restore')],
  ['Start page · aborted creation, import and restore', rollback],
  ['Start page · preference storage blocked', storageBlocked],
];
