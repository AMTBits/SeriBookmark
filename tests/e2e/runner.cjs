// Build the selected mode first. Run every group by default.
const { chromium } = require('playwright');
const { runCases } = require('./integrity/helpers.cjs');

async function runGroups(groups, args = process.argv.slice(2)) {
  const pages = args.includes('--pages-test');
  const selected = args.filter(arg => arg !== '--pages-test');
  const cases = (selected.length ? selected : Object.keys(groups)).flatMap(name => {
    if (!Object.hasOwn(groups, name)) throw new Error('Unknown group: ' + name);
    return groups[name];
  });
  const { preview } = await import('vite');
  const server = await preview({
    mode: pages ? 'pages-test' : 'production',
    base: pages ? '/pruebas/' : '/',
    preview: { host: '127.0.0.1', port: 0, open: false },
  });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
    const url = server.resolvedUrls.local[0] + 'app/';
    console.log('Chromium', browser.version(), url);
    await runCases(browser, url, cases);
  } finally {
    await browser?.close();
    await server.close();
  }
}

module.exports = { runGroups };
