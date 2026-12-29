const assert = require('node:assert/strict');
const { start, series, readDatabase, save, selectLanguage } = require('../integrity/helpers.cjs');

async function checkRejection(page, spanish, english, { source = page, duplicate = false } = {}) {
  const before = await readDatabase(page);
  const error = page.locator(duplicate ? '#duplicate-error' : '#form-error');
  await page.locator('[data-save-series]:visible').last().click();
  await error.filter({ hasText: spanish }).waitFor();
  // The original rejection may require a transaction. Translating it must never repeat it.
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    window.writeCount = 0;
    IDBDatabase.prototype.transaction = function (...args) {
      if (args[1] === 'readwrite') window.writeCount++;
      return transaction.apply(this, args);
    };
  });
  for (const [language, pattern] of [['en', english], ['es', spanish]]) {
    await selectLanguage(source, language);
    await page.locator('html[lang=' + language + ']').waitFor();
    assert.equal(await error.isVisible(), true);
    assert.match(await error.innerText(), pattern);
    if (duplicate) {
      const link = error.locator('a');
      assert.equal(await link.getAttribute('href'), '#series/1');
      assert.equal(await link.getAttribute('target'), '_blank');
      assert.equal(await link.innerText(), language === 'en' ? 'View existing series' : 'Ver la ficha existente');
      assert.equal(await page.locator('[name=title]').getAttribute('aria-describedby'), 'duplicate-error');
    }
    assert.equal(await page.evaluate(() => window.writeCount), 0);
    assert.deepEqual(await readDatabase(page), before);
  }
}

async function invalidLink(page, origin) {
  await start(page, origin);
  await page.locator('#add-series').click();
  await page.locator('[name=title]').fill('Mar');
  const link = page.locator('[name=wikipediaUrl]');
  await link.fill('https://example.org/wiki/Mar');
  await checkRejection(page, /Introduce un enlace HTTP/, /Enter an HTTP or HTTPS link/);
  assert.equal(await link.inputValue(), 'https://example.org/wiki/Mar');
  await link.fill('https://es.wikipedia.org/wiki/Mar');
  await save(page);
  assert.equal(await page.locator('#wiki-link').getAttribute('href'), 'https://es.wikipedia.org/wiki/Mar');
}

async function invalidRange(page, origin) {
  await start(page, origin);
  await page.locator('#add-series').click();
  await page.locator('[name=title]').fill('Bosque');
  for (const provider of ['netflix', 'filmin']) {
    await page.locator('#add-service').click();
    await page.locator('[name=provider]').last().selectOption(provider);
  }
  await page.locator('[name=seasonMode]').last().selectOption('range');
  const from = page.locator('[name=seasonFrom]').last();
  const to = page.locator('[name=seasonTo]').last();
  await from.fill('4');
  await to.fill('2');
  await checkRejection(page, /Servicio 2\. Revisa las temporadas/, /Service 2\. Check the season numbers/);
  assert.equal(await from.inputValue(), '4');
  assert.equal(await to.inputValue(), '2');
  await to.fill('5');
  await save(page);
  const service = (await readDatabase(page)).records[0].services[1];
  assert.deepEqual([service.provider, service.seasonFrom, service.seasonTo], ['filmin', 4, 5]);
}

async function fixWithoutTyping(page, origin) {
  await page.route('https://*.wikipedia.org/w/rest.php/**', route =>
    route.fulfill({ json: { pages: [{ title: 'Costa', key: 'Costa' }] } }));
  await start(page, origin);
  await page.click('#add-series');
  await page.fill('[name=title]', 'Costa');
  await page.fill('[name=wikipediaUrl]', 'https://example.org/wiki/Costa');
  const submit = page.locator('[data-save-series]:visible').last();
  const error = page.locator('#form-error');
  await submit.click();
  await error.filter({ hasText: /Wikipedia/ }).waitFor();
  await page.click('#wiki-search');
  await page.click('.wiki-result');
  assert.equal(await error.isVisible(), false);
  await page.click('#add-service');
  await page.selectOption('[name=provider]', 'other');
  await page.fill('[name=customName]', '   ');
  await submit.click();
  await error.filter({ hasText: /Servicio 1/ }).waitFor();
  await page.click('[data-remove-service]');
  assert.equal(await error.isVisible(), false);
  assert.deepEqual((await readDatabase(page)).records, []);
}

