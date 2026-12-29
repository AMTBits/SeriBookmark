import { language, t } from './i18n/index.js';
import { searchWikipedia, WikipediaPause } from './wikipedia.js';

export function setupWikipediaEditor(form) {
  const { title, wikipediaUrl, wikiQuery } = form.elements;
  const find = document.getElementById('wiki-search');
  const english = document.getElementById('wiki-english');
  const results = document.getElementById('wiki-results');
  const status = document.getElementById('wiki-status');
  let request;
  let pausedUntil = 0;
  let fallback = 5000;
  let countdown;
  let customized = false;
  let showingSelection = false;

  function updateControls() {
    clearTimeout(countdown);
    const remaining = pausedUntil - Date.now();
    find.disabled = english.disabled = Boolean(request) || remaining > 0;
    if (remaining > 0) {
      status.textContent = t('wikiPause', Math.ceil(remaining / 1000));
      countdown = setTimeout(updateControls, remaining % 1000 || 1000);
    } else if (pausedUntil) {
      pausedUntil = 0;
      status.textContent = navigator.onLine ? '' : t('wikiOffline');
    } else if (request) {
      status.textContent = t('wikiLoading');
    }
  }

  function clearSearch(message = '') {
    // Editing the draft invalidates results but must not bypass the request lock.
    if (request) request.stale = true;
    results.replaceChildren();
    showingSelection = false;
    status.textContent = message;
    updateControls();
  }

  async function search(edition) {
    if (request || pausedUntil > Date.now()) return;
    clearSearch();
    if (!navigator.onLine) { status.textContent = t('wikiOffline'); return; }
    if (!wikiQuery.value.trim()) {
      status.textContent = t('wikiMissing');
      wikiQuery.focus();
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    request = { stale: false };
    const timeout = setTimeout(() => controller.abort(), 15000);
    // Keep focus in the search area before disabling its buttons.
    if (document.activeElement === find || document.activeElement === english) wikiQuery.focus();
    updateControls();
    try {
      const candidates = await searchWikipedia(wikiQuery.value.trim(), edition, signal);
      fallback = 5000;
      if (request.stale || signal.aborted) return;
      status.textContent = candidates.length
        ? t('wikiChoose')
        : t('wikiNone');
      for (const candidate of candidates) {
        const row = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn wiki-result';
        const heading = document.createElement('strong');
        heading.textContent = candidate.title;
        const description = document.createElement('span');
        description.textContent = candidate.description;
        if (candidate.descriptionLanguage) description.lang = candidate.descriptionLanguage;
        button.append(heading, description);
        button.onclick = () => {
          wikipediaUrl.value = candidate.url;
          wikipediaUrl.dispatchEvent(new Event('change', { bubbles: true }));
          clearSearch(t('wikiPicked', candidate.title));
          showingSelection = true;
          wikipediaUrl.focus();
        };
        const link = document.createElement('a');
        link.className = 'btn wiki-open';
        link.href = candidate.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = '↗';
        link.title = t('wikiOpen', candidate.title);
        link.setAttribute('aria-label', link.title);
        row.append(button, link);
        results.append(row);
      }
    } catch (error) {
      if (error instanceof WikipediaPause) {
        pausedUntil = Date.now() + (error.delay ?? fallback);
        fallback = Math.min(fallback * 2, 60000);
      } else {
        status.textContent = !navigator.onLine ? t('wikiOffline')
          : signal.aborted ? t('wikiTimeout') : t('wikiUnavailable');
      }
    } finally {
      clearTimeout(timeout);
      if (request.stale) status.textContent = navigator.onLine ? '' : t('wikiOffline');
      request = null;
      updateControls();
    }
  }

  function syncTitle() {
    if (!customized) {
      wikiQuery.value = title.value;
      clearSearch(navigator.onLine ? '' : t('wikiOffline'));
    }
  }
  title.addEventListener('input', syncTitle);
  wikipediaUrl.addEventListener('input', () => {
    if (!showingSelection) return;
    showingSelection = false;
    status.textContent = '';
  });
  wikiQuery.addEventListener('input', () => {
    customized = true;
    clearSearch(navigator.onLine ? '' : t('wikiOffline'));
  });
  wikiQuery.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      if (!event.repeat) void search(language);
    }
  });
  find.onclick = () => void search(language);
  english.onclick = () => void search('en');
  window.addEventListener('offline', () => clearSearch(t('wikiOffline')));
  window.addEventListener('online', () => clearSearch());
  function refresh() {
    english.hidden = language !== 'es';
    clearSearch(navigator.onLine ? '' : t('wikiOffline'));
  }
  return {
    refresh,
    reset() {
      customized = false;
      refresh();
      syncTitle();
    },
  };
}
