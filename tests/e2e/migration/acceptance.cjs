// Run from the project root after npm run build. CHROME_PATH is optional.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const { seedV1, readDatabase, selectLanguage } = require('../integrity/helpers.cjs');

async function checkMigrationFailure(browser, origin, originals, reason, spanish, english) {
  const page = await browser.newPage({ locale: 'es-ES' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(origin + 'manifest.webmanifest');
    const records = originals.slice(0, 2);
    if (reason === 'invalid') records[1] = { ...records[1], episode: 0 };
    if (reason === 'duplicate') {
      records[0] = { ...records[0], title: 'Café' };
      records[1] = { ...records[1], title: 'Cafe\u0301' };
    }
    await seedV1(page, records);
    const before = await readDatabase(page);
    assert.equal(before.version, 1);
    assert.equal(before.records.length, 2);
    if (reason === 'abort') {
      // Interrupt a valid migration after the first write.
      await page.addInitScript(() => {
        const update = IDBCursor.prototype.update;
        IDBCursor.prototype.update = function (record) {
          const request = update.call(this, record);
          request.addEventListener('success', () => request.transaction.abort());
          return request;
        };
      });
    }
    await page.goto(origin);
    const notice = page.locator('#announcement');
    await notice.filter({ hasText: spanish }).waitFor();
    await selectLanguage(page, 'en');
    assert.match(await notice.innerText(), english);
    await selectLanguage(page, 'es');
    assert.match(await notice.innerText(), spanish);
    assert.deepEqual(await readDatabase(page), before);
    await page.reload();
    await notice.filter({ hasText: spanish }).waitFor();
    assert.deepEqual(await readDatabase(page), before);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

async function run(browser, origin) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES' });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const fixture = (version) => path.resolve('tests/fixtures/backup-v' + version + '.json');
  const data = async (version) => JSON.parse(await fs.readFile(fixture(version), 'utf8')).series;
  await page.goto(origin + 'manifest.webmanifest');
  const originals = [...await data(3), ...await data(1), ...await data(2)];
  await checkMigrationFailure(browser, origin, originals, 'invalid',
    /algunos datos no son válidos.*No borres los datos/, /some data is invalid.*Don’t clear/);
  await checkMigrationFailure(browser, origin, originals, 'duplicate',
    /títulos duplicados.*No borres los datos/, /duplicate titles.*Don’t clear/);
  await checkMigrationFailure(browser, origin, originals, 'abort',
    /No se pudo abrir el almacenamiento/, /Couldn’t open local storage/);
  console.log('Invalid data, duplicate titles and interruption distinguished in ES/EN/ES, v1 database intact');
  await seedV1(page, originals);
  await page.goto(origin);
  const el = (id) => page.locator('#' + id);
  const field = (name) => page.locator('[name="' + name + '"]');
  const edit = () => el('edit-series').click();
  const save = async () => {
    await page.locator('[data-save-series]:visible').last().click();
    await el('detail-heading').waitFor();
  };
  const cancel = async () => {
    await page.locator('[data-cancel-edit]:visible').first().click();
    await el('detail-heading').waitFor();
  };
  const open = async (title) => {
    await page.goto(origin + '#');
    await page.locator('.series-card').filter({ has: page.getByText(title, { exact: true }) }).click();
    await el('detail-heading').waitFor();
  };
  await open('Control ambiguo');
  // Preserve record keys used by links and revisions used for concurrency checks.
  const migrated = await readDatabase(page);
  assert.equal(migrated.version, 2);
  const keys = migrated.records.map(({ id, revision, title }) => [id, revision, title]);
  assert.deepEqual(keys, originals.map((row, i) => [i + 1, 3, row.title]));
  assert.equal(await el('legacy-premiere-date').innerText(), '2027-03-12');
  assert.equal(await el('detail-premiere-date').innerText(), 'Fecha por confirmar');
  await open('Control v3');
  assert.equal(await el('detail-premiere-date').innerText(), '2027-03-12');
  assert.equal(await el('detail-progress').innerText(), 'S02E08');
  await edit();
  await field('personalStatus').selectOption('watching');
  assert.equal(await field('season').inputValue(), '2');
  assert.equal(await field('episode').inputValue(), '8');
  await cancel();
  assert.equal(await el('detail-progress').innerText(), 'S02E08');
  await edit();
  await field('personalStatus').selectOption('finished');
  assert.equal(await field('episode').inputValue(), '8');
  await field('personalStatus').selectOption('caughtUp');
  await field('personalStatus').selectOption('watching');
  await save();
  await page.reload();
  await el('detail-heading').waitFor();
  assert.equal(await el('detail-personal').innerText(), 'Viendo');
  assert.equal(await el('detail-progress').innerText(), 'S02E08');
  await edit();
  await field('season').fill('3');
  await field('episode').fill('');
  await field('productionStatus').selectOption('upcoming');
  assert.equal(await field('upcomingPremiere').inputValue(), '');
  await field('upcomingPremiere').fill('verano de 2027');
  await save();
  assert.equal(await el('detail-progress').innerText(), 'Temporada 3');
  assert.equal(await el('detail-premiere-date').innerText(), 'verano de 2027');
  await edit();
  await field('productionStatus').selectOption('renewed');
  assert.equal(await field('renewedPremiere').inputValue(), '');
  await field('renewedPremiere').fill('otoño de 2028');
  await field('productionStatus').selectOption('upcoming');
  assert.equal(await field('upcomingPremiere').inputValue(), 'verano de 2027');
  await field('productionStatus').selectOption('renewed');
  assert.equal(await field('renewedPremiere').inputValue(), 'otoño de 2028');
  await cancel();
  assert.equal(await el('detail-premiere-date').innerText(), 'verano de 2027');
  await edit();
  await field('productionStatus').selectOption('renewed');
  await field('renewedPremiere').fill('otoño de 2028');
  await save();
  await edit();
  await field('productionStatus').selectOption('airing');
  await save();
  assert.equal(await el('detail-premiere').isHidden(), true);
  await edit();
  await field('productionStatus').selectOption('renewed');
  assert.equal(await field('renewedPremiere').inputValue(), '');
  console.log('IndexedDB v1, premiere drafts, cancellation, progress and focus passed');

  await field('title').fill('The Office');
  assert.equal(await field('wikiQuery').inputValue(), 'The Office');
  const endpoint = '**/w/rest.php/v1/search/page?*';
  const candidates = [
    { key: 'The_Office_(serie_británica)', title: 'The Office (serie británica)', description: 'Serie británica' },
    { key: 'The_Office_(serie_estadounidense)', title: 'The Office (serie estadounidense)', description: 'Serie estadounidense' },
  ];
  await page.route(endpoint, route => route.fulfill({ json: { pages: candidates } }));
  const firstSearch = page.waitForRequest(endpoint);
  await el('wiki-search').click();
  const request = new URL((await firstSearch).url());
  assert.equal(request.hostname, 'es.wikipedia.org');
  assert.equal(request.searchParams.get('q'), 'The Office');
  const british = page.getByRole('button', { name: /The Office \(serie británica\)/ });
  await british.waitFor();
  assert.match(await el('wiki-results').innerText(), /estadounidense/i);
  assert.equal(await field('wikipediaUrl').inputValue(), '');
  await el('wiki-heading').evaluate((node) => node.scrollIntoView());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 390), true);
  for (const rect of await page.locator('.wiki-result').evaluateAll((buttons) =>
    buttons.map((b) => ({ left: b.getBoundingClientRect().left, right: b.getBoundingClientRect().right, fits: b.scrollWidth <= b.clientWidth })))) {
    assert.ok(rect.left >= 0 && rect.right <= 390 && rect.fits);
  }
  const captureDir = process.env.QA_CAPTURE_DIR || 'node_modules/.cache/seribookmark-screenshots/migration';
  await page.screenshot({ path: path.join(captureDir, 'wikipedia-390.png') });
  await british.click();
  const selected = await field('wikipediaUrl').inputValue();
  assert.equal(selected, 'https://es.wikipedia.org/wiki/The_Office_(serie_brit%C3%A1nica)');
  await save();
  assert.equal(await el('wiki-link').getAttribute('href'), selected);
  await edit();
  const corrected = 'https://en.wikipedia.org/wiki/The_Office_(British_TV_series)';
  await field('wikipediaUrl').fill(corrected);
  await field('wikiQuery').fill('The Office UK');
  assert.equal(await field('title').inputValue(), 'The Office');

  await page.unroute(endpoint);
  const single = [{ key: 'The_Office', title: 'The Office', description: 'Serie' }];
  const editions = [];
  await page.route(endpoint, (route) => {
    editions.push(new URL(route.request().url()).hostname);
    return route.fulfill({ json: { pages: single } });
  });
  await el('wiki-english').click();
  await page.locator('.wiki-result').waitFor();
  assert.deepEqual(editions, ['en.wikipedia.org']);
  async function changeLanguage(lang) {
    await selectLanguage(page, lang);
    assert.equal(await el('wiki-english').isVisible(), lang === 'es');
  }
  await changeLanguage('en');
  await field('wikiQuery').fill('The Office');
  await el('wiki-search').click();
  await page.locator('.wiki-result').waitFor();
  assert.deepEqual(editions, ['en.wikipedia.org', 'en.wikipedia.org']);
  assert.equal(await field('wikipediaUrl').inputValue(), corrected);
  await changeLanguage('es');
  await page.unroute(endpoint);
  await page.route(endpoint, (route) => route.fulfill({ json: { pages: [] } }));
  const spanishSearch = page.waitForRequest(endpoint);
  await el('wiki-search').click();
  assert.equal(new URL((await spanishSearch).url()).hostname, 'es.wikipedia.org');
  await page.getByText(/^Sin resultados\./).waitFor();
  await page.unroute(endpoint);
  await page.route(endpoint, (route) => route.abort());
  await el('wiki-search').click();
  await page.getByText(/^No se pudo consultar Wikipedia/).waitFor();
  await save();
  await edit();
  await context.setOffline(true);
  await el('wiki-search').click();
  await page.getByText(/^Sin conexión\./).waitFor();
  await field('wikipediaUrl').fill('');
  await save();
  assert.equal(await el('detail-wikipedia').isHidden(), true);
  await context.setOffline(false);
  await edit();
  await field('wikipediaUrl').fill(corrected);
  await save();
  console.log('Mock Wikipedia ES/EN/ES, manual edit, single match, no matches, error and offline save passed');

  await page.goto(origin + '#');
  const downloading = page.waitForEvent('download');
  if (!await el('export-backup').isVisible()) await el('backup-toggle').click();
  await el('export-backup').click();
  const backupPath = await (await downloading).path();
  const backup = JSON.parse(await fs.readFile(backupPath, 'utf8'));
  assert.equal(backup.version, 5);
  assert.equal(backup.series.find((s) => s.title === 'The Office').wikipediaUrl, corrected);
  async function restore(file, count) {
    await el('restore-file').setInputFiles(file);
    await el('restore-dialog').locator('[value="restore"]').click();
    await page.getByText(`Copia restaurada. ${count} en la biblioteca.`, { exact: true }).waitFor();
  }
  async function importFile(file) {
    await el('import-file').setInputFiles(file);
    await el('complete-fields').check();
    await el('import-dialog').locator('[value="import"]').click();
    await page.getByText(/^Series añadidas:/).waitFor();
  }
  for (const v of [1, 2, 3]) {
    await restore(fixture(v), v === 3 ? '3 series' : '1 serie');
    await importFile(fixture(v === 3 ? 1 : v + 1));
    await open('Control v' + v);
    assert.equal(await el('detail-progress').innerText(), 'S02E08');
    await page.goto(origin + '#');
  }
  await importFile({ name: 'v5.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await open('The Office');
  assert.equal(await el('wiki-link').getAttribute('href'), corrected);
  await page.goto(origin + '#');
  await restore(backupPath, '5 series');
  await open('The Office');
  assert.equal(await el('wiki-link').getAttribute('href'), corrected);
  await open('Control ambiguo');
  assert.equal(await el('legacy-premiere-date').innerText(), '2027-03-12');
  assert.deepEqual(errors, []);
  console.log('Reading v1–v3 and exporting, importing and restoring v5 passed');
}

(async () => {
  const { preview } = await import('vite');
  const server = await preview({ mode: 'production', preview: { host: '127.0.0.1', port: 0, open: false } });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
    console.log('Chromium', browser.version());
    await run(browser, server.resolvedUrls.local[0] + 'app/');
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
