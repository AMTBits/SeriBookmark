const assert = require('node:assert/strict');
const { start, series, selectLanguage } = require('../integrity/helpers.cjs');

async function header(page, origin, lang, theme) {
  await page.emulateMedia({ colorScheme: theme });
  await start(page, origin, [series('Luna')]);
  await selectLanguage(page, lang);
  for (const url of [origin, origin + 'information.html']) {
    await page.goto(url);
    await page.locator('.preferences-toggle').focus();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 384, 385, 390, 540, 541, 750, 751, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      const state = await page.locator('.app-bar').evaluate(bar => {
        const brand = bar.querySelector('.brand');
        const gear = bar.querySelector('.preferences-toggle');
        const action = bar.querySelector('.header-actions a');
        const [logo, button, link] = [brand, gear, action].map(el => el.getBoundingClientRect());
        return {
          language: document.documentElement.lang,
          theme: document.documentElement.dataset.theme,
          name: brand.textContent.trim(),
          icon: brand.querySelector('svg').getBoundingClientRect().width > 0,
          focused: gear === document.activeElement,
          label: getComputedStyle(gear.querySelector('span')).display !== 'none',
          row: logo.right <= button.left && button.right <= link.left && link.right <= innerWidth,
          targets: button.width >= 44 && button.height >= 44 && link.width >= 24 && link.height >= 24,
          height: bar.clientHeight,
        };
      });
      assert.deepEqual(state, {
        language: lang, theme, name: 'SeriBookmark', icon: true, focused: true,
        label: width > 750, row: true, targets: true, height: 68,
      }, url + ' · ' + width + ' px ' + JSON.stringify(state));
    }
  }
}

function luminance(rgb) {
  const [r, g, b] = rgb.match(/\d+/g).map(channel => {
    const v = Number(channel) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

async function contrast(page, origin, theme) {
  await page.emulateMedia({ colorScheme: theme });
  await start(page, origin, [series('Luna', { personalStatus: 'dropped', productionStatus: 'unknown', season: 2, episode: 7 })]);
  await page.locator('.series-card').waitFor();
  await page.locator('#search').focus();
  const samples = await page.evaluate(() => {
    const css = selector => getComputedStyle(document.querySelector(selector));
    const search = css('#search');
    const background = css('body').backgroundColor;
    return [
      ...['.series-card', '.badge.personal', '.badge.production', '#add-series', '#restore-backup', '#search']
        .map(selector => [selector, css(selector).color, css(selector).backgroundColor, 4.5]),
      ['metadata', css('.meta').color, css('.series-card').backgroundColor, 4.5],
      ['border', search.borderColor, search.backgroundColor, 3],
      ['focus', search.outlineColor, background, 3],
    ];
  });
  assert.ok(await page.locator('#search').evaluate(el => el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth) > 0));
  for (const [name, fg, bg, minimum] of samples) {
    // These color pairs are opaque. Composite the colors first if transparency is introduced.
    assert.match(fg, /^rgb\(/);
    assert.match(bg, /^rgb\(/);
    const a = luminance(fg), b = luminance(bg);
    const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    assert.ok(ratio >= minimum, name + ' · ' + ratio + ' < ' + minimum);
  }
}

module.exports = ['light', 'dark'].flatMap(theme => [
  ...['es', 'en'].map(lang => [
    'Headers, target sizes and focus · ' + lang + ' · ' + theme,
    (page, origin) => header(page, origin, lang, theme),
  ]),
  ['Contrast · ' + theme, (page, origin) => contrast(page, origin, theme)],
]);
