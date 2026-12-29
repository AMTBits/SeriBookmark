import { setupPreferences } from './i18n/selector.js';
import { language, t } from './i18n/index.js';
import { setupBackupControls } from './backup-controls.js';
import { pushPage, setupDraftGuard } from './draft-guard.js';
import { openLibrary } from './series-db.js';
import { hasUsedLibrary, rememberLibraryUse } from './library-usage.js';
import { ValidationError } from './validation-error.js';
import { formatProgress, normalizeSeriesText, personalStatuses, premiereLabels, productionStatuses, readSeriesForm } from './series.js';
import { setupWikipediaEditor } from './wikipedia-editor.js';
import { availablePlatforms, emptyFilters, filterLibrary } from './library-filters.js';
import { setupFilterDialog } from './library-filter-dialog.js';
import { setupInformation } from './information.js';
import { formatServiceSeasons, serviceName, serviceUses } from './series-services.js';
import { setupServiceEditor } from './service-editor.js';
import { setupProgressInputs } from './progress-inputs.js';

setupPreferences(refreshLanguage);
const information = setupInformation(pushPage);

const byId = (id) => document.getElementById(id);
const screens = ['library', 'detail', 'editor'].map(byId);
const addLink = byId('add-series');
const welcome = byId('empty-library');
const libraryLayout = document.querySelector('.library-layout');
const libraryHeading = byId('library-heading');
const announcement = byId('announcement');
const connectionError = byId('connection-error');
const writeErrors = new Map();
const returnBackups = byId('return-backups');
const search = byId('search');
const form = byId('series-form');
const draft = setupDraftGuard(form, byId('discard-dialog'));
const fields = byId('editor-fields');
const titleInput = form.elements.namedItem('title');
const { productionStatus, isMiniseries, season } = form.elements;
const miniseriesQuick = byId('miniseries-quick');
const wikipedia = setupWikipediaEditor(form);
const saveButtons = form.querySelectorAll('[data-save-series]');
const cancelLinks = form.querySelectorAll('[data-cancel-edit]');
const editorNavigation = [document.querySelector('.brand'), byId('editor-back'), ...cancelLinks, document.querySelector('.info-links')];
const formError = byId('form-error');
const narrowLibrary = window.matchMedia('(max-width: 750px)');
const deleteButton = byId('delete-series');
const deleteDialog = byId('delete-dialog');
const makeCollator = () => new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
let collator = makeCollator();
const serviceEditor = setupServiceEditor(form, collator);
setupProgressInputs(form);

let repository;
let accessError = null;
let library = [];
let platforms = new Map();
let filters = emptyFilters();
let editing = null;
let detail = null;
let routeVersion = 0;
let saving = false;
let returningToDetail = null;
let editorError = null;

function hasCriteria(view) {
  return Boolean(view && (view.query.trim() || Object.values(view.filters).some((values) => values.length)));
}

