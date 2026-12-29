import test from 'node:test';
import assert from 'node:assert/strict';
import { completeEmptyFields, formatProgress, migrateLegacySeries, normalizeSeriesText, normalizeTitle, readSeriesForm } from '../src/series.js';
import { ValidationError } from '../src/validation-error.js';
import { formatServiceSeasons, serviceName } from '../src/series-services.js';

function formValues(overrides = {}) {
  return new Map(Object.entries({
    title: ' Severance ',
    personalStatus: '',
    productionStatus: '',
    season: '',
    episode: '',
    notes: '',
    ...overrides,
  }));
}

test('Preparing editor text preserves the legacy record and revision', () => {
  const original = {
    id: 27, revision: 6, title: 'Alta\nNueva', normalizedTitle: 'alta nueva',
    premiereText: 'Abril\r\n2027', notes: '  Uno\r\n\r\n  Dos  ',
    services: [{ provider: 'other', customName: 'Mi\rServicio' }],
  };
  const before = structuredClone(original);
  const draft = normalizeSeriesText(original);
  assert.deepEqual(original, before);
  assert.deepEqual(draft, {
    ...before, title: 'Alta Nueva', premiereText: 'Abril 2027', notes: 'Uno\n\n  Dos',
    services: [{ provider: 'other', customName: 'Mi Servicio' }],
  });
  assert.equal(normalizeTitle(draft.title), original.normalizedTitle);
  assert.deepEqual(normalizeSeriesText(draft), draft);
});

test('Migration identifies validation errors and affected fields', () => {
  const record = { title: 'Serie', personalStatus: null, productionStatus: null, season: 1, episode: 8, notes: '' };
  assert.equal(migrateLegacySeries(record).episode, 8);
  for (const invalid of [
    { episode: 0 }, { premiere: { status: 'confirmed', date: '2027-02-29' } },
    { services: [null] }, { wikipediaUrl: 'https://example.org/wiki/Serie' },
  ]) {
    assert.throws(() => migrateLegacySeries({ ...record, ...invalid }), ValidationError);
  }
});

test('A title alone is enough to save a series', () => {
  const series = readSeriesForm(formValues());
  assert.equal(series.title, 'Severance');
  assert.equal(series.personalStatus, null);
  assert.equal(series.productionStatus, null);
  assert.equal(series.season, null);
  assert.equal(series.episode, null);
  assert.throws(() => readSeriesForm(formValues({ title: '   ' })), /título/);
});

test('An empty episode is stored as missing', () => {
  const series = readSeriesForm(formValues({ season: '2' }));
  assert.equal(series.episode, null);
  assert.equal(formatProgress(series), 'Temporada 2');
  assert.equal(formatProgress(readSeriesForm(formValues({ season: '0', episode: '3' }))), 'S00E03');
  assert.throws(() => readSeriesForm(formValues({ episode: '0' })), /episodio/);
});

test('The editor checks digits before numeric conversion', () => {
  for (const [field, values] of [
    ['season', ['1000', '0000', '1e2', '1.0', ' 2', '-1', '+2']],
    ['episode', ['100000', '000001', '00000', '2e3', '3.0', '-1', '1a']],
  ]) {
    for (const value of values) {
      assert.throws(() => readSeriesForm(formValues({ [field]: value })),
        error => error instanceof ValidationError && error.fields[0] === field);
    }
  }
  const record = readSeriesForm(formValues({ season: '000', episode: '00001' }));
  assert.equal(formatProgress(record), 'S00E01');
});

test('The editor preserves only the original long values from the same record', () => {
  const original = { season: 1234, episode: 100000, legacyPremiereDate: '2000-01-01' };
  const values = formValues({ season: '1234', episode: '100000' });
  const record = readSeriesForm(values, [], original);
  assert.equal(record.season, original.season);
  assert.equal(record.episode, original.episode);
  assert.equal(record.legacyPremiereDate, original.legacyPremiereDate);
  values.set('episode', '100001');
  assert.throws(() => readSeriesForm(values, [], original), ValidationError);
});

