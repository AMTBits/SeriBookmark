import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BackupEncodingError, createBackup, readBackup, readBackupFile } from '../src/series-backup.js';

const first = {
  id: 42,
  revision: 3,
  normalizedTitle: 'defiance',
  isMiniseries: false,
  title: 'Defiance',
  personalStatus: null,
  productionStatus: null,
  season: 2,
  episode: null,
  notes: 'Capítulo por confirmar. 🎬',
  services: [],
  premiereText: '',
  legacyPremiereDate: null,
  wikipediaUrl: '',
};
const second = {
  ...first,
  normalizedTitle: 'especiales',
  title: 'Especiales',
  personalStatus: 'watching',
  productionStatus: 'ended',
  season: 0,
  episode: 3,
  services: [{
    provider: 'other', customName: 'Mi plataforma', use: 'watched',
    allSeasons: false, seasonFrom: 1, seasonTo: 3,
  }],
  legacyPremiereDate: '2027-03-12',
  wikipediaUrl: 'https://no.wikipedia.org/wiki/The_Office',
};

test('UTF-8 decoding preserves intentional replacement characters with and without a BOM', async () => {
  const text = createBackup([{ ...first, title: 'Peña', notes: 'Café � 🎬' }]);
  for (const prefix of ['', '\uFEFF']) {
    assert.deepEqual(await readBackupFile(new Blob([prefix, text])), readBackup(text));
  }
});

test('Reject corrupted bytes and Latin-1 even if substitution yields valid JSON', async () => {
  const text = createBackup([{ ...first, title: 'Peña', notes: 'Café' }]);
  const damaged = Buffer.from(text);
  damaged[damaged.indexOf('ñ')] = 0xff;
  for (const bytes of [damaged, Buffer.from(text, 'latin1')]) {
    const file = new Blob([bytes]);
    assert.match(readBackup(await file.text())[0].title, /�/);
    await assert.rejects(readBackupFile(file), BackupEncodingError);
  }
});

test('Distinguish file and JSON errors from invalid encoding', async () => {
  const failure = new Error('Read error');
  await assert.rejects(readBackupFile({ arrayBuffer: async () => { throw failure; } }), error => error === failure);
  await assert.rejects(readBackupFile(new Blob(['{"version":'])), /JSON válido/);
});

test('Versioned backups preserve every record', () => {
  const at = new Date('2026-11-29T12:00:00Z');
  const text = createBackup([first, second], at);
  const copy = JSON.parse(text);
  assert.equal(copy.format, 'series-tracker');
  assert.equal(copy.version, 5);
  assert.equal(copy.exportedAt, at.toISOString());
  assert.equal(copy.series[0].id, undefined);
  assert.equal(copy.series[0].revision, undefined);
  assert.deepEqual(readBackup(text), [first, second].map(({ id, revision, ...record }) => record));
  assert.deepEqual(readBackup(createBackup([])), []);
});

function fixture(version) {
  return readFileSync(new URL(`./fixtures/backup-v${version}.json`, import.meta.url), 'utf8');
}

test('Reading a backup normalizes editor line breaks and preserves note paragraphs', () => {
  for (const newline of ['\n', '\r\n', '\r']) {
    const source = {
      ...second, title: 'Alta' + newline + 'Nueva', productionStatus: 'upcoming',
      premiereText: 'Abril' + newline + '2027', notes: '  Uno' + newline + newline + '  Dos  ',
      services: [{ ...second.services[0], customName: 'Mi' + newline + 'Servicio' }],
    };
    const text = createBackup([source]);
    const [record] = readBackup(text);
    assert.equal(record.title, 'Alta Nueva');
    assert.equal(record.normalizedTitle, 'alta nueva');
    assert.equal(record.premiereText, 'Abril 2027');
    assert.equal(record.services[0].customName, 'Mi Servicio');
    assert.equal(record.notes, 'Uno\n\n  Dos');
    assert.deepEqual(readBackup(createBackup([record])), [record]);
    assert.equal(JSON.parse(text).series[0].title, source.title);
  }
});

test('Preserve internal spaces and distinguish separate words from joined words', () => {
  const record = { ...second, title: 'Alta  Nueva', productionStatus: 'renewed',
    premiereText: 'Abril  2027', notes: 'Una  nota\n\n  Otra',
    services: [{ ...second.services[0], customName: 'Mi  Servicio' }] };
  const copy = createBackup([record, { ...first, title: 'AltaNueva' }]);
  assert.deepEqual(JSON.parse(createBackup(readBackup(copy))).series, JSON.parse(copy).series);
  const duplicate = createBackup([record, { ...first, title: 'ALTA\r\nNUEVA' }]);
  assert.throws(() => readBackup(duplicate), /Ficha 2.*duplicado/);
});

