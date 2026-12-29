const assert = require('node:assert/strict');
const {
  start, library, series, backup, readDatabase, selectLanguage, selectFile, confirm, message,
} = require('./helpers.cjs');

async function checkDisconnect(page, heading, instructions) {
  const notice = page.locator('#connection-error');
  await notice.waitFor();
  assert.equal(await notice.locator('strong').innerText(), heading);
  assert.match(await notice.locator('span').innerText(), instructions);
}

async function changeVersion(page, app, deleting) {
  await start(page, app, [series('Original')]);
  const before = await readDatabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('.series-card');
  await page.click('#edit-series');
  await page.fill('[name=notes]', 'Notas que debo copiar');
  const other = await page.context().newPage();
  await other.goto(app + 'manifest.webmanifest');
  // Both tabs share a disposable context seeded with a single fictional record.
  await other.evaluate(remove => new Promise((resolve, reject) => {
    const request = remove ? indexedDB.deleteDatabase('series-tracker') : indexedDB.open('series-tracker', 3);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Operation blocked'));
    request.onsuccess = () => { request.result?.close(); resolve(); };
  }), deleting);
  const notice = page.locator('#connection-error');
  const es = deleting ? 'Se ha solicitado eliminar los datos de la biblioteca.' : 'Se está actualizando la biblioteca.';
  const en = deleting ? 'A request has been made to delete your library data.' : 'Your library is being updated.';
  await checkDisconnect(page, es, deleting
    ? /El navegador ha cerrado el acceso.*Copia los cambios.*antes de recargar/
    : /Otra pestaña de SeriBookmark.*Copia los cambios.*recarga esta página/);
  assert.equal(await page.locator('[data-save-series]:disabled').count(), 2);
  await page.locator('#series-form').evaluate(form => form.requestSubmit());
  assert.equal(await page.locator('#form-error').isVisible(), false);
  if (deleting) {
    assert.ok(await other.evaluate(async () => !(await indexedDB.databases()).some(db => db.name === 'series-tracker')));
    await selectLanguage(page, 'en');
  } else {
    assert.deepEqual((await readDatabase(other)).records, before.records);
    await other.goto(app);
    await message(other, /requiere una versión más reciente/);
    await selectLanguage(other, 'en');
    await message(other, /requires a newer version/);
    await page.locator('html[lang=en]').waitFor();
  }
  await checkDisconnect(page, en, deleting
    ? /Your browser has closed.*Copy any unsaved changes before reloading/
    : /Another SeriBookmark tab.*Copy any unsaved changes and reload/);
  await page.bringToFront();
  await page.click('.brand');
  await page.click('#discard-dialog [value=keep]');
  assert.equal(await page.inputValue('[name=notes]'), 'Notas que debo copiar');
  assert.ok(await page.locator('[name=notes]').isEditable());
  assert.ok(await notice.isVisible());
  await selectLanguage(page, 'es');
  await page.locator('[data-cancel-edit]:visible').first().click();
  await page.locator('#editor').waitFor({ state: 'hidden' });
  assert.equal(await notice.locator('strong').innerText(), es);
}

async function closed(page, app) {
  await page.addInitScript(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      window.libraryConnection = this;
      return transaction.apply(this, args);
    };
  });
  await start(page, app, [series('Local')]);
  await selectFile(page, 'restore', backup([]));
  await page.locator('#restore-dialog').waitFor();
  // Simulate the unexpected close event, not an upgrade or a failed file read.
  await page.evaluate(() => {
    window.libraryConnection.close();
    window.libraryConnection.dispatchEvent(new Event('close'));
  });
  await checkDisconnect(page, 'El navegador ha cerrado el acceso a la biblioteca de forma inesperada.',
    /Copia los cambios.*recarga la página para intentar acceder de nuevo/);
  await page.locator('#restore-dialog').waitFor({ state: 'hidden' });
  await selectLanguage(page, 'en');
  await checkDisconnect(page, 'Your browser unexpectedly closed the connection to your library.',
    /Copy any unsaved changes and reload the page/);
  assert.equal(await page.locator('#backup-menu button:disabled').count(), 3);
  assert.ok(await page.locator('#welcome-import').isDisabled());
  assert.ok(await page.locator('#delete-series').isDisabled());
  assert.equal(await page.locator('#add-series[inert], #edit-series[inert], #series-list[inert]').count(), 3);
  await page.reload();
  await library(page);
  assert.equal(await page.innerText('.series-title'), 'Local');
  assert.equal(await page.locator('#connection-error').isVisible(), false);
}

