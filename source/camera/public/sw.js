importScripts('./download-worker.js');
const cacheName = 'tasl-camera-v9-7a034306cd63';
const assets = ["./", "./app.webmanifest", "./camera.css", "./camera.js", "./download-worker.js", "./downloads.js", "./engine/MSED-LICENSE.txt", "./engine/aa5.js", "./engine/aa5.wasm", "./engine/halftone-atlas24.bin", "./engine/halftone-profiles.js", "./engine/mode4-atlas30.bin", "./engine/mode4-atlas40.bin", "./engine/mode4-atlas60.bin", "./engine/mode4-palette.js", "./engine/mode4-palette60.js", "./engine/mode4-position60.js", "./engine/mode4-read-profile20.js", "./engine/mode4-small-profiles.js", "./engine/paint-atlas.js", "./engine/paint-converter.js", "./engine/paint-dot-fill.js", "./engine/paint-features-20.gz", "./engine/paint-features-30.gz", "./engine/paint-features-40.gz", "./engine/paint-features-60.gz", "./engine/paint-features.json", "./engine/paint-format.js", "./engine/paint-luma.js", "./engine/paint-outline.wasm", "./engine/paint-surface.js", "./engine/quality-reference.json", "./engine/shift-atlas100.bin", "./engine/shift-atlas120.bin", "./engine/shift-atlas20.bin", "./engine/shift-atlas30.bin", "./engine/shift-atlas40.bin", "./engine/shift-atlas60.bin", "./engine/shift-atlas80.bin", "./engine/shift-profiles.js", "./engine/shift-surface.js", "./engine/shift.js", "./engine/tasl-font-coverage.js", "./engine/tasl-font.js", "./engine/tsl-gpu-device.js", "./engine/tsl-halftone-raster.js", "./engine/tsl-halftone.js", "./engine/tsl-mode4-grid60.js", "./engine/tsl-mode4-small.js", "./engine/tsl-mode4.js", "./engine/tsl-quality.js", "./engine/tsl-shift-grid.js", "./engine/tsl-webgpu.js", "./entry.js", "./exposure.js", "./files.js", "./fonts/mode1.otf", "./fonts/quality.otf", "./guide/guide.css", "./guide/index.html", "./guide/m1.png", "./guide/m2.png", "./guide/m3.png", "./guide/m4.png", "./guide/m5.png", "./guide/m6.png", "./guide/m7.png", "./guide/m8.png", "./guide/modes.json", "./guide/shutter.png", "./guide/source.png", "./guide/web.png", "./guide/windows.png", "./icon-192.png", "./icon-512.png", "./index.html", "./install.css", "./legacy.js", "./mode1.js", "./paint-photo.js", "./png-compiled.js", "./png-worker.js", "./png.js", "./progress.js", "./shot.js", "./shutter-sound.js", "./still.js"];
const urls = new Set(assets.map(file => new URL(file, self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets.map(file => new Request(file, { cache: 'reload' })))));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('tasl-camera-') && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // Shared links can include SNS tracking parameters. They all use the same entry page.
  if (event.request.mode === 'navigate') url.search = '';
  if (!urls.has(url.href)) return;
  event.respondWith(caches.open(cacheName).then(async cache =>
    await cache.match(url.href) || fetch(event.request)));
});
