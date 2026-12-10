/* 인문고전 북클럽 — 홈 화면에 추가(PWA)용 서비스 워커 (v17)
   v1·v2에서는 fetch 이벤트에서 화면 이동 요청을 캐시에 넣고 가로챘는데,
   삼성 인터넷 같은 모바일 브라우저에서 그 과정에 오류가 나면 화면이
   '불러오는 중…' 에서 멈출 수 있었습니다.
   v3부터는 캐시를 전혀 가로채지 않습니다. 모든 파일은 항상 네트워크에서
   직접 받아 오고, 이 서비스 워커는 홈 화면 추가(PWA) 등록용으로만 남깁니다.
   예전에 쌓인 캐시(munhwa-bookclub-v1, v2 …)는 activate에서 모두 지웁니다. */

const CACHE = 'munhwa-bookclub-v17';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .catch(() => {})
      .then(() => self.clients.claim())
  );
});

/* fetch는 가로채지 않습니다. 리스너만 두어 PWA 설치 조건을 만족시키고,
   실제 요청은 브라우저가 네트워크로 그대로 보냅니다(항상 최신 파일). */
self.addEventListener('fetch', () => {});
