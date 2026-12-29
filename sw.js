/* 인문고전 북클럽 — 홈 화면에 추가(PWA)용 서비스 워커 (v113)
   v1·v2에서는 fetch 이벤트에서 화면 이동 요청을 캐시에 넣고 가로챘는데,
   삼성 인터넷 같은 모바일 브라우저에서 그 과정에 오류가 나면 화면이
   '불러오는 중…' 에서 멈출 수 있었습니다.
   v3부터는 캐시를 전혀 가로채지 않습니다. 모든 파일은 항상 네트워크에서
   직접 받아 오고, 이 서비스 워커는 홈 화면 추가(PWA) 등록용으로만 남깁니다.
   예전에 쌓인 캐시(munhwa-bookclub-v1, v2 …)는 activate에서 모두 지웁니다.

   v76 — 🔔 제출 알림: 안드로이드 크롬은 페이지의 new Notification() 을 막고
   서비스 워커의 showNotification 만 허용합니다. 알림을 누르면 앱 창을 열어
   그 학생의 글로 이동할 수 있게 notificationclick 을 받습니다.

   v78 — 🔔 서버 웹 푸시(2026-12-17): 앱을 완전히 닫아도 오도록 push 이벤트를 받아
   showNotification 으로 띄웁니다. 누르면 notificationclick 이 그 글 화면을 엽니다.
   (구독은 앱의 🔔 알림 켜기에서 만들고 supabase teacher_push_subscriptions 에 저장)

   v79 — 📚 열매 마 9번 《박태웅의 AI 강의 2026》 → 《북유럽 신화》 교체 (app.js v113)

   v80 — 📅 반별 수업예정도서: 수업·글쓰기 횟수·수업 날짜·예정/진행중 배지, 수정·이동·삭제 (app.js v114 · styles.css v75)

   v81 — 📚 《지킬 박사와 하이드》 더스토리 160쪽 판본으로 교체 (app.js v115)

   v82 — ✍️ 교사 연구질문 올리기 · 고여세 아카이브 '교사 연구질문' 연동 (app.js v116 · styles.css v76)

   v83 — 🗂️ 회차 자료·회차 기본 자료·고여세 반 단계 아이콘을 화투패에서 서류함(🗂️)으로 교체 (app.js v117 · styles.css v77)

   v84 — 🔔 이 기기 알림 켜짐/꺼짐 토글 수정: 누른 즉시 표시가 바뀌고 언제든 다시 켜고 끌 수 있음.
         기기(폰·패드·컴퓨터)마다 따로 — 이 기기 endpoint 구독만 켜고 끕니다 (app.js v118 · styles.css v78)

   v85 — 🔔 승인 대기 알림·배지: 승인 필요한 선생님(대표 선생님)과 반별 학생을 '선생님 관리' 버튼·
         반 카드·명단 탭·상단 배너로 표시하고, 새로 생기면 팝업·브라우저 알림으로 알립니다
         (app.js v119 · styles.css v79)

   v86 — 📊 고여세 질문 업로드 현황: 대표 선생님(관리자) 전용 출석부 — 고여세 반·담당 선생님별로
         단계의 책마다 연구질문·학생질문 업로드 여부와 건수, 칸을 누르면 질문 목록
         (app.js v120 · styles.css v80 · 서버 RPC goyeose_question_status)

   v87 — 🔒 고여세 질문 열람 전용 보호: 일반 고여세 선생님은 리딩존 연구질문·다른 선생님 질문·
         다른 반 학생 질문을 화면으로만 보고 복사·우클릭·인쇄 제한(운영진 대표·운영자는 제외).
         카페 자료실 정적 JSON에서 질문 제거(서버 RPC로 로그인 선생님에게만) · 운영진 호칭 대표/운영자
         (app.js v121 · styles.css v81)

   v88 — 🔒 고여세 질문 서버 페이지 나눔 대응: 카페 자료실(/cafe/#q)이 운영진은 전체(1,880건)를
         한 번에, 일반 선생님은 50건씩 이어 받아 서버 상한(200건)까지 불러오고 안내를 띄웁니다
         (cafe.js v3)

   v89 — 📷✍️ 글쓰기 사진 업로드 · AI 손글씨 변환: 글쓰기 칸에 사진을 찍어 그대로 올리기,
         ✨ 글씨로 변환해서 넣기(Edge Function ocr-writing · gemini flash-lite), 글 목록·문집 사진 크게 보기
         (app.js v122 · styles.css v82)

   v90 — ✍️ 학생 질문·글 대신 올리기: 교사 화면 명단 → 학생 이름 → 기록 화면 위
         `+ 질문·글 대신 올리기` (학생 이름 고정 · 책·종류·날짜·쪽수/주제·내용 ·
         📷 사진 그대로 올리기 / ✨ 글씨로 변환해서 넣기 · 저장)
         (app.js v123 · styles.css v83 · 서버 RPC teacher_student_submit)

   v91 — ✍️ 질문·글 탭 맨 위에 `+ 학생 대신 올리기` — 작성 창 안에서 학생 이름을
         고르면 그 학생 이름으로 저장. 질문·글 필터의 검색창 테두리·돋보기 위치·
         모바일 폭 정렬 수정 (app.js v124 · styles.css v84)

   v92 — 🚀 v125 성능·가독성·편리함 일괄 개선: Pretendard 766KB 제거 · 고여세 질문 모아 보기
         운영진 1회 호출·120건씩 더 보기 · 글 사진 업로드 전 자동 축소 · 화면 꺼짐 시 폴링 정지·
         운영진 승인 확인 45초 간격 · 모달 안드로이드 뒤로가기·Esc 닫기 · 황금 버튼 대비·muted 색 ·
         명단 카드형 · 제출 알림 접힘 바 · 공지 탭 공지 먼저·쓰기 폼 접힘 · confirm → 앱 모달 ·
         오류 화면 다시 시도 · AI 손글씨 안내 · JSZip 동적 로드 (app.js v125 · styles.css v85)

   v93 — 🔄 반을 옮겨도 개인 기록 유지: 반 옮기기(teacher_student_move · person_key) 후에도
         이전 반 질문·글쓰기·읽은 책이 학생 화면(내 문집 · 우리 반 책 · 책 상세)과
         선생님 '학생 기록' 화면에 '이전 반 · ○○' 이름표와 함께 보입니다 (app.js v126)
   v94 — 학생 책 상세의 이전 반 이름표가 '이전 반 · 이전 반 · 5학년'으로 두 번 붙던 것 수정 (app.js v127)
   v95 — 🔗 학생 '내 반' 연결 유지: student_join.linked_classes(같은 person_key 로 이어진 반)를
         로그인·홈·반 이름 맞추기 때 자동으로 연결 목록에 합칩니다. 승인 대기 반을 추가하거나
         승인 취소된 반으로 열면 그 반만 빼고 다른 연결 반으로 돌아갑니다(전에는 연결 목록 전체가
         지워졌습니다) (app.js v128)
   v96 — 지금 쓰지 않는 연결 반이 승인 대기로 돌아오면 그 반만 목록에서 뺌(다른 반 호출이 막혔을 때
         지금 반을 잘못 빼지 않게 failed p_code 구분) (app.js v129) 
   v97 — 🌿 고여세 시즌9 단계별 도서안내 13단계 반영(이미지·PDF·materials.js) · app.js v130
   v98 — 🌿 고여세 반 단계를 바꾸면 책 목록도 함께 맞춤(기록 있는 책 유지·없는 책만 정리) · 새싹라·우리고전 PDF 3쪽으로 분리 · app.js v131
   v99 — 🗑️ 옛 시즌9 전체 회차별 도서안내(글 1819 · img/round9 13장) 삭제 — /cafe/ 회차별 도서소개 섹션·앱 회차 자료의 도서안내 타일·회차 기본 자료에서 빼고,
         기존 공지에 붙어 있던 도서안내 사진 줄도 수정·정리 (app.js v132 · materials.js v4 · cafe.js v5)
   v100 — 📚 학생 '우리 반 책'과 '이전 반에서 읽은 책' 분리: 반을 옮겨 온 학생의 이전 반 책(prev:true)을
         아래 별도 섹션에 읽은 날 최신순으로 모으고 진행중·예정 배지·수업 일정을 뺐습니다. '우리 반 책' 권수·연도 칩은
         지금 반 책 기준 (app.js v133)
   v101 — 📖 교사 연구모임(지정된 연구모임 참여 교사 전용): 회차 일정(책·날짜·시간·분량·조/리더 메모)
         + 회차별 질문·소감·발제문 기록 · 운영진 전용 참여 교사 관리(체크박스) · 새 연구모임
         · 학생 화면 메뉴 없음 · 비참여 교사/anon 차단(서버 RPC) (app.js v134 · styles.css v86)
   v102 — ✂️ 연구모임 질문 칸만 남김: 회차 상세의 전체/질문/소감/발제문 필터 칩과 입력 폼의 종류 선택을 빼고
         '❓ 질문 N건' 헤더 + 쪽수·질문 내용·질문 남기기 버튼만 · 목록 카드 배지도 '질문 N건'으로 단순화
         (app.js v135)
   v103 — 💬 연구모임 아이콘 📖 → 💬 (하단 탭바·상단 내비·선생님 홈 칩/버튼·연구모임 제목 헤더·불러오는 중/빈 화면)
         · 📖 문집 아이콘과 회차 카드의 책 아이콘은 그대로 (app.js v136)
   v104 — 👥 공동 교사(class_teachers) + 📝 수업일지 공동 작성: 공동교사설정(운영진)에서 체크로 공동 교사 추가·해제 ·
         반 카드/반 화면 '공동 교사' 배지 · 수업일지에 작성자 이름 표시 (app.js v137 · 서버 RPC is_class_teacher)
   v105 — 문구 변경: 반 화면 버튼 '⚙️ 반 설정' → '👥 공동교사설정', 모달 제목 '⚙️ 반 설정 — 👥 공동 교사' → '👥 공동교사설정'
         (기능·DB 변경 없음, app.js v138)
   v106 — 🏫 운영진 전용 '전체 반' 화면(#/teacher/all-classes): 선생님 홈 '🏫 전체 반' 버튼 → 모든 선생님의 반을
         필터(전체 · 고여세 · 일반) · 검색(반 이름 · 선생님 · 반 코드)으로 보고, 반마다 '👥 공동교사설정'을 바로 연다
         · 새 읽기 전용 RPC admin_class_list(운영진만 · 비운영진 42501) · class_list('내 반')는 그대로 (app.js v139 · styles.css v87)
   v107 — 💬 연구모임 질문 보기 차례: 회차 상세 질문 목록 위에 `↓ 최신순` / `📖 쪽수별` / `가 이름별` 3버튼
         · 쪽수별 — 숫자 오름차순('12-15'는 12 기준) · 쪽수 없는 질문 맨 뒤 · 같은 쪽수는 작성순
         · 이름별 — 작성자 가나다순 · 같은 선생님 질문을 묶어서(그 안은 쪽수순) · 이름 없음 맨 뒤
         · DB 변경 없음 · 기존 회차·질문 등록/수정/삭제 그대로 (app.js v140 · styles.css v88)
   v108 — 🔒 연구모임 질문 열람 잠금 (운영진은 예외): study_overview 가 entries_locked: true 를 주면
         (본인 질문 0건인 일반 참여 교사) 정렬 칩·타 교사 질문 대신 '🔒 내 질문을 남기면 열려요' 안내 카드만
         보여 주고, ✍️ 질문 남기기 폼은 그대로 · 질문 저장·삭제 후 다시 불러와 즉시 열림/잠김
         · 운영진(is_admin)은 잠금 없이 전체 열람 + 정렬 칩 그대로 (app.js v141 · styles.css v89)
   v109 — 🌿 고여세 회차 공지 기본 문구: '· 모임 전까지 책을 읽고 질문을 세 개 올려 주세요.' →
         '· 모임 전까지 책을 읽고 와 주세요.' (app.js v142 · styles.css v89 그대로)
   v110 — ✍️💬 연구모임 질문 남기기 위쪽 이동 + 이어서 쓰기: '❓ 질문 N건' 줄에 '질문 남기기' 버튼,
         입력 폼을 질문 목록 맨 위로 옮기고 '올리고 계속 쓰기'(저장 뒤 입력칸 비우고 자동 포커스·
         목록만 그 자리에서 다시 그림) · '질문 남기기'(저장하고 접기) · '닫기' 추가
         · v141 잠금 해제/재잠금 · v140 정렬 · 수정/삭제 그대로 (app.js v143 · styles.css v90)
   v111 — 👥 스탭 전용 연구모임 질문 제출 현황: 회차 상세에 '스탭 전용 · 질문 제출 현황 · 올림 N · 미제출 M'
         접이식 카드(펼치면 질문 올린 사람 이름·건수 / 아직 안 올린 사람 이름 가나다순 / '미제출 명단 복사')
         · 서버(study_overview)가 스탭(운영진 + 이은경·조선미)에게만 is_staff·members 를 내려 주고
         일반 참여 교사는 이 카드가 DOM 에 아예 없음 · 저장·수정·삭제 뒤 바로 갱신 (app.js v144 · styles.css v91)
   v112 — 🔍 제출 현황 이름 누르면 그 선생님 질문만: '질문 올린 사람' 이름 칩이 버튼이 되어
         누르면 그 선생님 질문만 보기(같은 이름 다시 누르면 전체) · 질문 목록 맨 위
         '🔍 이름 선생님 질문만 보는 중 · N건' + '전체 보기' · 고른 칩 네이비 강조
         · 정렬(최신순·쪽수별·이름별)·v141 잠금·v143 이어 쓰기·v144 제출 현황 그대로 (app.js v145 · styles.css v92)
   v113 — 📋 연구모임 질문 한꺼번에 올리기: ✍️ 질문 남기기 폼 위에 '하나씩 올리기' / '한꺼번에 올리기' 두 탭 ·
         카톡·메모의 여러 질문을 붙여넣으면 쪽수 표기(12p·p.12·12쪽·12~14쪽·[12p]·CQ)130·24 …)로 줄마다 나눠
         미리보기 카드 [쪽수][질문][삭제 ✕] · 'N건 한 번에 올리기'가 기존 study_entry_save 를 한 건씩 차례로
         저장(진행률 '올리는 중… 3/7' · 실패한 건과 이미 올라간 건 구분 · 다시 누르면 남은 것만)
         · 기존 '하나씩 올리기'·'올리고 계속 쓰기'·잠금·제출 현황 그대로 · DB 변경 없음 (app.js v146 · styles.css v93)
*/

