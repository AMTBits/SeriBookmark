const assert = require('node:assert/strict');
const { library, save, selectLanguage, start, series } = require('../integrity/helpers.cjs');
const { version } = require('../../../package.json');

async function navigation(page, app) {
  const root = new URL('../', app).href;
  const failed = [];
  page.on('response', r => { if (r.status() >= 400) failed.push(r.url()); });
  await page.goto(root);
  assert.equal(await page.locator('#library-heading').count(), 0);
  await page.locator('a[href="./app/"]').first().click();
  await library(page);
  assert.equal(page.url(), app);

  await page.goto(app.slice(0, -1) + '?test=1#new');
  await page.locator('#editor').waitFor();
  assert.equal(page.url(), app + '?test=1#new');
  await page.goto(app + '#new');
  await page.fill('[name=title]', 'Serie de control');
  await save(page);
  assert.equal(page.url(), app + '#series/1');
  await page.reload();
  await page.locator('#detail-heading').waitFor();
  assert.equal(await page.innerText('#detail-heading'), 'Serie de control');

  for (const id of ['help', 'about', 'privacy', 'branding']) {
    await page.goto(app + 'information.html#' + id);
    await page.locator('#' + id + ':target').waitFor();
    await page.locator('.app-bar a[data-i18n=library]').click();
    await library(page);
    assert.equal(page.url(), app);
    assert.equal(await page.innerText('.series-title'), 'Serie de control');
  }
  assert.deepEqual(failed, []);
}

async function resources(page, app) {
  const assets = new Set();
  await page.goto(app);
  await library(page);
  for (const lang of ['es', 'en']) {
    await selectLanguage(page, lang);
    const url = await page.locator('link[rel=manifest]').evaluate(el => el.href);
    const manifest = await (await page.request.get(url)).json();
    assert.equal(manifest.lang, lang);
    for (const field of ['start_url', 'scope']) assert.equal(new URL(manifest[field], url).href, app);
    for (const icon of manifest.icons) assets.add(new URL(icon.src, url).href);
  }
  await page.goto(app + 'information.html#about');
  await page.locator('html[lang=en]').waitFor();
  const links = await page.locator('link[href], #about a[href]').evaluateAll(nodes => nodes.map(n => n.href));
  for (const link of links) {
    if (new URL(link).origin === new URL(app).origin) assets.add(link);
  }
  for (const link of assets) {
    const response = await page.request.get(link);
    assert.equal(response.status(), 200, link);
    if (!link.includes('information.html')) {
      assert.doesNotMatch(response.headers()['content-type'] || '', /text\/html/, link);
    }
  }
}

async function footer(page, app) {
  const root = new URL('../', app).href;
  const links = page.locator('.info-links a');
  await start(page, app, [series('Luna')]);
  for (const lang of ['es', 'en']) {
    const es = lang === 'es';
    await page.setViewportSize(es ? { width: 1280, height: 800 } : { width: 390, height: 844 });
    await selectLanguage(page, lang);
    assert.deepEqual(await links.allInnerTexts(), es
      ? ['Presentación', 'Ayuda', 'Acerca de SeriBookmark', 'Privacidad y datos']
      : ['Overview', 'Help', 'About SeriBookmark', 'Privacy and data']);
    const label = (es ? 'Versión ' : 'Version ') + version;
    assert.equal(await page.innerText('.footer-version'), label);
    await links.nth(2).click();
    assert.equal(await page.innerText('#info-dialog .about-version'), label);
    await page.keyboard.press('Escape');
    await page.locator('#info-dialog').waitFor({ state: 'hidden' });
    assert.ok(await links.nth(2).evaluate(link => document.activeElement === link));
  }

  for (const mode of ['library', 'overview', 'auto']) {
    await page.click('.preferences-toggle');
    await page.click('#start-page-choices [value=' + mode + ']');
    await links.first().press('Enter');
    await page.locator('.hero .cta').waitFor();
    assert.equal(page.url(), root + '?overview');
    assert.equal(await page.getAttribute('html', 'lang'), 'en');
    await page.reload();
    await page.locator('.hero .cta').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('seribookmark.startPage')),
      mode === 'auto' ? null : mode);
    await page.goto(root, { waitUntil: 'commit' });
    if (mode === 'overview') await page.click('.hero .cta');
    await library(page);
    assert.equal(page.url(), app);
    assert.equal(await page.innerText('.series-title'), 'Luna');
  }
}

async function bookmarks(page, app) {
  await start(page, app, [series('Luna')]);
  for (const [old, current, selector] of [
    ['nueva', 'new', '#editor'], ['serie/1', 'series/1', '#detail-heading'], ['editar/1', 'edit/1', '#editor'],
  ]) {
    await page.goto(app + '#' + old);
    await page.waitForURL(app + '#' + current);
    await page.locator(selector).waitFor();
  }
  for (const [old, current] of [
    ['ayuda', 'help'], ['acerca', 'about'], ['privacidad', 'privacy'], ['identidad', 'branding'],
    ['licencias', 'licenses'], ['ayuda-5', 'help-5'], ['ayuda-6.2', 'help-6.2'],
  ]) {
    await page.goto(app + 'informacion.html?test=1#' + old);
    await page.waitForURL(app + 'information.html?test=1#' + current);
    if (!current.includes('-') && current !== 'licenses') await page.locator('#' + current + ':target').waitFor();
  }
  for (const lang of ['en', 'es']) {
    await selectLanguage(page, lang);
    await page.locator('[lang=' + lang + '] details[data-question="6.2"][open]:visible').waitFor();
  }
  const root = new URL('../', app).href;
  await page.goto(root + '?presentacion#como-funciona');
  await page.waitForURL(root + '?presentacion#how-it-works');
  await page.locator('#how-it-works:target').waitFor();
  await page.goto(root);
  await library(page);
  assert.equal(page.url(), app);
}

module.exports = [
  ['Routes · saved links, question numbers and automatic start', bookmarks],
  ['Routes · bilingual footer, version and overview with all three start preferences', footer],
  ['Routes · home, direct creation, reload and return from information', navigation],
  ['Routes · English and Spanish manifests, icons, styles and licenses', resources],
];
