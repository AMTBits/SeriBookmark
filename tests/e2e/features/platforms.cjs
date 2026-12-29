const assert = require('node:assert/strict');
const { series, start, save, library } = require('../integrity/helpers.cjs');

const custom = {
  provider: 'other', customName: 'Cine de Aquí', use: 'available',
  allSeasons: false, seasonFrom: null, seasonTo: null,
};
const filmin = { ...custom, provider: 'filmin', customName: '' };

function platformFilter({ remaining = false, combined = false, mobile = false } = {}) {
  return async (page, origin) => {
    if (mobile) await page.setViewportSize({ width: 390, height: 800 });
    await start(page, origin, [
      series('Cambio', { services: [custom] }),
      series('Otra', { services: [{ ...custom, use: remaining ? 'available' : 'watched' }] }),
      series('Catálogo', { services: [filmin] }),
    ]);
    const option = page.locator('#platform-options input[value="cine de aquí"]');
    const second = page.locator('#platform-options input[value=filmin]');
    const titles = page.locator('.series-title');
    await page.click('#open-filters');
    await option.check();
    if (combined) await second.check();
    await page.click('#apply-filters');
    await page.locator('.series-card').filter({ hasText: 'Cambio' }).click();
    await page.click('#edit-series');
    await page.selectOption('#service-rows [name=use]', 'watched');
    await save(page);
    await page.click('#detail-back');
    await library(page);
    const expected = combined ? ['Catálogo'] : remaining ? ['Otra'] : [];
    assert.deepEqual(await titles.allTextContents(), expected);
    await page.click('#open-filters');
    assert.equal(await page.inputValue('#platform-search'), '');
    assert.equal(await page.innerText('#platform-count'), combined ? '2 seleccionadas' : '1 seleccionada');
    assert.equal(await option.count(), 1, 'Every active service must have a checkbox');
    assert.equal(await option.isChecked(), true);
    // Removing the last filter removes its checkbox. uncheck would wait for it to return.
    await option.click();
    assert.equal(await option.count(), remaining ? 1 : 0);
    if (remaining) assert.equal(await option.isChecked(), false);
    assert.equal(await second.isChecked(), combined);
    await page.click('#apply-filters');
    assert.deepEqual(await titles.allTextContents(), combined ? ['Catálogo'] : ['Cambio', 'Catálogo', 'Otra']);
    assert.equal(await page.locator('.filter-chip').count(), combined ? 1 : 0);
    await page.click('#open-filters');
    assert.equal(await option.count(), remaining ? 1 : 0);
    await page.click('#cancel-filters');
  };
}

module.exports = [
  ['F02 · Remove the filter when the last available service disappears', platformFilter()],
  ['F02 · Keep the option when another entry offers the service', platformFilter({ remaining: true })],
  ['F02 · Remove a single service on mobile', platformFilter({ combined: true, mobile: true })],
];
