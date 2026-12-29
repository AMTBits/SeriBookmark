const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { series, start, save, library, download, backup, selectFile, confirm, message, readDatabase, selectLanguage } = require('./helpers.cjs');

const title = 'Serie de control';
const current = series(title, { notes: 'Versión definitiva' });

async function persistence(page, origin) {
  await start(page, origin);
  assert.deepEqual((await readDatabase(page)).records, []);
  await page.locator('#add-series').click();
  await page.locator('[name=title]').fill(title);
  await save(page);
  await page.locator('#edit-series').click();
  await page.locator('[name=notes]').fill('Versión definitiva revisada');
  await page.locator('[name=season]').fill('0');
  await page.locator('[name=episode]').fill('8');
  await save(page);
  const expected = series(title, { notes: 'Versión definitiva revisada', season: 0, episode: 8 });
  const stored = await readDatabase(page);
  assert.deepEqual(stored.records, [{ ...expected, id: 1, revision: 2, normalizedTitle: 'serie de control' }]);
  await page.reload();
  await page.locator('#detail-heading').waitFor();
  assert.equal(await page.locator('#detail-notes').innerText(), expected.notes);
  await page.locator('#detail-back').click();
  await library(page);
  assert.deepEqual((await download(page)).series, [expected]);

  // Keep the origin and context but close the tab that saved the record.
  const context = page.context();
  await page.close();
  const next = await context.newPage();
  await next.goto(origin);
  await library(next);
  assert.deepEqual(await readDatabase(next), stored);
  assert.deepEqual((await download(next)).series, [expected]);
  await next.locator('.series-card').click();
  await next.locator('#delete-series').click();
  await next.locator('#delete-dialog [value=cancel]').click();
  await next.locator('#delete-dialog').waitFor({ state: 'hidden' });
  assert.deepEqual(await readDatabase(next), stored);
  await next.locator('#delete-series').click();
  await next.locator('#delete-dialog [value=delete]').click();
  await message(next, /^Serie eliminada\./);
  await next.reload();
  await next.locator('#empty-message').waitFor();
  assert.deepEqual((await readDatabase(next)).records, []);
  assert.deepEqual((await download(next)).series, []);
}

async function restart(_page, origin) {
  // Reuse only the profile created for this case on the same origin.
  const cache = path.resolve('node_modules/.cache');
  await fs.mkdir(cache, { recursive: true });
  const root = await fs.realpath(cache);
  const profile = await fs.mkdtemp(path.join(root, 'seribookmark-restart-'));
  const errors = [];
  let stored;
  try {
    for (const first of [true, false]) {
      const context = await chromium.launchPersistentContext(profile, {
        executablePath: process.env.CHROME_PATH, headless: true, locale: 'es-ES',
      });
      try {
        context.setDefaultTimeout(10000);
        context.on('weberror', event => errors.push(event.error().message));
        const page = context.pages()[0] ?? await context.newPage();
        await start(page, origin);
        if (first) {
          await page.locator('#add-series').click();
          await page.locator('[name=title]').fill(title);
          await page.locator('[name=notes]').fill(current.notes);
          await save(page);
          stored = await readDatabase(page);
          await page.locator('#detail-back').click();
        } else {
          assert.deepEqual(await readDatabase(page), stored);
        }
        assert.deepEqual((await download(page)).series, [current]);
      } finally { await context.close(); }
    }
    assert.deepEqual(errors, []);
  } finally {
    assert.equal(path.dirname(profile), root);
    assert.equal(await fs.realpath(profile), profile);
    await fs.rm(profile, { recursive: true, maxRetries: 3 });
  }
}

async function editorInOtherTab(page) {
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.locator('#edit-series').click();
  await other.locator('[name=notes]').fill('Borrador anterior');
  return other;
}

async function staleSave(other, missing = false) {
  const before = await readDatabase(other);
  await other.locator('[data-save-series]:visible').last().click();
  const error = other.locator('#form-error');
  await error.filter({ hasText: missing ? /ya no existe/ : /La ficha ha cambiado en otra pestaña/ }).waitFor();
  assert.equal(await error.locator('a').count(), missing ? 0 : 1);
  if (missing) {
    await selectLanguage(other, 'en');
    assert.match(await error.innerText(), /no longer in your library/);
    assert.equal(await error.locator('a').count(), 0);
    await selectLanguage(other, 'es');
  }
  assert.equal(await other.locator('[name=notes]').inputValue(), 'Borrador anterior');
  assert.deepEqual(await readDatabase(other), before);
}