test('Watch and production statuses are independent', () => {
  const series = readSeriesForm(formValues({ productionStatus: 'unknown' }));
  assert.equal(series.personalStatus, null);
  assert.equal(series.productionStatus, 'unknown');
  assert.equal(normalizeTitle(' A  Serie '), normalizeTitle('a serie'));
});

test('Import fills empty fields while retaining partial progress and local values', () => {
  const current = readSeriesForm(formValues({
    personalStatus: 'watching',
    season: '0',
  }));
  const imported = readSeriesForm(formValues({
    title: 'severance',
    personalStatus: 'finished',
    productionStatus: 'ended',
    season: '2',
    episode: '3',
    notes: 'Notas de la copia',
  }));

  const completed = completeEmptyFields(current, imported);
  assert.deepEqual(completed, {
    ...current,
    productionStatus: 'ended',
    notes: 'Notas de la copia',
  });
  assert.equal(completeEmptyFields(completed, imported), null);
});

test('Import copies progress as a unit when both values are missing', () => {
  const current = readSeriesForm(formValues({ notes: 'Notas locales' }));
  const imported = readSeriesForm(formValues({ season: '0', episode: '3', notes: 'Notas antiguas' }));

  assert.deepEqual(completeEmptyFields(current, imported), { ...current, season: 0, episode: 3 });
  const partial = { ...current, episode: 1 };
  assert.equal(completeEmptyFields(partial, imported), null);
});

const available = {
  provider: 'netflix', customName: '', use: 'available',
  allSeasons: false, seasonFrom: null, seasonTo: null,
};
const watched = {
  ...available, provider: 'other', customName: 'Mi plataforma', use: 'watched',
  seasonFrom: 0, seasonTo: 2,
};

test('Miniseries keep episodes and services but discard seasons even with disabled fields', () => {
  const values = formValues({ isMiniseries: 'on', season: '2', episode: '3' });
  const mini = readSeriesForm(values, [watched, { ...available, allSeasons: true }]);
  assert.equal(mini.isMiniseries, true);
  assert.equal(mini.season, null);
  assert.equal(formatProgress(mini), 'Episodio 3');
  assert.deepEqual(mini.services, [{ ...watched, seasonFrom: null, seasonTo: null }, available]);
  values.delete('season');
  assert.equal(readSeriesForm(values).season, null);
  assert.equal(readSeriesForm(formValues()).isMiniseries, false);
});

test('Filling gaps preserves the local format and keeps specials distinct from regular episodes', () => {
  const local = readSeriesForm(formValues({ isMiniseries: 'on' }));
  const special = readSeriesForm(formValues({ season: '0', episode: '3' }), [watched]);
  assert.deepEqual(completeEmptyFields(local, special), {
    ...local, services: [{ ...watched, seasonFrom: null, seasonTo: null }],
  });
  const mini = readSeriesForm(formValues({ isMiniseries: 'on', episode: '3' }));
  assert.deepEqual(completeEmptyFields(local, mini), mini);
  const regular = readSeriesForm(formValues());
  assert.deepEqual(completeEmptyFields(regular, mini), { ...regular, episode: 3 });
});

test('Distinguish a single season, a range, all seasons and unspecified seasons', () => {
  const services = readSeriesForm(formValues(), [
    available,
    { ...watched, customName: ' Mi plataforma ' },
    { ...available, seasonFrom: 4, seasonTo: 4 },
    { ...available, allSeasons: true },
  ]).services;
  assert.deepEqual(services.map(formatServiceSeasons), [
    'Temporadas sin especificar', 'Temporadas 0–2', 'Temporada 4', 'Todas las temporadas',
  ]);
  assert.deepEqual(services.map(serviceName), ['Netflix', 'Mi plataforma', 'Netflix', 'Netflix']);
  assert.throws(() => readSeriesForm(formValues(), [{ ...watched, customName: '' }]), /nombre/);
  assert.throws(() => readSeriesForm(formValues(), [{ ...watched, allSeasons: true }]), /Revisa las temporadas/);
  assert.throws(() => readSeriesForm(formValues(), [{ ...available, provider: 'dazn' }]), /plataforma/);
});

