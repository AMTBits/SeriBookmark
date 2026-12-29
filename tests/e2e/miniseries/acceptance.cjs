// Serve the local build on localhost before running this test.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');

const origin = process.env.PREVIEW_URL || 'http://127.0.0.1:4173/app/';
const oldRecord = {
  title: 'The Wire', season: 2, episode: 5, personalStatus: 'watching',
  productionStatus: 'ended', premiereText: '', legacyPremiereDate: '2020-06-11',
  notes: 'Mi nota', wikipediaUrl: 'https://en.wikipedia.org/wiki/The_Wire',
  services: [{ provider: 'hboMax', customName: '', use: 'available',
    allSeasons: false, seasonFrom: 1, seasonTo: 5 }],
};

async function run(browser, width) {
  const page = await browser.newPage({ locale: 'es-ES', viewport: { width, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const el = selector => page.locator(selector);
  const field = name => el('[name="' + name + '"]').first();
  const click = selector => el(selector).click();
  const mini = field('isMiniseries');
  const save = async () => {
    await el('[data-save-series]:visible').last().click();
    await el('#detail-heading').waitFor();
  };
  const upload = async (action, data) => {
    await el('#' + action + '-file').setInputFiles({
      name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
    });
    await click('#' + action + '-dialog button[value=' + action + ']');
    await el('#announcement').waitFor();
  };
  const download = async () => {
    if (!await el('#export-backup').isVisible()) await click('#backup-toggle');
    const pending = page.waitForEvent('download');
    await click('#export-backup');
    return JSON.parse(await fs.readFile(await (await pending).path(), 'utf8'));
  };
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await page.goto(origin);
  await el('#library-heading').waitFor();
  await upload('import', { format: 'series-tracker', version: 4, series: [oldRecord] });
  await click('.series-card');
  await el('#detail-heading').waitFor();
  assert.equal(await el('#detail-progress').innerText(), 'S02E05');
  await click('#edit-series');
  await mini.check();
  for (const name of ['season', 'seasonMode', 'seasonFrom', 'seasonTo']) assert.ok(await field(name).isHidden());
  await mini.uncheck();
  for (const name of ['season', 'seasonFrom', 'seasonTo']) assert.equal(await field(name).inputValue(), '');
  assert.equal(await field('seasonMode').inputValue(), 'unknown');
  assert.equal(await field('episode').inputValue(), '5');
  await el('[data-cancel-edit]:visible').last().click();
  await el('#detail-heading').waitFor();
  assert.equal(await el('#detail-progress').innerText(), 'S02E05');
  await click('#edit-series');
  await mini.check();
  await click('.preferences-toggle');
  await click('#language-choices [value=en]');
  assert.ok(await el('#preferences-panel').isHidden());
  assert.ok(await mini.isChecked());
  assert.equal(await field('provider').inputValue(), 'hboMax');
  await save();
  assert.equal(await el('#detail-progress').innerText(), 'Episode 5');
  assert.equal(await el('#detail-format').innerText(), 'Miniseries');
  assert.equal(await el('.service-list').innerText(), 'HBO Max');
  await fits();
  await click('#detail-back');
  await page.reload();
  await el('.series-card').waitFor();
  assert.equal(await el('.meta').innerText(), 'Miniseries · Episode 5');
  await click('.preferences-toggle');
  await click('#language-choices [value=es]');
  assert.ok(await el('#preferences-panel').isHidden());
  await click('#add-series');
  await field('title').fill('Gambito de dama');
  await mini.check();
  await field('personalStatus').selectOption('pending');
  await click('#add-service');
  await field('provider').selectOption('netflix');
  assert.ok(await field('seasonMode').isHidden());
  await fits();
  await save();
  await click('#detail-back');
  await click('#add-series');
  assert.ok(!await mini.isChecked());
  await field('title').fill('Dark');
  await field('season').fill('0');
  await field('episode').fill('3');
  await field('personalStatus').selectOption('pending');
  await click('#add-service');
  await field('provider').selectOption('netflix');
  await save();
  assert.equal(await el('#detail-progress').innerText(), 'S00E03');
  await click('#detail-back');
  await fits();
  if (width > 750) {
    await click('#miniseries-quick');
    assert.equal(await el('.series-card').count(), 2);
    await click('#clear-filters');
  }
  await click('#open-filters');
  await click('#format-options input');
  await click('#personal-options [value=pending]');
  await click('#platform-options [value=netflix]');
  assert.equal(await el('#apply-filters').innerText(), 'Ver 1 serie');
  await click('#apply-filters');
  assert.equal(await el('.series-title').innerText(), 'Gambito de dama');
  assert.equal(await el('.meta').innerText(), 'Miniserie');
  await click('.series-card');
  await click('#detail-back');
  await el('.series-card').waitFor();
  assert.equal(await el('.series-card').count(), 1);
  await el('.filter-chip').filter({ hasText: 'Solo miniseries' }).click();
  assert.equal(await el('.series-card').count(), 2);
  const backup = await download();
  assert.equal(backup.version, 5);
  assert.equal(backup.series.length, 3);
  assert.deepEqual(backup.series.find(s => s.title === oldRecord.title), {
    ...oldRecord, isMiniseries: true, season: null,
    services: [{ ...oldRecord.services[0], seasonFrom: null, seasonTo: null }],
  });
  await click('#clear-filters');
  await upload('restore', { ...backup, series: [] });
  await el('#empty-message').waitFor();
  await upload('restore', backup);
  await el('.series-card').first().waitFor();
  assert.deepEqual((await download()).series, backup.series);
  await upload('import', backup);
  assert.equal(await el('.series-card').count(), 3);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Miniseries OK', width);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  try {
    console.log(browser.version());
    for (const width of [360, 1280]) await run(browser, width);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