async function concurrentEdit(page, origin) {
  await start(page, origin, [series(title)]);
  await page.locator('.series-card').click();
  await page.locator('#detail-heading').waitFor();
  const other = await editorInOtherTab(page);
  await page.locator('#edit-series').click();
  await page.locator('[name=notes]').fill('Edición guardada');
  await save(page);
  await staleSave(other);
  await other.locator('#editor-back').click();
  await other.locator('#discard-dialog [value=discard]').click();
  await other.locator('#detail-heading').waitFor();
  assert.equal(await other.locator('#detail-notes').innerText(), 'Edición guardada');
}

async function deletedDuringEdit(page, origin) {
  await start(page, origin, [series(title)]);
  await page.locator('.series-card').click();
  await page.locator('#detail-heading').waitFor();
  const other = await editorInOtherTab(page);
  await page.click('#delete-series');
  await page.click('#delete-dialog [value=delete]');
  await library(page);
  await staleSave(other, true);
  assert.deepEqual((await readDatabase(page)).records, []);
}

async function concurrentDelete(page, origin) {
  await start(page, origin, [series(title)]);
  await page.locator('.series-card').click();
  await page.locator('#detail-heading').waitFor();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.locator('#delete-series').click();
  await page.locator('#edit-series').click();
  await page.locator('[name=notes]').fill(current.notes);
  await save(page);
  const stored = await readDatabase(page);
  await other.locator('#delete-dialog [value=delete]').click();
  await other.getByText(/La ficha cambió o se eliminó/).waitFor();
  assert.equal(await other.locator('#detail-notes').innerText(), current.notes);
  assert.deepEqual(await readDatabase(other), stored);
}

async function concurrentRestore(page, origin) {
  await start(page, origin, [current]);
  await page.locator('.series-card').click();
  await page.locator('#detail-heading').waitFor();
  const detail = page.url();
  const other = await editorInOtherTab(page);
  await page.locator('#detail-back').click();
  const copy = await download(page);
  assert.deepEqual(copy.series, [current]);
  await selectFile(page, 'restore', copy);
  await confirm(page, 'restore');
  await message(page, /^Copia restaurada\. 1 serie en la biblioteca\./);
  await staleSave(other, true);
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
  await page.reload();
  await page.locator('#search').fill('definitiva');
  await page.locator('.series-card').click();
  await page.locator('#detail-heading').waitFor();
  assert.notEqual(page.url(), detail);
  assert.equal(await page.locator('#detail-notes').innerText(), current.notes);
  await page.locator('#edit-series').click();
  await page.locator('[name=notes]').fill('Versión definitiva revisada');
  await save(page);
  await page.reload();
  await page.locator('#detail-heading').waitFor();
  assert.equal(await page.locator('#detail-notes').innerText(), 'Versión definitiva revisada');
  await page.locator('#detail-back').click();
  await library(page);
  assert.equal(await page.locator('#search').inputValue(), 'definitiva');
}

async function concurrentImport(page, origin) {
  await start(page, origin, [series(title)]);
  await page.locator('.series-card').click();
  await page.locator('#detail-heading').waitFor();
  const other = await editorInOtherTab(page);
  await page.locator('#detail-back').click();
  await selectFile(page, 'import', backup([current]));
  await confirm(page, 'import', true);
  await message(page, /Fichas completadas: 1\./);
  await staleSave(other);
  assert.deepEqual((await download(page)).series, [current]);
}

async function sameTitle(page, origin) {
  await start(page, origin);
  const other = await page.context().newPage();
  await other.goto(origin);
  const tabs = [page, other];
  await Promise.all(tabs.map(async tab => {
    await tab.locator('#add-series').click();
    await tab.locator('[name=title]').fill(title);
  }));
  await Promise.all(tabs.map(tab => tab.locator('[data-save-series]:visible').last().click()));
  await Promise.all(tabs.map(tab => tab.locator('#detail-heading:visible, #duplicate-error:visible').waitFor()));
  const saved = await Promise.all(tabs.map(tab => tab.locator('#detail-heading').isVisible()));
  assert.equal(saved.filter(Boolean).length, 1);
  assert.match(await tabs[saved.indexOf(false)].locator('#duplicate-error').innerText(), /Ya tienes una ficha/);
  const { records } = await readDatabase(page);
  assert.equal(records.length, 1);
  assert.equal(records[0].title, title);
}

module.exports = {
  persistence: [
    ['Create, edit, reload, reopen and delete', persistence],
    ['Restart the browser on the same origin', restart],
  ],
  conflicts: [
    ['Stale edit', concurrentEdit],
    ['Delete with the editor open', deletedDuringEdit],
    ['Stale deletion', concurrentDelete],
    ['Restore with the editor open', concurrentRestore],
    ['Fill gaps with the editor open', concurrentImport],
    ['Concurrent creation of the same title', sameTitle],
  ],
};
