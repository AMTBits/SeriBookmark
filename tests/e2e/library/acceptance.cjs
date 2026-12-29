// Start npm run preview on 127.0.0.1:4173 first.
const assert = require('node:assert/strict');
const { runCases } = require('../integrity/helpers.cjs');
const { persistence, conflicts } = require('../integrity/library.cjs');
const { chromium } = require('playwright');

const origin = process.env.PREVIEW_URL || 'http://127.0.0.1:4173/app/';
const backupFile = (data) => ({
  name: 'control.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
});

async function benchmark(page) {
  const series = Array.from({ length: 1000 }, (_, i) => ({
    title: 'Serie ' + (i + 1), notes: i % 4 ? 'Recomendada' : 'Pendiente de revisar',
    season: 2, episode: 3, personalStatus: i % 2 ? 'watching' : 'pending', productionStatus: 'renewed',
    services: [{ provider: i % 2 ? 'netflix' : 'filmin', use: 'available', customName: '',
      allSeasons: true, seasonFrom: null, seasonTo: null }],
  }));
  await page.goto(origin);
  await page.locator('#library-heading').waitFor();
  await page.locator('#import-file').setInputFiles(backupFile({ format: 'series-tracker', version: 2, series }));
  await page.locator('#import-dialog [value=import]').click();
  await page.getByText('1000 series', { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  const samples = await page.evaluate(() => {
    const search = document.querySelector('#search');
    const list = document.querySelector('#series-list');
    const data = [];
    for (let round = 0; round < 6; round++) {
      for (const [query, expected] of [['s', 1000], ['se', 1000], ['serie 10', 12], ['Filmin', 500], ['', 1000]]) {
        search.value = query;
        const start = performance.now();
        search.dispatchEvent(new Event('input', { bubbles: true }));
        list.getBoundingClientRect(); // Include layout time.
        if (list.childElementCount !== expected) throw new Error('Incorrect count for ' + query);
        if (round) data.push({ query, ms: performance.now() - start });
      }
    }
    return data;
  });
  for (const query of new Set(samples.map(sample => sample.query))) {
    const times = samples.filter(sample => sample.query === query).map(sample => sample.ms).sort((a, b) => a - b);
    console.log(JSON.stringify(query || '(empty)'), times[2].toFixed(1), 'ms (median of 5)');
  }
}

async function keyboard(page) {
  await page.goto(origin);
  await page.locator('#library-heading').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true,
    'Opening the library must preserve the initial browser focus');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.brand:focus-visible').count(), 1);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.preferences-toggle:focus-visible').count(), 1);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#add-series:focus-visible').count(), 1);
  await page.keyboard.press('Enter');
  await page.locator('#editor-heading:focus').waitFor();
  assert.equal(await page.locator('#editor-heading').evaluate(node => getComputedStyle(node).outlineStyle), 'none');
  await page.reload();
  await page.locator('#editor-heading').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
  console.log('Tab order, editor access and focus after reload passed.');
}

(async () => {
  const cases = new Map([
    ['--keyboard', [['Keyboard', keyboard]]],
    ['--data', [...persistence, ...conflicts]],
    ['--benchmark', [['Search benchmark', benchmark]]],
  ]);
  const args = process.argv.slice(2);
  if (args.some(arg => !cases.has(arg))) throw new Error('Options: --keyboard, --data, --benchmark');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    console.log('Chromium', browser.version(), origin);
    const selected = args.length ? args : ['--keyboard', '--data'];
    await runCases(browser, origin, selected.flatMap(name => cases.get(name)));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
