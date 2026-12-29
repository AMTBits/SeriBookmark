const assert = require('node:assert/strict');
const {
  start, series, backup, readDatabase, reopen, selectFile, confirm, message, library,
} = require('./helpers.cjs');

const local = [series('Local', { notes: 'Conservar' }), series('Pendiente')];
const incoming = [series('Primera'), series('Segunda')];

// Abort from the success event after the selected operation but before commit.
async function interrupt(page, method, occurrence = 1, quota = false) {
  await page.evaluate(({ method, occurrence, quota }) => {
    const prototype = IDBObjectStore.prototype;
    const original = prototype[method];
    let count = 0;
    window.interrupted = false;
    prototype[method] = function (...args) {
      if (this.name !== 'series' || ++count !== occurrence) return original.apply(this, args);
      prototype[method] = original;
      if (quota) {
        window.interrupted = true;
        throw new DOMException('Simulated quota', 'QuotaExceededError');
      }
      const request = original.apply(this, args);
      request.addEventListener('success', () => {
        request.transaction.abort();
        window.interrupted = true;
      });
      return request;
    };
  }, { method, occurrence, quota });
}

async function unchanged(page, before, origin) {
  assert.equal(await page.evaluate(() => window.interrupted), true);
  assert.deepEqual(await readDatabase(page), before);
  await page.goto(origin);
  await library(page);
  await reopen(page, local);
  assert.deepEqual(await readDatabase(page), before);
}

function rollback(action, method, occurrence, { complete = false, quota = false } = {}) {
  return async (page, origin) => {
    await start(page, origin, local);
    const before = await readDatabase(page);
    const rows = complete ? [series('Pendiente', { notes: 'No debe persistir' }), incoming[0]] : incoming;
    await selectFile(page, action, backup(rows));
    await interrupt(page, method, occurrence, quota);
    await confirm(page, action, complete);
    await message(page, action === 'import' ? /^No se pudo importar/ : /^No se pudo restaurar/);
    await unchanged(page, before, origin);
  };
}

function failedSave(method) {
  return async (page, origin) => {
    await start(page, origin, local);
    const before = await readDatabase(page);
    if (method === 'add') {
      await page.locator('#add-series').click();
      await page.locator('[name=title]').fill('Nueva');
    } else {
      await page.locator('.series-card').first().click();
      await page.locator('#edit-series').click();
    }
    await page.locator('[name=notes]').fill('Borrador');
    await interrupt(page, method);
    await page.locator('[data-save-series]:visible').last().click();
    await page.locator('#form-error').filter({ hasText: /No se pudo guardar/ }).waitFor();
    assert.equal(await page.locator('[name=notes]').inputValue(), 'Borrador');
    await unchanged(page, before, origin);
  };
}

async function failedDelete(page, origin) {
  await start(page, origin, local);
  const before = await readDatabase(page);
  await page.locator('.series-card').first().click();
  await page.locator('#delete-series').click();
  await interrupt(page, 'delete');
  await page.locator('#delete-dialog [value=delete]').click();
  await message(page, /^No se pudo eliminar/);
  await unchanged(page, before, origin);
}

async function failedExport(page, origin) {
  await start(page, origin, local);
  const before = await readDatabase(page);
  const downloads = [];
  const track = file => downloads.push(file.suggestedFilename());
  page.on('download', track);
  await interrupt(page, 'getAll');
  await page.locator('#export-backup').click();
  await message(page, /^No se pudo exportar/);
  await library(page);
  page.off('download', track);
  assert.deepEqual(downloads, []);
  await unchanged(page, before, origin);
}

module.exports = {
  imports: [
    ['Abort after two additions', rollback('import', 'add', 2)],
    ['Abort after filling gaps and adding a record', rollback('import', 'add', 1, { complete: true })],
  ],
  restores: [
    ['Abort after clearing the library', rollback('restore', 'clear', 1)],
    ['Abort after the first insertion', rollback('restore', 'add', 1)],
    ['Abort after the second insertion', rollback('restore', 'add', 2)],
    ['Simulate a quota error on the second insertion', rollback('restore', 'add', 2, { quota: true })],
  ],
  failures: [
    ['Abort creation', failedSave('add')],
    ['Abort edit', failedSave('put')],
    ['Abort deletion', failedDelete],
    ['Abort the export read', failedExport],
  ],
};
