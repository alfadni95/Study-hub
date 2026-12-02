// Study Hub service worker. It makes the site installable and shows phone notifications, and it
// deliberately has NO fetch handler: with one, every request of the page passes through the
// worker, and the position save sent while a page is being left (fetch keepalive) was lost.
// Nothing is cached here: lecture material is private and changes.
const KEEP = "sh-saved-"; // files students saved on the device (src/lib/offline/store.ts)

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  // Remove what an earlier version cached (its offline page), but never the saved lecture files.
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(KEEP)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// A notification sent by the server (src/lib/services/push.ts): { title, body, url, tag }.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "منصة المذاكرة", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag || undefined,
      dir: "auto",
      data: { url: data.url || "/" },
    }),
  );
});

// Tapping it opens the page it is about: an open tab of the site if there is one, else a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      const same = windows.find((w) => w.url === url);
      if (same) return same.focus();
      const ours = windows.find((w) => new URL(w.url).origin === self.location.origin && "navigate" in w);
      if (ours) {
        const moved = await ours.navigate(url).catch(() => null);
        if (moved) return moved.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
