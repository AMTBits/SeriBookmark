import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderBranding, renderHelp } from '../scripts/render-help.js';

test('BRANDING.md provides separate policies for both languages', () => {
  const markdown = readFileSync(new URL('../BRANDING.md', import.meta.url), 'utf8');
  const html = renderBranding(markdown);
  const [en, es] = html.split('<div class="about branding" lang="es">');
  assert.match(en, /lang="en"/);
  assert.match(es, /Usos permitidos/);
  assert.doesNotMatch(es, /Permitted uses/);
  assert.match(en, /Permitted uses/);
  assert.doesNotMatch(en, /Usos permitidos/);
  assert.equal(renderBranding(markdown.replace(/\r?\n/g, '\r\n')), html);
  assert.throws(() => renderBranding('# Title'), /Missing branding/);
});

test('About links to versioned sources and notices in both languages', () => {
  const html = readFileSync(new URL('../src/information-sections.html', import.meta.url), 'utf8');
  const about = html.split('</section>')[0];
  for (const lang of ['es', 'en']) {
    const section = about.split('class="about" lang="' + lang + '">')[1].split('</div>')[0];
    assert.ok(section.includes('href="https://github.com/AMTBits/SeriBookmark/tree/v%APP_VERSION%"'));
    assert.ok(section.includes('href="./THIRD_PARTY_NOTICES.txt"'));
    assert.ok(section.includes('href="./LICENSE"'));
    assert.match(section, /CC BY-SA 4.0/);
    assert.match(section, /Wikidata/);
  }
  assert.doesNotMatch(about, /series-tracker-preview|issues\/new|source-pending/);
});

const questions = [3, 4, 6, 5, 6, 5].flatMap((count, i) =>
  Array.from({ length: count }, (_, j) => (i + 1) + '.' + (j + 1))
);

for (const lang of ['es', 'en']) {
  const file = new URL('../docs/help/SeriBookmark_Help_' + lang.toUpperCase() + '.md', import.meta.url);
  const markdown = readFileSync(file, 'utf8');
  const html = renderHelp(markdown, lang);
  test('Help ' + lang + ': preserve all six topics and 29 questions in order', () => {
    assert.equal(html.match(/class="help-topic"/g).length, 6);
    assert.deepEqual([...html.matchAll(/data-question="([^"]+)"/g)].map(m => m[1]), questions);
    assert.equal(html.match(/class="help-answer"/g).length, questions.length);
    assert.match(html, /SeriBookmark/);
    assert.doesNotMatch(html, /serifolio/i);
    assert.match(html, /<code>seribookmark-<\/code>/);
    assert.doesNotMatch(html, /aprobada|Approved English edition|<blockquote>|<h1>/i);
    for (const [, title] of markdown.matchAll(/^### [\d.]+ (.+)$/gm)) assert.ok(html.includes(title), title);
  });

  test('Help ' + lang + ': tables, warnings and installation steps', () => {
    assert.equal(html.match(/<table>/g).length, 4);
    assert.equal(html.match(/class="help-warning"/g).length, 3);
    const restore = html.split('data-question="5.3"')[1].split('</details>')[0];
    assert.match(restore, /class="help-warning"/);
    assert.match(restore, lang === 'es' ? /quedará vacía/ : /empty your library/);
    const android = html.split('data-question="6.2"')[1].split('</details>')[0];
    assert.equal(android.match(/class="help-browser"/g).length, 3);
    assert.match(android, /Add app to Home screen/);
    assert.match(android, /Add to shortcuts/);
  });

  test('Help ' + lang + ': welcome, transfer and start page', () => {
    const answer = number => html.split('data-question="' + number + '"')[1].split('</details>')[0];
    const label = lang === 'es' ? 'Importar series' : 'Import series';
    for (const number of ['1.2', '5.5']) assert.ok(answer(number).includes('<strong>' + label + '</strong>'));
    for (const name of lang === 'es'
      ? ['Página de inicio', 'Automática', 'Presentación', 'Biblioteca']
      : ['Start page', 'Automatic', 'Overview', 'Library']) {
      assert.ok(answer('6.5').includes('<strong>' + name + '</strong>'), name);
    }
    for (const path of ['/app/', '/es/', '/en/']) assert.ok(answer('6.5').includes('<code>' + path + '</code>'));
  });

  test('Help ' + lang + ': describe theme and language settings', () => {
    const preferences = html.split('data-question="6.1"')[1].split('</details>')[0];
    for (const label of lang === 'es'
      ? ['Preferencias', 'Tema', 'Automático', 'Claro', 'Oscuro', 'Idioma']
      : ['Preferences', 'Theme', 'Automatic', 'Light', 'Dark', 'Language']) {
      assert.ok(preferences.includes('<strong>' + label + '</strong>'), label);
    }
  });
}
