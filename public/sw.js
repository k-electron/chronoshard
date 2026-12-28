const CACHE_PREFIX = "chronoshard-shell-";
const CACHE_NAME = "chronoshard-shell-v2";
const PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon-192.svg",
  "/icons/icon-512.svg",
  "/icons/icon-maskable.svg",
  "/assets/sprites.png",
  "/assets/sprites.json",
  "/assets/icons.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put("/", copy)));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const cached = await cache.match("/");
          return (
            cached ||
            new Response("Offline", {
              status: 503,
              statusText: "Service Unavailable",
            })
          );
        }),
    );
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest";

  if (!isStaticAsset) return;

  const cachePromise = caches.open(CACHE_NAME);
  const cachedPromise = cachePromise.then((cache) => cache.match(request));
  const networkPromise = fetch(request)
    .then(async (response) => {
      if (response.status === 200 && response.type === "basic") {
        const copy = response.clone();
        const cache = await cachePromise;
        await cache.put(request, copy);
      }
      return response;
    })
    .catch(() => null);

  event.waitUntil(networkPromise);
  event.respondWith(
    cachedPromise.then(
      (cached) =>
        cached ||
        networkPromise.then(
          (fresh) =>
            fresh ||
            new Response("Offline", {
              status: 503,
              statusText: "Service Unavailable",
            }),
        ),
    ),
  );
});
