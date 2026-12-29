const assert = require('node:assert/strict');
const { start, selectLanguage, series } = require('../integrity/helpers.cjs');

async function focused(locator) {
  assert.ok(await locator.evaluate(el => el === document.activeElement), String(locator));
}

async function search(page, origin, lang) {
  const es = lang === 'es';
  await page.setViewportSize({ width: 320, height: 600 });
  await page.emulateMedia({ colorScheme: es ? 'light' : 'dark' });
  await start(page, origin, [series('Luna')]);
  if (!es) await selectLanguage(page, lang);
  const name = es ? 'Buscar series' : 'Search series';
  const search = page.getByRole('searchbox', { name, exact: true });
  await search.fill('Luna');
  assert.equal(await search.getAttribute('id'), 'search');
  assert.ok(await page.getByText(name, { exact: true }).isVisible());
  const hint = page.locator('#search-hint');
  assert.ok(await hint.isVisible());
  assert.match(await hint.innerText(), es ? /título, notas o plataforma/i : /title, notes or platform/i);
  assert.match(await search.getAttribute('aria-describedby'), /\bsearch-hint\b/);
}

async function platforms(page, origin) {
  await start(page, origin, [series('Luna')]);
  const quick = page.locator('#quick-filters button').nth(1);
  await quick.click();
  assert.equal(await quick.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#quick-filters [aria-pressed=true]').count(), 1);
  await page.locator('#desktop-platforms').click();
  const netflix = page.getByRole('checkbox', { name: 'Netflix', exact: true });
  await netflix.press('Space');
  assert.ok(await netflix.isChecked());
  const search = page.locator('#platform-search');
  const message = page.locator('#platform-message[role=status]');
  assert.equal(await message.count(), 1);
  const region = await message.elementHandle();
  for (const [lang, empty] of [['es', /Ninguna plataforma coincide/], ['en', /No matching platforms/]]) {
    if (lang === 'en') {
      const other = await page.context().newPage();
      await other.goto(new URL('information.html#privacy', origin).href);
      await selectLanguage(other, lang);
      await page.locator('html[lang=en]').waitFor();
      await other.close();
    }
    await search.fill('zzxxx');
    assert.match(await message.textContent(), empty);
    assert.equal(await page.locator('#platform-options input').count(), 0);
    assert.match(await page.innerText('#platform-count'), /^1 /);
    await focused(search);
    await search.fill('netflix');
    assert.match(await message.textContent(), /\b1\b/);
    assert.ok(await message.evaluate((node, previous) => node === previous, region));
    assert.ok(await netflix.isChecked());
    await focused(search);
  }
}

async function translation(page, origin) {
  await page.setViewportSize({ width: 390, height: 600 });
  await start(page, origin, [series('Luna')]);
  await page.locator('#open-filters').click();
  const other = await page.context().newPage();
  await other.goto(new URL('information.html#privacy', origin).href);
  for (const [lang, selector] of [['en', '#platform-options input[value=netflix]'], ['es', '#format-options input']]) {
    const option = page.locator(selector);
    await option.press('Space');
    await selectLanguage(other, lang);
    await page.locator('html[lang=' + lang + ']').waitFor();
    assert.ok(await option.isChecked());
    await focused(option);
  }
}

async function draft(page, origin) {
  await start(page, origin);
  await page.locator('#add-series').click();
  await page.locator('[name=title]').fill('Mar');
}

const endpoint = 'https://*.wikipedia.org/w/rest.php/**';
const article = 'https://en.wikipedia.org/wiki/Sea';

async function wikipedia(page, origin) {
  await draft(page, origin);
  await page.route(endpoint, route => route.fulfill({ json: { pages: [
    { title: 'Sea', key: 'Sea', description: 'An English television series.' },
    { title: 'Ocean', key: 'Ocean', excerpt: 'A <b>second</b> series.' },
    { title: 'Lake', key: 'Lake' },
  ] } }));
  await page.context().route('https://*.wikipedia.org/wiki/**', route =>
    route.fulfill({ contentType: 'text/html', body: '<title>Sea</title>' }));
  await page.locator('#wiki-english').press('Enter');
  const rows = page.locator('.wiki-result');
  await rows.first().waitFor();
  assert.deepEqual(await rows.locator('span').evaluateAll(nodes =>
    nodes.map(el => [el.textContent, el.closest('[lang]').lang])), [
    ['An English television series.', 'en'], ['A second series.', 'en'], ['Sin descripción disponible.', 'es'],
  ]);
  const url = page.locator('[name=wikipediaUrl]');
  const open = page.getByRole('link', { name: /Consultar .Sea. en Wikipedia/ });
  assert.equal(await open.getAttribute('href'), article);
  const opened = page.waitForEvent('popup');
  await open.press('Enter');
  const popup = await opened;
  assert.equal(popup.url(), article);
  await popup.close();
  assert.equal(await url.inputValue(), '');
  await rows.first().press('Enter');
  await focused(url);
  assert.equal(await url.inputValue(), article);
  const status = page.locator('#wiki-status[role=status]');
  assert.match(await status.textContent(), /Artículo elegido: Sea/);
  await url.fill('https://es.wikipedia.org/wiki/Mar');
  assert.equal(await status.textContent(), '');
}

async function pending(page, origin) {
  await draft(page, origin);
  const query = page.locator('[name=wikiQuery]');
  for (const selector of ['#wiki-search', '#wiki-english', '[name=wikiQuery]']) {
    const { promise, resolve } = Promise.withResolvers();
    await page.route(endpoint, async route => {
      await promise;
      await route.fulfill({ json: { pages: [] } });
    }, { times: 1 });
    try {
      const request = page.waitForRequest(endpoint);
      await page.locator(selector).press('Enter');
      await request;
      await focused(query);
      assert.ok(await page.locator('#wiki-search').isDisabled());
      await page.locator('[name=wikipediaUrl]').focus();
    } finally { resolve(); }
    await page.locator('#wiki-search:enabled').waitFor();
    await focused(page.locator('[name=wikipediaUrl]'));
  }
}

async function invalid(page, names) {
  const fields = page.locator('#editor [aria-invalid=true]');
  assert.deepEqual(await fields.evaluateAll(nodes => nodes.map(n => n.name)), names);
  assert.equal(await page.locator('#editor [aria-describedby~=form-error]').count(), names.length);
  assert.equal(await fields.and(page.locator('[aria-describedby~=form-error]')).count(), names.length);
}

async function services(page, origin) {
  await draft(page, origin);
  const rows = page.locator('.service-row');
  for (const number of [1, 2]) {
    await page.locator('#add-service').click();
    await rows.last().locator('[name=provider]').selectOption('netflix');
    assert.match(await rows.last().locator('legend').innerText(), new RegExp(String(number)));
    assert.ok(await rows.last().getByRole('button', { name: new RegExp('Quitar.*' + number) }).isVisible());
  }
  const row = rows.last();
  await row.locator('[name=seasonMode]').selectOption('range');
  await row.locator('[name=seasonFrom]').fill('5');
  const end = row.locator('[name=seasonTo]');
  await end.fill('1');
  await page.locator('[data-save-series]:visible').last().click();
  assert.match(await page.innerText('#form-error'), /Servicio 2.*temporadas/);
  await invalid(page, ['seasonFrom', 'seasonTo']);
  await selectLanguage(page, 'en');
  assert.match(await page.innerText('#form-error'), /Service 2.*season/);
  await invalid(page, ['seasonFrom', 'seasonTo']);
  await rows.first().locator('[data-remove-service]').click();
  assert.match(await row.locator('legend').innerText(), /1/);
  assert.match(await page.innerText('#form-error'), /Service 1.*season/);
  await end.fill('6');
  await end.press('Tab');
  await invalid(page, []);
}

async function invalidUrl(page, origin) {
  await draft(page, origin);
  const url = page.locator('[name=wikipediaUrl]');
  await url.fill('https://example.org/wiki/Mar');
  await page.locator('[data-save-series]:visible').last().click();
  await invalid(page, ['wikipediaUrl']);
  await selectLanguage(page, 'en');
  assert.match(await page.innerText('#form-error'), /Wikipedia article/);
  await invalid(page, ['wikipediaUrl']);
  await page.route(endpoint, route => route.fulfill({ json: { pages: [{ title: 'Sea', key: 'Sea' }] } }));
  await page.locator('#wiki-search').click();
  await page.locator('.wiki-result').click();
  assert.equal(await url.inputValue(), article);
  await invalid(page, []);
}

module.exports = [
  ['I06 · Search label and hint in Spanish', (page, origin) => search(page, origin, 'es')],
  ['I06 · Search label and hint in English', (page, origin) => search(page, origin, 'en')],
  ['I07 · Selection, stable platform status and recovery in both languages', platforms],
  ['I08 · Language of results, external query, selection and manual editing', wikipedia],
  ['I13 · Numbered services, invalid range, translation and correction', services],
  ['I13 · Invalid URL, translation and correction through Wikipedia', invalidUrl],
  ['I14 · Focus and selection while filters are translated from another tab', translation],
  ['I14 · Focus during and after a Wikipedia search', pending],
];
