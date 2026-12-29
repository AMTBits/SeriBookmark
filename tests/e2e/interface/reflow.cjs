const assert = require('node:assert/strict');
const { start, series, selectLanguage } = require('../integrity/helpers.cjs');

const widths = [320, 384, 385, 540, 541, 750, 751];
const normal = series('Luna', { personalStatus: 'dropped', productionStatus: 'unknown', season: 2, episode: 7 });
const large = 123456789012345;

async function resize(page, width, height = 700) {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function font(page, standard) {
  // The default browser font also affects media queries in em units.
  const session = await page.context().newCDPSession(page);
  await session.send('Page.setFontSizes', { fontSizes: { standard } });
  // Closing the context resets the font. Disconnecting sooner would undo the setting.
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('html').evaluate(el => getComputedStyle(el).fontSize), standard + 'px');
}

async function fit(page, selectors) {
  const overflow = await page.locator('html, ' + selectors).evaluateAll(elements => elements
    .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth)
    .map(el => [el.id || el.className || el.tagName, el.scrollWidth, el.clientWidth]));
  assert.deepEqual(overflow, [], 'Overflow at ' + page.viewportSize().width + ' px ' + JSON.stringify(overflow));
}

async function detail(page, origin, lang) {
  await start(page, origin, [normal]);
  await selectLanguage(page, lang);
  await page.locator('.series-card').click();
  await page.locator('#detail-heading').waitFor();
  for (const size of [16, 32]) {
    await font(page, size);
    for (const width of widths) {
      await resize(page, width);
      await fit(page, '#detail-statuses, .badge, .fact-grid, .fact-grid > *');
      const overlap = await page.locator('#edit-series').evaluate(button => {
        const box = button.getBoundingClientRect();
        return [...document.querySelectorAll('#detail-statuses .badge')].some(item => {
          const r = item.getBoundingClientRect();
          return r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom;
        });
      });
      assert.equal(overlap, false, 'Edit overlaps a status at ' + width);
    }
  }
}

async function progress(page, origin, lang) {
  await start(page, origin, [series('Sol', { season: large, episode: large })]);
  await selectLanguage(page, lang);
  for (const width of widths) {
    await resize(page, width);
    await fit(page, '.series-card, .meta');
  }
  await resize(page, 320);
  await page.locator('.series-card').click();
  await page.locator('#detail-progress').waitFor();
  assert.deepEqual((await page.locator('#detail-progress').innerText()).match(/\d+/g), [String(large), String(large)]);
  await fit(page, '.fact-grid, #detail-progress');
}

async function spacing(page, origin, lang) {
  await start(page, origin, [normal]);
  await selectLanguage(page, lang);
  await page.addStyleTag({ content: `
    * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }
    p { margin-bottom: 2em !important; }
  ` });
  await page.locator('#search').fill('Luna');
  for (const width of widths) {
    await resize(page, width);
    assert.ok(await page.locator('#search-hint').isVisible());
    await fit(page, '.library-search, .library-search > *, .series-card, .badge, .meta');
  }
}

async function menu(page, origin, lang) {
  await start(page, origin);
  await selectLanguage(page, lang);
  for (const url of [origin, origin + 'information.html']) {
    await page.goto(url);
    await resize(page, 320);
    await font(page, 32);
    await page.locator('.preferences-toggle').click();
    await page.locator('#preferences-panel').waitFor();
    await fit(page, '#preferences-panel, #preferences-panel button, #preferences-panel small, .help-topic summary');
  }
}

async function help(page, origin, lang, size) {
  await start(page, origin);
  await selectLanguage(page, lang);
  await resize(page, 320, 256);
  await font(page, size);
  await page.locator('.info-links [href$="#help"]').click();
  await page.locator('#help-topics button').nth(3).click();
  const question = page.locator('#info-content [data-question="4.1"] summary');
  await question.waitFor();
  for (let i = 0; i < 8 && !await question.evaluate(el => el.matches(':focus')); i++) {
    await page.keyboard.press('Tab');
  }
  // Check the text itself since the focus outline may peek out behind the heading.
  assert.ok(await question.evaluate(el => {
    const text = el.lastElementChild;
    const r = text.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return el.matches(':focus') && text.contains(hit);
  }));
  if (size === 16) {
    assert.equal(await page.locator('#info-content h3').evaluate(el => getComputedStyle(el).position), 'sticky');
  }
}

async function range(page, origin, lang) {
  await start(page, origin);
  await selectLanguage(page, lang);
  await page.locator('#add-series').click();
  await page.locator('#add-service').click();
  const mode = page.locator('[name=seasonMode]');
  await mode.selectOption('range');
  assert.equal(await mode.locator(':checked').textContent(), lang === 'es' ? 'Rango de temporadas' : 'Season range');
  for (const width of [320, 541, 568]) {
    await resize(page, width);
    // Estimate the text area of a native select. Arrow width varies by browser.
    const fits = await page.locator('[name=seasonMode], [name=provider]').evaluateAll(elements => elements.every(el => {
      const css = getComputedStyle(el);
      const context = document.createElement('canvas').getContext('2d');
      context.font = css.font;
      return context.measureText(el.selectedOptions[0].textContent).width <=
        el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - 16;
    }));
    assert.ok(fits, 'Service range and selection at ' + width);
  }
}

module.exports = ['es', 'en'].flatMap(lang => {
  const colorScheme = lang === 'es' ? 'dark' : 'light';
  return [
    ['Details and statuses at 100% and 200%', detail],
    ['Extreme progress values', progress],
    ['Spacing and search', spacing],
    ['Preferences at 200% on both pages', menu],
    ['Help 4.1 at 100%', help, 16],
    ['Help 4.1 at 200%', help, 32],
    ['Season range', range],
  ].map(([name, test, size]) => [name + ' · ' + lang + ' · ' + colorScheme, async (page, origin) => {
    await page.emulateMedia({ colorScheme });
    await test(page, origin, lang, size);
  }]);
});
