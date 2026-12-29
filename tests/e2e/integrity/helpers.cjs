const assert = require('node:assert/strict');
const { json } = require('node:stream/consumers');

async function seedV1(page, records) {
  await page.evaluate((rows) => new Promise((resolve, reject) => {
    const request = indexedDB.open('series-tracker', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('series', { keyPath: 'id', autoIncrement: true });
      store.createIndex('normalizedTitle', 'normalizedTitle', { unique: true });
      rows.forEach((row, i) => store.add({ ...row, normalizedTitle: row.title.toLowerCase(), id: i + 1, revision: 3 }));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { request.result.close(); resolve(); };
  }), records);
}

async function readDatabase(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('series-tracker');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('series');
      const rows = tx.objectStore('series').getAll();
      tx.oncomplete = () => resolve({ version: db.version, records: rows.result });
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  }));
}

async function selectLanguage(page, lang) {
  await page.locator('.app-bar .preferences-toggle').click();
  await page.locator(`#language-choices [value="${lang}"]`).click();
  await page.locator(`html[lang="${lang}"]`).waitFor();
}

function series(title, fields = {}) {
  return {
    title, personalStatus: null, productionStatus: null, season: null, episode: null, notes: '',
    services: [], premiereText: '', legacyPremiereDate: null, wikipediaUrl: '', isMiniseries: false,
    ...fields,
  };
}

function backup(records, version = 5) {
  return { format: 'series-tracker', version, series: records };
}

async function library(page) {
  await page.locator('#library-heading').waitFor();
  await page.locator('#export-backup:enabled').waitFor({ state: 'attached' });
}

// Seed the database independently of import and restore.
async function start(page, origin, records = []) {
  await page.goto(origin);
  await library(page);
  if (!records.length) return;
  await page.evaluate(rows => new Promise((resolve, reject) => {
    const request = indexedDB.open('series-tracker');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('series', 'readwrite');
      for (const row of rows) tx.objectStore('series').add(row);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  }), records.map((row, i) => ({ id: i + 1, revision: 3, normalizedTitle: row.title.toLowerCase(), ...row })));
  await page.reload();
  await library(page);
}

async function download(page) {
  const pending = page.waitForEvent('download');
  await page.locator('#export-backup').click();
  const copy = await json(await (await pending).createReadStream());
  assert.equal(copy.format, 'series-tracker');
  assert.equal(copy.version, 5);
  return copy;
}

async function selectFile(page, action, copy, encoding = 'utf8') {
  await page.locator('#' + action + '-backup:enabled').waitFor({ state: 'attached' });
  await page.locator('#' + action + '-file').setInputFiles({
    name: 'control.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copy), encoding),
  });
}

async function confirm(page, action, complete = false) {
  if (complete) await page.locator('#complete-fields').check();
  await page.locator('#' + action + '-dialog [value=' + action + ']').click();
}

async function message(page, pattern) {
  await page.locator('#announcement').filter({ hasText: pattern }).waitFor();
}

async function save(page) {
  await page.locator('[data-save-series]:visible').last().click();
  await page.locator('#detail-heading').waitFor();
}

async function reopen(page, expected) {
  const before = await readDatabase(page);
  await page.reload();
  await library(page);
  assert.deepEqual(await readDatabase(page), before);
  if (!expected.length) await page.locator('#empty-message').waitFor();
  assert.deepEqual((await download(page)).series, expected);
}

// Isolate storage per case and report failures after all cases have run.
async function runCases(browser, origin, cases) {
  let failed = 0;
  for (const [name, run, options] of cases) {
    const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 1280, height: 800 }, ...options });
    context.setDefaultTimeout(10000);
    try {
      const errors = [];
      context.on('weberror', event => errors.push(event.error().message));
      await run(await context.newPage(), origin);
      assert.deepEqual(errors, []);
      console.log('OK', name);
    } catch (error) {
      failed++;
      console.error('ERROR', name, error);
    } finally { await context.close(); }
  }
  console.log(`${cases.length - failed}/${cases.length} cases passed`);
  if (failed) process.exitCode = 1;
}

module.exports = {
  seedV1, readDatabase, selectLanguage, series, backup, library, start, download, selectFile,
  confirm, message, save, reopen, runCases,
};
