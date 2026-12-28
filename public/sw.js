/* Daily News Malawi - service worker
 *
 * Jobs:
 *   1. Make the app open instantly and work offline (app shell cache).
 *   2. Receive Web Push messages and show notifications.
 *   3. Open the app when a notification is tapped.
 *
 * It never caches news API calls (Supabase) or other websites' content.
 * Bump VERSION whenever this file changes so old caches are cleaned up.
 */

const VERSION = "dnm-v2";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;

const SHELL_URLS = ["/", "/index.html", "/manifest.webmanifest", "/favicon.svg", "/icons/icon-192.png", "/icons/icon-512.png"];

// The built JS/CSS file names change on every release, so read them from index.html.
// Without this the app could not start offline after a single visit.
async function precacheBuild() {
  try {
    const response = await fetch("/index.html", { cache: "no-cache" });
    if (!response.ok) return;
    const html = await response.text();
    const files = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]))];
    const cache = await caches.open(ASSET_CACHE);
    await Promise.allSettled(files.map((url) => cache.add(url)));
  } catch (_error) {
    // offline during install: files are cached the next time they are requested
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => Promise.allSettled(SHELL_URLS.map((url) => cache.add(url))))
      .then(() => precacheBuild())
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase, article images, etc: always go to the network

  // Page navigations: network first, fall back to the cached app shell when offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // never replace the offline copy with an error page
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put("/index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("/index.html").then((cached) => cached || caches.match("/"))),
    );
    return;
  }

  // Built files (hashed) and icons: serve from cache, update in the background.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/") || url.pathname === "/favicon.svg") {
    event.respondWith(
      caches.open(ASSET_CACHE).then((cache) =>
        cache.match(request, { ignoreVary: true }).then((cached) => {
          const network = fetch(request)
            .then((response) => {
              if (response && response.status === 200) cache.put(request, response.clone());
              return response;
            })
            .catch(() => cached);
          return cached || network;
        }),
      ),
    );
  }
});

// ---------------------------------------------------------------- push

function readPayload(event) {
  const fallback = { title: "Daily News Malawi", body: "New stories are ready for you.", url: "/", tag: "daily-briefing" };
  if (!event.data) return fallback;
  try {
    const data = event.data.json();
    return {
      title: typeof data.title === "string" && data.title ? data.title.slice(0, 120) : fallback.title,
      body: typeof data.body === "string" ? data.body.slice(0, 300) : fallback.body,
      url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/",
      tag: typeof data.tag === "string" && data.tag ? data.tag : fallback.tag,
    };
  } catch (_error) {
    return fallback;
  }
}

self.addEventListener("push", (event) => {
  const payload = readPayload(event);
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      tag: payload.tag,
      renotify: false,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          if ("navigate" in client) client.navigate(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