const CACHE = 'munhwa-bookclub-v113';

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

/* 🔔 알림을 누르면 — 이미 열려 있는 앱 창이 있으면 그 창을 앞으로 꺼내
   그 글 화면으로 옮기고, 없으면 새로 엽니다. */
self.addEventListener('notificationclick', (event) => {
  const data = (event.notification && event.notification.data) || {};
  const hash = data.url || '#/teacher';
  const url = new URL(hash, self.registration.scope).href;
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((list) => {
        const inApp = list.find((c) => String(c.url).indexOf(self.registration.scope) === 0);
        if (!inApp) return self.clients.openWindow(url);
        return inApp
          .focus()
          .then(() => {
            try { inApp.postMessage({ type: 'open-alert', url: hash }); } catch (e) { /* 무시 */ }
            if (inApp.navigate) return inApp.navigate(url).catch(() => {});
            return null;
          })
          .catch(() => self.clients.openWindow(url));
      })
      .catch(() => self.clients.openWindow(url))
  );
});

/* 🔔 서버 웹 푸시 — 앱이 닫혀 있어도 여기로 알림이 옵니다.
   보내는 쪽(Edge Function send-push)이 {title, body, url, tag} JSON 을 담아 보냅니다. */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    try { data = { body: event.data ? event.data.text() : '' }; } catch (e2) { data = {}; }
  }
  const title = data.title || '🔔 인문고전 북클럽';
  const options = {
    body: data.body || '새 질문·글이 올라왔어요.',
    icon: '/icons/icon-192.png',
    badge: '/icons/favicon-64.png',
    tag: data.tag || 'inbook-submit',
    renotify: true,
    data: { url: data.url || '#/teacher' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
