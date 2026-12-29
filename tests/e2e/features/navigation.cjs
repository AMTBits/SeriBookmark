const assert = require('node:assert/strict');
const { series, start, save, library, message } = require('../integrity/helpers.cjs');

async function openResult(page, origin) {
  const rows = Array.from({ length: 30 }, (_, i) =>
    series('Ruta ' + (i + 1), { productionStatus: 'renewed', notes: 'Original' }));
  rows.push(series('Ruta excluida'), series('Otra', { productionStatus: 'renewed' }));
  await start(page, origin, rows);
  await page.fill('#search', 'Ruta');
  await page.click('#open-filters');
  await page.check('#production-options [value=renewed]');
  await page.click('#apply-filters');
  const card = page.locator('.series-card').nth(14);
  await card.evaluate(link => link.scrollIntoView({ block: 'center' }));
  const scroll = await page.evaluate(() => window.scrollY);
  assert.ok(scroll > 0);
  await card.click();
  await page.locator('#detail').waitFor();
  assert.equal(await page.innerText('#detail-heading'), 'Ruta 15');
  return scroll;
}

async function backToResults(page, scroll, excluded = false) {
  await page.goBack();
  assert.equal(new URL(page.url()).hash, '', 'Pressing Back once must return to the results');
  await library(page);
  assert.equal(await page.inputValue('#search'), 'Ruta');
  assert.deepEqual(await page.locator('.filter-chip').allTextContents(), ['Renovada ×']);
  const expected = Array.from({ length: 30 }, (_, i) => 'Ruta ' + (i + 1));
  if (excluded) expected.splice(14, 1);
  assert.deepEqual(await page.locator('.series-title').allTextContents(), expected);
  assert.equal(await page.evaluate(() => window.scrollY), scroll);
  assert.equal(await page.innerText('.series-card:focus .series-title'), excluded ? 'Ruta 16' : 'Ruta 15');
}

function finishEdit(action, count = 1, mobile = false) {
  return async (page, origin) => {
    if (mobile) await page.setViewportSize({ width: 390, height: 800 });
    const scroll = await openResult(page, origin);
    let expected = 'Original';
    for (let i = 1; i <= count; i++) {
      await page.click('#edit-series');
      await page.locator('#editor').waitFor();
      assert.equal(await page.inputValue('[name=notes]'), expected);
      const draft = 'Revisión ' + i;
      await page.fill('[name=notes]', draft);
      if (action === 'save') {
        if (count > 1 && i === count) await page.selectOption('[name=productionStatus]', 'airing');
        await save(page);
        await message(page, /^Serie guardada\./);
        expected = draft;
      } else {
        await page.click(action);
        if (action === '#editor-back') await page.click('#discard-dialog [value=discard]');
        await page.locator('#detail').waitFor();
      }
      assert.equal(await page.innerText('#detail-notes'), expected);
    }
    await backToResults(page, scroll, count > 1);
    await page.goForward();
    await page.locator('#detail').waitFor();
    assert.equal(await page.innerText('#detail-notes'), expected);
    await page.goForward();
    await page.locator('#editor').waitFor();
    assert.equal(await page.inputValue('[name=notes]'), expected);
  };
}

async function changeResults(page, origin) {
  const scroll = await openResult(page, origin);
  await backToResults(page, scroll);
  const length = await page.evaluate(() => history.length);
  await page.click('#clear-filters');
  await page.locator('#search').press('End');
  await page.locator('#search').pressSequentially(' 2');
  assert.equal(await page.evaluate(() => history.length), length);
  await page.goForward();
  await page.locator('#detail').waitFor();
  await page.goBack();
  await library(page);
  for (const reload of [false, true]) {
    if (reload) {
      await page.reload();
      await library(page);
    }
    assert.equal(await page.inputValue('#search'), 'Ruta 2');
    assert.equal(await page.locator('.filter-chip').count(), 0);
    assert.equal(await page.locator('.series-card').count(), 11);
    assert.equal(await page.locator('.series-card:focus').count(), 0);
  }
}

async function reloadFilters(page, origin) {
  await start(page, origin, [series('Una', { personalStatus: 'watching', isMiniseries: true }), series('Otra')]);
  const length = await page.evaluate(() => history.length);
  await page.click('#quick-filters [data-filter=watching]');
  await page.check('#miniseries-quick');
  assert.equal(await page.evaluate(() => history.length), length);
  await page.reload();
  await library(page);
  assert.equal(await page.locator('.series-card').count(), 1);
  assert.equal(await page.locator('.filter-chip').count(), 2);
  await page.click('.series-card');
  await page.click('#detail-back');
  await page.click('#clear-filters');
  await page.reload();
  await library(page);
  assert.equal(await page.locator('.series-card').count(), 2);
  assert.equal(await page.locator('.filter-chip').count(), 0);
}

