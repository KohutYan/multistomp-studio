// MultiStomp Editor Service Worker — network-first with offline cache fallback.
const CACHE = "ms-editor-v1";
const CORE = [
  "./editor.html",
  "./editor/editor.css",
  "./editor/core.js",
  "./editor/categories.js",
  "./editor/engine.js",
  "./editor/layout.js",
  "./editor/drop.js",
  "./editor/diff.js",
  "./editor/blocks.js",
  "./editor/routing.js",
  "./editor/inspector.js",
  "./editor/chain.js",
  "./editor/fxbrowser.js",
  "./editor/randomizer.js",
  "./editor/clock.js",
  "./editor/perform.js",
  "./editor/health.js",
  "./editor/listen.js",
  "./editor/report.js",
  "./listen/worklet.js",
  "./editor/shop.js",
  "./editor/storage.js",
  "./editor/patches.js",
  "./editor/cardart.js",
  "./editor/patchcard.js",
  "./editor/stereo.js",
  "./editor/help.js",
  "./editor/values.js",
  "./editor/ab.js",
  "./editor/samelevel.js",
  "./editor/search.js",
  "./editor/saveas.js",
  "./editor/restore.js",
  "./editor/keep.js",
  "./editor/ownstart.js",
  "./editor/level.js",
  "./editor/stage.js",
  "./editor/start.js",
  "./editor/painter.js",
  "./editor/mobile.js",
  "./editor/modulation.js",
  "./editor/theme.js",
  "./editor/main.js",
  "./patch_editor.html",
  "./manifest.json",
  "./icon.svg",
  "./cover_art.js",
  "./fx_visuals.js",
  "./zdl_strip.js",
  "./slot_identity.js",
  "./nam_loader.js",
  "./cab_loader.js",
  "./effects_db.json",
  "./shop.json",
  "./listen/index.json",
  "./stereo.json",
  "./help.json"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Normalize cache-busted ?v=... queries on local JS/HTML/JSON assets.
  const cacheKey = url.origin + url.pathname;
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(cacheKey, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(cacheKey).then(r => r || caches.match(req)))
  );
});
