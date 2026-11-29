/* Theme (light / dark). The first paint is handled by the inline script in index.html. */
(function () {
  const KEY = 'mgh_theme';
  const paint = (t) => {
    document.documentElement.setAttribute('data-theme', t);
    const m = document.querySelector('meta[name=theme-color]');
    if (m) m.setAttribute('content', t === 'dark' ? '#0A0C1A' : '#29235F');
    document.querySelectorAll('.theme-ico').forEach((i) => { i.className = 'fa-solid theme-ico ' + (t === 'dark' ? 'fa-sun' : 'fa-moon'); });
  };
  window.currentTheme = () => document.documentElement.getAttribute('data-theme') || 'light';
  window.applyTheme = (t) => {
    try { localStorage.setItem(KEY, t); } catch (e) { /* private mode */ }
    paint(t);
    window.dispatchEvent(new CustomEvent('themechange', { detail: t }));
  };
  window.toggleTheme = () => window.applyTheme(window.currentTheme() === 'dark' ? 'light' : 'dark');
  window.toggleDark = window.toggleTheme;
  document.addEventListener('DOMContentLoaded', () => paint(window.currentTheme()));
  if (window.matchMedia) {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => { let saved = null; try { saved = localStorage.getItem(KEY); } catch (x) {} if (!saved || saved === 'auto') { paint(e.matches ? 'dark' : 'light'); window.dispatchEvent(new CustomEvent('themechange')); } };
    mq.addEventListener ? mq.addEventListener('change', onChange) : mq.addListener && mq.addListener(onChange);
  }
})();
