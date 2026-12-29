import { t } from './i18n/index.js';
import { normalizeTitle, personalStatuses, productionStatuses } from './series.js';

export function setupFilterDialog(countMatches, apply) {
  const byId = (id) => document.getElementById(id);
  const dialog = byId('filter-dialog');
  const search = byId('platform-search');
  const options = byId('platform-options');
  const message = byId('platform-message');
  let draft;
  let platforms;

  function updateCounts() {
    const n = countMatches(draft);
    byId('apply-filters').textContent = n === 1 ? t('showOne') : t('showMany', n);
    const selected = draft.platforms;
    byId('platform-count').textContent = selected.length === 1 ? t('selectedOne') : t('selectedMany', selected.length);
  }

  function restoreOption(group, value) {
    const inputs = dialog.querySelectorAll('input[name="' + group + '"]');
    const current = [...inputs].find(input => input.value === value);
    const target = current ?? search;
    target.focus({ preventScroll: true });
    target.parentElement.scrollIntoView({ block: 'nearest' });
  }

  function option(group, value, name) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = group;
    input.value = value;
    input.checked = draft[group].includes(value);
    input.addEventListener('change', () => {
      if (input.checked) draft[group].push(value);
      else draft[group] = draft[group].filter((item) => item !== value);
      updateCounts();
      if (group === 'platforms') {
        renderPlatforms();
        restoreOption(group, value);
      }
    });
    label.append(input, name);
    return label;
  }

  function renderPlatforms() {
    const term = normalizeTitle(search.value);
    const choices = [...platforms].filter(([key]) => key.includes(term));
    // Allow removing a filter after the last availability disappears without expanding the catalog.
    for (const key of draft.platforms) {
      if (!platforms.has(key) && key.includes(term)) choices.push([key, key]);
    }
    choices.sort(([a], [b]) => Number(draft.platforms.includes(b)) - Number(draft.platforms.includes(a)));
    options.replaceChildren(...choices.map(([key, name]) => option('platforms', key, name)));
    // Avoid announcing the entire list or repeating unchanged results on each keystroke.
    let result = '';
    if (!choices.length) result = t('noPlatform');
    else if (term || message.textContent) {
      result = choices.length === 1 ? t('onePlatform') : t('matchingPlatforms', choices.length);
    }
    if (message.textContent !== result) message.textContent = result;
  }

  search.addEventListener('input', renderPlatforms);
  byId('cancel-filters').onclick = () => dialog.close();
  byId('apply-filters').onclick = () => {
    dialog.close();
    apply(draft);
  };
  function renderOptions(available) {
    platforms = available;
    byId('format-options').replaceChildren(option('format', 'miniseries', t('onlyMiniseries')));
    for (const [group, labels] of [['personal', personalStatuses], ['production', productionStatuses]]) {
      byId(group + '-options').replaceChildren(...Object.entries(labels).map(([key, label]) => option(group, key, label)));
    }
    renderPlatforms();
    updateCounts();
  }
  function open(selected, available, groupToFocus) {
    draft = structuredClone(selected);
    search.value = '';
    message.textContent = '';
    renderOptions(available);
    dialog.showModal();
    if (groupToFocus === 'production') byId('production-options').querySelector('input').focus();
    if (groupToFocus === 'platforms') search.focus();
  }
  open.refresh = available => {
    if (!dialog.open) return;
    const focused = dialog.querySelector('input[type=checkbox]:focus');
    renderOptions(available);
    if (focused) restoreOption(focused.name, focused.value);
  };
  return open;
}