async function duplicateTitle(page, origin) {
  await start(page, origin, [series('Mar', { personalStatus: 'watching' })]);
  await page.locator('#add-series').click();
  const title = page.locator('[name=title]');
  await title.fill('MAR');
  await checkRejection(page, /«Mar».*Estado de esa ficha: Viendo/, /“Mar”.*Watch status: Watching/, { duplicate: true });
  assert.equal(await title.inputValue(), 'MAR');
  await title.fill('Mar 2026');
  assert.equal(await page.locator('#duplicate-error').isVisible(), false);
  await save(page);
  assert.deepEqual((await readDatabase(page)).records.map(row => row.title), ['Mar', 'Mar 2026']);
}

async function literalText(page, origin) {
  const title = '<b>Mar</b> & "Sol"';
  const notes = 'Notas <em>sin formato</em>';
  const customName = '<i>Mi canal</i>';
  const service = { provider: 'other', customName, use: 'available', allSeasons: false, seasonFrom: null, seasonTo: null };
  await start(page, origin, [series(title, { notes, services: [service] })]);
  async function literal(selector, value) {
    const node = page.locator(selector);
    await node.waitFor();
    assert.ok((await node.textContent()).includes(value), selector);
    assert.equal(await node.locator('b, em, i').count(), 0);
  }
  await literal('.series-title', title);
  await page.click('#open-filters');
  await literal('#platform-options', customName);
  await page.click('#cancel-filters');
  await page.click('.series-card');
  await literal('#detail-heading', title);
  await literal('#detail-notes', notes);
  await literal('#detail-services', customName);
  await page.click('#delete-series');
  await literal('#delete-description', title);
  await page.keyboard.press('Escape');
  await page.click('#detail-back');
  await page.click('#add-series');
  await page.fill('[name=title]', title);
  await page.locator('[data-save-series]:visible').last().click();
  await literal('#duplicate-error', title);
  assert.equal((await readDatabase(page)).records.length, 1);
}

async function conflict(page, origin) {
  await start(page, origin, [series('Isla')]);
  await page.locator('.series-card').click();
  await page.locator('#detail-heading').waitFor();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await page.locator('#edit-series').click();
  await page.locator('[name=notes]').fill('Mi borrador');
  await other.locator('#edit-series').click();
  await other.locator('[name=notes]').fill('Cambio guardado');
  await save(other);
  await checkRejection(page, /La ficha ha cambiado en otra pestaña.*Abrir la ficha actualizada/s,
    /This series was changed in another tab.*Open the updated series/s, { source: other });
  const link = page.locator('#form-error a');
  assert.equal(await link.getAttribute('rel'), 'noopener');
  const newTab = page.context().waitForEvent('page');
  await link.press('Enter');
  const latest = await newTab;
  await latest.locator('#detail-heading').waitFor();
  assert.equal(await latest.innerText('#detail-notes'), 'Cambio guardado');
  assert.equal(await latest.evaluate(() => window.opener), null);
  await latest.close();
  assert.equal(await page.locator('[name=notes]').inputValue(), 'Mi borrador');
  await page.locator('[data-cancel-edit]:visible').last().click();
  await page.locator('#edit-series').click();
  await page.locator('#editor-heading').waitFor();
  assert.equal(await page.locator('#form-error').isVisible(), false);
  assert.equal(await page.locator('[name=notes]').inputValue(), 'Cambio guardado');
}

module.exports = [
  ['Literal text in the library, filters, details, deletion and duplicate warnings', literalText],
  ['F03 · Invalid link and correction', invalidLink],
  ['F03 · Invalid range with service number', invalidRange],
  ['F03 · Fix a link by selecting a result and remove the invalid row', fixWithoutTyping],
  ['F03 · Duplicate warning with status and a link to the entry', duplicateTitle],
  ['F03 · Conflict translated from another tab', conflict],
];