test('Text normalization cannot make invalid fields valid', () => {
  for (const changes of [
    { title: '\r\n' }, { title: 23 }, { notes: null }, { premiereText: [] },
    { services: [null] }, { services: [{ ...second.services[0], customName: '\n' }] },
    { services: [{ ...second.services[0], customName: 23 }] },
  ]) {
    assert.throws(() => readBackup(createBackup([{ ...second, ...changes }])), /Ficha 1\./);
  }
});

for (const version of [1, 2, 3]) {
  test(`Backup v${version} retains its contents in v5`, () => {
    const records = readBackup(fixture(version));
    assert.deepEqual(readBackup(createBackup(records)), records);
    for (const [i, record] of JSON.parse(fixture(version)).series.entries()) {
      const { premiere, services = [], ...original } = record;
      assert.deepEqual(records[i], {
        ...original, normalizedTitle: record.title.toLowerCase(), services, wikipediaUrl: '', isMiniseries: false,
        premiereText: record.productionStatus === 'renewed' ? premiere?.date ?? '' : '',
        legacyPremiereDate: record.productionStatus !== 'renewed' ? premiere?.date ?? null : null,
      });
    }
  });
}

test('An invalid legacy date invalidates the entire backup', () => {
  const backup = JSON.parse(fixture(3));
  backup.series[1].premiere.date = '2027-02-29';
  assert.throws(() => readBackup(JSON.stringify(backup)), /Ficha 2.*fecha válida/);
});

test('A v4 backup retains premiere types and a separate legacy date', () => {
  const records = [
    { ...first, productionStatus: 'upcoming', premiereText: 'verano de 2027' },
    { ...second, productionStatus: 'renewed', premiereText: 'primavera de 2028' },
  ];
  const legacy = records.map(({ id, revision, normalizedTitle, isMiniseries, ...record }) => record);
  const expected = records.map(({ id, revision, ...record }) => record);
  const v4 = { format: 'series-tracker', version: 4, series: legacy };
  assert.deepEqual(readBackup(JSON.stringify(v4)), expected);
  assert.deepEqual(readBackup(createBackup(legacy)), expected);
  assert.deepEqual(readBackup(createBackup(expected)), expected);
  v4.series[0].isMiniseries = true;
  assert.throws(() => readBackup(JSON.stringify(v4)), /campos/i);
  assert.throws(() => readBackup(createBackup([{ ...records[0], productionStatus: 'airing' }])), /Ficha 1.*estreno/);
  assert.throws(() => readBackup(createBackup([{ ...first, wikipediaUrl: 'https://example.org/wiki/A' }])), /Ficha 1.*Wikipedia/);
});

test('Reject foreign formats, unknown versions and malformed JSON', () => {
  assert.throws(() => readBackup('{"version":'), /JSON válido/);
  assert.throws(() => readBackup('[]'), /copia de SeriBookmark/);
  assert.throws(() => readBackup('{"format":"series-tracker","version":6}'), /versión/);
});

test('v5 preserves miniseries and requires a boolean flag with no hidden seasons', () => {
  const mini = { ...first, isMiniseries: true, season: null, episode: 3 };
  const copy = JSON.parse(createBackup([second, mini]));
  const [, restored] = readBackup(JSON.stringify(copy));
  assert.equal(restored.isMiniseries, true);
  assert.equal(restored.episode, 3);
  assert.equal(restored.season, null);
  for (const change of [
    { isMiniseries: 'false' }, { isMiniseries: null }, { isMiniseries: undefined },
    { season: 0 }, { services: second.services },
    { services: [{ ...second.services[0], allSeasons: true, seasonFrom: null, seasonTo: null }] },
  ]) {
    const invalid = structuredClone(copy);
    Object.assign(invalid.series[1], change);
    assert.throws(() => readBackup(JSON.stringify(invalid)), /Ficha 2/);
  }
});

test('Reject the whole backup if a later record is invalid or duplicated', () => {
  assert.throws(() => readBackup(createBackup([first, { ...second, episode: '3' }])), /Ficha 2.*episodio/i);
  assert.throws(() => readBackup(createBackup([first, { ...second, title: ' DEFIANCE ' }])), /Ficha 2.*duplicado/i);
  const copy = JSON.parse(createBackup([first]));
  delete copy.series[0].notes;
  assert.throws(() => readBackup(JSON.stringify(copy)), /Ficha 1.*campos/i);
  assert.throws(() => readBackup(createBackup([first, {
    ...second, services: [{ ...second.services[0], seasonFrom: 4 }],
  }])), /Ficha 2.*Servicio 1.*Revisa las temporadas/i);
});
