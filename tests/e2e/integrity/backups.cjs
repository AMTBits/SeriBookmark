const assert = require('node:assert/strict');
const {
  series, backup, readDatabase, library, start, download, selectFile, confirm, message, save, reopen,
} = require('./helpers.cjs');

const source = {
  title: 'Alta\nNueva', personalStatus: 'watching', productionStatus: 'upcoming',
  season: 1, episode: 2, isMiniseries: false, premiereText: 'Abril\r\n2027',
  notes: '   Primera línea\r\n\r\n  Segundo párrafo   ',
  services: [{ provider: 'other', customName: 'Mi\rServicio', use: 'available',
    allSeasons: false, seasonFrom: null, seasonTo: null }],
  legacyPremiereDate: null, wikipediaUrl: 'http://es.wikipedia.org/wiki/Serie',
};
const expected = {
  ...source, title: 'Alta Nueva', premiereText: 'Abril 2027',
  wikipediaUrl: 'https://es.wikipedia.org/wiki/Serie',
  notes: 'Primera línea\n\n  Segundo párrafo',
  services: [{ ...source.services[0], customName: 'Mi Servicio' }],
};

// Add an entry with the C01 line breaks alongside the matching record in each version.
function sample(version) {
  const { isMiniseries, premiereText, legacyPremiereDate, wikipediaUrl, services, ...basic } = source;
  const text = { ...basic };
  if (version >= 2) text.services = services;
  if (version === 3) text.premiere = null;
  if (version >= 4) Object.assign(text, { premiereText, legacyPremiereDate, wikipediaUrl });
  if (version === 5) text.isMiniseries = isMiniseries;

  const normalized = {
    ...expected, services: version >= 2 ? expected.services : [],
    premiereText: version >= 4 ? expected.premiereText : '', wikipediaUrl: version >= 4 ? expected.wikipediaUrl : '',
  };
  if (version <= 3) {
    const fixture = require('../../fixtures/backup-v' + version + '.json');
    const rows = fixture.series.map(({ premiere, ...record }) => series(record.title, record));
    if (version === 3) {
      rows[0].premiereText = '2027-03-12';
      rows[1].legacyPremiereDate = '2027-03-12';
    }
    return { copy: backup([...fixture.series, text], version), rows: [...rows, normalized] };
  }
  const control = series('Control v' + version, {
    productionStatus: 'upcoming', season: 0, episode: 8, notes: 'Especial', legacyPremiereDate: '2027-03-12',
  });
  const rows = [control, normalized];
  const input = [{ ...control }, text];
  if (version === 4) delete input[0].isMiniseries;
  if (version === 5) {
    const extra = [series('Miniserie', { isMiniseries: true, episode: 5 }), series('Mínima')];
    rows.push(...extra);
    input.push(...extra);
  }
  return { copy: backup(input, version), rows };
}

function matrix(version, action, complete = false) {
  return async (page, origin) => {
    const { copy, rows } = sample(version);
    const local = series('Solo local', { notes: 'Nota propia' });
    const match = series(rows[0].title.toUpperCase(), { notes: 'No sustituir', personalStatus: 'watching' });
  const merged = {
    ...rows[0], title: match.title, notes: match.notes, personalStatus: match.personalStatus,
    legacyPremiereDate: match.legacyPremiereDate,
  };
    const target = action === 'restore' ? rows : [local, complete ? merged : match, ...rows.slice(1)];
    await start(page, origin, [local, match]);
    await selectFile(page, action, copy);
    await confirm(page, action, complete);
    if (action === 'restore') {
      await message(page, /^Copia restaurada\./);
    } else {
      await message(page, /^Series añadidas:/);
      assert.equal(await page.locator('#announcement').innerText(),
        `Series añadidas: ${rows.length - 1}. Fichas completadas: ${Number(complete)}. Coincidencias sin cambios: ${Number(!complete)}.`);
    }
    const before = (await download(page)).series;
    assert.deepEqual(before, target);
    await reopen(page, target);

    const card = page.locator('.series-card').filter({ hasText: expected.title });
    await card.click();
    await page.locator('#edit-series').click();
    await page.locator('[name=episode]').fill('3');
    await save(page);
    await page.locator('#detail-back').click();
    await library(page);
    const after = before.map(row => row.title === expected.title ? { ...row, episode: 3 } : row);
    assert.deepEqual((await download(page)).series, after);
    await reopen(page, after);
    const stored = await readDatabase(page);
    const { records } = stored;
    const edited = records.find(row => row.title === expected.title);
    assert.equal(edited.normalizedTitle, 'alta nueva');
    assert.equal(edited.revision, 2);
    if (action === 'import') {
      assert.equal(records[1].revision, complete ? 4 : 3);
      await selectFile(page, action, backup([{ ...source, title: 'ALTA\r\nNUEVA' }]));
      await confirm(page, action);
      await message(page, /^Series añadidas: 0\. Fichas completadas: 0\. Coincidencias sin cambios: 1\./);
      assert.deepEqual((await download(page)).series, after);
    }
    const context = page.context();
    await page.close();
    const next = await context.newPage();
    await start(next, origin);
    assert.deepEqual(await readDatabase(next), stored);
    assert.deepEqual((await download(next)).series, after);
  };
}

