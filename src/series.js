import { t } from './i18n/index.js';
import { ValidationError } from './validation-error.js';
import { serviceUses, validateServices } from './series-services.js';
import { validateWikipediaUrl } from './wikipedia.js';
import { readProgress } from './progress-inputs.js';

export const personalStatuses = {
  get pending() { return t('pending'); },
  get watching() { return t('watching'); },
  get caughtUp() { return t('caughtUp'); },
  get finished() { return t('finished'); },
  get dropped() { return t('dropped'); },
};

export const productionStatuses = {
  get upcoming() { return t('upcoming'); },
  get airing() { return t('airing'); },
  get renewed() { return t('renewed'); },
  get hiatus() { return t('hiatus'); },
  get canceled() { return t('canceled'); },
  get ended() { return t('ended'); },
  get unknown() { return t('unknown'); },
};

export function normalizeTitle(title) {
  return title.trim().replace(/\s+/g, ' ').normalize('NFC').toLocaleLowerCase('es');
}

// Preserve word boundaries in backups and in the editor.
// Leave values of the wrong type for the validator.
export function normalizeSeriesText(record) {
  const singleLine = text => text.replace(/\r\n?|\n/g, ' ');
  const result = { ...record };
  if (typeof record.title === 'string') result.title = singleLine(record.title);
  if (typeof record.premiereText === 'string') result.premiereText = singleLine(record.premiereText);
  if (typeof record.notes === 'string') result.notes = record.notes.replace(/\r\n?/g, '\n').trim();
  if (Array.isArray(record.services)) {
    result.services = record.services.map(service =>
      service?.provider === 'other' && typeof service.customName === 'string'
        ? { ...service, customName: singleLine(service.customName) }
        : service
    );
  }
  return result;
}

function validateNumber(value, minimum, field) {
  if (value !== null && (!Number.isSafeInteger(value) || value < minimum)) {
    throw new ValidationError(t('validNumber', t(field + 'Label'), minimum), { fields: [field] });
  }
}

export const premiereLabels = {
  get upcoming() { return t('seriesPremiere'); },
  get renewed() { return t('nextPremiere'); },
};

function validateLegacyDate(date) {
  if (date === null) return null;
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && !date.startsWith('0000')) {
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date) {
      return date;
    }
  }
  throw new ValidationError(t('validDate'));
}

export function migrateLegacySeries({ premiere = null, ...record }) {
  let date = null;
  if (premiere !== null) {
    if (premiere?.status === 'confirmed' && typeof premiere.date === 'string') {
      date = validateLegacyDate(premiere.date);
    } else if (premiere?.status !== 'pending' || premiere.date !== null) {
      throw new ValidationError(t('oldPremiere'));
    }
  }
  const renewed = record.productionStatus === 'renewed';
  return validateSeries({ ...record, premiereText: renewed ? date ?? '' : '', legacyPremiereDate: renewed ? null : date });
}

export function validateSeries({
  title, personalStatus, productionStatus, season, episode, notes, services = [], isMiniseries = false,
  premiereText = '', legacyPremiereDate = null, wikipediaUrl = '',
}) {
  if (typeof title !== 'string' || !title.trim()) {
    throw new ValidationError(t('missingTitle'), { fields: ['title'] });
  }
  if (
    (personalStatus !== null && (typeof personalStatus !== 'string' || !Object.hasOwn(personalStatuses, personalStatus))) ||
    (productionStatus !== null && (typeof productionStatus !== 'string' || !Object.hasOwn(productionStatuses, productionStatus)))
  ) {
    throw new ValidationError(t('validStatus'));
  }
  validateNumber(season, 0, 'season');
  validateNumber(episode, 1, 'episode');
  const platforms = validateServices(services);
  if (typeof isMiniseries !== 'boolean') throw new ValidationError(t('invalidFormat'));
  if (isMiniseries && (season !== null || platforms.some(s => s.allSeasons || s.seasonFrom !== null))) {
    throw new ValidationError(t('miniseriesSeasons'));
  }
  if (typeof notes !== 'string') throw new ValidationError(t('validNotes'));
  if (typeof premiereText !== 'string' || (premiereText.trim() && !premiereLabels[productionStatus])) {
    throw new ValidationError(t('validPremiere'));
  }

  return {
    title: title.trim(),
    normalizedTitle: normalizeTitle(title),
    isMiniseries,
    personalStatus,
    productionStatus,
    season,
    episode,
    notes,
    services: platforms,
    premiereText: premiereText.trim(),
    legacyPremiereDate: validateLegacyDate(legacyPremiereDate),
    wikipediaUrl: validateWikipediaUrl(wikipediaUrl),
  };
}

function withoutSeasons(service) {
  return { ...service, allSeasons: false, seasonFrom: null, seasonTo: null };
}

export function readSeriesForm(values, services = [], original = null) {
  const isMiniseries = values.has('isMiniseries');
  return validateSeries({
    title: values.get('title'),
    isMiniseries,
    personalStatus: values.get('personalStatus') || null,
    productionStatus: values.get('productionStatus') || null,
    season: isMiniseries ? null : readProgress(values.get('season'), 'season', original?.season),
    episode: readProgress(values.get('episode'), 'episode', original?.episode),
    notes: values.get('notes').trim(),
    services: isMiniseries ? services.map(withoutSeasons) : services,
    premiereText: values.get(values.get('productionStatus') + 'Premiere') ?? '',
    legacyPremiereDate: values.has('removeLegacyDate') ? null : original?.legacyPremiereDate ?? null,
    wikipediaUrl: values.get('wikipediaUrl') ?? '',
  });
}

export function completeEmptyFields(current, imported) {
  const completed = {};
  for (const field of ['personalStatus', 'productionStatus']) {
    if (current[field] === null && imported[field] !== null) completed[field] = imported[field];
  }
  if (!current.notes.trim() && imported.notes.trim()) completed.notes = imported.notes;
  if (
    current.season === null && current.episode === null &&
    (!current.isMiniseries || imported.season === null) &&
    (imported.season !== null || imported.episode !== null)
  ) {
    completed.season = imported.season;
    completed.episode = imported.episode;
  }
  const currentServices = current.services ?? [];
  const missingUses = new Set(Object.keys(serviceUses));
  for (const { use } of currentServices) missingUses.delete(use);
  const newServices = (imported.services ?? []).filter(({ use }) => missingUses.has(use));
  if (newServices.length) {
    const additions = current.isMiniseries ? newServices.map(withoutSeasons) : newServices;
    completed.services = [...currentServices, ...additions];
  }
  // Only fill the active premiere. A missing legacy date may have been removed deliberately.
  const productionStatus = current.productionStatus ?? imported.productionStatus;
  if (!current.premiereText && imported.premiereText && productionStatus === imported.productionStatus) {
    completed.premiereText = imported.premiereText;
  }
  if (!current.wikipediaUrl && imported.wikipediaUrl) completed.wikipediaUrl = imported.wikipediaUrl;
  return Object.keys(completed).length ? { ...current, ...completed } : null;
}

export function formatProgress({ season, episode }) {
  if (season === null) return episode === null ? '' : t('episodeNumber', episode);
  if (episode === null) return season === 0 ? t('specials') : t('seasonNumber', season);
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
}
