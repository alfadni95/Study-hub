// Study Hub service worker. It exists so browsers treat the site as an installable app, and it
// deliberately has NO fetch handler: with one, every request of the page passes through the
// worker, and the position save sent while a page is being left (fetch keepalive) was lost.
// Nothing is cached: lecture material is private and changes.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  // Remove what an earlier version cached (its offline page).
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
