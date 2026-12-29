import { t } from './i18n/index.js';
import { serviceNames } from './series-services.js';
import { readProgress } from './progress-inputs.js';

export function setupServiceEditor(form, collator) {
  const { isMiniseries } = form.elements;
  const serviceRows = document.getElementById('service-rows');
  const serviceTemplate = document.getElementById('service-row-template');
  const addServiceButton = document.getElementById('add-service');
  const serviceOptions = Object.entries(serviceNames).sort(([, first], [, second]) => collator.compare(first, second));

  function fillProviders(provider) {
    provider.add(new Option(t('chooseService'), ''));
    for (const [value, name] of serviceOptions) provider.add(new Option(name, value));
    provider.add(new Option(t('otherService'), 'other'));
  }

  function updateServiceFields(row) {
    const { provider, customName, seasonMode, seasonFrom, seasonTo } = row.elements;
    customName.disabled = customName.parentElement.hidden = provider.value !== 'other';
    seasonMode.disabled = seasonMode.parentElement.hidden = isMiniseries.checked;
    if (isMiniseries.checked) {
      seasonMode.value = 'unknown';
      seasonFrom.value = seasonTo.value = '';
    }
    const isRange = seasonMode.value === 'range';
    seasonFrom.disabled = seasonFrom.parentElement.hidden = !isRange && seasonMode.value !== 'single';
    seasonTo.disabled = seasonTo.parentElement.hidden = !isRange;
    const label = seasonFrom.parentElement.querySelector('span');
    label.dataset.i18n = isRange ? 'fromSeason' : 'season';
    label.textContent = t(label.dataset.i18n);
  }

  function numberRow(row, index) {
    row.querySelector('legend').textContent = t('streaming', index + 1);
    row.querySelector('[data-remove-service]').textContent = t('removeService', index + 1);
  }

  function addServiceRow(service) {
    const row = serviceTemplate.content.firstElementChild.cloneNode(true);
    const { provider, customName, use, seasonMode, seasonFrom, seasonTo } = row.elements;
    fillProviders(provider);

    if (service) {
      provider.value = service.provider;
      customName.value = service.customName;
      use.value = service.use;
      if (service.allSeasons) seasonMode.value = 'all';
      else if (service.seasonFrom !== null) {
        seasonMode.value = service.seasonFrom === service.seasonTo ? 'single' : 'range';
        seasonFrom.defaultValue = service.seasonFrom;
        seasonTo.defaultValue = service.seasonTo;
      }
    }

    updateServiceFields(row);
    provider.addEventListener('change', () => updateServiceFields(row));
    seasonMode.addEventListener('change', () => updateServiceFields(row));
    row.querySelector('[data-remove-service]').addEventListener('click', () => {
      const next = row.nextElementSibling;
      row.remove();
      Array.from(serviceRows.children).forEach(numberRow);
      serviceRows.dispatchEvent(new Event('change', { bubbles: true }));
      (next?.elements.namedItem('provider') ?? addServiceButton).focus();
    });
    numberRow(row, serviceRows.childElementCount);
    serviceRows.append(row);
    if (!service) provider.focus();
  }

  function readServiceRows() {
    return Array.from(serviceRows.children, (row, index) => {
      const { provider, customName, use, seasonMode, seasonFrom, seasonTo } = row.elements;
      const readSeason = input => readProgress(input.value, input.name, input.defaultValue, index);
      const from = seasonFrom.disabled ? null : readSeason(seasonFrom);
      return {
        provider: provider.value,
        customName: customName.disabled ? '' : customName.value,
        use: use.value,
        allSeasons: seasonMode.value === 'all',
        seasonFrom: from,
        seasonTo: seasonTo.disabled ? from : readSeason(seasonTo),
      };
    });
  }

  function reset(services) {
    serviceRows.replaceChildren();
    for (const service of services) addServiceRow(service);
  }

  function updateFormat() {
    for (const row of serviceRows.children) updateServiceFields(row);
  }

  function refreshLanguage(collator) {
    Array.from(serviceRows.children).forEach(numberRow);
    serviceOptions.sort(([, a], [, b]) => collator.compare(a, b));
    for (const row of serviceRows.children) {
      const provider = row.elements.namedItem('provider');
      const value = provider.value;
      provider.replaceChildren();
      fillProviders(provider);
      provider.value = value;
    }
  }

  addServiceButton.addEventListener('click', () => {
    addServiceRow();
    serviceRows.dispatchEvent(new Event('change', { bubbles: true }));
  });
  return { reset, updateFormat, refreshLanguage, read: readServiceRows };
}
