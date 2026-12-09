/* 인문고전 북클럽 — 홈 화면에 추가(PWA)용 서비스 워커
   새로 받아오기를 먼저 시도하고, 인터넷이 없을 때만 저장해 둔 화면을 씁니다.
   app.js·index.html 같은 같은 출처 정적 파일은 브라우저 HTTP 캐시까지 건너뛰고
   항상 최신본을 받아 옵니다(구버전 캐시·서비스워커 충돌 방지). */
const CACHE = 'munhwa-bookclub-v2';
const PRECACHE = ['/', '/index.html', '/styles.css', '/app.js', '/manifest.json', '/icons/icon-192.png'];
const ALWAYS_FRESH = /^\/(index\.html|app\.js|styles\.css|sw\.js|manifest\.json)$/;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => Promise.allSettled(PRECACHE.map((u) => c.add(u)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/rest/') === 0 || url.pathname.indexOf('/rpc') === 0) return;
  // 화면 이동과 정적 파일은 HTTP 캐시를 건너뛰고 새로 받습니다.
  const fresh = req.mode === 'navigate' || ALWAYS_FRESH.test(url.pathname);
  const target = fresh ? new Request(req, { cache: 'reload' }) : req;
  event.respondWith(
    fetch(target)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('/index.html')))
  );
});
