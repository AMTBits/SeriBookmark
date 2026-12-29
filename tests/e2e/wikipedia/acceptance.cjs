// Run after npm run build (dist/production).
// WIKI_LIVE=1 runs only the live English and Spanish checks.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require('playwright');
const { version } = require('../../../package.json');

async function run(browser, url, locale, width, live) {
  const page = await browser.newPage({ locale, viewport: { width, height: 850 }, hasTouch: width < 600 });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const es = locale === 'es-ES';
  const get = selector => page.locator(selector);
  const field = name => get('[name="' + name + '"]').first();
  const search = get('#wiki-search');
  const english = get('#wiki-english');
  const status = get('#wiki-status');
  const query = field('wikiQuery');
  const link = field('wikipediaUrl');
  const rows = get('.wiki-result');
  const source = get('.wiki-source');
  const endpoint = '**/w/rest.php/v1/search/page?*';
  const locked = async value => {
    assert.equal(await search.isDisabled(), value);
    assert.equal(await english.isDisabled(), value);
  };
  const message = pattern => status.filter({ hasText: pattern }).waitFor();
  async function checkCredits(container) {
    const about = container.locator('.about[lang="' + (es ? 'es' : 'en') + '"]:visible').first();
    assert.ok((await about.locator('.about-version').innerText()).includes(version));
    const sourceLink = about.locator('a[href^="https://github.com/AMTBits/SeriBookmark/tree/"]');
    assert.equal(await sourceLink.getAttribute('href'), 'https://github.com/AMTBits/SeriBookmark/tree/v' + version);
    assert.ok((await sourceLink.innerText()).includes(version));
    for (const file of ['THIRD_PARTY_NOTICES.txt', 'LICENSE', 'fonts/OFL.txt']) {
      const href = await about.locator('a[href$="' + file + '"]').getAttribute('href');
      const target = new URL(href, page.url());
      assert.equal(target.origin, new URL(url).origin);
      const response = await page.request.get(target.href);
      assert.equal(response.status(), 200);
      assert.deepEqual(await response.body(), await fs.readFile(file.startsWith('fonts/') ? 'public/' + file : file));
    }
    assert.ok(await about.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await page.goto(url);
  await get('#add-series').click();
  await field('title').fill('The Office');
  assert.equal(await english.isVisible(), es);
  if (live) {
    for (const [button, lang] of [[search, 'es'], [english, 'en']]) {
      const response = page.waitForResponse(endpoint, { timeout: 17000 });
      await button.click();
      const result = await response;
      assert.equal(result.status(), 200);
      assert.equal(new URL(result.url()).hostname, lang + '.wikipedia.org');
      assert.ok((await result.request().headerValue('api-user-agent')).startsWith('SeriBookmark/' + version));
      await rows.first().waitFor();
      assert.ok(await rows.count() <= 8);
      const article = await browser.newPage();
      const target = await get('.wiki-open').first().getAttribute('href');
      assert.equal((await article.goto(target, { waitUntil: 'domcontentloaded' })).status(), 200);
      assert.ok(await article.locator('a[href*="action=history"]').count());
      await article.close();
      console.log(lang, result.status(), await rows.count(), 'live results');
    }
    await page.close();
    return;
  }
  await mocked();
  assert.deepEqual(errors, []);
  await page.close();
  console.log(locale, width, 'OK');

  async function mocked() {
    await page.clock.install();
    const pages = [
      { key: 'The_Office', title: 'The Office', description: 'Texto externo de prueba' },
      { key: 'The_Office_(UK)', title: 'The Office UK', excerpt: '<b>BBC</b> ' + 'x'.repeat(240) },
    ];
    let count = 0;
    let reply = route => route.fulfill({ json: { pages } });
    await page.route(endpoint, route => {
      count++;
      return reply(route);
    });
    const pause = async (code, seconds, headers = {}, expose = true) => {
      reply = route => route.fulfill({ status: code,
        headers: expose ? { 'Access-Control-Expose-Headers': 'Retry-After', ...headers } : headers, body: '' });
      await search.click();
      await message(new RegExp(seconds + ' s'));
      await locked(true);
      const before = count;
      await query.press('Enter');
      await page.clock.fastForward((seconds - 1) * 1000);
      await message(/ 1 s/);
      await locked(true);
      await page.clock.fastForward(1100);
      await locked(false);
      assert.equal(count, before);
    };
    assert.equal(await source.isVisible(), false);
    await query.fill('');
    await query.press('Enter');
    await message(es ? /Escribe/ : /Enter/);
    await query.fill('The Office');
    assert.equal(count, 0);
    let release;
    const pending = new Promise(resolve => {
      reply = route => { release = () => route.fulfill({ json: { pages } }); resolve(); };
    });
    await search.dblclick();
    await pending;
    await locked(true);
    await query.fill('Consulta distinta');
    await query.press('Enter');
    await link.fill('https://es.wikipedia.org/wiki/Manual');
    await release();
    await get('#wiki-search:enabled').waitFor();
    assert.equal(await rows.count(), 0);
    assert.equal(count, 1);
    await query.dispatchEvent('keydown', { key: 'Enter', repeat: true });
    await locked(false);
    await pause(429, 7, { 'Retry-After': '7' });
    reply = route => route.abort();
    await search.click();
    await message(es ? /No se pudo consultar/ : /reach Wikipedia/);
    await locked(false);
    reply = route => route.fulfill({ json: { pages: [] } });
    await search.click();
    await message(es ? /Sin resultados/ : /No results/);
    await pause(503, 5);
    await pause(429, 10, { 'Retry-After': 'invalid' });
    await pause(503, 20, { 'Retry-After': '90' }, false);
    if (es) {
      reply = async route => {
        const date = await page.evaluate(() => new Date(Date.now() + 30000).toUTCString());
        await route.fulfill({ status: 503, body: '', headers: {
          'Access-Control-Expose-Headers': 'Retry-After', 'Retry-After': date,
        } });
      };
      await english.tap();
      await message(/(29|30) s/);
      for (const language of ['en', 'es']) {
        await get('.preferences-toggle:visible').first().click();
        await get('#language-choices [value=' + language + ']').click();
        await message(language === 'en' ? /requested a pause/ : /solicita una pausa/);
        await locked(true);
      }
      await page.clock.fastForward(31000);
      await locked(false);
    }
    let stalled;
    const waiting = new Promise(resolve => {
      reply = route => { stalled = route; resolve(); };
    });
    await query.press('Enter');
    await waiting;
    await page.clock.fastForward(14000);
    await locked(true);
    await page.clock.fastForward(1100);
    await message(/15/);
    await locked(false);
    await stalled.abort();
    await page.context().setOffline(true);
    await message(es ? /Sin conexión/ : /offline/i);
    await page.context().setOffline(false);
    await status.waitFor({ state: 'hidden' });
    reply = route => route.fulfill({ json: { pages } });
    const next = page.waitForRequest(endpoint);
    if (es) await english.tap();
    else await query.press('Enter');
    const request = await next;
    assert.equal(new URL(request.url()).hostname, 'en.wikipedia.org');
    assert.equal(await request.headerValue('api-user-agent'),
      'SeriBookmark/' + version + ' (https://github.com/AMTBits/SeriBookmark/issues)');
    await rows.first().waitFor();
    assert.equal(await source.innerText(), es ? 'Fuente: Wikipedia' : 'Source: Wikipedia');
    assert.equal(await rows.last().locator('span').textContent(), ('BBC ' + 'x'.repeat(216)));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('#wiki-results li, .wiki-result')].every(e => e.scrollWidth <= e.clientWidth)));
    const open = get('.wiki-open').first();
    assert.match(await open.getAttribute('aria-label'), /The Office/);
    await page.context().route('https://en.wikipedia.org/wiki/**', route => route.fulfill({ body: 'Article' }));
    const popup = page.waitForEvent('popup');
    if (es) await open.tap();
    else await open.press('Enter');
    const article = await popup;
    assert.equal(article.url(), 'https://en.wikipedia.org/wiki/The_Office');
    assert.equal(await article.evaluate(() => window.opener), null);
    await article.close();
    assert.equal(await link.inputValue(), 'https://es.wikipedia.org/wiki/Manual');
    assert.equal(await query.inputValue(), 'Consulta distinta');
    await rows.first().click();
    assert.equal(await link.inputValue(), 'https://en.wikipedia.org/wiki/The_Office');
    assert.equal(await source.isVisible(), false);
    reply = route => route.fulfill({ status: 429, body: '' });
    await search.click();
    await message(/ 5 s/);
    await locked(true);
    await get('[data-save-series]:visible').last().click();
    await get('#detail-heading').waitFor();
    await page.goto(url);
    await get('#library-heading').waitFor();
    if (!await get('#export-backup').isVisible()) await get('#backup-toggle').click();
    const download = page.waitForEvent('download');
    await get('#export-backup').click();
    const json = await fs.readFile(await (await download).path(), 'utf8');
    assert.doesNotMatch(json, /Consulta distinta|Texto externo|The_Office_\(UK\)|wikiQuery/);
    assert.equal(JSON.parse(json).series[0].wikipediaUrl, 'https://en.wikipedia.org/wiki/The_Office');
    for (const [section, pattern] of [['about', /Wikipedia®/], ['privacy', es ? /Al abrir un artículo/ : /Opening an article/]]) {
      await page.goto(url);
      await get('a[href="./information.html#' + section + '"]:visible').first().click();
      await get('#info-dialog[open]').waitFor();
      assert.match(await get('#info-dialog').innerText(), pattern);
      if (section === 'about') await checkCredits(get('#info-dialog'));
      await page.goto(url + 'information.html#' + section);
      assert.match(await get('#' + section).innerText(), pattern);
      if (section === 'about') await checkCredits(get('#' + section));
    }
  }
}

(async () => {
  const { preview } = await import('vite');
  const server = await preview({
    mode: 'production',
    build: process.env.WIKI_DIST ? { outDir: process.env.WIKI_DIST } : {},
    preview: { host: '127.0.0.1', port: 4196 },
  });
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.WIKI_BROWSER || 'chrome', executablePath: process.env.CHROME_PATH });
    const url = server.resolvedUrls.local[0] + 'app/';
    if (process.env.WIKI_LIVE === '1') {
      await run(browser, url, 'es-ES', 390, true);
    } else {
      console.log('Mock Wikipedia');
      for (const [locale, width] of [['es-ES', 320], ['en-US', 1280]]) {
        await run(browser, url, locale, width, false);
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