function listView(card) {
  const cards = byId('series-list').children;
  return {
    query: search.value, filters, scrollY: window.scrollY,
    card: card?.getAttribute('href'),
    cardIndex: card ? [...cards].indexOf(card.parentElement) : -1,
  };
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function fillOptions(select, labels, emptyLabel) {
  select.add(new Option(emptyLabel, ''));
  for (const [value, label] of Object.entries(labels)) {
    select.add(new Option(label, value));
  }
}

function statuses(series) {
  const badges = [];
  if (series.personalStatus) {
    badges.push(element('span', 'badge personal', personalStatuses[series.personalStatus]));
  }
  if (series.productionStatus) {
    badges.push(element('span', 'badge production', productionStatuses[series.productionStatus]));
  }
  return badges;
}

function renderCard(series) {
  const item = element('li');
  const link = element('a', 'series-card');
  link.href = `#series/${series.id}`;
  const content = element('div');
  const title = element('div', 'title-line');
  title.append(...statuses(series));
  content.append(element('strong', 'series-title', series.title), title);
  const progress = [series.isMiniseries ? t('miniseries') : '', formatProgress(series)].filter(Boolean).join(' · ');
  const arrow = element('span', 'chevron', '›');
  arrow.setAttribute('aria-hidden', 'true');
  link.append(content);
  if (progress) link.append(element('span', 'meta', progress));
  link.append(arrow);
  item.append(link);
  return item;
}

// IndexedDB returns new objects on each read, including for edited entries.
let cardNodes = new WeakMap();
function updateCardList(records) {
  const list = byId('series-list');
  const visible = new Set(records.map(series => {
    if (!cardNodes.has(series)) cardNodes.set(series, renderCard(series));
    return cardNodes.get(series);
  }));
  for (const item of Array.from(list.children)) {
    if (!visible.has(item)) item.remove();
  }
  // Filtering preserves library order. Only insert missing cards.
  let next = list.firstElementChild;
  for (const item of visible) {
    if (item === next) next = next.nextElementSibling;
    else list.insertBefore(item, next);
  }
}

function selectionLabel(values, lookup, fallback, plural) {
  if (!values.length) return fallback;
  if (values.length === 1) return lookup(values[0]);
  return values.length + ' ' + plural;
}

function seriesCount(count) {
  return count === 1 ? t('oneSeries') : t('manySeries', count);
}

function updateFilterLabels(count) {
  byId('open-filters').textContent = narrowLibrary.matches
    ? (count ? t('filters') + ' (' + count + ')' : t('filters'))
    : selectionLabel(filters.production, (id) => productionStatuses[id], t('allStatuses'), t('states'));
  byId('desktop-platforms').textContent = selectionLabel(filters.platforms, (id) => platforms.get(id) ?? id, t('allPlatforms'), t('platforms'));
}

const backups = setupBackupControls({
  narrowLibrary, seriesCount, announce, reportWriteError,
  beginAction() {
    const version = routeVersion;
    return { repository, isCurrent: () => version === routeVersion && !repository.closed };
  },
  refreshLibrary: (message) => renderRoute(message, { view: listView() }),
});

function positionLibraryTools() {
  const mobile = byId('mobile-tools');
  const trigger = byId('open-filters');
  const sidebar = document.querySelector('.sidebar');
  const focused = document.activeElement === trigger || sidebar.contains(document.activeElement);
  // Move the controls first to avoid losing focus when the panel is hidden.
  (narrowLibrary.matches ? mobile : byId('desktop-filters')).append(trigger);
  const backupFocus = backups.position();
  sidebar.hidden = narrowLibrary.matches;
  updateFilterLabels(byId('active-filters').childElementCount);
  (backupFocus ?? (focused ? trigger : null))?.focus();
}

positionLibraryTools();
narrowLibrary.addEventListener('change', positionLibraryTools);

function applyLibraryCriteria() {
  renderLibrary();
  // A new result set has no return card. Keep the current history position.
  history.replaceState({ ...history.state, libraryView: listView() }, '');
}

function renderLibrary() {
  const showWelcome = !library.length && !hasUsedLibrary();
  libraryHeading.textContent = t(showWelcome ? 'welcomeHeading' : 'library');
  if (showWelcome !== libraryLayout.hidden) {
    // Keep a single heading and add link, in the tab order of the active view.
    libraryLayout.hidden = showWelcome;
    welcome.hidden = !showWelcome;
    if (showWelcome) {
      welcome.querySelector('.welcome-lead').before(libraryHeading);
      welcome.querySelector('.welcome-actions').prepend(addLink);
    } else {
      libraryLayout.querySelector('.app-main').prepend(libraryHeading);
      document.querySelector('.header-actions').append(addLink);
    }
  }
  if (showWelcome) {
    updateCardList([]);
    return;
  }
  miniseriesQuick.checked = filters.format.length > 0;
  const filtered = filterLibrary(library, search.value, filters);
  updateCardList(filtered);
  byId('result-count').textContent = seriesCount(filtered.length);
  const chips = [];
  for (const [group, values] of Object.entries(filters)) {
    for (const value of values) {
      const label = group === 'format' ? t('onlyMiniseries') :
        group === 'personal' ? personalStatuses[value] :
        group === 'production' ? productionStatuses[value] : platforms.get(value) ?? value;
      const chip = element('button', 'btn filter-chip', label + ' ×');
      chip.type = 'button';
      chip.setAttribute('aria-label', t('remove', label));
      chip.onclick = () => {
        filters[group] = filters[group].filter((item) => item !== value);
        applyLibraryCriteria();
        (byId('active-filters').firstElementChild ?? byId('open-filters')).focus();
      };
      chips.push(chip);
    }
  }
  byId('active-filters').replaceChildren(...chips);
  updateFilterLabels(chips.length);
  byId('clear-filters').hidden = !chips.length;
  byId('clear-search').hidden = !search.value;
  byId('clear-view').hidden = !chips.length && !search.value;

  byId('empty-message').hidden = library.length > 0;
  byId('no-matches').hidden = !library.length || filtered.length > 0;

  const quickFilters = Object.entries({ '': t('allStatuses'), ...personalStatuses }).map(([value, label]) => {
    const button = element('button', 'side-button');
    button.type = 'button';
    button.dataset.filter = value;
    button.setAttribute('aria-pressed', String(value ? filters.personal.includes(value) : !filters.personal.length));
    const count = value ? library.filter((series) => series.personalStatus === value).length : library.length;
    button.append(element('span', '', label), element('span', 'count', String(count)));
    return button;
  });
  const previousFocus = document.activeElement?.dataset.filter;
  const sidebar = byId('quick-filters');
  sidebar.replaceChildren(...quickFilters);
  quickFilters.find((button) => button.dataset.filter === previousFocus)?.focus();
}

function renderDetail(series) {
  detail = series;
  const fromResults = hasCriteria(history.state?.libraryView);
  byId('detail-back').textContent = fromResults ? t('backResults') : t('backLibrary');
  byId('detail-all').hidden = !fromResults;
  byId('detail-heading').textContent = series.title;
  byId('detail-format').hidden = !series.isMiniseries;
  byId('detail-statuses').replaceChildren(...statuses(series));
  byId('detail-personal').textContent = personalStatuses[series.personalStatus] ?? t('notSet');
  byId('detail-production').textContent = productionStatuses[series.productionStatus] ?? t('notSet');
  byId('detail-progress').textContent = formatProgress(series) || t('notSet');
  byId('detail-notes').textContent = series.notes;
  byId('detail-notes-section').hidden = !series.notes;
  const premiereLabel = premiereLabels[series.productionStatus];
  byId('detail-premiere').hidden = !premiereLabel;
  byId('detail-premiere-heading').textContent = premiereLabel ?? '';
  byId('detail-premiere-date').textContent = series.premiereText || t('dateTbd');
  byId('legacy-premiere').hidden = !series.legacyPremiereDate;
  byId('legacy-premiere-date').textContent = series.legacyPremiereDate ?? '';
  byId('detail-wikipedia').hidden = !series.wikipediaUrl;
  if (series.wikipediaUrl) byId('wiki-link').href = series.wikipediaUrl.replace(/^http:/i, 'https:');
  else byId('wiki-link').removeAttribute('href');
  const services = series.services ?? [];
  const groups = byId('detail-service-groups');
  groups.replaceChildren();
  for (const [use, heading] of Object.entries(serviceUses)) {
    const entries = services.filter((service) => service.use === use);
    if (!entries.length) continue;
    const group = element('div');
    const list = element('ul', 'service-list');
    for (const service of entries) {
      const item = element('li');
      item.append(element('strong', '', serviceName(service)));
      if (!series.isMiniseries) item.append(` · ${formatServiceSeasons(service)}`);
      list.append(item);
    }
    group.append(element('h3', '', heading), list);
    groups.append(group);
  }
  byId('detail-services').hidden = !services.length;
  byId('edit-series').href = `#edit/${series.id}`;
  deleteButton.onclick = () => void confirmRemoval(series);
}

function showError(issue = null, focus = true) {
  editorError = issue;
  const duplicate = issue?.key === 'duplicate';
  const existing = issue?.existing;
  let message = '';
  if (duplicate) {
    const state = personalStatuses[existing?.personalStatus];
    message = t('duplicate', existing?.title ?? issue.title, state ? t('duplicateStatus', state) : '');
  } else if (issue) {
    message = issue.key === 'validation' ? issue.message : t(issue.key);
  }
  const duplicateError = byId('duplicate-error');
  duplicateError.hidden = true;
  formError.hidden = true;
  const error = duplicate ? duplicateError : formError;
  error.textContent = message;
  error.hidden = !message;
  for (const control of form.querySelectorAll('[aria-invalid="true"]')) {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  }
  const validation = issue?.validation;
  const group = validation?.serviceIndex === undefined ? form : byId('service-rows').children[validation.serviceIndex];
  for (const name of duplicate ? ['title'] : validation?.fields ?? []) {
    const control = group?.elements.namedItem(name);
    if (!control || control.disabled) continue;
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', error.id);
  }
  const linkId = existing?.id ?? issue?.currentId;
  if (linkId != null) {
    const link = element('a', '', t(duplicate ? 'existing' : 'openUpdated'));
    link.href = `#series/${linkId}`;
    link.target = '_blank';
    link.rel = 'noopener';
    if (duplicate) link.setAttribute('aria-label', t('existingTab'));
    error.append(' ', link);
  }
  if (focus && message && !duplicate) formError.focus();
}

// Revalidate the draft locally to translate the error without accessing the database.
function readDraft(focus = true) {
  try {
    const series = readSeriesForm(new FormData(form), serviceEditor.read(), editing);
    showError();
    return series;
  } catch (error) {
    showError({ key: 'validation', message: error.message, validation: error }, focus);
    return null;
  }
}

function refreshValidation() {
  if (editorError?.key === 'validation') readDraft(false);
}

function updatePremiereFields() {
  for (const type of Object.keys(premiereLabels)) {
    const input = form.elements.namedItem(type + 'Premiere');
    input.disabled = input.parentElement.hidden = productionStatus.value !== type;
  }
}

function updateProgressFields() {
  season.disabled = season.parentElement.hidden = isMiniseries.checked;
  if (isMiniseries.checked) season.value = '';
}

function renderEditor(original) {
  editing = original;
  const series = original && normalizeSeriesText(original);
  form.reset();
  isMiniseries.checked = series?.isMiniseries ?? false;
  byId('editor-legacy').hidden = form.elements.removeLegacyDate.disabled = !series?.legacyPremiereDate;
  byId('editor-legacy-date').textContent = series?.legacyPremiereDate ?? '';
  if (series) {
    for (const name of ['title', 'personalStatus', 'productionStatus', 'season', 'episode', 'notes', 'wikipediaUrl']) {
      form.elements.namedItem(name).value = series[name] ?? '';
    }
    if (series.premiereText) form.elements.namedItem(series.productionStatus + 'Premiere').value = series.premiereText;
  }
  updateProgressFields();
  serviceEditor.reset(series?.services ?? []);
  updatePremiereFields();
  wikipedia.reset();
  updateEditorLabels(series);
  draft.begin();
}

function updateEditorLabels(series) {
  byId('editor-heading').textContent = series ? t('edit') : t('newSeries');
  const back = byId('editor-back');
  back.href = series ? `#series/${series.id}` : '#';
  back.textContent = series ? t('backSeries') : t('editorLibrary');
  byId('editor-top-actions').hidden = !series;
  for (const link of cancelLinks) link.href = back.href;
  for (const button of saveButtons) button.textContent = series ? t('saveChanges') : t('save');
}

function refreshLanguage() {
  information.refresh();
  collator = makeCollator();
  serviceEditor.refreshLanguage(collator);
  cardNodes = new WeakMap();
  for (const [name, labels] of [['personalStatus', personalStatuses], ['productionStatus', productionStatuses]]) {
    for (const option of form.elements.namedItem(name).options) {
      option.text = labels[option.value] ?? t('unselected');
    }
  }
  if (!byId('library').hidden) {
    library.sort((a, b) => collator.compare(a.title, b.title));
    platforms = availablePlatforms(library);
    renderLibrary();
    openFilterDialog.refresh(platforms);
    backups.refreshLanguage();
  } else if (!byId('detail').hidden) {
    renderDetail(detail);
    byId('delete-description').textContent = t('deletePrompt', detail.title);
  } else if (!byId('editor').hidden) {
    updateEditorLabels(editing);
    wikipedia.refresh();
    if (editorError?.key === 'validation') readDraft(false);
    else if (editorError) showError(editorError, false);
  }
  refreshAnnouncement();
  for (const [notice, { key, title }] of writeErrors) {
    notice.firstElementChild.textContent = t(key, title);
  }
}

function showScreen(screen, { focusHeading = true } = {}) {
  for (const panel of screens) panel.hidden = panel.id !== screen;
  addLink.hidden = screen !== 'library';
  if (!screen) return;
  if (focusHeading) byId(`${screen}-heading`).focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

returnBackups.addEventListener('click', () => {
  returnBackups.hidden = true;
  byId('backup-toggle').focus();
});

function announce(message, { reveal = false } = {}) {
  returnBackups.hidden = true;
  delete announcement.dataset.i18n;
  announcement.hidden = !message;
  announcement.textContent = message;
  if (reveal) {
    announcement.scrollIntoView({ block: 'nearest' });
    const toggle = byId('backup-toggle');
    const rect = toggle.getBoundingClientRect();
    if (document.activeElement === toggle && (rect.bottom > innerHeight || rect.top < 0)) {
      returnBackups.hidden = false;
      announcement.focus({ preventScroll: true });
    }
  }
}

function refreshAnnouncement() {
  if (!accessError && announcement.dataset.i18n) return;
  announce(accessError ? t(accessError.key, ...accessError.params) : '');
}

function reportAccessError(error, key, ...params) {
  console.error(error);
  accessError = { key, params };
  refreshAnnouncement();
}

function finishRead(message = '') {
  accessError = null;
  announce(message);
}

function disconnectLibrary(reason) {
  const heading = reason + 'Heading';
  const description = reason + 'Description';
  const title = element('strong', '', t(heading));
  const instructions = element('span', '', t(description));
  title.dataset.i18n = heading;
  instructions.dataset.i18n = description;
  connectionError.replaceChildren(title, instructions);
  connectionError.hidden = false;
  if (editorError?.key === 'saveError') showError();
  accessError = null;
  announce('');
  for (const button of saveButtons) button.disabled = true;
  deleteButton.disabled = true;
  for (const node of [addLink, byId('edit-series'), byId('series-list')]) node.inert = true;
  backups.disable();
  for (const id of ['delete-dialog', 'import-dialog', 'restore-dialog']) byId(id).close();
}

// Late failures belong to the completed operation, not to the current editor.
function reportWriteError(key, title) {
  const notice = element('div', 'status');
  const message = element('p', '', t(key, title));
  message.setAttribute('role', 'alert');
  const close = element('button', 'btn', t('close'));
  close.type = 'button';
  close.dataset.i18n = 'close';
  close.onclick = () => {
    writeErrors.delete(notice);
    notice.remove();
  };
  notice.append(message, close);
  writeErrors.set(notice, { key, title });
  byId('persistent-notices').append(notice);
}

function confirmRemoval(series) {
  if (repository.closed) return;
  const version = routeVersion;
  byId('delete-description').textContent =
    t('deletePrompt', series.title);
  deleteDialog.returnValue = '';
  deleteDialog.showModal();
  deleteDialog.addEventListener('close', async () => {
    if (deleteDialog.returnValue !== 'delete' || version !== routeVersion || repository.closed) return;

    deleteButton.disabled = true;
    try {
      const removed = await repository.remove(series);
      if (version !== routeVersion || repository.closed) {
        if (!removed) reportWriteError('failedDelete', series.title);
        return;
      }
      if (!removed) {
        await renderRoute(t('changed'));
        return;
      }
      history.replaceState(history.state, '', '#');
      await renderRoute(t('deleted'));
    } catch (error) {
      console.error(error);
      if (version !== routeVersion || repository.closed) reportWriteError('failedDelete', series.title);
      else announce(t('deleteError'));
    } finally {
      deleteButton.disabled = repository.closed;
      if (version === routeVersion) deleteButton.focus();
    }
  }, { once: true });
}

async function renderRoute(message = '', { view = history.state?.libraryView, initialLoad = false, missing = false } = {}) {
  if (!repository) return;
  draft.end();
  const version = ++routeVersion;
  // Once the editor closes, the previous write must no longer block navigation.
  if (saving) setSaving(false);
  if (editorError) showError();
  // Upgrade saved links in place without adding a Back step or losing the list view.
  const hash = location.hash.replace(/^#nueva$/, '#new')
    .replace(/^#serie\//, '#series/').replace(/^#editar\//, '#edit/');
  if (hash !== location.hash) history.replaceState(history.state, '', hash);
  const route = hash.slice(1);
  const screenOptions = { focusHeading: !initialLoad };
  const match = /^(series|edit)\/([1-9]\d*)$/.exec(route);
  for (const dialog of document.querySelectorAll('dialog[open]:not(#info-dialog)')) dialog.close();
  backups.closeMobileMenu();
  showScreen(null);
  if (!accessError) announce('');
  if (repository.closed) return;

  try {
    if (route === 'new') {
      renderEditor(null);
      showScreen('editor', screenOptions);
      return;
    }

    if (match) {
      const id = Number(match[2]);
      const series = Number.isSafeInteger(id) ? await repository.get(id) : null;
      if (series) rememberLibraryUse();
      if (version !== routeVersion || repository.closed) return;
      if (!series) {
        history.replaceState(history.state, '', '#');
        await renderRoute(message, { view, initialLoad, missing: !message });
        return;
      }
      if (match[1] === 'edit') {
        renderEditor(series);
        showScreen('editor', screenOptions);
        finishRead();
      } else {
        renderDetail(series);
        showScreen('detail', screenOptions);
        finishRead(message);
      }
      return;
    }

    const records = await repository.list();
    if (records.length) rememberLibraryUse();
    if (version !== routeVersion || repository.closed) return;
    library = records.sort((first, second) => collator.compare(first.title, second.title));
    platforms = availablePlatforms(library);
    if (!library.length) view = null;
    filters = { ...emptyFilters(), ...structuredClone(view?.filters) };
    search.value = view?.query ?? '';
    renderLibrary();
    showScreen('library', screenOptions);
    finishRead(missing ? t('missingSeries') : message);
    if (missing) {
      announcement.dataset.i18n = 'missingSeries';
      return;
    }
    window.scrollTo(0, view?.scrollY ?? 0);
    if (view?.card) {
      const links = [...byId('series-list').querySelectorAll('a')];
      const next = links.find((a) => a.getAttribute('href') === view.card) ?? links[Math.min(view.cardIndex, links.length - 1)];
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: 'nearest' });
    }
  } catch (error) {
    if (version !== routeVersion || repository.closed) return;
    reportAccessError(error, 'readError');
  }
}

// Only an entry created by Edit identifies the detail page immediately behind it.
function returnToDetail(id, saved = false) {
  const hash = `#series/${id}`;
  if (history.state?.editOrigin !== hash || history.state.information ||
      location.hash !== `#edit/${id}` || history.length < 2) return false;
  if (!returningToDetail) {
    returningToDetail = { hash, saved };
    history.back();
  }
  return true;
}

function setSaving(active) {
  saving = active;
  fields.disabled = active;
  for (const button of saveButtons) button.disabled = active || repository.closed;
  for (const node of editorNavigation) node.inert = active;
}

// The inert attribute blocks mouse and keyboard input. Also intercept click()
// before the information links or general navigation can change history.
for (const node of editorNavigation) {
  node.addEventListener('click', event => {
    if (!node.inert) return;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saving || returningToDetail || repository.closed) return;
  const series = readDraft();
  if (!series) return;

  setSaving(true);
  const version = routeVersion;
  let duplicate = false;

  try {
    const id = await repository.save(series, editing);
    rememberLibraryUse();
    if (version !== routeVersion || repository.closed) return;
    draft.end();
    if (editing && returnToDetail(id, true)) return;
    history.replaceState(history.state, '', `#series/${id}`);
    await renderRoute(t('saved'));
  } catch (error) {
    if (version !== routeVersion || repository.closed) {
      reportWriteError('failedSave', series.title);
      return;
    }
    if (error.name === 'ConstraintError') {
      const existing = await repository.getByTitle(series.normalizedTitle).catch(console.error);
      if (version !== routeVersion || repository.closed) {
        reportWriteError('failedSave', series.title);
        return;
      }
      duplicate = true;
      showError({ key: 'duplicate', title: series.title, existing });
    } else if (error.name === 'EditConflict') {
      showError(error.currentId == null ? { key: 'missingEdit' } : { key: 'conflict', currentId: error.currentId });
    } else {
      console.error(error);
      showError({ key: 'saveError' });
    }
  } finally {
    // A history.back() traversal ends on hashchange. An earlier write must
    // never re-enable controls while another edit is pending.
    if (version === routeVersion && !returningToDetail) setSaving(false);
    if (duplicate && version === routeVersion) titleInput.focus();
  }
});

search.addEventListener('input', applyLibraryCriteria);
titleInput.addEventListener('input', () => {
  if (editorError?.key === 'duplicate') showError();
});
form.addEventListener('change', refreshValidation);
form.addEventListener('input', event => {
  if (event.target.matches('input[aria-invalid="true"]')) refreshValidation();
});
const openFilterDialog = setupFilterDialog(
  (draft) => filterLibrary(library, search.value, draft).length,
  (draft) => { filters = draft; applyLibraryCriteria(); },
);
byId('open-filters').onclick = () => openFilterDialog(filters, platforms, narrowLibrary.matches ? null : 'production');
byId('desktop-platforms').onclick = () => openFilterDialog(filters, platforms, 'platforms');
byId('clear-filters').onclick = () => {
  filters = emptyFilters();
  applyLibraryCriteria();
  byId('open-filters').focus();
};
byId('clear-search').onclick = () => {
  search.value = '';
  applyLibraryCriteria();
  search.focus();
};
byId('clear-view').onclick = () => {
  filters = emptyFilters();
  search.value = '';
  applyLibraryCriteria();
  showScreen('library');
};
productionStatus.addEventListener('change', updatePremiereFields);
isMiniseries.addEventListener('change', () => {
  updateProgressFields();
  serviceEditor.updateFormat();
});
miniseriesQuick.addEventListener('change', () => {
  filters.format = miniseriesQuick.checked ? ['miniseries'] : [];
  applyLibraryCriteria();
});
byId('quick-filters').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-filter]');
  if (!button) return;
  filters.personal = button.dataset.filter ? [button.dataset.filter] : [];
  applyLibraryCriteria();
});
window.addEventListener('hashchange', () => {
  if (!saving && draft.handleTraversal()) return;
  const saved = returningToDetail?.saved && returningToDetail.hash === location.hash;
  returningToDetail = null;
  void renderRoute(saved ? t('saved') : '');
});
history.scrollRestoration = 'manual';
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (!link || link.target || event.defaultPrevented || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const url = new URL(link.href);
  if (link.matches('.info-links [data-i18n="overview"]') && draft.changed()) {
    event.preventDefault();
    draft.confirmExit(() => {
      // Do not revive a discarded draft on a return from the back/forward cache.
      renderEditor(editing);
      location.assign(link.href);
    });
    return;
  }
  if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search ||
      !link.href.includes('#')) return;
  event.preventDefault();
  if (!link.matches('[data-cancel-edit]') && draft.changed()) {
    draft.confirmExit(() => followLink(link));
    return;
  }
  followLink(link);
});

