import { t } from './i18n/index.js';
import { migrateLegacySeries, normalizeSeriesText, validateSeries } from './series.js';

const format = 'series-tracker';
const version = 5;
const originalFields = ['title', 'personalStatus', 'productionStatus', 'season', 'episode', 'notes'];
const servicesFields = [...originalFields, 'services'];
const v4Fields = [...servicesFields, 'premiereText', 'legacyPremiereDate', 'wikipediaUrl'];
const currentFields = [...v4Fields, 'isMiniseries'];
const fieldsByVersion = [null, originalFields, servicesFields, [...servicesFields, 'premiere'], v4Fields, currentFields];

export function createBackup(records, exportedAt = new Date()) {
  // IndexedDB records from before v5 may still lack this field.
  const series = records.map((record) => ({
    ...Object.fromEntries(v4Fields.map((field) => [field, record[field]])),
    isMiniseries: record.isMiniseries ?? false,
  }));
  return JSON.stringify({ format, version, exportedAt: exportedAt.toISOString(), series }, null, 2);
}

export class BackupEncodingError extends Error {}

export async function readBackupFile(file) {
  const bytes = await file.arrayBuffer();
  // readBackup strips the leading BOM. Reject malformed bytes instead of inserting a replacement character.
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let text;
  try {
    text = decoder.decode(bytes);
  } catch {
    throw new BackupEncodingError(t('invalidEncoding'));
  }
  return readBackup(text);
}

export function readBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(t('invalidJson'));
  }

  if (backup?.format !== format) throw new Error(t('invalidBackup'));
  const fields = Number.isInteger(backup.version) && fieldsByVersion[backup.version];
  if (!fields) {
    throw new Error(t('version'));
  }
  if (!Array.isArray(backup.series)) throw new Error(t('invalidList'));

  const titles = new Set();
  return backup.series.map((record, index) => {
    try {
      if (!record || typeof record !== 'object' || Array.isArray(record) ||
          Object.keys(record).length !== fields.length ||
          !fields.every((field) => Object.hasOwn(record, field))) {
        throw new Error(t('invalidFields'));
      }
      const normalized = normalizeSeriesText(record);
      const series = backup.version >= 4 ? validateSeries(normalized) : migrateLegacySeries(normalized);
      if (titles.has(series.normalizedTitle)) throw new Error(t('duplicateBackup'));
      titles.add(series.normalizedTitle);
      return series;
    } catch (error) {
      throw new Error(t('record', index + 1, error.message));
    }
  });
}

export function downloadBackup(records) {
  const now = new Date();
  const blob = new Blob([createBackup(records, now)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const twoDigits = value => String(value).padStart(2, '0');
  const date = [now.getFullYear(), twoDigits(now.getMonth() + 1), twoDigits(now.getDate())].join('-');
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(twoDigits).join('-');
  link.download = `seribookmark-${date}T${time}.json`;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
