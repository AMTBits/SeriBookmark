const assert = require('node:assert/strict');
const { start, series, readDatabase, save, library } = require('../integrity/helpers.cjs');

async function prepare(page, origin, editing) {
  // The second set of controls appears only when editing on narrow screens.
  if (editing) await page.setViewportSize({ width: 390, height: 800 });
  await start(page, origin, editing ? [series('Original')] : []);
  if (editing) {
    await page.locator('.series-card').click();
    await page.locator('#edit-series').click();
  } else {
    await page.locator('#add-series').click();
  }
  await page.locator('[name=title]').fill('Borrador');
}

// Delay only the first write notification. IndexedDB has already committed
// or rolled back the transaction when the editor checks run.
async function pending(page, result, check) {
  await page.evaluate(outcome => {
    const prototype = IDBTransaction.prototype;
    const key = outcome === 'success' ? 'oncomplete' : 'onabort';
    const original = Object.getOwnPropertyDescriptor(prototype, key);
    const restore = () => Object.defineProperty(prototype, key, original);
    const transaction = IDBDatabase.prototype.transaction;
    window.writeCount = 0;
    IDBDatabase.prototype.transaction = function (...args) {
      if (args[1] === 'readwrite') window.writeCount++;
      return transaction.apply(this, args);
    };
    window.releaseSave = () => {
      restore();
      IDBDatabase.prototype.transaction = transaction;
    };
    Object.defineProperty(prototype, key, {
      ...original,
      set(handler) {
        if (this.mode !== 'readwrite') return original.set.call(this, handler);
        restore();
        if (outcome === 'failure') {
          this.objectStore('series').get(1).onsuccess = () => this.abort();
        }
        original.set.call(this, event => {
          const release = window.releaseSave;
          window.releaseSave = () => { release(); handler.call(this, event); };
          window.savePending = true;
        });
      },
    });
  }, result);
  try {
    await page.locator('[data-save-series]:visible').last().click();
    await page.waitForFunction(() => window.savePending);
    assert.equal(await page.locator('#editor-fields').evaluate(fields => fields.disabled), true);
    assert.equal(await page.locator('[data-save-series]:enabled').count(), 0);
    await page.locator('#series-form').evaluate(form => form.requestSubmit());
    await check();
    assert.equal(await page.evaluate(() => window.writeCount), 1, 'Only one write may be pending');
  } finally {
    await page.evaluate(() => {
      window.releaseSave();
      delete window.releaseSave;
      delete window.savePending;
      delete window.writeCount;
    });
  }
}

async function blocked(page, editing) {
  const links = page.locator('.app-bar .brand, #editor-back, [data-cancel-edit]:visible, .info-links a');
  assert.equal(await links.count(), editing ? 8 : 7);
  const url = page.url();
  const preferences = page.locator('.app-bar .preferences-toggle');
  await preferences.focus();
  assert.ok(await preferences.evaluate(node => node === document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator('.brand:focus').count(), 0, 'The brand must not allow keyboard navigation while saving');
  for (const link of await links.all()) {
    // Test the actual click target even when the link no longer receives events.
    await link.scrollIntoViewIfNeeded();
    const box = await link.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(await link.evaluate(node => {
      node.focus();
      return document.activeElement === node;
    }), false);
    await link.evaluate(node => node.click());
    assert.equal(page.url(), url);
    assert.equal(await page.locator('#info-dialog').isVisible(), false);
    assert.equal(await page.locator('#editor').isVisible(), true);
  }
}

async function information(page, name) {
  await page.locator('.info-links a[href$="#' + name + '"]').click();
  await page.locator('#info-dialog').waitFor();
  await page.locator('#info-close').click();
  await page.locator('#info-dialog').waitFor({ state: 'hidden' });
}

function success(editing) {
  return async (page, origin) => {
    await prepare(page, origin, editing);
    await pending(page, 'success', () => blocked(page, editing));
    await page.locator('#detail-heading').waitFor();
    await information(page, editing ? 'help' : 'privacy');
    assert.equal(new URL(page.url()).hash, '#series/1');
    assert.equal(await page.innerText('#detail-heading'), 'Borrador');
    assert.deepEqual((await readDatabase(page)).records.map(row => row.title), ['Borrador']);
    await page.locator('#edit-series').click();
    await page.locator('#editor-heading').waitFor();
    await page.locator('.brand').focus();
    assert.equal(await page.locator('.brand:focus').count(), 1);
    await page.locator('#editor-back').press('Enter');
    await page.locator('#detail-heading').waitFor();
  };
}

async function failure(page, origin) {
  await prepare(page, origin, false);
  await pending(page, 'failure', () => blocked(page, false));
  await page.locator('#form-error').filter({ hasText: /No se pudo guardar/ }).waitFor();
  assert.deepEqual((await readDatabase(page)).records, []);
  await information(page, 'about');
  assert.equal(await page.inputValue('[name=title]'), 'Borrador');
  await save(page);
  assert.equal(await page.innerText('#detail-heading'), 'Borrador');
}

async function conflict(page, origin) {
  await prepare(page, origin, true);
  const other = await page.context().newPage();
  await start(other, origin);
  await other.locator('.series-card').click();
  await other.locator('#edit-series').click();
  await other.locator('[name=title]').fill('Vigente');
  await save(other);
  await other.close();
  await pending(page, 'conflict', () => blocked(page, true));
  await page.locator('#form-error').filter({ hasText: /ha cambiado en otra pestaña/ }).waitFor();
  const link = page.locator('#form-error a');
  assert.ok(await link.isVisible());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await information(page, 'help');
  assert.equal(await page.inputValue('[name=title]'), 'Borrador');
  await page.locator('[data-cancel-edit]').first().click();
  await page.locator('#detail-heading').waitFor();
  assert.equal(await page.innerText('#detail-heading'), 'Vigente');
}

async function back(page, origin) {
  await prepare(page, origin, false);
  await pending(page, 'success', async () => {
    await page.goBack();
    await library(page);
    await information(page, 'privacy');
  });
  await page.locator('#editor-fields:enabled').waitFor({ state: 'attached' });
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(await page.locator('#library').isVisible(), true);
  assert.equal(await page.innerText('.series-title'), 'Borrador');
  await information(page, 'privacy');
  await library(page);
}

module.exports = [
  ['Saving · create and follow links during a write', success(false)],
  ['Saving · edit and use both cancel links', success(true)],
  ['Saving · retain the draft on failure and retry', failure],
  ['Saving · conflict and return to current data', conflict],
  ['Saving · browser Back before confirmation', back],
];
