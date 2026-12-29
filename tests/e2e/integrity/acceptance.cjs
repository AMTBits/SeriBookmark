// Build first. Each option selects an isolated group of cases.
const { chromium } = require('playwright');
const { runCases } = require('./helpers.cjs');
const { persistence, conflicts } = require('./library.cjs');
const copies = require('./backups.cjs');
const failures = require('./failures.cjs');

const groups = new Map([
  ['--persistence', persistence],
  ['--conflicts', conflicts],
  ['--imports', [...copies.imports, ...failures.imports]],
  ['--restores', [...copies.restores, ...failures.restores]],
  ['--legacy', copies.legacy],
  ['--failures', failures.failures],
  ['--access', require('./access.cjs')],
  ['--notifications', require('./notifications.cjs')],
  ['--backup-ui', require('./backup-ui.cjs')],
]);

async function main(args) {
  const mode = args.includes('--pages-test') ? 'pages-test' : 'production';
  const selected = args.filter(name => name !== '--pages-test');
  for (const name of selected) {
    if (!groups.has(name)) throw new Error('Unknown option: ' + name);
  }
  const cases = (selected.length ? selected : [...groups.keys()]).flatMap(name => groups.get(name));
  const { preview } = await import('vite');
  const server = await preview({ mode, preview: { host: '127.0.0.1', port: 0, open: false } });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
    console.log('Chromium', browser.version(), mode);
    await runCases(browser, server.resolvedUrls.local[0] + 'app/', cases);
  } finally {
    await browser?.close();
    await server.close();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = { main };
