const CACHE_NAME = 'vanlinh-auto-pc-v9';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/pc-studio.css?v=805',
  './js/pc-studio.js?v=805',
  '../css/style.css?v=805',
  '../vendor/mp4-muxer.min.js?v=805',
  '../vendor/aac-encoder.wasm.js?v=805',
  '../js/api-config.js?v=805',
  '../js/srt.js?v=805',
  '../js/sfx-engine.js?v=805',
  '../js/viral-subtitles.js?v=805',
  '../js/cloud-sync.js?v=805',
  '../js/v8-pro-tools.js?v=805',
  '../js/v8-ui.js?v=805',
  '../js/ai-engine.js?v=805',
  '../js/audio-engine.js?v=805',
  '../js/aac-mux-helper.js?v=805',
  '../js/video-exporter.js?v=805',
  '../js/app.js?v=805',
  '../icons/logo.png',
  '../icons/icon-192.png',
  '../icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && k.startsWith('vanlinh-auto-pc-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (event.request.headers.has('range')) return;
  if (url.origin !== self.location.origin || url.pathname.includes('/api/') || /\/bgm\//i.test(url.pathname)) return;

  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)).catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || Response.error()))
  );
});
