// Vite injects this before the stylesheets to avoid a flash of the wrong theme.
(() => {
  let theme;
  try { theme = localStorage.getItem('serifolio.theme'); } catch { /* Use the system theme. */ }
  if (theme !== 'light' && theme !== 'dark') {
    theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = theme;
})();
