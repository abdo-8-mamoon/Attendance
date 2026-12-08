/* Milestones Group HR — service worker: network-first for the app shell, offline fallback from cache. */
const CACHE = 'milestones-hr-v26';
const SHELL = ['./', 'index.html', 'styles.css?v=4', 'app.js?v=2', 'js/theme.js', 'js/ui.js?v=3', 'js/shell.js', 'js/notifications.js', 'js/dashboard.js?v=14', 'js/calendar.js?v=2', 'js/analytics.js?v=2', 'js/reports.js', 'js/leaves.js?v=15', 'js/profile.js', 'js/login-fx.js', 'js/assistant.js?v=11', 'assets/assistant-bot-mascot.png', 'assets/assistant-bot-wave-laughing-512.png', 'manifest.json', 'logo-mark.png', 'logo-mark-light.png', 'app-icon-180.png', 'app-icon-192.png', 'app-icon-512.png', 'app-icon-192-maskable.png', 'app-icon-512-maskable.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;   // never touch Supabase / CDN requests
  e.respondWith(
    fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