test('Filling services preserves local categories and adds only missing ones', () => {
  const current = readSeriesForm(formValues(), [available]);
  const imported = readSeriesForm(formValues(), [{ ...available, provider: 'primeVideo' }, watched]);
  const completed = completeEmptyFields(current, imported);
  assert.deepEqual(completed.services, [available, watched]);
  assert.equal(completeEmptyFields(completed, imported), null);
});

test('Saving keeps only the premiere for the selected production status', () => {
  const values = { upcomingPremiere: 'verano de 2027', renewedPremiere: 'octubre de 2028' };
  const draft = (productionStatus) => readSeriesForm(formValues({ ...values, productionStatus }));
  assert.equal(draft('upcoming').premiereText, values.upcomingPremiere);
  assert.equal(draft('renewed').premiereText, values.renewedPremiere);
  assert.equal(draft('airing').premiereText, '');
});

test('Removing a legacy date requires explicit selection and leaves other fields intact', () => {
  const original = { legacyPremiereDate: '2021-01-02' };
  const values = formValues({ productionStatus: 'renewed', renewedPremiere: 'Otoño de 2027' });
  const kept = readSeriesForm(values, [], original);
  assert.equal(kept.legacyPremiereDate, original.legacyPremiereDate);
  values.set('removeLegacyDate', 'on');
  assert.deepEqual(readSeriesForm(values, [], original), { ...kept, legacyPremiereDate: null });
});

test('Filling dates respects the active type and keeps local legacy dates without adding others', () => {
  const empty = readSeriesForm(formValues());
  const renewed = { ...empty, productionStatus: 'renewed', premiereText: 'verano de 2027', legacyPremiereDate: '2021-01-02' };
  assert.deepEqual(completeEmptyFields(empty, renewed), { ...renewed, legacyPremiereDate: null });
  assert.equal(completeEmptyFields({ ...renewed, legacyPremiereDate: null }, renewed), null);
  assert.equal(completeEmptyFields(renewed, { ...renewed, legacyPremiereDate: '2020-12-01' }), null);
  const upcoming = { ...empty, productionStatus: 'upcoming', legacyPremiereDate: '2021-01-02' };
  assert.equal(completeEmptyFields(upcoming, renewed), null);
  assert.equal(completeEmptyFields({ ...renewed, premiereText: '2028' }, renewed), null);
  assert.deepEqual(completeEmptyFields({ ...renewed, premiereText: '' }, renewed), renewed);
});

test('Wikipedia accepts multiple editions and preserves the local article', () => {
  const empty = readSeriesForm(formValues());
  for (const url of ['https://es.wikipedia.org/wiki/The_Office', 'http://no.m.wikipedia.org/wiki/The_Office',
    'https://zh-min-nan.wikipedia.org/w/index.php?title=The_Office']) {
    const imported = readSeriesForm(formValues({ wikipediaUrl: url }));
    assert.equal(completeEmptyFields(empty, imported).wikipediaUrl, url.replace(/^http:/, 'https:'));
    assert.equal(completeEmptyFields({ ...empty, wikipediaUrl: 'https://en.wikipedia.org/wiki/The_Office' }, imported), null);
  }
  for (const url of ['ftp://es.wikipedia.org/wiki/A', 'https://es.wikipedia.org.example.org/wiki/A',
    'https://es.wikipedia.org/', 'https://example.net@en.wikipedia.org/wiki/A', 'texto']) {
    assert.throws(() => readSeriesForm(formValues({ wikipediaUrl: url })), /Wikipedia/);
  }
});
