// Serve the local build with Vite. PREVIEW_URL and CHROME_PATH are optional.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const origin = process.env.PREVIEW_URL || 'http://127.0.0.1:4173/app/';
const trigger = '.preferences-toggle';
const panel = '#preferences-panel';

async function checkTheme(page, theme, mode) {
  await page.waitForSelector('html[data-theme=' + theme + ']');
  const light = theme === 'light';
  const colors = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return [root.colorScheme, root.getPropertyValue('--page').trim(), root.getPropertyValue('--title').trim(),
      document.querySelector('meta[name=theme-color]').content.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3'),
      getComputedStyle(document.querySelector('.brand')).color];
  });
  assert.deepEqual(colors, light
    ? ['light', '#edf1fa', '#2d479b', '#ffffff', 'rgb(25, 35, 64)']
    : ['dark', '#1c1c1c', '#70a3f7', '#282828', 'rgb(223, 223, 223)']);
  assert.equal(await page.locator('#theme-choices [aria-pressed=true]').getAttribute('value'), mode);
}

async function checkMenu(page) {
  await page.click(trigger);
  const bounds = await page.locator(panel).evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
      el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth;
  });
  assert.ok(bounds, 'The panel must fit within the viewport');
}

async function checkClosed(page) {
  assert.ok(await page.locator(panel).isHidden());
  assert.equal(await page.locator(trigger).getAttribute('aria-expanded'), 'false');
  assert.ok(await page.locator(trigger).evaluate(el => el === document.activeElement));
}

async function run(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 760 }, locale: 'es-ES', colorScheme: 'dark' });
  const errors = [];
  context.on('weberror', err => errors.push(err.error().message));
  context.setDefaultTimeout(5000);
  const page = await context.newPage();
  await page.goto(origin);
  await page.waitForSelector('#library-heading');
  assert.equal(await page.title(), 'SeriBookmark');
  assert.equal(await page.locator('.brand').innerText(), 'SeriBookmark');
  await checkTheme(page, 'dark', 'auto');
  assert.deepEqual(await page.locator('#language-choices button').evaluateAll(nodes => nodes.map(n => n.value)),
    ['auto', 'en', 'es']);
  assert.equal(await page.locator(trigger + ' span').isVisible(), width > 750);
  assert.equal(await page.evaluate(() => localStorage.getItem('serifolio.theme')), null);
  await page.emulateMedia({ colorScheme: 'light' });
  await checkTheme(page, 'light', 'auto');
  await checkMenu(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.emulateMedia({ colorScheme: 'dark' });
  await checkTheme(page, 'light', 'light');
  await checkClosed(page);
  await page.reload();
  await checkTheme(page, 'light', 'light');
  const info = await context.newPage();
  await info.goto(new URL('information.html#privacy', origin).href);
  await checkTheme(info, 'light', 'light');
  await info.evaluate(() => window.scrollTo(0, 0));
  await checkMenu(info);
  await info.click('#theme-choices [value=dark]');
  await checkClosed(info);
  await checkTheme(page, 'dark', 'dark');
  await checkMenu(page);
  await page.keyboard.press('Escape');
  await checkClosed(page);
  await page.click('#add-series');
  await page.fill('[name=title]', 'Borrador');
  await page.fill('[name=notes]', 'Notas de prueba');
  for (const section of ['help', 'about', 'privacy']) {
    await page.click('.info-links a[href$="#' + section + '"]');
    await page.waitForSelector('#info-dialog[open]');
    assert.equal(await page.locator('#info-dialog .preferences').count(), 0);
    assert.equal(await page.locator('.app-bar .preferences-toggle').count(), 1);
    assert.ok(await page.locator('#info-close').evaluate(button =>
      button.parentElement.getBoundingClientRect().right - button.getBoundingClientRect().right <= 16));
    assert.doesNotMatch(await page.locator('#info-dialog').textContent(), /serifolio/i);
    if (section === 'about') {
      const policy = page.locator('#info-content [data-branding]');
      const before = page.url();
      await policy.click();
      await page.locator('#info-content .branding[lang=en]').waitFor();
      assert.equal(page.url(), before);
      assert.equal(await page.locator('#info-back').getAttribute('aria-label'), 'Back to About');
      await page.click('#info-back');
      await policy.waitFor();
      assert.ok(await policy.evaluate(link => document.activeElement === link));
    }
    if (section === 'help') {
      await page.locator('#help-topics button').last().click();
      await page.click('#info-content [data-question="6.1"] summary');
      await page.waitForSelector('#info-content details[open]');
    }
    // Change preferences from another tab while the information dialog stays open.
    const position = await page.locator('#info-content').evaluate(el => el.scrollTop);
    await checkMenu(info);
    await info.click('#theme-choices [value=light]');
    await checkClosed(info);
    await checkTheme(page, 'light', 'light');
    assert.equal(await page.locator('#info-content').evaluate(el => el.scrollTop), position);
    assert.equal(await page.locator('#info-dialog').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
    if (section === 'help') {
      await checkMenu(info);
      await info.click('#language-choices [value=en]');
      await checkClosed(info);
      await page.waitForSelector('html[lang=en]');
      await page.waitForSelector('#info-content details[open] .help-answer:visible');
      assert.match(await page.locator('#info-content details[open]').innerText(), /Preferences/);
      assert.equal(await page.locator('html').getAttribute('lang'), 'en');
      await checkTheme(page, 'light', 'light');
    }
    await checkMenu(info);
    await info.click('#theme-choices [value=auto]');
    await checkClosed(info);
    await checkTheme(page, 'dark', 'auto');
    assert.ok(await page.locator('#info-dialog').isVisible());
    assert.equal(await page.locator('#info-dialog .preferences-toggle').count(), 0);
    await page.click('#info-close');
    await page.locator('#info-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.inputValue('[name=title]'), 'Borrador');
    assert.equal(await page.inputValue('[name=notes]'), 'Notas de prueba');
  }
  await info.close();
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await checkTheme(page, 'dark', 'auto');
  await page.emulateMedia({ colorScheme: 'light' });
  await checkTheme(page, 'light', 'auto');
  assert.equal(await page.evaluate(() => localStorage.getItem('serifolio.theme')), null);
  await page.setViewportSize({ width, height: 305 });
  await checkMenu(page);
  await page.click('#language-choices [value=es]');
  await checkClosed(page);
  assert.equal(await page.locator('html').getAttribute('lang'), 'es');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('Preferences OK', width);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  try {
    console.log(browser.version());
    for (const width of [320, 390, 1280]) await run(browser, width);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
