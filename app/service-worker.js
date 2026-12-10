/* ==========================================================================
   Hivora — service-worker.js (Part 2: offline shell + Web Push)
   Offline-capable app shell. All paths are relative so it works on GitHub
   Pages project sites (https://user.github.io/repo/).

   IMPORTANT: bump VERSION every time you deploy changed files. That creates
   a fresh cache and tells installed copies of the app that an update exists.
   ========================================================================== */
const VERSION = 'v0.64.1';
const CACHE = `daymate-app-${VERSION}`;

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './assistant.css',
  './app.js',
  './js/main.js',
  './js/feedbackfoot.js',
  './js/emailcheck.js',
  './js/auth-errors.js',
  './js/auth-link.js',
  './js/hexmark.js',
  './js/assistant.js',
  './js/auth.js',
  './js/billing.js',
  './js/ads.js',
  '../terms.html',
  './js/config.js',
  './js/diag.js',
  './js/start.js',
  './js/whatsnew.js',
  './js/consent.js',
  '../privacy.html',
  './js/mapping.js',
  './js/memory.js',
  './js/migration.js',
  './js/notifications.js',
  './js/planner.js',
  './js/push.js',
  './js/recur.js',
  './js/schedule.js',
  './js/session.js',
  './js/theme.js',
  './js/dashboard.js',
  './js/glance.js',
  './js/prefs.js',
  './js/weather.js',
  './js/settings.js',
  './js/admin.js',
  './js/avatar.js',
  './js/quickadd.js',
  './js/shoplists.js',
  './js/shoplists-logic.js',
  './js/look.js', './js/appt.js', './js/appt-logic.js',
  './js/look-logic.js',
  './js/homewidgets.js',
  './js/grideditor.js',
  './js/pagewidgets.js',
  './js/widgets-logic.js',
  './js/routines.js',
  './js/routines-logic.js',
  './js/shopping.js',
  './js/household.js',
  './js/wellbeing.js',
  './js/wellbeing-logic.js',
  './js/household-logic.js',
  './js/money.js',
  './js/orb.js',
  './js/navmenu.js',
  './display/index.html',
  './display/display.css',
  './display/manifest.json',
  './js/display.js',
  './js/display-logic.js',
  './js/display-fake.js',
  './js/display-data.js',
  './js/display-pair.js',
  './js/qr.js',
  './js/displays.js',
  './js/display-money.js',
  './js/meals.js',
  './js/helpers.js',
  './js/helpers-logic.js',
  './js/today.js',
  './js/today-logic.js',
  './js/meals-logic.js',
  './js/sharing.js',
  './js/shared-dot.js',
  './js/ics-logic.js',
  './js/ics-import.js',
  './js/money-logic.js',
  './js/shopping-logic.js',
  './js/supabase.js',
  './js/sync.js',
  './manifest.json',
  './assets/logo-mark.svg',
  './assets/fonts/Poppins-Medium.ttf',
  './assets/brand/hivora-logo-dark.svg',
  './assets/brand/hivora-logo-light.svg',
  './icons/icon.svg',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

/* ---------------------------------------------------------------------------
   How updates stay safe (so nobody ever runs a mix of old and new files)
   1. Each VERSION has its own cache. Everything the app needs is downloaded into it during install.
   2. Install is all-or-nothing. If any file is missing, or app.js is not the version this worker expects (a
      half-published deploy), install fails, the cache is thrown away and the installed version carries on.
      The next update check tries again.
   3. While a version is running, every app file comes ONLY from that version's cache. Nothing is refreshed in the
      background, so files can never drift away from each other.
   4. A new version waits until the person taps Update (SKIP_WAITING). The page then reloads onto it.
   --------------------------------------------------------------------------- */
const SHELL_URLS = new Set(APP_SHELL.map((u) => new URL(u, self.location.href).href));
const stripQuery = (href) => { const u = new URL(href); u.search = ''; u.hash = ''; return u.href; };

async function installShell() {
  const cache = await caches.open(CACHE);
  // cache:'reload' skips the browser's HTTP cache so a new version never installs stale files.
  await Promise.all(APP_SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' }))));
  // Consistency check: the downloaded app.js must be the same version as this worker.
  const res = await cache.match('./app.js');
  const found = res ? ((await res.text()).match(/\bversion:\s*'([^']+)'/) || [])[1] : '';
  if (`v${found}` !== VERSION) throw new Error(`app.js is ${found ? 'v' + found : 'unreadable'} but this worker is ${VERSION}; refusing to install a mixed release`);
}

self.addEventListener('install', (event) => {
  // No automatic skipWaiting: the page offers an "Update" button instead.
  event.waitUntil(installShell().catch(async (err) => {
    await caches.delete(CACHE).catch(() => {});
    throw err; // marks this install as failed, so the version that is already running stays in charge
  }));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('daymate-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch third-party requests (Supabase, weather, RevenueCat, ...)

  // Page loads: always this version's own copy of the page, so the page and its scripts match.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      // The kitchen display is its own page (./display/); everything else is the app.
      const key = stripQuery(req.url).replace(/\/display\/?$/, '/display/index.html');
      const page = /\/display\/(index\.html)?$/.test(key) ? './display/index.html' : './index.html';
      const hit = await cache.match(key); if (hit) return hit;
      // A page this version doesn't know (e.g. one added in a later release): try the internet first, so it can't be
      // swapped for the app's main page. Offline, or if the site says it doesn't exist, fall back to the cached page.
      const net = await fetch(req).catch(() => null);
      if (net && net.ok) return net;
      return (await cache.match(page)) || fetch(req);
    })());
    return;
  }

  // App files: only from this version's cache, never refreshed behind its back.
  const key = stripQuery(req.url);
  if (SHELL_URLS.has(key)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(key)) || fetch(req); // a miss should never happen (the release guard test checks); the network is the safe fallback
    })());
  }
  // Anything else on this site goes straight to the network.
});


/* ---------------------------------------------------------------------------
   Web Push. The server (Supabase Edge Function) sends the payload; this only
   displays it. Browsers require that every push shows a notification, so a
   malformed payload still produces a generic one.
   --------------------------------------------------------------------------- */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = { body: event.data ? event.data.text() : '' }; }
  const title = String(data.title || 'Hivora').slice(0, 120);
  const options = {
    body: String(data.body || '').slice(0, 240),
    tag: data.tag || undefined,
    icon: './icons/icon-192.png',
    badge: './icons/favicon-32.png',
    data: { url: typeof data.url === 'string' ? data.url : './#/notifications' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || './#/notifications', self.registration.scope);
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (client.url.startsWith(self.registration.scope)) {
        await client.focus();
        if ('navigate' in client) { try { await client.navigate(target.href); } catch (_) { /* ignore */ } }
        return;
      }
    }
    await self.clients.openWindow(target.href);
  })());
});
