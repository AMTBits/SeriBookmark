import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveLanguage, setLanguage, t } from '../src/i18n/index.js';
import es from '../src/i18n/es.js';
import en from '../src/i18n/en.js';
import { formatProgress, personalStatuses, productionStatuses, validateSeries } from '../src/series.js';
import { createBackup, readBackup } from '../src/series-backup.js';

afterEach(() => setLanguage('es'));

test('Automatic language selection honors preference order and regional variants and falls back to English', () => {
  for (const [preferences, expected] of [
    [['fr', 'es-MX', 'en-US'], 'es'], [['de-DE', 'en-GB', 'es'], 'en'],
    [['ES-419'], 'es'], [['et', 'es'], 'es'], [['de'], 'en'], [[], 'en'],
  ]) assert.equal(resolveLanguage('auto', preferences), expected);
  assert.equal(resolveLanguage('es', ['en']), 'es');
  assert.equal(resolveLanguage('en', ['es']), 'en');
});

test('The home page template and both catalogs cover the same text and screenshots', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url));
  const html = read('index.html').toString();
  const keys = new Set([...html.matchAll(/\{\{(\w+)\}\}/g)].map(match => match[1]));
  const captures = new Set([...html.matchAll(/data-capture="(\w+)"/g)].map(match => match[1]));
  assert.equal(captures.size, 5);
  for (const lang of ['es', 'en']) {
    const catalog = JSON.parse(read('src/landing/' + lang + '.json'));
    assert.deepEqual(new Set(Object.keys(catalog)), keys);
    for (const key of keys) {
      if (lang !== 'en' || key !== 'introLine') assert.ok(catalog[key].trim(), key);
    }
    assert.ok(catalog.version.includes('%APP_VERSION%'));
    for (const name of captures) {
      for (const theme of ['light', 'dark']) {
        const png = read('public/images/' + lang + '/' + name + '-' + theme + '.png');
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)],
          name === 'library' ? [1620, 1026] : [585, 1223]);
      }
    }
  }
});

test('Both catalogs cover the same UI keys, parameters and labels', () => {
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  const slots = text => [...text.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
  for (const key of Object.keys(es)) {
    assert.ok(es[key] && en[key], key);
    assert.deepEqual(slots(es[key]), slots(en[key]), key);
  }
  for (const path of ['index.html', 'app/index.html', 'app/information.html', 'src/information-dialog.html', 'src/information-sections.html', 'src/i18n/selector.js']) {
    const html = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    for (const [, key] of html.matchAll(/data-i18n(?:-[a-z-]+)?="(\w+)"/g)) {
      assert.ok(Object.hasOwn(es, key), key);
    }
  }
});

test('Changing the language translates labels and errors without changing records or JSON', () => {
  const record = validateSeries({
    title: 'El verano {1}', season: 2, episode: null, personalStatus: 'caughtUp',
    productionStatus: 'renewed', notes: 'Mi nota', premiereText: 'Otoño de 2027',
    wikipediaUrl: 'https://no.wikipedia.org/wiki/Test',
  });
  const stamp = new Date(0);
  const backup = createBackup([record], stamp);
  assert.equal(personalStatuses.caughtUp, 'Al día');
  assert.equal(formatProgress(record), 'Temporada 2');
  setLanguage('en');
  assert.equal(personalStatuses.caughtUp, 'Caught up');
  assert.equal(productionStatuses.renewed, 'Renewed');
  assert.equal(formatProgress(record), 'Season 2');
  assert.match(t('deletePrompt', record.title), /El verano \{1\}/);
  assert.throws(() => readBackup('bad'), /valid JSON/);
  assert.throws(() => validateSeries({ ...record, episode: 0 }), /Episode/);
  assert.deepEqual(readBackup(backup), [record]);
  assert.equal(createBackup(readBackup(backup), stamp), backup);
});
