import { language } from './i18n/index.js';
import { normalizeTitle } from './series.js';
import { serviceName, serviceNames } from './series-services.js';

export function emptyFilters() {
  return { format: [], personal: [], production: [], platforms: [] };
}

export function availablePlatforms(records) {
  const platforms = new Map(Object.values(serviceNames).map(label => [normalizeTitle(label), label]));
  for (const series of records) {
    for (const service of series.services ?? []) {
      if (service.use !== 'available' || service.provider !== 'other') continue;
      const label = serviceName(service);
      const key = normalizeTitle(label);
      if (!platforms.has(key)) platforms.set(key, label);
    }
  }
  return new Map([...platforms].sort((a, b) => a[1].localeCompare(b[1], language, { sensitivity: 'base' })));
}

export function filterLibrary(records, query, { format, personal, production, platforms }) {
  const term = normalizeTitle(query);
  return records.filter((series) => {
    if (format.length && !series.isMiniseries) return false;
    if (personal.length && !personal.includes(series.personalStatus)) return false;
    if (production.length && !production.includes(series.productionStatus)) return false;
    const services = series.services ?? [];
    if (platforms.length && !services.some((s) => s.use === 'available' && platforms.includes(normalizeTitle(serviceName(s))))) return false;
    return !term || series.normalizedTitle.includes(term) || normalizeTitle(series.notes).includes(term) ||
      services.some((s) => normalizeTitle(serviceName(s)).includes(term));
  });
}
