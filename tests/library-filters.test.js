import test from 'node:test';
import assert from 'node:assert/strict';
import { availablePlatforms, emptyFilters, filterLibrary } from '../src/library-filters.js';
import { normalizeTitle } from '../src/series.js';
import { serviceNames } from '../src/series-services.js';

const available = (provider, customName = '') => ({ provider, customName, use: 'available' });
function series(title, productionStatus, services) {
  return { normalizedTitle: normalizeTitle(title), personalStatus: 'finished', productionStatus, notes: '', services };
}
const first = { ...series('La frontera', 'renewed', [
  { provider: 'netflix', use: 'watched' }, available('primeVideo'),
]), notes: 'Revisar en verano' };
const both = series('Las dos', 'renewed', [available('filmin'), available('skyShowtime')]);
const one = series('Una', 'upcoming', [available('skyShowtime')]);
const custom = series('Mi canal', null, [available('other', 'Canal Uno'), available('other', 'canal   uno')]);
const library = [first, both, one, custom];
const find = (query, criteria) => filterLibrary(library, query, { ...emptyFilters(), ...criteria });

test('The miniseries filter works with search, statuses and availability and excludes legacy entries', () => {
  const mini = { ...both, isMiniseries: true };
  const filters = { format: ['miniseries'], personal: ['finished'], production: ['renewed'], platforms: ['filmin'] };
  assert.deepEqual(filterLibrary([...library, mini], 'dos', filters), [mini]);
  assert.deepEqual(filterLibrary([mini], 'otro', filters), []);
  assert.deepEqual(filterLibrary([mini], '', { ...filters, platforms: ['netflix'] }), []);
  assert.deepEqual(filterLibrary([both, mini], '', emptyFilters()), [both, mini]);
});

test('Search matches titles, notes, display names and history', () => {
  for (const query of ['frontera', 'VERANO', 'Netflix', 'prime video']) assert.deepEqual(find(query), [first]);
  assert.deepEqual(find('canal uno'), [custom]);
  assert.deepEqual(find('netflix', { platforms: ['netflix'] }), []);
  assert.deepEqual(find('netflix', { platforms: ['prime video'] }), [first]);
});

test('Options within a category are alternatives and categories intersect', () => {
  const platforms = ['filmin', 'skyshowtime'];
  assert.deepEqual(find('', { platforms, production: ['renewed'] }), [both]);
  assert.deepEqual(find('', { platforms, production: ['renewed', 'upcoming'], personal: ['pending', 'finished'] }), [both, one]);
  assert.deepEqual(find('', { platforms, personal: ['watching'] }), []);
  assert.deepEqual(find('', { platforms: ['canal uno'] }), [custom]);
});

test('The selector shows the full catalog even for an empty library', () => {
  const sorted = Object.values(serviceNames).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  assert.deepEqual([...availablePlatforms([]).values()], sorted);
});

test('Each available custom service appears once', () => {
  const catalog = availablePlatforms([...library, series('Otra', null, [
    available('other', 'FILMIN'), { provider: 'other', customName: 'Solo historial', use: 'watched' },
  ])]);
  assert.equal(catalog.size, Object.keys(serviceNames).length + 1);
  assert.equal(catalog.get('filmin'), 'Filmin');
  assert.equal(catalog.get('canal uno'), 'Canal Uno');
  assert.equal(catalog.has('solo historial'), false);
});
