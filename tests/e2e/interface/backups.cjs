const assert = require('node:assert/strict');
const { start, series, backup, readDatabase, selectLanguage, message } = require('../integrity/helpers.cjs');

async function prepare(page, origin, lang, width = 390, height = 600) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: lang === 'es' ? 'light' : 'dark' });
  await start(page, origin, [series('Prueba', { isMiniseries: true })]);
  if (lang === 'en') await selectLanguage(page, lang);
}

async function visible(page, selector, focused = true) {
  const state = await page.locator(selector).evaluate(node => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      top: r.top, bottom: r.bottom, height: innerHeight,
      inside: r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1,
      coveredBy: node.contains(hit) ? null : hit?.outerHTML.slice(0, 100) ?? 'fuera de pantalla',
      active: document.activeElement === node,
    };
  });
  assert.ok(state.inside && !state.coveredBy && (!focused || state.active), selector + ' ' + JSON.stringify(state));
}

async function tabTo(page, selector) {
  for (let i = 0; i < 50; i++) {
    if (await page.locator(selector + ':focus').count()) return;
    await page.keyboard.press('Tab');
  }
  assert.fail('Cannot tab to ' + selector);
}

function exit(lang, reverse) {
  return async (page, origin) => {
    await prepare(page, origin, lang);
    await page.locator('#open-filters').press('Enter');
    await page.locator('#format-options input').press('Space');
    await page.locator('#apply-filters').press('Enter');
    await tabTo(page, '#backup-toggle');
    await page.keyboard.press('Enter');
    for (const id of ['export', 'import', 'restore']) {
      await page.keyboard.press('Tab');
      await visible(page, '#' + id + '-backup');
    }
    if (reverse) {
      for (const id of ['import-backup', 'export-backup', 'backup-toggle', 'open-filters']) {
        await page.keyboard.press('Shift+Tab');
        await visible(page, '#' + id);
      }
    } else {
      await page.keyboard.press('Tab');
      await visible(page, '.filter-chip');
      await page.keyboard.press('Tab');
      await visible(page, '#clear-filters');
    }
    assert.equal(await page.locator('#backup-menu[open]').count(), 0);
    assert.equal(await page.locator('.filter-chip').count(), 1);
  };
}

async function cancel(page, origin) {
  await prepare(page, origin, 'es');
  const before = await readDatabase(page);
  await page.locator('#backup-toggle').press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await visible(page, '#backup-toggle');
  assert.equal(await page.locator('#backup-menu[open]').count(), 0);
  await page.locator('#backup-toggle').click();
  await page.locator('#search').click();
  await visible(page, '#search');
  assert.equal(await page.locator('#backup-menu[open]').count(), 0);
  for (const action of ['import', 'restore']) {
    await page.locator('#backup-toggle').click();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#' + action + '-backup').click();
    const file = await chooser;
    await visible(page, '#backup-toggle');
    assert.equal(await page.locator('#backup-menu[open]').count(), 0);
    await file.setFiles({
      name: 'prueba.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup([series('Otra')]))),
    });
    const dialog = page.locator('#' + action + '-dialog');
    await dialog.waitFor();
    assert.equal(await dialog.locator('[value=cancel]:focus').count(), 1);
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    await message(page, /cancelada/);
    await visible(page, '#backup-toggle');
    assert.deepEqual(await readDatabase(page), before);
  }
}

function invalid(lang, width, height) {
  return async (page, origin) => {
    await prepare(page, origin, lang, width, height);
    if (width <= 750) await page.locator('#backup-toggle').press('Enter');
    await tabTo(page, '#import-backup');
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('#import-backup:focus').press('Enter'),
    ]);
    await chooser.setFiles({ name: 'error.json', mimeType: 'application/json', buffer: Buffer.from('x') });
    await message(page, lang === 'es' ? /JSON válido/ : /valid JSON/);
    await visible(page, '#announcement', false);
    if (width <= 750) assert.equal(await page.locator('#backup-menu[open]').count(), 0);
    if (await page.locator('#announcement:focus').count()) {
      assert.ok(await page.locator('#announcement').evaluate(node => {
        const style = getComputedStyle(node);
        const edge = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
        return node.getBoundingClientRect().top >= edge && parseFloat(style.outlineWidth) > 0;
      }), 'The warning focus outline must stay within the viewport');
      await page.keyboard.press('Tab');
      await visible(page, '#return-backups');
      await page.keyboard.press('Enter');
    }
    assert.equal(await page.locator('#return-backups').isVisible(), false);
    await visible(page, '#backup-toggle');
  };
}

function resize(filters) {
  return async (page, origin) => {
    await prepare(page, origin, 'es', 750);
    const target = filters ? '#open-filters' : '#backup-toggle';
    await page.locator(target).focus();
    async function changeWidth(width, expected) {
      await page.setViewportSize({ width, height: 600 });
      await page.locator((width === 750 ? '#mobile-tools ' : '.sidebar ') + target).waitFor();
      await visible(page, expected);
    }
    await changeWidth(751, target);
    if (!filters) await page.locator('#import-backup').focus();
    await changeWidth(750, target);
    await page.locator('#search').focus();
    await changeWidth(751, '#search');
    await page.locator(filters ? '#desktop-platforms' : target).focus();
    await changeWidth(750, target);
    if (filters) {
      for (const selector of ['#quick-filters button', '#miniseries-quick']) {
        await changeWidth(751, target);
        await page.locator(selector).first().focus();
        await changeWidth(750, target);
      }
    }
  };
}

module.exports = [
  ...['es', 'en'].flatMap(lang => [
    ['I01 · Backups and Tab to Clear filters · ' + lang, exit(lang, false)],
    ['I01 · Backups and Shift+Tab to Filters · ' + lang, exit(lang, true)],
  ]),
  ['Backups · Escape, pointer activation and canceling imports and restores', cancel],
  ['I04 · Invalid import · ES 1100 × 600', invalid('es', 1100, 600)],
  ['I04 · Invalid import · EN 1280 × 720', invalid('en', 1280, 720)],
  ['I04 · Invalid import · ES 820 × 390', invalid('es', 820, 390)],
  ['I04 · Invalid import · EN 390 × 600', invalid('en', 390, 600)],
  ['I14 · Filters across the 750/751 breakpoint', resize(true)],
  ['I14 · Backups across the 750/751 breakpoint', resize(false)],
];
