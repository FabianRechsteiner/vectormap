const CACHE_VERSION = "vectormap-v56";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const MAX_RUNTIME_ENTRIES = 80;

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./dataset/",
  "./dataset/index.html",
  "./styles/",
  "./styles/index.html",
  "./maps/",
  "./maps/index.html",
  "./maps/map/",
  "./maps/map/index.html",
  "./maps/base/",
  "./maps/base/index.html",
  "./maps/basemaps/",
  "./maps/basemaps/index.html",
  "./maps/search/",
  "./maps/search/index.html",
  "./maps/compare/",
  "./maps/compare/index.html",
  "./about/",
  "./about/index.html",
  "./licenses/",
  "./licenses/index.html",
  "./offline.html",
  "./manifest.webmanifest",
  "./assets/css/style.css",
  "./assets/css/style.css?v=prisma-preview",
  "./assets/css/tokens.css?v=26",
  "./assets/css/pages.css?v=29",
  "./assets/css/header.css?v=25",
  "./assets/css/footer.css?v=1",
  "./assets/css/map-ui.css?v=22",
  "./assets/css/map-ui.css?v=23",
  "./assets/css/home.css?v=29",
  "./assets/js/theme.js",
  "./assets/js/navigation.js",
  "./assets/js/home-map.js?v=27",
  "./assets/js/license-page.js?v=30",
  "./assets/images/logo_vectormap_transparent.png",
  "./assets/images/logo-dark-filter.svg",
  "./assets/css/maplibre-gl-compare.css",
  "./styles/ch.vectormap.lightbasemap.json",
  "./styles/ch.vectormap.gta.json",
  "./styles/ch.vectormap.prisma.json",
  "./assets/prisma/preview-winterthur-altstadt-3d.webp",
  "./assets/prisma/preview-winterthur-altstadt-3d-square.webp",
  "./assets/prisma/materials-v2.json",
  "./assets/prisma/materials-v2.png",
  "./assets/prisma/materials-v2@2x.json",
  "./assets/prisma/materials-v2@2x.png",
  "./assets/prisma/romanshorn-water-depth-av.webp",
  "./av.json",
  "./assets/data/kantonsgrenzen.geojson",
  "./assets/js/pwa-register.js",
  "./assets/js/map-page-pwa.js",
  "./assets/js/modules/base-map.js",
  "./assets/js/modules/base-map.js?v=ogc-style-order",
  "./assets/js/modules/url-state.js",
  "./assets/js/modules/url-state.js?v=prisma-3d-default",
  "./assets/js/modules/fullscreen-control.js",
  "./assets/js/modules/navigation-control.js",
  "./assets/js/modules/geolocate-control.js",
  "./assets/js/modules/basemap-control.js",
  "./assets/js/modules/basemap-control.js?v=prisma-3d-default",
  "./assets/js/modules/search-map.js",
  "./assets/js/modules/search-map.js?v=68",
  "./assets/js/modules/compact-attribution.js",
  "./assets/js/modules/compare-map.js",
  "./assets/js/modules/compare-map.js?v=prisma-3d-default",
  "./assets/js/modules/ogc-control.js",
  "./assets/js/modules/ogc-control.js?v=ogc-3d-order",
  "./assets/js/modules/share-control.js",
  "./assets/js/modules/three-d-control.js",
  "./assets/js/modules/three-d-control.js?v=ogc-3d-order",
  "./assets/js/modules/three-d-control.js?v=home-prisma",
  "./assets/js/modules/basemap-3d.mjs",
  "./assets/js/modules/prisma-3d-labels.mjs",
  "./assets/js/modules/building-inspector.mjs",
  "./assets/images/cursor_vectormap.png",
  "./assets/images/logo_v.png",
  "./assets/images/gta-preview.jpg"
];

const isAppShellRequest = (request) => {
  const url = new URL(request.url);
  if (request.mode === "navigate") {
    return true;
  }
  if (url.origin !== self.location.origin || request.method !== "GET") {
    return false;
  }
  return (
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".mjs") ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith(".json") ||
    url.pathname.endsWith(".geojson") ||
    url.pathname.endsWith(".webmanifest")
  );
};

const shouldCacheRuntime = (request, response, url) => {
  if (request.method !== "GET" || !response || response.status !== 200) {
    return false;
  }
  if (url.origin !== self.location.origin) {
    return false;
  }
  return (
    isAppShellRequest(request) ||
    url.pathname.endsWith(".png") ||
    url.pathname.endsWith(".jpg") ||
    url.pathname.endsWith(".jpeg") ||
    url.pathname.endsWith(".svg") ||
    url.pathname.endsWith(".webp") ||
    url.pathname.endsWith(".ico")
  );
};

const putRuntimeCache = async (request, response) => {
  const url = new URL(request.url);
  if (!shouldCacheRuntime(request, response, url)) {
    return;
  }
  const cache = await caches.open(RUNTIME_CACHE);
  await cache.put(request, response.clone());
  const keys = await cache.keys();
  const overflow = keys.length - MAX_RUNTIME_ENTRIES;
  if (overflow > 0) {
    await Promise.all(keys.slice(0, overflow).map((key) => cache.delete(key)));
  }
};

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => ![STATIC_CACHE, RUNTIME_CACHE].includes(key))
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Keep external map resources network-only to avoid stale/complex caching.
  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          event.waitUntil(putRuntimeCache(request, response));
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || caches.match("./offline.html");
        })
    );
    return;
  }

  if (isAppShellRequest(request)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          event.waitUntil(putRuntimeCache(request, response));
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  if (request.method === "GET") {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(request).then((response) => {
          event.waitUntil(putRuntimeCache(request, response));
          return response;
        });
      })
    );
  }
});
