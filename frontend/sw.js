// DocFusion service worker — siteyi ilk ziyarette tamamen önbelleğe alır,
// sonraki ziyaretlerde internet olmadan da çalışır.
const CACHE = 'docfusion-v5';

const APP_FILES = [
  './',
  'index.html',
  'app.html',
  'help.html',
  'privacy.html',
  'terms.html',
  'style.css',
  'help.css',
  'config.js',
  'modal.js',
  'engine.js',
  'script.js',
  'manifest.json',
  'assets/logo.svg',
  'assets/docfusion-logo.png',
  'assets/icon-192.png',
  'assets/icon-512.png'
];

// Kütüphaneler sürüme bağlı ve değişmez: önbellekten sunulur.
const VENDOR_FILES = [
  'vendor/fonts/dm-sans.css',
  'vendor/fonts/dm-sans-latin-wght-normal.woff2',
  'vendor/fonts/dm-sans-latin-ext-wght-normal.woff2',
  'vendor/fonts/dm-sans-latin-wght-italic.woff2',
  'vendor/fonts/dm-sans-latin-ext-wght-italic.woff2',
  'vendor/pdf.min.js',
  'vendor/pdf.worker.min.js',
  'vendor/pdf-lib.min.js',
  'vendor/jszip.min.js',
  'vendor/docx.umd.js',
  'vendor/xlsx.full.min.js',
  'vendor/pptxgen.bundle.js',
  'vendor/mammoth.browser.min.js',
  'vendor/docx-preview.min.js',
  'vendor/html2canvas.min.js',
  'vendor/tesseract/tesseract.min.js',
  'vendor/tesseract/worker.min.js',
  'vendor/tesseract/core/tesseract-core-lstm.wasm.js',
  'vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js',
  'vendor/tesseract/lang/tur.traineddata.gz',
  'vendor/tesseract/lang/eng.traineddata.gz'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(APP_FILES.concat(VENDOR_FILES).map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // vendor/: önce önbellek
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(
      caches.match(e.request, { ignoreSearch: true }).then(cached => cached || fetch(e.request).then(res => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
        return res;
      }))
    );
    return;
  }

  // Uygulama dosyaları: önce ağ (güncel sürüm, HTTP önbelleği atlanır), internet yoksa önbellek
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
      if (res && res.status === 200 && res.type === 'basic') {
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
      }
      return res;
    }).catch(() =>
      caches.match(e.request, { ignoreSearch: true }).then(cached => cached || caches.match('index.html'))
    )
  );
});
