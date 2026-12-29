const assert = require('node:assert/strict');
const { start, series, readDatabase, selectLanguage, save } = require('../integrity/helpers.cjs');

const available = {
  provider: 'netflix', customName: '', use: 'available', allSeasons: false, seasonFrom: null, seasonTo: null,
};
const watched = { ...available, provider: 'other', customName: 'Mi canal', use: 'watched' };

async function add(page, provider, mode) {
  await page.locator('#add-service').click();
  const row = page.locator('.service-row').last();
  await row.locator('[name=provider]').selectOption(provider);
  if (mode) await row.locator('[name=seasonMode]').selectOption(mode);
  return row;
}

async function edit(page) {
  await page.locator('#edit-series').click();
  await page.locator('#editor-heading').waitFor();
}

async function rows(page, origin) {
  await start(page, origin);
  await page.locator('#add-series').click();
  await page.locator('[name=title]').fill('Estudio');
  for (const season of ['0', '3']) {
    const row = await add(page, 'netflix', 'single');
    await row.locator('[name=seasonFrom]').fill(season);
  }
  const custom = await add(page, 'other', 'range');
  await custom.locator('[name=customName]').fill('Mi canal');
  await custom.locator('[name=use]').selectOption('watched');
  await custom.locator('[name=seasonFrom]').fill('1');
  await custom.locator('[name=seasonTo]').fill('4');
  for (const lang of ['en', 'es']) {
    await selectLanguage(page, lang);
    assert.equal(await custom.locator('[name=provider] option:checked').textContent(),
      lang === 'en' ? 'Other service' : 'Otro servicio');
    assert.equal(await custom.locator('[name=seasonTo]').inputValue(), '4');
  }
  await save(page);
  assert.deepEqual(await page.locator('.service-list li').allTextContents(), [
    'Netflix · Especiales (T0)', 'Netflix · Temporada 3', 'Mi canal · Temporadas 1–4',
  ]);
  const range = { ...watched, seasonFrom: 1, seasonTo: 4 };
  assert.deepEqual((await readDatabase(page)).records[0].services, [
    { ...available, seasonFrom: 0, seasonTo: 0 }, { ...available, seasonFrom: 3, seasonTo: 3 }, range,
  ]);
  await edit(page);
  const entries = page.locator('.service-row');
  await entries.nth(1).locator('[data-remove-service]').click();
  await entries.first().locator('[name=seasonMode]').selectOption('all');
  await entries.last().locator('[name=provider]').selectOption('filmin');
  await entries.last().locator('[name=seasonMode]').selectOption('unknown');
  await save(page);
  assert.deepEqual((await readDatabase(page)).records[0].services, [
    { ...available, allSeasons: true }, { ...available, provider: 'filmin', use: 'watched' },
  ]);
  await page.locator('#detail-back').click();
  await page.locator('#add-series').click();
  await page.locator('#editor-heading').waitFor();
  assert.equal(await entries.count(), 0);
}

async function validation(page, origin) {
  await start(page, origin);
  await page.locator('#add-series').click();
  await page.locator('[name=title]').fill('Faro');
  const row = await add(page, 'other', 'range');
  await row.locator('[name=use]').selectOption('watched');
  await row.locator('[name=customName]').fill('   ');
  await row.locator('[name=seasonFrom]').fill('3');
  await row.locator('[name=seasonTo]').fill('2');
  const submit = page.locator('[data-save-series]:visible').last();
  await submit.click();
  await page.locator('#form-error').filter({ hasText: /plataforma personalizada/ }).waitFor();
  await row.locator('[name=customName]').fill('Mi canal');
  await submit.click();
  await page.locator('#form-error').filter({ hasText: /temporadas/ }).waitFor();
  assert.deepEqual((await readDatabase(page)).records, []);
  await row.locator('[name=seasonTo]').fill('3');
  await save(page);
  assert.deepEqual((await readDatabase(page)).records[0].services, [
    { ...watched, seasonFrom: 3, seasonTo: 3 },
  ]);
  await edit(page);
  assert.equal(await row.locator('[name=seasonMode]').inputValue(), 'single');
}

async function format(page, origin) {
  await start(page, origin, [series('Sol', {
    season: 0, episode: 3, services: [{ ...available, allSeasons: true }, { ...watched, seasonFrom: 0, seasonTo: 2 }],
  })]);
  const original = await readDatabase(page);
  await page.locator('.series-card').click();
  await edit(page);
  const mini = page.locator('[name=isMiniseries]');
  await mini.check();
  await add(page, 'hulu');
  for (const field of ['season', 'seasonMode', 'seasonFrom', 'seasonTo']) {
    assert.equal(await page.locator('[name=' + field + ']:enabled').count(), 0);
    assert.equal(await page.locator('[name=' + field + ']:visible').count(), 0);
  }
  await mini.uncheck();
  assert.deepEqual(await page.locator('[name=seasonMode]').evaluateAll(nodes => nodes.map(n => n.value)),
    ['unknown', 'unknown', 'unknown']);
  for (const field of ['season', 'seasonFrom', 'seasonTo']) {
    assert.ok(await page.locator('[name=' + field + ']').evaluateAll(nodes => nodes.every(n => n.value === '')));
  }
  await page.locator('[data-cancel-edit]:visible').first().click();
  await page.locator('#detail-heading').waitFor();
  assert.deepEqual(await readDatabase(page), original);
  await edit(page);
  await mini.check();
  await add(page, 'hulu');
  await save(page);
  const [record] = (await readDatabase(page)).records;
  assert.equal(record.isMiniseries, true);
  assert.equal(record.season, null);
  assert.equal(record.episode, 3);
  assert.deepEqual(record.services, [available, watched, { ...available, provider: 'hulu' }]);
}

module.exports = [
  ['Services · repeated services, history, languages, editing and reset', rows],
  ['Services · custom name, inverted range and correction', validation],
  ['Services · change format, cancel and create a miniseries', format],
];
