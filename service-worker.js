// DAYMATE: retired root worker.
// The app now lives in /app/ and has its own service worker (app/service-worker.js).
// This file only exists so devices that installed the old root worker pick up this version, clean up and step aside.
// It never caches anything, so the public landing page can never become the installed app's cached main screen.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try { for (const k of await caches.keys()) if (/^daymate-v\d/.test(k)) await caches.delete(k); } catch (_) { /* ignore */ }
    try { await self.registration.unregister(); } catch (_) { /* ignore */ }
  })());
});