async function mobileFilters(page, origin) {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, origin, [series('Una', { productionStatus: 'renewed' }), series('Otra')]);
  const checkReload = async (query, count) => {
    await page.reload();
    await library(page);
    assert.equal(await page.inputValue('#search'), query);
    assert.equal(await page.locator('.series-card').count(), count);
  };
  await page.fill('#search', 'Otra');
  await page.click('#open-filters');
  await page.check('#production-options [value=renewed]');
  await page.click('#cancel-filters');
  await checkReload('Otra', 1);
  await page.click('#open-filters');
  await page.check('#production-options [value=renewed]');
  await page.click('#apply-filters');
  await page.click('#clear-search');
  await checkReload('', 1);
  await page.click('.filter-chip');
  await checkReload('', 2);
  await page.fill('#search', 'Una');
  await page.click('#clear-view');
  await checkReload('', 2);
}

async function currentRevision(page, origin) {
  const scroll = await openResult(page, origin);
  await page.click('#edit-series');
  await page.fill('[name=notes]', 'Descartar');
  await page.goBack();
  await page.click('#discard-dialog [value=discard]');
  await page.locator('#detail').waitFor();
  const other = await page.context().newPage();
  try {
    await other.goto(origin + '#edit/15');
    await other.fill('[name=notes]', 'Otra pestaña');
    await save(other);
  } finally { await other.close(); }
  await page.goForward();
  await page.locator('#editor').waitFor();
  assert.equal(await page.inputValue('[name=notes]'), 'Otra pestaña');
  await page.goBack();
  await page.locator('#detail').waitFor();
  assert.equal(await page.innerText('#detail-notes'), 'Otra pestaña');
  await backToResults(page, scroll);
}

async function help(page, origin) {
  const scroll = await openResult(page, origin);
  await page.click('#edit-series');
  await page.fill('[name=notes]', 'Con ayuda');
  await page.click('.info-links a[href$="#help"]');
  const dialog = page.locator('#info-dialog');
  await dialog.waitFor();
  await page.goBack();
  await dialog.waitFor({ state: 'hidden' });
  await page.goForward();
  await dialog.waitFor();
  await page.click('#info-close');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await page.inputValue('[name=notes]'), 'Con ayuda');
  await save(page);
  await backToResults(page, scroll);
  await page.goForward();
  await page.locator('#detail').waitFor();
  await page.goForward();
  await page.locator('#editor').waitFor();
  assert.equal(await page.inputValue('[name=notes]'), 'Con ayuda');
  assert.equal(await dialog.isVisible(), false);
  await page.goForward();
  await dialog.waitFor();
  await page.click('#info-close');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await page.inputValue('[name=notes]'), 'Con ayuda');
}

async function create(page, origin) {
  await start(page, origin, [series('Antes')]);
  await page.fill('#search', 'Antes');
  await page.click('#add-series');
  await page.fill('[name=title]', 'Nueva');
  await save(page);
  assert.equal(await page.innerText('#detail-heading'), 'Nueva');
  await page.goBack();
  await library(page);
  assert.equal(await page.inputValue('#search'), 'Antes');
  assert.deepEqual(await page.locator('.series-title').allTextContents(), ['Antes']);
  await page.goForward();
  await page.locator('#detail').waitFor();
  assert.equal(await page.innerText('#detail-heading'), 'Nueva');
}

function directEdit(commit) {
  return async (page, origin) => {
    await start(page, origin, [series('Original')]);
    // The previous entry is the library. Going back blindly would skip the details.
    await page.goto(origin + '#edit/1');
    await page.fill('[name=title]', 'Cambio');
    if (commit) await save(page);
    else await page.locator('[data-cancel-edit]:visible').last().click();
    await page.locator('#detail').waitFor();
    assert.equal(new URL(page.url()).hash, '#series/1');
    assert.equal(await page.innerText('#detail-heading'), commit ? 'Cambio' : 'Original');
  };
}

module.exports = [
  ['CC-006 · Change criteria before Forward, Back and reload', changeResults],
  ['CC-006 · Reload with quick filters and after clearing them', reloadFilters],
  ['CC-006 · Apply, cancel and clear filters on mobile', mobileFilters],
  ['C04 · Save and return to results', finishEdit('save')],
  ['C04 · Cancel at the top', finishEdit('#editor-top-actions [data-cancel-edit]', 1, true)],
  ['C04 · Cancel at the bottom', finishEdit('#editor-fields + .form-actions [data-cancel-edit]')],
  ['C04 · Return from the editor', finishEdit('#editor-back')],
  ['C04 · Save three times and leave the filter', finishEdit('save', 3)],
  ['C04 · Back and Forward with a different revision', currentRevision],
  ['C04 · Help before saving', help],
  ['C04 · Create from search', create],
  ['C04 · Save from a direct link', directEdit(true)],
  ['C04 · Cancel from a direct link', directEdit(false)],
];