async function missing(page, app) {
  await start(page, app, [series('Local')]);
  const other = await page.context().newPage();
  await other.goto(app);
  await library(other);
  await selectFile(other, 'restore', backup([series('Actual')]));
  await confirm(other, 'restore');
  await message(other, /Copia restaurada/);
  await page.click('.series-card');
  await message(page, /^La ficha que intentas abrir ya no está disponible\.$/);
  assert.equal(await page.innerText('.series-title'), 'Actual');
  await selectLanguage(page, 'en');
  await message(page, /no longer available/);
  await page.goto(app + '#edit/1');
  await message(page, /no longer available/);
  await page.click('.series-card');
  await page.locator('#detail').waitFor();
  assert.equal(await page.locator('#announcement').isVisible(), false);
}

// Abort the real transaction but release its notification only after navigating.
async function delayFailure(page) {
  await page.evaluate(() => {
    const prototype = IDBTransaction.prototype;
    const original = Object.getOwnPropertyDescriptor(prototype, 'onabort');
    Object.defineProperty(prototype, 'onabort', {
      ...original,
      set(handler) {
        if (this.mode !== 'readwrite') return original.set.call(this, handler);
        Object.defineProperty(prototype, 'onabort', original);
        original.set.call(this, event => {
          window.releaseFailure = () => handler.call(this, event);
        });
        this.objectStore('series').get(1).onsuccess = () => this.abort();
      },
    });
  });
}

function lateFailure(action, es, en) {
  return async (page, app) => {
    const title = 'Dark <b>1</b>';
    await start(page, app, [series(title)]);
    const before = await readDatabase(page);
    await delayFailure(page);
    if (action === 'save' || action === 'edit') {
      if (action === 'edit') {
        await page.click('.series-card');
        await page.click('#edit-series');
      } else {
        await page.click('#add-series');
        await page.fill('[name=title]', title + ' 2');
      }
      await page.fill('[name=notes]', 'Primer borrador');
      await page.click('[data-save-series]:visible');
    } else if (action === 'delete') {
      await page.click('.series-card');
      await page.click('#delete-series');
      await page.click('#delete-dialog [value=delete]');
    } else {
      await selectFile(page, action, backup([series('Importada')]));
      await confirm(page, action);
    }
    await page.waitForFunction(() => !!window.releaseFailure);
    if (['save', 'edit', 'delete'].includes(action)) {
      await page.goBack();
      if (action === 'edit') await page.click('#detail-back');
      await library(page);
    }
    await page.click('#add-series');
    await page.fill('[name=notes]', 'Otro borrador');
    await page.evaluate(() => window.releaseFailure());
    const alert = page.locator('#persistent-notices div [role=alert]');
    await alert.waitFor();
    assert.match(await alert.innerText(), es);
    assert.equal(await alert.locator('b').count(), 0);
    assert.ok(await page.locator('[name=notes]:focus').count());
    assert.equal(await page.inputValue('[name=notes]'), 'Otro borrador');
    assert.ok(await page.locator('[data-save-series]:visible').isEnabled());
    assert.deepEqual(await readDatabase(page), before);
    await selectLanguage(page, 'en');
    assert.match(await alert.innerText(), en);
    await page.click('.brand');
    await page.click('#discard-dialog [value=keep]');
    assert.equal(await page.inputValue('[name=notes]'), 'Otro borrador');
    await page.click('[data-cancel-edit]:visible');
    await library(page);
    assert.ok(await alert.isVisible());
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(await alert.count(), 0);
  };
}

module.exports = [
  ['Connection · version change, draft and incompatible database', (page, app) => changeVersion(page, app, false)],
  ['Connection · deletion request and draft', (page, app) => changeVersion(page, app, true)],
  ['Connection · unexpected closure and recovery', closed],
  ['Missing entry · restore in another tab and open an old link', missing],
  ['Late failure · create', lateFailure('save', /guardar la serie «Dark <b>1<\/b> 2»/, /Couldn’t save/)],
  ['Late failure · edit', lateFailure('edit', /guardar la serie «Dark <b>1<\/b>»/, /Couldn’t save/)],
  ['Late failure · delete', lateFailure('delete', /eliminar la serie «Dark <b>1<\/b>»/, /Couldn’t delete/)],
  ['Late failure · import', lateFailure('import', /No se pudo importar/, /Couldn’t import/)],
  ['Late failure · restore', lateFailure('restore', /No se pudo restaurar/, /Couldn’t restore/)],
];
