const assert = require('node:assert/strict');
const { seedV1, readDatabase, selectLanguage, library } = require('./helpers.cjs');
const [original] = require('../../fixtures/backup-v3.json').series;

// Compare visible text independently of the application catalog.
const blocked = {
  es: 'Otra pestaña impide actualizar la biblioteca. Cierra las demás pestañas de SeriBookmark y recarga esta página.',
  en: 'Another tab is preventing your library from updating. Close all other SeriBookmark tabs and reload this page.',
};
const open = {
  es: 'No se pudo abrir el almacenamiento local. Comprueba los permisos de almacenamiento de este sitio y recarga la página.',
  en: 'Couldn’t open local storage. Check this site’s storage permissions and reload the page.',
};
const read = {
  es: 'No se pudo leer la biblioteca. Recarga la página para volver a intentarlo.',
  en: 'Couldn’t read your library. Reload the page to try again.',
};

async function checkNotice(page, expected) {
  const notice = page.locator('#announcement');
  await notice.waitFor();
  await page.locator('#startup').waitFor({ state: 'hidden' });
  assert.equal(await notice.innerText(), expected.es);
  for (const language of ['en', 'es']) {
    await selectLanguage(page, language);
    assert.equal(await notice.isVisible(), true);
    assert.equal(await notice.innerText(), expected[language]);
  }
}

async function checkLibrary(page) {
  await library(page);
  assert.equal(await page.locator('#announcement').isHidden(), true);
  assert.equal(await page.locator('.series-card').count(), 1);
  assert.match(await page.locator('.series-card').innerText(), /Control v3/);
  const { version, records } = await readDatabase(page);
  const { premiere, ...fields } = original;
  assert.equal(version, 2);
  assert.deepEqual(records, [{
    ...fields, id: 1, revision: 3, normalizedTitle: 'control v3', premiereText: premiere.date,
    legacyPremiereDate: null, isMiniseries: false, wikipediaUrl: '',
  }]);
}

async function prepare(page, origin) {
  await page.goto(origin + 'manifest.webmanifest');
  await seedV1(page, [original]);
}

async function blockedUpgrade(holder, origin) {
  await prepare(holder, origin);
  await holder.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('series-tracker', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { window.oldLibrary = request.result; resolve(); };
  }));
  const page = await holder.context().newPage();
  await page.goto(origin);
  await checkNotice(page, blocked);
  assert.equal(await holder.evaluate(() => window.oldLibrary.version), 1);
  await holder.close();
  // Wait for the pending open request to finish before reloading the application.
  assert.equal((await readDatabase(page)).version, 2);
  await page.reload();
  await checkLibrary(page);
}

function failure(method, retry = false) {
  return async (page, origin) => {
    await prepare(page, origin);
    await page.addInitScript(({ method, retry }) => {
      // Mock only the first document. Reloads use the real API.
      if (sessionStorage.getItem('simulated')) return;
      sessionStorage.setItem('simulated', '1');
      const target = method === 'open' ? indexedDB : IDBObjectStore.prototype;
      const real = target[method];
      window.failures = 0;
      target[method] = function () {
        window.failures++;
        if (window.failures === (retry ? 2 : 1)) target[method] = real;
        throw new Error('Simulated failure in ' + method);
      };
    }, { method, retry });
    await page.goto(origin + (method === 'get' ? '#series/1' : ''));
    await checkNotice(page, method === 'open' ? open : read);
    if (retry) {
      await page.locator('.brand').click();
      await page.waitForFunction(() => window.failures === 2);
      await checkNotice(page, read);
      await page.locator('.brand').click();
    } else {
      assert.equal(await page.evaluate(() => window.failures), 1);
      await page.reload();
      if (method === 'get') {
        await page.locator('#detail-heading').waitFor();
        assert.equal(await page.locator('#announcement').isHidden(), true);
        await page.locator('#detail-back').click();
      }
    }
    await checkLibrary(page);
  };
}

async function recoverView(page, origin) {
  await prepare(page, origin);
  await page.goto(origin);
  await checkLibrary(page);
  for (const route of ['series', 'edit']) {
    await page.evaluate(() => {
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function () {
        IDBObjectStore.prototype.get = get;
        throw new Error('Record failure');
      };
    });
    await page.goto(origin + '#' + route + '/1');
    await checkNotice(page, read);
    await page.goto(origin + '#' + (route === 'series' ? 'edit' : 'series') + '/1');
    await page.locator(route === 'series' ? '#editor-heading' : '#detail-heading').waitFor();
    await selectLanguage(page, 'en');
    assert.equal(await page.locator('#announcement').isHidden(), true);
    await selectLanguage(page, 'es');
    await page.locator('.brand').click();
    await checkLibrary(page);
  }
}

module.exports = [
  ['C03 · Real database blocking and recovery', blockedUpgrade],
  ['C03 · Open and reload', failure('open')],
  ['C03 · List and reload', failure('getAll')],
  ['C03 · Details and reload', failure('get')],
  ['C03 · Two list failures and recovery without reloading', failure('getAll', true)],
  ['C03 · Normal startup and recovery in editor and details', recoverView],
];
