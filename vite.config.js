import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import es from './src/landing/es.json' with { type: 'json' };
import en from './src/landing/en.json' with { type: 'json' };
import { renderBranding, renderHelp } from './scripts/render-help.js';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const origin = 'https://seribookmark.com/';
const landingPages = { 'x-default': '', es: 'es/', en: 'en/' };

function landingText(catalog, key) {
  if (!Object.hasOwn(catalog, key)) throw new Error('Missing landing page text: ' + key);
  return catalog[key].replaceAll('%APP_VERSION%', version)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
}

function renderLanding(html, locale, production) {
  const [primary, alternate] = locale === 'es' ? [es, en] : [en, es];
  const other = locale === 'en' ? 'es' : 'en';
  const text = key => landingText(primary, key);
  const translation = key => landingText(alternate, key);
  const links = production ? [
    `<link rel="canonical" href="${origin}${landingPages[locale || 'x-default']}" />`,
    ...Object.entries(landingPages).map(([lang, path]) =>
      `<link rel="alternate" hreflang="${lang}" href="${origin}${path}" />`),
  ].join('\n    ') : '';
  if (locale) {
    html = html.replace('lang="en"', `lang="${locale}" data-locale="${locale}"`)
      .replaceAll('href="./app/', 'href="../app/')
      .replace('<aside id="language-notice" hidden>', `<aside id="language-notice" hidden lang="${other}">`)
      .replace('href="../"', `href="../${other}/"`)
      .replace(/\{\{(suggestion|switchLanguage|dismiss)\}\}/g, (_, key) => translation(key));
    if (locale === 'es') html = html.replaceAll('src="/images/en/', 'src="/images/es/');
  } else {
    html = html.replace(/<aside id="language-notice"[^]*?<\/aside>/, '');
  }
  return html
    .replace('<title>{{pageTitle}}</title>',
      `${links}\n    <title data-other="${translation('pageTitle')}">${text('pageTitle')}</title>`)
    .replace('content="{{metaDescription}}"',
      `content="${text('metaDescription')}" data-other="${translation('metaDescription')}"`)
    .replace(/aria-label="\{\{(\w+)\}\}"/g, (_, key) =>
      `aria-label="${text(key)}" data-other-label="${translation(key)}"`)
    .replace(/\{\{(\w+)\}\}/g, (_, key) =>
      `<span data-other="${translation(key)}">${text(key)}</span>`);
}

// Keep sw.js at the root as well to retire the previous worker.
const appFiles = new Map([
  ['app/LICENSE', './LICENSE'],
  ['app/BRANDING.md', './BRANDING.md'],
  ['app/THIRD_PARTY_NOTICES.txt', './THIRD_PARTY_NOTICES.txt'],
  // Preserve the original Spanish manifest URL for installed apps.
  ['app/manifest.webmanifest', './public/app/manifest.es.webmanifest'],
  ['app/sw.js', './public/sw.js'],
]);

// Match static directory redirects in both Vite servers.
function redirectDirectories(server) {
  const entries = ['app', 'es', 'en'].map(path => server.config.base + path);
  server.middlewares.use((req, res, next) => {
    const entry = req.url.split('?')[0];
    if (!entries.includes(entry)) return next();
    res.writeHead(302, { Location: entry + '/' + req.url.slice(entry.length) }).end();
  });
}

export default defineConfig(({ mode, command }) => ({
  base: './',
  appType: 'mpa',
  define: { 'import.meta.env.APP_VERSION': JSON.stringify(version) },
  build: {
    outDir: mode === 'pages-test' ? 'dist/pages-test' : 'dist/production',
    rolldownOptions: { input: ['index.html', 'es/index.html', 'en/index.html', 'app/index.html', 'app/information.html'] },
  },
  plugins: [{
    name: 'seribookmark-preview',
    configureServer: redirectDirectories,
    configurePreviewServer(server) {
      redirectDirectories(server);
      server.config.logger.info(`SeriBookmark ${version} · ${server.config.build.outDir}`);
    },
  }, {
    name: 'seribookmark-information',
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path }) {
        const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
        const locale = path.match(/\/(es|en)\/index\.html$/)?.[1];
        if (locale) html = read('./index.html');
        const landing = html.includes('{{pageTitle}}');
        if (landing) html = renderLanding(html, locale, mode === 'production');
        const base = locale ? '../' : './';
        function information() {
          const sections = read('./src/information-sections.html')
            .replace('<!-- branding -->', () => renderBranding(read('./BRANDING.md')));
          if (!landing) return sections;
          // The same content is also served from app/information.html.
          return sections.replaceAll('href="./', 'href="' + base + 'app/')
            .replaceAll('href="../fonts/', 'href="' + base + 'fonts/');
        }
        return html
          .replace('<!-- information-dialog -->', () => read('./src/information-dialog.html').trim())
          .replace('<!-- initial-theme -->', () => '<script>' + read('./src/initial-theme.js') + '</script>')
          .replace('<!-- brand -->', () => read('./public/app/seribookmark.svg') + 'SeriBookmark')
          .replace('<!-- help -->', () => ['en', 'es'].map(lang =>
            renderHelp(read('./docs/help/SeriBookmark_Help_' + lang.toUpperCase() + '.md'), lang)
          ).join(''))
          .replace('<!-- information -->', information)
          .replaceAll('%APP_VERSION%', version);
      },
    },
  }, {
    name: 'seribookmark-distribution',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url.startsWith(server.config.base)) return next();
        const path = appFiles.get(req.url.split('?')[0].slice(server.config.base.length));
        if (!path || !['GET', 'HEAD'].includes(req.method)) return next();
        const type = path.endsWith('.webmanifest') ? 'application/manifest+json'
          : path.endsWith('.js') ? 'text/javascript' : 'text/plain';
        res.setHeader('Content-Type', type + '; charset=utf-8');
        res.end(readFileSync(new URL(path, import.meta.url)));
      });
    },
    buildStart() {
      if (command !== 'build') return;
      for (const [fileName, path] of appFiles) {
        const source = readFileSync(new URL(path, import.meta.url));
        this.emitFile({ type: 'asset', fileName, source });
      }
      if (mode === 'pages-test') {
        this.emitFile({ type: 'asset', fileName: '.nojekyll', source: '' });
      } else if (mode === 'production') {
        this.emitFile({ type: 'asset', fileName: 'robots.txt',
          source: `User-agent: *\nAllow: /\n\nSitemap: ${origin}sitemap.xml\n` });
        const urls = Object.values(landingPages).map(path => `  <url><loc>${origin}${path}</loc></url>`);
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml',
          source: ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
            ...urls, '</urlset>', ''].join('\n') });
      }
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path }) {
        if (mode === 'production' && !path.includes('/app/')) return;
        return [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' }, injectTo: 'head' }];
      },
    },
  }],
}));
