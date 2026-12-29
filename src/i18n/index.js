import es from './es.js';
import en from './en.js';

const messages = { es, en };
export let language = 'es';

export function resolveLanguage(mode, preferences) {
  if (mode === 'en' || mode === 'es') return mode;
  for (const tag of preferences) {
    const code = tag.toLowerCase().split('-')[0];
    if (code === 'es' || code === 'en') return code;
  }
  return 'en';
}

export function setLanguage(code) {
  language = resolveLanguage(code, []);
}

export function t(key, ...values) {
  const pattern = messages[language][key] ?? en[key];
  return pattern.replace(/\{(\d+)\}/g, (_, i) => values[i]);
}
