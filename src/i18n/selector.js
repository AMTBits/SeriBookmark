import { language, resolveLanguage, setLanguage, t } from './index.js';
import { hasUsedLibrary, usageKey } from '../library-usage.js';

const languageKey = 'serifolio.language';
const themeKey = 'serifolio.theme';
const startPageKey = 'seribookmark.startPage';
const visitKey = 'seribookmark.visited';
const names = { es: 'Español', en: 'English' };

function readMode(key, allowed) {
  try {
    const value = localStorage.getItem(key);
    if (allowed.includes(value)) return value;
  } catch { /* The choice remains available on this page. */ }
  return 'auto';
}

function saveMode(key, value) {
  try {
    if (value === 'auto') localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* The browser blocked preference storage. */ }
}

function translate(root) {
  for (const node of root.querySelectorAll('[data-i18n]')) {
    // Form labels also contain their associated controls.
    const label = t(node.dataset.i18n);
    if (node.firstChild?.nodeType === Node.TEXT_NODE) node.firstChild.data = label;
    else node.prepend(label);
  }
  for (const attr of ['aria-label', 'placeholder', 'content']) {
    const marker = 'data-i18n-' + attr;
    for (const node of root.querySelectorAll('[' + marker + ']')) {
      node.setAttribute(attr, t(node.getAttribute(marker)));
    }
  }
}

// A visit is independent of the first successful save or import.
function rememberVisit() {
  try {
    if (localStorage.getItem(visitKey) === '1') return true;
    localStorage.setItem(visitKey, '1');
  } catch { /* Without storage each new document uses its own defaults. */ }
  return hasUsedLibrary();
}

