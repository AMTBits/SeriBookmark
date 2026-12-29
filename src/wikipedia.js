import { t } from './i18n/index.js';
import { ValidationError } from './validation-error.js';

const version = import.meta.env?.APP_VERSION ?? 'dev';
const agent = `SeriBookmark/${version} (https://github.com/AMTBits/SeriBookmark/issues)`;

export class WikipediaPause extends Error {
  constructor(value) {
    super(t('wikiError'));
    const header = value?.trim() || '';
    const delay = /^\d+$/.test(header) ? Number(header) * 1000
      : /[a-z]/i.test(header) ? Date.parse(header) - Date.now() : NaN;
    this.delay = Number.isSafeInteger(delay) && delay > 0 ? delay : null;
  }
}

// MediaWiki variant paths are specific to their language edition.
const articleVariants = {
  crh: ['crh-cyrl', 'crh-latn'],
  gan: ['gan-hans', 'gan-hant'],
  iu: ['ike-cans', 'ike-latn'],
  ku: ['ku-arab', 'ku-latn'],
  mni: ['mni-beng', 'mni-mtei'],
  sh: ['sh-cyrl', 'sh-latn'],
  shi: ['shi-latn', 'shi-tfng'],
  sr: ['sr-ec', 'sr-el'],
  tg: ['tg-cyrl', 'tg-latn'],
  tly: ['tly-cyrl', 'tly-latn'],
  uz: ['uz-cyrl', 'uz-latn'],
  wuu: ['wuu-hans', 'wuu-hant'],
  zh: ['zh-hans', 'zh-hant', 'zh-cn', 'zh-tw', 'zh-hk', 'zh-mo', 'zh-sg', 'zh-my'],
};

function isArticle(url, edition) {
  const { pathname, searchParams } = url;
  if (pathname === '/w/index.php') {
    return searchParams.get('title')?.trim() || /^\d+$/.test(searchParams.get('curid'));
  }
  if (pathname === '/') {
    const ids = searchParams.getAll('curid');
    return ids.length === 1 && /^[1-9]\d*$/.test(ids[0]);
  }
  const path = /^\/([^/]+)\/.+/.exec(pathname);
  return path && (path[1] === 'wiki' ||
    (Object.hasOwn(articleVariants, edition) && articleVariants[edition].includes(path[1])));
}

export function validateWikipediaUrl(value) {
  const message = t('wikiInvalid');
  if (typeof value !== 'string') throw new ValidationError(message, { fields: ['wikipediaUrl'] });
  if (!value.trim()) return '';
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ValidationError(message, { fields: ['wikipediaUrl'] });
  }
  const edition = /^([a-z0-9-]+)(?:\.m)?\.wikipedia\.org$/.exec(url.hostname)?.[1];
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      !edition || !isArticle(url, edition)) {
    throw new ValidationError(message, { fields: ['wikipediaUrl'] });
  }
  url.protocol = 'https:';
  return url.href;
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

function excerptText(excerpt) {
  // Strip search highlighting before decoding, so encoded markup stays literal.
  const text = excerpt.replace(/<[^>]*>/g, '').replace(/&(#\d+|#[xX][\da-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (entity, name) => {
    if (name.startsWith('#')) {
      const code = Number(name.slice(1).replace(/^x/i, '0x'));
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code) : entity;
    }
    if (Object.hasOwn(entities, name)) return entities[name];
    // Only a single alphanumeric named reference can reach the browser decoder.
    if (typeof document === 'undefined') return entity;
    const decoder = document.createElement('textarea');
    decoder.innerHTML = entity;
    return decoder.value;
  });
  return text.slice(0, 220).replace(/[\uD800-\uDBFF]$/, '');
}

export async function searchWikipedia(query, language, signal) {
  const origin = `https://${language}.wikipedia.org`;
  const url = new URL('/w/rest.php/v1/search/page', origin);
  url.search = new URLSearchParams({ q: query, limit: 8 });
  const response = await fetch(url, {
    signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { 'Api-User-Agent': agent },
  });
  if (response.status === 429 || response.status === 503) {
    throw new WikipediaPause(response.headers.get('Retry-After'));
  }
  if (!response.ok) throw new Error(t('wikiError'));
  const { pages } = await response.json();
  return pages.map(({ title, key, description, excerpt }) => {
    const text = description || (excerpt && excerptText(excerpt));
    return {
      title,
      description: text || t('wikiNoDescription'),
      descriptionLanguage: text ? language : null,
      url: new URL('/wiki/' + encodeURIComponent(key), origin).href,
    };
  });
}
