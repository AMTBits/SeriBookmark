// Run from the project root after npm run build.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

function controlLibrary() {
  const service = (provider, use = 'available') => ({
    provider, use, customName: '', allSeasons: true, seasonFrom: null, seasonTo: null,
  });
  const base = { productionStatus: 'renewed', personalStatus: 'finished', notes: 'Control',
    season: null, episode: null, services: [] };
  const rows = Array.from({ length: 20 }, (_, i) => ({
    ...base, title: 'Serie ' + (i + 1),
    services: i % 2 ? [service('filmin')] : [service('skyShowtime'), service('filmin')],
  }));
  rows.push({ ...base, title: 'La frontera', services: [service('netflix', 'watched'), service('primeVideo')] },
    { ...base, title: 'The Office', productionStatus: 'ended', services: [service('netflix')] });
  return { format: 'series-tracker', version: 2, series: rows };
}

async function run(browser, origin, viewport) {
  const context = await browser.newContext({ viewport, locale: 'es-ES' });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const id = (name) => page.locator('#' + name);
    const field = (name) => page.locator('[name="' + name + '"]');
    const check = (name) => page.getByRole('checkbox', { name, exact: true }).check();
    const cards = page.locator('.series-card');
    // Filters are available in a previously used library, even after its last deletion.
    await page.addInitScript(() => localStorage.setItem('seribookmark.libraryUsed', '1'));
    await page.goto(origin);
    await id('library-heading').waitFor();
    if (viewport.width > 750) await id('desktop-platforms').click();
    else await id('open-filters').click();
    const platformLabels = id('platform-options').locator('label');
    const catalog = await platformLabels.allTextContents();
    assert.ok(catalog.includes('Disney+') && catalog.includes('Netflix'));
    const layout = await id('filter-dialog').evaluate(dialog => {
      const body = dialog.querySelector('.filter-body');
      const labels = dialog.querySelectorAll('#platform-options label');
      const [first, second, third] = [...labels].slice(0, 3).map(label => label.getBoundingClientRect());
      const footer = dialog.querySelector('.form-actions');
      body.scrollTop = 0;
      const originalTop = footer.getBoundingClientRect().top;
      body.scrollTop = body.scrollHeight;
      const last = labels[labels.length - 1].getBoundingClientRect();
      const actions = footer.getBoundingClientRect();
      return {
        twoColumns: first.top === second.top && second.left > first.left && third.top >= first.bottom,
        sameFontSize: getComputedStyle(labels[0]).fontSize === getComputedStyle(dialog).fontSize,
        onlyScrollbar: [...dialog.querySelectorAll('*')].filter(el =>
          ['scroll', 'auto'].includes(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight
        ).map(el => el.className),
        footerFixed: body.scrollTop > 0 && actions.top === originalTop && actions.bottom <= innerHeight,
        lastReachable: last.bottom <= actions.top && last.top >= body.getBoundingClientRect().top,
        fitsWidth: body.scrollWidth === body.clientWidth,
      };
    });
    assert.deepEqual(layout, { twoColumns: true, sameFontSize: true, onlyScrollbar: ['filter-body'],
      footerFixed: true, lastReachable: true, fitsWidth: true });
    await check('Disney+');
    assert.equal(await id('apply-filters').innerText(), 'Ver 0 series');
    await id('cancel-filters').click();
    await id('add-series').click();
    assert.equal(await id('editor-back').evaluate(link => getComputedStyle(link).textDecorationLine), 'none');
    await id('editor-back').click();
    await id('library-heading').waitFor();
    await id('import-file').setInputFiles({ name: 'control.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(controlLibrary())) });
    await id('import-dialog').locator('[value="import"]').click();
    await cards.nth(21).waitFor();
    await id('search').fill('Netflix');
    assert.deepEqual(await cards.locator('strong').allTextContents(), ['La frontera', 'The Office']);
    await id('open-filters').click();
    await check('Netflix');
    await id('apply-filters').click();
    assert.deepEqual(await cards.locator('strong').allTextContents(), ['The Office']);
    await id('clear-filters').click();
    assert.equal(await id('search').inputValue(), 'Netflix');
    await id('open-filters').click();
    await check('Prime Video');
    await id('apply-filters').click();
    assert.deepEqual(await cards.locator('strong').allTextContents(), ['La frontera']);
    await id('clear-view').click();
    await id('search').fill('Control');
    await id('open-filters').click();
    await check('Renovada');
    await id('platform-search').fill('fil');
    await check('Filmin');
    await id('platform-search').fill('sky');
    await check('SkyShowtime');
    await id('platform-search').fill('');
    assert.deepEqual(await platformLabels.allTextContents(), [
      'Filmin', 'SkyShowtime', ...catalog.filter(name => name !== 'Filmin' && name !== 'SkyShowtime'),
    ]);
    assert.equal(await id('platform-count').innerText(), '2 seleccionadas');
    assert.equal(await id('apply-filters').innerText(), 'Ver 20 series');
    await id('apply-filters').click();
    assert.equal(await cards.count(), 20);
    await id('open-filters').click();
    await check('En emisión');
    await id('cancel-filters').click();
    assert.equal(await id('active-filters').locator('button').count(), 3);
    await id('search').fill('xxx');
    assert.equal(await id('result-count').innerText(), '0 series');
    await id('clear-search').click();
    assert.equal(await cards.count(), 20);
    await id('search').fill('Control');

    async function openAt(index) {
      const card = cards.nth(index);
      await card.evaluate((a) => window.scrollBy(0, a.getBoundingClientRect().top - 100));
      const scroll = await page.evaluate(() => window.scrollY);
      assert.ok(scroll > 0);
      await card.click();
      await id('detail-heading').waitFor();
      return scroll;
    }
    const scroll = await openAt(5);
    assert.equal(await id('detail-heading').innerText(), 'Serie 6');
    await id('edit-series').click();
    await field('productionStatus').selectOption('airing');
    await page.locator('[data-save-series]:visible').first().click();
    await id('detail-heading').waitFor();
    assert.equal(await id('detail-production').innerText(), 'En emisión');
    assert.equal(await id('detail-back').innerText(), 'Volver a los resultados');
    await page.reload();
    await id('detail-back').click();
    await id('library-heading').waitFor();
    assert.equal(await id('search').inputValue(), 'Control');
    assert.equal(await cards.count(), 19);
    assert.ok(!(await cards.locator('strong').allTextContents()).includes('Serie 6'));
    assert.equal(await page.locator('.series-card:focus strong').innerText(), 'Serie 7');
    assert.equal(await page.evaluate(() => window.scrollY), scroll);
    await page.getByRole('button', { name: 'Quitar Filmin', exact: true }).click();
    assert.equal(await cards.count(), 10);
    await cards.first().click();
    await id('detail-all').click();
    await id('library-heading').waitFor();
    assert.equal(await cards.count(), 22);
    assert.equal(await id('search').inputValue(), '');
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    const unfilteredScroll = await openAt(10);
    assert.equal(await id('detail-back').innerText(), 'Volver a la biblioteca');
    assert.equal(await id('detail-all').isHidden(), true);
    await id('detail-back').click();
    await id('library-heading').waitFor();
    assert.equal(await page.evaluate(() => window.scrollY), unfilteredScroll);
    const backScroll = await openAt(9);
    await page.goBack();
    await id('library-heading').waitFor();
    assert.equal(await page.evaluate(() => window.scrollY), backScroll);

    await id('add-series').click();
    await field('title').fill(' the   OFFICE ');
    await field('notes').fill('Mi borrador');
    await field('personalStatus').selectOption('pending');
    await page.locator('[data-save-series]:visible').last().click();
    await id('duplicate-error').waitFor();
    assert.match(await id('duplicate-error').innerText(), /«The Office».*Estado de esa ficha: Terminada.*país o el año/);
    const popupPromise = page.waitForEvent('popup');
    await id('duplicate-error').getByRole('link').click();
    const popup = await popupPromise;
    await popup.locator('#detail-heading').waitFor();
    assert.equal(await popup.locator('#detail-personal').innerText(), 'Terminada');
    await popup.locator('#detail-back').click();
    await popup.locator('#library-heading').waitFor();
    assert.equal(await popup.locator('.series-card').count(), 22);
    await popup.close();
    await field('title').fill('The Office (US)');
    assert.equal(await field('notes').inputValue(), 'Mi borrador');
    await page.locator('[data-save-series]:visible').last().click();
    await id('detail-heading').waitFor();
    assert.equal(await id('detail-heading').innerText(), 'The Office (US)');
    assert.equal(await id('detail-personal').innerText(), 'Pendiente');
    assert.equal(await id('detail-notes').innerText(), 'Mi borrador');
    assert.deepEqual(errors, []);
    console.log(`${viewport.width} × ${viewport.height}: filters, counts, return, direct links and matching titles passed.`);
  } finally {
    await context.close();
  }
}

(async () => {
  const { preview } = await import('vite');
  const server = await preview({ mode: 'production', preview: { host: '127.0.0.1', port: 0, open: false } });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
    console.log('Chromium', browser.version());
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await run(browser, server.resolvedUrls.local[0] + 'app/', viewport);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
