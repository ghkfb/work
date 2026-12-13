// 오프라인에서도 열리도록 앱 파일을 저장해 둠. 파일을 바꿔 올릴 때는 VERSION 숫자를 올려 주세요.
const VERSION = 'sinchon-roster-5';
const FILES = ["./", "./index.html", "./duty.html", "./manifest.webmanifest", "./manifest-duty.webmanifest", "./apple-touch-icon.png", "./duty-apple-touch-icon.png", "./duty-icon-192.png", "./duty-icon-512.png", "./duty-icon-maskable-512.png", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png"];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate' || req.destination === 'document') {
    // 화면 파일: 인터넷이 되면 최신 파일, 안 되면 저장해 둔 파일
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return r; })
      .catch(() => caches.match(req).then(r => r || caches.match('./index.html'))));
  } else {
    e.respondWith(caches.match(req).then(r => r || fetch(req)));
  }
});
