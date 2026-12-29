import { setupPreferences } from '../i18n/selector.js';
import { setupInformation } from '../information.js';
import { language } from '../i18n/index.js';

const initial = document.documentElement.lang;
const locale = document.documentElement.dataset.locale;
const alternate = initial === 'es' ? 'en' : 'es';
const notice = document.querySelector('#language-notice');
const texts = [...document.querySelectorAll('span[data-other]')].map(node => ({
  node, [initial]: node.textContent, [alternate]: node.dataset.other,
}));
const labels = [...document.querySelectorAll('[data-other-label]')].map(node => ({
  node, [initial]: node.getAttribute('aria-label'), [alternate]: node.dataset.otherLabel,
}));
const title = document.querySelector('title');
const description = document.querySelector('meta[name=description]');
const defaultTitle = title.textContent;
const defaultDescription = description.content;

function translateLanding() {
  for (const text of texts) text.node.textContent = text[language];
  for (const label of labels) label.node.setAttribute('aria-label', label[language]);
  if (!locale) {
    document.title = language === initial ? defaultTitle : title.dataset.other;
    description.content = language === initial ? defaultDescription : description.dataset.other;
  }
}

// Section heights vary by language. Keep the first visible block below
// the header even when another tab changes the language.
const header = document.querySelector('header');
const blocks = [...document.querySelectorAll('main :is(h1, h2, h3, p, .devices, .crop, .window, .pic), footer')];
setupPreferences(() => {
  const edge = header.getBoundingClientRect().bottom;
  const anchor = window.scrollY > 0 && blocks.find(node => node.getBoundingClientRect().bottom > edge);
  const top = anchor && anchor.getBoundingClientRect().top;
  translateLanding();
  information.refresh();
  if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - top);
  markSection();
}, {
  trigger: document.querySelector('.preferences-toggle'),
  firstVisitLanguage: locale,
  onLanguageSuggestion(show) {
    if (notice) notice.hidden = !show;
  },
  onThemeChange(theme) {
    const folder = (locale ? '../images/' : './images/') + language + '/';
    for (const image of document.querySelectorAll('img[data-capture]')) {
      const { capture, fixedTheme } = image.dataset;
      const src = folder + capture + '-' + (fixedTheme || theme) + '.png';
      if (image.src !== new URL(src, document.baseURI).href) image.src = src;
    }
  },
});
if (language !== initial) translateLanding();
const information = setupInformation();
if (notice) {
  notice.querySelector('button').onclick = () => {
    notice.hidden = true;
    document.querySelector('.preferences-toggle').focus({ preventScroll: true });
  };
}
for (const image of document.querySelectorAll('.hero img[data-capture]')) image.loading = 'eager';

// Preserve bookmarks to sections of the original home page.
const previousSections = {
  '#inicio': 'top', '#contenido': 'content', '#presentacion': 'overview', '#funciones': 'features',
  '#como-funciona': 'how-it-works', '#tus-datos': 'your-data', '#traslado': 'transfer',
  '#instalacion': 'installation', '#cierre': 'start',
};
function resolveSection() {
  const id = previousSections[location.hash];
  if (!id) return;
  location.replace('#' + id);
}
window.addEventListener('hashchange', resolveSection);
resolveSection();

const menu = document.getElementById('menu');
const nav = document.getElementById('sections');
const sections = [...nav.querySelectorAll('a')].map(link => ({
  link, section: document.getElementById(link.hash.slice(1)),
}));

function toggleMenu(open) {
  nav.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', open);
  if (open) sections[0].link.focus({ preventScroll: true });
}

menu.addEventListener('click', () => toggleMenu(!nav.classList.contains('open')));
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) toggleMenu(false);
});
document.addEventListener('focusin', event => {
  if (!menu.contains(event.target) && !nav.contains(event.target)) toggleMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    toggleMenu(false);
    menu.focus({ preventScroll: true });
  }
});
matchMedia('(max-width: 900px)').addEventListener('change', () => toggleMenu(false));

function markSection() {
  const edge = header.getBoundingClientRect().bottom + 1;
  for (const { link, section } of sections) {
    const { top, bottom } = section.getBoundingClientRect();
    if (top <= edge && bottom > edge) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll', markSection, { passive: true });
window.addEventListener('resize', markSection);
document.fonts.ready.then(markSection);