function followLink(link) {
  draft.end();
  if (link.matches('#editor-back, [data-cancel-edit]') && editing && returnToDetail(editing.id)) return;
  let view = history.state?.libraryView;
  if (!byId('library').hidden) {
    view = listView(link.closest('.series-card'));
    history.replaceState({ ...history.state, libraryView: view }, '');
  }
  if (link.id === 'detail-all' || link.classList.contains('brand')) view = null;
  const state = { libraryView: view };
  if (link.id === 'edit-series') state.editOrigin = location.hash;
  if (location.href === link.href) history.replaceState({ ...state, position: history.state?.position }, '', link.href);
  else pushPage(state, link.href);
  void renderRoute();
}

fillOptions(form.elements.namedItem('personalStatus'), personalStatuses, t('unselected'));
fillOptions(form.elements.namedItem('productionStatus'), productionStatuses, t('unselected'));

try {
  repository = await openLibrary(disconnectLibrary);
  await renderRoute('', { initialLoad: true });
} catch (error) {
  if (error instanceof ValidationError) reportAccessError(error, 'invalidMigration');
  else if (error?.name === 'MigrationTitleConflict') reportAccessError(error, 'duplicateMigration');
  else if (error?.name === 'VersionError') reportAccessError(error, 'newerLibrary');
  else if (error?.name === 'LibraryBlocked') reportAccessError(error, 'openTab');
  else reportAccessError(error, 'openError');
} finally {
  byId('startup').hidden = true;
}
