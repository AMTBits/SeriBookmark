// The landing page reads this marker before loading its styles or modules.
export const usageKey = 'seribookmark.libraryUsed';
let used = false;

export function hasUsedLibrary() {
  if (!used) {
    try { used = localStorage.getItem(usageKey) === '1'; }
    catch { /* Storage may be unavailable even when IndexedDB works. */ }
  }
  return used;
}

export function rememberLibraryUse() {
  if (hasUsedLibrary()) return;
  used = true;
  try { localStorage.setItem(usageKey, '1'); }
  catch { /* Keep the current session usable without persistent preferences. */ }
}