export function setupPreferences(onLanguageChange = () => {}, {
  trigger: customTrigger, onThemeChange, firstVisitLanguage, onLanguageSuggestion,
} = {}) {
  const returning = rememberVisit();
  const picker = document.createElement('div');
  picker.className = 'preferences';
  picker.innerHTML = `
    <button class="preferences-toggle" aria-controls="preferences-panel" aria-expanded="false" data-i18n-aria-label="preferences">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9.6 3.3 10 2h4l.4 1.3.8 1.3 1.5.8 1.6-.3 1.2-.3 2 3.5-1.1 1-.9 1.2v3l.9 1.2 1.1 1-2 3.5-1.2-.3-1.6-.3-1.5.8-.8 1.3L14 22h-4l-.4-1.3-.8-1.3-1.5-.8-1.6.3-1.2.3-2-3.5 1.1-1 .9-1.2v-3l-.9-1.2-1.1-1 2-3.5 1.2.3 1.6.3 1.5-.8z"/>
        <circle cx="12" cy="12" r="3.5"/>
      </svg>
      <span data-i18n="preferences"></span>
      <svg class="caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 8 8 8 8-8"/></svg>
    </button>
    <div id="preferences-panel" hidden>
      <div id="theme-choices" role="group" aria-labelledby="theme-heading">
        <p id="theme-heading" data-i18n="theme"></p>
        <button value="auto">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18v13H3zM12 17v4M7 21h10"/></svg>
          <span data-i18n="automatic"></span><small></small>
        </button>
        <button value="light">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="5"/>
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>
          </svg>
          <span data-i18n="light"></span>
        </button>
        <button value="dark">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13A9 9 0 0 1 11 3.1a9 9 0 1 0 9.9 9.9Z"/></svg>
          <span data-i18n="dark"></span>
        </button>
      </div>
      <div id="language-choices" role="group" aria-labelledby="language-heading">
        <p id="language-heading" data-i18n="language"></p>
        <button value="auto"><span data-i18n="automatic"></span><small></small></button>
        <button value="en" lang="en">English</button>
        <button value="es" lang="es">Español</button>
      </div>
      <div id="start-page-choices" role="group" aria-labelledby="start-page-heading">
        <p id="start-page-heading" data-i18n="startPage"></p>
        <button value="auto"><span data-i18n="automaticPage"></span><small></small></button>
        <button value="overview" data-i18n="overview"></button>
        <button value="library" data-i18n="library"></button>
      </div>
    </div>`;
  if (customTrigger) {
    customTrigger.replaceWith(picker);
    picker.firstElementChild.replaceWith(customTrigger);
  } else {
    const header = document.querySelector('.app-bar');
    const actions = document.createElement('div');
    actions.className = 'header-actions';
    actions.append(picker, header.lastElementChild);
    header.append(actions);
  }
  const trigger = picker.querySelector('.preferences-toggle');
  const menu = picker.querySelector('#preferences-panel');
  const themes = menu.querySelector('#theme-choices');
  const languages = menu.querySelector('#language-choices');
  const startPages = menu.querySelector('#start-page-choices');
  const system = matchMedia('(prefers-color-scheme: dark)');
  const readTheme = () => readMode(themeKey, ['light', 'dark']);
  const readLanguage = () => readMode(languageKey, ['es', 'en']);
  const readStartPage = () => readMode(startPageKey, ['overview', 'library']);
  let themeMode = readTheme();
  let languageMode = readLanguage();
  let startPageMode = readStartPage();

  function select(group, mode) {
    for (const button of group.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', button.value === mode);
    }
  }

  function refreshTheme() {
    const automatic = system.matches ? 'dark' : 'light';
    const root = document.documentElement;
    root.dataset.theme = themeMode === 'auto' ? automatic : themeMode;
    onThemeChange?.(root.dataset.theme);
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--surface').trim();
    themes.querySelector('small').textContent = t(automatic);
    select(themes, themeMode);
    trigger.title = t('preferences') + ' · ' + t('theme') + ' · ' + t(themeMode === 'auto' ? 'automatic' : themeMode);
  }

  function refreshStartPage() {
    const automatic = hasUsedLibrary() ? 'library' : 'overview';
    startPages.querySelector('small').textContent = '(' + t(automatic) + ')';
    select(startPages, startPageMode);
  }

  function refreshLanguage(initial = false) {
    const preferences = navigator.languages?.length ? navigator.languages : [navigator.language || ''];
    const automatic = resolveLanguage('auto', preferences);
    const previous = language;
    const usePageLanguage = initial && !returning && firstVisitLanguage && languageMode === 'auto';
    setLanguage(usePageLanguage ? firstVisitLanguage : resolveLanguage(languageMode, preferences));
    onLanguageSuggestion?.(usePageLanguage && language !== automatic);
    const hint = languages.querySelector('small');
    hint.textContent = '(' + names[automatic] + ')';
    hint.lang = automatic;
    select(languages, languageMode);
    if (!initial && previous === language) return;
    document.documentElement.lang = language;
    translate(document);
    for (const template of document.querySelectorAll('template')) translate(template.content);
    const manifest = document.querySelector('link[rel="manifest"]');
    if (manifest) manifest.href = new URL('manifest.' + language + '.webmanifest', manifest.href);
    refreshTheme();
    refreshStartPage();
    if (!initial) onLanguageChange();
    align();
  }

  function align() {
    if (menu.hidden) return;
    const anchor = trigger.getBoundingClientRect();
    menu.style.maxWidth = (document.documentElement.clientWidth - 20) + 'px';
    menu.style.maxHeight = Math.max(44, window.innerHeight - anchor.bottom - 16) + 'px';
    menu.style.top = (anchor.bottom + 5) + 'px';
    menu.style.left = Math.max(10, anchor.right - menu.offsetWidth) + 'px';
  }

  function toggle(open) {
    menu.hidden = !open;
    trigger.setAttribute('aria-expanded', open);
    if (open) {
      // The first save or import may have changed the automatic destination.
      refreshStartPage();
      align();
      themes.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
      menu.scrollTop = 0;
    }
  }
  function closeAndFocusTrigger() {
    toggle(false);
    trigger.focus({ preventScroll: true });
  }
  trigger.onclick = () => toggle(menu.hidden);
  menu.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (themes.contains(button)) {
      themeMode = button.value;
      saveMode(themeKey, themeMode);
      refreshTheme();
    } else if (languages.contains(button)) {
      languageMode = button.value;
      saveMode(languageKey, languageMode);
      refreshLanguage();
    } else if (startPages.contains(button)) {
      startPageMode = button.value;
      saveMode(startPageKey, startPageMode);
      refreshStartPage();
    }
    closeAndFocusTrigger();
  };
  picker.addEventListener('keydown', event => {
    if (menu.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeAndFocusTrigger();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const buttons = [...menu.querySelectorAll('button')];
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const index = buttons.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : (index + step + buttons.length) % buttons.length;
      buttons[next].focus();
    }
  });
  function closeOutside(event) {
    if (!menu.hidden && !picker.contains(event.target)) toggle(false);
  }
  document.addEventListener('click', closeOutside);
  document.addEventListener('focusin', closeOutside);
  window.addEventListener('scroll', () => {
    if (menu.hidden) return;
    if (trigger.getBoundingClientRect().bottom <= 0) toggle(false);
    else align();
  });
  window.addEventListener('resize', align);
  system.addEventListener('change', refreshTheme);
  window.addEventListener('languagechange', () => refreshLanguage());
  function syncPreferences(key) {
    if (key === startPageKey || key === null) startPageMode = readStartPage();
    if (key === startPageKey || key === usageKey || key === null) refreshStartPage();
    if (key === themeKey || key === null) {
      themeMode = readTheme();
      refreshTheme();
    }
    if (key === languageKey || key === null) {
      languageMode = readLanguage();
      refreshLanguage();
    }
  }
  window.addEventListener('storage', event => syncPreferences(event.key));
  window.addEventListener('pageshow', event => {
    if (event.persisted) syncPreferences(null);
  });
  refreshLanguage(true);
}
