const assert = require('node:assert/strict');
const { start, series, selectLanguage, save, library } = require('../integrity/helpers.cjs');

async function prepare(page, origin, rows, width, height, lang) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: lang === 'es' ? 'light' : 'dark' });
  await start(page, origin, rows);
  if (lang === 'en') await selectLanguage(page, lang);
}

// The center of the control and the entire label must lie in the scrollable area.
async function revealed(control) {
  const state = await control.evaluate(node => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const label = (node.closest('label') ?? node).getBoundingClientRect();
    const container = node.closest('.filter-body')?.getBoundingClientRect();
    return {
      focused: node === document.activeElement, unobstructed: node.contains(hit),
      top: label.top, bottom: label.bottom,
      min: Math.max(0, container?.top ?? 0), max: Math.min(innerHeight, container?.bottom ?? innerHeight),
    };
  });
  // The browser rounds the scroll position even when the edge is fractional.
  assert.ok(state.focused && state.unobstructed && state.top >= state.min - 1 && state.bottom <= state.max + 1,
    JSON.stringify(state));
}

function platform(width, height, lang) {
  return async (page, origin) => {
    await prepare(page, origin, [series('Luna')], width, height, lang);
    await page.locator('#open-filters').press('Enter');
    await page.locator('#platform-search').focus();
    const options = page.locator('#platform-options input');
    const value = await options.last().inputValue();
    const last = options.last();
    for (let i = 0, count = await options.count(); i < count; i++) {
      await page.keyboard.press('Tab');
      if (await last.evaluate(node => node === document.activeElement)) break;
    }
    assert.ok(await last.evaluate(node => node === document.activeElement));
    for (const checked of [true, false]) {
      await page.keyboard.press('Space');
      const current = checked ? options.first() : options.last();
      assert.equal(await current.inputValue(), value);
      assert.equal(await current.isChecked(), checked);
      await revealed(current);
    }
  };
}

async function missing(page, origin) {
  const service = { provider: 'other', customName: 'Local', use: 'available',
    allSeasons: false, seasonFrom: null, seasonTo: null };
  await prepare(page, origin, [series('Cambio', { services: [service] })], 390, 600, 'es');
  const local = page.locator('#platform-options [value=local]');
  await page.click('#open-filters');
  await local.check();
  await page.click('#apply-filters');
  await page.click('.series-card');
  await page.click('#edit-series');
  await page.selectOption('#service-rows [name=use]', 'watched');
  await save(page);
  await page.click('#detail-back');
  await library(page);
  await page.locator('#open-filters').press('Enter');
  assert.ok(await local.isChecked());
  await local.press('Space');
  assert.equal(await local.count(), 0);
  await revealed(page.locator('#platform-search'));
  await page.locator('#apply-filters').press('Enter');
  assert.equal(await page.locator('.filter-chip').count(), 0);
  assert.equal(await page.innerText('.series-title'), 'Cambio');
}

function returnToList(title, expected, lang = 'es', link = false) {
  return async (page, origin) => {
    const rows = Array.from({ length: 36 }, (_, i) =>
      series('Ruta ' + String(i + 1).padStart(2, '0'), { productionStatus: 'renewed' }));
    rows.push(series('Ruta excluida'), series('Otra', { productionStatus: 'renewed' }));
    const desktop = lang === 'en';
    await prepare(page, origin, rows, desktop ? 1280 : 390, desktop ? 720 : 600, lang);
    await page.fill('#search', 'Ruta');
    await page.click('#open-filters');
    await page.check('#production-options [value=renewed]');
    await page.click('#apply-filters');
    const card = page.locator('.series-card').filter({ hasText: 'Ruta 28' });
    await card.evaluate(node => node.scrollIntoView({ block: 'center' }));
    const scroll = await page.evaluate(() => scrollY);
    assert.ok(scroll > 0);
    await card.press('Enter');
    await page.locator('#detail-heading').waitFor();
    await page.locator('#edit-series').press('Enter');
    await page.fill('[name=title]', title);
    await save(page);
    if (link) await page.locator('#detail-back').press('Enter');
    else await page.goBack();
    await library(page);
    assert.equal(await page.inputValue('#search'), 'Ruta');
    assert.equal(await page.locator('.filter-chip').count(), 1);
    assert.equal(await page.locator('.series-card').count(), title === 'Excluida' ? 35 : 36);
    assert.equal(await page.locator('.series-card:focus .series-title').textContent(), expected);
    await revealed(page.locator('.series-card:focus'));
    if (title !== 'Ruta 00') assert.equal(await page.evaluate(() => scrollY), scroll);
  };
}

module.exports = [
  ['I02 · Toggle the last platform · ES portrait', platform(390, 600, 'es')],
  ['I02 · Toggle the last platform · EN landscape', platform(640, 320, 'en')],
  ['I02 · Remove the last available service from F02 and return to search', missing],
  ['I03 · Reorder and return with Back · ES mobile', returnToList('Ruta 00', 'Ruta 00')],
  ['I03 · Reorder and return by link · EN desktop', returnToList('Ruta 00', 'Ruta 00', 'en', true)],
  ['I03 · Keep the position without reordering', returnToList('Ruta 28a', 'Ruta 28a')],
  ['I03 · Keep the replacement card when leaving a filter', returnToList('Excluida', 'Ruta 29')],
];
