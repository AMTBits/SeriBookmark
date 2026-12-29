const assert = require('node:assert/strict');
const { start, series, backup, readDatabase, selectFile, selectLanguage } = require('../integrity/helpers.cjs');

async function focused(locator) {
  assert.ok(await locator.evaluate(el => el === document.activeElement), String(locator));
}

async function draft(page, origin, width) {
  await page.setViewportSize({ width, height: 720 });
  await page.emulateMedia({ colorScheme: 'light' });
  await start(page, origin);
  await page.locator('#add-series').click();
  await page.locator('[name=title]').fill('Borrador');
  await page.locator('[name=notes]').fill('Sin guardar');
}

async function returned(page, opener) {
  await page.locator('#info-dialog').waitFor({ state: 'hidden' });
  await focused(opener);
  assert.equal(await page.inputValue('[name=title]'), 'Borrador');
  assert.equal(await page.inputValue('[name=notes]'), 'Sin guardar');
  assert.equal((await readDatabase(page)).records.length, 0);
}

async function help(page, origin, width) {
  await draft(page, origin, width);
  const other = await page.context().newPage();
  await other.goto(new URL('information.html#privacy', origin).href);
  const opener = page.locator('.info-links a[href$="#help"]');
  const close = page.locator('#info-close');
  const topic = page.locator('#help-topics button').first();
  await opener.press('Enter');
  await focused(close);
  await page.keyboard.press('Tab');
  await focused(topic);
  await page.keyboard.press('Shift+Tab');
  await focused(close);
  await topic.press('Enter');
  const question = page.locator('#info-content [data-question="1.2"]');
  await question.locator('summary').press('Enter');
  await other.locator('.preferences-toggle').click();
  await other.locator('#theme-choices [value=dark]').click();
  await page.locator('html[data-theme=dark]').waitFor();
  await selectLanguage(other, 'en');
  await page.locator('html[lang=en]').waitFor();
  await focused(question.locator('summary'));
  assert.ok(await question.locator('.help-answer').isVisible());
  if (width <= 750) {
    await page.keyboard.press('Escape');
    await topic.waitFor();
    await focused(topic);
  }
  await page.keyboard.press('Escape');
  await returned(page, opener);
}

async function branding(page, origin) {
  await draft(page, origin, 390);
  const opener = page.locator('.info-links a[href$="#about"]');
  const policy = page.locator('#info-content [data-branding]');
  const identity = page.locator('#info-content .branding');
  const editor = page.url();
  await opener.press('Enter');
  await policy.press('Enter');
  await identity.waitFor();
  await focused(page.locator('#info-back'));
  await page.goBack();
  await policy.waitFor();
  await focused(policy);
  await page.goForward();
  await identity.waitFor();
  assert.equal(page.url(), editor);
  await page.keyboard.press('Escape');
  await policy.waitFor();
  await focused(policy);
  await page.keyboard.press('Escape');
  await returned(page, opener);
}

async function privacy(page, origin) {
  await draft(page, origin, 1280);
  await selectLanguage(page, 'en');
  const opener = page.locator('.info-links a[href$="#privacy"]');
  await opener.press('Enter');
  await focused(page.locator('#info-close'));
  await page.goBack();
  await returned(page, opener);
  await page.goForward();
  await page.locator('#info-dialog').waitFor();
  await focused(page.locator('#info-close'));
  await page.keyboard.press('Escape');
  await returned(page, opener);
}

async function destructive(page, origin) {
  await start(page, origin, [series('Conservar')]);
  const before = await readDatabase(page);
  for (const action of ['restore', 'delete']) {
    if (action === 'restore') {
      await selectFile(page, action, backup([series('Otra')]));
    } else {
      await selectLanguage(page, 'en');
      await page.locator('.series-card').press('Enter');
      await page.locator('#delete-series').waitFor();
      await page.locator('#delete-series').press('Enter');
    }
    const dialog = page.locator('#' + action + '-dialog');
    await dialog.waitFor();
    const cancel = dialog.locator('button').first();
    assert.equal(await cancel.getAttribute('value'), 'cancel');
    await focused(cancel);
    await page.keyboard.press('Tab');
    await focused(dialog.locator('button[value=' + action + ']'));
    await page.keyboard.press('Shift+Tab');
    await focused(cancel);
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await readDatabase(page), before);
  }
}

module.exports = [
  ['Dialogs · mobile help, keyboard, theme and language from another tab', (page, origin) => help(page, origin, 390)],
  ['Dialogs · desktop help, keyboard, theme and language from another tab', (page, origin) => help(page, origin, 1280)],
  ['Dialogs · branding, Back, Forward and return to About', branding],
  ['Dialogs · English privacy, history, Escape and draft retention', privacy],
  ['Dialogs · focus Cancel first when restoring or deleting a series', destructive],
];
