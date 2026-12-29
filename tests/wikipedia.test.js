import assert from 'node:assert/strict';
import test from 'node:test';
import { searchWikipedia, validateWikipediaUrl, WikipediaPause } from '../src/wikipedia.js';

test('Wikipedia supports edition identifiers and variants and preserves queries and fragments over HTTPS', () => {
  for (const article of [
    'en.wikipedia.org/?curid=177126', 'es.m.wikipedia.org/?curid=123#Historia',
    'en.wikipedia.org/w/index.php?curid=123', 'zh.wikipedia.org/zh-tw/电视剧',
    'zh.m.wikipedia.org/zh-hans/A?oldid=123#B', 'sr.wikipedia.org/sr-el/A',
  ]) {
    for (const protocol of ['http', 'https']) {
      assert.equal(validateWikipediaUrl(protocol + '://' + article), new URL('https://' + article).href);
    }
  }
  for (const path of ['/?curid=0', '/?curid=1.5', '/?curid=1&curid=2', '/?curid=', '/?title=A',
    '/zh-tw/', '/zh-xx/A', '/sr-el/A', '/other/A']) {
    assert.throws(() => validateWikipediaUrl('https://zh.wikipedia.org' + path), /Wikipedia/);
  }
  for (const url of ['https://es.wikipedia.org/zh-tw/A', 'https://zh.wikipedia.org.example.net/zh-tw/A',
    'http://user:pass@en.wikipedia.org/?curid=4', 'http://en.wikipedia.org:443/?curid=4',
    'https://en.wikipedia.org:8080/?curid=4', 'ftp://zh.wikipedia.org/zh-hans/A']) {
    assert.throws(() => validateWikipediaUrl(url), /Wikipedia/);
  }
});

test('Decode snippets once before truncating them without changing descriptions', async t => {
  const prefix = 'x'.repeat(219);
  const pages = [
    { key: 'A', excerpt: '<span>Law</span> &amp; Order &quot;A&#39;s&quot; &#x1F3AC;' },
    { key: 'B', excerpt: '&lt;b&gt;Texto&lt;/b&gt; &amp;amp; &#99999999; &#xD800;' },
    { key: 'C', excerpt: prefix + '&amp;extra' },
    { key: 'D', excerpt: prefix + '&#x1F3AC;' },
    { key: 'E', description: 'Texto &amp; <b>literal</b>', excerpt: 'otro' },
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ pages }));
  const results = await searchWikipedia('Law', 'en');
  assert.deepEqual(results.map(r => r.description), [
    'Law & Order "A\'s" 🎬', '<b>Texto</b> &amp; &#99999999; &#xD800;', prefix + '&', prefix, pages[4].description,
  ]);
});

test('Search preserves the query and selects links from the requested edition', async (t) => {
  const signal = new AbortController().signal;
  const query = 'Año & Mar #2';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin, 'https://es.wikipedia.org');
    assert.equal(url.searchParams.get('q'), query);
    assert.equal(options.signal, signal);
    assert.equal(url.searchParams.get('limit'), '8');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.headers['Api-User-Agent'],
      'SeriBookmark/dev (https://github.com/AMTBits/SeriBookmark/issues)');
    return Response.json({ pages: [
      { key: 'Año_&_Mar', title: 'Año & Mar', description: 'Serie española' },
      { key: 'Año_&_Mar_(2026)', title: 'Año & Mar (2026)', excerpt: '<span>Serie</span> de 2026' },
    ] });
  });
  const results = await searchWikipedia(query, 'es', signal);
  assert.deepEqual(results.map(result => result.description), ['Serie española', 'Serie de 2026']);
  assert.equal(decodeURIComponent(new URL(results[1].url).pathname), '/wiki/Año_&_Mar_(2026)');
  assert.equal(new URL(results[1].url).origin, 'https://es.wikipedia.org');
});

test('Server errors are distinct from empty search results', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ pages: [] }));
  assert.deepEqual(await searchWikipedia('Serie', 'en'), []);
  fetch.mock.mockImplementation(async () => new Response(null, { status: 500 }));
  await assert.rejects(searchWikipedia('Serie', 'en'), /Error de búsqueda/);
});

for (const status of [429, 503]) {
  test(`Wikipedia ${status} handles seconds, HTTP dates and invalid retry intervals`, async t => {
    const now = Date.UTC(2026, 11, 24);
    t.mock.method(Date, 'now', () => now);
    let headers;
    t.mock.method(globalThis, 'fetch', async () => new Response(null, { status, headers }));
    for (const [value, delay] of [
      ['120', 120000], [new Date(now + 8000).toUTCString(), 8000],
      [undefined, null], ['ilegible', null], ['-1', null], ['1.5', null],
      [new Date(now - 1000).toUTCString(), null],
    ]) {
      headers = value ? { 'Retry-After': value } : {};
      await assert.rejects(searchWikipedia('Serie', 'en'),
        error => error instanceof WikipediaPause && error.delay === delay);
    }
  });
}

test('Prefer the description and truncate only the plain text snippet', async t => {
  const text = 'x'.repeat(250);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ pages: [
    { key: 'A', description: text, excerpt: 'otro' },
    { key: 'B', excerpt: '<b>' + text + '</b>' },
    { key: 'C' },
  ] }));
  const results = await searchWikipedia('Serie', 'es');
  assert.deepEqual(results.map(r => r.description), [text, text.slice(0, 220), 'Sin descripción disponible.']);
});
