const assert = require('node:assert/strict');
const { library, selectLanguage } = require('../integrity/helpers.cjs');
const catalogs = { es: require('../../../src/landing/es.json'), en: require('../../../src/landing/en.json') };

async function open(page, app, width) {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(new URL('../', app).href);
  await page.locator('.preferences .preferences-toggle').waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('a[href="./app/"]').count(), 4);
  assert.equal(await page.locator('main > section').count(), 6);
  assert.equal(await page.locator('.features article').count(), 6);
  assert.doesNotMatch(await page.innerText('body'), /\{\{/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
}

function navigation(width) {
  return async (page, app) => {
    await open(page, app, width);
    const menu = page.locator('#menu');
    const mobile = width < 901;
    assert.equal(await menu.isVisible(), mobile);
    if (mobile) {
      await menu.press('Enter');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#sections').isVisible(), false);
      assert.equal(await page.locator('#menu:focus').count(), 1);
    }
    for (const id of ['features', 'how-it-works', 'your-data', 'installation']) {
      if (mobile) await menu.click();
      const link = page.locator('nav a[href="#' + id + '"]');
      await link.click();
      await page.waitForFunction(hash => location.hash === hash &&
        document.querySelector('nav [aria-current]')?.hash === hash, '#' + id);
      assert.equal(await page.locator('#sections').isVisible(), !mobile);
      const header = await page.locator('body > header').boundingBox();
      assert.equal(header.y, 0);
      assert.ok((await page.locator('#' + id + ' h2').boundingBox()).y >= header.height);
    }
    await page.locator('.end a').click();
    await page.waitForFunction(() => window.scrollY === 0);
    await page.locator('.hero .cta').click();
    await library(page);
    assert.equal(page.url(), app);
  };
}

async function checkCaptures(page, language, theme) {
  const images = await page.locator('img[data-capture]').evaluateAll(async nodes => {
    await Promise.all(nodes.map(img => {
      img.loading = 'eager';
      return img.decode();
    }));
    return nodes.map(img => img.currentSrc);
  });
  const dir = new URL('../images/' + language + '/', await page.locator('.hero .cta').evaluate(a => a.href));
  const names = ['library', 'phone', 'add', 'progress', 'list', 'library', 'library'];
  assert.deepEqual(images, names.map((name, i) =>
    new URL(name + '-' + (i === 6 ? 'dark' : theme) + '.png', dir).href));
}

async function themes(page, app) {
  await open(page, app, 390);
  const other = await page.context().newPage();
  await other.goto(app);
  await library(other);
  const choose = async (target, value) => {
    await target.locator('.preferences-toggle').click();
    await target.locator('#theme-choices [value=' + value + ']').click();
  };
  const check = async theme => {
    await page.locator('html[data-theme=' + theme + ']').waitFor();
    await checkCaptures(page, 'es', theme);
  };
  await check('light');
  await choose(page, 'dark');
  await other.locator('html[data-theme=dark]').waitFor();
  await page.reload();
  await check('dark');
  await choose(other, 'light');
  await check('light');
  await choose(page, 'auto');
  await page.emulateMedia({ colorScheme: 'dark' });
  await check('dark');
  await other.close();
}

async function languages(page, app) {
  await open(page, app, 390);
  const other = await page.context().newPage();
  await other.goto(app);
  await library(other);
  const choose = async mode => {
    // locator.click() scrolls the sticky header to the center before clicking.
    const rect = await page.locator('.preferences-toggle').boundingBox();
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.locator('#language-choices [value=' + mode + ']').click();
    assert.ok(await page.locator('.preferences-toggle:focus').count());
  };
  const check = async lang => {
    const en = lang === 'en';
    await page.locator('html[lang=' + lang + ']').waitFor();
    assert.equal(await page.title(), catalogs[lang].pageTitle);
    assert.equal(await page.getAttribute('meta[name=description]', 'content'), catalogs[lang].metaDescription);
    assert.equal(await page.innerText('h1'), en ? 'Where did you\nleave off?' : '¿Por dónde\nibas en tu serie?');
    assert.equal(await page.getAttribute('#menu', 'aria-label'), en ? 'Menu' : 'Menú');
    assert.equal(await page.getAttribute('#sections', 'aria-label'), en ? 'Sections' : 'Secciones');
    assert.equal(await page.getAttribute('.preferences-toggle', 'aria-label'), en ? 'Preferences' : 'Preferencias');
    assert.equal(await page.innerText('.skip'), en ? 'Skip to content' : 'Saltar al contenido');
    assert.match(await page.innerText('.end'), en ? /Version \d+\./ : /Versión \d+\./);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  };
  await check('es');
  await page.locator('#your-data').evaluate(el => el.scrollIntoView());
  const top = async () => (await page.locator('#your-data').boundingBox()).y;
  const before = await top();
  const start = await page.evaluate(() => performance.timeOrigin);
  await choose('en');
  await check('en');
  assert.equal(await page.evaluate(() => performance.timeOrigin), start);
  assert.ok(Math.abs(await top() - before) < 2, 'Keep the current reading position');
  await other.locator('html[lang=en]').waitFor();
  assert.equal(await other.innerText('#library-heading'), 'Build your series library');
  await checkCaptures(page, 'en', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.locator('html[data-theme=dark]').waitFor();
  await checkCaptures(page, 'en', 'dark');
  await page.reload();
  await check('en');
  await selectLanguage(other, 'es');
  await check('es');
  await checkCaptures(page, 'es', 'dark');
  await selectLanguage(other, 'en');
  await check('en');
  await choose('auto');
  await check('es');
  await other.locator('html[lang=es]').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('serifolio.language')), null);
  await other.close();
}

async function help(page, app) {
  await open(page, app, 390);
  const root = page.url();
  for (const [hash, selector] of [
    ['help-5.3', 'details[data-question="5.3"][open]'],
    ['help-5', '.help-topic:nth-child(5)'],
    ['help-6.2', 'details[data-question="6.2"][open]'],
    ['help-6.3', 'details[data-question="6.3"][open]'],
    ['licenses', '[data-licenses]'],
  ]) {
    const href = await page.locator('a[href$="#' + hash + '"]').evaluate(link => link.href);
    assert.equal(href, app + 'information.html#' + hash);
    await page.goto(href);
    for (const lang of ['es', 'en']) {
      if (lang === 'en') await selectLanguage(page, lang);
      await page.waitForFunction(query => {
        const element = document.querySelector(query);
        return element && Math.abs(element.getBoundingClientRect().top) < 60;
      }, 'section > [lang="' + lang + '"] ' + selector);
    }
    await selectLanguage(page, 'es');
    await page.goto(root);
  }
}

function dialogs(width, lang) {
  return async (page, app) => {
    const mobile = width <= 750;
    await open(page, app, width);
    await page.click('.preferences-toggle');
    await page.click('#language-choices [value=' + lang + ']');
    const url = new URL('../?overview#your-data', app).href;
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    const dialog = page.locator('#info-dialog');
    const links = page.locator('a[aria-haspopup="dialog"]');
    assert.equal(await links.count(), 8);
    for (const [hash, selector] of [
      ['help-5.3', '[data-question="5.3"][open] summary'],
      ['help-5', '[data-question="5.1"] summary'],
      ['help-6.2', '[data-question="6.2"][open] summary'],
      ['help-6.3', '[data-question="6.3"][open] summary'],
      ['help', '#help-topics button:first-child'],
      ['about', '.about-version'],
      ['privacy', '.privacy p:first-child'],
      ['licenses', '[data-licenses]'],
    ]) {
      const link = page.locator('a[href$="#' + hash + '"]');
      await link.evaluate(a => a.scrollIntoView({ block: 'center' }));
      const y = await page.evaluate(() => scrollY);
      await link.click();
      await dialog.waitFor();
      assert.equal(page.url(), url);
      assert.equal(await page.getAttribute('html', 'lang'), lang);
      assert.ok(await dialog.locator(selector).evaluate(node => {
        const rect = node.getBoundingClientRect();
        const body = node.closest('.info-body').getBoundingClientRect();
        return rect.top >= body.top - 1 && rect.top < body.bottom && rect.width > 0;
      }), hash);
      if (hash === 'licenses') {
        assert.equal(await dialog.locator('a[href$="/LICENSE"]').evaluate(a => a.href), app + 'LICENSE');
        await dialog.locator('[data-branding]').click();
        await dialog.locator('.branding').waitFor();
        await page.goBack();
        await dialog.locator('[data-licenses]').waitFor();
      }
      if (mobile && hash === 'help-6.2') {
        await page.click('#info-back');
        await page.locator('#help-topics button').first().click();
      }
      if (hash === 'privacy') await page.goBack();
      else if (hash === 'help') await page.keyboard.press('Escape');
      else await page.click('#info-close');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(page.url(), url);
      await page.waitForFunction(top => Math.abs(scrollY - top) < 2, y, { timeout: 1500 });
      assert.ok(await link.evaluate(a => document.activeElement === a), hash);
    }
  };
}

async function indexing(page, app) {
  const root = new URL('../', app);
  const preview = root.pathname !== '/';
  const origin = 'https://seribookmark.com/';
  const paths = { 'x-default': '', es: 'es/', en: 'en/' };
  const get = path => page.request.get(new URL(path, root).href);
  for (const path of [...Object.values(paths), 'app/', 'app/information.html']) {
    const response = await get(path);
    assert.equal(response.status(), 200);
    const html = await response.text();
    const internal = path.startsWith('app/');
    assert.equal(html.includes('<meta name="robots" content="noindex">'), preview || internal, path);
    assert.doesNotMatch(html, /\{\{|%APP_VERSION%/);
    if (preview || internal) assert.doesNotMatch(html, /rel="canonical"|hreflang=/);
    if (internal) continue;
    const lang = path === 'es/' ? 'es' : 'en';
    const catalog = catalogs[lang];
    assert.ok(html.includes('<html lang="' + lang + '"'));
    assert.ok(html.includes('>' + catalog.pageTitle + '</title>'));
    assert.ok(html.includes('name="description" content="' + catalog.metaDescription + '"'));
    assert.ok(html.includes('>' + catalog.headline + '</span>'));
    if (preview) continue;
    assert.ok(html.includes('rel="canonical" href="' + origin + path + '"'));
    for (const [language, target] of Object.entries(paths)) {
      assert.ok(html.includes('hreflang="' + language + '" href="' + origin + target + '"'));
    }
  }
  const robots = await get('robots.txt');
  const sitemap = await get('sitemap.xml');
  if (preview) {
    assert.equal(robots.status(), 404);
    assert.equal(sitemap.status(), 404);
  } else {
    assert.equal(await robots.text(), 'User-agent: *\nAllow: /\n\nSitemap: ' + origin + 'sitemap.xml\n');
    const urls = [...(await sitemap.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
    assert.deepEqual(urls, Object.values(paths).map(path => origin + path));
  }
}

async function firstVisit(page, app) {
  const root = new URL('../', app).href;
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(root + 'en/');
  const notice = page.locator('#language-notice');
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
  assert.equal(await notice.getAttribute('lang'), 'es');
  assert.ok(await notice.isVisible());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await checkCaptures(page, 'en', 'dark');
  await notice.locator('a').press('Enter');
  await page.waitForURL(root + 'es/');
  assert.equal(await page.getAttribute('html', 'lang'), 'es');
  assert.ok(await notice.isHidden());
  assert.deepEqual(await page.evaluate(() => [localStorage.getItem('serifolio.language'),
    localStorage.getItem('seribookmark.libraryUsed'), localStorage.getItem('seribookmark.visited')]), [null, null, '1']);
  await page.goto(root + 'en/');
  assert.equal(await page.getAttribute('html', 'lang'), 'es');
  assert.equal(await page.title(), catalogs.en.pageTitle);
  assert.ok(await notice.isHidden());
  await checkCaptures(page, 'es', 'dark');
  await page.locator('.hero .cta').click();
  await library(page);
  assert.equal(page.url(), app);
  await selectLanguage(page, 'en');
  await page.evaluate(() => localStorage.setItem('seribookmark.startPage', 'library'));
  await page.goto(root + 'es/');
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
  assert.equal(await page.title(), catalogs.es.pageTitle);
  assert.ok(await notice.isHidden());
  await page.locator('a[href$="#help"]').click();
  await page.locator('#info-dialog[open] #help-topics').waitFor();
  assert.equal(page.url(), root + 'es/');
  await page.keyboard.press('Escape');
  await page.locator('#info-dialog').waitFor({ state: 'hidden' });
  assert.equal(page.url(), root + 'es/');
}

async function englishBrowser(page, app) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'languages', { value: ['en-GB'] }));
  const root = new URL('../', app).href;
  await page.goto(root + 'es/');
  const notice = page.locator('#language-notice');
  assert.equal(await notice.getAttribute('lang'), 'en');
  await notice.locator('button').press('Enter');
  assert.ok(await notice.isHidden());
  assert.equal(await page.getAttribute('html', 'lang'), 'es');
  await page.goto(root);
  assert.equal(page.url(), root);
  assert.equal(await page.title(), catalogs.en.pageTitle);
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
}

module.exports = [
  ['Home · indexing, metadata and initial HTML in both languages', indexing],
  ['Home · suggestion, automatic return and saved preferences', firstVisit],
  ['Home · dismiss the English suggestion and open the root', englishBrowser],
  ...[320, 390, 768, 1440].map(width => ['Home · navigation at ' + width + ' px', navigation(width)]),
  ['Home · theme changes and screenshots', themes],
  ['Home · shared language, persistence and screenshots', languages],
  ['Home · direct help and license links', help],
  ['Home · mobile information dialogs and return to overview', dialogs(390, 'es')],
  ['Home · desktop information dialogs and return to overview', dialogs(1280, 'en')],
];