function rejected(action) {
  return async (page, origin) => {
    await start(page, origin, [expected]);
    const initial = await readDatabase(page);
    for (const [rows, encoding, warning] of [
      [[{ ...source, title: 'Otra\nSerie' }, { ...expected, title: 'OTRA SERIE' }], 'utf8', /Ficha 2\..*duplicado/],
      [[{ ...expected, title: 'Peña', notes: 'Café' }], 'latin1', /caracteres dañados o utiliza una codificación incompatible/],
    ]) {
      await selectFile(page, action, backup(rows), encoding);
      await message(page, warning);
      assert.equal(await page.locator('dialog[open]').count(), 0);
      assert.deepEqual(await readDatabase(page), initial);
      await reopen(page, [expected]);
    }
  };
}

function cancel(action) {
  return async (page, origin) => {
    await start(page, origin, [expected]);
    const initial = await readDatabase(page);
    await selectFile(page, action, backup([]));
    await page.locator('#' + action + '-dialog [value=cancel]').click();
    await message(page, /cancelada\./);
    assert.deepEqual(await readDatabase(page), initial);
    await selectFile(page, action, backup([]));
    await confirm(page, action);
    await message(page, action === 'import' ? /^Series añadidas: 0\./ : /^Copia restaurada\./);
    await reopen(page, action === 'import' ? [expected] : []);
  };
}

async function legacyEditor(page, origin) {
  const legacy = { ...source, normalizedTitle: 'alta nueva', id: 27, revision: 6 };
  const records = async () => (await readDatabase(page)).records;
  await start(page, origin, [legacy]);
  await page.locator('.series-card').click();
  await page.locator('#edit-series').click();
  await page.locator('#editor-heading').waitFor();
  assert.equal(await page.locator('[name=title]').inputValue(), expected.title);
  assert.equal(await page.locator('[name=upcomingPremiere]').inputValue(), expected.premiereText);
  assert.equal(await page.locator('[name=customName]').inputValue(), expected.services[0].customName);
  assert.equal(await page.locator('[name=notes]').inputValue(), expected.notes);
  assert.deepEqual(await records(), [legacy]);
  await page.locator('[data-cancel-edit]:visible').last().click();
  await page.locator('#detail-heading').waitFor();
  assert.deepEqual(await records(), [legacy]);

  await page.locator('#edit-series').click();
  await page.locator('[name=episode]').fill('3');
  await save(page);
  const saved = { ...legacy, ...expected, episode: 3, revision: 7 };
  assert.deepEqual(await records(), [saved]);
  await page.locator('#detail-back').click();
  await page.locator('#library-heading').waitFor();
  await selectFile(page, 'import', backup([source]));
  await confirm(page, 'import');
  await page.locator('#announcement').filter({ hasText: /Coincidencias sin cambios: 1\./ }).waitFor();
  await page.reload();
  await page.locator('#library-heading').waitFor();
  assert.deepEqual(await records(), [saved]);
}

async function removeLegacyDate(page, origin) {
  const current = series('Prueba', { productionStatus: 'renewed', premiereText: 'Otoño de 2027' });
  const original = { ...current, legacyPremiereDate: '2021-01-02' };
  await start(page, origin, [original]);
  const copy = await download(page);
  await page.click('.series-card');
  await page.click('#edit-series');
  const remove = page.getByRole('checkbox', { name: 'Quitar fecha heredada' });
  assert.equal(await page.innerText('#editor-legacy-date'), original.legacyPremiereDate);
  await remove.check();
  await page.click('#editor-back');
  await page.click('#discard-dialog [value=keep]');
  assert.ok(await remove.isChecked());
  await page.locator('[data-cancel-edit]:visible').last().click();
  await page.locator('#detail').waitFor();
  assert.equal(await page.innerText('#legacy-premiere-date'), original.legacyPremiereDate);
  await page.click('#edit-series');
  assert.equal(await remove.isChecked(), false);
  await remove.check();
  await save(page);
  assert.equal(await page.isVisible('#legacy-premiere'), false);
  assert.equal(await page.innerText('#detail-premiere-date'), current.premiereText);
  await page.click('#edit-series');
  await page.locator('#editor').waitFor();
  assert.equal(await page.isVisible('#editor-legacy'), false);
  await page.click('#editor-back');
  await page.click('#detail-back');
  await library(page);
  const v3 = backup([{
    title: current.title, personalStatus: null, productionStatus: 'airing', season: null, episode: null,
    notes: '', services: [], premiere: { status: 'confirmed', date: original.legacyPremiereDate },
  }], 3);
  for (const data of [v3, copy]) {
    await selectFile(page, 'import', data);
    await confirm(page, 'import', true);
    await message(page, /Fichas completadas: 0\. Coincidencias sin cambios: 1\./);
    await reopen(page, [current]);
  }
}

const imports = [];
const restores = [];
for (let version = 1; version <= 5; version++) {
  imports.push(['C01 · add v' + version, matrix(version, 'import')]);
  imports.push(['C01 · fill gaps v' + version, matrix(version, 'import', true)]);
  restores.push(['C01 · replace v' + version, matrix(version, 'restore')]);
}
for (const [action, cases] of [['import', imports], ['restore', restores]]) {
  cases.push([action + ' · duplicates and invalid encoding', rejected(action)]);
  cases.push([action + ' · cancel and confirm an empty backup', cancel(action)]);
}

module.exports = {
  imports, restores,
  legacy: [
    ['D02 · Open, cancel, edit and reimport without duplicates', legacyEditor],
    ['CC-004 · Remove the legacy date and fill gaps from v3 and v5 backups', removeLegacyDate],
  ],
};
