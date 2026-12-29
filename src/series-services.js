import { t } from './i18n/index.js';
import { ValidationError } from './validation-error.js';
export const serviceNames = {
  netflix: 'Netflix',
  primeVideo: 'Prime Video',
  hboMax: 'HBO Max',
  disneyPlus: 'Disney+',
  appleTv: 'Apple TV',
  skyShowtime: 'SkyShowtime',
  movistarPlus: 'Movistar Plus+',
  filmin: 'Filmin',
  flixOle: 'FlixOlé',
  atresplayer: 'atresplayer',
  mediasetInfinity: 'Mediaset Infinity',
  rtvePlay: 'RTVE Play',
  rakutenTv: 'Rakuten TV',
  crunchyroll: 'Crunchyroll',
  plutoTv: 'Pluto TV',
  rakutenViki: 'Rakuten Viki',
  jioHotstar: 'JioHotstar',
  wetv: 'Tencent Video / WeTV',
  iqiyi: 'iQIYI',
  paramountPlus: 'Paramount+',
  hulu: 'Hulu',
  peacock: 'Peacock',
  starz: 'STARZ',
};

export const serviceUses = {
  get available() { return t('available'); },
  get watched() { return t('watched'); },
};

export function serviceName({ provider, customName }) {
  return provider === 'other' ? customName : serviceNames[provider];
}

export function validateServices(services) {
  if (!Array.isArray(services)) throw new ValidationError(t('serviceList'));
  return services.map((entry, index) => {
    const label = t('serviceNumber', index + 1);
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ValidationError(t('serviceEntry', label));
    }
    const { provider, customName, use, allSeasons, seasonFrom, seasonTo } = entry;
    if (typeof provider !== 'string' || (provider !== 'other' && !Object.hasOwn(serviceNames, provider))) {
      throw new ValidationError(t('servicePlatform', label), { serviceIndex: index, fields: ['provider'] });
    }
    if (typeof customName !== 'string' || (provider === 'other' ? !customName.trim() : customName !== '')) {
      throw new ValidationError(t('serviceCustom', label), { serviceIndex: index, fields: ['customName'] });
    }
    if (typeof use !== 'string' || !Object.hasOwn(serviceUses, use) || typeof allSeasons !== 'boolean') {
      throw new ValidationError(t('serviceType', label), { serviceIndex: index, fields: ['use', 'seasonMode'] });
    }
    if ((seasonFrom === null) !== (seasonTo === null) ||
        (seasonFrom !== null && (
          allSeasons || !Number.isSafeInteger(seasonFrom) || !Number.isSafeInteger(seasonTo) ||
          seasonFrom < 0 || seasonFrom > seasonTo
        ))) {
      throw new ValidationError(t('serviceRange', label), { serviceIndex: index, fields: ['seasonFrom', 'seasonTo'] });
    }
    return { provider, customName: customName.trim(), use, allSeasons, seasonFrom, seasonTo };
  });
}

export function formatServiceSeasons({ allSeasons, seasonFrom, seasonTo }) {
  if (allSeasons) return t('allSeasons');
  if (seasonFrom === null) return t('seasonsUnknown');
  if (seasonFrom === seasonTo) return seasonFrom === 0 ? t('seasonZero') : t('seasonNumber', seasonFrom);
  return t('seasonRange', seasonFrom, seasonTo);
}
