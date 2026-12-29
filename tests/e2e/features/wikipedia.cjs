const assert = require('node:assert/strict');
const { start, series, save, selectLanguage, readDatabase } = require('../integrity/helpers.cjs');

const endpoint = 'https://*.wikipedia.org/w/rest.php/**';
const manual = 'https://es.wikipedia.org/wiki/Tierra';
const article = page => page.locator('[name=wikipediaUrl]');
const status = page => page.locator('#wiki-status');

async function chooseAndChange(page, language, replacement) {
  const query = page.locator('[name=wikiQuery]');
  await query.fill('Océano');
  await page.locator('#wiki-search').click();
  await page.locator('.wiki-result').click();
  assert.equal(await article(page).inputValue(), 'https://' + language + '.wikipedia.org/wiki/Mar');
  assert.match(await status(page).innerText(), language === 'es' ? /Artículo elegido: Mar/ : /Selected article: Mar/);
  await article(page).fill(replacement);
  assert.equal(await status(page).textContent(), '');
  assert.equal(await query.inputValue(), 'Océano');
}

async function editLink(page, origin, language) {
  await page.route(endpoint, route => route.fulfill({ json: { pages: [{ title: 'Mar', key: 'Mar' }] } }));
  await start(page, origin);
  if (language === 'en') await selectLanguage(page, language);
  await page.locator('#add-series').click();
  await page.locator('[name=title]').fill('Costa');
  await chooseAndChange(page, language, manual);
  await save(page);
  assert.equal(await page.locator('#wiki-link').getAttribute('href'), manual);
  const before = await readDatabase(page);
  await page.locator('#edit-series').click();
  await chooseAndChange(page, language, '');
  await page.locator('[data-cancel-edit]:visible').last().click();
  await page.locator('#wiki-link').waitFor();
  assert.equal(await page.locator('#wiki-link').getAttribute('href'), manual);
  assert.deepEqual(await readDatabase(page), before);
  await page.locator('#edit-series').click();
  await chooseAndChange(page, language, '');
  await save(page);
  assert.equal(await page.locator('#wiki-link').isVisible(), false);
  assert.equal((await readDatabase(page)).records[0].wikipediaUrl, '');
}

async function preserveSearch(page, origin) {
  let calls = 0;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route(endpoint, route => {
    if (++calls === 1) release(route);
    else return route.abort();
  });
  await start(page, origin);
  await page.locator('#add-series').click();
  await page.locator('[name=title]').fill('Costa');
  const requested = page.waitForRequest(endpoint);
  await page.locator('#wiki-search').click();
  await requested;
  const route = await pending;
  await article(page).fill(manual);
  assert.match(await status(page).innerText(), /Buscando en Wikipedia/);
  assert.equal(await page.locator('#wiki-search').isDisabled(), true);
  await route.fulfill({ status: 429, headers: { 'Retry-After': '60', 'Access-Control-Expose-Headers': 'Retry-After' }, body: '' });
  await status(page).filter({ hasText: /solicita una pausa/ }).waitFor();
  await article(page).fill('');
  assert.match(await status(page).innerText(), /solicita una pausa/);
  assert.equal(await page.locator('#wiki-english').isDisabled(), true);
  await page.locator('[name=wikiQuery]').press('Enter');
  await save(page);
  assert.equal(calls, 1);
}

async function literalResults(page, origin) {
  const title = '<b>Mar</b> & "Sol"';
  const description = 'Serie <em>de prueba</em>';
  const pages = [
    { key: 'Mar', title, description },
    { key: 'Law', title: 'Law', excerpt: '<b>Law</b> &amp; Order &lt;i&gt;Caf&eacute;&lt;/i&gt;' },
  ];
  await page.route(endpoint, route => route.fulfill({ json: { pages } }));
  await start(page, origin);
  await page.click('#add-series');
  await page.fill('[name=title]', 'Mar');
  await page.click('#wiki-search');
  const rows = page.locator('.wiki-result');
  assert.equal(await rows.first().locator('strong').textContent(), title);
  assert.equal(await rows.first().locator('span').textContent(), description);
  assert.equal(await rows.last().locator('span').textContent(), 'Law & Order <i>Café</i>');
  assert.equal(await rows.locator('b, em, i').count(), 0);
  await rows.first().click();
  assert.ok((await status(page).textContent()).includes(title));
  assert.equal(await status(page).locator('b').count(), 0);
}

async function oldLink(page, origin) {
  const url = 'http://es.wikipedia.org/wiki/Mar#Notas';
  await start(page, origin, [series('Mar', { wikipediaUrl: url })]);
  const before = await readDatabase(page);
  await page.click('.series-card');
  assert.equal(await page.getAttribute('#wiki-link', 'href'), 'https://es.wikipedia.org/wiki/Mar#Notas');
  assert.deepEqual(await readDatabase(page), before);
  await page.click('#edit-series');
  assert.equal(await article(page).inputValue(), url);
  await article(page).fill('http://en.wikipedia.org/?curid=177126');
  await save(page);
  const secure = 'https://en.wikipedia.org/?curid=177126';
  assert.equal(await page.getAttribute('#wiki-link', 'href'), secure);
  assert.equal((await readDatabase(page)).records[0].wikipediaUrl, secure);
}

module.exports = [
  ['Wikipedia · literal results and snippet entities', literalResults],
  ['Wikipedia · open legacy links unchanged and save over HTTPS', oldLink],
  ['F01 · Replace, cancel and remove a link in Spanish', (page, origin) => editLink(page, origin, 'es')],
  ['F01 · Replace, cancel and remove a link in English', (page, origin) => editLink(page, origin, 'en')],
  ['F01 · Manual editing during a query and a cooldown', preserveSearch],
];
