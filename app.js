/* ============================================================
   인문고전 북클럽 (이지쌤) · app.js
   - 정적 SPA (빌드 없음)
   - 모든 데이터 접근은 Supabase RPC 함수로만
   ============================================================ */
'use strict';

const CFG = {
  url: 'https://lijwolhwjbbsokodzrzm.supabase.co',
  anon: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxpandvbGh3amJic29rb2R6cnptIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NzUxNDAsImV4cCI6MjExMjI1MTE0MH0.LASjXZL6b9E_iy83wkVlIyx5_wgoiLg_pdjRTwJDDhc',
};

const sb = supabase.createClient(CFG.url, CFG.anon, {
  auth: { persistSession: false },
});

/* 🔔 서버 웹 푸시(VAPID) 공개키 — 비공개키는 Supabase Edge Function Secret 에만 있습니다.
   make-push-keys.py 로 새로 만들면 여기 한 줄만 바꾸면 됩니다. */
const PUSH_PUBLIC_KEY = 'BMiC3wTfSO3cTKiBhdnR0sjvhoFMhmDKFLAW0B55QC_vV9Rf7zLCGPSVFirx9q3J-dFsolLbYHIolX3rOHhn_UM';

const TKEY = 'ijiin.teacher';
const SKEY = 'ijiin.student';        // 지금 쓰는 반 (active)
const SLISTKEY = 'ijiin.students';   // 이 기기에 연결된 반 목록

const store = {
  teacher: readJSON(localStorage.getItem(TKEY)),
  student: readJSON(localStorage.getItem(SKEY)),
  students: readJSON(localStorage.getItem(SLISTKEY)) || [],
  catalog: null,
  classes: null,
  timers: [],
};

const STAGE_ORDER = ['새싹', '나무', '열매', '우리고전', '한국사', '세계사', '목록외도서'];
/* 새싹·나무·열매는 공용 목록(owner 없음)과 내가 추가·고친 책(owner = 나)을
   한 칩 안에 함께 보여 준다. 예전에는 owner 가 달라 '새싹 42'와 '🔒 새싹 2'로
   칩이 갈라져, 내가 옮긴 책이 새싹 칩에서 안 보이는 일이 있었다. */
/* 한국사는 2026-12-11부터, 우리고전·세계사는 2026-12-13부터 대표 선생님 개인 목록이 아니라
   새싹·나무·열매와 같은 기본 공용 목록입니다.
   (DB: books.owner_teacher_id = null, source = 'common', teacher_lists 행 없음) */
const MERGED_STAGES = ['새싹', '나무', '열매', '우리고전', '한국사', '세계사'];
/* 학생 명단에 없는 이름 — 선생님이 함께 남긴 질문의 작성자 표시.
   '공통'은 예전 이름이라 화면·명단 어디에도 새로 쓰지 않습니다. */
const TEACHER_WRITER = '교사 질문';
const NON_STUDENT_NAMES = ['공통', TEACHER_WRITER];
function isNonStudentName(n) {
  return NON_STUDENT_NAMES.indexOf(String(n || '').trim()) >= 0;
}
/* 선생님이 올린 연구질문(반 질문·글)인지 — 작성자가 '교사 질문'이고 종류가 질문인 글.
   고여세 반에 올린 것은 고여세 아카이브의 '교사 연구질문'으로 함께 모입니다. */
function isResearchQuestionWriting(w) {
  return String((w && w.student_name) || '').trim() === TEACHER_WRITER
    && String((w && w.kind) || '') === '질문';
}

/* 목록(단계) 순서 — 선생님이 '⇅ 목록 순서'에서 바꾼 순서(teachers.list_order).
   비어 있으면 예전처럼 새싹·나무·열매·우리고전·한국사·세계사·목록외도서 순서입니다. */
function listOrderNames() {
  const o = store.teacher && store.teacher.list_order;
  if (!Array.isArray(o)) return [];
  return o.map((x) => String(x || '').trim()).filter(Boolean);
}
/* 공용 목록(새싹·나무·열매·우리고전·한국사·세계사의 기본 책)을 직접 고칠 수 있는 대표 선생님인지.
   서버(teachers.is_admin)가 최종 판단이고, 여기서는 화면에 무엇을 보여 줄지만 정한다. */
function isListAdmin() {
  const t = store.teacher;
  if (!t) return false;
  if (t.is_admin === true) return true;
  if (t.is_admin === false) return false;
  return t.name === '이지영';   // is_admin 을 아직 못 받아 온 예전 로그인 정보
}
/* 운영진 호칭 — 2026-12-22 지영님 지시: 조선미 = 대표, 이지영·이은경 = 운영자.
   세 사람 모두 같은 전체 관리자 권한(is_admin = true)이지만 화면에 보이는 배지·호칭만 나눕니다.
   DB에 teachers.admin_role 컬럼이 생기면 그 값을 먼저 쓰고, 아직 없으면 이름으로 정합니다. */
function adminRoleLabel(t) {
  const x = (t && typeof t === 'object') ? t : (store.teacher || {});
  const r = String(x.admin_role || '').trim();
  if (r === '대표' || r === '운영자') return r;
  const n = String(x.name || '').trim();
  if (n === '조선미') return '대표';
  if (n === '이지영' || n === '이은경') return '운영자';
  return '운영자';
}
const ADMIN_ONLY_WORD = '운영진(대표·운영자)만 볼 수 있어요.';
/* 이름 목록을 지금 목록 순서대로 정렬한다 (순서에 없는 이름은 뒤에 예전 순서대로). */
function orderStages(names) {
  const order = listOrderNames();
  return names.slice().sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia !== ib) return (ia < 0 ? 9999 : ia) - (ib < 0 ? 9999 : ib);
    const sa = STAGE_ORDER.indexOf(a), sb = STAGE_ORDER.indexOf(b);
    return (sa < 0 ? 99 : sa) - (sb < 0 ? 99 : sb) || String(a).localeCompare(String(b), 'ko');
  });
}
/* 고여세 그룹(테이블리더)인지. 서버(teachers.is_goyeose)가 최종 판단이고,
   여기서는 고여세 질문 모아 보기 같은 화면을 열지 정합니다. */
function isGoyeoseTeacher() {
  const t = store.teacher;
  if (!t) return false;
  if (t.is_goyeose === true || t.is_admin === true) return true;
  return false;
}
/* 고여세 학생 이력·전체 질문을 볼 수 있는지 — 고여세 테이블리더이거나,
   고여세 그룹 반을 하나라도 가진 선생님(서버 RPC와 같은 기준). */
function canSeeGoyeoseHistory() {
  if (isGoyeoseTeacher()) return true;
  return Array.isArray(store.classes) && store.classes.some((c) => c && c.is_goyeose);
}

/* 가입 승인 대기 안내 — 승인 전에는 앱 안으로 들여보내지 않습니다. */
function teacherPendingNotice(name) {
  const view = $('#view');
  if (view) {
    view.innerHTML = `<div class="card" style="max-width:520px;margin:24px auto;text-align:center">
      <div style="font-size:40px;line-height:1.2">⏳</div>
      <h2 style="margin:8px 0 4px">가입 승인 대기 중입니다</h2>
      <p class="small muted" style="margin:0">관리자 승인 후 이용하실 수 있습니다.</p>
      <p class="tiny muted" style="margin:6px 0 0">${name ? esc(name) + ' 선생님 · ' : ''}승인되면 같은 이름과 코드로 다시 들어와 주세요.</p>
      <div class="row" style="justify-content:center;margin-top:16px">
        <a class="btn ghost" href="#/">처음으로</a>
      </div>
    </div>`;
  }
  modal(`
    <h2 style="margin-bottom:4px">가입 승인 대기 중입니다</h2>
    <p class="small muted" style="margin:0 0 6px">관리자 승인 후 이용하실 수 있습니다.</p>
    <p class="tiny muted" style="margin:0">${name ? esc(name) + ' 선생님의 가입 신청이 접수됐어요. ' : ''}승인이 되면 같은 이름과 코드로 다시 들어와 주세요.</p>
    <div class="row" style="justify-content:flex-end;margin-top:14px">
      <button class="btn primary" data-close>확인</button>
    </div>`);
}

/* 선생님 승인 대기 안내 (학생) — 반 코드로 처음 들어온 학생은 선생님이 허락해야 들어갑니다.
   승인 전에는 반 안의 공지·책·글·퀴즈를 서버에서도 보내지 않습니다. */
function studentPendingNotice(name, info) {
  const who = info && info.teacher_name ? `${info.teacher_name} 선생님` : '선생님';
  const cls = info && info.class_name ? `${esc(info.class_name)}` : '';
  modal(`
    <h2 style="margin-bottom:4px">⏳ 선생님 승인을 기다리고 있어요</h2>
    ${cls ? `<p class="small muted" style="margin:0 0 6px">${cls}</p>` : ''}
    <p class="small" style="margin:0 0 6px"><b>${esc(name)}</b> 학생으로 들어오려면 ${esc(who)}의 허락이 필요해요.</p>
    <p class="tiny muted" style="margin:0">${esc(who)}이 허락하면 <b>같은 반 코드와 이름</b>으로 다시 들어와 주세요.</p>
    <div class="row" style="justify-content:flex-end;margin-top:14px">
      <button class="btn primary" data-close>알겠어요</button>
    </div>`);
  const view = $('#view');
  if (view && view.querySelector('#s-login')) {
    const note = el(`<div class="card" style="max-width:440px;margin:14px auto 0;border:1px solid #E7C97A;background:#FFF9EC">
      <b class="small">⏳ 선생님 승인을 기다리고 있어요</b>
      <p class="tiny muted" style="margin:4px 0 0">${esc(name)} 학생 신청이 접수됐어요. ${esc(who)}이 허락하면 같은 반 코드와 이름으로 다시 들어와 주세요.</p>
    </div>`);
    view.appendChild(note);
  }
}

/* 선생님 권한·목록 순서를 서버에서 한 번 받아 옵니다(예전에 로그인한 기기 대비). */
let teacherFlagsSynced = false;
async function syncTeacherFlags() {
  if (!store.teacher || teacherFlagsSynced) return;
  teacherFlagsSynced = true;
  try {
    const info = await rpc('teacher_login', targs());
    if (info && info.id) {
      saveTeacher(Object.assign({}, store.teacher, {
        name: info.name || store.teacher.name,
        id: info.id,
        is_admin: !!info.is_admin,
        admin_role: info.admin_role || null,
        is_approved: info.is_approved !== false,
        is_goyeose: !!info.is_goyeose,
        list_order: Array.isArray(info.list_order) ? info.list_order : null,
      }));
      if (info.is_approved === false) {
        saveTeacher(null);
        teacherFlagsSynced = false;
        teacherPendingNotice(info.name || '');
      }
    }
  } catch (e) { /* 오프라인이거나 코드가 바뀌었으면 지금 값을 그대로 씁니다 */ }
}

/* 질문·글의 정렬 방향 — 'desc' 최신순(기본) / 'asc' 수업순(오래된 날 먼저).
   화면의 정렬 버튼으로 바꾸고, 책·날짜·학생 묶음이 모두 이 방향을 따릅니다. */
let dateSortDir = 'desc';

/* ---------------- utils ---------------- */
function readJSON(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }
function saveTeacher(t) {
  store.teacher = t;
  if (t) localStorage.setItem(TKEY, JSON.stringify(t)); else localStorage.removeItem(TKEY);
}
function saveStudent(s) {
  store.student = s;
  if (s) localStorage.setItem(SKEY, JSON.stringify(s)); else localStorage.removeItem(SKEY);
  if (!s) { saveStudentEntries([]); return; }
  syncStudentEntries();
}

/* ---------------- 연결된 반 목록 ----------------
   한 아이가 두 개 이상의 반을 함께 들을 때, 이 기기에 연결된 반들을
   SLISTKEY에 모아 두고 store.student는 그중 지금 쓰는 반입니다.
   반을 바꿔도 로그아웃하지 않습니다. */
function classNick(name) {
  let s = String(name || '').trim();
  s = s.replace(/^인문고전\s*북클럽\s*/, '').replace(/\s*북클럽\s*$/, '').trim();
  s = s.replace(/^[([{]\s*/, '').replace(/\s*[)\]}]$/, '').trim();
  return s || String(name || '').trim() || '우리 반';
}
function studentEntries() {
  const raw = Array.isArray(store.students) ? store.students : [];
  const seen = {};
  return raw.filter((e) => e && e.code && e.name)
    .filter((e) => (seen[e.code] ? false : (seen[e.code] = true)))
    .map((e) => ({
      code: e.code,
      name: e.name,
      info: e.info || null,
      nick: classNick((e.info && e.info.class_name) || e.nick || ''),
    }));
}
function saveStudentEntries(list) {
  store.students = (list || []).filter((e) => e && e.code && e.name)
    .map((e) => ({ code: e.code, name: e.name, info: e.info || null }));
  if (store.students.length) localStorage.setItem(SLISTKEY, JSON.stringify(store.students));
  else localStorage.removeItem(SLISTKEY);
}
/* 지금 쓰는 반을 목록에 넣거나 최신 정보로 고칩니다. */
function syncStudentEntries() {
  const s = store.student;
  if (!s) return;
  const list = studentEntries();
  const i = list.findIndex((e) => e.code === s.code);
  if (i < 0) list.push({ code: s.code, name: s.name, info: s.info });
  else list[i] = { code: s.code, name: s.name, info: s.info || list[i].info };
  saveStudentEntries(list);
}
/* ---------------- 반 이름 최신으로 맞추기 ----------------
   선생님이 반 이름을 바꾸면, 학생 화면 위쪽 '내 반' 칩과 헤더에
   열자마자 새 이름이 떠야 합니다. 그래서 화면을 열 때마다 서버의
   class_name을 다시 받아 저장해 둔 이름을 덮어씁니다. */
function applyClassInfos(infos) {
  const st = store.student;
  if (!st || !infos) return false;
  const sameInfo = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
  let changed = false;
  const list = studentEntries().map((e) => {
    const info = infos[e.code];
    if (!info || sameInfo(e.info, info)) return { code: e.code, name: e.name, info: e.info || null };
    changed = true;
    return { code: e.code, name: e.name, info };
  });
  const mine = infos[st.code];
  if (mine && !sameInfo(st.info, mine)) {
    changed = true;
    store.student = Object.assign({}, st, { info: mine });
    localStorage.setItem(SKEY, JSON.stringify(store.student));
  }
  if (changed) {
    saveStudentEntries(list);
    repaintTopbar();
  }
  return changed;
}

/* 지금 화면의 탭 이름 — 상단바를 다시 그릴 때 강조 표시가 그대로 남도록 */
function activeTabKey() {
  const { parts } = parseHash();
  const sub = parts[1] || '';
  if (parts[0] === 'teacher') {
    if (sub === 'catalog' || sub === 'book') return 'catalog';
    if (sub === 'quizzes' || sub === 'quiz') return 'quizzes';
    if (sub === 'anthology') return 'anthology';
    return 'classes';
  }
  if (sub === 'catalog') return 'catalog';
  if (sub === 'quizzes' || sub === 'quiz') return 'quizzes';
  if (sub === 'anthology') return 'anthology';
  return 'home';
}

/* 상단바와 '내 반' 칩만 다시 그립니다. (보고 있던 화면 본문은 건드리지 않음) */
function repaintTopbar() {
  if (!$('#topbar') || !currentRole()) return;
  renderTopbar(activeTabKey());
}

/* 연결된 반들의 최신 반 이름을 서버에서 받아 반영합니다.
   여러 번 불려도 진행 중인 요청 하나로 합칩니다. */
let classSyncPromise = null;
function refreshClassNames(skipCodes) {
  const st = store.student;
  if (!st) return Promise.resolve(false);
  if (classSyncPromise) return classSyncPromise;
  const skip = skipCodes || [];
  const targets = studentEntries().filter((e) => skip.indexOf(e.code) < 0);
  if (!targets.length) return Promise.resolve(false);
  classSyncPromise = Promise.all(targets.map(async (e) => {
    try {
      return { code: e.code, info: await rpc('student_join', { p_code: e.code, p_name: e.name }) };
    } catch (err) { return null; }   // 나간 반·없는 코드는 조용히 넘어갑니다
  })).then((res) => {
    if (!store.student) return false;
    const infos = {};
    res.forEach((r) => { if (r && r.info) infos[r.code] = r.info; });
    const changed = applyClassInfos(infos);
    let added = false;
    let dropped = false;
    Object.keys(infos).forEach((code) => {
      const inf = infos[code];
      if (inf && inf.pending) {
        /* 승인 대기로 돌아온 반은 연결 목록에서 뺍니다 (오래된 반 칩이 매번 대기 신청을 만들지 않게) */
        dropPendingClass(store.student && store.student.name, inf, code);
        dropped = true;
      } else if (mergeLinkedClasses(inf)) added = true;
    });
    if (dropped) repaintTopbar();
    return changed || added || dropped;
  }).catch(() => false).then((v) => { classSyncPromise = null; return v; });
  return classSyncPromise;
}

/* 앱을 다시 켤 때(백그라운드 → 앞으로)도 반 이름을 서버에서 새로 받아 옵니다.
   선생님이 수업 중에 반 이름을 바꿔도, 학생이 앱을 켜 둔 채였다가 다시 열면
   예전 이름이 남지 않게 하는 것이 목적입니다. */
let lastResumeSync = 0;
function syncClassNamesOnResume() {
  if (!store.student || currentRole() !== 'student') return;
  const now = Date.now();
  if (now - lastResumeSync < 20000) return;   // 잦은 focus·visibility 이벤트는 한 번으로 합칩니다
  lastResumeSync = now;
  const before = (store.student.info && store.student.info.class_name) || '';
  refreshClassNames().then((changed) => {
    if (!changed || !store.student) return;
    const after = (store.student.info && store.student.info.class_name) || '';
    const { parts } = parseHash();
    const onHome = parts.length === 1 && parts[0] === 'student';
    /* 홈은 제목·안내 문구에 반 이름을 직접 그리므로 통째로 다시 그립니다.
       (글쓰기 창이나 확인 창이 열려 있으면 입력 내용을 잃지 않도록 상단바만) */
    if (onHome && before !== after && !$('.backdrop') && !$('.fsw')) render();
    else repaintTopbar();
  }).catch(() => {});
}

/* 새로 들어올 때: 다른 아이 이름이면 앞사람이 연결해 둔 반을 지웁니다.
   (한 기기를 여러 아이가 쓰는 경우 다른 아이 반이 보이지 않게) */
function loginStudent(code, name, info) {
  const samePerson = studentEntries().some((e) => e.name === name);
  if (!samePerson) saveStudentEntries([]);
  saveStudent({ code, name, info });
  mergeLinkedClasses(info);
}
/* 같은 사람(person_key)으로 이어진 다른 반을 '내 반' 연결 목록에 합칩니다. (2026-12-23)
   student_join 이 돌려주는 linked_classes 로, 다른 기기·다시 로그인해도
   함께 듣는 반 칩(예: 6학년 + 사기꾼)이 그대로 보입니다. */
function mergeLinkedClasses(info) {
  const lc = info && Array.isArray(info.linked_classes) ? info.linked_classes : null;
  if (!lc || !lc.length) return false;
  const list = studentEntries();
  let changed = false;
  lc.forEach((x) => {
    const code = String((x && x.code) || '').trim().toUpperCase();
    const name = String((x && x.name) || '').trim();
    if (!code || !name) return;
    if (list.some((e) => e.code === code)) return;
    list.push({ code, name, info: { class_name: (x && x.class_name) || '', teacher_name: (x && x.teacher_name) || '' } });
    changed = true;
  });
  if (changed) saveStudentEntries(list);
  return changed;
}
/* 반이 '승인 대기 / 승인 취소' 상태가 됐을 때 — 그 반만 연결 목록에서 뺍니다. (2026-12-23)
   · 지금 쓰는 반이면: 연결해 둔 다른 반이 있으면 그 반으로 돌아갑니다 (returns true).
   · 지금 쓰지 않는 반이면: 그 반만 목록에서 빼고 지금 반은 그대로 (returns false).
   예전에는 saveStudent(null) 로 '내 반' 연결 목록 전체를 지워서,
   '＋ 다른 반 연결'로 이어 둔 반까지 모두 사라졌습니다.
   code 를 안 주면 지금 쓰는 반 기준. */
function dropPendingClass(name, info, code) {
  const cur = store.student;
  if (!cur) return false;
  const target = String(code || cur.code || '').trim().toUpperCase();
  const isActive = target === String(cur.code || '').trim().toUpperCase();
  const before = studentEntries();
  const rest = before.filter((e) => String(e.code || '').trim().toUpperCase() !== target);
  if (!isActive) {
    if (rest.length !== before.length) saveStudentEntries(rest);
    return false;
  }
  const who = cur.name || name || '';
  if (rest.length) {
    saveStudentEntries(rest);
    const back = rest[0];
    saveStudent({ code: back.code, name: back.name, info: back.info });
    setTimeout(() => studentPendingNotice(who, info), 120);
    return true;
  }
  saveStudent(null);
  setTimeout(() => studentPendingNotice(who, info), 120);
  return false;
}
/* 도서 목록 캐시는 선생님마다 따로 — 다른 선생님 계정으로 바꾸면 앞사람 목록이 보이지 않게 */
function catKey() {
  const t = store.teacher;
  return 'ijiin.catalog.v5.' + ((t && (t.id || t.name)) || 'none');
}
function clearCatalogCache() {
  store.catalog = null;
  try {
    Object.keys(sessionStorage).forEach((k) => {
      if (k.indexOf('ijiin.catalog.') === 0) sessionStorage.removeItem(k);
    });
  } catch (e) {}
}
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function nl2br(s) { return esc(s).replace(/\n/g, '<br>'); }

/* Supabase Storage는 물체 이름(key)에 한글·공백 같은 비ASCII 글자를 받지 않습니다
   (`Invalid key: .../사기꾼클럽.png`). 그래서 파일 이름에서 확장자만 떼어 내고
   본문은 영문·숫자·하이픈·밑줄만 남기며, 남는 글자가 없으면 fallback(photo·file)과
   시각·난수로 채웁니다. key에는 이 값만 쓰고, 원래 이름은 화면 표시용으로만 씁니다. */
const SAFE_EXT = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/heic': 'heic', 'image/heif': 'heif', 'image/svg+xml': 'svg', 'application/pdf': 'pdf',
};
function safeStorageName(name, opts) {
  const o = opts || {};
  const raw = String(name || '');
  const dot = raw.lastIndexOf('.');
  let ext = dot > 0 ? raw.slice(dot + 1).toLowerCase() : '';
  if (!/^[a-z0-9]{1,8}$/.test(ext)) ext = SAFE_EXT[String(o.type || '').toLowerCase()] || '';
  let base = (dot > 0 ? raw.slice(0, dot) : raw)
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(-40);
  if (!base) base = o.fallback || 'file';
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${base}-${stamp}-${rand}${ext ? '.' + ext : ''}`;
}
/* 수업 자료 주소가 이미지 파일인지 — 확장자로 판단(주소 뒤 ?쿼리·#해시는 뺀다).
   Supabase 스토리지에 올린 파일(/storage/v1/object/public/materials/…png)도 포함된다. */
function isImageUrl(u) {
  const s = String(u || '').trim();
  if (!/^https?:\/\//i.test(s)) return false;
  const path = s.split('#')[0].split('?')[0];
  return /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i.test(path);
}
/* 삼성 인터넷(SamsungBrowser) 29 이상은 <input type="file" accept="image/*" multiple>에서
   갤러리로 사진을 고르면 입력칸이 멈춰(change 가 오지 않아) 사진이 붙지 않는 버그가 있습니다.
   (2025년 10월 삼성 인터넷 29부터 알려진 버그 · 탭을 완전히 닫아야 풀림)
   그래서 삼성 인터넷에서는 multiple 을 빼고 한 장씩 고르게 합니다 — 한 장씩 여러 번
   골라도 newFiles 에 차례로 쌓여 결과는 같습니다. */
function multiFilePickAllowed() {
  return !/SamsungBrowser\//i.test(navigator.userAgent || '');
}
function fmtDate(d) {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, dd] = s.split('-');
  if (!y || !m || !dd) return s;
  return `${Number(y)}.${Number(m)}.${Number(dd)}`;
}
/* 공지 올린 시각 — 기기 시간대(한국)로 날짜와 시:분까지 */
function fmtNoticeWhen(d) {
  if (!d) return '';
  const t = new Date(d);
  if (isNaN(t.getTime())) return fmtDate(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}.${t.getMonth() + 1}.${t.getDate()} ${p(t.getHours())}:${p(t.getMinutes())}`;
}
function fmtLong(d) {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, dd] = s.split('-');
  return `${y}년 ${Number(m)}월 ${Number(dd)}일`;
}
function todayISO() {
  const n = new Date();
  const off = n.getTimezoneOffset() * 60000;
  return new Date(n - off).toISOString().slice(0, 10);
}

/* ============================================================
   📅 공지 회차 · 모임 날짜 (2026-12-17 지영님 요청)
   ------------------------------------------------------------
   공지에 '모임 날짜(event_date)'를 넣어 두면, 한국 시간 오늘 기준으로
   아직 지나지 않은 **가장 가까운 회차 공지**가 맨 위에 뜨고,
   지난 회차는 '지난 공지'로 내려가며, 아직 오지 않은 회차는 숨습니다.
   (예: 1/5 모임이 지나면 1/6부터 1/19 2회차 공지가 맨 위)
   날짜가 없는 일반 공지는 예전처럼 마지막에 쓴 1건이 보입니다.
   ============================================================ */
const NOTICE_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
/* 한국 시간 오늘 'YYYY-MM-DD' — 기기 시간대와 상관없이 한국 날짜로 셉니다. */
function todayKST() {
  try {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
  } catch (e) {
    return todayISO();
  }
}
/* 'YYYY-MM-DD' 에 며칠을 더한 날짜 */
function addDaysISO(iso, days) {
  const s = String(iso || '').slice(0, 10);
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}
/* 모임 날짜 — '2027. 1. 19 (화)' */
function fmtEventDate(d, withWeekday) {
  const s = String(d || '').slice(0, 10);
  const [y, m, dd] = s.split('-');
  if (!y || !m || !dd) return s;
  const t = new Date(`${y}-${m}-${dd}T00:00:00`);
  const w = withWeekday && !isNaN(t.getTime()) ? ` (${NOTICE_WEEKDAYS[t.getDay()]})` : '';
  return `${y}. ${Number(m)}. ${Number(dd)}${w}`;
}
function noticeEventDate(n) {
  return String((n && n.event_date) || '').slice(0, 10);
}
/* 공지 목록을 화면 순서로 정리합니다.
   · 회차 번호: 저장된 round_no 가 있으면 그것, 없으면 날짜 순서로 자동
   · state: current(맨 위에 뜨는 회차) / upcoming(아직 안 온 회차)
            / past(지난 회차) / general(날짜 없는 일반 공지)
   · forStudent 면 아직 오지 않은 회차는 빼고 돌려줍니다(서버도 같은 기준).
   · 정렬: 📌 고정 → 이번 회차 → 다가오는(가까운 순) → 일반(최신 순) → 지난 회차(최근 순)
     (교사 화면에서도 지금 맨 위에 뜨는 회차가 맨 위, 지나간 회차는 맨 아래로 갑니다 — 2026-12-17 지영님 요청) */
function arrangeNotices(list, opts) {
  const forStudent = !!(opts && opts.forStudent);
  const today = todayKST();
  const rows = (list || []).map((n) => Object.assign({}, n, { _d: noticeEventDate(n) }));
  const dated = rows.filter((r) => r._d)
    .sort((a, b) => a._d.localeCompare(b._d) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  /* 회차 번호: 선생님이 회차를 직접 넣은 공지가 하나라도 있으면 그 번호를 쓰고,
     번호 없이 날짜만 넣은 공지는 번호를 지어내지 않습니다(번호가 엇갈리지 않게).
     회차를 아예 안 넣은 반은 날짜 순서로 1·2·3… 을 붙입니다. */
  const anyRound = dated.some((r) => Number(r.round_no) > 0);
  dated.forEach((r, i) => {
    r._round = Number(r.round_no) > 0 ? Number(r.round_no) : (anyRound ? 0 : i + 1);
  });
  rows.forEach((r) => { if (!r._d) r._round = 0; });
  const upcoming = dated.filter((r) => r._d >= today);
  const cur = upcoming.length ? upcoming[0] : (dated.length ? dated[dated.length - 1] : null);
  const cut = cur ? cur._d : today;
  rows.forEach((r) => {
    if (!r._d) r._state = 'general';
    else if (cur && String(r.id) === String(cur.id)) r._state = 'current';
    else if (r._d <= cut) r._state = 'past';
    else r._state = 'upcoming';
  });
  const shown = forStudent ? rows.filter((r) => r._state !== 'upcoming') : rows;
  const rank = (s) => (s === 'current' ? 0 : s === 'upcoming' ? 1 : s === 'general' ? 2 : 3);
  shown.sort((a, b) => {
    const pa = a.pinned ? 0 : 1, pb = b.pinned ? 0 : 1;
    if (pa !== pb) return pa - pb;
    const ra = rank(a._state), rb = rank(b._state);
    if (ra !== rb) return ra - rb;
    if (a._state === 'past' && a._d !== b._d) return b._d.localeCompare(a._d);
    if (a._state === 'upcoming' && a._d !== b._d) return a._d.localeCompare(b._d);
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  });
  return shown;
}
/* ============================================================
   📅 반별 수업 일정 · 수업예정도서 (2026-12-18 지영님 요청)
   ------------------------------------------------------------
   class_books 의 session_dates 는 [{date:'2026-12-21', kind:'수업'}, …] 모양입니다.
   date 는 'YYYY-MM-DD'(정확한 날) 또는 'YYYY-MM'(그 달에 수업) 둘 다 받습니다.
   오늘(한국 시간) 기준으로
     시작일 > 오늘           → 📅 예정
     시작일 ≤ 오늘 ≤ 종료일 → 📖 진행중
     종료일 < 오늘           → (배지 없음 · 지난 책)
   달만 적은 날짜는 그 달 1일~마지막 날로 셉니다.
   ============================================================ */
function cbSchedDates(cb) {
  const arr = (cb && Array.isArray(cb.session_dates)) ? cb.session_dates : [];
  const out = [];
  arr.forEach((e) => {
    const d = String((e && e.date) || '').trim();
    if (!/^\d{4}-\d{2}(-\d{2})?$/.test(d)) return;
    out.push({ date: d, kind: e && e.kind === '글쓰기' ? '글쓰기' : '수업' });
  });
  out.sort((a, b) => a.date.localeCompare(b.date)
    || (a.kind === '글쓰기' ? 1 : 0) - (b.kind === '글쓰기' ? 1 : 0));
  return out;
}
function cbRangeOfDate(iso) {
  const s = String(iso || '');
  if (/^\d{4}-\d{2}$/.test(s)) {
    const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7));
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return [s + '-01', `${s}-${String(last).padStart(2, '0')}`];
  }
  return [s, s];
}
/* 이 책의 수업 기간 — session_dates 가 있으면 그 첫날~마지막 날,
   없으면 예전처럼 읽은 날짜(read_on)·마지막 수업일(end_on) 하나로 셉니다. */
function cbPeriod(cb) {
  const dates = cbSchedDates(cb);
  let start = '', end = '';
  dates.forEach((e) => {
    const [st, en] = cbRangeOfDate(e.date);
    if (!start || st < start) start = st;
    if (!end || en > end) end = en;
  });
  const ro = String((cb && cb.read_on) || '').slice(0, 10);
  const eo = String((cb && cb.end_on) || '').slice(0, 10);
  if (!start) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(ro)) { start = ro; end = (/^\d{4}-\d{2}-\d{2}$/.test(eo) && eo > ro) ? eo : ro; }
    else if (/^\d{4}-\d{2}-\d{2}$/.test(eo)) { start = eo; end = eo; }
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(eo) && eo > end) {
    end = eo;
  }
  return { start, end, dates };
}
function cbStateOf(cb) {
  const p = cbPeriod(cb);
  if (!p.start) return '';
  const today = todayKST();
  if (today < p.start) return '예정';
  if (today <= p.end) return '진행중';
  return '완료';
}
function cbStateBadgeHTML(cb) {
  const st = cbStateOf(cb);
  if (st === '예정') return '<span class="tag sched up">📅 예정</span>';
  if (st === '진행중') return '<span class="tag sched now">📖 진행중</span>';
  return '';
}
function cbCountText(cb) {
  const lc = (cb && cb.lesson_count != null && cb.lesson_count !== '') ? Number(cb.lesson_count) : null;
  const wc = (cb && cb.writing_count != null && cb.writing_count !== '') ? Number(cb.writing_count) : null;
  if (lc == null && wc == null) return '';
  const l = lc || 0, w = wc || 0;
  if (!l && !w) return '';
  const parts = [];
  if (l) parts.push(`${l}회 수업`);
  if (w) parts.push(`${w}회 글쓰기`);
  return parts.join(' · ');
}
function cbDateLabel(iso, kind) {
  const d = String(iso || '');
  let label = d;
  if (/^\d{4}-\d{2}$/.test(d)) label = `${d.slice(0, 4)}.${d.slice(5, 7)}`;
  else if (/^\d{4}-\d{2}-\d{2}$/.test(d)) label = `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  return kind === '글쓰기' ? `${label} 글쓰기` : label;
}
/* 수업 날짜들 — 카드에서는 날짜가 너무 많으면 앞·뒤만 보여 줍니다(상세에서는 전부) */
function cbDatesText(cb, full) {
  const seen = new Set();
  const parts = [];
  cbSchedDates(cb).forEach((e) => {
    const key = e.date + '|' + e.kind;
    if (seen.has(key)) return;
    seen.add(key);
    parts.push(cbDateLabel(e.date, e.kind));
  });
  if (!parts.length) return '';
  if (!full && parts.length > 6) return `${parts[0]} · ${parts[1]} … ${parts[parts.length - 1]} (${parts.length}개 날짜)`;
  return parts.join(' · ');
}
/* 카드·상세에 붙는 한 덩어리 — 배지(예정/진행중) + 횟수 + 날짜 */
function cbSchedHTML(cb, opts) {
  const o = opts || {};
  /* noBadge: 이전 반에서 읽은 책처럼 지금 반 상태(진행중·예정) 배지를 빼고 횟수·날짜만 보여 줄 때 (v133) */
  const badge = o.noBadge ? '' : cbStateBadgeHTML(cb);
  const cnt = cbCountText(cb);
  const dtxt = cbDatesText(cb, !!o.full);
  const cls = `cb-sched${o.full ? ' full' : ''}${o.cls ? ' ' + o.cls : ''}`;
  if (!badge && !cnt && !dtxt) {
    const hasDate = !!cbPeriod(cb).start;
    if (!hasDate && !String((cb && cb.read_on) || '').trim()) return `<span class="${cls}"><span class="tag sched tbd">🗓️ 날짜 미정</span></span>`;
    return '';
  }
  return `<span class="${cls}">
    ${(badge || cnt) ? `<span class="cb-sched-top">${badge}${cnt ? `<span class="cb-cnt">${esc(cnt)}</span>` : ''}</span>` : ''}
    ${dtxt ? `<span class="cb-dates">${esc(dtxt)}</span>` : ''}
  </span>`;
}
/* 반 책 목록 기본 차례 — 진행중 → 예정(다가오는 날 가까운 순) → 지난 책(최근에 마친 순) → 날짜 미정(내 순서대로) */
function cbClassOrderCmp(a, b) {
  const rank = (x) => {
    const st = cbStateOf(x);
    if (st === '진행중') return 0;
    if (st === '예정') return 1;
    if (st === '완료') return 2;
    return 3;
  };
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  const pa = cbPeriod(a), pb = cbPeriod(b);
  if (ra === 0 || ra === 1) {
    return String(pa.start).localeCompare(String(pb.start))
      || String(a.title || '').localeCompare(String(b.title || ''), 'ko');
  }
  if (ra === 2) {
    return String(pb.end).localeCompare(String(pa.end))
      || String(a.title || '').localeCompare(String(b.title || ''), 'ko');
  }
  const sa = Number(a.seq) || 0, sb = Number(b.seq) || 0;
  if (sa !== sb) return sa - sb;
  return String(a.title || '').localeCompare(String(b.title || ''), 'ko');
}
function el(html) {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild;
}
function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
function debounce(fn, ms) {
  let t; return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); };
}
function toast(msg, kind) {
  const root = $('#toast-root');
  const t = el(`<div class="toast ${kind === 'err' ? 'err' : ''}">${esc(msg)}</div>`);
  root.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; }, 2400);
  setTimeout(() => t.remove(), 2800);
}
function busy(btn, on) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; btn.textContent = '잠시만요…'; }
  else { btn.disabled = false; if (btn.dataset.label) btn.textContent = btn.dataset.label; }
}
async function copyText(text, okMsg) {
  const okTxt = okMsg || '복사했어요';
  try {
    await navigator.clipboard.writeText(text);
    toast(okTxt);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    ta.remove();
    toast(ok ? okTxt : '복사가 안 됐어요. 길게 눌러 복사해 주세요.', ok ? undefined : 'err');
  }
}
/* ---------- 모달 — 안드로이드 뒤로가기 · Esc 로 닫기 (v125) ----------
   모달을 열 때 주소는 그대로 두고 기록을 하나 쌓아(history.pushState),
   폰의 뒤로가기를 누르면 페이지가 바뀌지 않고 맨 위에 열린 모달만 닫힙니다.
   닫기 버튼·배경 클릭·Esc 로 닫을 때는 쌓아 둔 기록을 조용히 되돌립니다.
   (화면을 옮기는 중이면 history.state 가 이미 바뀌어 있어 건너뜁니다) */
const modalStack = [];
let modalSeq = 0;
const MODAL_HIST_KEY = 'inbookModal';

function modal(html, opts) {
  const root = $('#modal-root');
  const cls = opts && opts.sheetClass ? ` ${opts.sheetClass}` : '';
  const wrap = el(`<div class="backdrop"><div class="sheet${cls}">${html}</div></div>`);
  root.appendChild(wrap);
  const id = ++modalSeq;
  let closed = false;
  const entry = {
    id,
    wrap,
    pushed: false,
    close(fromPop) {
      if (closed) return;
      closed = true;
      wrap.remove();
      const i = modalStack.indexOf(entry);
      if (i >= 0) modalStack.splice(i, 1);
      if (!fromPop && entry.pushed) {
        entry.pushed = false;
        setTimeout(() => {
          try {
            if (history.state && history.state[MODAL_HIST_KEY] === id) history.back();
          } catch (e) { /* 무시 */ }
        }, 0);
      }
      if (opts && typeof opts.onClose === 'function') {
        try { opts.onClose(); } catch (e) { /* 무시 */ }
      }
    },
  };
  try {
    history.pushState(Object.assign({}, history.state || {}, { [MODAL_HIST_KEY]: id }), '');
    entry.pushed = true;
  } catch (e) { entry.pushed = false; }
  modalStack.push(entry);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) entry.close(); });
  $$('[data-close]', wrap).forEach((b) => b.addEventListener('click', () => entry.close()));
  if (opts && opts.onMount) opts.onMount(wrap, () => entry.close());
  return { close: () => entry.close(), wrap };
}

/* 뒤로가기 — 지금 기록 상태보다 나중에 연 모달을 차례로 닫습니다. */
window.addEventListener('popstate', () => {
  const stId = (history.state && history.state[MODAL_HIST_KEY]) || 0;
  while (modalStack.length && modalStack[modalStack.length - 1].id > stId) {
    modalStack[modalStack.length - 1].close(true);
  }
});

/* 데스크톱 Esc — 맨 위 모달을 닫습니다. (전체화면 글쓰기가 열려 있으면 그쪽이 먼저 닫힘) */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !modalStack.length) return;
  if (document.querySelector('.fsw')) return;
  e.preventDefault();
  modalStack[modalStack.length - 1].close();
}, true);

/* 화면(주소)이 바뀔 때 — 남아 있는 모달을 기록은 건드리지 않고 안전하게 정리 */
function closeAllModalsNoHistory() {
  while (modalStack.length) modalStack[modalStack.length - 1].close(true);
}

/* 앱 안 확인 창 — window.confirm 은 삼성 인터넷·인앱 브라우저에서 막힐 수 있어
   모든 확인(삭제·거절·종료)을 이 모달로 통일했습니다. (v125)
   사용: if (!(await modalConfirm('제목', '내용', '지우기', true))) return; */
function modalConfirm(title, body, okText, danger) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (val) => { if (!done) { done = true; resolve(val); } };
    const m = modal(`
      <h2 style="margin-bottom:6px">${esc(title || '확인')}</h2>
      ${body ? `<p class="small muted" style="margin:0 0 16px;white-space:pre-line">${esc(body)}</p>` : ''}
      <div class="row" style="justify-content:flex-end;gap:8px">
        <button type="button" class="btn ghost" data-close>취소</button>
        <button type="button" class="btn ${danger ? 'danger' : 'primary'}" id="mc-ok" type="button">${esc(okText || '확인')}</button>
      </div>`, {
      sheetClass: 'sheet-confirm',
      onClose: () => fin(false),
    });
    const ok = $('#mc-ok', m.wrap);
    if (ok) ok.addEventListener('click', () => { fin(true); m.close(); });
  });
}

/* ---------- 글쓰기 칸: 쓴 만큼 늘어나기 ----------
   짧은 글은 기본 높이 그대로, 길게 쓰면 화면을 너무 넘지 않는 선까지 늘어나
   스크롤 없이 앞뒤를 함께 보며 쓸 수 있게 합니다. */
function growTextarea(ta, maxPx) {
  if (!ta) return;
  const fit = () => {
    if (!ta.offsetParent) return;            /* 숨어 있는 칸은 건드리지 않음 */
    const base = ta.dataset.baseH ? Number(ta.dataset.baseH) : ta.offsetHeight;
    if (!ta.dataset.baseH) ta.dataset.baseH = String(base || 0);
    const max = maxPx || Math.round((window.innerHeight || 800) * 0.55);
    ta.style.height = 'auto';
    const need = ta.scrollHeight + 2;
    ta.style.height = `${Math.min(Math.max(need, base), max)}px`;
    ta.style.overflowY = need > max ? 'auto' : 'hidden';
  };
  ta.addEventListener('input', fit);
  ta._grow = fit;
  fit();
}

/* ---------- 글쓰기 전체화면 (⛶) ----------
   폰 화면에서도 글 전체를 한눈에 보며 쓸 수 있게, 원래 입력칸과
   글자 하나하나 바로 맞춰지는 전체 화면 글쓰기 창을 엽니다. */
let fswOpen = null;
function openFullscreenWriter(ta, info) {
  if (!ta) return null;
  if (fswOpen) fswOpen.close();
  const opt = info || {};
  const root = el(`<div class="fsw" role="dialog" aria-modal="true" aria-label="전체화면 글쓰기">
    <div class="fsw-head">
      <div class="fsw-info">
        <div class="fsw-title">${esc(opt.title || '글쓰기')}</div>
        ${opt.sub ? `<div class="fsw-sub">${esc(opt.sub)}</div>` : ''}
      </div>
      <span class="fsw-count" aria-live="off"><b class="c1">공백 포함 0자</b><i class="c2">공백 제외 0자</i></span>
      <button type="button" class="btn primary fsw-close" data-fsw-close aria-label="전체화면 닫기">✓<span class="lbl"> 전체화면 닫기</span><span class="lbl-s"> 닫기</span></button>
    </div>
    <div class="fsw-body">
      <textarea spellcheck="false" placeholder="${esc(ta.getAttribute('placeholder') || '')}"></textarea>
    </div>
  </div>`);
  const fsTa = $('.fsw-body textarea', root);
  const count = $('.fsw-count', root);
  const paint = () => {
    const v = String(fsTa.value || '');
    const excl = v.replace(/\s/g, '').length;
    $('.c1', root).textContent = `공백 포함 ${v.length.toLocaleString('ko-KR')}자`;
    $('.c2', root).textContent = `공백 제외 ${excl.toLocaleString('ko-KR')}자`;
  };
  fsTa.value = ta.value;
  paint();
  fsTa.addEventListener('input', () => {
    ta.value = fsTa.value;                        /* 원래 칸과 바로 맞춤 */
    paint();
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });

  /* 폰 키보드가 올라오면 보이는 화면 높이에 맞춰 줄입니다(넘침·가림 방지). */
  const vv = window.visualViewport;
  const fitView = () => {
    if (!vv) return;
    root.style.top = `${Math.round(vv.offsetTop)}px`;
    root.style.height = `${Math.round(vv.height)}px`;
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };

  document.body.appendChild(root);
  document.body.classList.add('fsw-lock');
  if (vv) { vv.addEventListener('resize', fitView); vv.addEventListener('scroll', fitView); fitView(); }
  document.addEventListener('keydown', onKey, true);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (vv) { vv.removeEventListener('resize', fitView); vv.removeEventListener('scroll', fitView); }
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    document.body.classList.remove('fsw-lock');
    if (fswOpen && fswOpen.root === root) fswOpen = null;
    try {
      ta.focus();
      const n = ta.value.length;
      ta.setSelectionRange(n, n);
    } catch (e) { /* 포커스가 안 되는 곳이면 그냥 둡니다 */ }
  };
  $$('[data-fsw-close]', root).forEach((b) => b.addEventListener('click', close));

  try {
    const n = fsTa.value.length;
    fsTa.focus();
    fsTa.setSelectionRange(n, n);
  } catch (e) { /* 무시 */ }

  fswOpen = { root, close };
  return fswOpen;
}

/* ---------------- rpc ---------------- */
const RPC_TIMEOUT_MS = 8000;

async function rpc(fn, args, timeoutMs) {
  // 서버나 통신이 멈춰도 화면이 '불러오는 중…'에 갇히지 않게 8초에서 끊습니다.
  // (자료 백업처럼 한 번에 많이 받아 오는 일은 timeoutMs로 더 길게 줍니다.)
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('서버 응답이 늦어요. 다시 시도해 주세요.')), timeoutMs || RPC_TIMEOUT_MS);
  });
  try {
    const { data, error } = await Promise.race([sb.rpc(fn, args), timeout]);
    if (error) {
      const msg = (error.message || '').replace(/^.*?:\s*/, '') || '문제가 생겼어요.';
      /* 승인이 취소된 학생이 남아 있는 화면에서 서버가 막으면 — 그 반만 연결 목록에서 빼고
         다른 연결 반이 있으면 그 반으로 돌아갑니다 (2026-12-23: 목록 전체 지우지 않음). */
      if (msg.indexOf('승인을 기다리고') >= 0 && store.student) {
        const failedCode = String((args && args.p_code) || '').trim().toUpperCase();
        const activeCode = String(store.student.code || '').trim().toUpperCase();
        if (failedCode && failedCode !== activeCode) {
          /* 지금 쓰지 않는 반의 호출이 막히면 그 반만 목록에서 뺍니다 */
          dropPendingClass(store.student.name, null, failedCode);
          repaintTopbar();
        } else {
          const moved = dropPendingClass(store.student.name, null);
          if (moved) {
            if (location.hash === '#/student') setTimeout(() => render(), 0);
            else location.hash = '#/student';
          } else if (String(location.hash).indexOf('#/student') === 0) {
            location.hash = '#/student/login';
          }
        }
      }
      throw new Error(msg);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}
function targs(extra) {
  const t = store.teacher || {};
  return Object.assign({ p_name: t.name || '', p_code: t.code || '' }, extra || {});
}
function sargs(extra) {
  return Object.assign({ p_code: store.student.code, p_name: store.student.name }, extra || {});
}

/* ---------------- shell ---------------- */
function guardTeacher() {
  if (!store.teacher) { location.hash = '#/teacher/login'; return false; }
  /* 승인 전 선생님(예전에 저장된 로그인)은 앱 안으로 들어오지 못하게 합니다. */
  if (store.teacher.is_approved === false) {
    teacherPendingNotice(store.teacher.name || '');
    saveTeacher(null);
    return false;
  }
  return true;
}
function guardStudent() {
  if (!store.student) { location.hash = '#/student/login'; return false; }
  return true;
}
function clearTimers() {
  store.timers.forEach((t) => clearInterval(t));
  store.timers = [];
}

function currentRole() {
  const h = location.hash.replace(/^#/, '');
  if (h.indexOf('/student') === 0) return store.student ? 'student' : null;
  if (h.indexOf('/teacher') === 0) return store.teacher ? 'teacher' : null;
  if (store.teacher) return 'teacher';
  if (store.student) return 'student';
  return null;
}

function renderTopbar(active) {
  const bar = $('#topbar');
  const t = store.teacher;
  const s = store.student;
  const role = currentRole();
  const isTeacher = role === 'teacher';
  const isStudent = role === 'student';
  const nav = [];
  if (isTeacher) {
    nav.push(`<a href="#/teacher" class="${active === 'classes' ? 'on' : ''}">내 반</a>`);
    nav.push(`<a href="#/teacher/catalog" class="${active === 'catalog' ? 'on' : ''}">도서 목록</a>`);
    nav.push(`<a href="#/teacher/quizzes" class="${active === 'quizzes' ? 'on' : ''}">퀴즈</a>`);
    nav.push(`<a href="#/teacher/anthology" class="${active === 'anthology' ? 'on' : ''}">문집</a>`);
    nav.push(`<a href="#/teacher/study" class="${active === 'study' ? 'on' : ''}">💬 연구모임</a>`);
  } else if (isStudent) {
    nav.push(`<a href="#/student" class="${active === 'home' ? 'on' : ''}">우리 반</a>`);
    nav.push(`<a href="#/student/catalog" class="${active === 'catalog' ? 'on' : ''}">도서 목록</a>`);
    nav.push(`<a href="#/student/quizzes" class="${active === 'quizzes' ? 'on' : ''}">퀴즈</a>`);
    nav.push(`<a href="#/student/anthology" class="${active === 'anthology' ? 'on' : ''}">문집</a>`);
  }
  /* 링크 메뉴(.topnav)는 좁은 화면에서 접히지만, 이름과 로그아웃 버튼은
     `.top-actions`에 따로 두어 폰에서도 상단바 오른쪽에 늘 보이게 합니다. */
  const who = isTeacher
    ? `${esc(t.name)}<span class="who-sub"> 선생님</span>${isListAdmin() ? ` <span class="role-badge">${adminRoleLabel(t)}</span>` : ''}`
    : isStudent
      ? `${esc(s.name)}${s.info && s.info.class_name ? `<span class="who-sub"> · ${esc(classNick(s.info.class_name))}</span>` : ''}`
      : '';
  bar.innerHTML = `
    <div class="topbar-in">
      <a class="logo" href="#/"><span class="mark">북</span><span class="logo-txt">인문고전 북클럽</span></a>
      <nav class="topnav">${nav.join('')}</nav>
      <div class="top-actions">
        ${isTeacher
          ? `${alertToggleHTML('top')}<span class="who">${who}</span><button type="button" class="btn sm logout" data-logout="teacher">로그아웃</button>`
          : isStudent
            ? `<span class="who">${who}</span><button type="button" class="btn sm logout" data-logout="student">로그아웃</button>`
            : `<a href="#/teacher/login">선생님</a><a href="#/student/login">학생</a>`}
      </div>
    </div>`;
  renderClassBar();
  renderTabbar(active, role);
  syncSubmitWatch();
}

/* ---------- 로그아웃 ----------
   window.confirm은 삼성 인터넷·카카오톡 같은 인앱 브라우저에서 막히거나 잘 보이지
   않아서, 앱 자체 확인 창(modal)으로 한 번 더 묻고 나갑니다. */
function logoutTeacher() {
  stopSubmitWatch();
  alertWatch.cards = [];
  approvalState.popup = null;
  approvalState.teachers = [];
  renderAlertCards();
  clearCatalogCache(); saveTeacher(null); location.hash = '#/'; render();
}
function logoutStudent() {
  saveStudent(null); location.hash = '#/'; render();
}
function askLogout(kind) {
  const isTeacher = kind === 'teacher';
  const m = modal(`
    <h2 style="margin-bottom:4px">로그아웃할까요?</h2>
    <p class="small muted" style="margin:0 0 16px">${isTeacher
      ? '다시 들어오려면 이름과 선생님 코드를 넣으면 됩니다. 반·학생·아이들 글은 그대로 남아 있어요.'
      : '다시 들어오려면 반 코드와 이름을 넣으면 됩니다. 남긴 질문과 글은 그대로 남아 있어요.'}</p>
    <div class="row" style="justify-content:flex-end;gap:8px">
      <button type="button" class="btn ghost" data-close>취소</button>
      <button type="button" class="btn primary" id="ask-logout-ok">로그아웃</button>
    </div>`);
  $('#ask-logout-ok', m.wrap).addEventListener('click', () => {
    /* 선생님이 나가면 폰으로 오던 푸시도 이 기기에서 함께 끕니다
       (같은 폰에 다른 선생님이 로그인했는데 앞 선생님 알림이 오면 안 되니까요) */
    if (isTeacher && store.teacher) syncPushSubscription(false).catch(() => {});
    m.close();
    if (isTeacher) logoutTeacher(); else logoutStudent();
  });
}

/* 학생 화면 상단의 '내 반' 띠 — 연결된 반을 로그아웃 없이 오갑니다. */
function renderClassBar() {
  const top = $('#topbar');
  let bar = document.getElementById('classbar');
  const h = location.hash.replace(/^#/, '') || '/';
  const hide = h === '/' || h === '/student/login';
  const isStudent = currentRole() === 'student' && !!store.student && !hide;
  if (!isStudent) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'classbar';
    bar.className = 'classbar';
    top.parentNode.insertBefore(bar, top.nextSibling);
  }
  const entries = studentEntries();
  const active = store.student.code;
  bar.innerHTML = `
    <div class="classbar-in">
      <span class="cb-label">내 반</span>
      <div class="cb-chips">
        ${entries.map((e) => `
          <button type="button" class="cb-chip ${e.code === active ? 'on' : ''}" data-cb="${esc(e.code)}" title="${esc((e.info && e.info.class_name) || e.nick)}">
            ${e.code === active ? '<b>✓</b> ' : ''}${esc(e.nick)}
          </button>`).join('')}
        <button type="button" class="cb-chip add" id="cb-add">＋ 다른 반 연결</button>
      </div>
    </div>`;
  $$('[data-cb]', bar).forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.cb === active) return;
    switchStudentClass(b.dataset.cb);
  }));
  const add = $('#cb-add', bar);
  if (add) add.addEventListener('click', openLinkClass);
}

function switchStudentClass(code) {
  const e = studentEntries().find((x) => x.code === code);
  if (!e) return;
  saveStudent({ code: e.code, name: e.name, info: e.info });
  toast(`${e.nick} 반으로 바꿨어요`);
  if (location.hash === '#/student') render(); else location.hash = '#/student';
}

/* ＋ 다른 반 연결 — 반 코드와 그 반에서 쓰는 이름을 넣고 student_join으로 확인 */
function openLinkClass() {
  const st = store.student;
  if (!st) return;
  const entries = studentEntries();
  modal(`
    <h2 style="margin-bottom:4px">다른 반 연결</h2>
    <p class="small muted">선생님께 받은 <b>반 코드</b>를 넣으면 이 기기에서 두 반을 오가며 쓸 수 있어요. 로그아웃하지 않아도 됩니다.</p>
    <form id="lc-form" autocomplete="off">
      <label class="field"><span>반 코드</span>
        <input name="code" required maxlength="8" placeholder="예: ON022"
          style="text-transform:uppercase;letter-spacing:.18em;font-family:'Jua',sans-serif;font-size:20px;text-align:center">
      </label>
      <label class="field"><span>이 반에서 쓰는 내 이름</span>
        <input name="name" required value="${esc(st.name)}">
      </label>
      <p class="tiny muted" style="margin:-6px 0 12px">지금 쓰는 이름으로 채워 두었어요. 반마다 다르게 부른다면 고쳐 주세요.</p>
      ${entries.length ? `<p class="tiny muted" style="margin:-4px 0 12px">연결된 반: ${entries.map((e) => esc(e.nick)).join(' · ')}</p>` : ''}
      <div class="row" style="justify-content:flex-end">
        <button class="btn ghost" type="button" data-close>취소</button>
        <button class="btn primary" type="submit">연결하고 이 반으로 가기</button>
      </div>
    </form>`, {
    onMount(wrap, close) {
      const f = $('#lc-form', wrap);
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = f.code.value.trim().toUpperCase();
        const name = f.name.value.trim();
        if (!code) { toast('반 코드를 넣어 주세요.', 'err'); f.code.focus(); return; }
        if (!name) { toast('이름을 넣어 주세요.', 'err'); f.name.focus(); return; }
        const btn = f.querySelector('button[type=submit]');
        busy(btn, true);
        try {
          const info = await rpc('student_join', { p_code: code, p_name: name });
          /* 아직 승인 전인 반은 연결 목록에 넣지 않고 대기 안내만 보여 줍니다. (2026-12-23)
             (넣으면 홈에서 승인 대기 → 예전에는 연결해 둔 반 목록 전체가 지워졌습니다) */
          if (info && info.pending) { close(); studentPendingNotice(name, info); busy(btn, false); return; }
          const already = studentEntries().some((x) => x.code === code);
          saveStudent({ code, name, info });
          mergeLinkedClasses(info);
          close();
          toast(already
            ? `${classNick(info.class_name)} 반으로 바꿨어요`
            : `${classNick(info.class_name)} 반을 연결했어요`);
          if (location.hash === '#/student') render(); else location.hash = '#/student';
        } catch (err) { toast(err.message, 'err'); busy(btn, false); }
      });
    }
  });
}

function renderTabbar(active, role) {
  const bar = $('#tabbar');
  role = role || currentRole();
  if (!role) { bar.hidden = true; return; }
  bar.hidden = false;
  const items = role === 'teacher' ? [
    ['#/teacher', '🏠', '내 반', 'classes'],
    ['#/teacher/catalog', '📚', '도서', 'catalog'],
    ['#/teacher/quizzes', '⚡', '퀴즈', 'quizzes'],
    ['#/teacher/anthology', '📖', '문집', 'anthology'],
    ['#/teacher/study', '💬', '연구모임', 'study'],
  ] : [
    ['#/student', '🏠', '우리 반', 'home'],
    ['#/student/catalog', '📚', '도서', 'catalog'],
    ['#/student/quizzes', '⚡', '퀴즈', 'quizzes'],
    ['#/student/anthology', '📖', '문집', 'anthology'],
  ];
  bar.innerHTML = items.map(([href, ico, label, key]) =>
    `<a href="${href}" class="${active === key ? 'on' : ''}"><b>${ico}</b>${label}</a>`).join('');
}

/* ============================================================
   🔔 제출 알림 — 수업 중 아이가 질문·글쓰기를 올리면 반 교사에게 바로
   ------------------
   · 교사가 로그인해 있는 동안 7초마다 내 반들의 글 수(class_list)를 가볍게 확인하고,
     수가 늘어난 반만 class_writings 로 최신 글을 받아 '새 글'을 골라 알립니다.
     (DB는 그대로 두고 이미 있는 RPC 만 씁니다.)
   · 화면 위쪽에 팝업 카드가 뜨고(브라우저 알림 권한이 없어도 뜹니다),
     브라우저 알림을 켜 두면 다른 창·탭을 보고 있을 때도 함께 뜹니다.
   · 상단바·내 반·반 화면의 '이 기기 알림' 단추로 켜고 끕니다.
     → 이 기기(브라우저)의 localStorage 와 이 기기의 푸시 구독(endpoint) 하나만 바꿉니다.
       폰·패드·컴퓨터는 각각 따로 켜고 꺼요 (한 기기에서 꺼도 다른 기기 알림은 그대로).
   ============================================================ */
const ALERT_KEY = 'ijiin.submitAlert';   // 이 기기에만 저장 — '0' 이면 꺼짐 · 그 밖에는 켜짐(기본)
const ALERT_POLL_MS = 7000;              // 7초마다 새 글 확인
const ALERT_ADMIN_MS = 45000;            // 운영진 승인 대기 확인(teacher_admin_list)은 45초에 한 번만 (v125)
const ALERT_MAX_CARDS = 12;              // 한꺼번에 쌓일 때 화면에 남길 카드 수

const alertWatch = {
  timer: null,
  worker: null,
  running: false,
  busy: false,
  startedAt: 0,
  lastPoll: 0,
  lastAdminCheck: 0,   // 마지막 teacher_admin_list 확인 시각
  expanded: false,     // 제출 알림 2건 이상을 펼쳐 보는 중인지 (v125)
  counts: {},   // class_id → 마지막으로 본 글 수
  names: {},    // class_id → 반 이름
  seen: {},     // 이미 알린 writing id
  pushSynced: false,   // 이번 화면에서 푸시 구독을 서버와 한 번 맞췄는지
  pushOk: false,       // 이 기기의 웹 푸시 구독이 서버에 저장돼 있는지
  cards: [],    // 지금 떠 있는 알림 카드(최신이 앞)
  approvals: { teachers: {}, students: {} },   // 이미 알린 승인 대기 교사 id · 반별 학생 건수
};

/* 🔔 승인 대기 — 교사(대표 선생님만)와 반별 학생 중 승인을 기다리는 건수 */
const approvalState = {
  teachers: [],   // 승인 대기 선생님 목록 (teacher_admin_list 중 is_approved=false)
  popup: null,    // 상단에 떠 있는 승인 대기 팝업(닫거나 처리하면 지움)
};

/* 이 기기의 브라우저 알림 권한: 'granted' | 'denied' | 'default' | 'unsupported' */
function alertPerm() {
  if (!('Notification' in window)) return 'unsupported';
  try { return Notification.permission || 'default'; } catch (e) { return 'unsupported'; }
}

function alertEnabled() {
  try { return localStorage.getItem(ALERT_KEY) !== '0'; } catch (e) { return true; }
}
function alertMs(v) {
  const t = new Date(String(v || '')).getTime();
  return isNaN(t) ? 0 : t;
}
function alertClock(ms) {
  const d = new Date(ms || Date.now());
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function alertPreview(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > 90 ? `${s.slice(0, 90)}…` : s;
}

/* ---- 켜고 끄는 단추 (상단바 · 내 반 · 반 화면) ----
   이 기기(브라우저)에만 저장하는 알림이라 글자에 '이 기기'를 붙입니다.
   폰에서 꺼도 패드·컴퓨터 알림은 그대로라는 걸 누르기 전에 알 수 있게. */
function alertToggleLabel(on) { return `이 기기 알림 ${on ? '켜짐' : '꺼짐'}`; }
function alertToggleTitle(on) {
  return on
    ? '이 기기에서만 알림이 켜져 있어요. 눌러서 끕니다. (폰·패드·컴퓨터 각각 따로 설정)'
    : '이 기기 알림이 꺼져 있어요. 눌러서 켭니다. (폰·패드·컴퓨터 각각 따로 설정)';
}
function alertToggleInner(on) {
  return `<span class="at-sw" aria-hidden="true"></span><span class="at-ico">${on ? '🔔' : '🔕'}</span><span class="atlabel">${alertToggleLabel(on)}</span>`;
}
function alertToggleHTML(extra) {
  const on = alertEnabled();
  return `<button type="button" class="btn sm alert-toggle ${on ? 'on' : 'off'}${extra ? ` ${extra}` : ''}" data-alert-toggle
    role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${alertToggleLabel(on)}"
    title="${alertToggleTitle(on)}">${alertToggleInner(on)}</button>`;
}
function paintAlertToggles() {
  const on = alertEnabled();
  const perm = alertPerm();
  $$('[data-alert-toggle]').forEach((b) => {
    b.classList.toggle('on', on);
    b.classList.toggle('off', !on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.setAttribute('aria-label', alertToggleLabel(on));
    b.innerHTML = alertToggleInner(on);
    b.title = alertToggleTitle(on);
  });
  const hint = document.getElementById('alert-hint');
  if (hint) {
    let tail = '';
    if (on) {
      if (perm === 'default') tail = ' <button type="button" class="linkbtn" data-alert-perm>브라우저 알림도 함께 켜기</button>';
      else if (perm === 'denied') tail = ' <span class="muted">· 브라우저 알림은 차단돼 있어 앱 안 팝업으로만 알려 드려요.</span> <button type="button" class="linkbtn" data-alert-help>차단 푸는 방법</button>';
      else if (perm === 'granted') tail = alertWatch.pushOk
        ? ' <span class="muted">· 이 기기에서 폰을 닫아도 오는 알림까지 켜져 있어요.</span>'
        : ' <span class="muted">· 이 기기의 브라우저 알림까지 켜져 있어요.</span>';
    }
    hint.innerHTML = (on
      ? '🔔 이 기기 알림 켜짐 — 아이들이 질문·글을 올리면 몇 초 안에 위쪽에 팝업으로 떠요.'
      : '🔕 이 기기 알림 꺼짐 — 눌러서 켜면 새 질문·글이 올라올 때 알려 드려요. 다른 기기 알림은 그대로예요.') + tail;
  }
}

/* 브라우저가 알림을 차단(denied)해 둔 기기 — 허용으로 바꾸는 길을 짧게 안내합니다. */
function openAlertPermHelp() {
  modal(`
    <h2 style="margin-bottom:6px">🔔 브라우저 알림 허용 방법</h2>
    <p class="small muted" style="margin:0 0 14px">이 기기는 브라우저 알림이 <b>차단</b>되어 있어요. 앱을 열고 있을 때는 위쪽 팝업으로 알려 드리고, <b>폰을 닫아도 오는 알림</b>을 받으려면 아래처럼 허용으로 바꿔 주세요.</p>
    <div class="card flat tight" style="margin:0 0 10px">
      <b>📱 삼성 인터넷</b>
      <p class="small" style="margin:6px 0 0">주소창 왼쪽 <b>자물쇠(또는 ☰) → 사이트 설정·권한 → 알림 → 허용</b><br>
      (안 보이면 폰 <b>설정 → 애플리케이션 → 삼성 인터넷 → 알림</b>도 켜 주세요)</p>
    </div>
    <div class="card flat tight" style="margin:0 0 10px">
      <b>🌐 크롬</b>
      <p class="small" style="margin:6px 0 0">주소창 왼쪽 <b>자물쇠 → 권한 → 알림 → 허용</b></p>
    </div>
    <p class="tiny muted" style="margin:0 0 14px">허용으로 바꾼 뒤 이 창을 닫고 <b>이 기기 알림</b>을 껐다가 다시 켜면, 폰을 닫아도 오는 알림까지 붙어요.</p>
    <div class="row" style="justify-content:flex-end">
      <button type="button" class="btn primary" data-close>확인</button>
    </div>`);
}

/* ---------- 🔔 서버 웹 푸시 (앱을 닫아도 폰으로 오는 알림) ----------
   앱 안 팝업(pollSubmissions)은 앱이 떠 있을 때만 뜹니다. 창을 닫아도 오도록
   서비스 워커에 푸시 구독을 만들어 서버(teacher_push_subscribe)에 저장합니다.
   브라우저가 push 를 지원하지 않거나 권한이 없으면 조용히 넘어가고, 앱 안 팝업은 그대로. */
function pushSupported() {
  return !!(('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window));
}
function urlB64ToUint8Array(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const s = String(base64 || '').replace(/-/g, '+').replace(/_/g, '/') + pad;
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}
async function pushSwReg() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) return reg;
    /* boot 에서 등록하지만, 늦게 열린 화면이면 여기서 한 번 더 기다립니다 */
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((r) => setTimeout(() => r(null), 4000)),
    ]);
  } catch (e) { return null; }
}
/* 켜기·끄기는 부른 순서대로 하나씩 처리합니다.
   껐다 켜기를 빠르게 눌러도 구독 해제·등록이 엇갈리지 않게(예전에는 처리 중이면
   'busy'로 그냥 넘어가 다시 켜도 구독이 붙지 않을 수 있었습니다). */
let pushSyncChain = Promise.resolve();
function syncPushSubscription(enable) {
  const run = () => syncPushSubscriptionNow(enable);
  pushSyncChain = pushSyncChain.then(run, run);
  return pushSyncChain;
}
/* enable=true: 이 기기 구독 만들고 서버에 저장 / false: 이 기기 구독 지우고 서버에서도 지움
   서버 RPC(teacher_push_subscribe/unsubscribe)는 endpoint 하나만 다루므로
   폰·패드·컴퓨터가 서로 영향을 주지 않습니다. */
async function syncPushSubscriptionNow(enable) {
  if (!store.teacher || !pushSupported()) { alertWatch.pushOk = false; return { ok: false, reason: 'unsupported' }; }
  /* 로그아웃 직후에도 서버 정리가 되도록 이름·코드를 지금 값으로 붙잡아 둡니다 */
  const who = targs();
  try {
    const reg = await pushSwReg();
    if (!reg || !reg.pushManager) { alertWatch.pushOk = false; return { ok: false, reason: 'no-sw' }; }
    let sub = await reg.pushManager.getSubscription();
    if (!enable) {
      alertWatch.pushOk = false;
      if (sub) {
        const endpoint = sub.endpoint;
        try { await sub.unsubscribe(); } catch (e) { /* 이미 버려진 구독 */ }
        try { await rpc('teacher_push_unsubscribe', Object.assign({}, who, { p_endpoint: endpoint }), 12000); } catch (e) { /* 서버 정리는 다음에 */ }
      }
      return { ok: true, off: true };
    }
    if (alertPerm() !== 'granted') {
      alertWatch.pushOk = false;
      return { ok: false, reason: 'permission' };
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlB64ToUint8Array(PUSH_PUBLIC_KEY),
      });
    }
    const j = sub.toJSON ? sub.toJSON() : { endpoint: sub.endpoint, keys: {} };
    const keys = j.keys || {};
    if (!j.endpoint || !keys.p256dh || !keys.auth) return { ok: false, reason: 'no-keys' };
    await rpc('teacher_push_subscribe', Object.assign({}, who, {
      p_endpoint: j.endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth,
      p_ua: (navigator.userAgent || '').slice(0, 300),
    }), 12000);
    alertWatch.pushOk = true;
    return { ok: true, on: true };
  } catch (e) {
    /* 권한 거부·브라우저 미지원·서버 오류 — 앱 안 팝업만 계속 씁니다 */
    return { ok: false, reason: (e && e.message) || 'error' };
  }
}

/* 브라우저 알림 권한 — 사용자가 이 버튼을 누를 때 한 번 물어봅니다. */
async function askAlertPermission() {
  if (!('Notification' in window)) {
    toast('이 브라우저는 알림을 지원하지 않아요. 앱 안 팝업으로 알려 드릴게요.');
    return;
  }
  let p = alertPerm();
  if (p === 'default') {
    try { p = await Notification.requestPermission(); } catch (e) { p = 'default'; }
  }
  paintAlertToggles();
  if (p === 'granted') {
    const pr = await syncPushSubscription(true);
    paintAlertToggles();
    toast(pr && pr.ok ? '🔔 이 기기에서 폰을 닫아도 오는 알림까지 켰어요.' : '🔔 이 기기의 브라우저 알림도 함께 켰어요.');
  } else if (p === 'denied') {
    toast('브라우저 알림이 차단돼 있어요. 허용으로 바꾸는 방법을 열어 드릴게요.');
    openAlertPermHelp();
  } else {
    toast('앱 안 팝업으로 알려 드릴게요. (브라우저 알림은 꺼져 있어요)');
  }
}

/* 이 기기 알림 켜기/끄기.
   핵심: 저장·화면 표시는 누른 즉시 끝냅니다. 권한 창(requestPermission)이나 서버 응답을
   기다린 뒤에 화면을 다시 그리면, 권한 창이 끝나지 않는 기기(삼성 인터넷 등)에서
   단추가 '꺼짐'에 멈춰 다시 켤 수 없게 됩니다(2026-12-22 고친 문제). */
async function toggleSubmitAlert() {
  const next = !alertEnabled();
  try { localStorage.setItem(ALERT_KEY, next ? '1' : '0'); } catch (e) { /* 저장이 막혀도 이번에는 적용 */ }
  if (!next) {
    stopSubmitWatch();
    alertWatch.cards = [];
    alertWatch.expanded = false;
    approvalState.popup = null;
    renderAlertCards();
    paintAlertToggles();
    /* 이 기기의 푸시만 끕니다 — 브라우저 구독 해제 + 서버에서 이 endpoint 한 줄만 삭제 */
    syncPushSubscription(false).catch(() => {});
    toast('🔕 이 기기 알림을 껐어요');
    return;
  }
  alertWatch.counts = {};          // 켤 때의 글 수를 새 기준선으로
  alertWatch.pushSynced = true;    // 아래에서 이 기기 구독을 직접 맞춥니다
  startSubmitWatch();
  paintAlertToggles();             // 켜짐 표시는 먼저! (권한 창을 기다리지 않음)

  const perm = alertPerm();
  if (perm === 'default') {
    /* 권한 창은 이 클릭(사용자 손짓) 안에서 바로 물어봅니다. 거부돼도 앱 안 팝업은 그대로. */
    let p = 'default';
    try { p = await Notification.requestPermission(); } catch (e) { p = 'default'; }
    /* 창을 보고 있는 동안 다시 눌러 꺼 버렸을 수 있으니 지금 상태를 다시 봅니다 */
    if (!alertEnabled()) { paintAlertToggles(); syncPushSubscription(false).catch(() => {}); return; }
    paintAlertToggles();
    if (p === 'granted') {
      const pr = await syncPushSubscription(true);
      if (!alertEnabled()) { paintAlertToggles(); syncPushSubscription(false).catch(() => {}); return; }
      paintAlertToggles();
      toast(pr && pr.ok ? '🔔 이 기기 알림을 켰어요 · 폰을 닫아도 알림이 와요' : '🔔 이 기기 알림을 켰어요');
      return;
    }
    toast(p === 'denied'
      ? '🔔 이 기기 알림을 켰어요. 브라우저 알림은 차단돼 있어 앱 안 팝업으로 알려 드려요.'
      : '🔔 이 기기 알림을 켰어요. 앱 안 팝업으로 알려 드려요.');
    return;
  }
  if (perm === 'granted') {
    /* 브라우저 알림까지 허용돼 있으면 창을 닫아도 오는 푸시도 이 기기만 켭니다 */
    const pr = await syncPushSubscription(true);
    if (!alertEnabled()) { paintAlertToggles(); syncPushSubscription(false).catch(() => {}); return; }
    paintAlertToggles();
    toast(pr && pr.ok ? '🔔 이 기기 알림을 켰어요 · 폰을 닫아도 알림이 와요' : '🔔 이 기기 알림을 켰어요');
    return;
  }
  toast(perm === 'denied'
    ? '🔔 이 기기 알림을 켰어요. 브라우저 알림이 차단돼 있어 앱 안 팝업으로만 알려 드려요.'
    : '🔔 이 기기 알림을 켰어요');
}

/* ---- 새 글 확인 (탭이 백그라운드여도) ---- */
function startSubmitWatch() {
  if (!store.teacher || !alertEnabled() || alertWatch.running) return;
  alertWatch.running = true;
  alertWatch.startedAt = Date.now();
  alertWatch.counts = {};
  alertWatch.seen = {};
  alertWatch.approvals = { teachers: {}, students: {} };
  alertWatch.lastPoll = 0;
  alertWatch.lastAdminCheck = 0;
  pollSubmissions(true);            // 지금 글 수를 기준선으로 잡습니다(이때는 알리지 않음)
  alertWatch.timer = setInterval(() => pollSubmissions(false), ALERT_POLL_MS);
  startAlertWorker();
  /* 앱을 다시 열었을 때 브라우저가 구독을 바꿔 두었을 수 있어 한 번 맞춰 둡니다
     (한 번만 — startSubmitWatch 는 켜져 있는 동안 다시 돌지 않습니다) */
  if (!alertWatch.pushSynced) {
    alertWatch.pushSynced = true;
    /* 권한이 'granted' 일 때만 이 기기의 구독을 맞추고, 결과를 안내 줄에 반영합니다 */
    if (alertPerm() === 'granted') syncPushSubscription(true).then(() => paintAlertToggles()).catch(() => {});
  }
}
function stopSubmitWatch() {
  if (alertWatch.timer) clearInterval(alertWatch.timer);
  alertWatch.timer = null;
  stopAlertWorker();
  alertWatch.running = false;
  alertWatch.pushSynced = false;
}
function syncSubmitWatch() {
  if (store.teacher && alertEnabled()) startSubmitWatch();
  else {
    stopSubmitWatch();
    /* 로그아웃했는데 지난 알림 카드가 남아 있으면 지웁니다(누를 수 없는 카드). */
    if (!store.teacher) {
      approvalState.teachers = [];
      if (alertWatch.cards.length || approvalState.popup) {
        alertWatch.cards = [];
        approvalState.popup = null;
        renderAlertCards();
      }
    }
  }
  paintAlertToggles();
}

/* 브라우저가 뒤에 있는 탭의 setInterval 을 늦춰도(분에 한 번) 알림이 늦지 않게,
   웹 워커에서도 같은 주기로 한 번씩 찔러 줍니다. 워커를 못 만들면 그냥 넘어갑니다. */
function startAlertWorker() {
  if (alertWatch.worker) return;
  try {
    const src = 'let t=null;self.onmessage=function(e){'
      + 'if(e.data==="start"){clearInterval(t);t=setInterval(function(){self.postMessage("tick")},' + ALERT_POLL_MS + ')}'
      + 'else if(e.data==="stop"){clearInterval(t);t=null}}';
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    /* 화면이 꺼져(hidden) 있을 때는 폴링하지 않습니다 — 배터리·데이터 절약 (v125).
       돌아오면 visibilitychange 에서 바로 한 번 확인합니다. */
    w.onmessage = () => { if (document.visibilityState !== 'hidden') pollSubmissions(false); };
    w.postMessage('start');
    alertWatch.worker = w;
  } catch (e) { alertWatch.worker = null; }
}
function stopAlertWorker() {
  const w = alertWatch.worker;
  alertWatch.worker = null;
  if (!w) return;
  try { w.postMessage('stop'); w.terminate(); } catch (e) { /* 무시 */ }
}

async function pollSubmissions(first) {
  if (!alertWatch.running || !store.teacher || !alertEnabled()) return;
  if (!first && document.visibilityState === 'hidden') return;   // 화면이 꺼져 있으면 건너뜀 (v125)
  if (alertWatch.busy) return;
  const now = Date.now();
  /* 두 갈래(타이머·워커)에서 겹쳐 불러도 한 번만 */
  if (!first && now - alertWatch.lastPoll < 2500) return;
  alertWatch.busy = true;
  alertWatch.lastPoll = now;
  try {
    const classes = await rpc('class_list', targs(), 12000);
    if (!Array.isArray(classes)) return;
    store.classes = classes;   // 반 목록도 조용히 최신으로 (새 반·이름·글 수)
    await checkApprovals(classes, !!first);   // 승인 대기 교사·학생이 새로 생기면 알림
    const grown = [];
    classes.forEach((c) => {
      if (!c || !c.id) return;
      alertWatch.names[c.id] = c.name || '';
      const n = Number(c.writing_count) || 0;
      const prev = alertWatch.counts[c.id];
      alertWatch.counts[c.id] = n;
      if (prev === undefined) return;          // 첫 확인은 기준선
      if (n > prev) grown.push({ cls: c, n: n, add: n - prev });
    });
    if (!grown.length) return;
    for (const g of grown) {
      let fresh = [];
      try { fresh = await newAlertsForClass(g); } catch (e) { /* 이 반은 다음 차례에 */ }
      if (!fresh.length) continue;
      pushSubmitAlerts(fresh);
      notifyBrowserAlerts(fresh);
    }
  } catch (e) {
    /* 통신이 잠깐 끊겨도 조용히 넘기고 다음 차례에 다시 시도합니다. */
  } finally {
    alertWatch.busy = false;
  }
}

/* 그 반에서 새로 올라온 질문·글 — 최신 60편에서 먼저 찾고,
   지난 날짜로 남긴 글이라 못 찾으면 최근 일주일치에서 한 번 더 찾습니다. */
async function newAlertsForClass(g) {
  const floor = alertWatch.startedAt - 15000;   // 감지 시작보다 조금 앞까지
  const grab = async (extra) => {
    const rows = await rpc('class_writings',
      targs(Object.assign({ p_class_id: g.cls.id, p_limit: 60 }, extra || {})), 15000);
    return Array.isArray(rows) ? rows : [];
  };
  const pick = (rows) => {
    const out = [];
    rows.forEach((w) => {
      if (!w || !w.id) return;
      const dup = !!alertWatch.seen[w.id];
      alertWatch.seen[w.id] = true;
      if (dup) return;
      if (isNonStudentName(w.student_name)) return;     // 선생님이 남긴 질문은 빼고
      if (alertMs(w.created_at) < floor) return;        // 예전 글은 알리지 않음
      out.push(w);
    });
    return out;
  };
  let fresh = pick(await grab({}));
  if (!fresh.length) {
    fresh = pick(await grab({ p_from: addDaysISO(todayISO(), -7), p_limit: 200 }));
  }
  return fresh.map((w) => ({
    id: w.id,
    classId: g.cls.id,
    className: g.cls.name || alertWatch.names[g.cls.id] || '',
    student: String(w.student_name || '').trim() || '이름 없음',
    kind: String(w.kind || '질문'),
    book: String(w.book_title || '').trim(),
    bookId: w.book_id || '',
    preview: alertPreview(w.content),
    at: alertMs(w.created_at) || Date.now(),
  })).sort((a, b) => a.at - b.at);   // 오래된 것부터 담아 최신이 맨 위로
}

/* ---- 화면 위쪽 팝업 카드 ---- */
function alertRoot() {
  let root = document.getElementById('submit-alerts');
  if (root) return root;
  root = document.createElement('div');
  root.id = 'submit-alerts';
  root.className = 'sa-root';
  root.hidden = true;
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const apGo = t.closest('[data-ap-go]');
    if (apGo) { approvalState.popup = null; renderAlertCards(); goApprovalTarget(apGo.dataset.apGo); return; }
    if (t.closest('[data-ap-close]')) { approvalState.popup = null; renderAlertCards(); return; }
    if (t.closest('[data-sa-toggle]')) { alertWatch.expanded = !alertWatch.expanded; renderAlertCards(); return; }
    if (t.closest('[data-sa-clear]')) {
      alertWatch.cards = [];
      alertWatch.expanded = false;
      renderAlertCards();
      return;
    }
    const close = t.closest('[data-sa-close]');
    if (close) { dismissAlert(close.dataset.saClose); return; }
    const go = t.closest('[data-sa-go]');
    if (go) {
      const a = alertWatch.cards.find((x) => x.id === go.dataset.saGo);
      dismissAlert(go.dataset.saGo);
      if (!a) return;
      const h = alertHash(a);
      if (location.hash === h) render(); else location.hash = h;
    }
  });
  document.body.appendChild(root);
  return root;
}
function alertHash(a) {
  const p = new URLSearchParams();
  p.set('tab', 'writings');
  if (a.student) p.set('student', a.student);
  if (a.bookId) p.set('book', a.bookId);
  p.set('group', 'date');
  p.set('sort', 'desc');
  if (a.id) p.set('w', a.id);
  return `#/teacher/class/${a.classId}?${p.toString()}`;
}
function dismissAlert(id) {
  alertWatch.cards = alertWatch.cards.filter((x) => x.id !== id);
  renderAlertCards();
}
function pushSubmitAlerts(items) {
  items.forEach((a) => alertWatch.cards.unshift(a));
  if (alertWatch.cards.length > ALERT_MAX_CARDS) {
    alertWatch.cards = alertWatch.cards.slice(0, ALERT_MAX_CARDS);
  }
  renderAlertCards();
}
function renderAlertCards() {
  const root = alertRoot();
  const list = alertWatch.cards;
  const ap = approvalState.popup;
  if (!list.length && !ap) {
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('sa-shown');
    return;
  }
  root.hidden = false;
  document.body.classList.add('sa-shown');
  const apParts = ap ? approvalParts(ap.teachers, ap.students) : [];
  const apDetail = [];
  if (ap) {
    if (ap.names && ap.names.length) apDetail.push(`${ap.names.join(', ')} 선생님 가입 승인`);
    if (ap.classNames && ap.classNames.length) apDetail.push(`${ap.classNames.join(', ')} 학생 승인`);
  }
  const apHTML = ap ? `
    <article class="sa-card ap-card" role="status">
      <div class="sa-top">
        <span class="sa-class">🔔 승인 대기</span>
        <span class="sa-kind ap">승인 필요</span>
        <span class="sa-time">${esc(alertClock(ap.at))}</span>
      </div>
      <div class="sa-main"><b>${esc(apParts.join(' · '))}</b> 승인을 기다리고 있어요</div>
      ${apDetail.length ? `<p class="sa-prev">${esc(apDetail.join(' · '))}</p>` : ''}
      <div class="sa-acts">
        ${ap.teachers > 0 && isListAdmin() ? '<button type="button" class="btn sm primary" data-ap-go="teachers">선생님 승인</button>' : ''}
        ${ap.students > 0 ? '<button type="button" class="btn sm primary" data-ap-go="students">학생 승인</button>' : ''}
        <button type="button" class="btn sm ghost" data-ap-close>닫기</button>
      </div>
    </article>` : '';
  /* 2건 이상이면 기본은 접힌 1줄 바 — 반 제목·탭을 가리지 않게. 눌러서 펍니다. (v125) */
  const fold = list.length >= 2 && !alertWatch.expanded;
  const listHTML = !list.length ? ''
    : fold
      ? `<button type="button" class="sa-bar" data-sa-toggle aria-expanded="false">
          <b>🔔 새 제출 ${list.length}건</b>
          <span class="sa-bar-hint">눌러서 보기</span>
          <span class="sa-bar-open">펼치기</span>
        </button>`
      : `<div class="sa-head">
          <b>🔔 새 제출 ${list.length}건</b>
          <span class="row" style="gap:6px">
            ${list.length >= 2 ? '<button type="button" class="sa-fold" data-sa-toggle aria-expanded="true">접기</button>' : ''}
            <button type="button" class="sa-closeall" data-sa-clear>모두 닫기</button>
          </span>
        </div>
        <div class="sa-list">
          ${list.map((a) => `
            <article class="sa-card" data-sa="${esc(a.id)}">
              <div class="sa-top">
                <span class="sa-class">${esc(classNick(a.className) || '우리 반')}</span>
                <span class="sa-kind ${a.kind === '질문' ? 'q' : (a.kind === '생각' ? 't' : 'w')}">${a.kind === '생각' ? '💡 생각' : esc(a.kind)}</span>
                <span class="sa-time">${esc(alertClock(a.at))}</span>
              </div>
              <div class="sa-main"><b>${esc(a.student)}</b>${a.book ? ` · ${esc(a.book)}` : ''}</div>
              ${a.preview ? `<p class="sa-prev">${esc(a.preview)}</p>` : ''}
              <div class="sa-acts">
                <button type="button" class="btn sm primary" data-sa-go="${esc(a.id)}">바로 보기</button>
                <button type="button" class="btn sm ghost" data-sa-close="${esc(a.id)}">닫기</button>
              </div>
            </article>`).join('')}
        </div>`;
  root.innerHTML = `${apHTML}${listHTML}`;
}

/* ---- 브라우저(OS) 알림 ---- */
async function notifyBrowserAlerts(items) {
  if (!items.length) return;
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const a = items[0];
    const title = items.length > 1
      ? `🔔 새 질문·글 ${items.length}건 — ${classNick(a.className)}`
      : `🔔 ${classNick(a.className)} · ${a.student} ${a.kind}`;
    const body = items.length > 1
      ? items.slice(0, 3).map((x) => `${x.student} ${x.kind}${x.book ? ` · ${x.book}` : ''}`).join('\n')
      : [a.book, a.preview].filter(Boolean).join(' · ');
    const opts = {
      body,
      tag: items.length > 1 ? `submit-${a.classId}-${a.at}` : `submit-${a.id}`,
      icon: '/icons/icon-192.png',
      badge: '/icons/favicon-64.png',
      data: { url: alertHash(a) },
    };
    let reg = null;
    try { reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null; } catch (e) { reg = null; }
    if (reg && reg.showNotification) { await reg.showNotification(title, opts); return; }
    new Notification(title, opts);
  } catch (e) { /* 브라우저 알림을 못 띄워도 앱 안 팝업은 그대로 뜹니다 */ }
}

/* ============================================================
   🔔 승인 대기 알림·배지 — 승인 필요한 선생님(대표 선생님만)과 학생
   ------------------------------------------------------------
   · '내 반' 화면의 상단 배너 · 반 카드 · 명단 탭 · 선생님 관리 버튼 배지
   · 이 기기 알림이 켜져 있으면 7초 폴링에서 새 승인 대기 교사·학생을 감지해
     위쪽 팝업 카드와 (허용 시) 브라우저 알림으로 알립니다.
   · 같은 승인 건은 교사 id · 반별 대기 건수로 한 번만 알립니다(중복 억제).
   ============================================================ */
function approvalParts(tCount, sCount) {
  const parts = [];
  if (tCount > 0) parts.push(`선생님 ${tCount}명`);
  if (sCount > 0) parts.push(`학생 ${sCount}명`);
  return parts;
}
function pendingClasses() {
  return (store.classes || []).filter((c) => c && Number(c.pending_count) > 0);
}
function pendingStudentTotal() {
  return pendingClasses().reduce((n, c) => n + (Number(c.pending_count) || 0), 0);
}
function approvalBannerHTML() {
  const t = isListAdmin() ? approvalState.teachers.length : 0;
  const s = pendingStudentTotal();
  if (!t && !s) return '';
  const bits = [];
  if (t) bits.push(`<button type="button" class="ab-go" data-approval-go="teachers" aria-label="승인 대기 선생님 ${t}명 확인">선생님 <b>${t}명</b> →</button>`);
  if (s) bits.push(`<button type="button" class="ab-go" data-approval-go="students" aria-label="승인 대기 학생 ${s}명 확인">학생 <b>${s}명</b> →</button>`);
  return `<div class="approval-banner" role="status" aria-live="polite">
      <span class="ab-lead">🔔 승인 대기:</span>
      ${bits.join('<span class="ab-dot" aria-hidden="true">·</span>')}
      <span class="ab-hint">눌러서 바로 확인</span>
    </div>`;
}
function approvalAdminLabelInner(label) {
  const n = isListAdmin() ? approvalState.teachers.length : 0;
  return `${esc(label)}${n > 0 ? ` <span class="nbadge" aria-label="승인 대기 선생님 ${n}명">${n}</span>` : ''}`;
}
function paintApprovalUI() {
  $$('[data-approval-admin-label]').forEach((el) => {
    el.innerHTML = approvalAdminLabelInner(el.dataset.approvalAdminLabel || '👥 선생님 관리');
  });
  $$('[data-approval-banner]').forEach((el) => {
    const html = approvalBannerHTML();
    el.innerHTML = html;
    el.hidden = !html;
  });
  $$('[data-class-pending]').forEach((el) => {
    const c = (store.classes || []).find((x) => x && x.id === el.dataset.classPending);
    const n = c ? Number(c.pending_count) || 0 : 0;
    el.hidden = !(n > 0);
    if (n > 0) el.innerHTML = `⏳ 승인 대기 <b>${n}</b>명`;
  });
  $$('[data-roster-badge]').forEach((el) => {
    const c = (store.classes || []).find((x) => x && x.id === el.dataset.rosterBadge);
    const n = c ? Number(c.pending_count) || 0 : 0;
    el.hidden = !(n > 0);
    el.textContent = n > 0 ? String(n) : '';
  });
}
function goApprovalTarget(kind) {
  if (kind === 'teachers' && isListAdmin()) { openTeacherAdmin(); return; }
  const pend = pendingClasses();
  if (!pend.length) { toast('지금은 승인 대기 중인 학생이 없어요'); return; }
  const h = `#/teacher/class/${pend[0].id}?tab=roster`;
  if (location.hash === h) render(); else location.hash = h;
}
/* 선생님 관리 목록을 받은 직후 — 대기 중인 선생님만 추려 배지·배너를 맞춥니다.
   markSeen=true 이면 이미 화면에서 본 대기 교사로 기록해 다음 폴링에서 또 알리지 않습니다. */
function applyAdminTeacherList(list, markSeen) {
  if (!Array.isArray(list)) return;
  approvalState.teachers = list.filter((x) => x && !x.is_approved);
  const live = {};
  approvalState.teachers.forEach((x) => {
    live[x.id] = true;
    if (markSeen && alertWatch.approvals) alertWatch.approvals.teachers[x.id] = true;
  });
  if (alertWatch.approvals) {
    Object.keys(alertWatch.approvals.teachers).forEach((id) => { if (!live[id]) delete alertWatch.approvals.teachers[id]; });
  }
  syncApprovalPopup();
  paintApprovalUI();
}
/* 팝업이 떠 있는 동안 승인해서 건수가 줄면 팝업 내용도 맞추고, 둘 다 0이면 닫습니다. */
function syncApprovalPopup() {
  const p = approvalState.popup;
  if (!p) return;
  p.teachers = isListAdmin() ? approvalState.teachers.length : 0;
  p.students = pendingStudentTotal();
  if (!p.teachers && !p.students) approvalState.popup = null;
  renderAlertCards();
}
/* 학생을 허락·거절해 그 반의 승인 대기 수가 줄었을 때 — 카드·탭 배지와 중복 기록을 맞춥니다. */
function noteClassPendingChanged(classId, nextCount) {
  const n = Math.max(0, Number(nextCount) || 0);
  const c = (store.classes || []).find((x) => x && x.id === classId);
  if (c) c.pending_count = n;
  if (alertWatch.approvals) {
    if (n <= 0) delete alertWatch.approvals.students[classId];
    else alertWatch.approvals.students[classId] = n;
  }
  syncApprovalPopup();
  paintApprovalUI();
}
async function checkApprovals(classes, force) {
  if (!store.teacher) return;
  let pendingTeachers = null;
  /* teacher_admin_list 는 응답이 커서 매 7초가 아니라 45초에 한 번만 부릅니다 (v125).
     첫 확인(기준선)과 화면으로 돌아올 때(force)는 바로 부릅니다. */
  const now = Date.now();
  if (isListAdmin() && (force || now - (alertWatch.lastAdminCheck || 0) >= ALERT_ADMIN_MS)) {
    alertWatch.lastAdminCheck = now;
    try {
      const list = await rpc('teacher_admin_list', targs(), 12000);
      if (Array.isArray(list)) pendingTeachers = list.filter((x) => x && !x.is_approved);
    } catch (e) { pendingTeachers = null; }
  }
  const seenT = alertWatch.approvals.teachers;
  const seenS = alertWatch.approvals.students;
  const newTeachers = [];
  const newStudents = [];
  if (pendingTeachers) {
    approvalState.teachers = pendingTeachers;
    const live = {};
    pendingTeachers.forEach((x) => {
      live[x.id] = true;
      if (!seenT[x.id]) newTeachers.push(x);
      seenT[x.id] = true;
    });
    Object.keys(seenT).forEach((id) => { if (!live[id]) delete seenT[id]; });
  }
  (classes || []).forEach((c) => {
    if (!c || !c.id) return;
    const n = Number(c.pending_count) || 0;
    const prev = Number(seenS[c.id]) || 0;
    if (n > prev) newStudents.push({ cls: c, add: n - prev });
    if (n <= 0) delete seenS[c.id];
    else seenS[c.id] = n;
  });
  paintApprovalUI();
  if (!newTeachers.length && !newStudents.length) return;
  showApprovalAlert(newTeachers, newStudents);
}
function showApprovalAlert(newTeachers, newStudents) {
  const t = isListAdmin() ? approvalState.teachers.length : 0;
  const s = pendingStudentTotal();
  const firstStCls = pendingClasses()[0];
  approvalState.popup = {
    teachers: t,
    students: s,
    names: newTeachers.map((x) => String(x.name || '').trim()).filter(Boolean),
    classNames: Array.from(new Set(newStudents.map((x) => classNick(x.cls.name)))),
    at: Date.now(),
    url: (t > 0 || !firstStCls) ? '#/teacher' : `#/teacher/class/${firstStCls.id}?tab=roster`,
  };
  renderAlertCards();
  notifyApprovalBrowser(approvalState.popup);
}
async function notifyApprovalBrowser(p) {
  if (!p) return;
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const parts = approvalParts(p.teachers, p.students);
    if (!parts.length) return;
    const detail = [];
    if (p.names && p.names.length) detail.push(`${p.names.join(', ')} 선생님 가입 승인`);
    if (p.classNames && p.classNames.length) detail.push(`${p.classNames.join(', ')} 학생 승인`);
    const title = `🔔 승인 대기 — ${parts.join(' · ')}`;
    const opts = {
      body: detail.join(' · ') || '눌러서 바로 확인',
      tag: `approval-${p.url}-${p.at}`,
      icon: '/icons/icon-192.png',
      badge: '/icons/favicon-64.png',
      data: { url: p.url || '#/teacher' },
    };
    let reg = null;
    try { reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null; } catch (e) { reg = null; }
    if (reg && reg.showNotification) { await reg.showNotification(title, opts); return; }
    new Notification(title, opts);
  } catch (e) { /* 브라우저 알림을 못 띄워도 앱 안 팝업은 그대로 */ }
}

/* ---------------- router ---------------- */
function parseHash() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  return { parts, query: new URLSearchParams(qs || '') };
}

let lastRenderHash = null;
async function render() {
  clearTimers();
  /* 주소가 바뀌어 다른 화면으로 갈 때는 남아 있던 모달을 먼저 정리합니다. */
  if (lastRenderHash !== null && location.hash !== lastRenderHash) closeAllModalsNoHistory();
  lastRenderHash = location.hash;
  const { parts, query } = parseHash();
  const view = $('#view');
  view.innerHTML = '<div class="empty"><span class="ico">📖</span>불러오는 중…</div>';
  try {
    /* 📢 학부모 공개 공지 — 로그인 없이 ?notice=<ID> 또는 #/notice/<ID> 로 엽니다.
       한 번 열면 주소를 #/notice/<ID> 로 바꿔 두어, 앱 안 다른 화면으로 넘어갈 때
       공개 화면에 묶이지 않게 합니다. */
    const pubNotice = new URLSearchParams(location.search || '').get('notice')
      || (parts[0] === 'notice' ? parts[1] : '');
    if (pubNotice) {
      try { history.replaceState(null, '', `${location.pathname}#/notice/${encodeURIComponent(pubNotice)}`); } catch (e) {}
      return viewPublicNotice(pubNotice);
    }
    if (parts.length === 0) return viewHome();
    if (parts[0] === 'teacher') {
      if (parts[1] === 'login') return viewTeacherLogin();
      if (!guardTeacher()) return;
      if (parts.length === 1) return viewTeacherHome();
      if (parts[1] === 'catalog') return parts[2] ? viewBook(parts[2], query) : viewCatalog();
      if (parts[1] === 'quizzes') return viewQuizzes(query);
      if (parts[1] === 'quiz') return viewQuizRun(parts[2]);
      if (parts[1] === 'all-classes') return viewAllClasses(query);
      if (parts[1] === 'class') return viewClass(parts[2], query);
      if (parts[1] === 'anthology') return viewAnthology(query);
      if (parts[1] === 'study') return viewStudy(query);
    }
    if (parts[0] === 'student') {
      if (parts[1] === 'login') return viewStudentLogin(query);
      if (!guardStudent()) return;
      if (parts.length === 1) return viewStudentHome();   // 홈은 자기 student_join으로 반 이름을 맞춥니다
      // 다른 화면도 반 이름이 바뀌어 있으면 바로 반영 (뒤에서 받아 상단바만 다시 그림)
      refreshClassNames();
      if (parts[1] === 'write') return viewStudentWrite(query);
      if (parts[1] === 'catalog') return viewStudentCatalog(query);
      if (parts[1] === 'quizzes') return viewStudentQuizzes();
      if (parts[1] === 'anthology') return viewStudentAnthology(query);
      if (parts[1] === 'quiz') return viewStudentQuiz(parts[2]);
    }
    view.innerHTML = `<div class="empty"><span class="ico">🧭</span>없는 페이지예요. <a href="#/">처음으로</a></div>`;
    renderTopbar();
  } catch (e) {
    console.error(e);
    const isTeacher = parts[0] === 'teacher';
    view.innerHTML = `<div class="card"><h3>문제가 생겼어요</h3><p class="muted">${esc(e.message || e)}</p>
      <div class="row wrap" style="gap:8px;margin-top:10px">
        <button class="btn primary" id="err-retry" type="button">다시 시도</button>
        ${isTeacher ? '<button class="btn" id="err-relogin" type="button">다시 로그인하기</button>' : ''}
        <a class="btn ghost" href="#/">처음으로</a>
      </div></div>`;
    const retry = $('#err-retry', view);
    if (retry) retry.addEventListener('click', () => { try { location.reload(); } catch (e2) { render(); } });
    if (isTeacher) {
      const relogin = $('#err-relogin', view);
      if (relogin) {
        relogin.addEventListener('click', () => {
          clearCatalogCache();
          saveTeacher(null);
          store.classes = null;
          location.hash = '#/teacher/login';
          render();
        });
      }
    }
    renderTopbar();
  }
}
window.addEventListener('hashchange', render);

/* ============================================================
   HOME
   ============================================================ */
function viewHome() {
  renderTopbar();
  const t = store.teacher;
  $('#view').innerHTML = `
    <section class="hero">
      <span class="spark">📚</span>
      <span class="kicker">공동탐구토론을 통해 함께 성장하는</span>
      <h1>인문고전 북클럽</h1>
      <p>도서 목록과 수업 자료, 실시간 퀴즈, 아이들의 질문과 글쓰기,
      그리고 한 해의 글을 책으로 묶는 문집까지 — 한 곳에서.</p>
      <div class="rolepick">
        <a class="role" href="#/teacher${t ? '' : '/login'}">
          <b>선생님으로 들어가기 →</b>
          <span>반 만들기 · 도서 목록 · 실시간 퀴즈 · 문집 내보내기</span>
        </a>
        <a class="role" href="#/student${store.student ? '' : '/login'}">
          <b>학생으로 참여하기 →</b>
          <span>반 코드만 있으면 가입 없이 질문·글쓰기·퀴즈</span>
        </a>
      </div>
    </section>
  `;
  /* 로그아웃하고 첫 화면으로 오면 아래 탭바(우리 반·도서·퀴즈·문집)도 같이 접습니다. */
  renderTabbar('', currentRole());
}

/* ============================================================
   TEACHER LOGIN / REGISTER
   ============================================================ */
function viewTeacherLogin() {
  renderTopbar();
  $('#view').innerHTML = `
    <div style="max-width:460px;margin:20px auto">
      <h1 style="margin-bottom:6px">선생님 들어가기</h1>
      <p class="muted small" style="margin-bottom:18px">이름과 선생님 코드를 넣으면 어느 기기에서든 같은 반을 열 수 있어요.</p>
      <form class="card" id="login-form">
        <label class="field"><span>선생님 이름</span>
          <input type="text" name="name" placeholder="예: 이지영" autocomplete="username" required value="${esc((store.teacher && store.teacher.name) || '')}">
        </label>
        <label class="field"><span>선생님 코드</span>
          <input type="password" name="code" placeholder="6자 이상" autocomplete="current-password" required>
        </label>
        <button class="btn primary wide" type="submit">들어가기</button>
        <div class="center small" style="margin-top:14px">
          <button type="button" class="linkbtn" id="to-register">처음이신가요? 선생님 등록</button>
        </div>
      </form>
      <div class="card flat" id="register-box" style="display:none;margin-top:14px">
        <h3>선생님 등록</h3>
        <p class="small muted">이름과 내 코드를 정하면 가입 신청이 됩니다. <b>운영진 승인 후</b> 이용할 수 있어요. 코드는 나중에 바꿀 수 있습니다.</p>
        <form id="register-form">
          <label class="field"><span>선생님 이름</span><input type="text" name="name" required minlength="2" placeholder="예: 김하늘"></label>
          <label class="field"><span>쓸 코드 (6자 이상)</span><input type="password" name="code" required minlength="6"></label>
          <label class="field"><span>한 번 더</span><input type="password" name="code2" required minlength="6"></label>
          <button class="btn gold wide" type="submit">등록 신청</button>
        </form>
      </div>
    </div>`;

  $('#to-register').addEventListener('click', () => {
    const box = $('#register-box');
    box.style.display = box.style.display === 'none' ? 'block' : 'none';
  });

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button[type=submit]');
    busy(btn, true);
    try {
      const info = await rpc('teacher_login', { p_name: f.name.value.trim(), p_code: f.code.value });
      if (info.is_approved === false) { busy(btn, false); teacherPendingNotice(info.name || f.name.value.trim()); return; }
      clearCatalogCache();
      teacherFlagsSynced = true;
      saveTeacher({ name: info.name, code: f.code.value, id: info.id,
        is_admin: !!info.is_admin, admin_role: info.admin_role || null, is_approved: true, is_goyeose: !!info.is_goyeose,
        list_order: Array.isArray(info.list_order) ? info.list_order : null });
      toast(`${info.name} 선생님, 반가워요!`);
      location.hash = '#/teacher';
    } catch (err) { toast(err.message, 'err'); }
    busy(btn, false);
  });

  $('#register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.code.value !== f.code2.value) { toast('코드가 서로 달라요.', 'err'); return; }
    const btn = f.querySelector('button[type=submit]');
    busy(btn, true);
    try {
      const info = await rpc('teacher_register', { p_name: f.name.value.trim(), p_code: f.code.value });
      /* 새로 가입하면 곷 승인 대기 — 대표 선생님이 승인하기 전에는 들어가지 않습니다. */
      teacherPendingNotice(info.name || f.name.value.trim());
    } catch (err) { toast(err.message, 'err'); }
    busy(btn, false);
  });
}

/* ============================================================
   TEACHER HOME (classes)
   ============================================================ */
async function viewTeacherHome() {
  renderTopbar('classes');
  await syncTeacherFlags();
  if (!store.teacher) return;
  /* 대표 선생님은 승인 대기 선생님 목록도 함께 받아 배지·배너에 씁니다. */
  const [classes, adminList] = await Promise.all([
    rpc('class_list', targs()),
    isListAdmin() ? rpc('teacher_admin_list', targs(), 12000).catch(() => null) : Promise.resolve(null),
  ]);
  store.classes = classes;
  if (adminList) applyAdminTeacherList(adminList, false);
  else if (!isListAdmin()) approvalState.teachers = [];
  /* [내 북클럽]과 [고여세 독서모임]을 나눠 봅니다. 기존 반은 모두 내 북클럽에 그대로 있고,
     반 정보 수정에서 '고여세 그룹 반으로 지정'을 켜면 고여세 쪽으로 옮겨집니다. */
  const mine = classes.filter((c) => !c.is_goyeose);
  const goy = classes.filter((c) => c.is_goyeose);
  let tab = (mine.length || !goy.length) ? 'mine' : 'goyeose';

  const classCard = (c) => `
    <a class="card classcard" href="#/teacher/class/${c.id}?tab=notice">
      <div class="spread">
        <h3>${esc(c.name)}</h3>
        <span class="tag ${c.is_goyeose ? 'green' : 'navy'}">${c.is_goyeose ? (c.goyeose_season ? `🌿 ${esc(c.goyeose_season)}` : '🌿 고여세') : esc(c.schedule || '일정 미정')}</span>
      </div>
      ${c.is_owner === false
        ? `<p class="tiny muted" style="margin:-2px 0 4px"><span class="tag gold">👥 공동 교사</span>${c.owner_name ? ` 대표 담당 ${esc(c.owner_name)} 선생님` : ''}</p>`
        : ((c.co_teacher_count || 0) > 0
            ? `<p class="tiny muted" style="margin:-2px 0 4px">👥 공동 교사 ${esc((c.co_teacher_names || []).join(', '))}</p>`
            : '')}
      ${c.is_goyeose && (c.schedule || '').trim() ? `<p class="tiny muted" style="margin:-2px 0 4px">🕒 ${esc(c.schedule)}</p>` : ''}
      ${c.is_goyeose ? `<p class="tiny muted" style="margin:-2px 0 4px">${classStage(c) ? `🗂️ ${esc(classStage(c))} 회차 자료 연결됨` : '🗂️ 단계를 고르면 회차 자료가 자동으로 붙어요 (반 정보 수정)'}</p>` : ''}
      ${(c.description || '').trim() ? `<p class="small muted class-desc">${esc(c.description)}</p>` : ''}
      <div class="row wrap" style="gap:8px">
        <span class="codechip">${esc(c.join_code)}<button class="btn sm ghost" data-copy="${esc(c.join_code)}" title="반 코드 복사">복사</button></span>
      </div>
      <div class="stat">
        <div><b>${c.student_count}</b>학생</div>
        <div><b>${c.writing_count}</b>질문·글</div>
        <div><b>${c.quiz_count}</b>퀴즈</div>
      </div>
      <div class="approval-pill" data-class-pending="${esc(c.id)}" hidden></div>
      <div class="tiny muted" style="margin-top:8px">📚 학생에게 보여줄 책: ${visibleStagesLabel(c.visible_stages)}</div>
    </a>`;

  $('#view').innerHTML = `
    <div class="spread" style="margin-bottom:14px">
      <div>
        <span class="kicker muted small">${esc((store.teacher.name || '') + ' 선생님의 반')}</span>
        <h1 style="margin-top:2px">내 반</h1>
      </div>
      <div class="row wrap">
        ${alertToggleHTML('big')}
        ${isListAdmin() ? `<a class="btn gold sm" href="#/teacher/all-classes" id="btn-all-classes">🏫 전체 반</a>` : ''}
        ${isListAdmin() ? `<button class="btn ghost sm" id="btn-teacher-admin"><span data-approval-admin-label="👥 선생님 관리"></span></button>` : ''}
        <button class="btn ghost sm" id="btn-teacher-set">선생님 설정</button>
        <button class="btn primary" id="btn-new-class">+ 새 반 만들기</button>
      </div>
    </div>
    <div class="approval-slot" data-approval-banner hidden></div>
    <div class="chips" id="th-tabs" style="margin:0 0 14px">
      <button type="button" class="chip" data-thtab="mine">🏫 내 북클럽 <b>${mine.length}</b></button>
      <button type="button" class="chip" data-thtab="goyeose">🌿 고여세 독서모임 <b>${goy.length}</b></button>
      <a class="chip" href="#/teacher/study">💬 교사 연구모임</a>
    </div>
    <div id="th-list"></div>
    <div class="card flat" style="margin-top:18px">
      <div class="spread wrap" style="gap:8px">
        <p class="small muted" style="margin:0">학생에게는 <b>반 코드</b>만 알려 주세요. 학생은 이름만 넣고 들어오며, <b>처음 들어온 학생은 선생님이 허락</b>해야 반에 들어옵니다.</p>
        <div class="row wrap">
          <a class="btn sm" href="#/teacher/catalog">도서 목록</a>
          <a class="btn sm" href="#/teacher/quizzes">퀴즈</a>
          <a class="btn sm" href="#/teacher/anthology">문집</a>
          <a class="btn sm" href="#/teacher/study">💬 연구모임</a>
        </div>
      </div>
    </div>`;

  const draw = () => {
    $$('#th-tabs [data-thtab]', $('#view')).forEach((b) => b.classList.toggle('on', b.dataset.thtab === tab));
    const box = $('#th-list', $('#view'));
    if (!box) return;
    if (tab === 'goyeose') {
      const tools = canSeeGoyeoseHistory() ? `<div class="row wrap" style="gap:8px;margin:0 0 12px">
          <button type="button" class="btn sm primary" id="goy-new-rq">✍️ 연구질문 올리기</button>
          <button type="button" class="btn sm gold" id="goy-history">👩‍🎓 고여세 학생 이력</button>
          <button type="button" class="btn sm ghost" id="goy-questions">📚 고여세 질문 모아 보기</button>
          <button type="button" class="btn sm ghost" id="goy-student-q">🙋 시즌별 아이들 질문</button>
          ${isListAdmin() ? '<button type="button" class="btn sm gold" id="goy-status">📊 질문 현황</button>' : ''}
          <a class="btn sm ghost" href="/cafe/" target="_blank" rel="noopener">🗂 고여세 자료실</a>
        </div>` : '';
      box.innerHTML = tools + (goy.length
        ? `<p class="small muted" style="margin:0 0 12px">🌿 고여세 독서모임 반들이에요. 고여세 반끼리는 선생님 질문을 책별로 모아 보고, 다른 시즌 질문을 이 반에 담아 쓸 수 있어요.</p>
           <div class="grid c2">${goy.map(classCard).join('')}</div>`
        : `<div class="card empty"><span class="ico">🌿</span>아직 고여세 그룹으로 지정한 반이 없어요.<br>
             <span class="small muted">반을 열고 <b>반 정보 수정</b>에서 <b>고여세 그룹 반으로 지정</b>을 켜면 여기에 모입니다. 통합관리 시트의 학생 이력은 위 <b>고여세 학생 이력</b>에서 볼 수 있어요.</span></div>`);
      const hBtn = $('#goy-history', box);
      if (hBtn) hBtn.addEventListener('click', () => openGoyeoseStudentHistory());
      const qBtn = $('#goy-questions', box);
      if (qBtn) qBtn.addEventListener('click', () => openGoyeoseQuestions({}));
      const sqBtn = $('#goy-student-q', box);
      if (sqBtn) sqBtn.addEventListener('click', () => openGoyeoseQuestions({ kind: '학생' }));
      const stBtn = $('#goy-status', box);
      if (stBtn) stBtn.addEventListener('click', () => openGoyeoseUploadStatus());
      const nrqBtn = $('#goy-new-rq', box);
      if (nrqBtn) nrqBtn.addEventListener('click', () => {
        if (!goy.length) {
          toast('고여세 반을 먼저 만들거나 고여세 그룹 반으로 지정하면 연구질문을 올릴 수 있어요.', 'err');
          return;
        }
        openResearchQuestionForm({
          classes: goy,
          onSaved: (info) => {
            if (info && info.cls && info.cls.is_goyeose) openGoyeoseQuestions({ kind: '교사' });
            else render();
          },
        });
      });
    } else {
      box.innerHTML = mine.length
        ? `<div class="grid c2">${mine.map(classCard).join('')}</div>`
        : `<div class="card empty"><span class="ico">🌱</span>아직 반이 없어요. <b>새 반 만들기</b>로 시작해 보세요.</div>`;
    }
    $$('[data-copy]', box).forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation(); copyText(b.dataset.copy);
    }));
    paintApprovalUI();
  };
  $$('#th-tabs [data-thtab]', $('#view')).forEach((b) => b.addEventListener('click', () => {
    tab = b.dataset.thtab === 'goyeose' ? 'goyeose' : 'mine';
    draw();
  }));
  draw();

  $('#btn-new-class').addEventListener('click', () => openNewClass(tab === 'goyeose'));
  const setBtn = $('#btn-teacher-set');
  if (setBtn) setBtn.addEventListener('click', openTeacherSettings);
  const adminBtn = $('#btn-teacher-admin');
  if (adminBtn) adminBtn.addEventListener('click', openTeacherAdmin);
  paintApprovalUI();
  paintAlertToggles();
}

/* ============================================================
   🏫 전체 반 (운영진 전용) — v139 · 2026-12-27
   ------------------------------------------------------------
   "고여세반 전체적으로 생성된 반을 확인 가능할까? 거기서 공동교사 설정도 하게."
   · 운영진(is_admin)만 봅니다 — 서버 RPC admin_class_list 가 비운영진을 42501 로 막습니다.
     ('내 반'은 지금처럼 class_list — 내가 대표·공동 교사인 반만 그대로 보입니다)
   · 필터(전체 · 고여세 · 일반) + 검색(반 이름 · 선생님 · 반 코드)
   · 반마다 👥 공동교사설정 → 기존 openClassSettings 모달을 그대로 쓰고,
     닫으면 목록을 다시 받아 공동 교사 배지를 바로 맞춥니다.
   ============================================================ */
const AC_STAGE_KEYS = ['새싹', '나무', '열매', '우리고전', '한국사', '세계사'];
function acStageName(c) {
  if (!c) return '';
  const st = String(c.goyeose_stage || '').trim();
  return st || classStage(c) || '';
}
function acKindLabel(c) {
  if (!c || !c.is_goyeose) return '일반';
  const parts = ['🌿 고여세'];
  const season = String(c.goyeose_season || '').trim();
  if (season) parts.push(season);
  const stage = acStageName(c);
  if (stage) parts.push(stage);
  return parts.join(' · ');
}
function sortAllClasses(list) {
  const rank = (c) => {
    const s = acStageName(c);
    const i = AC_STAGE_KEYS.findIndex((k) => s.indexOf(k) === 0);
    return i < 0 ? AC_STAGE_KEYS.length : i;
  };
  return (Array.isArray(list) ? list.slice() : []).sort((a, b) => {
    const ga = !!a.is_goyeose, gb = !!b.is_goyeose;
    if (ga !== gb) return ga ? -1 : 1;             /* 고여세 반 먼저 */
    if (ga) {
      const ra = rank(a), rb = rank(b);
      if (ra !== rb) return ra - rb;               /* 새싹 → 나무 → 열매 → 우리고전 → 한국사 → 세계사 */
      const c1 = acStageName(a).localeCompare(acStageName(b), 'ko');
      if (c1 !== 0) return c1;                     /* 같은 단계끼리 가나다순 */
      const c2 = String(a.owner_name || '').localeCompare(String(b.owner_name || ''), 'ko');
      if (c2 !== 0) return c2;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    }
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));  /* 일반 반은 최신 생성순 */
  });
}
function acCardHTML(c) {
  const coNames = (Array.isArray(c.co_teacher_names) ? c.co_teacher_names : []).filter(Boolean);
  const coCount = Number(c.co_teacher_count) || coNames.length;
  const pending = Number(c.pending_count) || 0;
  const kind = c.is_goyeose
    ? `<span class="tag green ac-kind">${esc(acKindLabel(c))}</span>`
    : '<span class="tag navy ac-kind">일반</span>';
  const co = coCount > 0
    ? coNames.map((n) => `<span class="tag gold ac-co-name">👥 ${esc(n)}</span>`).join('')
    : '<span class="ac-none">미지정</span>';
  return `<article class="card tight ac-card" data-ac-id="${esc(c.id)}">
    <div class="ac-top">
      <h3 class="ac-name">${esc(c.name)}</h3>
      ${kind}
    </div>
    ${(c.schedule || '').trim() ? `<p class="tiny muted ac-sched">🕒 ${esc(c.schedule)}</p>` : ''}
    <div class="ac-row">
      <span class="ac-lbl">대표 담당</span>
      <span class="ac-val ac-owner">${esc(c.owner_name || '—')} 선생님</span>
    </div>
    <div class="ac-row">
      <span class="ac-lbl">공동 교사</span>
      <span class="ac-val ac-co">${co}</span>
    </div>
    <div class="ac-row">
      <span class="ac-lbl">반 코드<br><small class="ac-lbl-sub">학생 입장용</small></span>
      <span class="ac-val"><span class="codechip ac-code">${esc(c.join_code)}<button type="button" class="btn sm ghost" data-copy="${esc(c.join_code)}" title="반 코드 복사">복사</button></span></span>
    </div>
    <div class="stat ac-stat">
      <div><b>${Number(c.student_count) || 0}</b>학생</div>
      <div><b>${Number(c.writing_count) || 0}</b>질문·글</div>
      <div><b>${Number(c.quiz_count) || 0}</b>퀴즈</div>
    </div>
    ${pending > 0 ? `<div><span class="tag rose">승인 대기 ${pending}명</span></div>` : ''}
    <div class="ac-actions">
      <button type="button" class="btn sm primary ac-co-btn" data-ac-settings="${esc(c.id)}">👥 공동교사설정</button>
    </div>
  </article>`;
}

async function viewAllClasses(query) {
  renderTopbar('classes');
  await syncTeacherFlags();
  if (!store.teacher) return;
  const view = $('#view');
  if (!isListAdmin()) {
    view.innerHTML = `<div class="card study-lock">
      <div class="ico">🔒</div>
      <h2 style="margin:6px 0">운영진 전용 화면입니다</h2>
      <p class="small muted" style="margin:0 0 4px">전체 반 목록은 운영진(대표·운영자)만 볼 수 있어요.</p>
      <a class="btn ghost sm" href="#/teacher" style="margin-top:12px">← 내 반으로</a>
    </div>`;
    return;
  }
  const q0 = query || new URLSearchParams('');
  let filter = q0.get('f') === 'goyeose' ? 'goyeose' : (q0.get('f') === 'normal' ? 'normal' : 'all');
  let search = '';
  let rows = null;

  view.innerHTML = '<div class="empty"><span class="ico">🏫</span>불러오는 중…</div>';

  const drawList = () => {
    const box = $('#ac-list', view);
    if (!box) return;
    const all = rows || [];
    const q = search.trim().toLowerCase();
    const shown = all.filter((c) => {
      if (filter === 'goyeose' && !c.is_goyeose) return false;
      if (filter === 'normal' && c.is_goyeose) return false;
      if (!q) return true;
      const hay = [c.name, c.owner_name, c.join_code, (c.co_teacher_names || []).join(' '),
        c.goyeose_season, c.goyeose_stage].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    if (!shown.length) {
      box.innerHTML = `<div class="card empty"><span class="ico">🔍</span>${q
        ? `${esc(search.trim())} — 검색 결과가 없어요.`
        : '해당하는 반이 없어요.'}</div>`;
      return;
    }
    box.innerHTML = `<div class="grid c2 ac-grid">${shown.map(acCardHTML).join('')}</div>`;
    $$('[data-ac-settings]', box).forEach((b) => b.addEventListener('click', () => {
      const cls = (rows || []).find((c) => c.id === b.dataset.acSettings);
      if (!cls) return;
      openClassSettings(cls, () => { load(); });
    }));
    $$('[data-copy]', box).forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copy)));
  };

  const paint = () => {
    const all = rows || [];
    const total = all.length;
    const gCount = all.filter((c) => !!c.is_goyeose).length;
    const nCount = total - gCount;
    const coCount = all.filter((c) => (Number(c.co_teacher_count) || 0) > 0).length;
    const sy = window.scrollY || 0;
    view.innerHTML = `
      <div class="spread wrap ac-head">
        <div style="min-width:0">
          <a href="#/teacher" class="small muted">← 내 반</a>
          <div class="kicker muted small" style="display:block;margin-top:4px">운영진 전용 · 모든 선생님의 반</div>
          <h1 style="margin-top:2px">🏫 전체 반</h1>
        </div>
        <div class="row wrap">
          <button type="button" class="btn sm ghost" id="ac-refresh">🔄 새로고침</button>
        </div>
      </div>
      <div class="card tight ac-sum" id="ac-summary">
        <div class="ac-sum-row">
          <span class="ac-sum-item">🏫 전체 반 <b>${total}</b></span>
          <span class="ac-sum-item green">🌿 고여세 <b>${gCount}</b></span>
          <span class="ac-sum-item">일반 <b>${nCount}</b></span>
          <span class="ac-sum-item gold">👥 공동 교사 지정 <b>${coCount}</b>개 반</span>
        </div>
      </div>
      <div class="ac-tools">
        <div class="chips ac-filters" id="ac-filters">
          <button type="button" class="chip ${filter === 'all' ? 'on' : ''}" data-ac-filter="all">전체 <b>${total}</b></button>
          <button type="button" class="chip ${filter === 'goyeose' ? 'on' : ''}" data-ac-filter="goyeose">🌿 고여세 <b>${gCount}</b></button>
          <button type="button" class="chip ${filter === 'normal' ? 'on' : ''}" data-ac-filter="normal">일반 <b>${nCount}</b></button>
        </div>
        <label class="searchbox ac-search">
          <input type="text" id="ac-q" value="${esc(search)}" placeholder="반 이름 · 선생님 · 반 코드 검색" autocomplete="off" spellcheck="false" aria-label="반 이름 · 선생님 · 반 코드 검색">
        </label>
      </div>
      <p class="tiny muted ac-hint">🌿 고여세 반은 단계 순서대로, 일반 반은 최신 생성순으로 보여요.</p>
      <div id="ac-list"></div>`;

    $$('#ac-filters [data-ac-filter]', view).forEach((b) => b.addEventListener('click', () => {
      filter = b.dataset.acFilter;
      $$('#ac-filters [data-ac-filter]', view).forEach((x) => x.classList.toggle('on', x.dataset.acFilter === filter));
      drawList();
    }));
    const qInp = $('#ac-q', view);
    if (qInp) qInp.addEventListener('input', () => { search = qInp.value; drawList(); });
    const refresh = $('#ac-refresh', view);
    if (refresh) refresh.addEventListener('click', async () => { busy(refresh, true); await load(); });
    drawList();
    if (sy) { try { window.scrollTo(0, sy); } catch (e) { /* 무시 */ } }
  };

  const load = async () => {
    try {
      const all = await rpc('admin_class_list', targs(), 30000);
      rows = sortAllClasses(Array.isArray(all) ? all : []);
    } catch (e) {
      view.innerHTML = `<div class="card"><h3>전체 반을 불러오지 못했어요</h3>
        <p class="muted small">${esc(e.message || e)}</p>
        <div class="row wrap" style="margin-top:10px"><button class="btn primary" id="ac-retry" type="button">다시 시도</button>
        <a class="btn ghost" href="#/teacher">← 내 반</a></div></div>`;
      const rb = $('#ac-retry', view);
      if (rb) rb.addEventListener('click', () => viewAllClasses(q0));
      return;
    }
    paint();
  };
  await load();
}

/* ============================================================
   💬 교사 연구모임 (v136 · 2026-12-24)
   ------------------------------------------------------------
   · 지정된 연구모임 참여 교사(또는 운영진)만 열람·저장합니다.
     (학생 화면에는 메뉴가 없고, 서버 RPC 가 선생님 코드를 확인한 뒤
      참여 교사·운영진이 아니면 빈 결과/42501 로 막습니다.)
   · 회차(책·날짜·시간·분량·조/리더 메모) + 회차별 질문만 남깁니다.
   · 참여 교사 관리·새 연구모임은 운영진(is_admin) 전용입니다.
   ============================================================ */
function studyBookText(t) {
  const s = String(t || '').trim();
  if (!s) return '';
  return (s.startsWith('《') && s.endsWith('》')) ? s : `《${s}》`;
}
function studyHash(gid, rid) {
  return `#/teacher/study?g=${encodeURIComponent(gid || '')}${rid ? `&round=${encodeURIComponent(rid)}` : ''}`;
}

function studyReload() {
  const qs = (location.hash.split('?')[1] || '');
  return viewStudy(new URLSearchParams(qs));
}

async function viewStudy(query) {
  renderTopbar('study');
  await syncTeacherFlags();
  if (!store.teacher) return;
  const view = $('#view');
  const q = query || new URLSearchParams('');
  const gid = q.get('g') || null;
  const rid = q.get('round') || null;
  view.innerHTML = '<div class="empty"><span class="ico">💬</span>불러오는 중…</div>';
  let d;
  try {
    d = await rpc('study_overview', targs({ p_group_id: gid, p_round_id: rid }));
  } catch (e) {
    view.innerHTML = `<div class="card"><h3>연구모임을 불러오지 못했어요</h3><p class="muted small">${esc(e.message || e)}</p>
      <div class="row wrap" style="margin-top:10px"><button class="btn primary" id="st-retry" type="button">다시 시도</button>
      <a class="btn ghost" href="#/teacher">← 내 반</a></div></div>`;
    const rb = $('#st-retry', view);
    if (rb) rb.addEventListener('click', () => viewStudy(q));
    return;
  }
  if (!d || !d.allowed) {
    view.innerHTML = `
      <div class="card study-lock">
        <div class="ico">🔒</div>
        <h2 style="margin:6px 0">연구모임 참여 교사 전용 공간입니다</h2>
        <p class="small muted" style="margin:0 0 4px">연구모임에 지정된 선생님만 회차 일정과 질문을 볼 수 있어요.</p>
        <p class="tiny muted" style="margin:0 0 16px">참여가 필요하면 운영진(이지영 선생님)께 말씀해 주세요.</p>
        <a class="btn ghost sm" href="#/teacher">← 내 반으로</a>
      </div>`;
    return;
  }
  const groups = d.groups || [];
  const g = groups.find((x) => x.id === d.active_group_id) || groups[0];
  if (!g) {
    view.innerHTML = `<div class="card empty"><span class="ico">💬</span>아직 연구모임이 없어요.<br>
      <span class="small muted">${d.is_admin ? '＋ 새 연구모임으로 첫 모임을 만들어 보세요.' : '운영진이 연구모임을 만들면 여기에 보여요.'}</span>
      ${d.is_admin ? '<div style="margin-top:12px"><button type="button" class="btn primary" id="st-new-group">＋ 새 연구모임</button></div>' : ''}</div>`;
    const ngb = $('#st-new-group', view);
    if (ngb) ngb.addEventListener('click', () => openStudyGroupForm(null, (ng) => { location.hash = studyHash(ng.id); }));
    return;
  }
  const rounds = d.rounds || [];
  const isAdmin = !!d.is_admin;
  if (rid) {
    const round = rounds.find((x) => x.id === d.active_round_id) || null;
    return paintStudyRound(view, d, g, rounds, round, isAdmin);
  }
  return paintStudyList(view, d, g, rounds, isAdmin);
}

function studyRoundCardHTML(r, gid) {
  const dateTxt = r.date ? fmtEventDate(r.date, true) : '날짜 미정';
  const qn = Number(r.q_count) || 0;
  return `<a class="card study-round" href="${studyHash(gid, r.id)}">
    <div class="study-round-top">
      <span class="study-round-no">${Number(r.round_no) || ''}회차</span>
      <span class="study-counts"><span class="tag navy">❓ 질문 ${qn}건</span></span>
    </div>
    <div class="study-date">📅 ${esc(dateTxt)}${(r.time_text || '').trim() ? ` · 🕗 ${esc(r.time_text)}` : ''}</div>
    <div class="study-book">${(r.book_title || '').trim() ? `📖 ${esc(studyBookText(r.book_title))}` : '<span class="muted" style="font-family:inherit;font-size:14px">📖 도서 미정</span>'}${(r.book_amount || '').trim() ? ` <span class="tiny muted" style="font-family:inherit">${esc(r.book_amount)}</span>` : ''}</div>
    ${(r.leader_note || '').trim() ? `<div class="study-leader tiny muted">🧩 ${esc(r.leader_note)}</div>` : ''}
  </a>`;
}

function paintStudyList(view, d, g, rounds, isAdmin) {
  const gid = g.id;
  const groups = d.groups || [];
  const qTotal = rounds.reduce((s, r) => s + (Number(r.q_count) || 0), 0);
  view.innerHTML = `
    <div class="spread wrap study-head">
      <div>
        <span class="kicker muted small">${esc(d.teacher_name || '')} 선생님의 연구모임</span>
        <h1 style="margin-top:2px">💬 교사 연구모임</h1>
      </div>
      <div class="row wrap">
        ${isAdmin ? '<button type="button" class="btn sm ghost" id="st-members">👥 참여 교사 관리</button>' : ''}
        ${isAdmin ? '<button type="button" class="btn sm ghost" id="st-new-group">＋ 새 연구모임</button>' : ''}
        <button type="button" class="btn sm primary" id="st-new-round">＋ 회차 추가</button>
      </div>
    </div>
    ${groups.length > 1 ? `<div class="chips" id="st-groups" style="margin:0 0 12px">
      ${groups.map((x) => `<button type="button" class="chip ${x.id === gid ? 'on' : ''}" data-st-group="${esc(x.id)}">${esc(x.title)} <b>${Number(x.round_count) || 0}</b></button>`).join('')}
    </div>` : ''}
    <div class="card tight study-group-card">
      <div class="spread wrap">
        <div style="min-width:0">
          <h2 style="margin:0;font-size:21px">${esc(g.title)}</h2>
          ${(g.note || '').trim() ? `<p class="tiny muted" style="margin:4px 0 0">${esc(g.note)}</p>` : ''}
        </div>
        ${isAdmin ? '<button type="button" class="btn sm ghost" id="st-edit-group">✏️ 모임 정보</button>' : ''}
      </div>
      <div class="row wrap study-meta">
        <span class="tag navy">📅 회차 ${rounds.length}</span>
        <span class="tag green">👥 참여 교사 ${Number(g.member_count) || 0}명</span>
        <span class="tag gold">❓ 질문 ${qTotal}건</span>
      </div>
    </div>
    <div class="stack study-rounds" id="st-rounds">
      ${rounds.length ? rounds.map((r) => studyRoundCardHTML(r, gid)).join('')
        : `<div class="card empty"><span class="ico">📅</span>아직 회차가 없어요.<br><span class="small muted">＋ 회차 추가로 첫 회차를 넣어 보세요.</span></div>`}
    </div>`;

  $$('[data-st-group]', view).forEach((b) => b.addEventListener('click', () => { location.hash = studyHash(b.dataset.stGroup); }));
  const newRoundBtn = $('#st-new-round', view);
  if (newRoundBtn) newRoundBtn.addEventListener('click', () => openStudyRoundForm({
    group: g,
    nextNo: rounds.reduce((m, r) => Math.max(m, Number(r.round_no) || 0), 0) + 1,
    onSaved: () => studyReload(),
  }));
  const membersBtn = $('#st-members', view);
  if (membersBtn) membersBtn.addEventListener('click', () => openStudyMembers(g, () => studyReload()));
  const newGroupBtn = $('#st-new-group', view);
  if (newGroupBtn) newGroupBtn.addEventListener('click', () => openStudyGroupForm(null, (ng) => { location.hash = studyHash(ng.id); }));
  const editGroupBtn = $('#st-edit-group', view);
  if (editGroupBtn) editGroupBtn.addEventListener('click', () => openStudyGroupForm(g, () => studyReload()));
}

function studyEntryHTML(e) {
  const when = fmtNoticeWhen(e.updated_at || e.created_at);
  const edited = e.updated_at && e.created_at && String(e.updated_at) !== String(e.created_at);
  return `<div class="card tight study-entry" data-entry="${esc(e.id)}">
    <div class="spread wrap" style="gap:6px">
      <div class="row wrap" style="gap:6px">
        <b class="study-author">${esc(e.author_name || '선생님')}</b>
        <span class="tiny muted">${esc(when)}${edited ? ' · 수정됨' : ''}</span>
        ${(e.page || '').trim() ? `<span class="tag gold">p.${esc(e.page)}</span>` : ''}
      </div>
      <div class="row" style="gap:4px">
        ${e.can_edit ? `<button type="button" class="btn sm ghost" data-st-edit="${esc(e.id)}">✏️ 수정</button><button type="button" class="btn sm ghost" data-st-del="${esc(e.id)}" style="color:var(--rose)">🗑 삭제</button>` : ''}
      </div>
    </div>
    <div class="study-content">${esc(e.content)}</div>
  </div>`;
}

/* ---------- 연구모임 질문 보기 차례 (v140 · 2026-12-28) ----------
   ↓ 최신순(기본) · 📖 쪽수별(숫자 오름차순 · '12-15'는 12 기준 · 쪽수 없음은 맨 뒤)
   · 가 이름별(작성자 가나다순 · 같은 선생님 질문끼리 묶고 그 안은 쪽수순 · 이름 없음은 맨 뒤) */
const STUDY_SORTS = [
  { key: 'recent', label: '↓ 최신순' },
  { key: 'page', label: '📖 쪽수별' },
  { key: 'name', label: '가 이름별' },
];
function studySortNormalize(v) {
  return (v === 'page' || v === 'name') ? v : 'recent';
}
function studySortFromHash() {
  try {
    const raw = location.hash.split('?')[1] || '';
    return studySortNormalize(new URLSearchParams(raw).get('sort'));
  } catch (e) { return 'recent'; }
}
/* 고른 차례를 주소의 sort= 에 남겨, 질문을 고치거나 지워 새로 그려도 그 차례가 유지되게 합니다. */
function syncStudySortHash(mode) {
  try {
    const u = new URL(location.href);
    const hp = u.hash.split('?');
    const p = new URLSearchParams(hp[1] || '');
    if (mode === 'recent') p.delete('sort'); else p.set('sort', mode);
    const s = p.toString();
    u.hash = `${hp[0]}${s ? `?${s}` : ''}`;
    history.replaceState(null, '', u.toString());
  } catch (e) { /* 주소를 못 바꿔도 화면은 그대로 */ }
}
function studySortHint(mode) {
  if (mode === 'page') return '쪽수가 작은 질문부터 · 쪽수 없는 질문은 맨 뒤';
  if (mode === 'name') return '이름 가나다순 · 같은 선생님 질문을 모아서 (그 안은 쪽수순)';
  return '새로 남긴 질문부터';
}
/* '12', '12-15', '12~15쪽', 'p.12' 어디서든 첫 숫자 하나만 — 쪽수 순서에 씁니다. */
function studyPageNo(e) {
  const m = String((e && e.page) || '').match(/(\d+)/);
  return m ? Number(m[1]) : null;
}
function studyAuthorName(e) {
  return String((e && e.author_name) || '').trim();
}
function studyEntryCmpPage(a, b) {
  const pa = studyPageNo(a), pb = studyPageNo(b);
  if (pa === pb) return 0;
  if (pa === null) return 1;
  if (pb === null) return -1;
  return pa - pb;
}
function studyEntryCmpOldest(a, b) {
  return String(a.created_at || '').localeCompare(String(b.created_at || ''))
    || String(a.id || '').localeCompare(String(b.id || ''));
}
function studySortEntries(list, mode) {
  const arr = (list || []).slice();
  if (mode === 'page') {
    /* 쪽수 오름차순 → 같은 쪽수면 쓴 시각(작성순) */
    arr.sort((a, b) => studyEntryCmpPage(a, b) || studyEntryCmpOldest(a, b));
  } else if (mode === 'name') {
    /* 이름 가나다순(이름 없음은 맨 뒤) → 같은 이름 안은 쪽수순 → 쓴 시각 */
    arr.sort((a, b) => {
      const na = studyAuthorName(a), nb = studyAuthorName(b);
      if (!na !== !nb) return na ? -1 : 1;
      const c = na.localeCompare(nb, 'ko');
      if (c) return c;
      return studyEntryCmpPage(a, b) || studyEntryCmpOldest(a, b);
    });
  } else {
    /* 최신순 — 새로 남긴 질문부터 */
    arr.sort((a, b) => -studyEntryCmpOldest(a, b));
  }
  return arr;
}
function studyEntriesHTML(entries, mode) {
  const list = entries || [];
  if (!list.length) {
    return '<div class="card empty study-empty">아직 남긴 질문이 없어요.<br><span class="small">위의 ✍️ 질문 남기기 칸에서 첫 질문을 남겨 보세요.</span></div>';
  }
  const sorted = studySortEntries(list, mode);
  if (mode !== 'name') return sorted.map(studyEntryHTML).join('');
  const groups = [];
  sorted.forEach((e) => {
    const key = studyAuthorName(e);
    let gr = groups[groups.length - 1];
    if (!gr || gr.key !== key) { gr = { key, name: key || '선생님', items: [] }; groups.push(gr); }
    gr.items.push(e);
  });
  return groups.map((gr) => `
    <section class="study-namegroup">
      <div class="study-namehead">
        <span class="avatar">${esc(gr.name.slice(0, 1))}</span>
        <b class="study-name-t">${esc(gr.name)}</b>
        <span class="tiny muted">질문 ${gr.items.length}건</span>
      </div>
      <div class="study-nameitems">${gr.items.map(studyEntryHTML).join('')}</div>
    </section>`).join('');
}

/* ---------- 🔒 연구모임 질문 열람 잠금 (v141 · 2026-12-28) ----------
   본인이 이 회차에 질문을 남기기 전에는 서버(study_overview)가 다른 선생님 질문을
   내려 보내지 않습니다(entries_locked: true · entries: [] · 운영진은 예외).
   그때는 정렬 칩과 질문 목록 대신 평면 잠금 안내 카드를 보여 주고,
   질문 목록 맨 위의 ✍️ 질문 남기기 폼은 그대로 둡니다 (v143).
   질문을 저장하면 서버에서 다시 받아 목록을 그 자리에서 그리고 즉시 열립니다. */
function studyLockCardHTML(qCount) {
  const n = Math.max(0, Number(qCount) || 0);
  const body = n > 0
    ? `다른 선생님 질문 ${n}건이 올라와 있어요. 먼저 내 질문을 남기시면 모든 질문을 확인하실 수 있어요.`
    : '아직 올라온 질문이 없어요. 첫 질문을 남겨 보세요.';
  return `<div class="card study-qlock" id="st-lock">
    <h3 class="study-qlock-t">🔒 내 질문을 남기면 열려요</h3>
    <p class="study-qlock-body">${esc(body)}</p>
  </div>`;
}

/* ---------- 👥 스탭 전용 질문 제출 현황 (v144 · 2026-12-29) ----------
   서버(study_overview)가 스탭 — 운영진(is_admin) + 잠금 예외 이은경·조선미 — 에게만
   is_staff: true · members(참여 교사 명단)를 내려 줍니다. 일반 참여 교사 응답에는
   is_staff: false · members: null 이라 이 카드는 화면에 아예 만들어지지 않습니다.
   · 올린 사람: 이 회차 질문이 1건 이상인 참여 교사 — 질문 많은 순 → 이름 가나다순
   · 아직 안 올린 사람: 명단에 있지만 이 회차 질문이 0건인 참여 교사 — 이름 가나다순
   작성자 맞추기: teacher_id 먼저, 없거나 명단 밖 이름이면 작성자 이름(공백 제거)으로.
   (이름이 같은 참여 교사가 둘이면 teacher_id 가 있는 질문은 정확히 갈리고, teacher_id 가
    없는 옛 질문만 이름이 같은 첫 참여 교사에게 붙습니다.)
   명단 밖 작성자(운영진·게스트 등)는 따로 적어 주고 올림/미제출 인원(N+M=명단 인원)에는 넣지 않습니다. */
/* ---------- 🔍 제출 현황 이름 누르면 그 선생님 질문만 (v145 · 2026-12-29) ----------
   · '질문 올린 사람' 이름 칩을 누르면 그 선생님 질문만 질문 목록에 보여 줍니다.
   · 같은 이름을 다시 누르거나 목록 위 '전체 보기'를 누르면 모든 질문으로 돌아옵니다.
   · 작성자 맞추기는 제출 현황 건수 세기와 똑같이 teacher_id 먼저 → 작성자 이름(trim).
     그래서 칩에 적힌 건수와 걸러 낸 질문 수가 항상 같습니다.
   · 정렬(최신순·쪽수별·이름별)은 거른 목록에도 그대로 적용됩니다. */
function studyRosterIndex(members) {
  const rows = [];
  const byId = new Map();
  const byName = new Map();
  (members || []).forEach((m) => {
    const id = m && m.id ? String(m.id) : '';
    const name = String((m && m.name) || '').trim();
    if (!id || !name) return;
    const row = { id, name };
    rows.push(row);
    byId.set(id, row);
    if (!byName.has(name)) byName.set(name, row);
  });
  return { rows, byId, byName };
}
function studyRosterHit(idx, e) {
  const tid = e && e.teacher_id ? String(e.teacher_id) : '';
  const nm = String((e && e.author_name) || '').trim();
  let hit = tid ? idx.byId.get(tid) : null;
  if (!hit && nm) hit = idx.byName.get(nm) || null;
  return hit || null;
}
function studyRosterEntryInPick(members, e, pick) {
  if (!pick || !pick.id) return false;
  const hit = studyRosterHit(studyRosterIndex(members), e);
  return !!hit && hit.id === String(pick.id);
}
function studyRosterEntriesFor(members, entries, pick) {
  if (!pick || !pick.id) return entries || [];
  const idx = studyRosterIndex(members);
  return (entries || []).filter((e) => {
    const hit = studyRosterHit(idx, e);
    return !!hit && hit.id === String(pick.id);
  });
}
function studyRosterCompute(members, entries) {
  const idx = studyRosterIndex(members);
  const counts = new Map();
  idx.rows.forEach((x) => counts.set(x.id, 0));
  const extras = new Map();
  (entries || []).forEach((e) => {
    const hit = studyRosterHit(idx, e);
    if (hit) { counts.set(hit.id, (counts.get(hit.id) || 0) + 1); return; }
    const tid = e && e.teacher_id ? String(e.teacher_id) : '';
    const nm = String((e && e.author_name) || '').trim();
    const key = tid || `name:${nm}`;
    const x = extras.get(key) || { name: nm || '이름 없음', count: 0 };
    x.count += 1;
    extras.set(key, x);
  });
  const rows = idx.rows.map((x) => ({ id: x.id, name: x.name, count: counts.get(x.id) || 0 }));
  const byCountName = (a, b) => (b.count - a.count) || a.name.localeCompare(b.name, 'ko');
  const byNameKo = (a, b) => a.name.localeCompare(b.name, 'ko');
  return {
    posted: rows.filter((x) => x.count > 0).sort(byCountName),
    missing: rows.filter((x) => x.count === 0).sort(byNameKo),
    extras: Array.from(extras.values()).sort(byCountName),
    total: rows.length,
  };
}
/* 미제출 명단 복사 — 카톡에 그대로 붙여넣을 수 있는 순수 텍스트(별표 같은 표시 없음) */
function studyRosterMissingText(round, data) {
  const no = round && round.round_no != null ? `${Number(round.round_no)}회차` : '이번 회차';
  return `${no} 질문 아직 안 올린 선생님 ${data.missing.length}명\n${data.missing.map((x) => x.name).join(', ')}`;
}
function studyRosterHTML(round, data, open, pick) {
  const pickId = (pick && pick.id) ? String(pick.id) : '';
  const postedHtml = data.posted.length
    ? data.posted.map((x) => {
        const on = !!pickId && x.id === pickId;
        return `<button type="button" class="study-rchip study-rpick${on ? ' on' : ''}" data-st-pick="${esc(x.id)}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${esc(x.name)} 선생님 질문 ${x.count}건만 보기${on ? ' — 다시 누르면 전체 보기' : ''}"><b>${esc(x.name)}</b><span class="study-rn">${x.count}건</span></button>`;
      }).join('')
    : '<span class="tiny muted">아직 질문을 올린 선생님이 없어요.</span>';
  const missingHtml = data.missing.length
    ? data.missing.map((x) => `<span class="study-rchip miss">${esc(x.name)}</span>`).join('')
    : '<span class="tiny muted">모두 질문을 올렸어요 🎉</span>';
  const extraNote = data.extras.length
    ? `<p class="tiny muted study-rextra">참여 교사 명단 밖 작성자: ${data.extras.map((x) => `${esc(x.name)} ${x.count}건`).join(' · ')}</p>`
    : '';
  const body = open ? `<div class="study-rbody" id="st-roster-body">
      <div class="study-rsec">
        <div class="study-rsec-head">
          <div class="study-rsec-t">질문 올린 사람 <b>${data.posted.length}명</b></div>
          ${data.posted.length ? '<span class="tiny muted study-rhint">이름을 누르면 그 선생님 질문만 봐요</span>' : ''}
        </div>
        <div class="study-rlist" id="st-roster-posted">${postedHtml}</div>
      </div>
      <div class="study-rsec">
        <div class="study-rsec-head">
          <div class="study-rsec-t">아직 안 올린 사람 <b>${data.missing.length}명</b></div>
          ${data.missing.length ? '<button type="button" class="btn sm ghost study-rcopy" id="st-roster-copy">미제출 명단 복사</button>' : ''}
        </div>
        <div class="study-rlist" id="st-roster-missing">${missingHtml}</div>
      </div>
      ${extraNote}
      <p class="tiny muted study-rfoot">이 회차 질문 기준 · 참여 교사 ${data.total}명 · 스탭에게만 보여요</p>
    </div>` : '';
  return `<button type="button" class="study-rhead" id="st-roster-toggle" aria-expanded="${open ? 'true' : 'false'}" aria-controls="st-roster-body" aria-label="스탭 전용 질문 제출 현황 ${open ? '접기' : '펼치기'}">
      <span class="study-rhead-l"><span class="tag navy">스탭 전용</span><span class="study-rtitle">질문 제출 현황</span></span>
      <span class="study-rcounts"><span class="study-rok">올림 <b>${data.posted.length}</b></span><span class="study-rsep">·</span><span class="study-rno">미제출 <b>${data.missing.length}</b></span><span class="study-rcaret">${open ? '▴' : '▾'}</span></span>
    </button>${body}`;
}

/* ---------- 📋 연구모임 질문 한꺼번에 올리기 (v146 · 2026-12-29) ----------
   선생님이 카톡·메모에 적어 둔 질문 여러 개를 한 번에 붙여넣으면 줄 앞의 쪽수 표기를
   기준으로 질문을 나눠 미리보기 카드로 보여 주고, 고친 뒤 'N건 한 번에 올리기'로
   기존 study_entry_save 를 한 건씩 차례로 저장합니다. (작성자는 로그인한 선생님 본인 · DB 변경 없음)

   나누는 규칙 — 줄 앞의 쪽수 표기가 새 질문의 시작:
     '12p 내용' · '12P 내용' · 'p.12 내용' · 'p12 내용' · 'P. 12 내용'
     '12쪽 내용' · '12 페이지 내용' · '12~14쪽 내용' · '[12p] 내용' · '(12p) 내용' · '[p.32] 내용'
     '1. 12p 내용' · '1) p.24 내용' · '- 32쪽 내용' · '• 51p 내용' (번호·기호 목록 뒤의 쪽수)
     'CQ)130 내용' → page 130 · content 'CQ) 내용' (다른 선생님 저장 관례와 같은 'CQ) ' 접두)
     '24 내용' → page 24 (단위 없이 줄 앞에 온 숫자 · 1~999)
     '12p' 만 한 줄에 적히면 → 다음 줄부터가 그 질문의 내용
   · 쪽수 표기가 없는 줄은 앞 질문에 이어 붙여 한 건으로 보존합니다(줄바꿈 유지 · CQ·메모 여러 줄).
   · 빈 줄과 구분선(--- === *** ~~~)은 무시합니다.
   · 첫 쪽수 표기보다 앞에 온 줄은 page 빈값의 한 건이 됩니다.
   · 쪽수 표기가 하나도 없는 글은 빈 줄로 나뉜 덩어리마다(빈 줄이 없으면 줄마다) page 빈값 한 건. */
const STUDY_BULK_HINT = '쪽수로 시작하는 줄마다 질문을 나눠요 — 12p · p.12 · 12쪽 · [12p] …';
function studyBulkNormLine(s) {
  return String(s == null ? '' : s)
    .replace(/\u00A0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/．/g, '.').replace(/（/g, '(').replace(/）/g, ')').replace(/［/g, '[').replace(/］/g, ']')
    .replace(/[～∼]/g, '~')
    .replace(/\s+$/, '');
}
/* 빈 줄이거나 글자·숫자가 하나도 없는 구분선(--- === *** ~~~ ···)이면 true */
function studyBulkIsSep(line) {
  const t = String(line == null ? '' : line).trim();
  if (!t) return true;
  if (/[0-9A-Za-z가-힣]/.test(t)) return false;
  return /^[-=_*~·•▪◦‣─━―—–.…⋯※★☆◆◇■□●○\s]+$/.test(t);
}
function studyBulkPageStr(a, b) {
  const n1 = String(Number(a));
  if (b === undefined || b === null || b === '') return n1;
  return `${n1}~${String(Number(b))}`;
}
function studyBulkTrimRest(after) {
  return String(after || '').replace(/^[\s:.,)\]}·•\-–—]+/, '').trim();
}
/* 줄 앞에서 쪽수 표기 하나를 떼어 냅니다 — 맞으면 { page, rest }, 아니면 null */
function studyBulkPageAt(s) {
  const t = String(s || '').replace(/^\s+/, '');
  let m;
  /* [12p] · (12p) · [p.32] · [12쪽] · (p.12~14) */
  m = t.match(/^[\[(]\s*[pP]\s*\.?\s*(\d{1,4})(?:\s*[~\-–]\s*(\d{1,4}))?\s*(?:쪽|페이지|page)?\s*[\])]\s*([\s\S]*)$/);
  if (m) return { page: studyBulkPageStr(m[1], m[2]), rest: studyBulkTrimRest(m[3]) };
  m = t.match(/^[\[(]\s*(\d{1,4})(?:\s*[~\-–]\s*(\d{1,4}))?\s*(?:쪽|페이지|page|[pP])\s*[\])]\s*([\s\S]*)$/);
  if (m && Number(m[1]) > 0) return { page: studyBulkPageStr(m[1], m[2]), rest: studyBulkTrimRest(m[3]) };
  /* p.12 · p12 · P. 12 · p.12~14 */
  m = t.match(/^[pP]\s*\.?\s*(\d{1,4})(?:\s*[~\-–]\s*(\d{1,4}))?/);
  if (m && Number(m[1]) > 0) {
    const after = t.slice(m[0].length);
    if (after === '' || /^[\s:.,)\]]/.test(after)) {
      return { page: studyBulkPageStr(m[1], m[2]), rest: studyBulkTrimRest(after) };
    }
  }
  /* 12p · 12P · 12쪽 · 12 페이지 · 12~14쪽 */
  m = t.match(/^(\d{1,4})(?:\s*[~\-–]\s*(\d{1,4}))?\s*(?:쪽|페이지|page|p|P)(?=$|[\s:.,)\]\-–—])/);
  if (m && Number(m[1]) > 0) {
    return { page: studyBulkPageStr(m[1], m[2]), rest: studyBulkTrimRest(t.slice(m[0].length)) };
  }
  /* 24 내용 — 단위 없이 줄 앞에 온 숫자(뒤에 마침표·괄호가 붙은 '1. …' 목록 번호는 제외) */
  m = t.match(/^(\d{1,3})(?=\s|$)\s*([\s\S]*)$/);
  if (m && Number(m[1]) > 0) return { page: String(Number(m[1])), rest: studyBulkTrimRest(m[2]) };
  return null;
}
function studyBulkHeaderCore(s) {
  const direct = studyBulkPageAt(s);
  if (direct) return direct;
  /* 'CQ)130 내용' → page 130 · content 'CQ) 내용' */
  const tm = String(s || '').match(/^([A-Za-z가-힣]{1,6})\s*[)\]]\s*([\s\S]+)$/);
  if (tm) {
    const inner = studyBulkPageAt(tm[2]);
    if (inner) {
      const tag = tm[1];
      return { page: inner.page, rest: inner.rest ? `${tag}) ${inner.rest}` : `${tag})` };
    }
  }
  return null;
}
/* 쪽수 머리글 줄이면 { page, rest } — 아니면 null */
function studyBulkHeader(line) {
  const s = String(line == null ? '' : line).trim();
  if (!s) return null;
  /* 번호·기호 목록 표시 한 번 벗기기 — '1. 12p …' · '1) p.24 …' · '- 32쪽 …' · '• 51p …' */
  const lm = s.match(/^(?:[-•*·▪◦‣–—]\s+|\(?\d{1,2}[.)]\s+)/);
  if (lm) {
    const after = s.slice(lm[0].length).trim();
    if (!after) return null;
    return studyBulkHeaderCore(after);
  }
  return studyBulkHeaderCore(s);
}
function studyBulkClean(lines) {
  const arr = (lines || []).map((x) => String(x == null ? '' : x).replace(/\s+$/, ''));
  while (arr.length && !arr[0].trim()) arr.shift();
  while (arr.length && !arr[arr.length - 1].trim()) arr.pop();
  if (!arr.length) return '';
  return arr.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
function studyBulkParse(text) {
  const raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  const lines = raw.split('\n').map(studyBulkNormLine);
  const items = [];
  const pre = [];
  let cur = null;
  let headers = 0;
  const flush = () => {
    if (!cur) return;
    const content = studyBulkClean(cur.lines);
    if (content || cur.page) items.push({ page: cur.page || '', content });
    cur = null;
  };
  lines.forEach((ln) => {
    const t = ln.trim();
    if (studyBulkIsSep(t)) {
      if (cur) cur.lines.push(''); else pre.push('');
      return;
    }
    const h = studyBulkHeader(t);
    if (h) {
      flush();
      cur = { page: h.page || '', lines: h.rest ? [h.rest] : [] };
      headers += 1;
      return;
    }
    if (cur) cur.lines.push(t); else pre.push(t);
  });
  flush();
  if (pre.length) {
    if (headers) {
      /* 첫 쪽수 표기 앞에 온 쪽수 없는 질문 → page 빈값 한 건 */
      const c = studyBulkClean(pre);
      if (c) items.unshift({ page: '', content: c });
    } else {
      /* 쪽수 표기가 하나도 없는 글 — 빈 줄로 나뉜 덩어리마다, 빈 줄이 없으면 줄마다 */
      const blocks = [];
      let b = [];
      pre.forEach((t) => {
        if (!t) { if (b.length) { blocks.push(b); b = []; } } else b.push(t);
      });
      if (b.length) blocks.push(b);
      if (blocks.length > 1) {
        blocks.forEach((bl) => { const c = studyBulkClean(bl); if (c) items.push({ page: '', content: c }); });
      } else {
        pre.forEach((t) => { const c = studyBulkClean([t]); if (c) items.push({ page: '', content: c }); });
      }
    }
  }
  return items;
}

function paintStudyRound(view, d, g, rounds, r, isAdmin) {
  const gid = g.id;
  if (!r) {
    view.innerHTML = `<div class="card empty"><span class="ico">🧭</span>회차를 찾을 수 없어요.<br>
      <a class="btn sm ghost" style="margin-top:10px" href="${studyHash(gid)}">← 회차 목록</a></div>`;
    return;
  }
  /* ---------- ✍️ 질문 남기기 위쪽 이동 + 이어서 쓰기 (v143 · 2026-12-29) ----------
     질문 목록이 길어져도 작성 칸이 묻히지 않게 '질문 남기기' 버튼과 입력 폼을
     '❓ 질문 N건' 바로 아래, 목록 맨 위에 둡니다.
     · 폼을 펼친 상태에서 '올리고 계속 쓰기' → 저장 뒤 입력칸을 비우고 자동 포커스 (이어서 쭉쭉)
     · '질문 남기기' → 저장하고 폼을 접어 목록으로
     · 머리글의 '닫기' → 저장하지 않고 접기 (새 질문에 쓰던 내용은 그대로 남아 있음)
     · 저장·삭제 뒤에는 studyReload() 대신 study_overview 를 다시 받아 목록·잠금·건수만
       그 자리에서 다시 그립니다. (v141 잠금 해제·재잠금, v140 정렬 차례, 수정·삭제 그대로) */
  let entries = (d.entries || []).filter((e) => e.kind === '질문');
  /* 서버가 entries_locked: true 를 주면 잠금 화면 (운영진은 서버가 항상 false 로 줌) */
  let locked = (d.entries_locked === true) && !isAdmin;
  let sortMode = studySortFromHash();
  /* 잠긴 참여 교사는 첫 질문을 바로 남길 수 있게 폼을 펼쳐 둡니다. */
  let formOpen = locked;
  let editingId = null;
  let saving = false;
  let savedCount = 0;
  let submitIntent = 'save';
  /* 스탭 전용 질문 제출 현황 (v144) — 서버가 스탭에게만 is_staff: true · members 를 줍니다.
     일반 참여 교사면 isStaff=false · staffMembers=null → #st-roster 요소 자체를 만들지 않습니다. */
  let isStaff = d.is_staff === true;
  let staffMembers = (isStaff && Array.isArray(d.members)) ? d.members : null;
  let rosterOpen = false;
  /* v145 — 제출 현황에서 고른 선생님 이름 {id, name}. null 이면 전체 질문 */
  let authorFilter = null;
  const rosterOn = () => !!(isStaff && staffMembers && staffMembers.length);

  const qCountNow = () => (locked ? Math.max(0, Number(r.q_count) || 0) : entries.length);

  view.innerHTML = `
    <div class="study-detail-bar">
      <a class="btn sm ghost" href="${studyHash(gid)}">← 회차 목록</a>
      <div class="row wrap">
        <button type="button" class="btn sm ghost" id="st-round-edit">✏️ 회차 수정</button>
        <button type="button" class="btn sm ghost" id="st-round-del" style="color:var(--rose)">🗑 회차 삭제</button>
      </div>
    </div>
    <div class="card study-round-detail">
      <div class="study-round-top">
        <span class="study-round-no big">${Number(r.round_no) || ''}회차</span>
        <span class="tiny muted">${esc(g.title)}</span>
      </div>
      ${(r.book_title || '').trim() ? `<h2>${esc(studyBookText(r.book_title))}</h2>` : '<h2 style="font-family:inherit;font-size:17px;font-weight:400;color:var(--muted)">도서 미정</h2>'}
      ${(r.book_amount || '').trim() ? `<div class="small muted" style="margin-bottom:4px">📚 ${esc(r.book_amount)}</div>` : ''}
      <div class="small muted">📅 ${r.date ? esc(fmtEventDate(r.date, true)) : '날짜 미정'}${(r.time_text || '').trim() ? ` · 🕗 ${esc(r.time_text)}` : ''}</div>
      ${(r.leader_note || '').trim() ? `<div class="tiny muted" style="margin-top:6px">🧩 ${esc(r.leader_note)}</div>` : ''}
    </div>
    ${rosterOn() ? '<section class="study-roster" id="st-roster" aria-label="스탭 전용 질문 제출 현황"></section>' : ''}
    <div class="study-qheadrow">
      <h2 class="study-qhead">❓ 질문 <span class="tiny muted" style="font-family:'Gowun Dodum',sans-serif" id="st-qcount">${qCountNow()}건</span></h2>
      <button type="button" class="btn primary study-openbtn${formOpen ? ' hide' : ''}" id="st-open-form">✍️ 질문 남기기</button>
    </div>
    <form class="card study-form${formOpen ? '' : ' hide'}" id="st-form" novalidate>
      <div class="spread wrap" style="gap:6px">
        <b id="st-form-title" style="font-family:'Jua',sans-serif;font-weight:400;font-size:19px;color:var(--navy)">✍️ 질문 남기기</b>
        <div class="row" style="gap:6px;align-items:center">
          <span class="tiny muted" id="st-form-who">${esc(d.teacher_name || '')} 선생님 이름으로 저장돼요</span>
          <button type="button" class="btn sm ghost" id="st-close-form">닫기</button>
        </div>
      </div>
      <div class="study-modetabs" id="st-modes" role="tablist" aria-label="질문 올리는 방법">
        <button type="button" class="study-modetab on" id="st-mode-one" role="tab" aria-selected="true" data-st-mode="one">하나씩 올리기</button>
        <button type="button" class="study-modetab" id="st-mode-many" role="tab" aria-selected="false" data-st-mode="many">한꺼번에 올리기</button>
      </div>
      <div class="study-pane" id="st-pane-one" role="tabpanel" aria-labelledby="st-mode-one">
        <label class="field" style="margin-top:10px;margin-bottom:10px"><span>쪽수 <span class="tiny">(선택)</span></span>
          <input id="st-page" type="text" inputmode="numeric" placeholder="예: 48 / 10~20쪽">
        </label>
        <div class="field" style="margin-bottom:8px">
          <div class="field-head"><span>질문 내용</span></div>
          <textarea id="st-content" style="min-height:120px" placeholder="함께 나눌 질문을 적어 주세요." required></textarea>
        </div>
        <div class="study-form-actions">
          <button type="button" class="btn sm ghost hide" id="st-cancel-edit">수정 취소</button>
          <span class="grow"></span>
          <div class="row" style="gap:8px">
            <button type="submit" class="btn" id="st-save">질문 남기기</button>
            <button type="submit" class="btn primary hide" id="st-save-next">올리고 계속 쓰기</button>
          </div>
        </div>
        <p class="tiny muted study-form-tip" id="st-form-tip">‘올리고 계속 쓰기’로 남기면 입력칸이 그대로 열려 있어 다음 질문을 이어서 쓸 수 있어요 · ‘질문 남기기’는 저장하고 폼을 접어요.</p>
      </div>
      <div class="study-pane hide" id="st-pane-many" role="tabpanel" aria-labelledby="st-mode-many">
        <div class="field" style="margin-top:10px;margin-bottom:8px">
          <div class="field-head"><span>붙여넣을 질문</span></div>
          <textarea id="st-bulk-text" style="min-height:140px" placeholder="카톡·메모에 적어 둔 질문을 그대로 붙여넣으세요.&#10;예) 12p 왜 역사를 공부할 때…&#10;     23p 선사시대부터 내려온 지혜는…"></textarea>
        </div>
        <div class="study-bulk-bar">
          <button type="button" class="btn primary" id="st-bulk-parse">미리보기 나누기</button>
          <span class="tiny muted study-bulk-hint" id="st-bulk-hint">${STUDY_BULK_HINT}</span>
        </div>
        <div class="study-bulk-list" id="st-bulk-preview"></div>
        <div class="study-form-actions study-bulk-actions hide" id="st-bulk-actions">
          <span class="tiny muted study-bulk-prog" id="st-bulk-prog" role="status" aria-live="polite"></span>
          <span class="grow"></span>
          <button type="button" class="btn primary" id="st-bulk-save">한 번에 올리기</button>
        </div>
        <p class="tiny muted study-form-tip" id="st-bulk-tip">쪽수로 시작하는 줄마다 한 건씩 나눠요 · 쪽수 표기가 없는 줄은 앞 질문에 이어 붙여요 · 저장은 한 건씩 차례로 올라가요.</p>
      </div>
    </form>
    <div id="st-listzone"></div>`;

  const formEl = $('#st-form', view);
  const openBtn = $('#st-open-form', view);
  const ta = $('#st-content', view);
  const pageEl = $('#st-page', view);
  const titleEl = $('#st-form-title', view);
  const saveBtn = $('#st-save', view);
  const saveNextBtn = $('#st-save-next', view);
  const cancelBtn = $('#st-cancel-edit', view);
  const closeBtn = $('#st-close-form', view);
  const tipEl = $('#st-form-tip', view);
  const listZone = $('#st-listzone', view);
  growTextarea(ta, 360);

  /* v146 — ✍️ 질문 남기기 폼의 두 가지 방법: '하나씩 올리기'(기존 단건 입력) · '한꺼번에 올리기'(붙여넣기 일괄) */
  const modesEl = $('#st-modes', view);
  const paneOne = $('#st-pane-one', view);
  const paneMany = $('#st-pane-many', view);
  const bulkTextEl = $('#st-bulk-text', view);
  const bulkParseBtn = $('#st-bulk-parse', view);
  const bulkHint = $('#st-bulk-hint', view);
  const bulkPreview = $('#st-bulk-preview', view);
  const bulkActions = $('#st-bulk-actions', view);
  const bulkSaveBtn = $('#st-bulk-save', view);
  const bulkProg = $('#st-bulk-prog', view);
  let bulkMode = 'one';
  let bulkItems = [];      // [{ page, content }] — 미리보기 카드 순서 그대로
  let bulkSaving = false;

  const bulkValidCount = () => bulkItems.reduce((n, it) => n + (String(it.content || '').trim() ? 1 : 0), 0);

  const syncBulkBar = () => {
    const n = bulkValidCount();
    if (bulkActions) bulkActions.classList.toggle('hide', bulkItems.length === 0);
    if (bulkSaveBtn) {
      bulkSaveBtn.disabled = bulkSaving || n === 0;
      if (!bulkSaving) bulkSaveBtn.textContent = `${n}건 한 번에 올리기`;
    }
    if (bulkParseBtn) bulkParseBtn.disabled = bulkSaving;
    if (bulkTextEl) bulkTextEl.readOnly = bulkSaving;
    if (bulkHint) {
      bulkHint.textContent = !bulkItems.length ? STUDY_BULK_HINT
        : `${bulkItems.length}건으로 나눴어요 — 쪽수·내용을 고치거나 ‘삭제 ✕’로 뺄 수 있어요.`
          + (n < bulkItems.length ? ` 내용이 빈 카드 ${bulkItems.length - n}장은 빼고 올려요.` : '');
    }
  };

  /* 미리보기 카드 — [번호] [쪽수 input] [삭제 ✕] + 질문 textarea 안에 고치기 */
  const drawBulkPreview = () => {
    if (!bulkPreview) return;
    bulkPreview.innerHTML = bulkItems.map((it, i) => {
      const has = !!String(it.content || '').trim();
      return `<div class="study-bcard${it.err ? ' err' : ''}" data-bcard="${i}">
        <div class="study-bcard-head">
          <span class="study-bno">${i + 1}</span>
          <label class="study-bpage"><span>쪽수</span><input type="text" inputmode="numeric" data-bpage="${i}" value="${esc(it.page || '')}" placeholder="쪽수" aria-label="${i + 1}번 질문 쪽수"></label>
          <button type="button" class="study-bdel" data-bdel="${i}" aria-label="${i + 1}번 질문 삭제">삭제 ✕</button>
        </div>
        <textarea class="study-bta" data-bta="${i}" rows="2" placeholder="질문 내용" aria-label="${i + 1}번 질문 내용">${esc(it.content || '')}</textarea>
        <p class="study-bempty${has ? ' hide' : ''}">질문 내용이 비어 있어요 — 채우거나 ‘삭제 ✕’로 빼 주세요</p>
        ${it.err ? `<p class="study-bcard-err">⚠️ 올리지 못했어요: ${esc(it.err)}</p>` : ''}
      </div>`;
    }).join('');
    $$('[data-bpage]', bulkPreview).forEach((el) => el.addEventListener('input', () => {
      const i = Number(el.dataset.bpage);
      if (bulkItems[i]) bulkItems[i].page = el.value;
    }));
    $$('[data-bta]', bulkPreview).forEach((el) => el.addEventListener('input', () => {
      const i = Number(el.dataset.bta);
      const it = bulkItems[i];
      if (!it) return;
      it.content = el.value;
      const card = el.closest('.study-bcard');
      const warn = card ? $('.study-bempty', card) : null;
      if (warn) warn.classList.toggle('hide', !!String(el.value || '').trim());
      if (it.err) {
        it.err = '';
        if (card) {
          card.classList.remove('err');
          const er = $('.study-bcard-err', card);
          if (er) er.remove();
        }
      }
      syncBulkBar();
    }));
    $$('[data-bdel]', bulkPreview).forEach((b) => b.addEventListener('click', () => {
      if (bulkSaving) return;
      const i = Number(b.dataset.bdel);
      bulkItems.splice(i, 1);
      drawBulkPreview();
    }));
    /* 질문이 길어도 카드 안에서 다 보이게 입력칸이 쓴 만큼 늘어납니다 */
    $$('.study-bta', bulkPreview).forEach((el) => growTextarea(el, 300));
    syncBulkBar();
  };

  const resetBulk = () => {
    bulkItems = [];
    bulkSaving = false;
    if (bulkTextEl) { bulkTextEl.value = ''; bulkTextEl.readOnly = false; }
    if (bulkPreview) bulkPreview.innerHTML = '';
    if (bulkProg) { bulkProg.classList.remove('err'); bulkProg.textContent = ''; }
    syncBulkBar();
  };

  const doBulkParse = () => {
    if (bulkSaving) return;
    const parsed = studyBulkParse(bulkTextEl ? bulkTextEl.value : '');
    if (!parsed.length) {
      bulkItems = [];
      drawBulkPreview();
      if (bulkProg) { bulkProg.classList.remove('err'); bulkProg.textContent = ''; }
      toast('붙여넣은 질문이 없어요. 질문을 먼저 붙여넣어 주세요.', 'err');
      return;
    }
    bulkItems = parsed;
    if (bulkProg) { bulkProg.classList.remove('err'); bulkProg.textContent = ''; }
    drawBulkPreview();
  };

  /* N건 한 번에 올리기 — 기존 study_entry_save 를 한 건씩 차례로 호출(작성자는 서버가 로그인 선생님으로 정함).
     진행률 '올리는 중… 3/7' · 실패하면 이미 올라간 카드는 미리보기에서 빼고(중복 저장 방지)
     남은 카드에만 ⚠️ 표시를 남깁니다 — 다시 누르면 남은 것만 올라갑니다. */
  const doBulkSave = async () => {
    if (bulkSaving) return;
    const list = bulkItems.filter((it) => String(it.content || '').trim());
    if (!list.length) { toast('먼저 붙여넣은 질문을 미리보기로 나눠 주세요.', 'err'); return; }
    const total = list.length;
    bulkSaving = true;
    if (bulkProg) { bulkProg.classList.remove('err'); bulkProg.textContent = `올리는 중… 0/${total}`; }
    if (bulkSaveBtn) { bulkSaveBtn.disabled = true; bulkSaveBtn.textContent = '올리는 중…'; }
    if (bulkParseBtn) bulkParseBtn.disabled = true;
    if (bulkTextEl) bulkTextEl.readOnly = true;
    if (bulkPreview) $$('[data-bpage],[data-bta],[data-bdel]', bulkPreview).forEach((el) => { el.disabled = true; });
    let done = 0;
    let failMsg = '';
    let failNo = 0;
    for (let k = 0; k < list.length; k += 1) {
      const it = list[k];
      if (bulkProg) bulkProg.textContent = `올리는 중… ${k + 1}/${total}`;
      try {
        await rpc('study_entry_save', targs({
          p_round_id: r.id, p_entry_id: null,
          p_kind: '질문', p_page: String(it.page || '').trim(), p_content: String(it.content || '').trim(),
        }));
        it.__saved = true;
        done += 1;
      } catch (err) {
        failMsg = (err && err.message) ? err.message : '저장하지 못했어요';
        failNo = k + 1;
        it.err = failMsg;
        break;
      }
    }
    bulkSaving = false;
    if (bulkTextEl) bulkTextEl.readOnly = false;
    /* 이미 올라간 카드는 미리보기에서 빼 둡니다 — 다시 눌러도 중복 저장되지 않게 */
    if (done > 0) bulkItems = bulkItems.filter((it) => !it.__saved);

    if (done === total) {
      resetBulk();
      if (authorFilter) authorFilter = null;
      if (!(await loadFresh())) { toast(`${done}건 등록했어요`); studyReload(); return; }
      drawList();
      resetForm();
      setFormOpen(false);
      toast(`${done}건 등록했어요`);
      scrollToTop();
      return;
    }

    /* 실패 — 이미 올라간 건과 남은 건을 나눠 보여 주고, 남은 것만 다시 올릴 수 있게 둡니다 */
    const left = bulkValidCount();
    drawBulkPreview();
    if (done > 0 && (await loadFresh())) drawList();
    if (bulkProg) {
      bulkProg.classList.add('err');
      bulkProg.textContent = done > 0
        ? `${done}건 올렸어요 · ${left}건 남음 — ${failNo}번째에서 멈췄어요: ${failMsg} · 다시 누르면 남은 ${left}건만 올려요`
        : `첫 질문에서 멈췄어요: ${failMsg} · 올라간 질문은 없어요`;
    }
    toast(done > 0 ? `${done}건 올렸어요 · ${failNo}번째에서 멈췄어요` : `올리지 못했어요: ${failMsg}`, 'err');
  };

  const setBulkMode = (mode, focus) => {
    bulkMode = (mode === 'many' && editingId === null) ? 'many' : 'one';
    const many = bulkMode === 'many';
    $$('.study-modetab', view).forEach((b) => {
      const on = b.dataset.stMode === bulkMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.setAttribute('tabindex', on ? '0' : '-1');
    });
    if (paneOne) paneOne.classList.toggle('hide', many);
    if (paneMany) paneMany.classList.toggle('hide', !many);
    if (many && focus) { try { bulkTextEl.focus(); } catch (e) {} }
  };

  const syncFormMode = () => {
    const editing = editingId !== null;
    titleEl.textContent = editing ? '✏️ 질문 수정' : '✍️ 질문 남기기';
    saveBtn.textContent = editing ? '수정 저장' : '질문 남기기';
    cancelBtn.classList.toggle('hide', !editing);
    saveNextBtn.classList.toggle('hide', editing);
    if (tipEl) tipEl.classList.toggle('hide', editing);
    /* v146 — 질문 수정 중에는 '한꺼번에 올리기' 탭을 숨기고 한 건 폼만 보여 줍니다 */
    if (modesEl) modesEl.classList.toggle('hide', editing);
    if (editing && bulkMode !== 'one') setBulkMode('one');
  };

  const setFormOpen = (open, focus) => {
    formOpen = !!open;
    formEl.classList.toggle('hide', !formOpen);
    if (openBtn) openBtn.classList.toggle('hide', formOpen);
    if (formOpen && focus) {
      try {
        if (bulkMode === 'many') bulkTextEl.focus();
        else (focus === 'page' ? pageEl : ta).focus();
      } catch (e) {}
    }
  };

  const resetForm = () => {
    editingId = null;
    submitIntent = 'save';
    pageEl.value = '';
    ta.value = '';
    if (ta._grow) ta._grow();
    syncFormMode();
  };

  /* 목록 맨 위로 부드럽게 (상단바 높이만큼 띄움) */
  const scrollToTop = () => {
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { try { window.scrollTo(0, 0); } catch (e2) {} }
  };

  /* v145 — 제출 현황 이름을 누르면 '❓ 질문 N건' 줄(질문 목록 머리)로 부드럽게 내려 거른 질문이 바로 보이게 */
  const scrollToQhead = () => {
    try {
      const qh = $('.study-qheadrow', view);
      if (!qh) return;
      const y = window.scrollY + qh.getBoundingClientRect().top - 76;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    } catch (e) { try { window.scrollTo(0, 0); } catch (e2) {} }
  };

  const openForEdit = (e) => {
    editingId = e.id;
    pageEl.value = e.page || '';
    ta.value = e.content || '';
    syncFormMode();
    setFormOpen(true);
    if (ta._grow) ta._grow();
    try {
      const y = window.scrollY + formEl.getBoundingClientRect().top - 76;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    } catch (err) {}
    try { ta.focus(); const n = ta.value.length; ta.setSelectionRange(n, n); } catch (err) {}
  };

  /* 저장·삭제 뒤 서버에서 다시 받아 — 목록·잠금·건수를 그 자리에서 맞춥니다. */
  const loadFresh = async () => {
    try {
      const fresh = await rpc('study_overview', targs({ p_group_id: gid, p_round_id: r.id }));
      if (!fresh || !fresh.allowed) return false;
      entries = (fresh.entries || []).filter((e) => e.kind === '질문');
      locked = (fresh.entries_locked === true) && !isAdmin;
      /* 스탭 명단은 서버가 true 를 줄 때만 — 예전 서버 응답(필드 없음)이면 그대로 둡니다. */
      if (fresh.is_staff === true) {
        isStaff = true;
        if (Array.isArray(fresh.members)) staffMembers = fresh.members;
      }
      const fr = (fresh.rounds || []).find((x) => String(x.id) === String(r.id));
      if (fr && fr.q_count != null) r.q_count = fr.q_count;
      return true;
    } catch (e) { return false; }
  };

  const bindEntryActions = () => {
    $$('[data-st-edit]', view).forEach((b) => b.addEventListener('click', () => {
      const e = entries.find((x) => String(x.id) === String(b.dataset.stEdit));
      if (e) openForEdit(e);
    }));
    $$('[data-st-del]', view).forEach((b) => b.addEventListener('click', async () => {
      const e = entries.find((x) => String(x.id) === String(b.dataset.stDel));
      if (!e) return;
      const ok = await modalConfirm('질문을 지울까요?', `${e.author_name || '선생님'} 선생님이 남긴 질문을 지워요. 되돌릴 수 없어요.`, '지우기', true);
      if (!ok) return;
      try {
        await rpc('study_entry_delete', targs({ p_entry_id: e.id }));
        if (editingId !== null && String(editingId) === String(e.id)) { resetForm(); setFormOpen(false); }
        toast('질문을 지웠어요');
        if (await loadFresh()) drawList(); else studyReload();
      } catch (err) { toast(err.message, 'err'); }
    }));
  };

  /* 스탭 전용 제출 현황 카드 — 질문을 저장(올리고 계속 쓰기)·수정·삭제할 때마다
     지금 entries 로 다시 그려 올린 사람/안 올린 사람이 바로 바뀝니다. */
  const drawRoster = () => {
    const slot = $('#st-roster', view);
    if (!slot || !rosterOn()) return;
    const data = studyRosterCompute(staffMembers, entries);
    slot.innerHTML = studyRosterHTML(r, data, rosterOpen, authorFilter);
    const tg = $('#st-roster-toggle', slot);
    if (tg) tg.addEventListener('click', () => { rosterOpen = !rosterOpen; drawRoster(); });
    const cp = $('#st-roster-copy', slot);
    if (cp) cp.addEventListener('click', () => {
      const cur = studyRosterCompute(staffMembers, entries);
      if (!cur.missing.length) return;
      copyText(studyRosterMissingText(r, cur), '미제출 명단을 복사했어요');
    });
    /* v145 — '질문 올린 사람' 이름 칩: 누르면 그 선생님 질문만 / 같은 이름을 다시 누르면 전체 */
    $$('[data-st-pick]', slot).forEach((b) => b.addEventListener('click', () => {
      const id = String(b.dataset.stPick || '');
      const hit = data.posted.find((x) => x.id === id);
      if (!hit) return;
      authorFilter = (authorFilter && authorFilter.id === id) ? null : { id: hit.id, name: hit.name };
      drawList();
      scrollToQhead();
    }));
  };

  const drawList = () => {
    if (!listZone) return;
    if (locked) authorFilter = null;
    /* 거른 선생님 질문이 모두 지워져 0건이면 전체 보기로 돌아갑니다. */
    if (authorFilter && !studyRosterEntriesFor(staffMembers, entries, authorFilter).length) authorFilter = null;
    const list = authorFilter ? studyRosterEntriesFor(staffMembers, entries, authorFilter) : entries;
    const n = qCountNow();
    const qc = $('#st-qcount', view);
    if (qc) qc.textContent = `${n}건`;
    drawRoster();
    if (locked) {
      listZone.innerHTML = studyLockCardHTML(n);
      return;
    }
    const filterbar = authorFilter ? `<div class="study-fbar" id="st-filterbar" role="status">
      <span class="study-fbar-t">🔍 <b>${esc(authorFilter.name)}</b> 선생님 질문만 보는 중 · <b>${list.length}건</b></span>
      <button type="button" class="study-fbar-x" id="st-filter-clear" aria-label="질문 필터 해제하고 전체 보기">전체 보기</button>
    </div>` : '';
    listZone.innerHTML = `${filterbar}${list.length > 1 ? `<div class="study-sortbar" id="st-sortbar">
      <div class="chips study-sortchips" id="st-sort" role="group" aria-label="질문 보기 차례">
        ${STUDY_SORTS.map((s) => `<button type="button" class="chip${s.key === sortMode ? ' on' : ''}" data-stsort="${s.key}" aria-pressed="${s.key === sortMode}">${s.label}</button>`).join('')}
      </div>
      <span class="tiny muted study-sorthint" id="st-sorthint">${esc(studySortHint(sortMode))}</span>
    </div>` : ''}
    <div class="study-entries" id="st-entries">${studyEntriesHTML(list, sortMode)}</div>`;
    const fclear = $('#st-filter-clear', view);
    if (fclear) fclear.addEventListener('click', () => { authorFilter = null; drawList(); });
    $$('[data-stsort]', view).forEach((b) => b.addEventListener('click', () => {
      sortMode = studySortNormalize(b.dataset.stsort);
      syncStudySortHash(sortMode);
      drawList();
    }));
    bindEntryActions();
  };
  syncFormMode();
  drawList();

  /* v146 — '하나씩 올리기' / '한꺼번에 올리기' 탭 전환 · 미리보기 나누기 · 한 번에 올리기 · 붙여넣으면 바로 나눠 보기 */
  $$('.study-modetab', view).forEach((b) => b.addEventListener('click', () => setBulkMode(b.dataset.stMode, true)));
  if (bulkParseBtn) bulkParseBtn.addEventListener('click', doBulkParse);
  if (bulkSaveBtn) bulkSaveBtn.addEventListener('click', doBulkSave);
  if (bulkTextEl) bulkTextEl.addEventListener('paste', () => {
    /* 붙여넣자마자 미리보기로 나눠 바로 보여 줍니다 (미리보기 나누기 버튼도 그대로). */
    setTimeout(() => {
      if (bulkSaving || !(bulkTextEl.value || '').trim()) return;
      const parsed = studyBulkParse(bulkTextEl.value);
      if (!parsed.length) return;
      bulkItems = parsed;
      if (bulkProg) { bulkProg.classList.remove('err'); bulkProg.textContent = ''; }
      drawBulkPreview();
    }, 60);
  });

  openBtn.addEventListener('click', () => setFormOpen(true, 'content'));
  closeBtn.addEventListener('click', () => {
    /* 수정 중에 닫으면 수정 상태만 풀고, 새 질문에 쓰던 내용은 지우지 않아요. */
    if (editingId !== null) resetForm();
    setFormOpen(false);
  });
  cancelBtn.addEventListener('click', resetForm);

  saveBtn.addEventListener('click', () => { submitIntent = 'save'; });
  saveNextBtn.addEventListener('click', () => { submitIntent = 'next'; });

  formEl.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (saving) return;
    const content = (ta.value || '').trim();
    if (!content) { toast('질문 내용을 입력해 주세요.', 'err'); try { ta.focus(); } catch (err) {} return; }
    const editing = editingId !== null;
    const intent = editing ? 'save' : submitIntent;
    const editId = editingId;
    const btn = intent === 'next' ? saveNextBtn : saveBtn;
    saving = true;
    busy(btn, true);
    try {
      const saved = await rpc('study_entry_save', targs({
        p_round_id: r.id, p_entry_id: editId,
        p_kind: '질문', p_page: (pageEl.value || '').trim(), p_content: content,
      }));
      busy(btn, false);
      saving = false;
      if (editing) {
        toast('질문을 고쳤어요');
        resetForm();
        if (await loadFresh()) drawList(); else { studyReload(); return; }
        setFormOpen(false);
        scrollToTop();
        return;
      }
      savedCount += 1;
      resetForm();
      if (!(await loadFresh())) { toast('질문을 남겼어요'); studyReload(); return; }
      /* v145 — 다른 선생님 질문만 보는 중에 내 질문을 새로 남기면 전체 보기로 돌아가 새 질문이 보이게 */
      if (authorFilter && saved && !studyRosterEntryInPick(staffMembers, saved, authorFilter)) authorFilter = null;
      drawList();
      if (intent === 'next') {
        setFormOpen(true, 'content');
        toast(savedCount > 1 ? `질문을 남겼어요 (${savedCount}개) — 이어서 계속 써 보세요` : '질문을 남겼어요 — 이어서 계속 써 보세요');
      } else {
        setFormOpen(false);
        toast('질문을 남겼어요');
        scrollToTop();
      }
    } catch (err) { saving = false; busy(btn, false); toast(err.message, 'err'); }
  });

  const editRoundBtn = $('#st-round-edit', view);
  if (editRoundBtn) editRoundBtn.addEventListener('click', () => openStudyRoundForm({
    group: g, round: r, nextNo: r.round_no, onSaved: () => studyReload(),
  }));
  const delRoundBtn = $('#st-round-del', view);
  if (delRoundBtn) delRoundBtn.addEventListener('click', async () => {
    const ok = await modalConfirm('회차를 지울까요?',
      `${r.round_no}회차에 남긴 질문 ${qCountNow()}건도 함께 지워져요. 되돌릴 수 없어요.`, '지우기', true);
    if (!ok) return;
    try {
      await rpc('study_round_delete', targs({ p_round_id: r.id }));
      toast(`${r.round_no}회차를 지웠어요`);
      location.hash = studyHash(gid);
    } catch (err) { toast(err.message, 'err'); }
  });
}

/* 회차 추가·수정 창 (운영진 또는 참여 교사) */
function openStudyRoundForm(opts) {
  const o = opts || {};
  const r = o.round || null;
  const isEdit = !!r;
  const g = o.group;
  modal(`
    <div class="spread wrap" style="gap:8px">
      <h2 style="margin:0">${isEdit ? '✏️ 회차 수정' : '📅 회차 추가'}</h2>
      <button type="button" class="btn sm ghost" data-close>닫기</button>
    </div>
    <p class="small muted" style="margin:4px 0 12px">${esc(g.title)}</p>
    <form id="sr-form">
      <div class="formline">
        <label class="field"><span>회차 번호</span>
          <input id="sr-no" type="number" min="1" inputmode="numeric" value="${isEdit ? Number(r.round_no) || '' : Number(o.nextNo) || ''}" placeholder="예: 1">
        </label>
        <label class="field"><span>날짜</span>
          <input id="sr-date" type="date" value="${isEdit && r.date ? esc(String(r.date).slice(0, 10)) : ''}">
        </label>
      </div>
      <label class="field"><span>시간</span>
        <input id="sr-time" type="text" value="${esc(isEdit ? (r.time_text || '') : '20:20~22:00')}" placeholder="예: 20:20~22:00">
      </label>
      <label class="field"><span>선정 도서</span>
        <input id="sr-book" type="text" value="${esc(isEdit ? (r.book_title || '') : '')}" placeholder="예: 어린이를 위한 역사의 쓸모 1">
      </label>
      <div class="formline">
        <label class="field"><span>분량 <span class="tiny">(선택)</span></span>
          <input id="sr-amount" type="text" value="${esc(isEdit ? (r.book_amount || '') : '')}" placeholder="예: 1~3장 / 120쪽">
        </label>
        <label class="field"><span>조·리더 메모 <span class="tiny">(선택)</span></span>
          <input id="sr-leader" type="text" value="${esc(isEdit ? (r.leader_note || '') : '')}" placeholder="예: A조 조선미 · B조 이지영">
        </label>
      </div>
      <div class="row" style="justify-content:flex-end;gap:8px;margin-top:4px">
        <button type="button" class="btn ghost" data-close>취소</button>
        <button type="submit" class="btn primary" id="sr-save">${isEdit ? '저장' : '추가'}</button>
      </div>
    </form>`, {
    sheetClass: 'sheet-study',
    onMount(wrap, close) {
      const form = $('#sr-form', wrap);
      const saveBtn = $('#sr-save', wrap);
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const noRaw = ($('#sr-no', wrap).value || '').trim();
        const no = noRaw ? Number(noRaw) : null;
        if (no !== null && (!Number.isFinite(no) || no < 1)) { toast('회차 번호는 1 이상으로 넣어 주세요.', 'err'); return; }
        const date = ($('#sr-date', wrap).value || '').trim() || null;
        busy(saveBtn, true);
        try {
          const saved = await rpc('study_round_save', targs({
            p_group_id: g.id, p_round_id: isEdit ? r.id : null,
            p_round_no: no, p_date: date,
            p_time: ($('#sr-time', wrap).value || '').trim(),
            p_book_title: ($('#sr-book', wrap).value || '').trim(),
            p_book_amount: ($('#sr-amount', wrap).value || '').trim(),
            p_leader_note: ($('#sr-leader', wrap).value || '').trim(),
          }));
          close();
          toast(isEdit ? '회차를 고쳤어요' : `${saved.round_no}회차를 추가했어요`);
          if (typeof o.onSaved === 'function') o.onSaved(saved);
        } catch (err) { toast(err.message, 'err'); busy(saveBtn, false); }
      });
    },
  });
}

/* 운영진 전용 — 참여 교사 관리 (체크박스로 켜고 끄기) */
function openStudyMembers(group, onChanged) {
  modal(`
    <div class="spread wrap" style="gap:8px">
      <h2 style="margin:0">👥 참여 교사 관리</h2>
      <button type="button" class="btn sm ghost" data-close>닫기</button>
    </div>
    <p class="small muted" style="margin:4px 0 4px"><b>${esc(group.title)}</b></p>
    <p class="tiny muted" style="margin:0 0 10px">체크한 선생님만 이 연구모임의 회차 일정과 질문을 보고 남길 수 있어요. 운영진은 항상 참여해요.</p>
    <div id="sm-body"><div class="empty">불러오는 중…</div></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px">
      <button type="button" class="btn" data-close>닫기</button>
    </div>`, {
    sheetClass: 'sheet-study',
    onMount(wrap) {
      const body = $('#sm-body', wrap);
      const load = async () => {
        body.innerHTML = '<div class="empty">불러오는 중…</div>';
        let list = [];
        try {
          const res = await rpc('study_admin_list', targs({ p_group_id: group.id }));
          list = (res && res.teachers) || [];
        } catch (e) {
          body.innerHTML = `<div class="card empty">${esc(e.message)}</div>`;
          return;
        }
        const approved = list.filter((t) => t.is_approved);
        const joinCount = approved.filter((t) => t.is_admin || t.is_member).length;
        const rowHTML = (t) => {
          const locked = !!t.is_admin || !t.is_approved;
          const checked = !!t.is_admin || !!t.is_member;
          const tag = t.is_admin ? `<span class="tag navy">${esc(adminRoleLabel(t))} · 항상 참여</span>`
            : (t.is_approved ? `<span class="tag ${t.is_member ? 'green' : ''}">${t.is_member ? '참여 중' : '미참여'}</span>` : '<span class="tag gold">승인 대기</span>');
          return `<label class="study-member-row ${checked ? '' : 'off'}">
            <input type="checkbox" data-st-member="${esc(t.id)}" data-name="${esc(t.name)}" ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
            <span class="sm-name">${esc(t.name)}</span>
            ${tag}
            <span class="sm-tail">${t.is_admin ? '' : (t.is_approved ? `반 ${Number(t.class_count) || 0}개` : '승인 후 지정 가능')}</span>
          </label>`;
        };
        body.innerHTML = `
          <p class="tiny muted" style="margin:0 0 8px">승인된 선생님 <b>${approved.length}명</b> 중 참여 <b>${joinCount}명</b> · 승인 대기 ${list.length - approved.length}명</p>
          <div class="stack" style="gap:0">${list.map(rowHTML).join('')}</div>`;

        $$('input[data-st-member]', body).forEach((cb) => cb.addEventListener('change', async () => {
          const want = cb.checked;
          cb.disabled = true;
          try {
            await rpc('study_member_set', targs({
              p_group_id: group.id, p_teacher_id: cb.dataset.stMember, p_member: want,
            }));
            toast(want ? `${cb.dataset.name} 선생님을 참여 교사로 지정했어요` : `${cb.dataset.name} 선생님을 참여 교사에서 뺐어요`);
            await load();
            if (typeof onChanged === 'function') onChanged();
          } catch (e) {
            cb.checked = !want;
            cb.disabled = false;
            toast(e.message, 'err');
          }
        }));
      };
      load();
    },
  });
}

/* 운영진 전용 — 새 연구모임 / 모임 정보 고치기 */
function openStudyGroupForm(group, onSaved) {
  const g = group || null;
  const isEdit = !!g;
  modal(`
    <div class="spread wrap" style="gap:8px">
      <h2 style="margin:0">${isEdit ? '✏️ 모임 정보' : '＋ 새 연구모임'}</h2>
      <button type="button" class="btn sm ghost" data-close>닫기</button>
    </div>
    <p class="small muted" style="margin:4px 0 12px">${isEdit ? '연구모임 이름과 안내 메모를 고칩니다.' : '새 연구모임(시즌)을 만듭니다. 만든 뒤 참여 교사를 지정해 주세요.'}</p>
    <form id="sg-form">
      <label class="field"><span>연구모임 이름</span>
        <input id="sg-title" type="text" required value="${esc(isEdit ? (g.title || '') : '')}" placeholder="예: 2027 하반기 고전 연구모임">
      </label>
      <label class="field"><span>안내 메모 <span class="tiny">(선택)</span></span>
        <input id="sg-note" type="text" value="${esc(isEdit ? (g.note || '') : '')}" placeholder="예: 매주 화요일 20:20~22:00">
      </label>
      <div class="row" style="justify-content:flex-end;gap:8px;margin-top:4px">
        <button type="button" class="btn ghost" data-close>취소</button>
        <button type="submit" class="btn primary" id="sg-save">${isEdit ? '저장' : '만들기'}</button>
      </div>
    </form>`, {
    sheetClass: 'sheet-study',
    onMount(wrap, close) {
      const form = $('#sg-form', wrap);
      const saveBtn = $('#sg-save', wrap);
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const title = ($('#sg-title', wrap).value || '').trim();
        if (title.length < 2) { toast('연구모임 이름을 2자 이상 넣어 주세요.', 'err'); return; }
        busy(saveBtn, true);
        try {
          const saved = await rpc('study_group_save', targs({
            p_group_id: isEdit ? g.id : null, p_title: title,
            p_note: ($('#sg-note', wrap).value || '').trim(),
          }));
          close();
          toast(isEdit ? '모임 정보를 고쳤어요' : '연구모임을 만들었어요');
          if (typeof onSaved === 'function') onSaved(saved);
        } catch (err) { toast(err.message, 'err'); busy(saveBtn, false); }
      });
    },
  });
}

/* ============================================================
   선생님 관리 (대표 선생님 = is_admin)
   새로 가입한 선생님을 승인하고, 고여세 테이블리더 권한을 켜고 끕니다.
   ============================================================ */
function openTeacherAdmin() {
  modal(`
    <h2 style="margin-bottom:4px">👥 선생님 관리</h2>
    <p class="small muted" style="margin:0 0 6px">새로 가입한 선생님은 <b>승인</b>해야 앱에 들어올 수 있어요. <b>고여세 테이블리더</b>는 고여세 반끼리 질문을 모아 보고 담을 수 있는 권한입니다.</p>
    <div id="ta-body"><div class="empty">불러오는 중…</div></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px">
      <button class="btn" data-close>닫기</button>
    </div>`, {
    onMount(wrap, close) {
      const body = $('#ta-body', wrap);

      const load = async () => {
        body.innerHTML = '<div class="empty">불러오는 중…</div>';
        let list = [];
        try { list = await rpc('teacher_admin_list', targs()) || []; }
        catch (e) { body.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; }
        applyAdminTeacherList(list, true);
        const pending = list.filter((x) => !x.is_approved).length;
        body.innerHTML = `
          <p class="tiny muted" style="margin:0 0 8px">전체 ${list.length}명 · 승인 대기 <b>${pending}</b>명</p>
          <div class="stack">
            ${list.map((x) => `
              <div class="card tight" style="margin:0">
                <div class="spread wrap" style="gap:8px;align-items:flex-start">
                  <div style="min-width:0">
                    <div class="row wrap" style="gap:6px;align-items:center">
                      <b>${esc(x.name)}</b>
                      ${x.is_admin ? `<span class="tag navy">${esc(adminRoleLabel(x))}</span>` : ''}
                      ${x.is_approved ? '<span class="tag green">승인됨</span>' : '<span class="tag gold">승인 대기</span>'}
                      ${x.is_goyeose ? '<span class="tag green">🌿 고여세 테이블리더</span>' : ''}
                    </div>
                    <div class="tiny muted" style="margin-top:3px">가입 ${fmtDate(x.created_at) || '-'} · 반 ${x.class_count}개 · 글 ${x.writing_count}편</div>
                  </div>
                  <div class="row wrap" style="gap:6px">
                    ${x.is_admin
                      ? `<span class="tiny muted">운영진 (${esc(adminRoleLabel(x))})</span>`
                      : `<button type="button" class="btn sm ${x.is_approved ? 'ghost' : 'primary'}"
                           data-ta-act="${x.is_approved ? 'revoke' : 'approve'}" data-ta-id="${esc(x.id)}">
                           ${x.is_approved ? '승인 취소' : '✓ 승인'}</button>`}
                    <button type="button" class="btn sm ${x.is_goyeose ? '' : 'ghost'}"
                      data-ta-act="${x.is_goyeose ? 'goyeose-off' : 'goyeose-on'}" data-ta-id="${esc(x.id)}">
                      🌿 고여세 ${x.is_goyeose ? 'ON' : 'OFF'}</button>
                    ${x.is_admin ? '' : `<button type="button" class="btn sm ghost" style="color:var(--rose)"
                      data-ta-act="delete" data-ta-id="${esc(x.id)}"
                      data-ta-name="${esc(x.name)}" data-ta-classes="${Number(x.class_count) || 0}"
                      data-ta-writings="${Number(x.writing_count) || 0}">🗑 ${x.is_approved ? '계정 정리' : '신청서 삭제'}</button>`}
                  </div>
                </div>
              </div>`).join('')}
          </div>
          ${list.length ? '' : '<div class="card empty">아직 다른 선생님이 없어요.</div>'}`;

        $$('[data-ta-act]', body).forEach((btn) => btn.addEventListener('click', async () => {
          const id = btn.dataset.taId;
          const act = btn.dataset.taAct;
          /* 🗑 신청서 삭제 — 지우면 되돌릴 수 없으니 한 번 더 물어봅니다. */
          if (act === 'delete') {
            openTeacherApplicationDelete(btn.dataset.taName || '', Number(btn.dataset.taClasses) || 0,
              Number(btn.dataset.taWritings) || 0, async () => {
                await rpc('teacher_admin_delete', targs({ p_teacher_id: id }));
                await load();
              });
            return;
          }
          const patch = { p_teacher_id: id };
          if (act === 'approve') patch.p_approved = true;
          else if (act === 'revoke') patch.p_approved = false;
          else if (act === 'goyeose-on') patch.p_goyeose = true;
          else if (act === 'goyeose-off') patch.p_goyeose = false;
          busy(btn, true);
          try {
            await rpc('teacher_admin_set_status', targs(patch));
            toast(act === 'approve' ? '승인했어요'
              : act === 'revoke' ? '승인을 취소했어요'
              : act === 'goyeose-on' ? '고여세 테이블리더로 했어요'
              : '고여세 테이블리더를 껐어요');
            await load();
          } catch (e) {
            toast(e.message, 'err');
            busy(btn, false);
          }
        }));
      };

      load();
    }
  });
}

/* 교사 신청서 삭제 확인 창 — 지우면 되돌릴 수 없어 한 번 더 묻고,
   반·아이들 글이 있는 계정은 무엇이 보관되고 무엇이 지워지는지 밝혀 둡니다.
   (내 계정 탈퇴 창 openTeacherDelete()와 이름이 겹치지 않게 따로 둡니다) */
function openTeacherApplicationDelete(name, classCount, writingCount, doDelete) {
  const hasData = classCount > 0 || writingCount > 0;
  modal(`
    <h2 style="margin-bottom:4px">${hasData ? '🗑 계정 정리' : '🗑 신청서 삭제'}</h2>
    <p class="small" style="margin:0 0 8px"><b>${esc(name)}</b> 선생님의 ${hasData ? '계정을 정리할까요?' : '신청서를 지울까요?'}</p>
    ${hasData
      ? `<p class="small muted" style="margin:0 0 6px">이 선생님은 반 <b>${classCount}개</b>·아이들 글 <b>${writingCount}편</b>이 있어요. 계정은 탈퇴 처리되고 <b>반·명단·아이들 질문과 글은 그대로 보관</b>됩니다. 개인 목록·수업 자료·퀴즈만 정리돼요.</p>`
      : `<p class="small muted" style="margin:0 0 6px">아직 반이나 글이 없어서 아무 기록 없이 <b>완전히 지워집니다.</b> 나중에 같은 이름과 코드로 다시 신청할 수 있어요.</p>`}
    <p class="tiny muted" style="margin:0">${hasData ? '정리한 계정은 되돌릴 수 없어요.' : '지운 신청서는 되돌릴 수 없어요.'}</p>
    <div class="row" style="justify-content:flex-end;margin-top:14px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="td-ok" style="background:var(--rose);border-color:var(--rose)">${hasData ? '계정 정리' : '삭제'}</button>
    </div>`, {
    onMount(wrap, close) {
      $('#td-ok', wrap).addEventListener('click', async () => {
        const btn = $('#td-ok', wrap);
        busy(btn, true);
        try {
          await doDelete();
          close();
          toast(`${name} 선생님 ${classCount > 0 || writingCount > 0 ? '계정을 정리했어요' : '신청서를 삭제했어요'}`);
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
}

function openTeacherSettings() {
  modal(`
    <h2 style="margin-bottom:4px">선생님 설정</h2>
    <p class="small muted">이름을 바꾸거나 선생님 코드를 새로 정할 수 있어요.</p>
    <div class="row wrap" style="gap:6px;margin:0 0 10px">
      ${isListAdmin() ? `<span class="tag navy">${esc(adminRoleLabel(store.teacher))}</span>` : '<span class="tag green">가입 승인됨</span>'}
      ${store.teacher.is_goyeose ? '<span class="tag green">🌿 고여세 테이블리더</span>' : ''}
    </div>
    <label class="field"><span>이름</span><input id="t-name" value="${esc(store.teacher.name)}"></label>
    <label class="field"><span>새 코드 (바꿀 때만, 6자 이상)</span><input id="t-code" type="password" placeholder="그대로 두려면 비워 두세요"></label>
    <label class="field"><span>새 코드 한 번 더</span><input id="t-code2" type="password"></label>
    <div class="row" style="justify-content:space-between;margin-top:8px">
      <button class="btn sm ghost" id="t-logout" style="color:var(--rose)">로그아웃</button>
      <div class="row">
        <button class="btn ghost" data-close>닫기</button>
        <button class="btn primary" id="t-save">저장</button>
      </div>
    </div>
    <div class="card flat" style="background:#F7F3E7;border:1px solid #E6DCC5;margin-top:14px">
      <b class="small">💾 전체 자료 백업 · 내보내기</b>
      <p class="tiny muted" style="margin:4px 0 0">반·학생 명단·질문과 글·읽은 책·공지·수업일지·도서 목록·퀴즈와 결과·수업 자료를 원하는 모양으로 내려받아 보관할 수 있어요.</p>
      <div class="row wrap" style="margin-top:10px;gap:8px">
        <button type="button" class="btn sm primary" id="t-backup-csv">📊 구글 드라이브 · 엑셀용 (CSV)</button>
        <button type="button" class="btn sm" id="t-backup-md">📝 노션 가져오기용 (Markdown)</button>
        <button type="button" class="btn sm ghost" id="t-backup-json">💾 전체 복원용 (JSON)</button>
      </div>
      <div class="tiny muted" style="margin-top:8px">구글 드라이브엔 CSV 파일을 올리고, 노션에선 '가져오기 → Markdown'으로 MD 파일을 불러오면 바로 정리됩니다.</div>
      <div class="tiny muted" id="t-backup-status" style="margin-top:6px;min-height:1em"></div>
    </div>
    ${isListAdmin() ? `<div class="card flat" style="background:#F4F8F1;border:1px solid #DDE8D5;margin-top:12px">
      <b class="small">👥 선생님 관리</b>
      <p class="tiny muted" style="margin:4px 0 0">새로 가입한 선생님을 승인하고, 고여세 테이블리더 권한을 켜고 끕니다.</p>
      <button type="button" class="btn sm primary" id="t-admin" style="margin-top:8px"><span data-approval-admin-label="👥 선생님 명단 · 승인 관리"></span></button>
    </div>` : ''}
    <div class="center" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">
      <button type="button" class="linkbtn small" id="t-delete" style="color:#9A5A52">계정 탈퇴</button>
      <div class="tiny muted">탈퇴해도 아이들의 질문·글은 보관돼요. 선생님 개인 자료(퀴즈·수업 자료·개인 목록)만 정리됩니다.</div>
    </div>`, {
    onMount(wrap, close) {
      paintApprovalUI();
      $('#t-logout', wrap).addEventListener('click', () => { close(); clearCatalogCache(); saveTeacher(null); location.hash = '#/'; render(); });
      const tAdmin = $('#t-admin', wrap);
      if (tAdmin) tAdmin.addEventListener('click', () => { close(); openTeacherAdmin(); });
      $('#t-delete', wrap).addEventListener('click', () => { close(); openTeacherDelete(); });
      const statusEl = $('#t-backup-status', wrap);
      [['csv', '#t-backup-csv'], ['md', '#t-backup-md'], ['json', '#t-backup-json']].forEach(([kind, sel]) => {
        const b = $(sel, wrap);
        if (b) b.addEventListener('click', () => runBackupExport(kind, b, statusEl));
      });
      $('#t-save', wrap).addEventListener('click', async () => {
        const name = $('#t-name', wrap).value.trim();
        const c1 = $('#t-code', wrap).value;
        const c2 = $('#t-code2', wrap).value;
        if (c1 && c1 !== c2) { toast('새 코드가 서로 달라요.', 'err'); return; }
        if (c1 && c1.length < 6) { toast('새 코드는 6자 이상으로 해 주세요.', 'err'); return; }
        try {
          if (c1) {
            await rpc('teacher_change_code', targs({ p_new_code: c1 }));
          }
          if (name && name !== store.teacher.name) {
            await rpc('teacher_update', targs({ p_new_name: name }));
          }
          const code = c1 || store.teacher.code;
          const nm = name || store.teacher.name;
          saveTeacher(Object.assign({}, store.teacher, { name: nm, code }));
          close(); toast('저장했어요'); render();
        } catch (e) { toast(e.message, 'err'); }
      });
    }
  });
}

/* ============================================================
   전체 자료 백업 (교사 설정 → 💾 전체 자료 백업 내려받기)
   기존 교사 RPC만으로 반·명단·질문과 글·읽은 책·공지·도서 목록·
   퀴즈 결과·수업 자료를 한 번에 모아 JSON 파일로 내려받습니다.
   (DB는 건드리지 않습니다 — 읽기만 합니다.)
   ============================================================ */
async function collectBackup(onStep) {
  const step = (s) => { try { onStep(s); } catch (e) {} };
  const soft = (p) => p.catch(() => []);

  step('반 목록을 불러오는 중…');
  const classes = (await rpc('class_list', targs(), 30000)) || [];

  const classParts = [];
  for (let i = 0; i < classes.length; i += 1) {
    const c = classes[i];
    step(`${c.name} 자료 모으는 중… (${i + 1}/${classes.length})`);
    const [roster, books, writings, notices, journals] = await Promise.all([
      soft(rpc('class_roster', targs({ p_class_id: c.id }), 30000)),
      soft(rpc('class_books_list', targs({ p_class_id: c.id }), 30000)),
      soft(rpc('class_writings', targs({ p_class_id: c.id }), 45000)),
      soft(rpc('teacher_notice_list', targs({ p_class_id: c.id }), 30000)),
      soft(rpc('teacher_journal_list', targs({ p_class_id: c.id }), 30000)),
    ]);
    classParts.push({
      class: c,
      roster: roster || [],
      books: books || [],
      writings: writings || [],
      notices: notices || [],
      journals: journals || [],
    });
  }

  step('도서 목록을 불러오는 중…');
  const [catalog, lists, quizzes, quizHistory] = await Promise.all([
    soft(rpc('catalog', targs(), 45000)),
    soft(rpc('my_lists', targs(), 30000)),
    soft(rpc('quiz_list', targs(), 30000)),
    soft(rpc('quiz_history', targs(), 30000)),
  ]);

  /* 수업 자료 — 자료가 붙은 책만 골라 book_detail을 병렬로 가져옵니다. */
  const materialBookIds = (catalog || [])
    .filter((b) => Number(b.material_count) > 0)
    .map((b) => String(b.id));
  const materials = {};
  const BATCH = 6;
  for (let i = 0; i < materialBookIds.length; i += BATCH) {
    step(`수업 자료 모으는 중… (${Math.min(i + BATCH, materialBookIds.length)}/${materialBookIds.length})`);
    const chunk = materialBookIds.slice(i, i + BATCH);
    const rows = await Promise.all(chunk.map((id) => rpc('book_detail', targs({ p_book_id: id }), 30000).catch(() => null)));
    rows.forEach((d, j) => {
      if (d && Array.isArray(d.materials) && d.materials.length) materials[chunk[j]] = d.materials;
    });
  }

  const writingsTotal = classParts.reduce((n, p) => n + p.writings.length, 0);
  const studentsTotal = classParts.reduce((n, p) => n + p.roster.length, 0);
  const materialsTotal = Object.values(materials).reduce((n, arr) => n + arr.length, 0);

  const backup = {
    app: '인문고전 북클럽',
    format: 'inbook-backup',
    version: 1,
    exported_at: new Date().toISOString(),
    exported_by: { teacher_name: store.teacher.name, teacher_id: store.teacher.id || null },
    counts: {
      classes: classParts.length,
      students: studentsTotal,
      writings: writingsTotal,
      class_books: classParts.reduce((n, p) => n + p.books.length, 0),
      notices: classParts.reduce((n, p) => n + p.notices.length, 0),
      journals: classParts.reduce((n, p) => n + (p.journals || []).length, 0),
      catalog_books: (catalog || []).length,
      lists: (lists || []).length,
      quizzes: (quizzes || []).length,
      quiz_history: (quizHistory || []).length,
      materials: materialsTotal,
    },
    classes: classParts,
    catalog: catalog || [],
    lists: lists || [],
    quizzes: quizzes || [],
    quiz_history: quizHistory || [],
    materials_by_book: materials,
  };
  return backup;
}

function downloadJsonFile(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function downloadTextFile(filename, text, mime) {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* 구글 스프레드시트·엑셀에서 바로 열리는 CSV.
   엑셀에서 한글이 깨지지 않도록 맨 앞에 UTF-8 BOM(\uFEFF)을 붙입니다. */
function csvCell(v) {
  const t = String(v == null ? '' : v).replace(/\r\n?/g, '\n');
  return `"${t.replace(/"/g, '""')}"`;
}
function buildWritingsCsv(backup) {
  const head = ['반', '학생', '종류', '회차', '수업날짜', '책', '쪽', '질문/글', '선생님 한마디', '책 주제', '올린 때'];
  const lines = [head.map(csvCell).join(',')];
  (backup.classes || []).forEach((part) => {
    const className = (part.class && part.class.name) || '';
    const topicOf = {};
    (part.books || []).forEach((b) => { if (b && b.title) topicOf[b.title] = b.writing_topic || ''; });
    const rows = (part.writings || []).slice().sort((a, b) =>
      String(a.session_date || a.created_at || '').localeCompare(String(b.session_date || b.created_at || ''))
      || String(a.student_name || '').localeCompare(String(b.student_name || ''), 'ko'));
    rows.forEach((w) => {
      lines.push([
        className,
        w.student_name || '',
        w.kind || '',
        w.round || '',
        w.session_date || '',
        w.book_title || '',
        w.page || '',
        w.content || '',
        w.teacher_comment || '',
        w.topic || topicOf[w.book_title] || '',
        String(w.created_at || '').slice(0, 16).replace('T', ' '),
      ].map(csvCell).join(','));
    });
  });
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/* 노션 '가져오기 → Markdown'으로 그대로 불러올 수 있는 문서. */
function mdCell(v) {
  return String(v == null ? '' : v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}
function buildNotionMarkdown(backup) {
  const c = backup.counts || {};
  const out = [];
  out.push(`# 인문고전 북클럽 자료`);
  out.push('');
  out.push(`- 내려받은 날: ${todayISO()}`);
  out.push(`- 반 ${c.classes || 0}개 · 학생 ${c.students || 0}명 · 질문·글 ${c.writings || 0}편 · 읽은 책 ${(backup.classes || []).reduce((n, p) => n + (p.books || []).length, 0)}권`);
  out.push(`- 도서 목록 ${c.catalog_books || 0}권 · 수업 자료 ${c.materials || 0}건 · 퀴즈 ${c.quizzes || 0}개 · 수업일지 ${c.journals || 0}편`);
  out.push('');

  out.push('## 반 한눈에');
  out.push('');
  out.push('| 반 | 반 코드 | 수업 일정 | 설명 | 학생 | 질문·글 | 읽은 책 |');
  out.push('|---|---|---|---|---|---|---|');
  (backup.classes || []).forEach((part) => {
    const k = part.class || {};
    out.push(`| ${mdCell(k.name)} | ${mdCell(k.join_code)} | ${mdCell(k.schedule)} | ${mdCell(k.description)} | ${(part.roster || []).length}명 | ${(part.writings || []).length}편 | ${(part.books || []).length}권 |`);
  });
  out.push('');

  (backup.classes || []).forEach((part) => {
    const k = part.class || {};
    out.push(`## ${k.name || '이름 없는 반'}`);
    out.push('');
    out.push(`- 반 코드: ${k.join_code || ''}`);
    out.push(`- 수업 일정: ${k.schedule || '미정'}`);
    if ((k.description || '').trim()) out.push(`- 소개: ${k.description.trim()}`);
    out.push('');

    out.push('### 명단');
    out.push('');
    (part.roster || []).forEach((r) => {
      out.push(`- ${r.name}${r.started_on ? ` (${String(r.started_on).slice(0, 10)} 시작)` : ''} · 글 ${r.writing_count || 0}편`);
    });
    if (!(part.roster || []).length) out.push('- (없음)');
    out.push('');

    out.push('### 읽은 책');
    out.push('');
    out.push('| # | 읽은 날 | 책 | 지은이 | 출판사 | 쪽 | 단계 | 글쓰기 주제 |');
    out.push('|---|---|---|---|---|---|---|---|');
    (part.books || []).forEach((b, i) => {
      out.push(`| ${b.seq || i + 1} | ${mdCell(b.read_on || '')} | ${mdCell(b.title)} | ${mdCell(b.author)} | ${mdCell(b.publisher)} | ${mdCell(b.pages || '')} | ${mdCell(b.stage || '')} | ${mdCell(b.writing_topic || b.note || '')} |`);
    });
    if (!(part.books || []).length) out.push('| | | (없음) | | | | | |');
    out.push('');

    out.push('### 책별 질문·글');
    out.push('');
    const byBook = new Map();
    (part.writings || []).forEach((w) => {
      const key = w.book_title || '책 미지정';
      if (!byBook.has(key)) byBook.set(key, []);
      byBook.get(key).push(w);
    });
    Array.from(byBook.keys()).sort((a, b) => a.localeCompare(b, 'ko')).forEach((title) => {
      out.push(`#### ${title}`);
      out.push('');
      byBook.get(title)
        .slice()
        .sort((a, b) => String(a.session_date || a.created_at || '').localeCompare(String(b.session_date || b.created_at || '')))
        .forEach((w) => {
          const when = [w.round, w.session_date, w.page].filter(Boolean).join(' · ');
          out.push(`- **${w.student_name || ''} · ${w.kind || ''}${when ? ` (${when})` : ''}**`);
          String(w.content || '').split(/\r?\n/).forEach((line) => out.push(`  ${line}`));
          if ((w.teacher_comment || '').trim()) {
            out.push(`  - ✏️ 선생님 한마디: ${String(w.teacher_comment).replace(/\r?\n/g, ' ')}`);
          }
        });
      out.push('');
    });
    if (!byBook.size) { out.push('(없음)'); out.push(''); }

    if ((part.notices || []).length) {
      out.push('### 공지');
      out.push('');
      (part.notices || []).forEach((n) => {
        const body = String(n.body || '').replace(/!\[notice-img\]\([^)]+\)/g, '').trim();
        out.push(`- ${n.pinned ? '📌 ' : ''}**${n.title || '공지'}** (${String(n.created_at || '').slice(0, 10)})`);
        if (body) String(body).split(/\r?\n/).forEach((line) => out.push(`  ${line}`));
      });
      out.push('');
    }

    /* 📝 교사 수업일지 — 선생님만 보는 기록이지만, 자료를 잃지 않도록 백업에 함께 담습니다. */
    if ((part.journals || []).length) {
      out.push('### 수업일지 (선생님 기록)');
      out.push('');
      (part.journals || []).forEach((j) => {
        const head = [String(j.lesson_date || '').slice(0, 10), j.book_title || ''].filter(Boolean).join(' · ');
        out.push(`- **${j.title || head || '수업일지'}**${(j.title || '').trim() && head ? ` (${head})` : ''}`);
        String(j.content || '').split(/\r?\n/).filter((line) => line.trim())
          .forEach((line) => out.push(`  ${line}`));
      });
      out.push('');
    }
  });

  out.push('## 도서 목록');
  out.push('');
  out.push('| 단계 | # | 제목 | 지은이 | 출판사 | 쪽 | 장르 |');
  out.push('|---|---|---|---|---|---|---|');
  (backup.catalog || []).forEach((b, i) => {
    out.push(`| ${mdCell(b.stage || '')} | ${b.seq || i + 1} | ${mdCell(b.title)} | ${mdCell(b.author)} | ${mdCell(b.publisher)} | ${mdCell(b.pages || '')} | ${mdCell(b.genre || '')} |`);
  });
  out.push('');

  const matBook = {};
  (backup.catalog || []).forEach((b) => { matBook[String(b.id)] = b.title || ''; });
  const matRows = [];
  Object.keys(backup.materials_by_book || {}).forEach((bookId) => {
    (backup.materials_by_book[bookId] || []).forEach((m) => {
      matRows.push({ book: matBook[String(bookId)] || '', m });
    });
  });
  if (matRows.length) {
    out.push('## 수업 자료');
    out.push('');
    out.push('| 책 | 자료 | 종류 | 주소·내용 |');
    out.push('|---|---|---|---|');
    matRows.forEach(({ book, m }) => {
      const kind = m.kind === 'file' ? '파일' : m.kind === 'note' ? '메모' : '링크';
      out.push(`| ${mdCell(book)} | ${mdCell(m.title)} | ${kind} | ${mdCell(m.url || m.body || '')} |`);
    });
    out.push('');
  }

  if ((backup.quizzes || []).length) {
    out.push('## 퀴즈');
    out.push('');
    out.push('| 퀴즈 | 책 | 문항 수 |');
    out.push('|---|---|---|');
    (backup.quizzes || []).forEach((q) => {
      out.push(`| ${mdCell(q.title)} | ${mdCell(q.book_title)} | ${q.question_count || ''} |`);
    });
    out.push('');
  }

  return out.join('\n');
}

async function runBackupExport(kind, btn, statusEl) {
  if (!btn || btn.disabled) return;
  const label = btn.textContent;
  btn.disabled = true;
  const say = (s) => { if (statusEl) statusEl.textContent = s; };
  try {
    const building = kind === 'json' ? '전체 복원용 파일 만드는 중…'
      : kind === 'csv' ? '엑셀용 표 만드는 중…' : '노션용 문서 만드는 중…';
    btn.textContent = '자료 모으는 중…';
    const backup = await collectBackup(say);
    const c = backup.counts;
    say(building);
    let name = '';
    if (kind === 'json') {
      name = `인문고전북클럽-백업-${todayISO()}.json`;
      downloadJsonFile(name, backup);
    } else if (kind === 'csv') {
      name = `인문고전북클럽-질문글-${todayISO()}.csv`;
      downloadTextFile(name, buildWritingsCsv(backup), 'text/csv');
    } else {
      name = `인문고전북클럽-노션용-${todayISO()}.md`;
      downloadTextFile(name, buildNotionMarkdown(backup), 'text/markdown');
    }
    say(`${name} · 반 ${c.classes}개 · 학생 ${c.students}명 · 글 ${c.writings}편`);
    toast(`내려받았어요 · ${name}`);
  } catch (e) {
    say('');
    toast(e.message || '파일을 만들지 못했어요.', 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

function openTeacherDelete() {
  modal(`
    <h2 style="margin-bottom:4px;color:#9A5A52">계정 탈퇴</h2>
    <p class="small muted"><b>${esc(store.teacher.name)}</b> 선생님 계정을 지웁니다. 되돌릴 수 없어요.</p>
    <div class="card flat" style="background:#FBF1EF;border:1px solid #EEDBD7">
      <b class="small">함께 지워지는 것</b>
      <ul class="small" style="margin:6px 0 0 18px;padding:0">
        <li>퀴즈와 퀴즈 결과</li>
        <li>수업 자료, 내가 만든 개인 목록과 그 안의 책</li>
        <li>선생님 계정(로그인)</li>
      </ul>
    </div>
    <div class="card flat" style="background:#EFF5EF;border:1px solid #D9E6D9;margin-top:10px">
      <b class="small">그대로 보관되는 것</b>
      <ul class="small" style="margin:6px 0 0 18px;padding:0">
        <li>반과 반 코드, 학생 명단</li>
        <li>아이들이 쓴 질문·글</li>
        <li>반에서 함께 읽은 책 목록</li>
      </ul>
      <div class="small muted" style="margin-top:6px">보관된 글은 다시 로그인해서 볼 수 없어요. 계정을 되살리려면 관리자에게 알려 주세요.</div>
    </div>
    <label class="field" style="margin-top:12px"><span>확인을 위해 <b>탈퇴</b>라고 적어 주세요</span>
      <input id="del-word" placeholder="탈퇴" autocomplete="off"></label>
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn" id="del-go" style="background:#9A5A52;color:#fff" disabled>계정 탈퇴</button>
    </div>`, {
    onMount(wrap, close) {
      const go = $('#del-go', wrap);
      $('#del-word', wrap).addEventListener('input', (e) => { go.disabled = e.target.value.trim() !== '탈퇴'; });
      go.addEventListener('click', async () => {
        busy(go, true);
        try {
          const r = await rpc('teacher_delete_account', targs());
          saveTeacher(null);
          clearCatalogCache();
          store.classes = null;
          close();
          toast(`탈퇴했어요 · 반 ${r.classes_kept ?? r.classes}개 · 아이들 글 ${r.writings_kept ?? r.writings}편 보관`);
          location.hash = '#/'; render();
        } catch (e) { toast(e.message, 'err'); busy(go, false); }
      });
    }
  });
}

/* ============================================================
   🌿 고여세 시즌 9 — 반(단계)만 고르면 도서와 회차 일정이 따라 들어갑니다
   (2026-12-17 지영님 요청)
   · 도서: 고여세 홈페이지 선정도서 153권 · 시즌 9 회차 배치(카페 회차별 도서안내 순서)
   · 날짜: 시즌 9는 2027-01-05 ~ 06-22, 격주 화요일 모두 12회차
   · null 인 회차는 새 책 없이 '글쓰기'로 진행하는 회차입니다
     (새싹 가~라는 12회차 모두 책, 나무·열매·우리고전·세계사는 12회차가 글쓰기)
   ============================================================ */
const GOY9_DATES = ['2027-01-05', '2027-01-19', '2027-02-02', '2027-02-23', '2027-03-09', '2027-03-23',
  '2027-04-13', '2027-04-27', '2027-05-11', '2027-05-25', '2027-06-08', '2027-06-22'];
const GOY9_GROUPS = [
  { label: '새싹 단계', classes: ['새싹 가', '새싹 나', '새싹 다', '새싹 라'] },
  { label: '나무 단계', classes: ['나무 가', '나무 나', '나무 다', '나무 라'] },
  { label: '열매 단계', classes: ['열매 가', '열매 나', '열매 다', '열매 라', '열매 마', '열매 바'] },
  { label: '주제 집중 과정', classes: ['우리고전', '한국사', '세계사'] },
];
/* 반별 1~12회차 도서 (같은 책이 두 회차에 걸치면 두 번 적습니다) */
const GOY9_STAGE_BOOKS = {
  '새싹 가': ['무서운 호랑이들의 가슴 찡한 이야기', '무서운 호랑이들의 가슴 찡한 이야기', '배꼽 빠지게 웃기고 재미난 똥 이야기', '배꼽 빠지게 웃기고 재미난 똥 이야기', '올깃 쫄깃 찰지고 맛난 떡 이야기', '올깃 쫄깃 찰지고 맛난 떡 이야기', '사랑이 솔솔 효자 효녀들의 가슴 뭉클한 이야기', '사랑이 솔솔 효자 효녀들의 가슴 뭉클한 이야기', '속이 뻥 뚫리는 유쾌한 명판결 이야기', '속이 뻥 뚫리는 유쾌한 명판결 이야기', '욕심 한 보따리 웃음 한 보따리 돈 이야기', '욕심 한 보따리 웃음 한 보따리 돈 이야기'],
  '새싹 나': ['어린이 아라비안나이트', '어린이 아라비안나이트', '안데르센', '안데르센', '안데르센', '책 먹는 여우', '찰스 디킨스', '찰스 디킨스', '오세암', '오세암', '아홉 살 진로 멘토', '아홉 살 진로 멘토'],
  '새싹 다': ['이솝 이야기', '이솝 이야기', '이솝 이야기', '이솝 이야기', '밤티 마을 큰돌이네 집', '밤티 마을 영미네 집', '밤티 마을 봄이네 집', '밤티 마을 마리네 집', '나쁜 어린이 표', '화요일의 두꺼비', '어린이를 위한 우동 한 그릇', '어린이를 위한 우동 한 그릇'],
  '새싹 라': ['행복한 왕자', '마법의 설탕 두 조각', '걸리버 여행기', '걸리버 여행기', '토끼전', '내 이름은 삐삐 롱스타킹', '행복한 청소부', '로테와 루이제', '찰리와 초콜릿 공장', '고정욱 선생님이 들려주는 세종대왕', '마틸다', '옹고집전'],
  '나무 가': ['꽃들에게 희망을', '우리의 챔피언 대니', '이상한 나라의 앨리스', '꿀벌 마야의 모험', '샬롯의 거미줄', '플랜더스의 개', '호두까기 인형', '흥부전', '피터 팬', '마당을 나온 암탉', '장발장', null],
  '나무 나': ['하이디', '키다리 아저씨', '장애를 넘어 인류애에 이른 헬렌 켈러', '피노키오', '춤추는 소매 바람을 따라 휘날리니', '춤추는 소매 바람을 따라 휘날리니', '홍당무', '안중근', '경제의 핏줄, 화폐', '몽실 언니', '파브르 식물 이야기 1', null],
  '나무 다': ['사랑의 학교 1', '옹주의 결혼식', '별 : 알퐁스 도데 단편선', '별 : 알퐁스 도데 단편선', '안네의 일기', '갈매기의 꿈', '난중일기', '톰 소여의 모험', '오 헨리 단편선', '오 헨리 단편선', '80일간의 세계일주', null],
  '나무 라': ['버드나무에 부는 바람', '사자왕 형제의 모험', '청년 노동자 전태일', '보물섬', '정글북', '정글북', '빨간 머리 앤', '빨간 머리 앤', '언젠가 우리가 같은 별을 바라본다면', '초정리 편지', '정민 선생님이 들려주는 고전 독서법', null],
  '열매 가': ['어린 왕자', '로빈슨 크루소', '로빈슨 크루소', '열하일기', '나의 라임 오렌지나무', '천로역정', '동물농장', '지킬 박사와 하이드', '사람은 무엇으로 사는가', '무엇이 꿈이고 무엇이 꿈이 아니더냐', '프랑켄슈타인', null],
  '열매 나': ['우리들의 일그러진 영웅', '위대한 영혼, 간디', '춘향전 : 사랑 사랑 내 사랑이야', '허클베리 핀의 모험', '오페라의 유령', '아이작 아시모프의 과학 에세이', '한국단편소설 40', '한국단편소설 40', '한국단편소설 40', '쉽게 읽는 백범일지', '쉽게 읽는 백범일지', null],
  '열매 다': ['파브르 곤충기 1', '파브르 곤충기 1', '제인 에어', '제인 에어', '해저 2만리', '해저 2만리', '셰익스피어 4대 비극', '셰익스피어 4대 비극', '금오신화', '대지', '1984', null],
  '열매 라': ['변신', '변신', '노인과 바다', '오만과 편견', '걸리버 여행기', '걸리버 여행기', '셰익스피어 5대 희극', '셰익스피어 5대 희극', '소크라테스의 변명', '소크라테스의 변명', '멋진 신세계', null],
  '열매 마': ['대학·중용', '명상록', '역사란 무엇인가', '자유론', '사피엔스', '사피엔스', '코스모스', '코스모스', '페스트', '벤저민 프랭클린 자서전', '북유럽 신화', null],
  '열매 바': ['채근담', '플라톤 국가', '플라톤 국가', '공리주의', '호모 데우스', '호모 데우스', '위대한 개츠비', '총 균 쇠', '총 균 쇠', '총 균 쇠', '빅터 프랭클의 죽음의 수용소에서', null],
  '우리고전': ['강림도령', '허생전', '장화홍련전', '삼국유사 : 건국 신화', '박씨전', '두껍전', '최치원전', '서사무가', '삼국유사 : 이야기 편', '전우치전', '박문수전', null],
  '한국사': ['어린이를 위한 역사의 쓸모 1', '고래 233마리', '한국사 편지 1', '나는 비단길로 간다', '한국사 편지 1', '어린이를 위한 역사의 쓸모 2', '한국사 편지 2', '마음으로 새기는 글자, 직지', '첩자가 된 아이', '한국사 편지 2', '붉은 보자기', '조광조와 나뭇잎 글씨'],
  '세계사': ['교양 있는 우리 아이를 위한 세계역사 이야기 1', '교양 있는 우리 아이를 위한 세계역사 이야기 1', '교양 있는 우리 아이를 위한 세계역사 이야기 2', '교양 있는 우리 아이를 위한 세계역사 이야기 2', '교양 있는 우리 아이를 위한 세계역사 이야기 3', '교양 있는 우리 아이를 위한 세계역사 이야기 3', '교양 있는 우리 아이를 위한 세계역사 이야기 4', '교양 있는 우리 아이를 위한 세계역사 이야기 4', '교양 있는 우리 아이를 위한 세계역사 이야기 5', '교양 있는 우리 아이를 위한 세계역사 이야기 5', '곰브리치 세계사', null],
};
const GOY9_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/* ============================================================
   🗂️ 회차 기본 자료 (2026-12-17 지영님 요청)
   ------------------------------------------------------------
   네이버 카페 「고전으로 여는 세상」 전체공개 글에서 모아 둔
   · 단계별 명심보감(새싹·나무)·논어(열매) 카드 — 1장이 1회차
   · 단계별 모임일정·도서목록 PDF
   를 '반 단계 + 회차'로 찾아 줍니다. 카탈로그는 materials.js(GOY_MATS),
   실제 파일은 /cafe/ 아래에 있습니다.

   고여세 반이면 회차 공지에 이 자료가 **기본값으로 들어가고**,
   선생님은 공지 쓰기·수정의 `🗂️ 회차 기본 자료` 칸에서 체크를 풀어
   빼거나, 반 화면의 `🗂️ 회차 자료`에서 1~12회차를 따로 볼 수 있어요.
   ============================================================ */
const GOY_MAT_PREFIX = '/cafe/';
function goyMatURL(rel) {
  if (!rel) return '';
  const origin = String(location.origin || '').replace(/\/+$/, '');
  const path = String(rel).split('/').map((s) => encodeURIComponent(s)).join('/');
  return `${origin}${GOY_MAT_PREFIX}${path}`;
}
/* '새싹-가' · '새싹 가단계' · '고여세 새싹 가' → '새싹 가' */
function goyMatStageKey(name) {
  const s = String(name || '');
  if (!s || typeof GOY_MATS === 'undefined' || !GOY_MATS.stages) return '';
  const norm = (x) => String(x || '').replace(/고여세|단계|시즌\s*\d+|\s|-|_/g, '');
  const key = norm(s);
  if (!key) return '';
  return Object.keys(GOY_MATS.stages).find((k) => norm(k) === key) || '';
}
/* 이 반의 단계 — 서버(classes.goyeose_stage) → 반 이름 순서로 찾습니다. */
function classStage(cls) {
  if (!cls) return '';
  return goyMatStageKey(cls.goyeose_stage) || goyMatStageKey(cls.name);
}
function goyMatStage(stage) {
  if (typeof GOY_MATS === 'undefined' || !GOY_MATS.stages) return null;
  return GOY_MATS.stages[goyMatStageKey(stage) || stage] || null;
}
/* 그 단계의 카드 이름 — 명심보감 / 논어 */
function goyMatCardName(stage) {
  const st = goyMatStage(stage);
  if (!st || !st.cards) return '';
  return String(st.cards.label || '').replace(/\s*카드$/, '');
}
/* 회차 카드 한 장 */
function goyMatCard(stage, round) {
  const st = goyMatStage(stage);
  const n = Number(round);
  if (!st || !st.cards || !(n > 0)) return null;
  const f = st.cards.files[n - 1];
  if (!f) return null;
  return { url: goyMatURL(`${st.cards.dir}/${f}`), label: `${st.cards.label} ${n}회차`, round: n };
}
/* 단계 모임일정·도서목록 PDF */
function goyMatPdf(stage) {
  const st = goyMatStage(stage);
  if (!st || !st.pdf) return null;
  return { url: goyMatURL(st.pdf.url), label: st.pdf.label || '모임일정·도서목록' };
}
function goyMatBookcards(stage) {
  const st = goyMatStage(stage);
  if (!st || !Array.isArray(st.bookcards)) return [];
  return st.bookcards.map((rel, i) => ({ url: goyMatURL(rel), label: `단계 도서안내 ${i + 1}` }));
}
/* 회차 하나에 딸린 기본 자료 묶음 */
function goyRoundMats(stage, round) {
  if (!stage || !(Number(round) > 0)) return null;
  const card = goyMatCard(stage, round);
  const pdf = goyMatPdf(stage);
  if (!card && !pdf) return null;
  return { stage, round: Number(round), card, pdf };
}
/* 삭제한 옛 시즌9 전체 회차별 도서안내(글 1819 · img/round9) 이미지인지 — 공지 수정 때 함께 걷어 냅니다 */
function isRetiredRoundBook(url) {
  return String(url || '').indexOf(`${GOY_MAT_PREFIX}img/round9/`) >= 0;
}
/* 고정 URL이 회차 기본 자료(카페 카드)·삭제한 옛 회차별 도서안내인지 — 첨부 사진과 갈라 담을 때 */
function isGoyMatImage(url) {
  const s = String(url || '');
  return s.indexOf(`${GOY_MAT_PREFIX}img/myeongsim/`) >= 0 || isRetiredRoundBook(s);
}

/* 고여세 선정도서 153권(17개 반)의 서지 정보 — 고여세 홈페이지(books.json)와 알라딘 상품정보
   반을 만들 때 제목만 넣으면 표지·지은이·출판사가 비어 보여서, 이 정보로 책을 함께 만들어 답니다.
   [지은이, 출판사, 쪽수, 표지, 링크, 분야] */
const GOY9_BOOK_INFO = {
  '무서운 호랑이들의 가슴 찡한 이야기': ['이미애 지음 · 백대승 그림', '미래아이', 105, 'https://image.aladin.co.kr/product/31567/76/cover200/898394708x_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=315677621', '어린이'],
  '배꼽 빠지게 웃기고 재미난 똥 이야기': ['박혜숙 지음 · 한상언 그림', '미래아이', 105, 'https://image.aladin.co.kr/product/457/91/cover200/8983945648_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=4579101', '어린이'],
  '올깃 쫄깃 찰지고 맛난 떡 이야기': ['양혜원 글 · 한상언 그림', '미래아이', 104, 'https://image.aladin.co.kr/product/3269/73/cover200/898394756x_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=32697340', '어린이'],
  '사랑이 솔솔 효자 효녀들의 가슴 뭉클한 이야기': ['고하은 글 · 신유미 그림', '미래아이', 112, 'https://image.aladin.co.kr/product/9521/40/cover200/898394806x_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=95214027', '어린이'],
  '속이 뻥 뚫리는 유쾌한 명판결 이야기': ['김은의 지음 · 김이솔 그림', '미래아이', 104, 'https://image.aladin.co.kr/product/3106/66/cover200/8983947543_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=31066612', '어린이'],
  '욕심 한 보따리 웃음 한 보따리 돈 이야기': ['박영란 글 · 이규옥 그림', '미래아이', 102, 'https://image.aladin.co.kr/product/2912/89/cover200/8983947519_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=29128920', '어린이'],
  '어린이 아라비안나이트': ['김수연 엮음 · 노성욱 그림', '홍진P&M', 216, 'https://image.aladin.co.kr/product/349/81/cover200/8961424017_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=3498120', '어린이'],
  '안데르센': ['이미애 엮음 · 한스 크리스티안 안데르센 원작', '미래엔아이세움', 256, 'https://image.aladin.co.kr/product/11761/43/cover200/8937857472_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=117614370', '어린이'],
  '책 먹는 여우': ['프란치스카 비어만 지음 · 김경연 옮김', '주니어김영사', 50, 'https://image.aladin.co.kr/product/30/17/cover200/8934908068_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=301709', '어린이'],
  '찰스 디킨스': ['지연서 지음', '그린북', 197, 'https://image.aladin.co.kr/product/55/61/cover200/8955881428_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=556128', '어린이'],
  '오세암': ['정채봉 지음 · 송진헌 그림', '샘터사', 156, 'https://image.aladin.co.kr/product/64/99/cover200/8946416319_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=649957', '어린이'],
  '아홉 살 진로 멘토': ['최수복 지음 · 배현정 그림', '북멘토', 192, 'https://image.aladin.co.kr/product/2074/4/cover200/896319065x_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=20740461', '어린이'],
  '이솝 이야기': ['이솝 글 · 김수희 옮김', '어린이작가정신', 56, 'https://image.aladin.co.kr/product/261/14/cover200/8972889334_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=2611441', '어린이'],
  '밤티 마을 큰돌이네 집': ['이금이 지음 · 한지선 그림', '밤티', 164, 'https://image.aladin.co.kr/product/33643/25/cover200/k752939311_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=336432508', '어린이'],
  '밤티 마을 영미네 집': ['이금이 지음 · 한지선 그림', '밤티', 128, 'https://image.aladin.co.kr/product/33643/26/cover200/k702939311_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=336432698', '어린이'],
  '밤티 마을 봄이네 집': ['이금이 지음 · 한지선 그림', '밤티', 144, 'https://image.aladin.co.kr/product/33643/28/cover200/k862939311_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=336432892', '어린이'],
  '밤티 마을 마리네 집': ['이금이 지음 · 한지선 그림', '밤티', 200, 'https://image.aladin.co.kr/product/33643/30/cover200/k842939311_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=336433084', '어린이'],
  '나쁜 어린이 표': ['황선미 지음 · 산사 그림', '시공주니어', 76, 'https://image.aladin.co.kr/product/33316/28/cover200/k132938580_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=333162813', '어린이'],
  '화요일의 두꺼비': ['러셀 에릭슨 지음 · 햇살과나무꾼 옮김', '사계절', 104, 'https://image.aladin.co.kr/product/3981/11/cover200/8958287489_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=39811151', '어린이'],
  '어린이를 위한 우동 한 그릇': ['구리 료헤이,다케모도 고노스케 지음 · 최영혁 옮김', '청조사', 152, 'https://image.aladin.co.kr/product/5406/87/cover200/8973223615_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=54068743', '어린이'],
  '행복한 왕자': ['오스카 와일드 지음 · 이정주 옮김', '어린이작가정신', 48, 'https://image.aladin.co.kr/product/28375/97/cover200/k192835608_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=283759750', '어린이'],
  '마법의 설탕 두 조각': ['미하엘 엔데 지음 · 유혜자 옮김', '한길사', 92, 'https://image.aladin.co.kr/product/27/73/cover200/8935652792_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=277339', '어린이'],
  '걸리버 여행기': ['조너선 스위프트 지음 · 고은주 엮음', '미래엔아이세움', 216, 'https://image.aladin.co.kr/product/23140/79/cover200/k352637804_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=231407933', '어린이'],
  '토끼전': ['장주식 지음 · 김용철 그림', '한겨레아이들', 111, 'https://image.aladin.co.kr/product/93/53/cover200/k362734233_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=935364', '어린이'],
  '내 이름은 삐삐 롱스타킹': ['아스트리드 린드그렌 지음 · 햇살과나무꾼 옮김', '시공주니어', 200, 'https://image.aladin.co.kr/product/10931/39/cover200/8952785401_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=109313959', '어린이'],
  '행복한 청소부': ['모니카 페트 지음 · 김경연 옮김', '풀빛', 30, 'https://image.aladin.co.kr/product/25/38/cover200/8974749157_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=253875', '어린이'],
  '로테와 루이제': ['에리히 캐스트너 지음 · 김서정 옮김', '시공주니어', 232, 'https://image.aladin.co.kr/product/16194/11/cover200/8952787234_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=161941120', '어린이'],
  '찰리와 초콜릿 공장': ['로알드 달 지음 · 지혜연 옮김', '시공주니어', 260, 'https://image.aladin.co.kr/product/18009/53/cover200/8952788710_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=180095300', '어린이'],
  '고정욱 선생님이 들려주는 세종대왕': ['고정욱 지음 · 이강 그림', '산하', 104, 'https://image.aladin.co.kr/product/5908/18/cover200/8976504615_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=59081815', '어린이'],
  '마틸다': ['로알드 달 지음 · 김난령 옮김', '시공주니어', 320, 'https://image.aladin.co.kr/product/16843/39/cover200/s222838039_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=168433923', '어린이'],
  '옹고집전': ['박철 지음 · 조혜란 그림', '창비', 113, 'https://image.aladin.co.kr/product/49/37/cover200/8936449087_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=493747', '어린이'],
  '꽃들에게 희망을': ['트리나 폴러스 지음 · 김석희 옮김', '시공주니어', 160, 'https://image.aladin.co.kr/product/10274/15/cover200/8952783506_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=102741580', '어린이'],
  '우리의 챔피언 대니': ['로알드 달 지음 · 지혜연 옮김', '시공주니어', 316, 'https://image.aladin.co.kr/product/23096/70/cover200/k222637693_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=230967084', '어린이'],
  '이상한 나라의 앨리스': ['루이스 캐럴 지음 · 김민지 그림 · 김양미 옮김', '인디고(글담)', 208, 'https://image.aladin.co.kr/product/14930/18/cover200/k062533763_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=149301866', '문학'],
  '꿀벌 마야의 모험': ['발데마르 본젤스 지음 · 프리츠 프랑케 그림 · 김영진 옮김', '시공주니어', 236, 'https://image.aladin.co.kr/product/18559/1/cover200/8952788079_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=185590153', '어린이'],
  '샬롯의 거미줄': ['엘윈 브룩스 화이트 지음 · 김화곤 옮김', '시공주니어', 242, 'https://image.aladin.co.kr/product/17163/92/cover200/8952787595_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=171639221', '어린이'],
  '플랜더스의 개': ['위다 지음 · 노은정 옮김', '비룡소', 232, 'https://image.aladin.co.kr/product/53/53/cover200/8949140845_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=535360', '어린이'],
  '호두까기 인형': ['E.T.A. 호프만 지음 · 문성원 옮김', '시공주니어', 176, 'https://image.aladin.co.kr/product/17974/86/cover200/8952788001_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=179748681', '어린이'],
  '흥부전': ['서정오 지음 · 이부록 그림', '현암사', 128, 'https://image.aladin.co.kr/product/1248/4/cover200/8932372969_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=12480475', '어린이'],
  '피터 팬': ['제임스 매튜 배리 지음 · 메이블 루시 애트웰 그림 · 김영선 옮김', '시공주니어', 279, 'https://image.aladin.co.kr/product/60/2/cover200/8952744462_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=600211', '어린이'],
  '마당을 나온 암탉': ['황선미 지음 · 김환영 그림', '사계절', 199, 'https://image.aladin.co.kr/product/34/91/cover200/8971968710_2.gif', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=349172', '어린이'],
  '장발장': ['빅토르 위고 지음 · 강산 그림 · 신윤덕 옮김 · 김준우 해설', '삼성출판사', 255, 'https://image.aladin.co.kr/product/8096/23/cover200/8915100239_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=80962348', '어린이'],
  '하이디': ['요한나 슈피리 지음 · 김민지 그림 · 정지현 옮김', '인디고(글담)', 494, 'https://image.aladin.co.kr/product/23419/67/cover200/k782638381_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=234196704', '어린이'],
  '키다리 아저씨': ['진 웹스터 지음 · 김지혁 그림 · 김양미 옮김', '인디고(글담)', 272, 'https://image.aladin.co.kr/product/14234/56/cover200/k792532636_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=142345653', '문학'],
  '장애를 넘어 인류애에 이른 헬렌 켈러': ['권태선 지음 · 원혜영 그림', '창비', 184, 'https://image.aladin.co.kr/product/793/74/cover200/8936446096_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=7937469', '어린이'],
  '피노키오': ['카를로 콜로디 지음 · 야센 기젤레프 그림 · 김홍래 옮김', '시공주니어', 64, 'https://image.aladin.co.kr/product/18027/99/cover200/8952787900_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=180279950', '어린이'],
  '춤추는 소매 바람을 따라 휘날리니': ['류수열 지음 · 이승민 그림', '나라말', 170, 'https://image.aladin.co.kr/product/44/85/cover200/8996851515_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=448507', '청소년'],
  '홍당무': ['쥘 르나르 지음 · 프란시스크 풀봇 그림 · 김주경 옮김', '시공주니어', 270, 'https://image.aladin.co.kr/product/18558/28/cover200/8952788109_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=185582888', '어린이'],
  '안중근': ['조정래 지음 · 이택구 그림', '문학동네', 176, 'https://image.aladin.co.kr/product/99/51/cover200/8954604110_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=995130', '어린이'],
  '경제의 핏줄, 화폐': ['김성호 지음 · 성연 그림', '미래아이', 152, 'https://image.aladin.co.kr/product/2779/9/cover200/8983947489_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=27790940', '어린이'],
  '몽실 언니': ['권정생 지음 · 이철수 그림', '창비', 300, 'https://image.aladin.co.kr/product/1634/54/cover200/893643389x_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=16345414', '어린이'],
  '파브르 식물 이야기 1': ['장 앙리 파브르 지음 · 추둘란 엮음 · 이제호 그림', '사계절', null, 'https://image.aladin.co.kr/product/38714/40/cover200/k902136632_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=387144040', ''],
  '사랑의 학교 1': ['에드몬도 데 아미치스 글 · 이현경 옮김', '창비', 208, 'https://image.aladin.co.kr/product/6/85/cover200/893644154x_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=68506', '어린이'],
  '옹주의 결혼식': ['최나미 지음 · 홍선주 그림', '푸른숲주니어', 176, 'https://image.aladin.co.kr/product/1420/54/cover200/8971846666_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=14205445', '어린이'],
  '별 : 알퐁스 도데 단편선': ['알퐁스 도데 지음 · 김윤진 옮김', '비룡소', 268, 'https://image.aladin.co.kr/product/3759/55/cover200/8949141108_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=37595571', '어린이'],
  '안네의 일기': ['안네 프랑크 지음 · 한상남 엮음 · 이주현 그림', '지경사', 217, 'https://image.aladin.co.kr/product/34254/13/cover200/8931934440_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=342541398', '에세이'],
  '갈매기의 꿈': ['리처드 바크 지음 · 공경희 옮김', '나무옆의자', 160, 'https://image.aladin.co.kr/product/14831/79/cover200/k222532357_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=148317997', '문학'],
  '난중일기': ['이명애 지음 · 박혜선 그림', '파란자전거', 167, 'https://image.aladin.co.kr/product/51/61/cover200/s182636476_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=516146', '어린이'],
  '톰 소여의 모험': ['마크 트웨인 지음 · 도널드 매케이 그림 · 지혜연 옮김', '시공주니어', 371, 'https://image.aladin.co.kr/product/18558/31/cover200/8952787870_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=185583127', '문학'],
  '오 헨리 단편선': ['오 헨리 지음 · 김희정 옮김', '인디북(인디아이)', 207, 'https://image.aladin.co.kr/product/67/22/cover200/8958560886_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=672249', '문학'],
  '80일간의 세계일주': ['쥘 베른 지음 · 레옹 베넷,알퐁스 마리 아돌프 드 뇌빌 그림 · 김주경 옮김', '시공주니어', 170, 'https://image.aladin.co.kr/product/17719/94/cover200/8952788060_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=177199457', '어린이'],
  '버드나무에 부는 바람': ['케네스 그레이엄 지음 · 천은실 그림 · 정지현 옮김', '인디고(글담)', 208, 'https://image.aladin.co.kr/product/24341/53/cover200/k212630704_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=243415308', '어린이'],
  '사자왕 형제의 모험': ['아스트리드 린드그렌 지음 · 김경희 옮김', '창비', 344, 'https://image.aladin.co.kr/product/6285/27/cover200/s962032669_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=62852784', '어린이'],
  '청년 노동자 전태일': ['위기철 지음 · 안미영 그림', '사계절', 211, 'https://image.aladin.co.kr/product/12/87/cover200/8958280999_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=128760', '어린이'],
  '보물섬': ['로버트 루이스 스티븐슨 지음 · 노먼 밀스 프라이스 그림 · 김영선 옮김', '시공주니어', 390, 'https://image.aladin.co.kr/product/18558/90/cover200/8952787986_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=185589084', '어린이'],
  '정글북': ['조셉 러디어드 키플링 지음 · 김민지 그림 · 정윤희 옮김', '인디고(글담)', 336, 'https://image.aladin.co.kr/product/12569/94/cover200/k432532666_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=125699480', '유아'],
  '빨간 머리 앤': ['루시 모드 몽고메리 지음 · 김지혁 그림 · 김양미 옮김', '인디고(글담)', 528, 'https://image.aladin.co.kr/product/14930/18/cover200/k082533763_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=149301863', '문학'],
  '언젠가 우리가 같은 별을 바라본다면': ['차인표 지음 · 제딧 그림', '해결책', 240, 'https://image.aladin.co.kr/product/28513/21/cover200/k882835835_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=285132160', '청소년'],
  '초정리 편지': ['배유안 지음 · 홍선주 그림', '창비', 216, 'https://image.aladin.co.kr/product/2369/5/cover200/8936461443_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=23690596', '어린이'],
  '정민 선생님이 들려주는 고전 독서법': ['정민 지음', '보림', 208, 'https://image.aladin.co.kr/product/1960/34/cover200/8943309007_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=19603489', '어린이'],
  '어린 왕자': ['앙투안 드 생텍쥐페리 지음 · 김민지 그림 · 김미성 옮김', '인디고(글담)', 160, 'https://image.aladin.co.kr/product/11448/66/cover200/k942531907_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=114486625', '문학'],
  '로빈슨 크루소': ['다니엘 디포 지음 · N. C. 와이어스,프레드릭 레드 그림 · 김영선 옮김', '시공주니어', 464, 'https://image.aladin.co.kr/product/18468/41/cover200/895278801x_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=184684100', '어린이'],
  '열하일기': ['이명애 지음 · 박지원 원작 · 안창숙 그림', '파란자전거', 169, 'https://image.aladin.co.kr/product/50/1/cover200/8989192374_3.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=500143', '청소년'],
  '나의 라임 오렌지나무': ['J.M. 바스콘셀로스 지음 · 박동원 옮김', '동녘', 301, 'https://image.aladin.co.kr/product/694/68/cover200/8972976199_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=6946832', '문학'],
  '천로역정': ['존 번연 지음 · 게리 D. 슈미트 엮음 · 배리 모저 그림 · 배응준 옮김', '규장(규장문화사)', 253, 'https://image.aladin.co.kr/product/93/8/cover200/8960970204_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=930874', '종교/역학'],
  '동물농장': ['조지 오웰 지음 · 이종인 옮김', '더스토리', 192, 'https://image.aladin.co.kr/product/24943/31/cover200/k362632692_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=249433196', '문학'],
  '지킬 박사와 하이드': ['로버트 루이스 스티븐슨 지음 · S. G. 흄 비먼 그림 · 마도경 옮김', '더스토리', 160, 'https://image.aladin.co.kr/product/35989/11/cover200/k212037513_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=359891100', '문학'],
  '사람은 무엇으로 사는가': ['레프 니콜라예비치 톨스토이 지음 · 홍대화 옮김', '현대지성', 240, 'https://image.aladin.co.kr/product/26266/28/cover200/k712738584_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=262662801', '문학'],
  '무엇이 꿈이고 무엇이 꿈이 아니더냐': ['이상일 글 · 정은희 그림', '나라말', 332, 'https://image.aladin.co.kr/product/96/81/cover200/8987402886_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=968166', '청소년'],
  '프랑켄슈타인': ['메리 W. 셸리 지음 · 오수원 옮김', '현대지성', 320, 'https://image.aladin.co.kr/product/27148/78/cover200/k612731541_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=271487829', '문학'],
  '우리들의 일그러진 영웅': ['이문열 지음', '다림', 157, 'https://image.aladin.co.kr/product/10/99/cover200/8987721094_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=109939', '어린이'],
  '위대한 영혼, 간디': ['이옥순 글 · 김천일 그림', '창비', 182, 'https://image.aladin.co.kr/product/25/99/cover200/8936441906_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=259934', '어린이'],
  '춘향전 : 사랑 사랑 내 사랑이야': ['임정아 지음 · 이지은 그림', '나라말', 248, 'https://image.aladin.co.kr/product/3563/83/cover200/8997981145_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=35638307', '청소년'],
  '허클베리 핀의 모험': ['마크 트웨인 지음 · 도널드 매케이 그림 · 김경미 옮김', '시공주니어', 488, 'https://image.aladin.co.kr/product/18558/97/cover200/8952788052_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=185589747', '문학'],
  '오페라의 유령': ['가스통 르루 지음 · 베스트트랜스 옮김', '더스토리', 504, 'https://image.aladin.co.kr/product/37093/11/cover200/k642030156_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=370931197', '문학'],
  '아이작 아시모프의 과학 에세이': ['아이작 아시모프 지음 · 권루시안 옮김', '아름다운날', 312, 'https://image.aladin.co.kr/product/99/52/cover200/8989354803_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=995262', '청소년'],
  '한국단편소설 40': ['계용묵,김동인,김유정,나도향,염상섭,이태준,주요섭,채만식,최서해,현진건,전영택 지음 · 박찬영,김형주,성낙수 엮음', '리베르', 664, 'https://image.aladin.co.kr/product/15644/52/cover200/8965820472_3.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=156445263', '청소년'],
  '쉽게 읽는 백범일지': ['김구 지음 · 도진순 엮음', '돌베개', 325, 'https://image.aladin.co.kr/product/60/31/cover200/8971992298_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=603132', ''],
  '파브르 곤충기 1': ['장 앙리 파브르 지음 · 김진일 옮김', '현암사', 384, 'https://image.aladin.co.kr/product/68/10/cover200/8932313881_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=681099', '과학'],
  '제인 에어': ['샬럿 브론테 지음 · 에드먼드 뒬라크 그림 · 나선숙 옮김', '더스토리', 812, 'https://image.aladin.co.kr/product/38698/16/cover200/k652136829_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=386981663', ''],
  '해저 2만리': ['쥘 베른 지음 · 쥘베르 모렐 그림 · 김석희 옮김', '작가정신', 767, 'https://image.aladin.co.kr/product/445/23/cover200/8972883549_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=4452381', '어린이'],
  '셰익스피어 4대 비극': ['윌리엄 셰익스피어 지음 · 셰익스피어 연구회 옮김', '아름다운날', 175, 'https://image.aladin.co.kr/product/38457/60/cover200/k782135714_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=384576032', '어린이'],
  '금오신화': ['김시습 지음 · 김종규 옮김', '현대지성', 232, 'https://image.aladin.co.kr/product/33573/54/cover200/k962939295_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=3357354', '문학'],
  '대지': ['펄 S. 벅 지음 · 안정효 옮김', '문예출판사', 496, 'https://image.aladin.co.kr/product/36254/72/cover200/8931024894_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=362547290', '문학'],
  '1984': ['조지 오웰 지음 · 정영수 옮김', '더스토리', 504, 'https://image.aladin.co.kr/product/36069/72/cover200/k672037144_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=360697217', '문학'],
  '변신': ['프란츠 카프카 지음 · 한영란 옮김', '더스토리', 164, 'https://image.aladin.co.kr/product/35803/7/cover200/k582036559_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=358030747', '문학'],
  '노인과 바다': ['어니스트 헤밍웨이 지음 · 이수정 옮김', '더스토리', 164, 'https://image.aladin.co.kr/product/35803/19/cover200/k952036550_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=358031941', '문학'],
  '오만과 편견': ['제인 오스틴 지음 · 김유미 옮김', '더스토리', 672, 'https://image.aladin.co.kr/product/36069/68/cover200/k562037144_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=360696856', '문학'],
  '셰익스피어 5대 희극': ['윌리엄 셰익스피어 지음 · 셰익스피어 연구회 옮김', '아름다운날', 558, 'https://image.aladin.co.kr/product/36653/18/cover200/k752030986_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=366531870', ''],
  '소크라테스의 변명': ['플라톤 지음 · 황문수 옮김', '문예출판사', 326, 'https://image.aladin.co.kr/product/22/40/cover200/8931003714_3.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=224035', '인문학'],
  '멋진 신세계': ['올더스 헉슬리 지음 · 안정효 옮김', '소담출판사', 400, 'https://image.aladin.co.kr/product/6083/61/cover200/8973814729_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=60836103', '문학'],
  '대학·중용': ['주희 지음 · 김미영 옮김', '홍익', 284, 'https://image.aladin.co.kr/product/30726/0/cover200/k312830449_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=307260022', '인문학'],
  '명상록': ['마르쿠스 아우렐리우스 지음 · 유동범 옮김', '인디북', null, 'https://image.aladin.co.kr/product/702/32/cover200/895856105x_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=7023293', ''],
  '역사란 무엇인가': ['에드워드 H. 카 지음 · 김택현 옮김', '까치', 264, 'https://image.aladin.co.kr/product/5488/28/cover200/8972915815_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=54882836', '역사'],
  '자유론': ['존 스튜어트 밀 지음 · 박문재 옮김', '현대지성', 256, 'https://image.aladin.co.kr/product/14712/56/cover200/s732635364_3.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=147125674', '인문학'],
  '사피엔스': ['유발 하라리 지음 · 조현욱 옮김', '김영사', 648, 'https://image.aladin.co.kr/product/31424/4/cover200/k482832219_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=314240466', '인문학'],
  '코스모스': ['칼 세이건 지음 · 홍승수 옮김', '사이언스북스', 719, 'https://image.aladin.co.kr/product/87/9/cover200/s412032094_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=870950', '과학'],
  '페스트': ['알베르 카뮈 지음 · 변광배 옮김', '더스토리', 404, 'https://image.aladin.co.kr/product/36080/37/cover200/k252037349_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=360803715', '문학'],
  '벤저민 프랭클린 자서전': ['벤자민 프랭클린 지음 · 강주헌 옮김', '현대지성', 312, 'https://image.aladin.co.kr/product/29872/60/cover200/k872838625_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=298726053', '자기계발'],
  '북유럽 신화': ['케빈 크로슬리-홀런드 지음 · 서미석 옮김', '현대지성', 416, 'https://image.aladin.co.kr/product/7588/37/cover200/s152635347_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=75883750', '인문학'],
  '채근담': ['홍자성 지음 · 김성중 옮김', '홍익', 320, 'https://image.aladin.co.kr/product/30726/6/cover200/k782830449_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=307260688', '인문학'],
  '플라톤 국가': ['플라톤 지음 · 박문재 옮김', '현대지성', 552, 'https://image.aladin.co.kr/product/31479/77/cover200/k682832524_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=314797708', '인문학'],
  '공리주의': ['존 스튜어트 밀 지음 · 이종인 옮김', '현대지성', 216, 'https://image.aladin.co.kr/product/24304/80/cover200/k452630592_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=243048009', '인문학'],
  '호모 데우스': ['유발 하라리 지음 · 김명주 옮김', '김영사', 628, 'https://image.aladin.co.kr/product/10044/18/cover200/8934977841_3.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=100441862', '인문학'],
  '위대한 개츠비': ['프랜시스 스콧 피츠제럴드 지음 · 이종인 옮김', '현대지성', 304, 'https://image.aladin.co.kr/product/34334/46/cover200/k212932794_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=343344601', '문학'],
  '총 균 쇠': ['재레드 다이아몬드 지음 · 강주헌 옮김', '김영사', 784, 'https://image.aladin.co.kr/product/31629/43/cover200/8934942460_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=316294397', '인문학'],
  '빅터 프랭클의 죽음의 수용소에서': ['빅터 프랭클 지음 · 이시형 옮김', '청아출판사', 264, 'https://image.aladin.co.kr/product/38224/38/cover200/8936812629_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=382243812', '인문학'],
  '강림도령': ['이용포 글 · 배종숙 그림', '웅진주니어', 116, 'https://image.aladin.co.kr/product/3373/70/cover200/8901161249_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=33737036', '어린이'],
  '허생전': ['최나미 글 · 이경국 그림', '웅진주니어', 120, 'https://image.aladin.co.kr/product/3373/94/cover200/8901161265_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=33739442', '어린이'],
  '장화홍련전': ['방미진 지음 · 오윤화 그림', '웅진주니어', 104, 'https://image.aladin.co.kr/product/3538/13/cover200/8901162229_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=35381307', '어린이'],
  '삼국유사 : 건국 신화': ['이현 지음 · 정승희 그림', '웅진주니어', 156, 'https://image.aladin.co.kr/product/3879/17/cover200/8901163136_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=38791714', '어린이'],
  '박씨전': ['박효미 지음 · 이지은 그림', '웅진주니어', 112, 'https://image.aladin.co.kr/product/4971/56/cover200/8901166402_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=49715686', '어린이'],
  '두껍전': ['김해등 지음 · 강우근 그림', '웅진주니어', 116, 'https://image.aladin.co.kr/product/5995/33/cover200/8901203820_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=59953361', '어린이'],
  '최치원전': ['이용포 지음 · 이광익 그림', '웅진주니어', 128, 'https://image.aladin.co.kr/product/6188/20/cover200/8901203839_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=61882016', '어린이'],
  '서사무가': ['임정자 지음 · 이윤민 그림', '웅진주니어', 124, 'https://image.aladin.co.kr/product/7344/21/cover200/8901205823_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=73442108', '어린이'],
  '삼국유사 : 이야기 편': ['안성훈 지음 · 전미화 그림', '웅진주니어', 176, 'https://image.aladin.co.kr/product/10005/52/cover200/8901214415_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=100055244', '어린이'],
  '전우치전': ['한윤섭 지음 · 김진화 그림', '웅진주니어', 156, 'https://image.aladin.co.kr/product/10006/9/cover200/8901214431_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=100060999', '어린이'],
  '박문수전': ['박효미 지음 · 최미란 그림', '웅진주니어', 112, 'https://image.aladin.co.kr/product/10185/98/cover200/8901214407_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=101859804', '어린이'],
  '어린이를 위한 역사의 쓸모 1': ['최태성 지음 · 신진호 그림', '다산어린이', 208, 'https://image.aladin.co.kr/product/29881/37/cover200/k932838831_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=298813712', '어린이'],
  '고래 233마리': ['곽재식 지음 · 전명진 그림', '주니어김영사', 212, 'https://image.aladin.co.kr/product/29247/55/cover200/8934944536_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=292475550', '어린이'],
  '한국사 편지 1': ['박은봉 지음 · 류동필 그림', '책과함께어린이', 216, 'https://image.aladin.co.kr/product/323/33/cover200/8991221440_3.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=3233324', '어린이'],
  '나는 비단길로 간다': ['이현 지음 · 백대승 그림', '푸른숲주니어', 188, 'https://image.aladin.co.kr/product/2143/17/cover200/8971846844_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=21431744', '어린이'],
  '어린이를 위한 역사의 쓸모 2': ['최태성 지음 · 신진호 그림', '다산어린이', 212, 'https://image.aladin.co.kr/product/30175/79/cover200/k572839792_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=301757990', '어린이'],
  '한국사 편지 2': ['박은봉 지음 · 류동필 그림', '책과함께어린이', 220, 'https://image.aladin.co.kr/product/344/13/cover200/8991221459_3.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=3441341', '어린이'],
  '마음으로 새기는 글자, 직지': ['조경희 지음', '개암나무', 176, 'https://image.aladin.co.kr/product/24743/13/cover200/8968306028_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=247431394', '어린이'],
  '첩자가 된 아이': ['김남중 지음 · 김주경 그림', '푸른숲주니어', 200, 'https://image.aladin.co.kr/product/1488/56/cover200/8971846704_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=14885606', '어린이'],
  '붉은 보자기': ['윤소희 지음 · 홍선주 그림', '파랑새', 168, 'https://image.aladin.co.kr/product/20935/29/cover200/8961558722_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=209352983', '어린이'],
  '조광조와 나뭇잎 글씨': ['김영주 지음 · 이영림 그림', '푸른숲주니어', 120, 'https://image.aladin.co.kr/product/7442/34/cover200/k122434403_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=74423470', '어린이'],
  '한국사 편지 3': ['박은봉 지음', '책과함께어린이', 236, 'https://image.aladin.co.kr/product/362/67/cover200/8991221467_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=3626789', '어린이'],
  '담을 넘은 아이': ['김정민 지음 · 이영환 그림', '비룡소', 164, 'https://image.aladin.co.kr/product/20131/70/cover200/8949121859_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=201317060', '어린이'],
  '어린이를 위한 역사의 쓸모 3': ['최태성 지음 · 신진호 그림', '다산어린이', 208, 'https://image.aladin.co.kr/product/30494/85/cover200/k992830580_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=304948523', '어린이'],
  '책과 노니는 집': ['이영서 지음 · 김동성 그림', '문학동네', 192, 'https://image.aladin.co.kr/product/305/6/cover200/8954607349_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=3050621', '어린이'],
  '한국사 편지 4': ['박은봉 지음', '책과함께어린이', 260, 'https://image.aladin.co.kr/product/374/45/cover200/8991221475_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=3744533', '어린이'],
  '서찰을 전하는 아이': ['한윤섭 지음 · 백대승 그림', '푸른숲주니어', 176, 'https://image.aladin.co.kr/product/1371/69/cover200/897184664x_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=13716985', '어린이'],
  '마사코의 질문': ['손연자 지음 · 김재홍 그림', '푸른책들', 207, 'https://image.aladin.co.kr/product/438/71/cover200/8957981853_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=4387138', '어린이'],
  '한국사 편지 5': ['박은봉 지음 · 박지훈 그림', '책과함께어린이', 300, 'https://image.aladin.co.kr/product/409/57/cover200/8991221483_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=4095770', '어린이'],
  '오월의 달리기': ['김해원 지음 · 홍정선 그림', '푸른숲주니어', 176, 'https://image.aladin.co.kr/product/2652/92/cover200/s182731049_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=26529286', '어린이'],
  '교양 있는 우리 아이를 위한 세계역사 이야기 1': ['수잔 와이즈 바우어 지음 · 이계정 옮김', '꼬마이실', 440, 'https://image.aladin.co.kr/product/46/53/cover200/8931380089_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=465394', '어린이'],
  '교양 있는 우리 아이를 위한 세계역사 이야기 2': ['수잔 와이즈 바우어 지음 · 최수민 옮김', '꼬마이실', 580, 'https://image.aladin.co.kr/product/48/29/cover200/s432635629_1.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=482962', '어린이'],
  '교양 있는 우리 아이를 위한 세계역사 이야기 3': ['수잔 와이즈 바우어 지음 · 최수민 옮김', '꼬마이실', 624, 'https://image.aladin.co.kr/product/50/36/cover200/8931380100_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=503689', '어린이'],
  '교양 있는 우리 아이를 위한 세계역사 이야기 4': ['수잔 와이즈 바우어 지음 · 최수민 옮김', '꼬마이실', 416, 'https://image.aladin.co.kr/product/57/36/cover200/8931380119_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=573660', '어린이'],
  '교양 있는 우리 아이를 위한 세계역사 이야기 5': ['수잔 와이즈 바우어 지음 · 보라 옮김', '꼬마이실', 462, 'https://image.aladin.co.kr/product/57/89/cover200/8931380259_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=578927', '어린이'],
  '곰브리치 세계사': ['에른스트 H. 곰브리치 지음 · 박민수 옮김', '비룡소', 440, 'https://image.aladin.co.kr/product/19442/18/cover200/8949189534_2.jpg', 'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=194421842', '청소년'],
};

/* 같은 제목인데 단계마다 다른 책인 경우(예: 《걸리버 여행기》 — 새싹 라는 아동축약본(미래엔아이세움),
   열매 라는 현대지성 완역본) — 단계별 서지 정보를 따로 둡니다. 키는 '단계|제목'.
   (2026-12-17 지영님: 열매 라 걸리버 카드에 아동판 표지가 붙던 문제)
   [지은이, 출판사, 쪽수, 표지, 링크, 분야] */
const GOY9_STAGE_INFO = {
  '열매 라|걸리버 여행기': ['조너선 스위프트 지음 · 이종인 옮김', '현대지성', 416,
    'https://image.aladin.co.kr/product/20493/36/cover200/k422635457_1.jpg',
    'https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=204933643', '문학'],
};

function goy9TitleKey(s) {
  return String(s || '').replace(/[\s《》〈〉「」『』()（）\[\]{},.:;·'"’“”`~\-–—_/]/g, '').toLowerCase();
}
/* 선정도서 정보(지은이·출판사·쪽수·표지·링크·분야)를 제목으로 찾습니다.
   단계를 주면 그 단계 전용 정보(GOY9_STAGE_INFO)를 먼저 봅니다. */
let goy9InfoIdx = null;
let goy9StageInfoIdx = null;
function goy9BookInfo(title, stage) {
  const k = goy9TitleKey(title);
  if (stage) {
    if (!goy9StageInfoIdx) {
      goy9StageInfoIdx = {};
      Object.keys(GOY9_STAGE_INFO).forEach((key) => {
        const i = key.indexOf('|');
        goy9StageInfoIdx[goy9TitleKey(key.slice(0, i)) + '|' + goy9TitleKey(key.slice(i + 1))] = GOY9_STAGE_INFO[key];
      });
    }
    const ov = goy9StageInfoIdx[goy9TitleKey(stage) + '|' + k];
    if (ov) return { author: ov[0] || '', publisher: ov[1] || '', pages: ov[2] || null,
      cover_url: ov[3] || '', link: ov[4] || '', genre: ov[5] || '' };
  }
  if (!goy9InfoIdx) {
    goy9InfoIdx = {};
    Object.keys(GOY9_BOOK_INFO).forEach((t) => { goy9InfoIdx[goy9TitleKey(t)] = GOY9_BOOK_INFO[t]; });
  }
  const v = goy9InfoIdx[k];
  if (!v) return null;
  return { author: v[0] || '', publisher: v[1] || '', pages: v[2] || null,
    cover_url: v[3] || '', link: v[4] || '', genre: v[5] || '' };
}
/* 고여세 선정도서를 담아 둘 내 개인 목록 — 반을 만들 때 정보까지 가진 책을 여기에 만들어 잇습니다. */
const GOY9_BOOK_LIST = '고여세 선정도서';
let goy9ListReady = false;
async function goy9EnsureBookList() {
  if (goy9ListReady) return;
  try {
    await rpc('list_create', targs({ p_list_name: GOY9_BOOK_LIST }));
    goy9ListReady = true;
    clearCatalogCache();
  } catch (e) { console.warn('고여세 선정도서 목록 준비 실패', e); }
}
/* 이 책을 반 책에 이을 도서 id.
   도서 목록에 표지·출판사까지 있는 책이 있으면 그것을 잇고,
   없으면 선정도서 정보로 '고여세 선정도서' 목록에 책을 하나 만들어
   표지·지은이·출판사·쪽수까지 함께 답니다.
   (2026-12-17 지영님: 반을 만들면 책 정보도 함께 들어가야 함) */
async function goy9EnsureBook(title, idx, stage) {
  const key = goy9TitleKey(title);
  const info = goy9BookInfo(title, stage);
  const hit = goy9PickCatalog(idx, title, info);
  const hitReady = !!(hit && hit.id && String(hit.cover_url || '').trim() && String(hit.publisher || '').trim());
  // 출판사가 선정도서와 다르면(단계별 다른 판본) 그 책을 쓰지 않고 선정도서 정보로 새로 만듭니다.
  const samePublisher = !info || !info.publisher || (hit && String(hit.publisher || '').trim() === String(info.publisher).trim());
  if (hitReady && samePublisher) return hit.id;
  if (!info) return hit ? hit.id : null;
  await goy9EnsureBookList();
  try {
    const made = await rpc('book_create', targs({
      p_stage: GOY9_BOOK_LIST, p_title: title,
      p_author: info.author, p_publisher: info.publisher, p_pages: info.pages,
      p_cover_url: info.cover_url, p_link: info.link, p_note: '', p_genre: info.genre,
    }));
    if (made && made.id) {
      (idx[key] = idx[key] || []).unshift({ id: made.id, title, cover_url: info.cover_url, publisher: info.publisher, pages: info.pages });
      clearCatalogCache();
      return made.id;
    }
  } catch (e) {
    console.warn('고여세 책 정보 등록 실패', title, e);
  }
  return hit ? hit.id : null;
}
function goy9Rounds(stage) {
  const titles = GOY9_STAGE_BOOKS[stage] || [];
  return GOY9_DATES.map((date, i) => ({ n: i + 1, date, title: titles[i] || '' }));
}
/* 이 반이 읽는 책 — 같은 책은 처음 읽는 회차 날짜(read_on)로 한 번만 */
function goy9Books(stage) {
  const seen = {};
  const out = [];
  goy9Rounds(stage).forEach((r) => {
    const key = goy9TitleKey(r.title);
    if (!r.title || seen[key]) return;
    seen[key] = 1;
    out.push({ title: r.title, read_on: r.date, round: r.n });
  });
  return out;
}
function goy9DayLabel(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return String(iso || '');
  const w = GOY9_WEEKDAYS[new Date(y, m - 1, d).getDay()] || '';
  return `${y}년 ${m}월 ${d}일${w ? ` (${w})` : ''}`;
}
/* 도서 목록(카탈로그)에서 제목으로 같은 책을 찾아 표지까지 붙입니다.
   제목이 같은 책이 여럿(단계별 다른 판본)이면 모두 모아 두고, 고를 때 출판사를 봅니다. */
async function goy9CatalogIndex() {
  let cat = [];
  try { cat = await rpc('catalog', targs(), 40000) || []; } catch (e) { cat = []; }
  const idx = {};
  cat.forEach((b) => {
    const k = goy9TitleKey(b && b.title);
    if (!k) return;
    (idx[k] = idx[k] || []).push(b);
  });
  return idx;
}
/* 카탈로그 후보 중 이 책에 맞는 것 — 표지·출판사가 있고, 출판사가 선정도서와 같은 것을 먼저. */
function goy9PickCatalog(idx, title, info) {
  const list = idx[goy9TitleKey(title)] || [];
  const ready = (b) => b && b.id && String(b.cover_url || '').trim() && String(b.publisher || '').trim();
  const want = String((info && info.publisher) || '').trim();
  return list.find((b) => ready(b) && want && String(b.publisher || '').trim() === want)
    || list.find(ready) || list[0] || null;
}
/* 반 하나에 도서와 1~12회차 공지를 차례로 넣습니다 (기존 교사 RPC만 사용) */
/* 회차 공지 하나의 본문 — 회차 안내 + 그 회차 기본 자료(카드·PDF) */
function goyRoundNoticeBody(stage, r) {
  const lines = [
    `🌿 고여세 시즌 9 · ${r.n}회차 안내`,
    '',
    `🗓 모임: ${goy9DayLabel(r.date)}`,
  ];
  if (r.title) {
    lines.push(`📚 함께 읽는 책: 《${r.title}》`, '', '· 모임 전까지 책을 읽고 와 주세요.');
  } else {
    lines.push('✍️ 이번 회차는 글쓰기입니다. 함께 읽은 책으로 글을 씁니다.');
  }
  const mats = goyRoundMats(stage, r.n);
  const imgs = [];
  if (mats && mats.card) {
    imgs.push(mats.card.url);
    lines.push('', `🗂️ 오늘 함께 볼 ${goyMatCardName(stage) || '명심보감·논어'} 카드`);
  }
  const mat = (mats && mats.pdf) ? { pdf: { url: mats.pdf.url, label: mats.pdf.label } } : null;
  return composeNoticeBody(lines.join('\n'), imgs, mat);
}
/* 단계별 모임일정·도서목록 PDF — 상단 고정 공지 하나 */
function goyPinnedMaterialsBody(stage) {
  const pdf = goyMatPdf(stage);
  if (!pdf) return '';
  const cards = goyMatBookcards(stage).map((c) => c.url);
  const lines = [
    `📅 ${stage} 모임일정·도서목록`,
    '',
    '이번 시즌 모임 날짜와 함께 읽는 책 목록입니다. 아래 PDF를 내려받아 두면 모임 때 바로 볼 수 있어요.',
    '',
    '· 회차 공지에도 그 회차의 명심보감·논어 카드가 함께 들어 있습니다.',
  ];
  return composeNoticeBody(lines.join('\n'), cards, { pdf: { url: pdf.url, label: pdf.label } });
}
/* 고여세 반에 1~12회차 공지 + 회차 기본 자료를 채웁니다.
   · skipExisting: 같은 회차·같은 모임 날짜 공지가 이미 있으면 건드리지 않습니다.
   · 기존 교사 RPC(teacher_notice_list / teacher_notice_save)만 씁니다. */
async function goySeedRoundNotices(classId, stage, opts) {
  const o = opts || {};
  const rounds = goy9Rounds(stage);
  const res = { noticeTotal: rounds.length, noticeOk: 0, noticeSkip: 0, noticeFail: 0,
    pinned: 0, firstErr: '' };
  let existing = [];
  try { existing = await rpc('teacher_notice_list', targs({ p_class_id: classId })) || []; }
  catch (e) { existing = []; }
  const takenRound = new Set(existing.map((n) => Number(n.round_no) || 0).filter(Boolean));
  const takenDate = new Set(existing.map((n) => String(n.event_date || '').slice(0, 10)).filter(Boolean));

  for (let i = 0; i < rounds.length; i++) {
    const r = rounds[i];
    if (o.skipExisting && (takenRound.has(r.n) || takenDate.has(r.date))) { res.noticeSkip++; continue; }
    if (o.say) o.say(`📢 ${r.n}회차 공지 ${i + 1}/${rounds.length} 올리는 중…`);
    try {
      await rpc('teacher_notice_save', targs({
        p_class_id: classId, p_notice_id: null,
        p_title: `${r.n}회차 모임 안내`, p_body: goyRoundNoticeBody(stage, r), p_pinned: false,
        p_event_date: r.date, p_round_no: r.n,
      }));
      res.noticeOk++;
      takenRound.add(r.n);
    } catch (e) {
      res.noticeFail++;
      res.firstErr = res.firstErr || (e && e.message) || String(e);
    }
  }
  /* 모임일정·도서목록 PDF — 상단 고정 공지 (없을 때만) */
  const pinBody = goyPinnedMaterialsBody(stage);
  const hasPin = existing.some((n) => n.pinned && /모임일정|도서목록/.test(String(n.title || '') + String(n.body || '')));
  if (pinBody && !hasPin) {
    if (o.say) o.say('📌 모임일정·도서목록 공지를 고정으로 올리는 중…');
    try {
      await rpc('teacher_notice_save', targs({
        p_class_id: classId, p_notice_id: null,
        p_title: `📅 ${stage} 모임일정·도서목록`, p_body: pinBody, p_pinned: true,
        p_event_date: null, p_round_no: null,
      }));
      res.pinned = 1;
    } catch (e) {
      res.firstErr = res.firstErr || (e && e.message) || String(e);
    }
  }
  return res;
}
async function goy9SeedClass(classId, stage, say) {
  const books = goy9Books(stage);
  const res = { bookTotal: books.length, bookOk: 0, bookFail: 0,
    noticeTotal: 0, noticeOk: 0, noticeFail: 0, firstErr: '' };
  const idx = await goy9CatalogIndex();
  for (let i = 0; i < books.length; i++) {
    const b = books[i];
    if (say) say(`📚 도서 ${i + 1}/${books.length} 넣는 중… ${b.title}`);
    try {
      const bookId = await goy9EnsureBook(b.title, idx, stage);
      await rpc('teacher_book_add', targs({
        p_class_id: classId, p_title: b.title, p_book_id: bookId || null,
        p_read_on: b.read_on, p_writing_topic: '',
      }));
      res.bookOk++;
    } catch (e) {
      res.bookFail++;
      res.firstErr = res.firstErr || (e && e.message) || String(e);
    }
  }
  const nr = await goySeedRoundNotices(classId, stage, { say });
  res.noticeTotal = nr.noticeTotal;
  res.noticeOk = nr.noticeOk;
  res.noticeFail = nr.noticeFail;
  res.pinned = nr.pinned;
  res.firstErr = res.firstErr || nr.firstErr;
  return res;
}

/* ============================================================
   🌿 고여세 반 단계를 바꾸면 책 목록도 함께 맞추기 (2026-12-23 지영님 요청)
   ------------------------------------------------------------
   "고여세 반 설정을 바꾸면 책 리스트도 같이 바뀌게 해줘.
    혹시 선생님이 설정을 잘못해서 바꿀 수 있으니"
   · 저장 전 확인창을 먼저 띄우고, 확인할 때만 class_update + class_books 를 바꿉니다.
   · 질문·글(class_writings) · 수업일지(teacher_journal_list) · 퀴즈(quiz_history+quiz_list)
     가 연결된 기존 책은 절대 지우지 않습니다(그대로 유지).
   · 기록이 없는 기존 책만 정리하고, 새 단계의 GOY9_STAGE_BOOKS 책을 GOY9_BOOK_INFO 로 넣습니다.
   · 이미 같은 제목(같은 판본)의 책이 있으면 새로 넣지 않고 날짜·제목만 맞춥니다.
   ============================================================ */
function goy9StageLabel(stage) { return stage || '미지정'; }
function goy9StageChangeBody(oldStage, newStage) {
  const n = goy9Books(newStage).length;
  return `고여세 단계를 '${goy9StageLabel(oldStage)}' → '${goy9StageLabel(newStage)}'로 바꾸면 책 목록도 함께 바뀝니다(질문·글이 있는 기존 책은 유지).\n`
    + `· 새 단계의 책 ${n}권으로 이 반의 책 목록을 맞춥니다.\n`
    + `· 질문·글·퀴즈·수업일지가 있는 기존 책은 지우지 않고 그대로 둡니다.\n`
    + `· 기록이 없는 기존 책만 정리합니다. 취소하면 단계와 책 모두 그대로예요.`;
}
function goy9SyncSummaryText(res) {
  if (!res) return '';
  const parts = [];
  if (res.added) parts.push(`새로 ${res.added}권`);
  if (res.updated) parts.push(`날짜·제목 맞춤 ${res.updated}권`);
  if (res.removed) parts.push(`기록 없는 기존 책 ${res.removed}권 정리`);
  if (res.kept) parts.push(`질문·기록 있는 책 ${res.kept}권 유지`);
  if (res.failed) parts.push(`못 마친 것 ${res.failed}권`);
  return parts.join(' · ');
}
/* 이 반에 쌓인 질문·글·수업일지·퀴즈 기록이 어느 책에 연결돼 있는지 모옵니다. */
async function goy9ClassRecordIndex(cls) {
  const out = [];
  const push = (bookId, title, kind) => {
    const id = bookId ? String(bookId) : '';
    const key = goy9TitleKey(title);
    if (!id && !key) return;
    out.push({ bookId: id, key, kind });
  };
  const [wr, jr, ql, qh] = await Promise.all([
    rpc('class_writings', targs({ p_class_id: cls.id }), 45000).catch(() => []),
    rpc('teacher_journal_list', targs({ p_class_id: cls.id }), 20000).catch(() => []),
    rpc('quiz_list', targs(), 30000).catch(() => []),
    rpc('quiz_history', targs(), 30000).catch(() => []),
  ]);
  (wr || []).forEach((w) => push(w.book_id, w.book_title, 'writings'));
  (jr || []).forEach((j) => push(j.book_id, j.book_title, 'journals'));
  /* 이 반에서 이미 진행한 퀴즈(퀴즈별 결과)의 제목을 퀴즈 목록의 책 정보와 이어 줍니다. */
  const usedQuizTitles = new Set((qh || [])
    .filter((h) => String(h.class_id || '') === String(cls.id))
    .map((h) => String(h.title || '').trim())
    .filter(Boolean));
  (ql || []).filter((q) => usedQuizTitles.has(String(q.title || '').trim()))
    .forEach((q) => push(q.book_id, q.book_title || q.title, 'quizzes'));
  return out;
}
function goy9RecordHits(records, cb) {
  const hit = { writings: 0, journals: 0, quizzes: 0, total: 0 };
  const id = cb.book_id ? String(cb.book_id) : '';
  const key = goy9TitleKey(cb.title);
  (records || []).forEach((r) => {
    const match = (id && r.bookId && r.bookId === id) || (key && r.key && r.key === key);
    if (match && hit[r.kind] !== undefined) hit[r.kind]++;
  });
  hit.total = hit.writings + hit.journals + hit.quizzes;
  return hit;
}
/* 고여세 반의 반 책(class_books)을 새 단계의 GOY9_STAGE_BOOKS 목록으로 맞춥니다.
   데이터 안전: 기록이 있는 책은 절대 삭제하지 않고, 기록이 없는 기존 책만 정리합니다. */
async function goy9SyncStageBooks(cls, newStage, opts) {
  const o = opts || {};
  const say = o.say || (() => {});
  const targets = goy9Books(newStage);
  const res = { stage: newStage, total: targets.length, added: 0, updated: 0, removed: 0,
    kept: 0, keptTitles: [], removedTitles: [], failed: 0, errors: [] };
  if (!targets.length) return res;
  say('기존 책과 질문·글·퀴즈·수업일지 기록을 확인하는 중…');
  const existing = (await rpc('class_books_list', targs({ p_class_id: cls.id }))) || [];
  const records = await goy9ClassRecordIndex(cls);
  const targetByKey = {};
  targets.forEach((b) => { targetByKey[goy9TitleKey(b.title)] = b; });

  const sameByKey = {};          /* 새 단계에 같은 제목(같은 판본)이 있는 기존 책 → 날짜·제목만 맞춤 */
  const keptByKey = {};          /* 새 단계에 같은 제목이 있지만 기록이 있어 그대로 두는 책 → 새로 넣지 않음 */
  const toRemove = [];
  existing.forEach((cb) => {
    const key = goy9TitleKey(cb.title);
    const hit = goy9RecordHits(records, cb);
    if (hit.total > 0) {
      /* 학생 질문·글·선생님 퀴즈·수업일지가 있는 책은 그대로 유지합니다 */
      res.kept++;
      res.keptTitles.push(cb.title);
      if (targetByKey[key]) keptByKey[key] = cb;
      return;
    }
    const cand = targetByKey[key];
    let sameEdition = true;
    if (cand && cb.publisher) {
      const info = goy9BookInfo(cand.title, newStage);
      if (info && info.publisher && String(info.publisher).trim() !== String(cb.publisher).trim()) sameEdition = false;
    }
    if (cand && sameEdition && !sameByKey[key]) sameByKey[key] = cb;
    else toRemove.push(cb);
  });

  /* 1) 기록이 없는 기존 책 정리 */
  for (let i = 0; i < toRemove.length; i++) {
    const cb = toRemove[i];
    say(`기록 없는 기존 책 정리 ${i + 1}/${toRemove.length}… ${cb.title}`);
    try {
      await rpc('teacher_book_delete', targs({ p_class_book_id: cb.id }));
      res.removed++;
      res.removedTitles.push(cb.title);
    } catch (e) { res.failed++; res.errors.push(`${cb.title}: ${(e && e.message) || e}`); }
  }

  /* 2) 같은 제목의 책이 이미 있으면 새로 넣지 않고 날짜·제목만 맞춤 (횟수·일정·글쓰기 주제는 그대로) */
  for (const key of Object.keys(sameByKey)) {
    const t = targetByKey[key];
    const cb = sameByKey[key];
    const curRead = String(cb.read_on || '').slice(0, 10);
    if (curRead === t.read_on && String(cb.title || '') === t.title) continue;
    say(`이미 있는 책 날짜·제목 맞추기… ${cb.title}`);
    try {
      await rpc('teacher_book_update', targs({
        p_class_book_id: cb.id, p_title: t.title, p_read_on: t.read_on,
        p_writing_topic: cb.writing_topic || '', p_archived: false,
      }));
      res.updated++;
    } catch (e) { res.failed++; res.errors.push(`${cb.title}: ${(e && e.message) || e}`); }
  }

  /* 3) 새 단계 책 중 아직 없는 책 추가 — GOY9_STAGE_BOOKS + GOY9_BOOK_INFO(표지·지은이·출판사) */
  const missing = targets.filter((t) => {
    const k = goy9TitleKey(t.title);
    return !sameByKey[k] && !keptByKey[k];
  });
  if (missing.length) {
    say('새 단계의 책 정보를 찾는 중…');
    const idx = await goy9CatalogIndex();
    for (let i = 0; i < missing.length; i++) {
      const t = missing[i];
      say(`새 단계 책 넣기 ${i + 1}/${missing.length}… ${t.title}`);
      try {
        const bookId = await goy9EnsureBook(t.title, idx, newStage);
        await rpc('teacher_book_add', targs({
          p_class_id: cls.id, p_title: t.title, p_book_id: bookId || null,
          p_read_on: t.read_on, p_writing_topic: '',
        }));
        res.added++;
      } catch (e) { res.failed++; res.errors.push(`${t.title}: ${(e && e.message) || e}`); }
    }
  }
  say('책 목록을 맞췄어요');
  return res;
}

function openNewClass(goyeose) {
  const asGoyeose = !!goyeose;
  const stageOptions = GOY9_GROUPS.map((g) => `<optgroup label="${esc(g.label)}">${
    g.classes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</optgroup>`).join('');
  const HINT0 = '반 단계를 고르면 그 반의 도서와 시즌 9 모임 일정(1~12회차), 회차별 기본 자료(명심보감·논어 카드·모임일정 PDF)가 함께 등록됩니다.';
  modal(`
    <h2 style="margin-bottom:4px">새 반 만들기</h2>
    <p class="small muted">반을 만들면 6자리 반 코드가 생깁니다.</p>
    <form id="newclass">
      <label class="field"><span>반 이름</span><input name="name" required placeholder="예: 새싹 가"></label>
      <label class="field"><span>수업 요일·시간</span><input name="schedule" placeholder="예: 격주 화요일 저녁 7시 30분"></label>
      <label class="field"><span>그룹 설명</span><textarea name="description" style="min-height:80px" placeholder="어떤 아이들과 무엇을 읽는지"></textarea></label>
      <div class="card flat" style="background:#F4F8F1;border:1px solid #DDE8D5;margin:0 0 10px">
        <label class="checkline"><input type="checkbox" name="goyeose" ${asGoyeose ? 'checked' : ''}>
          <span>🌿 고여세 그룹 반으로 지정</span></label>
        <p class="tiny muted" style="margin:2px 0 0">고여세 독서모임 반은 [고여세 독서모임]에 따로 모이고, 다른 고여세 반의 선생님 질문을 시즌별로 모아 볼 수 있어요. 나중에 반 정보 수정에서 바꿀 수 있습니다.</p>
        <label class="field goy9-field" style="margin:8px 0 0"><span>고여세 반 단계 선택</span>
          <select name="stage"><option value="">단계 선택 안 함</option>${stageOptions}</select>
          <span class="tiny muted" id="goy9-hint">${esc(HINT0)}</span>
        </label>
        <label class="field" style="margin:8px 0 0"><span>고여세 시즌</span>
          <select name="season" class="goy-season-select"></select>
          <span class="tiny muted">이 반이 어느 시즌 반인지 정하면 질문이 그 시즌으로 묶입니다.</span>
        </label>
      </div>
      <p class="tiny muted hide" id="nc-progress" style="margin:0 0 8px"></p>
      <div class="row" style="justify-content:flex-end">
        <button type="button" class="btn ghost" data-close>취소</button>
        <button class="btn primary" type="submit">만들기</button>
      </div>
    </form>`, {
    onMount(wrap, close) {
      const form = $('#newclass', wrap);
      const chk = form.elements.namedItem('goyeose');
      const seasonSel = form.elements.namedItem('season');
      const nameInp = form.elements.namedItem('name');
      const schedInp = form.elements.namedItem('schedule');
      const descInp = form.elements.namedItem('description');
      const stageSel = form.elements.namedItem('stage');
      const stageField = $('.goy9-field', wrap);
      const hint = $('#goy9-hint', wrap);
      const prog = $('#nc-progress', wrap);
      let autoName = '';
      const showStage = () => { stageField.classList.toggle('hide', !chk.checked); };
      const pickSeason9 = () => {
        if (!seasonSel || seasonSel.value) return;
        const opt = Array.from(seasonSel.options)
          .find((o) => String(o.value).replace(/\s+/g, '') === '시즌9');
        if (opt) seasonSel.value = opt.value;
      };
      showStage();
      fillGoyeoseSeasonSelect(seasonSel).then(pickSeason9);
      chk.addEventListener('change', () => {
        showStage();
        if (!chk.checked) { stageSel.value = ''; hint.textContent = HINT0; }
      });
      stageSel.addEventListener('change', () => {
        const st = stageSel.value;
        if (!st) { hint.textContent = HINT0; return; }
        const nBooks = goy9Books(st).length;
        hint.innerHTML = `선택한 반의 도서 <b>${nBooks}권</b>과 시즌 9 모임 일정(<b>1~12회차</b>)이 자동으로 등록되고, 회차 공지마다 <b>명심보감·논어 카드·모임일정 PDF</b>가 함께 들어갑니다.`;
        const want = `고여세 시즌 9 · ${st}`;
        if (!nameInp.value.trim() || nameInp.value.trim() === autoName) {
          nameInp.value = want;
          autoName = want;
        }
        pickSeason9();
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = form.querySelector('button[type=submit]');
        const name = nameInp.value.trim();
        const stage = chk.checked ? stageSel.value : '';
        if (!name) { toast('반 이름을 넣어 주세요.', 'err'); nameInp.focus(); return; }
        busy(btn, true);
        if (stage) {
          prog.classList.remove('hide');
          prog.textContent = '반을 만드는 중…';
        }
        try {
          const r = await rpc('class_create', targs({
            p_class_name: name,
            p_schedule: schedInp.value.trim(),
            p_description: descInp.value.trim(),
            p_is_goyeose: !!chk.checked,
            p_goyeose_stage: stage || null,
          }));
          /* 새 반으로 넘어갈 때 예전 반 목록(store.classes)이 남아 있으면
             '반을 찾을 수 없어요'가 뜨므로 한 번 비워 다시 받게 합니다. */
          store.classes = null;
          let season = seasonSel ? seasonSel.value : '';
          if (chk.checked && !season && stage) season = '시즌9';
          if (chk.checked && season) {
            try { await rpc('goyeose_class_set_season', targs({ p_class_id: r.id, p_season: season })); }
            catch (e3) { /* 시즌은 나중에 반 정보 수정에서 정할 수 있어요 */ }
          }
          let seeded = null;
          if (stage) seeded = await goy9SeedClass(r.id, stage, (s) => { prog.textContent = s; });
          close();
          if (seeded) {
            const done = [`도서 ${seeded.bookOk}권`, `회차 공지 ${seeded.noticeOk}건`];
            const missed = [];
            if (seeded.bookFail) missed.push(`도서 ${seeded.bookFail}권`);
            if (seeded.noticeFail) missed.push(`공지 ${seeded.noticeFail}건`);
            toast(`반을 만들었어요 · 코드 ${r.join_code} · ${done.join(' · ')}${
              missed.length ? ` (못 넣은 것: ${missed.join(', ')})` : ''}`,
              missed.length ? 'err' : undefined);
          } else {
            toast(`반을 만들었어요 · 코드 ${r.join_code}`);
          }
          location.hash = `#/teacher/class/${r.id}?tab=notice`;
          if (location.hash.includes(r.id)) render();
        } catch (err) {
          toast(err.message || String(err), 'err');
          prog.classList.add('hide');
        }
        busy(btn, false);
      });
    }
  });
}

/* ============================================================
   CLASS (teacher)
   ============================================================ */
async function viewClass(classId, query) {
  renderTopbar('classes');
  let classes = store.classes || await rpc('class_list', targs());
  store.classes = classes;
  let cls = classes.find((c) => c.id === classId);
  if (!cls) {
    /* 🔔 알림에서 막 만든 반으로 바로 올 때처럼 목록이 낡아 있으면 한 번 새로 받아 봅니다. */
    try {
      classes = await rpc('class_list', targs());
      store.classes = classes;
      cls = classes.find((c) => c.id === classId);
    } catch (e) { /* 그냥 아래 '반을 찾을 수 없어요'로 */ }
  }
  if (!cls) { $('#view').innerHTML = `<div class="card">반을 찾을 수 없어요.</div>`; return; }
  /* 반에 들어오면 📢 공지가 먼저 보입니다 (2026-12-11 지영님 요청).
     ?tab=… 로 들어오면 그 탭을 그대로 엽니다. */
  const tab = query.get('tab') || 'notice';
  /* 반 삭제·반 코드 변경은 대표 담당(또는 운영진)만. 공동 교사는 함께 관리하는 기능을 씁니다. */
  const ownerOps = (cls.is_owner !== false) || isListAdmin();

  $('#view').innerHTML = `
    <div class="spread" style="margin-bottom:8px">
      <div style="min-width:0">
        <a href="#/teacher" class="small muted">← 내 반</a>
        <h1 style="margin-top:2px">${esc(cls.name)}</h1>
        ${(cls.is_goyeose || cls.is_owner === false) ? `<div class="row wrap" style="gap:6px;margin-top:2px">
          ${cls.is_goyeose ? '<span class="tag green">🌿 고여세 독서모임</span>' : ''}
          ${cls.is_owner === false ? '<span class="tag gold">👥 공동 교사</span>' : ''}
        </div>` : ''}
        ${cls.is_owner === false
          ? `<p class="tiny muted" style="margin:4px 0 0">대표 담당 ${esc(cls.owner_name || '선생님')} 선생님${(cls.co_teacher_count || 0) > 1 ? ` · 공동 교사 ${esc((cls.co_teacher_names || []).join(', '))}` : ''}</p>`
          : ((cls.co_teacher_count || 0) > 0 ? `<p class="tiny muted" style="margin:4px 0 0">👥 공동 교사 ${esc((cls.co_teacher_names || []).join(', '))}</p>` : '')}
        <p class="small muted class-meta" style="margin:4px 0 0">
          ${cls.schedule ? `🕒 ${esc(cls.schedule)}` : '🕒 수업 일정 미정'}
        </p>
        ${(cls.description || '').trim() ? `<p class="class-desc class-desc-lg" style="margin:6px 0 0">${esc(cls.description)}</p>` : ''}
        <div class="row wrap" style="gap:6px;align-items:center;margin:8px 0 0">
          <span class="tiny muted">📚 학생에게 보여줄 책</span>
          <b class="small">${esc(visibleStagesLabel(cls.visible_stages))}</b>
          <button type="button" class="btn sm ghost" id="edit-vis">바꾸기</button>
        </div>
      </div>
      <div class="row wrap">
        ${alertToggleHTML()}
        <span class="codechip">${esc(cls.join_code)}<button class="btn sm ghost" id="copy-code">복사</button></span>
        ${ownerOps ? '<button class="btn sm ghost" id="change-code">코드 바꾸기</button>' : ''}
        <button class="btn sm ghost" id="edit-class">반 정보 수정</button>
        ${isListAdmin() ? '<button class="btn sm ghost" id="class-settings">👥 공동교사설정</button>' : ''}
      </div>
    </div>
    <div class="chips" style="margin:16px 0">
      <a class="chip ${tab === 'notice' ? 'on' : ''}" href="#/teacher/class/${classId}?tab=notice">📢 공지</a>
      <a class="chip ${tab === 'writings' ? 'on' : ''}" href="#/teacher/class/${classId}?tab=writings">✍️ 질문·글 ${cls.writing_count}</a>
      <a class="chip ${tab === 'roster' ? 'on' : ''}" href="#/teacher/class/${classId}?tab=roster">🙋 명단 ${cls.student_count}<span class="nbadge" data-roster-badge="${esc(cls.id)}" hidden></span></a>
      <a class="chip ${tab === 'quiz' ? 'on' : ''}" href="#/teacher/class/${classId}?tab=quiz">⚡ 퀴즈</a>
      <a class="chip ${tab === 'books' ? 'on' : ''}" href="#/teacher/class/${classId}?tab=books">📚 읽은 책</a>
      <a class="chip ${tab === 'journal' ? 'on' : ''}" href="#/teacher/class/${classId}?tab=journal">📝 수업일지</a>
      <a class="chip ${tab === 'anthology' ? 'on' : ''}" href="#/teacher/class/${classId}?tab=anthology">📖 문집</a>
    </div>
    <div id="tab-body"></div>`;

  $('#copy-code').addEventListener('click', () => copyText(cls.join_code));
  const codeBtn = $('#change-code');
  if (codeBtn) codeBtn.addEventListener('click', () => openClassCode(cls));
  $('#edit-class').addEventListener('click', () => openClassEdit(cls));
  const settingsBtn = $('#class-settings');
  if (settingsBtn) settingsBtn.addEventListener('click', () => openClassSettings(cls, () => { store.classes = null; render(); }));
  const visBtn = $('#edit-vis');
  if (visBtn) visBtn.addEventListener('click', () => openStudentVisibility(cls));
  paintApprovalUI();
  paintAlertToggles();

  const body = $('#tab-body');
  if (tab === 'writings') return classWritings(body, cls, query);
  if (tab === 'roster') return classRoster(body, cls);
  if (tab === 'quiz') return classQuiz(body, cls);
  if (tab === 'books') return classBooks(body, cls);
  if (tab === 'notice') return classNotices(body, cls);
  if (tab === 'journal') return classJournals(body, cls);
  if (tab === 'anthology') return classAnthologyTab(body, cls);
}

function randomClassCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function visibleStagesLabel(v) {
  if (!Array.isArray(v) || !v.length) return '모든 목록 공개';
  return `${v.join(' · ')}만 공개`;
}

/* ============================================================
   📚 학생에게 보여줄 도서 목록 고르기 (2026-12-16 지영님 요청)
   ------------------------------------------------------------
   반마다 어떤 목록(단계)의 책을 학생 화면에 공개할지 정합니다.
   고른 목록의 책만 학생 '도서 목록'과 '질문·글쓰기 책 고르기'에 보이고,
   이미 읽은 책('우리 반 책')은 그대로 보입니다(읽은 기록이기 때문).
   ============================================================ */
async function openStudentVisibility(cls) {
  let cat = [];
  try { cat = await rpc('catalog', targs()) || []; } catch (e) { cat = []; }
  const count = new Map();
  cat.forEach((b) => { if (b && b.stage) count.set(b.stage, (count.get(b.stage) || 0) + 1); });
  const order = Array.isArray(store.teacher && store.teacher.list_order) ? store.teacher.list_order : [];
  const names = Array.from(new Set(order.concat(Array.from(count.keys())).filter(Boolean)));
  names.sort((a, b) => {
    const ia = STAGE_ORDER.indexOf(a), ib = STAGE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || String(a).localeCompare(String(b), 'ko');
  });
  const picked = new Set(Array.isArray(cls.visible_stages) ? cls.visible_stages : []);
  const total = cat.length;

  modal(`
    <h2 style="margin-bottom:4px">📚 학생에게 보여줄 책</h2>
    <p class="small muted" style="margin:0 0 12px">고른 목록의 책만 학생 화면의 <b>도서 목록</b>과 <b>질문·글쓰기 책 고르기</b>에 보입니다. 이미 함께 읽은 책(<b>우리 반 책</b>)과 아이들이 쓴 글은 그대로 보여요.</p>
    <div class="chips" id="vs-chips">
      <button type="button" class="chip ${picked.size ? '' : 'on'}" data-vs-all="1">전체 목록 공개</button>
      ${names.map((s) => `<button type="button" class="chip ${picked.has(s) ? 'on' : ''}" data-vs-stage="${esc(s)}">${esc(s)}${count.get(s) ? ` ${count.get(s)}권` : ''}</button>`).join('')}
    </div>
    <p class="tiny muted" id="vs-hint" style="margin:10px 0 0"></p>
    <div class="row" style="justify-content:flex-end;margin-top:14px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="vs-save">저장</button>
    </div>`, {
    onMount(wrap, close) {
      const chips = $$('#vs-chips .chip', wrap);
      const hint = $('#vs-hint', wrap);
      const chosen = () => chips.filter((c) => c.dataset.vsStage && c.classList.contains('on'))
        .map((c) => c.dataset.vsStage);
      const paint = () => {
        const all = $('[data-vs-all]', wrap);
        const list = chosen();
        all.classList.toggle('on', !list.length);
        const n = list.reduce((s, st) => s + (count.get(st) || 0), 0);
        hint.innerHTML = list.length
          ? `학생은 지금 <b>${esc(list.join(' · '))}</b> ${n}권만 봅니다.`
          : `학생은 지금 도서 목록 <b>${total}권 전부</b>를 봅니다.`;
      };
      chips.forEach((c) => c.addEventListener('click', () => {
        if (c.dataset.vsAll) chips.forEach((x) => { if (x.dataset.vsStage) x.classList.remove('on'); });
        else c.classList.toggle('on');
        paint();
      }));
      paint();
      $('#vs-save', wrap).addEventListener('click', async () => {
        const btn = $('#vs-save', wrap);
        busy(btn, true);
        try {
          const list = chosen();
          const r = await rpc('class_update', targs({ p_class_id: cls.id, p_visible_stages: list }));
          if (store.classes) {
            const c = store.classes.find((x) => x.id === cls.id);
            if (c) c.visible_stages = (r && r.visible_stages) || list;
          }
          close();
          toast(list.length ? `학생에게 ${list.join(' · ')}만 보여 줄게요` : '학생에게 모든 목록을 보여 줄게요');
          render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
}

async function openClassEdit(cls) {
  /* 학생에게 보여 줄 수 있는 도서 목록(단계) — 도서 목록에 실제로 있는 단계만 */
  let stages = [];
  try {
    const cat = await rpc('catalog', targs());
    stages = Array.from(new Set((cat || []).map((b) => b.stage).filter(Boolean)));
  } catch (e) { stages = []; }
  if (!stages.length) stages = STAGE_ORDER.slice();
  stages.sort((a, b) => {
    const ia = STAGE_ORDER.indexOf(a), ib = STAGE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || String(a).localeCompare(String(b), 'ko');
  });
  const picked = new Set(Array.isArray(cls.visible_stages) ? cls.visible_stages : []);
  /* 반 삭제는 대표 담당·운영진만 (공동 교사는 함께 관리하는 기능만) */
  const ownerOps = (cls.is_owner !== false) || isListAdmin();
  modal(`
    <h2 style="margin-bottom:4px">반 정보 수정</h2>
    <p class="small muted">반 이름·수업 요일과 시간·그룹 설명을 고칠 수 있어요. 아이들 화면에도 바로 반영됩니다.</p>
    <label class="field"><span>반 이름</span>
      <input id="ce-name" value="${esc(cls.name || '')}" maxlength="40"></label>
    <label class="field"><span>수업 요일·시간</span>
      <input id="ce-schedule" value="${esc(cls.schedule || '')}" placeholder="예: 격주 수요일 오후 4시"></label>
    <label class="field"><span>그룹 설명</span>
      <textarea id="ce-desc" style="min-height:90px" placeholder="어떤 아이들과 무엇을 읽는지">${esc(cls.description || '')}</textarea></label>
    <div class="field"><span>학생에게 보여줄 도서 목록</span>
      <div class="chips" id="ce-stages" style="margin-top:2px">
        <button type="button" class="chip ${picked.size ? '' : 'on'}" data-all="1">전체 목록 공개</button>
        ${stages.map((s) => `<button type="button" class="chip ${picked.has(s) ? 'on' : ''}" data-stage="${esc(s)}">${esc(s)}</button>`).join('')}
      </div>
      <p class="tiny muted" style="margin:6px 0 0">고른 목록의 책만 학생 <b>도서 목록</b>에 보입니다. (보통은 ‘전체 목록 공개’로 두세요) 반 화면의 <b>📚 학생에게 보여줄 책 → 바꾸기</b>에서도 같은 설정을 할 수 있어요.</p>
    </div>
    <div class="card flat" style="background:#F4F8F1;border:1px solid #DDE8D5;margin:4px 0 10px">
      <label class="checkline"><input type="checkbox" id="ce-goyeose" ${cls.is_goyeose ? 'checked' : ''}>
        <span>🌿 고여세 그룹 반으로 지정</span></label>
      <p class="tiny muted" style="margin:2px 0 0">켜면 교사 메인의 <b>[고여세 독서모임]</b>에 모이고, 고여세 반끼리 선생님 질문을 책별로 모아 볼 수 있어요. 반 코드·학생 화면은 그대로입니다.</p>
      <label class="field" style="margin:8px 0 0"><span>고여세 시즌</span>
        <select id="ce-season" class="goy-season-select"></select>
        <span class="tiny muted">이 반의 질문이 어느 시즌으로 묶일지 정합니다.</span>
      </label>
      <label class="field" style="margin:8px 0 0"><span>🗂️ 고여세 반 단계</span>
        <select id="ce-gstage"><option value="">단계 선택 안 함</option>${
          GOY9_GROUPS.map((g) => `<optgroup label="${esc(g.label)}">${
            g.classes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</optgroup>`).join('')}</select>
        <span class="tiny muted">단계를 고르면 <b>회차 공지마다 그 단계의 명심보감·논어 카드·모임일정 PDF</b>가 기본으로 들어갑니다. 공지 수정에서 체크를 풀면 그 자료만 빠지고, 반 화면 <b>🗂️ 회차 자료</b>에서 1~12회차를 언제든 볼 수 있어요.</span>
        <p class="tiny hide" id="ce-stage-warn" style="margin:6px 0 0;color:#8A5A00;background:#FBF3DC;border:1px solid #EAD9A6;border-radius:8px;padding:6px 8px"></p>
      </label>
      <div class="row wrap" style="margin:8px 0 0;gap:6px">
        <button type="button" class="btn sm gold" id="ce-seed-mats">🗂️ 12회차 공지·자료 다시 채우기</button>
        <span class="tiny muted" id="ce-seed-note">이미 있는 회차 공지는 건드리지 않고, 비어 있는 회차만 채웁니다.</span>
      </div>
    </div>
    <p class="tiny muted hide" id="ce-save-note" style="margin:0 0 8px"></p>
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="ce-save">저장</button>
    </div>
    ${ownerOps ? `<div style="border-top:1px solid var(--line);margin:20px 0 0;padding-top:14px">
      <button type="button" class="btn wide" id="ce-delete"
        style="border-color:#E7C9C5;color:#B4574E;background:#FDF4F2">🗑 이 반 삭제하기</button>
      <p class="tiny muted" style="margin:6px 0 0;text-align:center">반 안의 학생·공지·수업일지·글이 함께 지워지고, 되돌릴 수 없어요.</p>
    </div>` : ''}`, {
    onMount(wrap, close) {
      fillGoyeoseSeasonSelect($('#ce-season', wrap), cls.goyeose_season || '');
      const stageSel = $('#ce-gstage', wrap);
      const stageWarn = $('#ce-stage-warn', wrap);
      const saveNote = $('#ce-save-note', wrap);
      /* 지금 반에 붙어 있는 단계 — 단계를 바꿔 저장할 때 비교하는 기준입니다. */
      const initialStage = classStage(cls) || '';
      if (stageSel) stageSel.value = initialStage;
      const paintStageWarn = () => {
        const st = stageSel ? stageSel.value : '';
        const changed = !!st && st !== initialStage;
        if (!stageWarn) return;
        stageWarn.classList.toggle('hide', !changed);
        if (changed) stageWarn.innerHTML = `단계를 <b>${esc(goy9StageLabel(initialStage))} → ${esc(st)}</b>로 바꾸고 저장하면 <b>책 목록도 함께 바뀝니다</b>(질문·글이 있는 기존 책은 유지).`;
      };
      if (stageSel) stageSel.addEventListener('change', paintStageWarn);
      paintStageWarn();
      const seedBtn = $('#ce-seed-mats', wrap);
      if (seedBtn) seedBtn.addEventListener('click', async () => {
        const st = stageSel ? stageSel.value : '';
        if (!st) { toast('먼저 🗂️ 고여세 반 단계를 골라 주세요.', 'err'); return; }
        const stageChange = st !== initialStage;
        if (stageChange) {
          /* 단계를 바꾸면서 공지를 채우면 책 목록도 함께 바뀝니다 — 먼저 확인을 받습니다 */
          if (!(await modalConfirm(`고여세 단계를 바꿀까요? · ${goy9StageLabel(initialStage)} → ${st}`, goy9StageChangeBody(initialStage, st), '단계·책 함께 바꾸기', false))) {
            toast('취소했어요 — 단계와 책 목록은 그대로예요');
            return;
          }
        }
        if (!(await modalConfirm(`${st} 반 1~12회차 공지 다시 채우기`, '이미 있는 회차 공지는 그대로 두고, 비어 있는 회차만 그 회차 카드·모임일정 PDF와 함께 새로 올립니다.', '다시 채우기', false))) return;
        const note = $('#ce-seed-note', wrap);
        busy(seedBtn, true);
        try {
          /* 단계를 먼저 저장해 두고 (바뀌었으면 책 목록도 맞춘 뒤) 공지를 채웁니다 */
          try { await rpc('class_update', targs({ p_class_id: cls.id, p_goyeose_stage: st })); } catch (e0) { /* 저장 실패해도 공지는 채웁니다 */ }
          if (stageChange) {
            if (saveNote) { saveNote.classList.remove('hide'); saveNote.textContent = '책 목록을 맞추는 중…'; }
            const sr = await goy9SyncStageBooks(cls, st, { say: (s) => { if (saveNote) saveNote.textContent = s; } });
            if (store.classes) { const c = store.classes.find((x) => x.id === cls.id); if (c) c.goyeose_stage = st; }
            if (sr.failed) toast(`단계는 바꿨지만 책 목록 일부를 못 맞췄어요 (${sr.failed}건)`, 'err');
          }
          const r = await goySeedRoundNotices(cls.id, st, { skipExisting: true, say: (s) => { if (note) note.textContent = s; } });
          if (note) note.textContent = `회차 공지 ${r.noticeOk}건 올림 · 이미 있음 ${r.noticeSkip}건${r.noticeFail ? ` · 실패 ${r.noticeFail}건` : ''}${r.pinned ? ' · 모임일정 PDF 고정 공지 추가' : ''}`;
          toast(r.noticeFail ? `공지를 채웠어요 (실패 ${r.noticeFail}건)` : '회차 공지·자료를 채웠어요', r.noticeFail ? 'err' : undefined);
          close(); render();
        } catch (e) { toast(e.message, 'err'); }
        busy(seedBtn, false);
      });
      const chips = $$('#ce-stages .chip', wrap);
      const sync = () => {
        const all = $('[data-all]', wrap);
        const any = chips.some((c) => c.dataset.stage && c.classList.contains('on'));
        all.classList.toggle('on', !any);
      };
      chips.forEach((c) => c.addEventListener('click', () => {
        if (c.dataset.all) {
          chips.forEach((x) => { if (x.dataset.stage) x.classList.remove('on'); });
        } else {
          c.classList.toggle('on');
        }
        sync();
      }));
      const save = async () => {
        const name = $('#ce-name', wrap).value.trim();
        if (!name) { toast('반 이름을 넣어 주세요.', 'err'); return; }
        const btn = $('#ce-save', wrap);
        const newStage = (stageSel && stageSel.value) || '';
        const stageChange = newStage !== initialStage;
        /* 고여세 단계를 바꿔 저장하면 책 목록도 함께 바뀝니다 — 미리 한 번 더 확인합니다.
           취소하면 단계·책 모두 바뀌지 않아요. */
        if (stageChange && newStage) {
          if (!(await modalConfirm(`고여세 단계를 바꿀까요? · ${goy9StageLabel(initialStage)} → ${newStage}`, goy9StageChangeBody(initialStage, newStage), '단계·책 함께 바꾸기', false))) {
            toast('취소했어요 — 단계와 책 목록은 그대로예요');
            return;
          }
        }
        busy(btn, true);
        try {
          const chosen = chips.filter((c) => c.dataset.stage && c.classList.contains('on')).map((c) => c.dataset.stage);
          const r = await rpc('class_update', targs({
            p_class_id: cls.id,
            p_class_name: name,
            p_schedule: $('#ce-schedule', wrap).value.trim(),
            p_description: $('#ce-desc', wrap).value.trim(),
            p_visible_stages: chosen,
            p_is_goyeose: !!$('#ce-goyeose', wrap).checked,
            p_goyeose_stage: newStage,
          }));
          const season = $('#ce-season', wrap).value;
          if (r.is_goyeose && season !== (cls.goyeose_season || '')) {
            try {
              await rpc('goyeose_class_set_season', targs({ p_class_id: cls.id, p_season: season }));
            } catch (e3) { toast('시즌은 저장하지 못했어요: ' + e3.message, 'err'); }
          }
          if (store.classes) {
            const c = store.classes.find((x) => x.id === cls.id);
            if (c) {
              c.name = r.name; c.schedule = r.schedule; c.description = r.description;
              c.visible_stages = r.visible_stages || [];
              c.is_goyeose = !!r.is_goyeose;
              c.goyeose_season = r.is_goyeose ? season : '';
              c.goyeose_stage = (r && r.goyeose_stage) || '';
            }
          }
          /* 🌿 단계가 바뀌었고 새 단계가 있으면 반 책(class_books)도 새 단계로 맞춥니다.
             질문·글·퀴즈·수업일지가 있는 책은 지우지 않습니다(goy9SyncStageBooks). */
          let syncRes = null;
          if (stageChange && newStage) {
            if (saveNote) { saveNote.classList.remove('hide'); saveNote.textContent = '책 목록을 맞추는 중…'; }
            syncRes = await goy9SyncStageBooks(cls, newStage, { say: (s) => { if (saveNote) saveNote.textContent = s; } });
          }
          close();
          if (syncRes) {
            const sum = goy9SyncSummaryText(syncRes);
            toast(`고여세 단계를 '${newStage}'로 바꾸고 책 목록을 맞췄어요${sum ? ' · ' + sum : ''}`, syncRes.failed ? 'err' : undefined);
          } else if (stageChange) {
            toast('단계를 비웠어요 · 책 목록은 그대로 두었어요');
          } else {
            toast('반 정보를 저장했어요');
          }
          render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      };
      $('#ce-save', wrap).addEventListener('click', save);
      /* 🗑 이 반 삭제하기 (2026-12-17 지영님 요청) —
         한 번 더 확인을 받고 DB class_delete 로 반과 그 안의 학생·공지·수업일지·글을 함께 지웁니다. */
      const ceDel = $('#ce-delete', wrap);
      if (ceDel) ceDel.addEventListener('click', () => {
        const nStudents = Number(cls.student_count || 0);
        const nWritings = Number(cls.writing_count || 0);
        modal(`
          <h2 style="margin-bottom:4px">🗑 이 반을 삭제할까요?</h2>
          <p class="small" style="margin:8px 0 12px">정말 <b>${esc(cls.name)}</b> 반을 삭제할까요?<br>
            반 안의 학생·공지·수업일지·글이 함께 지워집니다.</p>
          <div class="card flat" style="background:#FDF4F2;border:1px solid #E7C9C5;margin:0 0 12px">
            <div class="spread small"><span>🙋 학생</span><b>${nStudents}명</b></div>
            <div class="spread small" style="margin-top:4px"><span>✍️ 질문·글</span><b>${nWritings}편</b></div>
          </div>
          <p class="tiny muted" style="margin:0">지운 반과 글은 되돌릴 수 없어요. 남길 글이 있다면 먼저 <b>선생님 설정 → 💾 전체 복원용 (JSON)</b>으로 백업해 두세요.</p>
          <div class="row" style="justify-content:flex-end;margin-top:14px">
            <button type="button" class="btn ghost" data-close>그만두기</button>
            <button type="button" class="btn" id="cd-go"
              style="background:var(--rose);border-color:var(--rose);color:#fff">🗑 정말 삭제하기</button>
          </div>`, {
          onMount(wrap2, close2) {
            const go = $('#cd-go', wrap2);
            go.addEventListener('click', async () => {
              busy(go, true);
              try {
                await rpc('class_delete', targs({ p_class_id: cls.id }));
                store.classes = null;            /* 내 반 목록 캐시를 비웁니다 */
                close2(); close();
                toast('반을 삭제했어요');
                location.hash = '#/teacher';
                render();
              } catch (e) {
                toast(e.message, 'err');
                busy(go, false);
              }
            });
          },
        });
      });
    }
  });
}

function openClassSettings(cls, onClosed) {
  /* 운영진(대표·운영자) 전용 — 공동교사설정: 승인된 선생님 목록에서 공동 교사를 체크로 추가·해제 (v137, 버튼·제목 문구 v138).
     대표 담당(classes.teacher_id)과 운영진은 항상 반을 관리할 수 있어 체크박스가 잠겨 있습니다. */
  modal(`
    <div class="spread wrap" style="gap:8px">
      <h2 style="margin:0">👥 공동교사설정</h2>
      <button type="button" class="btn sm ghost" data-close>닫기</button>
    </div>
    <p class="small muted" style="margin:4px 0 4px"><b>${esc(cls.name)}</b> <span class="tiny muted">· 같은 반 코드로 함께 관리</span></p>
    <p class="tiny muted" style="margin:0 0 10px">체크한 선생님은 이 반의 <b>공동 교사</b>가 되어 학생 승인·명단, 공지, 책 목록, 질문·글, 퀴즈, 문집, 수업일지를 대표 담당 선생님과 함께 관리할 수 있어요. 학생 화면에는 그대로 보입니다.</p>
    <div id="cts-body"><div class="empty">불러오는 중…</div></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px">
      <button type="button" class="btn" data-close>닫기</button>
    </div>`, {
    sheetClass: 'sheet-study',
    onClose: () => { if (typeof onClosed === 'function') onClosed(); },
    onMount(wrap) {
      const body = $('#cts-body', wrap);
      const load = async () => {
        body.innerHTML = '<div class="empty">불러오는 중…</div>';
        let res = null;
        try { res = await rpc('class_teacher_list', targs({ p_class_id: cls.id })); }
        catch (e) { body.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; }
        const list = (res && res.teachers) || [];
        const approved = list.filter((x) => x.is_approved);
        const coCount = list.filter((x) => x.is_co_teacher && x.is_approved).length;
        const rowHTML = (x) => {
          const locked = !!x.is_owner || !!x.is_admin || !x.is_approved;
          const checked = !!x.is_owner || !!x.is_co_teacher;
          let tag;
          if (x.is_owner) tag = '<span class="tag navy">대표 담당 · 항상 관리</span>';
          else if (x.is_admin) tag = `<span class="tag navy">${esc(adminRoleLabel(x))} · 항상 관리 가능</span>`;
          else if (!x.is_approved) tag = '<span class="tag gold">승인 대기 · 승인 후 지정 가능</span>';
          else tag = `<span class="tag ${x.is_co_teacher ? 'green' : ''}">${x.is_co_teacher ? '공동 교사' : '일반 교사'}</span>`;
          return `<label class="study-member-row ${checked ? '' : 'off'}">
            <input type="checkbox" data-ct-member="${esc(x.id)}" data-name="${esc(x.name)}" ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
            <span class="sm-name">${esc(x.name)}</span>
            ${tag}
            <span class="sm-tail">${(x.is_owner || x.is_admin || !x.is_approved) ? '' : `반 ${Number(x.class_count) || 0}개`}</span>
          </label>`;
        };
        body.innerHTML = `
          <p class="tiny muted" style="margin:0 0 8px">대표 담당 <b>${esc((res && res.owner_name) || '')}</b> 선생님 · 공동 교사 <b>${coCount}명</b> · 승인된 선생님 ${approved.length}명</p>
          <div class="stack" style="gap:0">${list.map(rowHTML).join('')}</div>`;
        $$('input[data-ct-member]', body).forEach((cb) => cb.addEventListener('change', async () => {
          const want = cb.checked;
          cb.disabled = true;
          try {
            await rpc('class_teacher_set', targs({
              p_class_id: cls.id, p_teacher_id: cb.dataset.ctMember, p_co: want,
            }));
            toast(want ? `${cb.dataset.name} 선생님을 공동 교사로 추가했어요` : `${cb.dataset.name} 선생님을 공동 교사에서 뺐어요`);
            await load();
          } catch (e) {
            cb.checked = !want;
            cb.disabled = false;
            toast(e.message, 'err');
          }
        }));
      };
      load();
    },
  });
}

function openClassCode(cls) {
  modal(`
    <h2 style="margin-bottom:4px">반 코드 바꾸기</h2>
    <p class="small muted">아이들이 반에 들어올 때 쓰는 코드예요. 영문·숫자 4~12자.</p>
    <label class="field"><span>새 반 코드</span>
      <input id="cc-code" value="${esc(cls.join_code)}" maxlength="12" autocomplete="off" spellcheck="false"
        style="font-family:'Jua',sans-serif;font-size:22px;letter-spacing:.14em;text-align:center">
    </label>
    <div class="row wrap" style="justify-content:space-between">
      <button type="button" class="btn sm" id="cc-rand">🎲 랜덤 생성</button>
      <span class="tiny muted">지금 코드 <b>${esc(cls.join_code)}</b> · 대문자로 바뀌어 저장돼요</span>
    </div>
    <p class="tiny muted" style="margin-top:12px">코드를 바꾸면 이미 들어와 있던 아이는 <b>새 코드로 다시 들어와야</b> 해요.</p>
    <div class="row" style="justify-content:flex-end;margin-top:14px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="cc-save">저장</button>
    </div>`, {
    onMount(wrap, close) {
      const inp = $('#cc-code', wrap);
      const clean = () => {
        const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
        if (v !== inp.value) inp.value = v;
      };
      inp.addEventListener('input', clean);
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
      $('#cc-rand', wrap).addEventListener('click', () => { inp.value = randomClassCode(); });
      const save = async () => {
        clean();
        const code = inp.value.trim();
        if (!/^[A-Z0-9]{4,12}$/.test(code)) { toast('영문·숫자 4~12자로 정해 주세요.', 'err'); return; }
        if (code === cls.join_code) { close(); return; }
        const btn = $('#cc-save', wrap);
        busy(btn, true);
        try {
          const r = await rpc('class_set_code', targs({ p_class_id: cls.id, p_new_code: code }));
          if (store.classes) {
            const c = store.classes.find((x) => x.id === cls.id);
            if (c) c.join_code = r.join_code;
          }
          close();
          toast(`반 코드를 ${r.join_code}로 바꿨어요`);
          render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      };
      $('#cc-save', wrap).addEventListener('click', save);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    }
  });
}

/* ---------- 책별 · 학생별 · 날짜별 묶기 ---------- */
function dateSortValue(w) {
  /* 수업날짜가 비어 있는 옛 글(가져오기 한 글)은 그 책을 반에서 읽은 날짜(read_on)를
     수업날짜로 대신 씁니다. 그래야 '최신순'이 책 제목 순서로 흐트러지지 않습니다. */
  return String(w.session_date || w.read_on || (w.created_at || '').slice(0, 10) || '').slice(0, 10);
}
/* 빈 날짜는 방향과 상관없이 항상 아래로 */
function cmpDateText(a, b, dir) {
  const A = a || '', B = b || '';
  if (!A && !B) return 0;
  if (!A) return 1;
  if (!B) return -1;
  return dir === 'asc' ? A.localeCompare(B) : B.localeCompare(A);
}
function repDateOf(items, dir) {
  const ds = items.map(dateSortValue).filter(Boolean).sort();
  if (!ds.length) return '';
  return dir === 'asc' ? ds[0] : ds[ds.length - 1];
}
function groupByBook(list) {
  const map = new Map();
  list.forEach((w) => {
    const key = w.book_id || (w.book_title ? 'title:' + w.book_title : '__none');
    if (!map.has(key)) map.set(key, { key, title: w.book_title || '책 미지정', cover: '', items: [], read_on: '' });
    const b = map.get(key);
    if (!b.cover && w.cover_url) b.cover = w.cover_url;
    if (!b.read_on && w.read_on) b.read_on = String(w.read_on).slice(0, 10);
    b.items.push(w);
  });
  const arr = Array.from(map.values());
  // 책 순서: 그 책에서 가장 처음(수업순) 또는 가장 최근(최신순) 수업한 날짜를 따릅니다.
  arr.forEach((b) => { b.repDate = repDateOf(b.items, dateSortDir); });
  return arr.sort((a, b) => cmpDateText(a.repDate, b.repDate, dateSortDir)
    || a.title.localeCompare(b.title, 'ko'));
}

function groupByStudent(items, order) {
  const map = new Map();
  items.forEach((w) => {
    const k = w.student_name || '이름 없음';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(w);
  });
  /* 쪽수순·이름순일 때는 한 학생 안에서도 쪽수대로 읽습니다. */
  const byPage = order === 'page' || order === 'name';
  return Array.from(map.entries()).map(([name, arr]) => {
    const sorted = byPage
      ? sortWritingItems(arr, 'page')
      : arr.slice().sort((a, b) => cmpDateText(dateSortValue(a), dateSortValue(b), dateSortDir)
        || String(a.created_at || '').localeCompare(String(b.created_at || '')));
    return { name, items: sorted, repDate: repDateOf(arr, dateSortDir) };
  }).sort((a, b) => {
    if (order === 'name') return cmpWriterName(a.name, b.name);
    return cmpDateText(a.repDate, b.repDate, dateSortDir)
      || a.name.localeCompare(b.name, 'ko');
  });
}

/* ---------- 날짜별 묶기 (그날 아이들이 넣은 질문·글을 수업 중에 바로 보기) ---------- */
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
function dateKeyOf(w) {
  const d = String(w.session_date || (w.created_at || '').slice(0, 10) || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}
function dateHeadLabel(d) {
  if (!d) return '날짜 미상';
  const [y, m, dd] = String(d).slice(0, 10).split('-').map(Number);
  if (!y || !m || !dd) return String(d);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()];
  return `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')} (${wd})`;
}
function groupByDate(list, order) {
  const map = new Map();
  list.forEach((w) => {
    const k = dateKeyOf(w) || '__none';
    if (!map.has(k)) map.set(k, { key: k, date: k === '__none' ? '' : k, items: [] });
    map.get(k).items.push(w);
  });
  const arr = Array.from(map.values());
  /* 그날 모인 질문은 책 쪽수 순서대로 — 날짜를 눌러 펼치면 페이지 순서대로 읽힙니다.
     쪽수가 없는 글(글쓰기)은 뒤에 두고, 같은 쪽수면 이름·쓴 시각 순서입니다.
     이름순을 고르면 같은 날 안에서도 이름 가나다순, 이름이 같으면 쪽수순입니다. */
  arr.forEach((g) => {
    if (order === 'name') { g.items = sortWritingItems(g.items, 'name'); return; }
    g.items.sort((a, b) => {
      const pa = pageNumOf(a), pb = pageNumOf(b);
      if (pa !== pb) {
        if (pa === null) return 1;
        if (pb === null) return -1;
        return pa - pb;
      }
      return String(a.student_name || '').localeCompare(String(b.student_name || ''), 'ko')
        || String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
  });
  return arr.sort((a, b) => cmpDateText(a.date, b.date, dateSortDir));
}
/* '12', '12-15쪽', 'p.12~15' 같은 쪽수에서 첫 숫자만 뽑아 정렬에 씁니다. */
function pageNumOf(w) {
  /* 글쓰기·생각은 쪽수 순서에 끼지 않고 뒤로 보냅니다 */
  if (!w || String(w.kind || '') === '글쓰기' || String(w.kind || '') === '생각') return null;
  const m = String(w.page || '').match(/(\d+)/);
  return m ? Number(m[1]) : null;
}
/* 작성자 이름 차례 — 선생님이 남긴 '교사 질문'은 늘 맨 앞, 나머지는 가나다순. */
function cmpWriterName(a, b) {
  const A = String(a || ''), B = String(b || '');
  const ta = A === TEACHER_WRITER ? 0 : 1, tb = B === TEACHER_WRITER ? 0 : 1;
  if (ta !== tb) return ta - tb;
  return A.localeCompare(B, 'ko');
}
/* 묶음 안 차례 — 📖 쪽수순 · 가 이름순. 쪽수가 없는 글(글쓰기)은 뒤로 보냅니다. */
function cmpPageThen(a, b) {
  const pa = pageNumOf(a), pb = pageNumOf(b);
  if (pa !== pb) {
    if (pa === null) return 1;
    if (pb === null) return -1;
    return pa - pb;
  }
  return 0;
}
function sortWritingItems(items, order) {
  const arr = (items || []).slice();
  if (order === 'page') {
    /* 쪽수 오름차순 → 같은 쪽수면 이름순 → 쓴 시각 */
    arr.sort((a, b) => cmpPageThen(a, b)
      || cmpWriterName(a.student_name, b.student_name)
      || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  } else if (order === 'name') {
    /* 이름 가나다순 → 같은 이름이면 쪽수순 → 쓴 시각 */
    arr.sort((a, b) => cmpWriterName(a.student_name, b.student_name)
      || cmpPageThen(a, b)
      || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  }
  return arr;
}

/* 질문·글 한 편(item) 모양 — 날짜별·학생별 보기에서 함께 씁니다. */
function writingItemHTML(w, i, o) {
  const opts = o || {};
  const mineOk = opts.editable && w.mine;
  const delOk = opts.deletable && (!opts.onlyMine || w.mine);
  const acts = (mineOk || delOk || opts.teach)
    ? `<span class="wacts">
        ${opts.teach ? `<button class="btn sm ghost wdel" data-wedit="${w.id}">수정</button>` : ''}
        ${opts.teach && w.kind === '글쓰기' && w.version > 1 ? `<button class="btn sm ghost wdel" data-vhist="${w.id}">📖 수정 이력</button>` : ''}
        ${mineOk ? `<button class="btn sm ghost wdel" data-edit="${w.id}">수정</button>` : ''}
        ${delOk ? `<button class="btn sm ghost wdel" data-del="${w.id}">지우기</button>` : ''}
      </span>` : '';
  return `
    <li class="witem" data-wid="${esc(w.id)}">
      <div class="wmeta">
        <span class="wnum">${i + 1}</span>
        ${opts.showStudent ? `<span class="wstudent">${esc(w.student_name || '이름 없음')}</span>` : ''}
        ${kindBadgeHTML(w)}
        ${opts.showClass && w.class_label ? `<span class="tag cls" title="이 글의 반">${esc(w.class_label)}</span>` : ''}
        ${isResearchQuestionWriting(w) ? '<span class="tag research">&lt;연구질문&gt;</span>' : ''}
        ${w.kind === '글쓰기' ? `<span class="tag ver">${verLabel(w.version)}</span>` : ''}
        ${w.round ? `<span>${esc(w.round)}</span>` : ''}
        ${opts.showDate ? (dateKeyOf(w) ? `<span>${fmtDate(dateKeyOf(w))}</span>` : '<span class="tiny muted">날짜 미상</span>') : ''}
        ${w.page ? `<span>· ${esc(w.page)}</span>` : ''}
        ${acts}
      </div>
      ${w.kind === '글쓰기' && w.topic ? `<div class="wtopic">${esc(w.topic)}</div>` : ''}
      ${String(w.content || '').trim() ? `<div class="wbody">${nl2br(w.content)}</div>` : ''}
      ${writingPhotosHTML(w)}
      ${String(w.content || '').trim() ? charCountLine(w.content) : ''}
      ${commentBlockHTML(w, opts)}
    </li>`;
}

/* 날짜별 묶음 — 📅 2026-12-09 (수) · 질문 3 · 글쓰기 1 */
function dateGroupsHTML(list, o) {
  const opts = o || {};
  return groupByDate(list, opts.itemOrder).map((g) => {
    const kc = kindCounts(g.items);
    return `
      <section class="dategroup">
        <header class="dg-head">
          <b class="dg-date">📅 ${g.date ? dateHeadLabel(g.date) : '날짜 미상'}</b>
          <span class="small muted">${g.items.length}편</span>
          ${kc.q ? `<span class="tag navy">질문 ${kc.q}</span>` : ''}
          ${kc.w ? `<span class="tag gold">글쓰기 ${kc.w}</span>` : ''}
          ${kc.t ? `<span class="tag think">💡 생각 ${kc.t}</span>` : ''}
        </header>
        <ol class="witems">${g.items.map((w, i) => writingItemHTML(w, i, Object.assign({}, opts, { showStudent: true, showDate: false }))).join('')}</ol>
      </section>`;
  }).join('');
}

/* 학생별 묶음 — 아이 한 명의 질문·글을 날짜와 함께 */
function studentGroupsHTML(list, o) {
  const opts = o || {};
  /* 쪽수순·이름순에서는 위에서부터 쪽수대로 읽도록 뒤집지 않습니다. */
  const keepOrder = opts.itemOrder === 'page' || opts.itemOrder === 'name';
  return groupByStudent(list, opts.itemOrder).map((g) => {
    const kc = kindCounts(g.items);
    return `
      <div class="wgroup">
        <div class="wg-head">
          <span class="avatar">${esc(g.name.slice(0, 1))}</span>
          ${opts.teach
            ? `<button type="button" class="linkbtn wg-name" data-student="${esc(g.name)}" title="${esc(g.name)} 글만 보기">${esc(g.name)}</button>`
            : `<b class="wg-name">${esc(g.name)}</b>`}
          ${kc.q ? `<span class="tag navy">질문 ${kc.q}</span>` : ''}
          ${kc.w ? `<span class="tag gold">글쓰기 ${kc.w}</span>` : ''}
          ${kc.t ? `<span class="tag think">💡 생각 ${kc.t}</span>` : ''}
          ${opts.mineTag && g.items.some((w) => w.mine) ? '<span class="tag green">내 글</span>' : ''}
        </div>
        <ol class="witems">${(keepOrder ? g.items : g.items.slice().reverse()).map((w, i) => writingItemHTML(w, i, Object.assign({}, opts, { showDate: true }))).join('')}</ol>
      </div>`;
  }).join('');
}

/* 쪽수순 한 줄 — 묶음 없이 책 쪽수대로 훑어보기 (쪽수 없는 글은 뒤로) */
function pageListHTML(list, o) {
  const opts = o || {};
  return `<ol class="witems">${sortWritingItems(list, 'page')
    .map((w, i) => writingItemHTML(w, i, Object.assign({}, opts, { showStudent: true, showDate: true })))
    .join('')}</ol>`;
}

/* ---------- 💡 생각 · 글자 수 · 차수 이름표 — 여러 화면이 같이 쓰는 도우미 ---------- */
/* 묶음 안의 질문/글쓰기/생각 개수 — 예전엔 '질문이 아니면 글쓰기'로 셌는데
   💡 생각이 생기면서 세 가지를 따로 셉니다. */
function kindCounts(list) {
  const arr = list || [];
  const q = arr.filter((w) => w.kind === '질문').length;
  const wr = arr.filter((w) => w.kind === '글쓰기').length;
  return { q: q, w: wr, t: arr.length - q - wr, n: arr.length };
}
function kindBadgeHTML(w) {
  const k = String((w && w.kind) || '질문');
  if (k === '생각') return '<span class="tag think">💡 생각</span>';
  return `<span class="tag ${k === '질문' ? 'navy' : 'gold'}">${esc(k)}</span>`;
}
/* 글자 수 — 공백 포함(전체)과 공백 제외(띄어쓰기·줄바꿈 빼고) */
function charCountText(s) {
  const t = String(s || '');
  const excl = t.replace(/\s/g, '').length;
  return `공백 포함 ${t.length.toLocaleString('ko-KR')}자 · 공백 제외 ${excl.toLocaleString('ko-KR')}자`;
}
function charCountLine(s, extra) {
  return `<div class="charcount wchars${extra ? ' ' + extra : ''}">${charCountText(s)}</div>`;
}
/* 글 쓰는 칸 아래에 실시간 글자 수 — input 이벤트마다 바로 바뀝니다.
   전체화면 글쓰기 창에서 고쳐도 원래 칸으로 input 이벤트가 전해져 함께 바뀝니다. */
function bindCharCount(ta, box) {
  if (!ta || !box) return;
  const paint = () => { box.textContent = charCountText(ta.value); };
  ta.addEventListener('input', paint);
  paint();
  ta._charCount = paint;
}
function verLabel(v) {
  const n = Number(v) || 1;
  return n <= 1 ? '초안' : `${n - 1}차 수정`;
}
function updatedAfterComment(w) {
  if (!w.commented_at || !w.updated_at) return false;
  return String(w.updated_at) > String(w.commented_at);
}
/* 선생님 코멘트가 달린 원고가 몇 번째 판인지 — 코멘트 뒤에 고쳐 썼으면 그 앞 판입니다. */
function commentDraftNo(w) {
  const v = Number(w && w.version) || 1;
  return updatedAfterComment(w) ? Math.max(1, v - 1) : v;
}
/* 코멘트 이력 — 오래된 것부터 [{version, draft, text, at}].
   서버가 version 을 달아 주지만(2026-12-17~) 예전 이력은 차례와 수정 시각으로 짐작해 붙입니다. */
function commentHistoryOf(w) {
  const raw = Array.isArray(w && w.comment_history) ? w.comment_history : [];
  const list = raw.map((c) => ({
    text: String((c && c.comment) || '').trim(),
    at: (c && c.commented_at) || '',
    v: (c && c.version != null && Number(c.version) > 0) ? Number(c.version) : null,
  })).filter((c) => c.text);
  /* 목록 RPC 가 comment_history 를 안 보내는 화면에서는 지금 코멘트만 들어옵니다 */
  const tail = String((w && w.teacher_comment) || '').trim();
  if (tail && !list.some((c) => c.text === tail)) list.push({ text: tail, at: (w && w.commented_at) || '', v: null });
  const n = list.length;
  const lastV = commentDraftNo(w);
  list.forEach((c, i) => { if (!c.v) c.v = Math.max(1, lastV - (n - 1 - i)); });
  return list.map((c) => Object.assign(c, { draft: verLabel(c.v) }));
}
function commentBlockHTML(w, o) {
  if (w.kind !== '글쓰기') return '';
  const has = !!(w.teacher_comment || '').trim();
  if (!has) {
    return o.teach
      ? `<div class="tcom empty"><button type="button" class="btn sm ghost" data-comment="${w.id}">✍️ 선생님 코멘트 쓰기</button></div>`
      : '';
  }
  const hist = commentHistoryOf(w);
  return `
    <div class="tcom">
      <div class="tcom-head">
        <b>선생님 코멘트</b>
        <span class="tag ver" title="이 원고에 단 코멘트">${esc(verLabel(commentDraftNo(w)))} 코멘트</span>
        ${w.commented_at ? `<span class="tiny muted">${fmtDate(w.commented_at)}</span>` : ''}
        ${updatedAfterComment(w) ? '<span class="tag rose">코멘트 뒤 수정됨</span>' : ''}
        ${o.teach ? `<button type="button" class="btn sm ghost" data-comment="${w.id}">고치기</button>` : ''}
      </div>
      <div class="tcom-body">${nl2br(w.teacher_comment)}</div>
      ${hist.length > 1 ? `<details class="tcom-hist">
        <summary>지난 차수 코멘트 ${hist.length - 1}개 더 보기</summary>
        ${hist.slice(0, -1).map((c) => `<div class="tc-hist">
          <span class="tag ver">${esc(c.draft)} 코멘트</span>${c.at ? ` <span class="tiny muted">${fmtDate(c.at)}</span>` : ''}
          <div class="tc-hist-body">${nl2br(c.text)}</div></div>`).join('')}
      </details>` : ''}
    </div>`;
}

/* ---------- 도서 목록: 한눈에 보기(표) ---------- */
function bookTableCells(b) {
  return `
    <td style="width:40px"><span class="bt-thumb">${b.cover_url
      ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">`
      : `<span class="ph mini">📕</span>`}</span></td>
    <td><b>${esc(b.title)}</b></td>
    <td class="small muted">${esc(b.author || '-')}</td>
    <td class="small muted">${esc(b.publisher || '-')}</td>
    <td>${b.stage ? `<span class="tag">${esc(b.stage)}</span>` : '-'}</td>
    <td class="small muted" style="white-space:nowrap">${b.pages ? `${b.pages}쪽` : '-'}</td>`;
}
function bookTableHTML(list, rowFn) {
  if (!list.length) return '';
  return `<div class="card tight" style="overflow-x:auto">
    <table class="table bt-table">
      <thead><tr><th>표지</th><th>제목</th><th>지은이</th><th>출판사</th><th>단계</th><th>쪽수</th></tr></thead>
      <tbody>${list.map(rowFn).join('')}</tbody>
    </table></div>`;
}
function bindBookTable(root) {
  $$('[data-href]', root).forEach((tr) => {
    tr.style.cursor = 'pointer';
    tr.addEventListener('click', () => { location.hash = tr.dataset.href; });
  });
  $$('[data-book-open]', root).forEach((tr) => {
    tr.style.cursor = 'pointer';
    tr.addEventListener('click', () => openStudentBook(tr.dataset.bookOpen));
  });
}

function bookGroupHTML(b, bi, isCol, opts) {
  const o = opts || {};
  /* 쪽수순을 고르면 학생별로 나누지 않고 그 책의 질문을 쪽수대로 한 줄로 보여 줍니다. */
  const byPage = o.itemOrder === 'page';
  const groups = byPage ? [] : groupByStudent(b.items, o.itemOrder);
  const kc = kindCounts(b.items);
  const sum = `${b.items.length}편${kc.q ? ` · 질문 ${kc.q}` : ''}${kc.w ? ` · 글쓰기 ${kc.w}` : ''}${kc.t ? ` · 💡 생각 ${kc.t}` : ''}`;
  const canDel = (w) => o.deletable && (!o.onlyMine || w.mine);
  const roundDup = (w) => {
    if (!w.round || !w.session_date) return false;
    const [, m, d] = String(w.session_date).slice(0, 10).split('-').map(Number);
    const digits = String(w.round).replace(/[^0-9]/g, '');
    return digits === `${m}${d}` || digits === `${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
  };
  const itemHTML = (w, i, showStudent) => `
              <li class="witem">
                <div class="wmeta">
                  <span class="wnum">${i + 1}</span>
                  ${showStudent ? `<span class="wstudent">${esc(w.student_name || '이름 없음')}</span>` : ''}
                  ${kindBadgeHTML(w)}
                  ${isResearchQuestionWriting(w) ? '<span class="tag research">&lt;연구질문&gt;</span>' : ''}
                  ${w.kind === '글쓰기' ? `<span class="tag ver">${verLabel(w.version)}</span>` : ''}
                  ${o.showClass && w.class_label ? `<span class="tag cls" title="이 글의 반">${esc(w.class_label)}</span>` : ''}
                  ${w.round && !roundDup(w) ? `<span>${esc(w.round)}</span>` : ''}
                  ${w.session_date ? `<span>${fmtDate(w.session_date)}</span>` : '<span class="tiny muted">날짜 미상</span>'}
                  ${w.page ? `<span>· ${esc(w.page)}</span>` : ''}
                  ${(o.editable && w.mine) || canDel(w) || o.teach ? `<span class="wacts">
                    ${o.teach ? `<button class="btn sm ghost wdel" data-wedit="${w.id}">수정</button>` : ''}
                    ${o.teach && w.kind === '글쓰기' && w.version > 1 ? `<button class="btn sm ghost wdel" data-vhist="${w.id}">📖 수정 이력</button>` : ''}
                    ${o.editable && w.mine ? `<button class="btn sm ghost wdel" data-edit="${w.id}">수정</button>` : ''}
                    ${canDel(w) ? `<button class="btn sm ghost wdel" data-del="${w.id}">지우기</button>` : ''}
                  </span>` : ''}
                </div>
                ${w.kind === '글쓰기' && w.topic ? `<div class="wtopic">${esc(w.topic)}</div>` : ''}
                ${String(w.content || '').trim() ? `<div class="wbody">${nl2br(w.content)}</div>` : ''}
                ${writingPhotosHTML(w)}
                ${String(w.content || '').trim() ? charCountLine(w.content) : ''}
                ${commentBlockHTML(w, o)}
              </li>`;
  return `
    <section class="bookgroup">
      <header class="bg-head">
        <span class="bg-cover">${b.cover ? `<img src="${esc(b.cover)}" alt="" loading="lazy">` : `<span class="ph">📕</span>`}</span>
        <div class="bg-info">
          ${o.teach
            ? `<h3><button type="button" class="linkbtn bg-title" data-bkview="${bi}" title="이 책 질문·글만 보기">${esc(b.title)}</button></h3>`
            : `<h3>${esc(b.title)}</h3>`}
          <div class="small muted">${sum}</div>
          ${(!b.items.some((w) => w.session_date) && b.read_on)
            ? `<div class="tiny muted">${fmtDate(b.read_on)} 함께 읽은 날</div>` : ''}
        </div>
        <button type="button" class="btn sm ghost" data-bk="${bi}">${isCol ? '펼치기 ▾' : '접기 ▴'}</button>
      </header>
      ${isCol ? '' : `<div class="bg-body">${byPage
        ? `<ol class="witems">${sortWritingItems(b.items, 'page').map((w, i) => itemHTML(w, i, true)).join('')}</ol>`
        : groups.map((g) => {
        const gk = kindCounts(g.items);
        const kinds = [gk.q ? `질문 ${gk.q}개` : '', gk.w ? `글쓰기 ${gk.w}개` : '', gk.t ? `💡 생각 ${gk.t}개` : ''].filter(Boolean)
          .map((t) => `<span class="tag ${t.indexOf('질문') === 0 ? 'navy' : (t.indexOf('💡') === 0 ? 'think' : 'gold')}">${t}</span>`).join('');
        return `
        <div class="wgroup">
          <div class="wg-head">
            <span class="avatar">${esc(g.name.slice(0, 1))}</span>
            ${o.teach
              ? `<button type="button" class="linkbtn wg-name" data-student="${esc(g.name)}" title="${esc(g.name)} 글만 보기">${esc(g.name)}</button>`
              : `<b class="wg-name">${esc(g.name)}</b>`}
            ${kinds || `<span class="tag">${g.items.length}편</span>`}
            ${o.mineTag && g.items.some((w) => w.mine) ? '<span class="tag green">내 글</span>' : ''}
          </div>
          <ol class="witems">
            ${g.items.map((w, i) => itemHTML(w, i, false)).join('')}
          </ol>
        </div>`;
      }).join('')}</div>`}
    </section>`;
}

/* ============================================================
   반별 공지 — 본문 파싱 · 이미지 갤러리 (교사·학생 공용)
   ------------------------------------------------------------
   공지 사진은 DB에 칸을 새로 만들지 않고 본문(body) 끝에
   `![notice-img](주소)` 줄로 담습니다. 화면에서는 그 줄을 감추고
   사진만 깔끔한 갤러리로 보여 주며, 누르면 크게 볼 수 있습니다.
   사진 줄이 없는 예전 공지는 본문이 그대로 보입니다.
   ============================================================ */
const NOTICE_IMG_LINE = /^!\[notice-img\]\((https?:\/\/[^\s)]+)\)$/;
/* 🗂️ 회차 기본 자료(PDF 등) — 본문 끝에 한 줄로 담고 화면에서는 숨깁니다 */
const NOTICE_MAT_LINE = /^\[\[자료\]\](.+)$/;

function parseNoticeBody(body) {
  const text = [];
  const images = [];
  let mat = null;
  String(body || '').split('\n').forEach((line) => {
    const t = line.trim();
    const mm = t.match(NOTICE_MAT_LINE);
    if (mm) {
      try { mat = JSON.parse(mm[1]); } catch (e) { mat = null; }
      return;
    }
    const m = t.match(NOTICE_IMG_LINE);
    if (m) images.push(m[1]);
    else text.push(line);
  });
  return {
    text: text.join('\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim(),
    images,
    mat,
  };
}
function composeNoticeBody(text, images, mat) {
  const hasMat = mat && ((mat.pdf && mat.pdf.url) || (Array.isArray(mat.links) && mat.links.length));
  return [String(text || '').trim()]
    .concat((images || []).map((u) => `![notice-img](${u})`))
    .concat(hasMat ? [`[[자료]]${JSON.stringify(mat)}`] : [])
    .filter((s) => !!s)
    .join('\n');
}
/* 🗂️ 회차 기본 자료 — PDF 내려받기 단추 (사진은 공지 사진 갤러리에 함께 보입니다) */
function noticeMaterialsHTML(mat) {
  if (!mat) return '';
  const links = [];
  if (mat.pdf && mat.pdf.url) {
    links.push(`<a class="btn sm gold notice-mat-btn" href="${esc(mat.pdf.url)}" target="_blank" rel="noopener" download>📄 ${esc(mat.pdf.label || '모임일정·도서목록 PDF')} 내려받기</a>`);
  }
  (mat.links || []).forEach((l) => {
    if (l && l.url) links.push(`<a class="btn sm ghost notice-mat-btn" href="${esc(l.url)}" target="_blank" rel="noopener"${l.download ? ' download' : ''}>${esc(l.label || '자료 열기')}</a>`);
  });
  if (!links.length) return '';
  return `<div class="notice-mats">
    <b class="small">🗂️ 회차 기본 자료</b>
    <div class="row wrap" style="gap:6px;margin-top:6px">${links.join('')}</div>
  </div>`;
}
function noticeImagesHTML(images) {
  if (!images || !images.length) return '';
  return `<div class="notice-imgs">${images.map((u, i) => `
    <button type="button" class="notice-img" data-nimg="${esc(u)}" title="눌러서 크게 보기">
      <img src="${esc(u)}" alt="공지 그림 ${i + 1}" loading="lazy">
    </button>`).join('')}</div>`;
}
function noticeBodyHTML(body) {
  const { text, images, mat } = parseNoticeBody(body);
  return `${text ? `<div class="notice-body">${esc(text)}</div>` : ''}${noticeImagesHTML(images)}${noticeMaterialsHTML(mat)}`;
}
function bindNoticeImages(root) {
  $$('[data-nimg]', root).forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openNoticeImage(b.dataset.nimg);
  }));
}
function openNoticeImage(url, alt) {
  modal(`
    <div class="notice-view"><img src="${esc(url)}" alt="${esc(alt || '사진 크게 보기')}"></div>
    <div class="row" style="justify-content:center;margin-top:12px">
      <button type="button" class="btn ghost" data-close>닫기</button>
    </div>`, { sheetClass: 'sheet-img' });
}

/* ============================================================
   📷✍️ 글쓰기 사진 — 그대로 올리기 · AI 손글씨 → 글씨 변환
   ------------------------------------------------------------
   · 사진은 materials 버킷 writings/{반 id}/ 경로에 올리고, 글(writings)의
     photo_urls 배열에 주소를 담습니다. (공지 사진처럼 글 본문을 건드리지 않음)
   · 사진을 고르면 미리보기와 함께 두 버튼이 뜹니다:
       📷 사진 그대로 올리기  — 사진을 그대로 첨부
       ✨ 글씨로 변환해서 넣기 — Edge Function ocr-writing 으로 손글씨를 읽어
                                글 칸에 옮겨 적고, 원본 사진도 함께 붙일 수 있어요
   · 화면의 사진은 눌러서 크게 봅니다(공지 사진 크게 보기와 같은 창).
   ============================================================ */
const WP_MAX_PHOTOS = 4;
let wpUid = 0;

/* 글 목록·상세·문집 어디서나 쓰는 사진 줄 — data-wphoto 를 누르면 크게 보기 */
function writingPhotosHTML(w) {
  const urls = Array.isArray(w && w.photo_urls) ? w.photo_urls.filter(Boolean) : [];
  if (!urls.length) return '';
  return `<div class="wphotos">${urls.map((u, i) => `
      <button type="button" class="wphoto-thumb" data-wphoto="${esc(u)}" title="눌러서 크게 보기" aria-label="첨부 사진 ${i + 1} 크게 보기">
        <img src="${esc(u)}" alt="첨부 사진 ${i + 1}" loading="lazy">
      </button>`).join('')}</div>`;
}

/* 글쓰기 입력 칸 아래에 들어가는 사진 칸 (빈 상태) */
function writingPhotoBoxHTML() {
  wpUid += 1;
  const id = `wpfile-${wpUid}`;
  return `<div class="wpbox" data-wpbox>
      <div class="wp-tools">
        <label class="btn sm ghost wp-pick" for="${id}" role="button" tabindex="0">📷 사진으로 쓰기</label>
        <span class="tiny muted">공책에 쓴 글을 찍어서 그대로 올리거나, 글씨를 글자로 바꿔 넣을 수 있어요.</span>
      </div>
      <p class="tiny muted wp-ai-note">✨ 글씨로 변환은 사진을 Google Gemini(AI)로 보내 글자를 읽어요. 저장하지 않아요. 이름·전화번호는 가려서 찍어 주세요.</p>
      <input type="file" id="${id}" accept="image/*" class="file-vh" data-wpfile>
      <div class="wp-pending hide" data-wppending></div>
      <div class="wp-list hide" data-wplist></div>
    </div>`;
}

/* 올리기 전 사진 줄이기 (v125) — 긴 변 1600px JPEG(품질 0.85).
   📷 사진 그대로 올리기도 원본(최대 20MB)을 그대로 올리지 않도록 같은 축소를 거칩니다.
   사진 속 글씨가 뭉개지지 않게 1600px·0.85를 기본으로 하고, 파일이 1.6MB를 넘을 때만 조금씩 낮춥니다. */
async function shrinkImageForUpload(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('사진을 읽지 못했어요.'));
      im.src = url;
    });
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (!w || !h) throw new Error('사진 크기를 알 수 없어요.');
    const tries = [[1600, 0.85], [1600, 0.8], [1400, 0.78], [1200, 0.74], [1000, 0.7]];
    let blob = null;
    for (const [maxSide, quality] of tries) {
      const scale = Math.min(1, maxSide / Math.max(w, h));
      const cw = Math.max(1, Math.round(w * scale));
      const ch = Math.max(1, Math.round(h * scale));
      const cv = document.createElement('canvas');
      cv.width = cw; cv.height = ch;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);
      blob = await new Promise((res) => { try { cv.toBlob(res, 'image/jpeg', quality); } catch (e) { res(null); } });
      if (blob && blob.size <= 1600000) break;
    }
    return blob;
  } finally {
    try { URL.revokeObjectURL(url); } catch (e) { /* 무시 */ }
  }
}

/* 손글씨 사진을 긴 변 1600px JPEG 로 줄여 base64 로 — 휴대폰 원본(수 MB)을 그대로 보내지 않게.
   Edge Function 요청 크기 제한에 걸리지 않도록, 만든 글자가 1.4MB 를 넘으면 더 작게·낮은 화질로 다시 만듭니다. */
async function shrinkImageForOcr(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('사진을 읽지 못했어요. 다른 사진으로 해 보세요.'));
      im.src = url;
    });
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (!w || !h) throw new Error('사진 크기를 알 수 없어요. 다른 사진으로 해 보세요.');
    const tries = [[1600, 0.82], [1280, 0.78], [1100, 0.72], [900, 0.68], [720, 0.6]];
    let last = '';
    for (const [maxSide, quality] of tries) {
      const scale = Math.min(1, maxSide / Math.max(w, h));
      const cw = Math.max(1, Math.round(w * scale));
      const ch = Math.max(1, Math.round(h * scale));
      const cv = document.createElement('canvas');
      cv.width = cw; cv.height = ch;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);
      const dataUrl = cv.toDataURL('image/jpeg', quality);
      last = String(dataUrl.split(',')[1] || '');
      if (last && last.length <= 1400000) break;
    }
    return { base64: last, mime: 'image/jpeg' };
  } finally {
    try { URL.revokeObjectURL(url); } catch (e) { /* 무시 */ }
  }
}

/* Edge Function ocr-writing 으로 손글씨 사진을 보내 글씨를 받아 옵니다 */
async function ocrWritingImage(file, auth) {
  const { base64, mime } = await shrinkImageForOcr(file);
  if (!base64) throw new Error('사진을 준비하지 못했어요. 다른 사진으로 해 보세요.');
  const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 60000) : null;
  let res;
  try {
    res = await fetch(`${CFG.url}/functions/v1/ocr-writing`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': CFG.anon,
        'Authorization': `Bearer ${CFG.anon}`,
      },
      body: JSON.stringify({
        image: base64, mime,
        code: (auth && auth.code) || '',
        name: (auth && auth.name) || '',
      }),
      signal: ctl ? ctl.signal : undefined,
    });
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('글씨를 읽는 시간이 오래 걸려요. 잠시 뒤 다시 해 보거나 사진 그대로 올려 주세요.');
    throw new Error('인터넷 연결을 확인한 뒤 다시 해 보거나 사진 그대로 올려 주세요.');
  } finally {
    if (timer) clearTimeout(timer);
  }
  let d = null;
  try { d = await res.json(); } catch (e) { d = null; }
  if (!res.ok || !d || !d.ok) {
    throw new Error((d && d.error) || '글씨를 읽지 못했어요. 사진 그대로 올리기를 써 보세요.');
  }
  const text = String(d.text || '').replace(/\r\n?/g, '\n').trim();
  if (!text) throw new Error('사진에서 글씨를 찾지 못했어요. 글씨가 잘 보이게 다시 찍어 보거나 사진 그대로 올려 주세요.');
  return text;
}

/* 입력 칸(entry-block 등) 안의 사진 칸을 살립니다.
   opts.getTextarea — 글씨로 변환했을 때 옮겨 적을 textarea 를 돌려주는 함수
   opts.initialUrls  — 이미 저장된 사진 주소(고치기 할 때) */
function initWritingPhotoBox(box, opts) {
  if (!box) return;
  const o = opts || {};
  const getTa = typeof o.getTextarea === 'function' ? o.getTextarea : () => null;
  const getAuth = typeof o.getAuth === 'function' ? o.getAuth : () => ({});
  const $file = $('[data-wpfile]', box);
  const $pending = $('[data-wppending]', box);
  const $list = $('[data-wplist]', box);
  const pickLabel = $('.wp-pick', box);
  box._photos = (o.initialUrls || []).filter(Boolean).map((u) => ({ url: u }));
  box._pending = null;

  const revoke = (p) => {
    if (p && p.url && /^blob:/.test(p.url) && !p.attached) {
      try { URL.revokeObjectURL(p.url); } catch (e) { /* 무시 */ }
    }
  };

  const drawList = () => {
    $list.classList.toggle('hide', !box._photos.length);
    $list.innerHTML = box._photos.map((p, i) => `
      <div class="wp-thumb-box">
        <button type="button" class="wp-thumb" data-wpzoom="${i}" title="눌러서 크게 보기">
          <img src="${esc(p.url)}" alt="붙인 사진 ${i + 1}">
        </button>
        <button type="button" class="wp-thumb-x" data-wpx="${i}" title="이 사진 빼기" aria-label="이 사진 빼기">×</button>
      </div>`).join('');
    $$('[data-wpzoom]', $list).forEach((b) => b.addEventListener('click', () => {
      const p = box._photos[Number(b.dataset.wpzoom)];
      if (p) openNoticeImage(p.url, '붙인 사진 크게 보기');
    }));
    $$('[data-wpx]', $list).forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.wpx);
      const [gone] = box._photos.splice(i, 1);
      if (box._pending && box._pending.attachedRef && box._pending.attachedRef === gone) {
        box._pending.attached = false;
        box._pending.attachedRef = null;
      }
      drawList(); drawPending();
    }));
  };

  const attachPending = (p) => {
    if (box._photos.length >= WP_MAX_PHOTOS) { toast(`사진은 한 글에 ${WP_MAX_PHOTOS}장까지 붙일 수 있어요.`, 'err'); return false; }
    const ref = { file: p.file, url: p.url };
    box._photos.push(ref);
    p.attached = true;
    p.attachedRef = ref;
    drawList();
    return true;
  };

  const insertText = (text) => {
    const ta = getTa();
    if (!ta) return;
    const cur = String(ta.value || '');
    ta.value = cur.trim() ? cur.replace(/\s+$/, '') + '\n' + text : text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    try { growTextarea(ta); } catch (e) { /* 무시 */ }
    try { ta.focus(); } catch (e) { /* 무시 */ }
  };

  const runOcr = async (p) => {
    p.phase = 'reading';
    p.error = '';
    drawPending();
    try {
      const text = await ocrWritingImage(p.file, getAuth());
      insertText(text);
      p.phase = 'done';
      p.attached = false;
      p.attachedRef = null;
      drawPending();
      toast('글씨를 옮겨 적었어요. 틀린 글자는 고쳐 주세요.');
    } catch (e) {
      p.phase = 'error';
      p.error = (e && e.message) || '글씨를 읽지 못했어요. 사진 그대로 올리기를 써 보세요.';
      drawPending();
      toast(p.error, 'err');
    }
  };

  const drawPending = () => {
    const p = box._pending;
    $pending.classList.toggle('hide', !p);
    if (!p) { $pending.innerHTML = ''; return; }
    if (p.phase === 'reading') {
      $pending.innerHTML = `
        <div class="wp-pv">
          <img src="${esc(p.url)}" alt="고른 사진">
          <div class="wp-wait"><span class="wp-spin" aria-hidden="true"></span>✨ 글씨를 읽고 있어요… 잠깐만 기다려 주세요.</div>
        </div>`;
      return;
    }
    if (p.phase === 'done') {
      $pending.innerHTML = `
        <div class="wp-pv">
          <img src="${esc(p.url)}" alt="읽은 사진">
          <div class="wp-done">
            <div class="wp-done-note">✅ 글씨를 위 칸에 옮겨 적었어요. 틀린 글자는 고쳐 주세요.</div>
            <label class="chk wp-keep"><input type="checkbox" data-wpkeep ${p.attached ? 'checked' : ''}>
              <span>원본 사진도 함께 붙이기</span></label>
            <button type="button" class="btn sm ghost" data-wpclose>닫기</button>
          </div>
        </div>`;
      const cb = $('[data-wpkeep]', $pending);
      if (cb) cb.addEventListener('change', () => {
        if (cb.checked) {
          if (!attachPending(p)) { cb.checked = false; return; }
        } else if (p.attachedRef) {
          const i = box._photos.indexOf(p.attachedRef);
          if (i >= 0) box._photos.splice(i, 1);
          p.attached = false; p.attachedRef = null;
          drawList();
        }
      });
      const cl = $('[data-wpclose]', $pending);
      if (cl) cl.addEventListener('click', () => {
        if (!p.attached) revoke(p);
        box._pending = null;
        drawPending();
      });
      return;
    }
    /* picked · error — 미리보기 + 두 가지 버튼 */
    $pending.innerHTML = `
      <div class="wp-pv">
        <img src="${esc(p.url)}" alt="고른 사진">
        ${p.phase === 'error' && p.error ? `<div class="wp-err">${esc(p.error)}</div>` : ''}
        <div class="wp-act">
          <button type="button" class="btn wp-do" data-wpdo="photo">📷 사진 그대로 올리기</button>
          <button type="button" class="btn gold wp-do" data-wpdo="ocr">${p.phase === 'error' ? '✨ 다시 글씨로 변환' : '✨ 글씨로 변환해서 넣기'}</button>
        </div>
        <button type="button" class="btn sm ghost wp-x" data-wpx2>이 사진 빼기</button>
      </div>`;
    $$('[data-wpdo]', $pending).forEach((b) => b.addEventListener('click', () => {
      if (!box._pending) return;
      if (b.dataset.wpdo === 'photo') {
        const cur = box._pending;
        if (attachPending(cur)) {
          box._pending = null;
          drawPending();
          toast('사진을 붙였어요. 저장을 누르면 함께 올라가요.');
        }
      } else {
        runOcr(box._pending);
      }
    }));
    const x2 = $('[data-wpx2]', $pending);
    if (x2) x2.addEventListener('click', () => { revoke(p); box._pending = null; drawPending(); });
  };

  const onPick = (f) => {
    if (!f) return;
    if (!/^image\//.test(f.type || '')) { toast('사진 파일이 아니에요.', 'err'); return; }
    if (f.size > 20 * 1024 * 1024) { toast('20MB가 넘는 사진은 붙일 수 없어요.', 'err'); return; }
    if (box._photos.length >= WP_MAX_PHOTOS) { toast(`사진은 한 글에 ${WP_MAX_PHOTOS}장까지 붙일 수 있어요.`, 'err'); return; }
    if (box._pending) { revoke(box._pending); }
    box._pending = { file: f, url: URL.createObjectURL(f), phase: 'picked', error: '', attached: false, attachedRef: null };
    drawPending();
  };

  $file.addEventListener('change', () => {
    const f = ($file.files || [])[0];
    $file.value = '';
    onPick(f);
  });
  if (pickLabel) {
    pickLabel.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $file.click(); }
    });
  }

  /* 저장할 때: 새 사진은 materials 버킷 writings/{반id}/ 에 올리고 주소 목록을 돌려줍니다 */
  box._serialize = async (scopeId) => {
    const out = [];
    const scope = String(scopeId || 'common').replace(/[^A-Za-z0-9_-]/g, '') || 'common';
    for (const p of box._photos) {
      if (p.file) {
        /* 올리기 전에 긴 변 1600px JPEG로 줄여서 올립니다 (v125) */
        let send = p.file;
        let sendName = String(p.file.name || 'writing');
        try {
          const blob = await shrinkImageForUpload(p.file);
          if (blob) {
            const stem = sendName.replace(/\.[^.]+$/, '') || 'writing';
            sendName = `${stem}.jpg`;
            try { send = new File([blob], sendName, { type: 'image/jpeg' }); }
            catch (e1) { send = blob; }
          }
        } catch (e) { /* 줄이지 못하면 원본 그대로 올림 */ }
        const safe = safeStorageName(sendName, { type: send.type || 'image/jpeg', fallback: 'writing' });
        const path = `writings/${scope}/${safe}`;
        const { error } = await sb.storage.from('materials').upload(path, send, { upsert: false, contentType: send.type || 'image/jpeg' });
        if (error) throw new Error('사진 올리기에 실패했어요: ' + error.message);
        const { data } = sb.storage.from('materials').getPublicUrl(path);
        p.url = data.publicUrl;
        p.file = null;
      }
      if (p.url) out.push(p.url);
    }
    return out.slice(0, WP_MAX_PHOTOS);
  };
  box._photoCount = () => box._photos.length;
  box._hasPendingChoice = () => !!(box._pending && (box._pending.phase === 'picked' || box._pending.phase === 'error'));

  drawList();
  drawPending();
}
/* 공지 위에 붙는 이름표 — 이번 회차 / 다가오는 회차 / 지난 회차 / 모임 날짜·회차 */
function noticeTagHTML(n) {
  const d = noticeEventDate(n);
  const st = (n && n._state) || 'general';
  return `${st === 'current' ? '<span class="tag gold">📢 이번 회차</span>' : ''}
    ${st === 'upcoming' ? '<span class="tag green">🕓 다가오는 회차</span>' : ''}
    ${st === 'past' ? '<span class="tag">지난 회차</span>' : ''}
    ${d ? `<span class="tag date">📅 ${esc(fmtEventDate(d, true))}${n._round ? ` · ${n._round}회차` : ''}</span>` : ''}`;
}
function noticeItemHTML(n) {
  return `<div class="notice-item${n.pinned ? ' pinned' : ''}${n._state === 'current' ? ' is-current' : ''}">
    <div class="notice-meta">
      ${n.pinned ? '<span class="tag gold">📌 고정</span>' : ''}
      ${noticeTagHTML(n)}
      <span class="tiny muted">${fmtNoticeWhen(n.created_at)}</span>
    </div>
    ${(n.title || '').trim() ? `<div class="notice-title">${esc(n.title)}</div>` : ''}
    ${noticeBodyHTML(n.body)}
  </div>`;
}
/* 학생 화면 ‘지난 공지 N건 더 보기’ — 맨 위 카드에 보이는 마지막 공지는 빼고,
   그 전 공지들을 최근 순(서버가 준 순서)으로 한 창에 보여 줍니다. */
function openOlderNoticesModal(older, className) {
  const box = modal(`
    <div class="spread" style="margin-bottom:6px">
      <h2 style="margin:0">📋 지난 공지</h2>
      <span class="tiny muted">${esc(classNick(className))} 반 · ${older.length}건</span>
    </div>
    <p class="small muted" style="margin:0 0 10px">최근 공지부터 날짜순으로 보여요. 사진을 누르면 크게 볼 수 있어요.</p>
    <div class="stack notice-all-list" id="na-list"></div>
    <div class="row" style="justify-content:flex-end;margin-top:14px">
      <button type="button" class="btn ghost" data-close>닫기</button>
    </div>`, { sheetClass: 'sheet-notice' });
  const list = $('#na-list', box.wrap);
  list.innerHTML = older.map(noticeItemHTML).join('');
  bindNoticeImages(list);
}
/* ============================================================
   📤 공지 공유 · 🌐 학부모 공개 보기 (2026-12-17 지영님 요청)
   ------------------------------------------------------------
   공개 주소: https://inbookclub.vercel.app/?notice=<공지ID>
   로그인 없이 **그 공지 1건만** 보입니다 — 반 이름·선생님 이름·제목·
   본문·사진뿐이고, 학생 이름·아이들 글·반 코드는 절대 나오지 않습니다.
   ============================================================ */
function noticePublicUrl(id) {
  const path = String(location.pathname || '/').replace(/index\.html$/, '');
  return `${location.origin}${path || '/'}?notice=${encodeURIComponent(String(id || ''))}`;
}
/* 카톡에 붙여 넣을 안내 문구 — 제목·날짜·링크가 한 번에 들어갑니다. */
function noticeShareText(n, cls) {
  const d = noticeEventDate(n);
  const nick = classNick((cls && cls.name) || n.class_name || '');
  const round = n._round || n.round_no || 0;
  const lines = [`📢 ${nick} 반 ${round ? round + '회차 ' : ''}안내${d ? ` · ${fmtEventDate(d, true)}` : ''}`];
  const title = String(n.title || '').trim();
  const text = parseNoticeBody(n.body).text;
  if (title) lines.push(title);
  else if (text) lines.push(text.split('\n').filter(Boolean)[0].slice(0, 90));
  lines.push(noticePublicUrl(n.id));
  return lines.join('\n');
}
/* 이미지 저장 — blob 내려받기가 되면 그대로, 안 되면 새 창에서 열어
   길게 눌러 저장하게 합니다. (삼성 인터넷·인앱 브라우저 대비) */
async function saveNoticeImage(url, name) {
  const file = String(name || 'inbook-notice').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60);
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) throw new Error('no');
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = /\.[a-z0-9]{2,4}$/i.test(file) ? file : `${file}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(href); } catch (e) {} }, 8000);
    toast('이미지를 저장했어요. 폰의 다운로드 폴더를 봐 주세요.');
  } catch (e) {
    try { window.open(url, '_blank'); } catch (e2) { location.href = url; }
    toast('이미지를 새 창에서 열었어요. 길게 눌러 저장해 주세요.');
  }
}
function openNoticeShare(n, cls) {
  const imgs = parseNoticeBody(n.body).images;
  const url = noticePublicUrl(n.id);
  const nick = classNick((cls && cls.name) || n.class_name || '');
  const when = noticeEventDate(n);
  const m = modal(`
    <div class="spread" style="margin-bottom:2px">
      <h2 style="margin:0">📤 공지 공유</h2>
      <span class="tiny muted">${esc(nick)} 반${when ? ` · ${esc(fmtEventDate(when, true))}` : ''}</span>
    </div>
    <p class="small muted" style="margin:6px 0 12px">학부모님·아이들 단톡방에 붙여 넣으세요. <b>로그인 없이</b> 이 공지 1건만 열립니다. (학생 이름·아이들 글·반 코드는 보이지 않아요)</p>
    ${(n.title || '').trim() ? `<div class="notice-title" style="margin:0 0 8px">${esc(n.title)}</div>` : ''}
    <label class="field"><span>공개 주소</span>
      <input id="sh-url" type="text" readonly value="${esc(url)}" style="font-size:13px" onfocus="this.select()"></label>
    <div class="row wrap" style="gap:8px;margin-top:2px">
      <button type="button" class="btn primary" id="sh-copy">🔗 링크 복사</button>
      <button type="button" class="btn gold" id="sh-copy-all">💬 안내 문구까지 복사</button>
      <button type="button" class="btn ghost" id="sh-open">👀 학부모 화면</button>
    </div>
    <p class="tiny muted" style="margin:10px 0 0">💬 를 누르면 아래처럼 복사돼요.</p>
    <pre class="share-preview">${esc(noticeShareText(n, cls))}</pre>
    ${imgs.length ? `<div class="spread" style="margin:18px 0 8px">
        <h3 style="margin:0">🖼️ 공지 이미지 ${imgs.length}장</h3>
        <button type="button" class="btn sm ghost" id="sh-save-all">전체 저장</button>
      </div>
      <p class="tiny muted" style="margin:0 0 8px">'저장'을 누르면 폰의 다운로드 폴더에 담깁니다. 안 되면 이미지가 새 창에서 열리니 길게 눌러 저장해 주세요.</p>
      <div class="share-imgs">${imgs.map((u, i) => `
        <div class="share-img">
          <img src="${esc(u)}" alt="공지 그림 ${i + 1}" loading="lazy">
          <div class="row" style="gap:6px;justify-content:center">
            <button type="button" class="btn sm gold" data-save-img="${esc(u)}">저장</button>
            <button type="button" class="btn sm ghost" data-view-img="${esc(u)}">크게</button>
          </div>
        </div>`).join('')}</div>` : '<p class="tiny muted" style="margin:14px 0 0">이 공지에는 붙인 사진이 없어요.</p>'}
    <div class="row" style="justify-content:flex-end;margin-top:16px">
      <button type="button" class="btn ghost" data-close>닫기</button>
    </div>`, { sheetClass: 'sheet-notice' });

  $('#sh-copy', m.wrap).addEventListener('click', () => copyText(url));
  $('#sh-copy-all', m.wrap).addEventListener('click', () => copyText(noticeShareText(n, cls)));
  $('#sh-open', m.wrap).addEventListener('click', () => window.open(url, '_blank'));
  const saveAll = $('#sh-save-all', m.wrap);
  if (saveAll) saveAll.addEventListener('click', async () => {
    busy(saveAll, true);
    for (let i = 0; i < imgs.length; i++) await saveNoticeImage(imgs[i], `공지-${nick}-${i + 1}`);
    busy(saveAll, false);
  });
  $$('[data-save-img]', m.wrap).forEach((b) => b.addEventListener('click', () => saveNoticeImage(b.dataset.saveImg, `공지-${nick}`)));
  $$('[data-view-img]', m.wrap).forEach((b) => b.addEventListener('click', () => openNoticeImage(b.dataset.viewImg)));
}

/* 학부모가 링크로 여는 공개 공지 — 학생·교사 화면과 무관하게 그 공지 1건만. */
function renderPublicTopbar() {
  const bar = $('#topbar');
  const cb = document.getElementById('classbar');
  if (cb) cb.remove();
  $('#tabbar').hidden = true;
  bar.innerHTML = `<div class="topbar-in">
      <a class="logo" href="./"><span class="mark">북</span><span class="logo-txt">인문고전 북클럽</span></a>
      <div class="top-actions"><span class="tiny muted">공지 안내</span></div>
    </div>`;
}
async function viewPublicNotice(id) {
  renderPublicTopbar();
  const view = $('#view');
  view.innerHTML = '<div class="empty"><span class="ico">📢</span>불러오는 중…</div>';
  let n = null;
  try {
    n = await rpc('notice_public_get', { p_notice_id: id }, 15000);
  } catch (e) {
    view.innerHTML = `<div class="card empty"><span class="ico">😥</span>공지를 불러오지 못했어요.<br><span class="tiny">${esc(e.message || '')}</span></div>`;
    return;
  }
  if (!view.isConnected) return;
  if (!n || !n.ok) {
    view.innerHTML = `<div class="pub-wrap"><div class="pub-card" style="text-align:center">
      <div style="font-size:38px;line-height:1.2">📭</div>
      <h2 style="margin:10px 0 6px">안내를 찾을 수 없어요</h2>
      <p class="small muted" style="margin:0">링크가 잘못되었거나, 선생님이 이 공지를 내렸을 수 있어요.<br>선생님께 새 링크를 받아 주세요.</p>
      <div class="row" style="justify-content:center;margin-top:16px"><a class="btn ghost" href="./">북클럽 앱 열기</a></div>
    </div></div>`;
    return;
  }
  const parsed = parseNoticeBody(n.body);
  const round = Number(n.round_no) > 0 ? Number(n.round_no) : 0;
  const when = String(n.event_date || '').slice(0, 10);
  const nick = classNick(n.class_name || '');
  document.title = `${(n.title || '').trim() || '공지'} · 인문고전 북클럽`;
  view.innerHTML = `<div class="pub-wrap">
    <div class="pub-card">
      <div class="pub-kicker">📢 ${esc(nick)} 반 ${round ? round + '회차 ' : ''}안내</div>
      ${when ? `<div class="pub-when">🗓 ${esc(fmtEventDate(when, true))}</div>` : ''}
      ${(n.title || '').trim() ? `<h1 class="pub-title">${esc(n.title)}</h1>` : ''}
      ${parsed.text ? `<div class="pub-body">${esc(parsed.text)}</div>` : ''}
      ${parsed.images.length ? `<div class="pub-imgs">${parsed.images.map((u, i) => `
        <div class="pub-img">
          <img src="${esc(u)}" alt="공지 그림 ${i + 1}" loading="lazy">
          <div class="row" style="justify-content:center;gap:6px;margin-top:8px">
            <button type="button" class="btn sm gold" data-save-img="${esc(u)}">🖼 이미지 저장</button>
            <button type="button" class="btn sm ghost" data-view-img="${esc(u)}">크게 보기</button>
          </div>
        </div>`).join('')}</div>` : ''}
      ${noticeMaterialsHTML(parsed.mat)}
      <div class="pub-foot">
        ${esc(nick)} 반${(n.teacher_name || '').trim() ? ` · ${esc(n.teacher_name)} 선생님` : ''}${n.posted_at ? ` · ${esc(fmtNoticeWhen(n.posted_at))} 올림` : ''}<br>
        인문고전 북클럽
      </div>
    </div>
    <div class="row" style="justify-content:center;margin-top:14px">
      <a class="btn ghost sm" href="./">북클럽 앱 열기</a>
    </div>
  </div>`;
  $$('[data-save-img]', view).forEach((b) => b.addEventListener('click', () => saveNoticeImage(b.dataset.saveImg, `공지-${nick}`)));
  $$('[data-view-img]', view).forEach((b) => b.addEventListener('click', () => openNoticeImage(b.dataset.viewImg)));
}

/* ============================================================
   반별 공지 (교사)
   ============================================================ */
/* ============================================================
   🗂️ 회차 자료 — 반 화면에서 1~12회차 카드와 모임일정·도서목록 PDF를 한 번에
   ------------------------------------------------------------
   회차 공지에 들어가는 것과 같은 자료입니다. 공지를 열지 않아도
   선생님이 바로 보고 저장할 수 있게 반 화면 위쪽에 둡니다.
   ============================================================ */
function goyMatCardHTML(stage) {
  const st = goyMatStage(stage);
  if (!st) return '';
  const pdf = goyMatPdf(stage);
  const cardN = (st.cards && st.cards.files) ? st.cards.files.length : 0;
  return `<div class="card goy-mat-card" style="margin:0 0 12px">
    <div class="spread wrap" style="gap:8px;align-items:center">
      <div style="min-width:0">
        <h3 style="margin:0">🗂️ ${esc(stage)} 회차 자료</h3>
        <p class="tiny muted" style="margin:4px 0 0">${cardN ? `${esc(goyMatCardName(stage))} 카드 ${cardN}장` : ''}${cardN && st.pdf ? ' · ' : ''}${st.pdf ? '모임일정·도서목록 PDF' : ''} — 회차 공지에 그대로 들어가는 자료예요.</p>
      </div>
      <div class="row wrap" style="gap:6px">
        ${pdf ? `<a class="btn sm gold" href="${esc(pdf.url)}" target="_blank" rel="noopener" download>📄 PDF 내려받기</a>` : ''}
        <button type="button" class="btn sm" id="gmc-open">🗂️ 회차별로 보기</button>
      </div>
    </div>
  </div>`;
}
function bindGoyMatCard(root, stage) {
  const b = $('#gmc-open', root);
  if (b) b.addEventListener('click', () => openGoyMaterials(stage));
}
async function openGoyMaterials(stage, startRound) {
  const st = goyMatStage(stage);
  if (!st) { toast('이 반에 연결된 단계 자료가 없어요. 반 정보 수정에서 단계를 골라 주세요.', 'err'); return; }
  let round = Number(startRound) > 0 ? Number(startRound) : 1;
  const m = modal(`
    <div class="spread wrap" style="gap:8px">
      <h2 style="margin:0">🗂️ ${esc(stage)} 회차 자료</h2>
      <button class="btn sm ghost" data-close>닫기</button>
    </div>
    <p class="small muted" style="margin:4px 0 10px">명심보감·논어 카드와 모임일정·도서목록 PDF입니다. 사진을 누르면 크게 보고, <b>저장</b>을 누르면 폰에 내려받아요.</p>
    <div class="row wrap" style="gap:6px;margin-bottom:8px">
      ${goyMatPdf(stage) ? `<a class="btn sm gold" href="${esc(goyMatPdf(stage).url)}" target="_blank" rel="noopener" download>📄 ${esc(goyMatPdf(stage).label)} 내려받기</a>` : ''}
      ${goyMatBookcards(stage).length ? '<button type="button" class="btn sm ghost" id="gm-cards">📚 단계 도서안내 보기</button>' : ''}
    </div>
    <div class="chips" id="gm-rounds" style="margin-bottom:8px"></div>
    <div id="gm-body"></div>
    <p class="tiny muted" style="margin:12px 0 0;text-align:right">자료 전체는 <a href="/cafe/#cards" target="_blank" rel="noopener">🗂 고여세 자료실</a>에서도 볼 수 있어요.</p>`, { sheetClass: 'sheet-notice' });
  const wrap = m.wrap;
  const box = $('#gm-rounds', wrap);
  const body = $('#gm-body', wrap);

  const draw = () => {
    box.innerHTML = Array.from({ length: 12 }, (_, i) => i + 1)
      .map((n) => `<button type="button" class="chip ${round === n ? 'on' : ''}" data-gr="${n}">${n}회차</button>`).join('');
    $$('[data-gr]', box).forEach((b) => b.addEventListener('click', () => { round = Number(b.dataset.gr); draw(); }));
    const card = goyMatCard(stage, round);
    body.innerHTML = `
      ${card ? `<div class="gm-tile">
        <div class="gm-tile-h"><b>🗂️ ${esc(card.label)}</b>
          <button type="button" class="btn sm ghost" data-gm-save="${esc(card.url)}" data-gm-name="${esc(stage)}-${round}회차-카드">저장</button></div>
        <button type="button" class="gm-img" data-nimg="${esc(card.url)}"><img src="${esc(card.url)}" alt="${esc(card.label)}" loading="lazy"></button>
      </div>` : ''}
      ${!card ? '<div class="card empty">이 회차에 연결된 자료가 아직 없어요.</div>' : ''}`;
    bindNoticeImages(body);
    $$('[data-gm-save]', body).forEach((b) => b.addEventListener('click', () => saveNoticeImage(b.dataset.gmSave, b.dataset.gmName)));
  };
  const cardsBtn = $('#gm-cards', wrap);
  if (cardsBtn) cardsBtn.addEventListener('click', () => {
    const list = goyMatBookcards(stage);
    body.innerHTML = `<div class="stack" style="gap:10px">${list.map((c, i) => `
      <div class="gm-tile">
        <div class="gm-tile-h"><b>📚 ${esc(c.label)}</b>
          <button type="button" class="btn sm ghost" data-gm-save="${esc(c.url)}" data-gm-name="${esc(stage)}-도서안내-${i + 1}">저장</button></div>
        <button type="button" class="gm-img" data-nimg="${esc(c.url)}"><img src="${esc(c.url)}" alt="${esc(c.label)}" loading="lazy"></button>
      </div>`).join('')}</div>`;
    bindNoticeImages(body);
    $$('[data-gm-save]', body).forEach((b) => b.addEventListener('click', () => saveNoticeImage(b.dataset.gmSave, b.dataset.gmName)));
  });
  draw();
}

async function classNotices(body, cls) {
  body.innerHTML = '<div class="empty">불러오는 중…</div>';
  let notices = [];
  try {
    notices = await rpc('teacher_notice_list', targs({ p_class_id: cls.id })) || [];
  } catch (e) {
    body.innerHTML = `<div class="card empty"><span class="ico">😥</span>${esc(e.message)}</div>`;
    return;
  }
  let editing = null;     // 수정 중인 공지(없으면 새 공지)
  let savedImgs = [];     // 이미 올린 공지에 붙어 있던 사진 주소
  let newFiles = [];      // 아직 스토리지에 올리지 않은 새 사진 파일
  let blobUrls = [];      // 미리보기용 임시 주소(지울 때 정리)
  /* 🗂️ 회차 기본 자료 — 이 반 단계의 회차별 카드·PDF.
     기본값은 ' 넣음'이고, 선생님이 체크를 풀면 그 자료만 빠집니다. */
  const matStage = classStage(cls);
  let matPick = { card: false, pdf: false, touched: false };

  /* 불러오는 사이 다른 탭으로 옮겨 갔으면 그리지 않습니다.
     (탭을 빨리 바꿀 때 화면에 없는 요소를 잡아 오류가 났습니다) */
  if (!body.isConnected) return;

  body.innerHTML = `
    ${goyMatCardHTML(matStage)}
    <div class="spread wrap" style="margin:22px 0 10px;gap:8px">
      <div class="row" style="gap:8px;align-items:baseline;flex-wrap:wrap">
        <h2>📢 올린 공지</h2>
        <span class="small muted"><span id="nt-count">${notices.length}</span>건</span>
      </div>
      <button type="button" class="btn sm gold" id="nt-form-toggle" aria-expanded="false" aria-controls="nt-form-card">＋ 새 공지 쓰기</button>
    </div>
    <p class="small muted" id="nt-now" style="margin:-4px 0 10px"></p>
    <div class="stack" id="nt-list" style="margin-bottom:18px"></div>

    <div class="card notice-form hide" id="nt-form-card">
      <div class="spread" style="margin-bottom:2px">
        <h3 id="nt-form-title">새 공지 쓰기</h3>
        <span class="tiny muted" id="nt-editing"></span>
      </div>
      <p class="small muted" style="margin:4px 0 12px">아이·학부모 화면 위쪽에 <b>1건</b>이 보여요. <b>📅 모임 날짜</b>를 넣으면 그 회차 공지가 맨 위에 뜨고, 날짜가 지나면 다음 회차로 저절로 바뀝니다.</p>
      <label class="field"><span>제목 (선택)</span>
        <input id="nt-title" type="text" maxlength="80" autocomplete="off" placeholder="예: 2회차 《명심보감》 안내"></label>
      <div class="formline">
        <label class="field"><span>📅 모임 날짜 (선택)</span>
          <input type="date" id="nt-date"></label>
        <label class="field"><span>회차 (선택)</span>
          <input type="number" id="nt-round" min="1" max="200" inputmode="numeric" placeholder="날짜 순서로 자동"></label>
      </div>
      <p class="tiny muted" id="nt-date-hint" style="margin:-6px 0 8px"></p>
      <div class="row wrap" id="nt-round-chips" style="gap:6px;margin:0 0 12px"></div>
      <label class="field"><span>내용</span>
        <textarea id="nt-body" style="min-height:130px" placeholder="아이들에게 전할 내용을 적어 주세요. 줄바꿈도 그대로 보여요."></textarea></label>
      <div class="field">
        <span>🖼️ 이미지 첨부 (여러 장 가능)</span>
        <div class="row wrap" style="gap:8px;align-items:center;margin-top:2px">
          <label class="btn sm gold" for="nt-files" id="nt-pick" role="button" tabindex="0">🖼️ 이미지 고르기</label>
          <input id="nt-files" type="file" accept="image/*" class="file-vh">
          <span class="tiny muted" id="nt-file-note"></span>
        </div>
        <div class="notice-thumbs hide" id="nt-thumbs"></div>
      </div>
      <div class="field hide" id="nt-mats-field">
        <span>🗂️ 회차 기본 자료 <span class="tiny muted">— 그 회차 자료가 공지에 함께 들어갑니다</span></span>
        <div class="stack" id="nt-mats" style="gap:6px;margin-top:4px"></div>
        <p class="tiny muted" id="nt-mats-note" style="margin:6px 0 0"></p>
      </div>
      <div class="spread wrap" style="margin-top:2px">
        <label class="checkline"><input type="checkbox" id="nt-pinned"><span>📌 상단 고정</span></label>
        <div class="row">
          <button type="button" class="btn ghost hide" id="nt-cancel">수정 취소</button>
          <button type="button" class="btn primary" id="nt-save">공지 올리기</button>
        </div>
      </div>
    </div>`;

  const fTitle = $('#nt-title');
  const fBody = $('#nt-body');  const fPin = $('#nt-pinned');
  const fDate = $('#nt-date');
  const fRound = $('#nt-round');
  const fileInput = $('#nt-files');
  const btnSave = $('#nt-save');
  const btnCancel = $('#nt-cancel');
  const formCard = $('#nt-form-card');
  const formToggle = $('#nt-form-toggle');
  /* 새 공지 쓰기 폼은 기본 접힘 — 공지를 먼저 보여 주고, 누르면 펼칩니다 (v125) */
  const setFormOpen = (open) => {
    if (!formCard) return;
    formCard.classList.toggle('hide', !open);
    if (formToggle) {
      formToggle.textContent = open ? '접기' : '＋ 새 공지 쓰기';
      formToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  };
  if (formToggle) formToggle.addEventListener('click', () => {
    const open = formCard.classList.contains('hide');
    setFormOpen(open);
    if (open) {
      try { formCard.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* 무시 */ }
      setTimeout(() => { try { fTitle.focus(); } catch (e) { /* 무시 */ } }, 60);
    }
  });

  /* 회차 날짜 — 지난 회차 공지(가장 늦은 모임 날짜)를 보고 '다음 회차'를 짐작해
     한 번에 채워 넣는 칩을 마련합니다. (격주 화요일이면 +14일)
     ※ 날짜를 미리 채워 두지는 않습니다 — 일반 공지를 쓰다 회차 공지가 되는 일이 없게. */
  const drawDateHelp = () => {
    const hint = $('#nt-date-hint');
    const chips = $('#nt-round-chips');
    if (!hint || !chips) return;
    const dated = notices.filter((n) => noticeEventDate(n))
      .sort((a, b) => noticeEventDate(a).localeCompare(noticeEventDate(b)));
    const last = dated.length ? dated[dated.length - 1] : null;
    const lastD = last ? noticeEventDate(last) : '';
    const lastR = last ? (Number(last.round_no) > 0 ? Number(last.round_no) : dated.length) : 0;
    const nextD = lastD ? addDaysISO(lastD, 14) : '';
    const nextR = lastR ? lastR + 1 : 1;
    const picked = String(fDate.value || '').slice(0, 10);
    hint.innerHTML = picked
      ? `📅 <b>${esc(fmtEventDate(picked, true))}</b> — 이 날짜까지 이 공지가 맨 위에 뜨고, 다음 날부터 다음 회차 공지로 바뀝니다. 날짜를 비우면 일반 공지가 돼요.`
      : (lastD
        ? `지난 회차는 <b>${esc(fmtEventDate(lastD, true))}${lastR ? ` · ${lastR}회차` : ''}</b>예요. 날짜를 넣지 않으면 일반 공지로 올라가요.`
        : '날짜를 비우면 일반 공지로 올라가고, 날짜를 넣으면 그 회차 공지가 맨 위에 떠요.');
    let html = '';
    if (!picked && nextD) html += `<button type="button" class="chip" data-next-round="${nextD}|${nextR}">📅 다음 회차로 넣기 · 2주 뒤 ${esc(fmtEventDate(nextD, true))}${nextR ? ` · ${nextR}회차` : ''}</button>`;
    if (picked) html += `<button type="button" class="chip" data-clear-date="1">날짜 비우기</button>`;
    chips.innerHTML = html;
    $$('[data-next-round]', chips).forEach((b) => b.addEventListener('click', () => {
      const [d, r] = String(b.dataset.nextRound || '').split('|');
      fDate.value = d;
      if (!String(fRound.value || '').trim()) fRound.value = r || '';
      drawDateHelp();
    }));
    $$('[data-clear-date]', chips).forEach((b) => b.addEventListener('click', () => {
      fDate.value = ''; fRound.value = ''; drawDateHelp();
    }));
  };
  fDate.addEventListener('change', () => {
    if (!fDate.value) fRound.value = '';
    drawDateHelp();
    drawMats();
  });
  fRound.addEventListener('input', () => drawMats());

  /* ============================================================
     🗂️ 회차 기본 자료 — 체크한 것만 공지에 들어갑니다
     ------------------------------------------------------------
     고여세 반에 단계(새싹 가 등)가 정해져 있고 회차가 있으면
     그 회차의 명심보감·논어 카드 / 모임일정·도서목록 PDF 를
     기본으로 **체크해서 보여 줍니다**. 체크를 풀면 그 자료만 빠집니다.
     ============================================================ */
  const matRoundNow = () => {
    const n = Number(String(fRound.value || '').trim());
    return n > 0 ? n : 0;
  };
  const matFields = () => {
    const norm = (u) => String(u || '').split('?')[0];
    const cardUrls = savedImgs.filter((u) => String(u).indexOf(`${GOY_MAT_PREFIX}img/myeongsim/`) >= 0).map(norm);
    return { cardUrls };
  };
  const drawMats = () => {
    const field = $('#nt-mats-field');
    const box = $('#nt-mats');
    const note = $('#nt-mats-note');
    if (!field || !box || !note) return;
    if (!matStage) { field.classList.add('hide'); return; }
    field.classList.remove('hide');
    const round = matRoundNow();
    const mats = goyRoundMats(matStage, round);
    if (!round) {
      box.innerHTML = '<p class="tiny muted" style="margin:0">회차(또는 모임 날짜)를 넣으면 그 회차의 기본 자료가 여기 나오고, 체크하면 공지에 함께 들어갑니다.</p>';
      note.textContent = '';
      return;
    }
    if (!mats) {
      box.innerHTML = `<p class="tiny muted" style="margin:0">${esc(matStage)} ${round}회차에 연결된 기본 자료가 아직 없어요.</p>`;
      note.textContent = '';
      return;
    }
    /* 수정 중인 공지에 이미 들어 있던 자료는 그대로 체크된 상태로 */
    const { cardUrls } = matFields();
    if (!matPick.touched) {
      const hasAny = cardUrls.length;
      matPick.card = hasAny ? true : !!mats.card;
      matPick.pdf = hasAny ? !!(parseNoticeBody(editing ? editing.body : '').mat || {}).pdf : !!mats.pdf;
    }
    const row = (key, m, badge) => m ? `<label class="mats-row">
        <input type="checkbox" data-mat="${key}" ${matPick[key] ? 'checked' : ''}>
        <img src="${esc(m.url)}" alt="" loading="lazy">
        <span class="mats-t">${badge ? `<b>${esc(badge)}</b> ` : ''}${esc(m.label)}</span>
      </label>` : '';
    box.innerHTML = [
      row('card', mats.card, '🗂️'),
      mats.pdf ? `<label class="mats-row mats-pdf">
        <input type="checkbox" data-mat="pdf" ${matPick.pdf ? 'checked' : ''}>
        <span class="mats-ico">📄</span>
        <span class="mats-t">${esc(mats.pdf.label)} PDF</span>
      </label>` : '',
    ].filter(Boolean).join('');
    note.textContent = matPick.card || matPick.pdf
      ? '체크한 자료가 이 공지에 함께 보여요. 빼고 싶으면 체크를 풀어 주세요.'
      : '자료를 모두 뺐어요. 글과 사진만 보입니다.';
    $$('[data-mat]', box).forEach((b) => b.addEventListener('change', () => {
      matPick.touched = true;
      matPick[b.dataset.mat] = !!b.checked;
      drawMats();
    }));
  };
  /* 저장할 때 — 체크한 자료를 본문(사진 줄 + [[자료]] 줄)에 합칩니다. */
  const matSaveParts = () => {
    const round = matRoundNow();
    const mats = goyRoundMats(matStage, round);
    const rest = savedImgs.filter((u) => !isGoyMatImage(u));
    const picked = rest.slice();
    if (mats && matPick.card && mats.card) picked.push(mats.card.url);
    const mat = (mats && matPick.pdf && mats.pdf) ? { pdf: { url: mats.pdf.url, label: mats.pdf.label } } : null;
    return { images: picked, mat };
  };

  /* 사진 고르기 — 삼성 인터넷에서는 여러 장(multiple)을 뺍니다. 한 장씩 골라도 차례로 쌓입니다. */
  const multiOK = multiFilePickAllowed();
  if (multiOK) fileInput.setAttribute('multiple', '');
  else fileInput.removeAttribute('multiple');
  const pickHelp = multiOK
    ? '글 없이 사진만 올려도 돼요. 한 장에 20MB까지, 10장까지.'
    : '사진은 한 장씩 골라요. 여러 번 누르면 여러 장 붙어요. (한 장 20MB, 10장까지)';

  const clearBlobs = () => {
    blobUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) {} });
    blobUrls = [];
  };

  const drawThumbs = () => {
    const box = $('#nt-thumbs');
    clearBlobs();
    const items = [];
    /* 회차 기본 자료(명심보감 카드)는 위 🗂️ 칸에서 체크로 다룹니다 —
       여기 첨부 사진 목록에는 넣지 않아 두 번 보이지 않게 합니다. */
    savedImgs.filter((u) => !isGoyMatImage(u)).forEach((u, i) => items.push({ key: `s${savedImgs.indexOf(u)}`, url: u, saved: true, _i: i }));
    newFiles.forEach((f, i) => {
      const u = URL.createObjectURL(f);
      blobUrls.push(u);
      items.push({ key: `n${i}`, url: u, saved: false });
    });
    box.classList.toggle('hide', !items.length);
    box.innerHTML = items.map((it) => `
      <div class="notice-thumb${it.saved ? ' saved' : ''}">
        <img src="${esc(it.url)}" alt="첨부한 사진">
        <button type="button" class="notice-thumb-x" data-rm="${it.key}" title="이 사진 빼기" aria-label="이 사진 빼기">×</button>
      </div>`).join('');
    $$('[data-rm]', box).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.rm || '';
      const idx = Number(k.slice(1));
      if (k[0] === 's') savedImgs.splice(idx, 1);
      else newFiles.splice(idx, 1);
      drawThumbs();
    }));
    const note = $('#nt-file-note');
    if (note) note.textContent = items.length
      ? `사진 ${items.length}장이 붙어 있어요. × 를 누르면 뺄 수 있어요.`
      : pickHelp;
  };

  const resetForm = () => {
    editing = null;
    savedImgs = [];
    newFiles = [];
    fTitle.value = '';
    fBody.value = '';
    fPin.checked = false;
    fDate.value = '';
    fRound.value = '';
    matPick = { card: false, pdf: false, touched: false };
    fileInput.value = '';
    $('#nt-form-title').textContent = '새 공지 쓰기';
    $('#nt-editing').textContent = '';
    btnSave.textContent = '공지 올리기';
    btnCancel.classList.add('hide');
    setFormOpen(false);
    drawThumbs();
    drawDateHelp();
    drawMats();
  };

  let olderOpen = false;  // ‘이전 공지 더 보기’ 펼침 상태 — 기본은 접힘(마지막 공지 1건만)

  const noticeCardHTML = (n) => {
    const edited = n.updated_at && n.created_at && String(n.updated_at) !== String(n.created_at);
    const d = noticeEventDate(n);
    return `<div class="wcard notice-card${n._state === 'current' ? ' is-current' : ''}">
      <div class="who">
        ${n._state === 'current' ? '<span class="tag gold">📢 지금 맨 위에 뜨는 공지</span>' : ''}
        ${n._state === 'upcoming' ? '<span class="tag green">🕓 다가오는 회차</span>' : ''}
        ${n._state === 'past' ? '<span class="tag">지난 회차</span>' : ''}
        ${d ? `<span class="tag date">📅 ${esc(fmtEventDate(d, true))}${n._round ? ` · ${n._round}회차` : ''}</span>` : ''}
        ${n.pinned ? '<span class="tag gold">📌 고정</span>' : ''}
        <span class="grow"></span>
        <button type="button" class="btn sm gold" data-share="${esc(n.id)}">📤 공유</button>
        <button type="button" class="btn sm ghost" data-edit="${n.id}">수정</button>
        <button type="button" class="btn sm ghost danger" data-del="${n.id}">삭제</button>
      </div>
      ${(n.title || '').trim() ? `<div class="notice-title">${esc(n.title)}</div>` : ''}
      <div class="body">${noticeBodyHTML(n.body)}</div>
      <div class="tiny muted" style="margin-top:8px">${fmtNoticeWhen(n.created_at)}에 올림${edited ? ` · ${fmtNoticeWhen(n.updated_at)} 수정` : ''}</div>
    </div>`;
  };

  const drawList = () => {
    const box = $('#nt-list');
    $('#nt-count').textContent = String(notices.length);
    const rows = arrangeNotices(notices);
    /* 지금 학부모·아이 화면에 무엇이 맨 위에 뜨는지 한 줄로 알려 줍니다. */
    const nowEl = $('#nt-now');
    if (nowEl) {
      const cur = rows.find((r) => r._state === 'current');
      const pin = rows.find((r) => r.pinned);
      if (pin && (!cur || String(pin.id) !== String(cur.id))) {
        nowEl.innerHTML = `아이·학부모 화면에는 📌 고정한 공지가 계속 맨 위에 보입니다.${cur ? ` (그 아래에 이번 회차 공지가 함께 보여요)` : ''}`;
      } else if (cur) {
        nowEl.innerHTML = `지금 아이·학부모 화면 맨 위에는 <b>${cur._round ? cur._round + '회차 ' : ''}${esc(fmtEventDate(noticeEventDate(cur), true))}</b> 공지가 뜸니다. 모임 날짜가 지나면 다음 회차로 저절로 바뀝니다.`;
      } else if (rows.length) {
        nowEl.innerHTML = '날짜를 넣은 회차 공지가 아직 없어서, 마지막에 쓴 공지가 맨 위에 뜸니다.';
      } else {
        nowEl.innerHTML = '';
      }
    }
    if (!rows.length) {
      box.innerHTML = `<div class="card empty"><span class="ico">📢</span>아직 올린 공지가 없어요.<br><span class="tiny">아래 <b>＋ 새 공지 쓰기</b>를 눌러 첫 공지를 써 보세요.</span></div>`;
      return;
    }
    /* 맨 위에 뜨는 공지 1건만 펼쳐 보이고, 나머지는 ‘나머지 공지 더 보기’로 접어 둡니다. */
    const older = rows.slice(1);
    box.innerHTML = noticeCardHTML(rows[0]) + (older.length ? `
      <div class="stack hide" id="nt-older" style="gap:10px">${older.map(noticeCardHTML).join('')}</div>
      <div><button type="button" class="btn sm ghost notice-all-btn" id="nt-older-toggle"></button></div>` : '');
    bindNoticeImages(box);

    $$('[data-share]', box).forEach((b) => b.addEventListener('click', () => {
      const n = rows.find((x) => String(x.id) === b.dataset.share) || notices.find((x) => String(x.id) === b.dataset.share);
      if (n) openNoticeShare(n, cls);
    }));

    const olderBox = $('#nt-older', box);
    const olderBtn = $('#nt-older-toggle', box);
    if (olderBox && olderBtn) {
      const paint = () => {
        olderBox.classList.toggle('hide', !olderOpen);
        olderBtn.textContent = olderOpen ? '나머지 공지 접기' : `나머지 공지 ${older.length}건 더 보기`;
      };
      olderBtn.addEventListener('click', () => { olderOpen = !olderOpen; paint(); });
      paint();
    }

    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => {
      const n = notices.find((x) => String(x.id) === b.dataset.edit);
      if (!n) return;
      const parsed = parseNoticeBody(n.body);
      editing = n;
      /* 삭제한 옛 회차별 도서안내(round9) 사진 줄은 수정하면 함께 빠집니다 */
      savedImgs = parsed.images.filter((u) => !isRetiredRoundBook(u));
      newFiles = [];
      matPick = { card: false, pdf: false, touched: false };
      fileInput.value = '';
      fTitle.value = n.title || '';
      fBody.value = parsed.text;
      fPin.checked = !!n.pinned;
      fDate.value = noticeEventDate(n);
      fRound.value = Number(n.round_no) > 0 ? String(n.round_no) : '';
      drawDateHelp();
      drawMats();
      $('#nt-form-title').textContent = '공지 수정';
      $('#nt-editing').textContent = `${fmtNoticeWhen(n.created_at)}에 올린 공지`;
      btnSave.textContent = '수정 저장';
      btnCancel.classList.remove('hide');
      setFormOpen(true);
      drawThumbs();
      $('.notice-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
      fBody.focus();
    }));

    $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
      const n = notices.find((x) => String(x.id) === b.dataset.del);
      if (!n) return;
      const t = parseNoticeBody(n.body).text;
      if (!(await modalConfirm('이 공지를 지울까요?', `${(n.title || '').trim() ? n.title + '\n' : ''}${t.slice(0, 60)}\n\n아이들 화면에서도 바로 사라집니다.`, '지우기', true))) return;
      busy(b, true);
      try {
        await rpc('teacher_notice_delete', targs({ p_notice_id: n.id }));
        notices = notices.filter((x) => x.id !== n.id);
        if (editing && editing.id === n.id) resetForm();
        drawList();
        toast('공지를 지웠어요');
      } catch (err) {
        toast(err.message, 'err');
        busy(b, false);
      }
    }));
  };

  btnCancel.addEventListener('click', resetForm);

  /* '이미지 고르기'는 input 을 가리키는 label(for) — 손가락으로 누르면 브라우저가 직접
     파일 고르기 창을 엽니다. (예전에는 display:none 인 input 에 .click() 을 불렀는데,
     안드로이드 웹뷰·일부 브라우저에서 그 방식이 파일 창을 안 여는 경우가 있었습니다) */
  $('#nt-pick').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener('change', () => {
    const picked = Array.from(fileInput.files || []);
    for (const f of picked) {
      if (!/^image\//.test(f.type || '')) { toast(`${f.name} — 사진 파일이 아니에요.`, 'err'); continue; }
      if (f.size > 20 * 1024 * 1024) { toast(`${f.name} — 20MB가 넘어요.`, 'err'); continue; }
      if (savedImgs.length + newFiles.length >= 10) { toast('사진은 한 공지에 10장까지 붙일 수 있어요.', 'err'); break; }
      newFiles.push(f);
    }
    fileInput.value = '';
    drawThumbs();
  });

  btnSave.addEventListener('click', async () => {
    const title = fTitle.value.trim();
    const text = fBody.value.trim();
    const matParts = matSaveParts();
    if (!text && !matParts.images.length && !newFiles.length && !matParts.mat) {
      toast('공지 내용이나 사진을 넣어 주세요.', 'err');
      fBody.focus();
      return;
    }
    const wasEditing = !!editing;
    busy(btnSave, true);
    try {
      const urls = matParts.images.slice();
      for (let i = 0; i < newFiles.length; i++) {
        const f = newFiles[i];
        if (newFiles.length > 1) btnSave.textContent = `사진 올리는 중 ${i + 1}/${newFiles.length}`;
        /* 한글 파일명(사기꾼클럽.png)이 그대로 key에 들어가 `Invalid key`가 나던 문제 —
           key는 ASCII 안전 이름만 쓰고, 원래 이름은 화면(사진 목록)에서만 씁니다. */
        const safe = safeStorageName(f.name, { type: f.type, fallback: 'photo' });
        const path = `notices/${cls.id}/${safe}`;
        const { error } = await sb.storage.from('materials').upload(path, f, { upsert: false, contentType: f.type || undefined });
        if (error) throw new Error('사진 올리기에 실패했어요: ' + error.message);
        const { data } = sb.storage.from('materials').getPublicUrl(path);
        urls.push(data.publicUrl);
      }
      const saved = await rpc('teacher_notice_save', targs({
        p_class_id: cls.id,
        p_notice_id: editing ? editing.id : null,
        p_title: title,
        p_body: composeNoticeBody(text, urls, matParts.mat),
        p_pinned: !!fPin.checked,
        p_event_date: String(fDate.value || '').slice(0, 10) || null,
        p_round_no: String(fRound.value || '').trim() ? Number(fRound.value) : null,
      }));
      notices = notices.filter((x) => x.id !== saved.id).concat([saved]);
      notices.sort((a, b) => (b.pinned - a.pinned) || String(b.created_at).localeCompare(String(a.created_at)));
      resetForm();
      drawList();
      drawDateHelp();
      toast(wasEditing ? '공지를 고쳤어요' : '공지를 올렸어요');
    } catch (err) { toast(err.message || String(err), 'err'); }
    btnSave.disabled = false;
    btnSave.textContent = editing ? '수정 저장' : '공지 올리기';
  });

  drawList();
  drawThumbs();
  drawDateHelp();
  drawMats();
  bindGoyMatCard(body, matStage);
}

/* ============================================================
   📝 반별 교사 수업일지 (2026-12-15 지영님 요청 · 2026-12-27 v137 공동 작성)
   대표 담당과 공동 교사가 함께 쓰고 보는 메모장입니다. 학생 화면에는 탭 자체가 없고,
   서버 teacher_journal_* 도 이 반의 대표·공동 교사·운영진인지 확인합니다(is_class_teacher).
   누가 남긴 일지인지 보이도록 작성자 이름(author_name)을 함께 보여 줍니다.
   ============================================================ */
const JOURNAL_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
/* 수업일지 날짜 — '2026.12.15 (화)' */
function fmtJournalDay(d) {
  const s = String(d || '').slice(0, 10);
  const [y, m, dd] = s.split('-');
  if (!y || !m || !dd) return s;
  const t = new Date(`${y}-${m}-${dd}T00:00:00`);
  const w = isNaN(t.getTime()) ? '' : JOURNAL_WEEKDAYS[t.getDay()];
  return `${y}.${Number(m)}.${Number(dd)}${w ? ` (${w})` : ''}`;
}

async function classJournals(body, cls) {
  body.innerHTML = '<div class="empty">불러오는 중…</div>';
  let journals = [];
  let books = [];
  try {
    const [js, bs] = await Promise.all([
      rpc('teacher_journal_list', targs({ p_class_id: cls.id })),
      rpc('class_books_list', targs({ p_class_id: cls.id })).catch(() => []),
    ]);
    journals = js || [];
    books = (bs || []).filter((b) => b && String(b.title || '').trim());
  } catch (e) {
    body.innerHTML = `<div class="card empty"><span class="ico">😥</span>${esc(e.message)}</div>`;
    return;
  }
  let editing = null;   // 수정 중인 수업일지(없으면 새로 쓰기)

  /* 불러오는 사이 다른 탭으로 옮겨 갔으면 그리지 않습니다. */
  if (!body.isConnected) return;

  const bookOpts = books.map((b) => {
    const val = b.book_id ? `id:${b.book_id}` : `title:${b.title}`;
    const when = b.read_on ? ` · ${fmtDate(b.read_on)}` : '';
    return `<option value="${esc(val)}">${esc(b.title)}${esc(when)}</option>`;
  }).join('');

  body.innerHTML = `
    <div class="card journal-form">
      <div class="spread" style="margin-bottom:2px">
        <h3 id="jd-form-title">새 수업일지</h3>
        <span class="tiny muted" id="jd-editing"></span>
      </div>
      <p class="small muted" style="margin:4px 0 12px">🔒 이 반 담당 선생님(공동 교사 포함)만 보는 기록이에요. 함께 쓰고 고칠 수 있고, 아이들 화면에는 보이지 않으며 백업 파일에도 함께 담깁니다.</p>
      <div class="formline">
        <label class="field"><span>수업 날짜</span>
          <input type="date" id="jd-date" value="${todayISO()}"></label>
        <label class="field"><span>수업 도서 (선택)</span>
          <select id="jd-book">
            <option value="">도서 미지정</option>
            ${bookOpts}
          </select></label>
      </div>
      <label class="field"><span>제목 (선택)</span>
        <input id="jd-title" type="text" maxlength="80" autocomplete="off" placeholder="예: 《어린왕자》 3~5장 — 질문이 많았던 날"></label>
      <label class="field"><span>수업일지 · 메모</span>
        <textarea id="jd-body" style="min-height:190px" placeholder="오늘 읽은 부분, 아이들이 던진 질문, 다음 시간에 이어갈 것, 준비물…&#10;수업 중에도 편하게 적어 두세요."></textarea></label>
      <div class="row" style="justify-content:flex-end">
        <button type="button" class="btn ghost hide" id="jd-cancel">수정 취소</button>
        <button type="button" class="btn primary" id="jd-save">저장</button>
      </div>
    </div>

    <div class="spread" style="margin:22px 0 10px">
      <h2>지난 수업일지</h2>
      <span class="small muted" id="jd-count">${journals.length}편</span>
    </div>
    <p class="small muted" style="margin:-4px 0 10px">최근 수업 날짜가 위로 옵니다. 언제든 <b>수정</b>·<b>삭제</b>할 수 있어요.</p>
    <div class="journal-tools">
      <div class="searchbox"><input id="jd-q" type="text" autocomplete="off" placeholder="제목·내용·책으로 찾기"></div>
      <select id="jd-filter-book" class="journal-bookfilter"><option value="">책 전체</option></select>
    </div>
    <div class="stack" id="jd-list"></div>`;

  const fDate = $('#jd-date');
  const fBook = $('#jd-book');
  const fTitle = $('#jd-title');
  const fBody = $('#jd-body');
  const btnSave = $('#jd-save');
  const btnCancel = $('#jd-cancel');

  const resetForm = () => {
    editing = null;
    fDate.value = todayISO();
    fBook.value = '';
    fTitle.value = '';
    fBody.value = '';
    $('#jd-form-title').textContent = '새 수업일지';
    $('#jd-editing').textContent = '';
    btnSave.textContent = '저장';
    btnCancel.classList.add('hide');
  };

  /* 책 전체 필터 — 지금 적힌 수업일지에 나온 책만 고를 수 있게 */
  const drawBookFilter = () => {
    const sel = $('#jd-filter-book');
    const cur = sel.value;
    const titles = Array.from(new Set(journals.map((j) => String(j.book_title || '').trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'ko'));
    sel.innerHTML = `<option value="">책 전체</option>`
      + titles.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    sel.value = titles.includes(cur) ? cur : '';
  };

  const drawList = () => {
    const box = $('#jd-list');
    const q = $('#jd-q').value.trim().toLowerCase();
    const bookF = $('#jd-filter-book').value;
    const shown = journals.filter((j) => {
      if (bookF && String(j.book_title || '').trim() !== bookF) return false;
      if (!q) return true;
      const hay = [j.title, j.content, j.book_title].map((x) => String(x || '').toLowerCase()).join(' ');
      return hay.includes(q);
    });
    $('#jd-count').textContent = shown.length === journals.length
      ? `${journals.length}편`
      : `찾은 ${shown.length}편 / 전체 ${journals.length}편`;
    if (!journals.length) {
      box.innerHTML = `<div class="card empty"><span class="ico">📝</span>아직 쓴 수업일지가 없어요.<br><span class="tiny">위에서 첫 수업일지를 적어 보세요. 이 기록은 이 반 선생님(공동 교사 포함)만 볼 수 있어요.</span></div>`;
      return;
    }
    if (!shown.length) {
      box.innerHTML = `<div class="card empty"><span class="ico">🔍</span>찾는 수업일지가 없어요.<br><span class="tiny">다른 낱말로 찾아보거나 검색을 지워 보세요.</span></div>`;
      return;
    }
    box.innerHTML = shown.map((j) => {
      const edited = j.updated_at && j.created_at && String(j.updated_at) !== String(j.created_at);
      return `<div class="wcard journal-card">
        <div class="who">
          <span class="journal-day">${esc(fmtJournalDay(j.lesson_date))}</span>
          ${String(j.author_name || '').trim() ? `<span class="tag ${j.mine ? 'navy' : 'gold'}">✍️ ${esc(j.author_name)}${j.mine ? ' (나)' : ''}</span>` : ''}
          ${String(j.book_title || '').trim() ? `<span class="tag navy">📖 ${esc(j.book_title)}</span>` : ''}
          ${edited ? `<span class="tiny muted">· 고침 ${esc(fmtNoticeWhen(j.updated_at))}</span>` : ''}
          <span class="grow"></span>
          <button type="button" class="btn sm ghost" data-edit="${esc(j.id)}">수정</button>
          <button type="button" class="btn sm ghost danger" data-del="${esc(j.id)}">삭제</button>
        </div>
        ${String(j.title || '').trim() ? `<div class="journal-title">${esc(j.title)}</div>` : ''}
        <div class="body">${esc(j.content)}</div>
      </div>`;
    }).join('');

    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => {
      const j = journals.find((x) => String(x.id) === b.dataset.edit);
      if (!j) return;
      editing = j;
      fDate.value = String(j.lesson_date || '').slice(0, 10) || todayISO();
      const match = Array.from(fBook.options).find((o) => {
        const v = o.value || '';
        if (v.startsWith('id:')) return j.book_id && v.slice(3) === String(j.book_id);
        if (v.startsWith('title:')) return !j.book_id && v.slice(6) === String(j.book_title || '');
        return false;
      });
      fBook.value = match ? match.value : '';
      fTitle.value = j.title || '';
      fBody.value = j.content || '';
      $('#jd-form-title').textContent = '수업일지 수정';
      $('#jd-editing').textContent = `${fmtJournalDay(j.lesson_date)}에 쓴 일지${String(j.author_name || '').trim() ? ` · ${j.author_name} 선생님` : ''}`;
      btnSave.textContent = '수정 저장';
      btnCancel.classList.remove('hide');
      $('.journal-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
      fBody.focus();
    }));

    $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
      const j = journals.find((x) => String(x.id) === b.dataset.del);
      if (!j) return;
      const head = `${fmtJournalDay(j.lesson_date)}${String(j.book_title || '').trim() ? ` · ${j.book_title}` : ''}`;
      const prev = String(j.content || '').trim().slice(0, 60);
      if (!(await modalConfirm('이 수업일지를 지울까요?', `${head}${String(j.title || '').trim() ? `\n${j.title}` : ''}${prev ? `\n${prev}…` : ''}\n\n지운 일지는 되돌릴 수 없어요.`, '지우기', true))) return;
      busy(b, true);
      try {
        await rpc('teacher_journal_delete', targs({ p_journal_id: j.id }));
        journals = journals.filter((x) => x.id !== j.id);
        if (editing && editing.id === j.id) resetForm();
        drawBookFilter();
        drawList();
        toast('수업일지를 지웠어요');
      } catch (err) {
        toast(err.message, 'err');
        busy(b, false);
      }
    }));
  };

  btnCancel.addEventListener('click', resetForm);
  $('#jd-q').addEventListener('input', drawList);
  $('#jd-filter-book').addEventListener('change', drawList);

  btnSave.addEventListener('click', async () => {
    const title = fTitle.value.trim();
    const content = fBody.value.trim();
    if (!title && !content) {
      toast('수업일지 내용을 적어 주세요.', 'err');
      fBody.focus();
      return;
    }
    const bv = fBook.value || '';
    const bookId = bv.startsWith('id:') ? bv.slice(3) : null;
    const bookTitle = bv.startsWith('title:') ? bv.slice(6) : '';
    const wasEditing = !!editing;
    busy(btnSave, true);
    try {
      const saved = await rpc('teacher_journal_save', targs({
        p_class_id: cls.id,
        p_journal_id: editing ? editing.id : null,
        p_lesson_date: fDate.value || todayISO(),
        p_book_id: bookId,
        p_book_title: bookTitle,
        p_title: title,
        p_content: content,
      }));
      journals = journals.filter((x) => x.id !== saved.id).concat([saved]);
      journals.sort((a, b) => String(b.lesson_date).localeCompare(String(a.lesson_date))
        || String(b.created_at).localeCompare(String(a.created_at)));
      resetForm();
      drawBookFilter();
      drawList();
      toast(wasEditing ? '수업일지를 고쳤어요' : '수업일지를 저장했어요');
    } catch (err) { toast(err.message || String(err), 'err'); }
    btnSave.disabled = false;
    btnSave.textContent = editing ? '수정 저장' : '저장';
  });

  drawBookFilter();
  drawList();
}

async function classBooks(body, cls) {
  body.innerHTML = '<div class="empty">불러오는 중…</div>';
  let list = await rpc('class_books_list', targs({ p_class_id: cls.id }));
  let catalog = [];
  try { catalog = await rpc('catalog', targs()); } catch (e) { catalog = []; }

  /* 읽은 책 추가/수정 — 목록에서 찾아 고르거나, 인터넷 서점(알라딘)에서 표지·정보까지 가져옵니다. */
  const bookModal = (b) => {
    const isNew = !b;
    const curCover = (!isNew && b.cover_url) ? b.cover_url : '';
    modal(`
      <h2 style="margin-bottom:2px">${isNew ? '읽은 책 추가' : '읽은 책 수정'}</h2>
      <p class="small muted" style="margin-bottom:10px">${isNew
        ? '이 반이 읽은 책을 목록에 넣어요. 제목을 치면 도서 목록에서 찾아 드리고, 없는 책은 인터넷 서점에서 표지까지 가져올 수 있어요.'
        : '제목·읽은 날짜·수업 일정·글쓰기 주제를 고치고, 표지가 없으면 서점에서 찾아 붙일 수 있어요.'}</p>
      <form id="bk-form" autocomplete="off">
        <label class="field"><span>책 제목</span>
          <input name="title" required autocomplete="off" value="${isNew ? '' : esc(b.title || '')}" placeholder="책 제목을 한 글자라도 치면 목록에서 찾아 드려요">
        </label>
        <div class="bk-sug hide" id="bk-sug"></div>
        <div class="row wrap" style="gap:8px;align-items:center;margin:-2px 0 10px">
          <button type="button" class="btn sm gold" id="bk-browse">📚 앱의 목록에서 찾기</button>
          <button type="button" class="btn sm ghost" id="bk-bs-open">🔍 인터넷 서점에서 표지·정보 찾기</button>
          <span class="tiny muted" id="bk-link-state"></span>
        </div>
        <div class="bk-bs hide" id="bk-bs">
          <div class="row wrap" style="gap:6px">
            <input class="grow" id="bk-bs-q" placeholder="서점에서 찾을 책 제목" autocomplete="off" style="min-width:0">
            <button type="button" class="btn sm" id="bk-bs-go">찾기</button>
          </div>
          <div class="bs-results" id="bk-bs-out"></div>
          <p class="tiny muted" style="margin:6px 0 0">알라딘 검색 결과예요. 책을 누르면 제목·지은이·출판사·표지가 채워집니다.</p>
        </div>
        <div class="bk-cover-row">
          <div class="bk-cover" id="bk-cover">${curCover ? `<img src="${esc(curCover)}" alt="">` : '<span class="ph">📕</span>'}</div>
          <div class="grow" style="min-width:0">
            <div class="row wrap" style="gap:10px">
              <label class="field" style="flex:1;min-width:110px"><span>지은이</span><input name="author" value="${isNew ? '' : esc(b.author || '')}"></label>
              <label class="field" style="flex:1;min-width:110px"><span>출판사</span><input name="publisher" value="${isNew ? '' : esc(b.publisher || '')}"></label>
            </div>
            <label class="field" style="margin-top:0"><span>표지 이미지 주소</span><input name="cover_url" value="${esc(curCover)}" placeholder="https://..."></label>
          </div>
        </div>
        <div class="row wrap" style="gap:10px">
          <label class="field" style="flex:1;min-width:140px"><span>읽은 날짜 <span class="tiny muted">(첫 수업일)</span></span>
            <input type="date" name="read_on" value="${b && b.read_on ? String(b.read_on).slice(0, 10) : ''}">
          </label>
        </div>
        <div class="card flat cb-sched-box" style="margin:2px 0 12px;background:var(--ivory-2);border:1px solid var(--line)">
          <div class="spread wrap" style="gap:6px">
            <b class="small">📅 수업 일정</b>
            <span class="tiny muted">날짜를 넣으면 수업·글쓰기 횟수가 자동으로 맞춰져요</span>
          </div>
          <div class="row wrap" style="gap:10px;margin-top:8px">
            <label class="field" style="flex:1;min-width:96px;margin:0"><span>수업 횟수</span>
              <input type="number" name="lesson_count" min="0" inputmode="numeric" value="${!isNew && b.lesson_count != null ? b.lesson_count : ''}" placeholder="0"></label>
            <label class="field" style="flex:1;min-width:96px;margin:0"><span>글쓰기 횟수</span>
              <input type="number" name="writing_count" min="0" inputmode="numeric" value="${!isNew && b.writing_count != null ? b.writing_count : ''}" placeholder="0"></label>
          </div>
          <div id="cb-sched-list" class="cb-slist"></div>
          <div class="row wrap" style="gap:6px;margin-top:6px">
            <button type="button" class="btn sm ghost" id="cb-sched-add">＋ 수업 날짜 추가</button>
            <span class="tiny muted" style="align-self:center">달만 알면 <b>월만</b>으로 넣어도 돼요</span>
          </div>
        </div>
        <label class="field"><span>글쓰기 주제 (선택)</span>
          <textarea name="topic" style="min-height:80px" placeholder="이 책으로 낸 글쓰기 주제">${isNew ? '' : esc(b.writing_topic || '')}</textarea>
        </label>
        <div class="row" style="justify-content:flex-end;margin-top:10px">
          <button type="button" class="btn ghost" data-close>취소</button>
          <button type="submit" class="btn primary">${isNew ? '추가' : '저장'}</button>
        </div>
      </form>`, {
      onMount(wrap, close) {
        const f = $('#bk-form', wrap);
        const titleEl = f.title;
        const sug = $('#bk-sug', wrap);
        const bs = $('#bk-bs', wrap);
        const bsOut = $('#bk-bs-out', wrap);
        const linkEl = $('#bk-link-state', wrap);
        // bookId: 이 반 책에 연결된 도서 목록 책 / picked: 서점에서 고른 책 정보
        const state = { bookId: (!isNew && b.book_id) ? b.book_id : null, picked: null };
        const norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();

        const setCover = (url) => {
          f.cover_url.value = url || '';
          $('#bk-cover', wrap).innerHTML = url
            ? `<img src="${esc(url)}" alt="">`
            : '<span class="ph">📕</span>';
        };
        const fillFrom = (o) => {
          if (o.title != null) titleEl.value = o.title;
          if (o.author != null) f.author.value = o.author || '';
          if (o.publisher != null) f.publisher.value = o.publisher || '';
          if (o.cover != null) setCover(o.cover);
        };
        const markLink = () => {
          if (state.bookId) {
            const c = catalog.find((x) => String(x.id) === String(state.bookId));
            linkEl.textContent = (c && c.cover_url) ? '✅ 도서 목록의 책 · 표지 있음' : '✅ 도서 목록의 책';
          } else if (state.picked) {
            linkEl.textContent = '저장하면 내 목록(목록외도서)에 이 책도 함께 넣어요';
          } else {
            linkEl.textContent = '';
          }
        };

        /* 제목을 칠 때만 도서 목록에서 찾아 추천 */
        const drawSug = () => {
          const q = titleEl.value.trim();
          if (!q) { sug.classList.add('hide'); sug.innerHTML = ''; return; }
          const nq = norm(q);
          const hits = catalog
            .filter((c) => norm(c.title).includes(nq))
            .sort((a, b2) => {
              const A = norm(a.title).startsWith(nq) ? 0 : 1;
              const B = norm(b2.title).startsWith(nq) ? 0 : 1;
              if (A !== B) return A - B;
              const d = norm(a.title).length - norm(b2.title).length;
              if (d) return d;
              return String(a.title).localeCompare(String(b2.title), 'ko');
            })
            .slice(0, 6);
          if (!hits.length) {
            sug.innerHTML = `<div class="bk-sug-empty">도서 목록에 '${esc(q)}'가 들어간 책이 없어요.<br>없는 책은 위의 <b>🔍 인터넷 서점에서 표지·정보 찾기</b>로 표지까지 가져올 수 있어요.</div>`;
            sug.classList.remove('hide');
            return;
          }
          sug.innerHTML = hits.map((c, i) => `
            <button type="button" class="bk-sug-item" data-sug="${i}">
              <span class="bs-cover">${c.cover_url ? `<img src="${esc(c.cover_url)}" alt="" loading="lazy">` : '<span class="ph">📕</span>'}</span>
              <span class="bs-info"><b>${esc(c.title)}</b>
                <span class="small muted">${esc(c.author || '지은이 미상')}${c.publisher ? ' · ' + esc(c.publisher) : ''}${c.stage ? ' · ' + esc(c.stage) : ''}</span>
              </span>
              <span class="tiny muted">${c.cover_url ? '표지 있음' : ''}</span>
            </button>`).join('');
          sug.classList.remove('hide');
          $$('[data-sug]', sug).forEach((el) => el.addEventListener('click', () => {
            const c = hits[Number(el.dataset.sug)];
            state.bookId = c.id;
            state.picked = null;
            fillFrom({ title: c.title, author: c.author, publisher: c.publisher, cover: c.cover_url || '' });
            sug.classList.add('hide');
            markLink();
            toast('도서 목록의 책을 골랐어요');
          }));
        };

        /* 앱의 다른 목록(다른 선생님 공유 포함)에서 책 고르기 */
        $('#bk-browse', wrap).addEventListener('click', () => openListBrowse({
          mode: 'pick',
          onPick(c) {
            state.bookId = c.id;
            state.picked = null;
            fillFrom({ title: c.title, author: c.author, publisher: c.publisher, cover: c.cover_url || '' });
            markLink();
            toast('도서 목록의 책을 골랐어요');
          },
        }));

        titleEl.addEventListener('input', () => {
          state.bookId = null;
          if (state.picked && titleEl.value.trim() !== state.picked.title) state.picked = null;
          markLink();
          drawSug();
        });
        titleEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') sug.classList.add('hide'); });

        /* 인터넷 서점(알라딘) 검색 */
        $('#bk-bs-open', wrap).addEventListener('click', () => {
          bs.classList.toggle('hide');
          sug.classList.add('hide');
          if (!bs.classList.contains('hide')) {
            const q = $('#bk-bs-q', wrap);
            if (!q.value.trim()) q.value = titleEl.value.trim();
            setTimeout(() => q.focus(), 40);
          }
        });

        const searchBook = async () => {
          const qEl = $('#bk-bs-q', wrap);
          const term = qEl.value.trim();
          if (!term) { qEl.focus(); return; }
          bsOut.innerHTML = '<div class="small muted" style="padding:8px 2px">서점에서 찾는 중…</div>';
          try {
            const r = await fetch('/api/book-search?q=' + encodeURIComponent(term));
            if (!r.ok) throw new Error('검색 서버 응답 ' + r.status);
            const data = await r.json();
            const found = (data && data.results) || [];
            if (!found.length) {
              bsOut.innerHTML = '<div class="small muted" style="padding:8px 2px">찾는 책이 없어요. 제목을 짧게 넣어 보세요.</div>';
              return;
            }
            bsOut.innerHTML = found.map((bk, i) => `
              <button type="button" class="bs-item" data-bspick="${i}">
                <span class="bs-cover">${bk.cover ? `<img src="${esc(bk.cover)}" alt="" loading="lazy">` : '<span class="ph">📕</span>'}</span>
                <span class="bs-info"><b>${esc(bk.title)}</b>
                  <span class="small muted">${esc(bk.author || '')}${bk.publisher ? ' · ' + esc(bk.publisher) : ''}${bk.pubdate ? ' · ' + esc(bk.pubdate) : ''}</span>
                </span>
                <span class="btn sm ghost">고르기</span>
              </button>`).join('');
            $$('[data-bspick]', bsOut).forEach((btn) => btn.addEventListener('click', () => {
              const bk = found[Number(btn.dataset.bspick)];
              state.bookId = null;
              state.picked = bk;
              fillFrom({ title: bk.title, author: bk.author, publisher: bk.publisher, cover: bk.cover || '' });
              bs.classList.add('hide');
              markLink();
              toast('서점 정보를 넣었어요');
            }));
          } catch (e) {
            bsOut.innerHTML = `<div class="small muted" style="padding:8px 2px">불러오지 못했어요: ${esc(e.message)}<br>서점 검색은 inbookclub.vercel.app 주소에서 열었을 때만 돼요.</div>`;
          }
        };
        $('#bk-bs-go', wrap).addEventListener('click', searchBook);
        $('#bk-bs-q', wrap).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); searchBook(); } });
        // 표지 주소를 직접 고치면 미리보기도 함께 바뀝니다
        f.cover_url.addEventListener('input', () => {
          const url = f.cover_url.value.trim();
          $('#bk-cover', wrap).innerHTML = url ? `<img src="${esc(url)}" alt="">` : '<span class="ph">📕</span>';
        });

        /* 📅 수업 일정 — 날짜별 수업/글쓰기, '월만'이면 YYYY-MM */
        const schedBox = $('#cb-sched-list', wrap);
        const isMonthVal = (v) => /^\d{4}-\d{2}$/.test(String(v || ''));
        let sched = cbSchedDates(!isNew ? b : null).map((e) => ({ date: e.date, kind: e.kind, m: isMonthVal(e.date) }));
        const drawSched = () => {
          if (!schedBox) return;
          schedBox.innerHTML = sched.length ? sched.map((e, i) => `
            <div class="cb-srow" data-si="${i}">
              <input type="${e.m ? 'month' : 'date'}" class="cb-sdate" value="${esc(e.date || '')}" aria-label="${e.m ? '수업 월' : '수업 날짜'}">
              <select class="cb-skind" aria-label="수업 종류">
                <option ${e.kind === '글쓰기' ? '' : 'selected'}>수업</option>
                <option ${e.kind === '글쓰기' ? 'selected' : ''}>글쓰기</option>
              </select>
              <button type="button" class="btn sm ghost cb-smonth-btn${e.m ? ' on' : ''}" title="달만 알 때 (월로 입력)">월만</button>
              <button type="button" class="btn sm ghost cb-srow-del" title="이 날짜 빼기" aria-label="이 날짜 빼기">✕</button>
            </div>`).join('')
            : '<p class="tiny muted" style="margin:6px 0 0">아직 넣은 수업 날짜가 없어요. 날짜를 넣으면 이 책의 수업 기간이 표시돼요.</p>';
        };
        const syncSchedCounts = () => {
          const valid = sched.filter((e) => /^\d{4}-\d{2}(-\d{2})?$/.test(String(e.date || '')));
          f.lesson_count.value = valid.length ? String(valid.filter((e) => e.kind !== '글쓰기').length) : '';
          f.writing_count.value = valid.length ? String(valid.filter((e) => e.kind === '글쓰기').length) : '';
          if (valid.length) {
            const first = valid.slice().sort((a, b2) => String(a.date).localeCompare(String(b2.date)))[0].date;
            f.read_on.value = first.length === 7 ? first + '-01' : first;
          }
        };
        drawSched();
        if (schedBox) {
          schedBox.addEventListener('change', (ev) => {
            const row = ev.target.closest('[data-si]');
            if (!row) return;
            const i = Number(row.dataset.si);
            if (ev.target.classList.contains('cb-sdate')) {
              sched[i].date = ev.target.value || '';
              syncSchedCounts();
            } else if (ev.target.classList.contains('cb-skind')) {
              sched[i].kind = ev.target.value === '글쓰기' ? '글쓰기' : '수업';
              syncSchedCounts();
            }
          });
          schedBox.addEventListener('click', (ev) => {
            const row = ev.target.closest('[data-si]');
            if (!row) return;
            const i = Number(row.dataset.si);
            if (ev.target.closest('.cb-srow-del')) {
              sched.splice(i, 1); drawSched(); syncSchedCounts(); return;
            }
            if (ev.target.closest('.cb-smonth-btn')) {
              const cur = String(sched[i].date || '');
              if (sched[i].m) { sched[i].m = false; if (isMonthVal(cur)) sched[i].date = cur + '-01'; }
              else { sched[i].m = true; if (/^\d{4}-\d{2}-\d{2}$/.test(cur)) sched[i].date = cur.slice(0, 7); }
              drawSched(); syncSchedCounts();
            }
          });
        }
        const addSchedBtn = $('#cb-sched-add', wrap);
        if (addSchedBtn) addSchedBtn.addEventListener('click', () => {
          sched.push({ date: '', kind: '수업', m: false });
          drawSched();
          const rows = $$('.cb-srow', schedBox);
          const last = rows[rows.length - 1];
          if (last) { const inp = $('.cb-sdate', last); if (inp) inp.focus(); }
        });

        markLink();

        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = $('button[type=submit]', f);
          const title = titleEl.value.trim();
          if (!title) { toast('책 제목을 넣어 주세요.', 'err'); return; }
          const author = f.author.value.trim();
          const publisher = f.publisher.value.trim();
          const cover = f.cover_url.value.trim();
          busy(btn, true);
          try {
            let bookId = state.bookId;
            if (!bookId && !state.picked) {
              const hit = catalog.find((c) => c.title === title);
              if (hit) bookId = hit.id;
            }
            const linked = bookId ? catalog.find((c) => String(c.id) === String(bookId)) : null;
            const linkedCover = (linked && linked.cover_url) || '';
            const makePayload = () => ({
              p_stage: '목록외도서', p_title: title,
              p_author: author, p_publisher: publisher,
              p_pages: (linked && linked.pages) ? linked.pages : null,
              p_cover_url: cover, p_link: (state.picked && state.picked.link) || '',
              p_note: '', p_genre: '',
            });
            // 개인 목록(목록외도서)이 없거나 등록이 거절되면 제목만으로 넣습니다
            const createBookSafe = async (payload) => {
              try {
                const made = await rpc('book_create', targs(payload()));
                return made && made.id;
              } catch (err2) {
                console.warn('book_create 실패', err2);
                toast('표지 연결은 건너뛰었어요 (개인 목록을 먼저 만들어 주세요)', 'err');
                return null;
              }
            };

            if (!bookId && (state.picked || cover)) {
              // 목록에 없는 책: 내 목록(목록외도서)에 함께 넣어 표지를 연결합니다
              const made = await createBookSafe(makePayload);
              if (made) { bookId = made; clearCatalogCache(); }
            } else if (linked && linked.mine && cover && cover !== linkedCover) {
              // 이미 내 목록에 있는 책: 서점 정보로 표지·지은이·출판사를 갱신
              await rpc('book_update', targs({
                p_book_id: linked.id, p_title: title,
                p_author: author, p_publisher: publisher,
                p_pages: linked.pages || null,
                p_stage: linked.stage || '목록외도서',
                p_cover_url: cover,
                p_note: linked.note || '', p_link: linked.link || '',
              }));
              clearCatalogCache();
            } else if (linked && !linked.mine && state.picked) {
              // 공용 목록의 책은 그대로 두고, 서점 정보로 내 목록에 새 책을 만들어 이 반 책에 답니다
              const made = await createBookSafe(makePayload);
              if (made) { bookId = made; clearCatalogCache(); }
            }

            /* 📅 수업 일정 — 날짜는 YYYY-MM-DD / YYYY-MM, 횟수는 화면에 있는 값 그대로 */
            const sdates = sched.map((e) => ({
              date: String(e.date || '').trim(),
              kind: e.kind === '글쓰기' ? '글쓰기' : '수업',
            })).filter((e) => /^\d{4}-\d{2}(-\d{2})?$/.test(e.date));
            const lcVal = f.lesson_count.value === '' ? null : Math.max(0, Number(f.lesson_count.value) || 0);
            const wcVal = f.writing_count.value === '' ? null : Math.max(0, Number(f.writing_count.value) || 0);
            if (isNew) {
              await rpc('teacher_book_add', targs({
                p_class_id: cls.id, p_title: title,
                p_book_id: bookId || null,
                p_read_on: f.read_on.value || null,
                p_writing_topic: f.topic.value.trim(),
                p_lesson_count: lcVal, p_writing_count: wcVal, p_session_dates: sdates,
              }));
              toast(bookId ? '책을 넣었어요 · 표지도 함께 붙였어요' : '책을 넣었어요');
            } else {
              const upd = {
                p_class_book_id: b.id, p_title: title,
                p_read_on: f.read_on.value || null,
                p_writing_topic: f.topic.value.trim(),
                p_archived: false,
                p_lesson_count: lcVal, p_writing_count: wcVal, p_session_dates: sdates,
              };
              // 표지를 새로 찾았거나 다른 책으로 바꿨을 때만 연결 칸을 보냅니다
              if (bookId && String(bookId) !== String(b.book_id || '')) upd.p_book_id = bookId;
              await rpc('teacher_book_update', targs(upd));
              toast('저장했어요');
            }
            close(); render();
          } catch (err) {
            busy(btn, false);
            toast(String(err.message || err), 'err');
          }
        });
      }
    });
  };

  body.innerHTML = `
    <div class="card tight" style="margin-bottom:14px">
      <div class="spread wrap" style="gap:8px">
        <div>
          <b>이 반의 책 <span id="rb-count">${list.length}</span>권</b>
          <span class="small muted" style="display:block">오늘 날짜에 맞춰 <b>📅 예정 · 📖 진행중</b>이 저절로 바뀌어요. 책마다 <b>✏️수정 · ▲▼ · 🗑</b></span>
        </div>
        <button class="btn sm gold" id="bk-add">＋ 책 추가</button>
      </div>
      <div class="chips" id="rb-years" style="margin:10px 0 0"></div>
      <div class="row wrap" style="gap:8px;align-items:center;margin-top:10px">
        <div class="chips" id="rb-view" style="margin:0">
          <button type="button" class="chip on" data-rbview="card">🖼 크게 보기</button>
          <button type="button" class="chip" data-rbview="list">☰ 작게 보기</button>
        </div>
        <span class="small muted" style="margin-left:auto">날짜</span>
        <div class="chips" id="rb-sort" style="margin:0">
          <button type="button" class="chip on" data-rbsort="sched">📅 수업 순</button>
          <button type="button" class="chip" data-rbsort="seq">↕ 목록 순서</button>
          <button type="button" class="chip" data-rbsort="desc">↓ 나중에 읽은 책부터</button>
          <button type="button" class="chip" data-rbsort="asc">↑ 먼저 읽은 책부터</button>
        </div>
      </div>
    </div>
    <div class="grid books" id="rb-grid"></div>
    <div id="rb-list" class="hide"></div>`;

  let years = [];
  const computeYears = () => Array.from(new Set(list.map((b) => (b.read_on ? String(b.read_on).slice(0, 4) : '')).filter(Boolean)))
    .sort((a, b) => b.localeCompare(a));
  years = computeYears();
  let year = 'all';
  /* 크게 보기(표지 카드) / 작게 보기(한 줄 목록)
     기본은 '📅 수업 순' — 진행중 → 예정(다가오는 날 가까운 순) → 지난 책(최근에 마친 순) → 날짜 미정.
     '↕ 목록 순서'는 내가 정한 순서(seq)라서 ▲▼로 옮기는 변화가 그대로 보입니다. */
  let view = 'card';
  let sortMode = 'sched';   // 'sched' | 'seq' | 'date'
  let sortDir = 'desc';

  /* 책 행을 누를 때 갈 곳 — 도서 목록의 책으로 연결돼 있으면 도서 정보로,
     연결이 없는 책(제목만 등록)은 제목으로 도서 목록에서 찾아 보고,
     그래도 없으면 그 책의 질문·글(날짜별)로 안전하게 보냅니다. */
  const nmTitle = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
  const bookLinkOf = (b) => {
    let id = b.book_id || '';
    if (!id && b.title) {
      const hit = (catalog || []).find((c) => nmTitle(c.title) === nmTitle(b.title));
      if (hit) id = hit.id;
    }
    return {
      id,
      toBook: id
        ? `#/teacher/catalog/${id}?class=${cls.id}`
        : `#/teacher/class/${cls.id}?tab=writings&bookTitle=${encodeURIComponent(b.title || '')}&group=date`,
    };
  };
  const dayOf = (b) => String(b.read_on || '').slice(0, 10);
  const sortedBooks = (arr) => arr.slice().sort((a, b) => {
    const da = dayOf(a), db = dayOf(b);
    if (!da && !db) return String(a.title || '').localeCompare(String(b.title || ''), 'ko');
    if (!da) return 1;
    if (!db) return -1;
    return sortDir === 'asc' ? da.localeCompare(db) : db.localeCompare(da);
  });
  const seqSorted = (arr) => arr.slice().sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0)
    || String(a.title || '').localeCompare(String(b.title || ''), 'ko'));

  const bindYears = (root) => {
    $$('[data-year]', root).forEach((btn) => btn.addEventListener('click', () => {
      year = btn.dataset.year;
      drawYears(); drawList();
    }));
  };
  const drawYears = () => {
    const box = $('#rb-years', body);
    if (!box) return;
    const opts = ['all'].concat(years);
    box.innerHTML = opts.map((y) => `<button type="button" class="chip ${year === y ? 'on' : ''}" data-year="${y}">${y === 'all' ? '전체' : y + '년'}</button>`).join('');
    bindYears(box);
  };

  /* 책마다 수정·순서·삭제 단추 — 크게 보기 카드 아래 / 작게 보기 줄 오른쪽 */
  const cbActsHTML = (b) => `
    <div class="rb-actions cb-acts">
      <button type="button" class="btn sm ghost" data-cb-edit="${esc(b.id)}" title="수정" aria-label="수정">✏️수정</button>
      <button type="button" class="btn sm ghost" data-cb-move="${esc(b.id)}" data-dir="-1" title="위로 옮기기" aria-label="위로 옮기기">▲</button>
      <button type="button" class="btn sm ghost" data-cb-move="${esc(b.id)}" data-dir="1" title="아래로 옮기기" aria-label="아래로 옮기기">▼</button>
      <button type="button" class="btn sm ghost" data-cb-del="${esc(b.id)}" title="삭제" aria-label="삭제" style="color:var(--rose)">🗑</button>
    </div>`;

  const drawList = () => {
    const base = year === 'all' ? list : list.filter((b) => String(b.read_on || '').slice(0, 4) === year);
    const shown = sortMode === 'sched' ? base.slice().sort(cbClassOrderCmp)
      : (sortMode === 'seq' ? seqSorted(base) : sortedBooks(base));
    const cnt = $('#rb-count', body);
    if (cnt) cnt.textContent = shown.length;
    $$('#rb-view [data-rbview]', body).forEach((x) => x.classList.toggle('on', x.dataset.rbview === view));
    $$('#rb-sort [data-rbsort]', body).forEach((x) => {
      const k = x.dataset.rbsort;
      const on = k === 'sched' ? sortMode === 'sched'
        : k === 'seq' ? sortMode === 'seq'
        : (sortMode === 'date' && sortDir === k);
      x.classList.toggle('on', on);
    });
    const grid = $('#rb-grid', body);
    const root = $('#rb-list', body);
    if (!grid || !root) return;
    grid.classList.toggle('hide', view === 'list' || !shown.length);
    root.classList.toggle('hide', view !== 'list' || !shown.length);
    if (!list.length) {
      grid.classList.add('hide');
      root.classList.remove('hide');
      root.innerHTML = `<div class="card empty"><span class="ico">📚</span>아직 이 반의 읽은 책 목록이 없어요.</div>`;
      return;
    }
    if (!shown.length) {
      grid.classList.add('hide');
      root.classList.remove('hide');
      root.innerHTML = `<div class="card empty"><span class="ico">🗓️</span>${esc(year)}년에 읽은 책이 없어요. <button type="button" class="linkbtn small" data-year="all">전체 보기</button></div>`;
      bindYears(root);
      return;
    }

    /* 크게 보기 — 표지 카드 + 수정·이동·삭제 단추 */
    grid.innerHTML = shown.map((b) => {
      const toBook = bookLinkOf(b).toBook;
      const dates = cbSchedDates(b);
      return `
        <div class="cb-wrap">
          <a class="bookcard" href="${toBook}" title="${esc(b.title)} 도서 정보">
            <div class="cover">${b.cover_url
              ? `<img src="${esc(b.cover_url)}" alt="${esc(b.title)} 표지" loading="lazy">`
              : `<span class="ph">${esc(b.title)}</span>`}</div>
            <div class="meta">
              <span class="t">${esc(b.title)}</span>
              <span class="a">${esc(b.author || '')}${b.publisher ? ' · ' + esc(b.publisher) : ''}</span>
              ${cbSchedHTML(b)}
              ${(!dates.length && b.read_on) ? `<span class="row" style="gap:4px;align-self:flex-start"><span class="tag gold">${fmtDate(b.read_on)}</span></span>` : ''}
              ${b.writing_topic ? `<span class="rb-topic" title="${esc(b.writing_topic)}">✍️ 글쓰기 주제</span>` : ''}
            </div>
          </a>
          ${cbActsHTML(b)}
        </div>`;
    }).join('');

    /* 작게 보기 — 한 줄 목록 + 수정·이동·삭제 단추 */
    root.innerHTML = `<div class="stack">${shown.map((b, i) => {
      const toBook = bookLinkOf(b).toBook;
      const dates = cbSchedDates(b);
      return `
        <div class="rb-row has-acts">
          <span class="wnum">${i + 1}</span>
          <a class="bg-cover rb-cover" href="${toBook}" title="${esc(b.title)} 도서 정보">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : `<span class="ph" style="font-size:15px">📕</span>`}</a>
          <a class="rb-main" href="${toBook}">
            <b class="rb-title">${esc(b.title)}</b>
            <span class="rb-sub">${esc(b.author || '')}${b.publisher ? ' · ' + esc(b.publisher) : ''}${b.pages ? ' · ' + b.pages + '쪽' : ''}</span>
            ${cbSchedHTML(b)}
            ${b.writing_topic ? `<span class="rb-topic" title="${esc(b.writing_topic)}">✍️ 글쓰기 주제</span>` : ''}
          </a>
          <span class="rb-date small muted">${(!dates.length && b.read_on) ? fmtDate(b.read_on) : ''}</span>
          ${cbActsHTML(b)}
        </div>`;
    }).join('')}</div>`;
    bindActs(grid); bindActs(root);
  };

  const bindActs = (root) => {
    $$('[data-cb-edit]', root).forEach((btn) => btn.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const b = list.find((x) => String(x.id) === btn.dataset.cbEdit);
      if (b) bookModal(b);
    }));
    $$('[data-cb-move]', root).forEach((btn) => btn.addEventListener('click', async (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const b = list.find((x) => String(x.id) === btn.dataset.cbMove);
      if (!b) return;
      busy(btn, true);
      try {
        const res = await rpc('teacher_book_move', targs({ p_class_book_id: b.id, p_dir: Number(btn.dataset.dir) || 1 }));
        if (res && res.moved === false) { toast('더 옮길 수 없어요', 'err'); busy(btn, false); return; }
        /* ▲▼는 '목록 순서(seq)'를 바꿉니다 — 바뀐 차례가 바로 보이게 목록 순서로 보여 줍니다 */
        if (sortMode !== 'seq') sortMode = 'seq';
        await reload();
        toast('순서를 옮겼어요');
      } catch (e) { toast(String(e.message || e), 'err'); busy(btn, false); }
    }));
    $$('[data-cb-del]', root).forEach((btn) => btn.addEventListener('click', async (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const b = list.find((x) => String(x.id) === btn.dataset.cbDel);
      if (!b) return;
      if (!(await modalConfirm(`'${b.title}' 반 책에서 삭제할까요?`, '아이들이 남긴 질문·글은 그대로 남습니다.', '삭제', true))) return;
      busy(btn, true);
      try {
        await rpc('teacher_book_delete', targs({ p_class_book_id: b.id }));
        toast('반 책에서 삭제했어요');
        await reload();
      } catch (e) { toast(String(e.message || e), 'err'); busy(btn, false); }
    }));
  };

  const reload = async () => {
    try { list = await rpc('class_books_list', targs({ p_class_id: cls.id })); } catch (e) { /* keep */ }
    years = computeYears();
    if (year !== 'all' && !years.includes(year)) year = 'all';
    drawYears(); drawList();
  };

  $$('#rb-view [data-rbview]', body).forEach((btn) => btn.addEventListener('click', () => {
    view = btn.dataset.rbview === 'list' ? 'list' : 'card';
    drawList();
  }));
  $$('#rb-sort [data-rbsort]', body).forEach((btn) => btn.addEventListener('click', () => {
    const k = btn.dataset.rbsort;
    if (k === 'sched' || k === 'seq') sortMode = k;
    else { sortMode = 'date'; sortDir = k === 'asc' ? 'asc' : 'desc'; }
    drawList();
  }));

  drawYears(); drawList();

  $('#bk-add').addEventListener('click', () => bookModal(null));
}

/* ============================================================
   👩‍🎓 고여세 학생 이력 — 시즌 참여 · 읽은 책 · 질문
   · 통합관리 시트(goyeose_sync.py)에서 옮긴 학생·시즌·도서를 봅니다.
   · 동명이인은 학부모 연락처 뒤 4자리로 구분해 보여 줍니다.
   ============================================================ */
let goySeasonsCache = null;
async function goySeasons() {
  if (goySeasonsCache) return goySeasonsCache;
  try { goySeasonsCache = (await rpc('goyeose_seasons_list', targs(), 20000)) || []; } catch (e) { goySeasonsCache = []; }
  return goySeasonsCache;
}
async function fillGoyeoseSeasonSelect(sel, current) {
  if (!sel) return;
  const list = await goySeasons();
  sel.innerHTML = `<option value="">시즌 선택 안 함</option>` + list.slice().sort((a, b) => (b.seq || 0) - (a.seq || 0))
    .map((x) => `<option value="${esc(x.season)}"${x.season === current ? ' selected' : ''}>${esc(x.season)}${x.term ? ` · ${esc(x.term)}` : ''}</option>`).join('');
  if (current) sel.value = current;
}
function goySeasonLabel(seasons, name) {
  const s = (seasons || []).find((x) => x.season === name);
  return s && s.term ? `${name} · ${s.term}` : (name || '시즌 미지정');
}
function goyNameCounts(list) {
  const n = {};
  (list || []).forEach((s) => { n[s.name] = (n[s.name] || 0) + 1; });
  return n;
}
function goyWho(s, counts) {
  const bits = [s.grade, s.region].filter(Boolean);
  let tx = bits.join(' · ');
  if (counts && counts[s.name] > 1 && s.phone_tail) tx = (tx ? tx + ' · ' : '') + s.phone_tail;
  return tx;
}
function goySeasonTag(se) {
  return `<span class="tag green">${esc(se.season || '시즌 미지정')}</span>`;
}
function goyAttendLine(e) {
  if (!e || !Number(e.total)) return '<span class="tiny muted">출석 기록 없음</span>';
  return `<span class="tiny">출석 <b>${e.present}</b>/${e.total}${e.absent ? ` · 결석 ${e.absent}` : ''}</span>`;
}

/* ============================================================
   👩‍🎓 학생 이력 한 창 — 🌿 고여세 이력 / 📖 별도 개인수업 이력
   · 고여세(통합관리 시트) 이력과 선생님의 일반 반(고여세가 아닌 반)에서의
     개인수업 기록을 한 창에서 탭으로 나눠 봅니다.
   · 고여세 이력의 책 표지를 누르면 그 책에 남긴 질문이 바로 펼쳐집니다.
   ============================================================ */

/* 책 제목 견주기 — 띄어쓰기·문장부호 차이를 없애 견줍니다 */
function goyNormTitle(t) {
  return String(t || '').toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[·.,:;'"“”‘’《》〈〉<>()\[\]\-–—_/\\~!?]+/g, '');
}
/* 이름 견주기 — 반 명단은 성을 뺀 이름('서우'), 시트는 성이 붙은 이름('박서우') */
function goyNameHit(target, names) {
  const t = String(target || '').replace(/\s+/g, '');
  if (!t) return false;
  return (names || []).some((n) => {
    const x = String(n || '').replace(/\s+/g, '');
    if (!x) return false;
    if (x === t) return true;
    return x.length >= 2 && t.length >= 2 && (x.includes(t) || t.includes(x));
  });
}
function goySortedEnrollments(d) {
  return ((d && d.enrollments) || []).slice().sort((a, b) => (b.season_seq || 0) - (a.season_seq || 0));
}

/* 질문 하나 (고여세 이력) — ro=true 이면 열람 전용 보호(복사·인쇄 제한) */
function goyQItemHtml(q, ro) {
  return `
    <div class="gq-q${ro ? ' ro-item' : ''}"${ro ? ' data-ro="1"' : ''}>
      <div class="gq-meta">
        ${goyQKindTag(q)}
        ${q.book_title ? `<span>📖 ${esc(q.book_title)}</span>` : ''}
        ${q.session_date ? `<span>${fmtDate(q.session_date)}</span>` : ''}
        ${q.page ? `<span>${esc(q.page)}</span>` : ''}
        ${q.is_research && goyQKindOf(q) !== '리딩존' ? '<span class="tag research">&lt;연구질문&gt;</span>' : ''}
        ${q.source === 'cafe' ? '<span class="tag">카페</span>' : (q.source === 'manual' ? '<span class="tag">직접 넣음</span>' : '')}
      </div>
      <div class="gq-text">${nl2br(q.content || '')}</div>
    </div>`;
}

/* 🌿 고여세 이력 — 시즌 카드 · 책 표지(누르면 질문) · 그 밖의 질문 */
function goySeasonPaneHtml(d, opt) {
  const s = d.student || {};
  const o = opt || {};
  const ro = !!o.ro;
  const enr = goySortedEnrollments(d);
  const questions = d.questions || [];
  const head = `
    ${o.asked && s.name && String(s.name).trim() !== String(o.asked).trim()
      ? `<p class="tiny muted" style="margin:0 0 6px">통합관리 시트 이름 · <b>${esc(s.name)}</b></p>` : ''}
    <div class="row wrap" style="gap:6px;margin:2px 0 12px">
      ${s.grade ? `<span class="tag navy">${esc(s.grade)}</span>` : ''}
      ${s.region ? `<span class="tag">${esc(s.region)}</span>` : ''}
      ${o.showTail && s.phone_tail ? `<span class="tag gold">연락처 ${esc(s.phone_tail)}</span>` : ''}
      <span class="tag green">참여 ${enr.length}시즌</span>
      ${s.first_season ? `<span class="tiny muted">${esc(s.first_season)} ~ ${esc(s.last_season || s.first_season)}</span>` : ''}
    </div>
    ${enr.length ? '<p class="tiny muted gh-tap" style="margin:0 0 10px">책 표지를 누르면 그 책에 남긴 질문이 펼쳐져요.</p>' : ''}`;
  if (!enr.length) {
    return head
      + '<div class="card empty" style="margin-bottom:10px">참여 기록이 없어요.</div>'
      + (questions.length ? `<div class="gh-otherq"><div class="gh-otherq-h">📝 질문 ${questions.length}개</div><div class="gq-qs">${questions.map((q) => goyQItemHtml(q, ro)).join('')}</div></div>` : '');
  }
  const seasonBlocks = enr.map((e, si) => {
    const books = e.books || [];
    const seasonQs = questions.filter((q) => String(q.season || '') === String(e.season || ''));
    const used = new Set(books.map((b) => goyNormTitle(b.title)).filter(Boolean));
    const others = seasonQs.filter((q) => !used.has(goyNormTitle(q.book_title)));
    const bookBtns = books.map((b, bi) => {
      const n = seasonQs.filter((q) => goyNormTitle(q.book_title) && goyNormTitle(q.book_title) === goyNormTitle(b.title)).length;
      return `<button type="button" class="gh-book gh-bookbtn" data-qbook="${si}:${bi}" aria-expanded="false" title="${esc(b.title)} — 이 책에 남긴 질문 보기">
        <span class="gh-cov">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : '<span class="ph">📕</span>'}</span>
        ${n ? `<span class="gh-qn">${n}</span>` : ''}
        <span class="gh-bt">${esc(b.title)}</span>
      </button>`;
    }).join('');
    return `<div class="gh-season">
      <div class="gh-season-head">
        <span class="gh-season-no">${esc(e.season || '')}</span>
        <div class="gh-season-meta">
          <b class="nw">${esc(e.class_name || '')}</b>
          <span class="tiny muted">${e.term ? `<span class="nw">${esc(e.term)}</span>` : ''}${e.teacher_name ? ` · <span class="nw">${esc(e.teacher_name)} 선생님</span>` : ''}${e.grade ? ` · <span class="nw">${esc(e.grade)}</span>` : ''}</span>
        </div>
        <div class="gh-season-right">${goyAttendLine(e)}</div>
      </div>
      ${books.length
        ? `<div class="gh-books">${bookBtns}</div>
           <div class="gh-qpanel" data-qpan="${si}" hidden></div>`
        : '<p class="tiny muted" style="margin:6px 13px 8px">이 시즌의 선정도서가 아직 없어요.</p>'}
      ${books.length && e.books_source === 'stage' ? '<p class="tiny muted gh-booksrc">이 시즌은 반별 선정도서 기록이 없어 <b>단계 공통 목록</b>으로 보여 줘요.</p>' : ''}
      ${others.length ? `<details class="gh-otherq"><summary>그 밖의 질문 ${others.length}개</summary><div class="gq-qs">${others.map((q) => goyQItemHtml(q, ro)).join('')}</div></details>` : ''}
    </div>`;
  }).join('');
  return head + `<div class="gh-timeline">${seasonBlocks}</div>`;
}

/* 책 하나를 눌렀을 때 펼쳐지는 질문 패널 */
function goyBookPanelHtml(book, seasonQs, ro) {
  const key = goyNormTitle(book.title);
  const qs = (seasonQs || []).filter((q) => key && goyNormTitle(q.book_title) === key);
  return `<div class="gh-qpanel-in">
    <div class="gh-qpanel-h">
      <b>${esc(book.title)}</b>
      <span class="tiny muted">질문 ${qs.length}개</span>
    </div>
    ${qs.length
      ? `<div class="gq-qs">${qs.map((q) => goyQItemHtml(q, ro)).join('')}</div>`
      : '<p class="tiny muted" style="margin:2px 0 4px">이 책에 등록된 질문이 아직 없어요.</p>'}}
    ${book.link ? `<a class="gh-shop" href="${esc(book.link)}" target="_blank" rel="noopener">서점 정보 보기 ↗</a>` : ''}
  </div>`;
}

function bindGoySeasonPane(pane, d, ro) {
  if (!pane) return;
  const enr = goySortedEnrollments(d);
  const questions = d.questions || [];
  $$('[data-qbook]', pane).forEach((btn) => {
    btn.addEventListener('click', () => {
      const [si, bi] = String(btn.dataset.qbook).split(':').map(Number);
      const e = enr[si];
      const book = e && (e.books || [])[bi];
      const panel = $(`[data-qpan="${si}"]`, pane);
      if (!book || !panel) return;
      const wasOn = btn.classList.contains('on');
      $$(`[data-qbook^="${si}:"]`, pane).forEach((b) => {
        b.classList.remove('on');
        b.setAttribute('aria-expanded', 'false');
      });
      if (wasOn) { panel.hidden = true; panel.innerHTML = ''; return; }
      btn.classList.add('on');
      btn.setAttribute('aria-expanded', 'true');
      const seasonQs = questions.filter((q) => String(q.season || '') === String(e.season || ''));
      panel.innerHTML = goyBookPanelHtml(book, seasonQs, ro);
      panel.hidden = false;
    });
  });
}

/* ============================================================
   📖 별도 개인수업 이력 — 고여세가 아닌 선생님의 반에서의 기록
   · 반 명단(class_roster)에서 이름이 같거나 포함되는 학생을 찾아
     그 반의 읽은 책(class_books_list)과 학생의 질문·글(student_anthology)을 모읍니다.
   ============================================================ */
const PERSONAL_HIST_TTL = 60000;
let personalClassesCache = { at: 0, list: null };
const personalHistoryCache = new Map();

async function myPersonalClasses() {
  if (personalClassesCache.list && Date.now() - personalClassesCache.at < 300000) return personalClassesCache.list;
  const all = (await rpc('class_list', targs(), 30000)) || [];
  const list = all.filter((c) => c && !c.is_goyeose);
  personalClassesCache = { at: Date.now(), list };
  return list;
}

/* names: 견줄 이름들(성 뺀 이름·시트 이름) — 같은 결과는 1분 동안 다시 안 받아 옵니다 */
async function loadPersonalHistory(names) {
  const want = Array.from(new Set((names || []).map((n) => String(n || '').replace(/\s+/g, '')).filter(Boolean)));
  if (!want.length) return [];
  const key = want.slice().sort().join('|');
  const hit = personalHistoryCache.get(key);
  if (hit && Date.now() - hit.at < PERSONAL_HIST_TTL) return hit.data;

  const classes = await myPersonalClasses();
  const probes = await Promise.all(classes.map(async (c) => {
    try {
      const roster = (await rpc('class_roster', targs({ p_class_id: c.id }), 20000)) || [];
      return { c, matched: roster.filter((r) => goyNameHit(r.name, want)) };
    } catch (e) { return { c, matched: [] }; }
  }));
  const rows = await Promise.all(probes.filter((p) => p.matched.length).map(async (p) => {
    const c = p.c;
    const nm = p.matched.map((r) => r.name);
    const started = p.matched.reduce((min, r) => (r.started_on && (!min || r.started_on < min) ? r.started_on : min), '');
    const [books, ...anth] = await Promise.all([
      rpc('class_books_list', targs({ p_class_id: c.id }), 20000).catch(() => []),
      ...nm.map((n) => rpc('student_anthology', { p_code: c.join_code, p_name: n }, 30000).catch(() => null)),
    ]);
    const entries = [];
    anth.forEach((a) => { if (a && Array.isArray(a.entries)) entries.push(...a.entries); });
    return { cls: c, names: nm, started_on: started || '', books: Array.isArray(books) ? books : [], entries };
  }));
  rows.sort((a, b) => String(a.cls.name).localeCompare(String(b.cls.name), 'ko'));
  personalHistoryCache.set(key, { at: Date.now(), data: rows });
  return rows;
}

/* 그 반에서 이 학생이 읽은 책 — 반 선정도서 + 이 학생이 남긴 기록의 책 */
function goyPersonalBooks(x) {
  const map = new Map();
  const started = x.started_on || '';
  (x.books || []).forEach((b) => {
    const title = String(b.title || '').trim();
    if (!title) return;
    const readOn = String(b.read_on || '').slice(0, 10);
    if (started && readOn && readOn < started) return;      /* 학생이 들어오기 전에 읽은 책은 뺍니다 */
    const k = goyNormTitle(title) || title;
    if (!map.has(k)) map.set(k, { title, cover_url: b.cover_url || '', link: '', read_on: readOn, items: [] });
  });
  (x.entries || []).forEach((e) => {
    const title = String(e.book_title || '').trim() || '책 미지정';
    const k = goyNormTitle(title) || title;
    if (!map.has(k)) map.set(k, { title, cover_url: e.cover_url || '', link: '', read_on: String(e.d || '').slice(0, 10), items: [] });
    const b = map.get(k);
    if (!b.cover_url && e.cover_url) b.cover_url = e.cover_url;
    if (!b.read_on && e.d) b.read_on = String(e.d).slice(0, 10);
    b.items.push(e);
  });
  const list = Array.from(map.values());
  list.forEach((b) => b.items.sort((a, c) => String(c.d || '').localeCompare(String(a.d || ''))));
  /* 기록이 있는 책을 먼저 — 아이가 쓴 책을 앞에서 바로 볼 수 있게 */
  list.sort((a, c) => {
    const ai = a.items.length ? 0 : 1;
    const ci = c.items.length ? 0 : 1;
    if (ai !== ci) return ai - ci;
    return String(a.read_on || '9999-99-99').localeCompare(String(c.read_on || '9999-99-99'))
      || String(a.title).localeCompare(String(c.title), 'ko');
  });
  return list;
}

/* 개인수업 기록 하나 (질문·글쓰기) */
function goyPersonalItemHtml(e) {
  const kind = String(e.kind || '글쓰기');
  const isQ = kind === '질문';
  const isT = kind === '생각';
  return `
    <div class="gq-q">
      <div class="gq-meta">
        ${isT ? '<span class="tag think">💡 생각</span>' : `<span class="tag ${isQ ? 'green' : 'navy'}">${esc(kind)}</span>`}
        ${e.d ? `<span>${fmtDate(e.d)}</span>` : ''}
        ${!isQ && e.topic ? `<span class="tag gold">${esc(e.topic)}</span>` : ''}
        ${isQ && e.page ? `<span>${esc(e.page)}</span>` : ''}
        ${e.round ? `<span>${esc(e.round)}</span>` : ''}
      </div>
      <div class="gq-text">${nl2br(e.content || '')}</div>
      ${e.teacher_comment ? `<div class="gq-cmt">💬 선생님 코멘트 · ${nl2br(e.teacher_comment)}</div>` : ''}
    </div>`;
}
function goyPersonalBookPanelHtml(book) {
  const items = book.items || [];
  return `<div class="gh-qpanel-in">
    <div class="gh-qpanel-h">
      <b>${esc(book.title)}</b>
      <span class="tiny muted">${items.length ? `질문·글 ${items.length}개` : '남긴 기록 없음'}</span>
    </div>
    ${items.length
      ? `<div class="gq-qs">${items.map((e) => goyPersonalItemHtml(e)).join('')}</div>`
      : '<p class="tiny muted" style="margin:2px 0 4px">이 책에 남긴 질문·글이 아직 없어요.</p>'}
  </div>`;
}
function goyPersonalPaneHtml(rows) {
  if (!rows || !rows.length) {
    return `<div class="card empty"><span class="ico">📖</span>이 이름으로 된 별도 개인수업 기록이 없어요.<br><span class="small muted">고여세가 아닌 선생님의 반 명단에서 이름이 같거나 포함되는 학생을 찾지 못했어요.</span></div>`;
  }
  return `<p class="tiny muted" style="margin:0 0 10px">고여세가 아닌 선생님의 반에서 이 학생이 남긴 질문과 글쓰기예요. 책 표지를 누르면 그 책 기록이 펼쳐져요.</p>`
    + rows.map((x, ci) => {
      const c = x.cls;
      const books = goyPersonalBooks(x);
      const kc = kindCounts(x.entries);
      const dates = (x.entries || []).map((e) => String(e.d || '').slice(0, 10)).filter(Boolean).sort();
      const period = dates.length > 1 ? `${fmtDate(dates[0])} ~ ${fmtDate(dates[dates.length - 1])}` : (dates.length ? fmtDate(dates[0]) : '');
      return `<div class="gh-season ph-class">
        <div class="gh-season-head ph-head">
          <div class="gh-season-meta">
            <b class="nw">${esc(c.name)}</b>
            <span class="tiny muted">${c.schedule ? `<span class="nw">${esc(c.schedule)}</span>` : ''}${x.started_on ? `${c.schedule ? ' · ' : ''}<span class="nw">${esc(fmtDate(x.started_on))}부터</span>` : ''}${x.names.length > 1 ? ` · <span class="nw">${esc(x.names.join('·'))}</span>` : ''}</span>
          </div>
          <div class="gh-season-right tiny">질문 <b>${kc.q}</b> · 글 <b>${kc.w}</b>${kc.t ? ` · 💡 <b>${kc.t}</b>` : ''}</div>
        </div>
        ${period ? `<div class="tiny muted ph-period">기간 ${period}</div>` : ''}
        ${books.length
          ? `<div class="gh-books">${books.map((b, bi) => `
            <button type="button" class="gh-book gh-bookbtn" data-pbook="${ci}:${bi}" aria-expanded="false" title="${esc(b.title)} — 이 책에 남긴 기록 보기">
              <span class="gh-cov">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : '<span class="ph">📕</span>'}</span>
              ${b.items.length ? `<span class="gh-qn">${b.items.length}</span>` : ''}
              <span class="gh-bt">${esc(b.title)}</span>
            </button>`).join('')}</div>
           <div class="gh-qpanel" data-ppan="${ci}" hidden></div>`
          : '<p class="tiny muted" style="margin:6px 13px 8px">이 반에서 남긴 질문·글이 아직 없어요.</p>'}
        <div class="ph-foot"><a class="gh-shop" href="#/teacher/class/${c.id}?tab=writings&amp;student=${encodeURIComponent(x.names[0] || '')}">이 반 글에서 보기 →</a></div>
      </div>`;
    }).join('');
}
function bindPersonalPane(pane, rows) {
  if (!pane) return;
  $$('[data-pbook]', pane).forEach((btn) => {
    btn.addEventListener('click', () => {
      const [ci, bi] = String(btn.dataset.pbook).split(':').map(Number);
      const x = (rows || [])[ci];
      const book = x && goyPersonalBooks(x)[bi];
      const panel = $(`[data-ppan="${ci}"]`, pane);
      if (!book || !panel) return;
      const wasOn = btn.classList.contains('on');
      $$(`[data-pbook^="${ci}:"]`, pane).forEach((b) => {
        b.classList.remove('on');
        b.setAttribute('aria-expanded', 'false');
      });
      if (wasOn) { panel.hidden = true; panel.innerHTML = ''; return; }
      btn.classList.add('on');
      btn.setAttribute('aria-expanded', 'true');
      panel.innerHTML = goyPersonalBookPanelHtml(book);
      panel.hidden = false;
    });
  });
}

/* 이름으로 고여세 학생 찾기 · 여러 명이면 고르기 */
function goyPickListHtml(list) {
  const exact = list.every((s) => s.exact);
  return `<p class="small muted" style="margin:0 0 10px">${exact
    ? '이름이 같아요. 학부모 연락처 뒤 4자리와 최근 시즌 반을 보고 골라 주세요.'
    : '반 명단의 이름(성 제외)으로 고여세 명단에서 찾았어요. 학부모 연락처 뒤 4자리와 최근 시즌 반을 보고 골라 주세요.'}</p>
  <div class="stack" style="gap:8px">
    ${list.map((s) => `<button type="button" class="gh-row" data-gh-id="${esc(s.id)}" data-gh-name="${esc(s.name)}">
      <span class="gh-name"><b>${esc(s.name)}</b>
        <span class="tiny muted">${esc([s.grade, s.region].filter(Boolean).join(' · '))}</span>
        ${s.phone_tail ? `<span class="tag gold">${esc(s.phone_tail)}</span>` : ''}</span>
      <span class="gh-n">${s.season_count}시즌${s.last_season ? ` · ${esc(s.last_season)} ${esc(s.classes || '')}` : ''}</span>
    </button>`).join('')}
  </div>`;
}
function goyNotFoundHtml(asked) {
  return `<div class="card" style="text-align:left">
    <p style="margin:0 0 6px"><b>${esc(asked || '')}</b> 이름으로 된 고여세 이력을 찾지 못했어요.</p>
    <p class="tiny muted" style="margin:0">고여세 통합관리 시트에 없는 이름이거나, 시트에 다른 이름으로 들어 있어요. 전체 명단에서 직접 찾아볼 수 있어요.</p>
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button type="button" class="btn sm primary" id="gh-open-all">👩‍🎓 전체 명단에서 찾기</button>
    </div>
  </div>`;
}

/* 다른 반 학생 이력의 질문을 일반 선생님(운영진 아님)이 볼 때는 열람 전용 보호.
   내 반 담당(enrollment.teacher_name === 내 이름)이 하나라도 있으면 내 학생 → 걸지 않는다. */
function goyStudentHistoryReadOnly(d) {
  if (isListAdmin()) return false;
  const me = String((store.teacher && store.teacher.name) || '').trim();
  const enr = (d && d.enrollments) || [];
  if (!enr.length) return true;
  return !enr.some((e) => String((e && e.teacher_name) || '').trim() === me);
}

/* 학생 이력 창 (고여세 + 개인수업) — 반 명단의 '이력', 고여세 학생 이력 목록에서 엽니다 */
async function openStudentHistorySheet(opts) {
  const o = opts || {};
  const asked = String(o.name || '').trim();
  const canGoy = canSeeGoyeoseHistory();
  const st = {
    asked,
    showTail: !!o.showTail,
    tab: o.defaultTab === 'personal' ? 'personal' : (canGoy ? 'goyeose' : 'personal'),
    goy: { state: canGoy ? 'loading' : 'off', list: [], d: null, err: '' },
    per: { state: 'loading', rows: [], names: [] },
  };

  const m = modal(`
    <div class="spread wrap" style="gap:8px;align-items:center">
      <div class="row" style="gap:8px;align-items:center;min-width:0">
        ${o.back ? '<button type="button" class="btn sm ghost" id="gh-back">← 목록</button>' : ''}
        <h2 style="margin:0;overflow-wrap:anywhere"><span id="sh-title">👩‍🎓 ${esc(asked || '학생 이력')}</span></h2>
      </div>
      <button class="btn sm ghost" data-close>닫기</button>
    </div>
    <div class="sh-tabs" role="tablist">
      ${canGoy ? '<button type="button" class="sh-tab" role="tab" data-gtab="goyeose">🌿 고여세 이력 <span class="sh-n" id="sh-n-goy"></span></button>' : ''}
      <button type="button" class="sh-tab" role="tab" data-gtab="personal">📖 별도 개인수업 이력 <span class="sh-n" id="sh-n-per"></span></button>
    </div>
    <div id="sh-body"><p class="tiny muted" style="margin:6px 0">불러오는 중…</p></div>`, {
    sheetClass: 'sheet-goyeose',
    onMount(wrap, close) {
      const body = $('#sh-body', wrap);
      const tabBtns = $$('[data-gtab]', wrap);

      const goyPaneHtml = (ro) => {
        if (!canGoy) return '<div class="card empty">고여세 그룹 선생님만 고여세 이력을 볼 수 있어요.</div>';
        if (st.goy.state === 'loading') return '<p class="tiny muted" style="margin:6px 0">고여세 이력을 불러오는 중…</p>';
        if (st.goy.err) return `<div class="card empty">${esc(st.goy.err)}</div>`;
        if (st.goy.d) return goySeasonPaneHtml(st.goy.d, { showTail: st.showTail, asked, ro: !!ro });
        if (st.goy.list.length > 1) return goyPickListHtml(st.goy.list);
        return goyNotFoundHtml(asked);
      };

      const setCounts = () => {
        const g = $('#sh-n-goy', wrap);
        if (g) {
          if (st.goy.state === 'loading') g.textContent = '';
          else if (st.goy.d) g.textContent = `${goySortedEnrollments(st.goy.d).length}시즌`;
          else if (st.goy.list.length > 1) g.textContent = `${st.goy.list.length}명`;
          else g.textContent = '기록 없음';
        }
        const p = $('#sh-n-per', wrap);
        if (p) p.textContent = st.per.state === 'loading' ? '' : (st.per.rows.length ? `${st.per.rows.length}반` : '기록 없음');
      };

      const paint = () => {
        tabBtns.forEach((b) => {
          const on = b.dataset.gtab === st.tab;
          b.classList.toggle('on', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        setCounts();
        if (st.tab === 'goyeose') {
          const ro = !!(st.goy.d && goyStudentHistoryReadOnly(st.goy.d));
          body.innerHTML = (ro ? roBadgeHtml() : '') + goyPaneHtml(ro);
          if (st.goy.d) bindGoySeasonPane(body, st.goy.d, ro);
          if (ro) { bindRoGuard(wrap); startRoPrintGuard(wrap); }
          $$('[data-gh-id]', body).forEach((b) => b.addEventListener('click', () => pick(b.dataset.ghId)));
          const all = $('#gh-open-all', body);
          if (all) all.addEventListener('click', () => { close(); openGoyeoseStudentHistory({ q: asked }); });
        } else {
          body.innerHTML = goyPersonalPaneHtml(st.per.rows);
          bindPersonalPane(body, st.per.rows);
        }
      };

      const loadPer = async (names) => {
        st.per.state = 'loading';
        st.per.names = names;
        try { st.per.rows = await loadPersonalHistory(names); }
        catch (e) { st.per.rows = []; }
        st.per.state = 'ready';
        if (st.tab === 'personal') paint(); else setCounts();
      };

      /* 고여세 상세를 받으면 시트 이름도 함께 개인수업 이력에 견줍니다 */
      const afterGoy = () => {
        const full = st.goy.d && st.goy.d.student && st.goy.d.student.name;
        if (!asked && full) {
          const t = $('#sh-title', wrap);
          if (t) t.textContent = `👩‍🎓 ${full}`;
        }
        const names = Array.from(new Set([asked, full].map((x) => String(x || '').trim()).filter(Boolean)));
        if (names.sort().join('|') !== st.per.names.slice().sort().join('|')) loadPer(names);
        else if (st.goy.state !== 'loading') st.tab === 'personal' ? paint() : setCounts();
      };

      const pick = async (id) => {
        st.goy.state = 'loading';
        paint();
        try {
          st.goy.d = await rpc('goyeose_student_detail', targs({ p_student_id: id }), 20000);
          st.goy.state = 'ready';
        } catch (e) {
          st.goy.state = 'error';
          st.goy.err = e.message;
        }
        paint();
        const full = st.goy.d && st.goy.d.student && st.goy.d.student.name;
        if (full) loadPer(Array.from(new Set([asked, full].filter(Boolean))));
      };

      const loadGoy = async () => {
        if (!canGoy) return;
        try {
          if (o.goyeoseId) {
            st.goy.d = await rpc('goyeose_student_detail', targs({ p_student_id: o.goyeoseId }), 20000);
          } else if (asked) {
            const list = (await rpc('goyeose_student_find', targs({ p_student: asked }), 15000)) || [];
            st.goy.list = list;
            if (list.length === 1) st.goy.d = await rpc('goyeose_student_detail', targs({ p_student_id: list[0].id }), 20000);
          }
          st.goy.state = 'ready';
        } catch (e) {
          st.goy.state = 'error';
          st.goy.err = e.message;
        }
        paint();
        afterGoy();
      };

      tabBtns.forEach((b) => b.addEventListener('click', () => {
        if (st.tab === b.dataset.gtab) return;
        st.tab = b.dataset.gtab;
        paint();
      }));
      const back = $('#gh-back', wrap);
      if (back) back.addEventListener('click', () => { close(); if (o.back) o.back(); });

      paint();
      loadPer(Array.from(new Set([asked].filter(Boolean))));
      loadGoy();
    },
  });
  return m;
}

/* 이름으로 열기 — 반 명단의 '이력' 버튼 */
async function openGoyeoseStudentByName(name, opts) {
  const nm = String(name || '').trim();
  if (!nm) return;
  return openStudentHistorySheet(Object.assign({ name: nm }, opts || {}));
}

/* 고여세 학생 한 명 상세 (아이디로) */
async function openGoyeoseStudentDetail(id, opts) {
  const o = opts || {};
  return openStudentHistorySheet({ name: o.name || '', goyeoseId: id, showTail: o.showTail, defaultTab: 'goyeose' });
}

/* ＋ 질문 넣기 — 카페에서 옮길 때·시즌 질문을 손으로 넣을 때 */
function openGoyeoseQuestionAdd(onSaved, season) {
  modal(`
    <h2 style="margin-bottom:4px">＋ 고여세 질문 넣기</h2>
    <p class="small muted" style="margin:0 0 10px">카페 글에서 옮겨 온 질문을 시즌·작성자·책과 함께 넣어 두면, <b>고여세 전체 질문</b>에 시즌별로 모입니다. 내용에 <b>&lt;연구질문&gt;</b>이 들어 있으면 자동으로 연구질문으로 표시돼요.</p>
    <div class="row wrap" style="gap:8px">
      <label class="field" style="flex:1 1 150px"><span>시즌</span><select id="qa-season" class="goy-season-select"></select></label>
      <label class="field" style="flex:1 1 150px"><span>작성자 이름</span><input id="qa-author" placeholder="예: 박서진"></label>
    </div>
    <label class="field"><span>책 제목</span><input id="qa-book" placeholder="예: 명심보감"></label>
    <label class="field"><span>질문 종류</span>
      <select id="qa-kind">
        <option value="학생">🙋 학생질문 — 아이가 낸 질문</option>
        <option value="교사">✍️ 교사질문 — 모임일지 본문·선생님이 낸 질문</option>
        <option value="리딩존">🌿 리딩존 질문 — 리딩존·연구자료 게시판</option>
      </select></label>
    <label class="field"><span>질문 내용</span><textarea id="qa-content" style="min-height:110px" placeholder="질문을 그대로 붙여 넣어 주세요"></textarea></label>
    <div class="row wrap" style="gap:10px;align-items:center">
      <label class="field" style="flex:0 0 160px"><span>날짜</span><input id="qa-date" type="date"></label>
      <label class="checkline" style="margin-top:14px"><input type="checkbox" id="qa-research"><span>&lt;연구질문&gt;으로 표시</span></label>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:12px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="qa-save">넣기</button>
    </div>`, {
    sheetClass: 'sheet-goyeose',
    onMount(wrap, close) {
      fillGoyeoseSeasonSelect($('#qa-season', wrap), season === '전체' ? '' : season);
      $('#qa-save', wrap).addEventListener('click', async () => {
        const content = $('#qa-content', wrap).value.trim();
        if (!content) { toast('질문 내용을 넣어 주세요.', 'err'); return; }
        const btn = $('#qa-save', wrap);
        busy(btn, true);
        try {
          await rpc('goyeose_question_add', targs({
            p_season: $('#qa-season', wrap).value,
            p_author: $('#qa-author', wrap).value.trim(),
            p_book: $('#qa-book', wrap).value.trim(),
            p_content: content,
            p_research: $('#qa-research', wrap).checked ? true : null,
            p_session_date: $('#qa-date', wrap).value || null,
            p_question_kind: $('#qa-kind', wrap) ? $('#qa-kind', wrap).value : null,
          }), 20000);
          close(); toast('질문을 넣었어요');
          if (onSaved) onSaved();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    },
  });
}

/* 👩‍🎓 고여세 학생 이력 — 전체 명단 (시즌 필터 · 이름 찾기) */
async function openGoyeoseStudentHistory(opts) {
  const o = opts || {};
  let season = o.season || '전체';
  let q = o.q || '';
  let all = [];
  let status = null;
  let seasons = [];
  modal(`
    <div class="spread wrap" style="gap:8px">
      <h2 style="margin:0">👩‍🎓 고여세 학생 이력</h2>
      <button class="btn sm ghost" data-close>닫기</button>
    </div>
    <p class="small muted" style="margin:4px 0 8px">고여세 학생마다 <b>어느 시즌에 참여했고 어떤 책을 읽었는지</b> 한눈에 봅니다. 시트에 있는 학부모 연락처는 뒤 4자리만, 그것도 이름이 겹치는 학생에게만 보여 줍니다.</p>
    <div id="gh-sync" class="tiny muted" style="margin-bottom:8px"></div>
    <div class="searchbox"><input id="gh-q" placeholder="학생 이름으로 찾기" value="${esc(q)}"></div>
    <div class="chips" id="gh-seasons" style="margin:10px 0"></div>
    <div id="gh-body"><div class="empty">불러오는 중…</div></div>`, {
    sheetClass: 'sheet-goyeose',
    onMount(wrap, close) {
      const body = $('#gh-body', wrap);
      const chipBox = $('#gh-seasons', wrap);

      const drawChips = () => {
        const list = [{ season: '전체' }].concat(seasons.slice().sort((a, b) => (b.seq || 0) - (a.seq || 0)));
        chipBox.innerHTML = list.map((s) => `<button type="button" class="chip ${season === s.season ? 'on' : ''}" data-se="${esc(s.season)}">${s.season === '전체' ? '전체 시즌' : esc(s.season)}</button>`).join('');
        $$('[data-se]', chipBox).forEach((b) => b.addEventListener('click', () => {
          season = b.dataset.se;
          drawChips(); draw();
        }));
      };

      const draw = () => {
        const nq = String(q || '').replace(/\s+/g, '').toLowerCase();
        const counts = goyNameCounts(all);
        const list = all.filter((s) => {
          if (season !== '전체' && !(s.seasons || []).some((x) => x.season === season)) return false;
          if (!nq) return true;
          return String(s.name || '').replace(/\s+/g, '').toLowerCase().includes(nq);
        });
        if (!all.length) {
          body.innerHTML = '<div class="card empty"><span class="ico">🌿</span>아직 고여세 학생 자료가 없어요.<br><span class="small muted">통합관리 시트를 <b>goyeose_sync.py</b>로 한 번 동기화하면 여기 채워집니다.</span></div>';
          return;
        }
        if (!list.length) {
          body.innerHTML = '<div class="card empty">찾는 학생이 없어요. 다른 이름이나 시즌으로 찾아보세요.</div>';
          return;
        }
        body.innerHTML = `
          <p class="tiny muted" style="margin:0 0 8px">학생 ${list.length}명${season !== '전체' ? ` · ${esc(season)} 참여` : ''}</p>
          <div class="stack" style="gap:8px">
            ${list.map((s) => {
              const tags = (s.seasons || []).slice().sort((a, b) => (b.season_seq || 0) - (a.season_seq || 0))
                .map((x) => `<span class="tag green">${esc(x.season)} ${esc(x.class_name || '')}</span>`).join('');
              const who = goyWho(s, counts);
              return `<button type="button" class="gh-row" data-gh-id="${esc(s.id)}" data-gh-name="${esc(s.name)}">
                <span class="gh-name"><b>${esc(s.name)}</b>${who ? ` <span class="tiny muted">${esc(who)}</span>` : ''}</span>
                <span class="gh-tags">${tags}</span>
              </button>`;
            }).join('')}
          </div>`;
        $$('[data-gh-id]', body).forEach((b) => b.addEventListener('click', () => {
          openGoyeoseStudentDetail(b.dataset.ghId, {
            name: b.dataset.ghName || '',
            showTail: (goyNameCounts(all)[b.dataset.ghName] || 0) > 1,
          });
        }));
      };

      const load = async () => {
        try {
          const [list, st, ss] = await Promise.all([
            rpc('goyeose_history_list', targs(), 30000),
            rpc('goyeose_status', targs(), 20000).catch(() => null),
            goySeasons(),
          ]);
          all = list || [];
          status = st;
          seasons = ss || (st && st.seasons) || [];
        } catch (e) {
          body.innerHTML = `<div class="card empty">${esc(e.message)}</div>`;
          return;
        }
        const sync = $('#gh-sync', wrap);
        if (sync) {
          sync.innerHTML = status && status.last_sync
            ? `🔄 통합관리 시트 동기화 <b>${esc(status.last_sync)}</b> · 학생 ${status.students}명 · 분반 ${status.enrollments}건 · 선정도서 ${status.books}권`
            : '🔄 아직 시트를 동기화하지 않았어요.';
        }
        drawChips();
        draw();
      };

      $('#gh-q', wrap).addEventListener('input', debounce((e) => { q = e.target.value.trim(); draw(); }, 150));
      load();
    },
  });
}

/* ============================================================
   📚 고여세 전체 질문 — 시즌 · 종류(리딩존/교사/학생) · 책 · 아이
   ------------------------------------------------------------
   앱의 고여세 반에 남긴 질문(writings)과 카페에서 옮긴 질문 아카이브
   (goyeose_questions)를 한자리에 모아 봅니다.
   · 질문 종류  🌿 리딩존 질문 / ✍️ 교사질문 / 🙋 학생질문
   · 책 제목을 누르면 그 책의 시즌별 질문만 모아 봅니다.
   · 이름을 누르면 그 아이의 시즌별 질문·읽은 책(학생 이력)으로 갑니다.
   · opts.classId / className : 지금 보고 있는 고여세 반 ('이 반에 담기' 가능)
   · opts.season / opts.book / opts.kind / opts.author : 처음 열 때의 거르개
   ============================================================ */
const GOY_QKINDS = [
  { key: '리딩존', icon: '🌿', label: '리딩존 질문', hint: '리딩존·연구자료 게시판에서 온 연구질문' },
  { key: '교사', icon: '✍️', label: '교사 연구질문', hint: '선생님이 낸 연구질문 — 카페 모임일지·연구자료와 앱에서 올린 연구질문' },
  { key: '학생', icon: '🙋', label: '학생질문', hint: '아이들이 댓글로 낸 질문' },
];
/* 카페 질문(goyeose_questions)의 분류를 바꿀 때 고를 수 있는 종류 — 앱에서 올린 질문은 작성자로 정해집니다 */
const GOY_SETTABLE_KINDS = ['학생', '교사', '리딩존'];
/* 질문 하나의 종류 — 서버(question_kind) → 예전 질문은 표시로 짐작 */
function goyQKindOf(x) {
  const k = String((x && x.question_kind) || '').trim();
  if (k === '리딩존' || k === '교사' || k === '학생') return k;
  if (x && x.is_research) return '교사';
  if (x && x.source === 'app' && isNonStudentName(x.author_name)) return '교사';
  return '학생';
}
function goyQKindTag(x) {
  const k = goyQKindOf(x);
  const m = GOY_QKINDS.find((z) => z.key === k);
  if (!m) return '';
  return `<span class="tag qkind ${k === '리딩존' ? 'research' : (k === '교사' ? 'navy' : 'green')}">${m.icon} ${esc(m.label)}</span>`;
}
/* 연구질문인지 — 카페 연구질문(is_research) + 고여세 반에 선생님이 올린 질문(app) */
function goyIsResearch(x) {
  if (!x) return false;
  if (x.is_research) return true;
  return x.source === 'app' && goyQKindOf(x) === '교사';
}
/* 쪽수 이름표 — '48' / '48쪽' / '48-50쪽' 모두 '쪽'을 한 번만 붙입니다 */
function goyPageLabel(p) {
  const t = String(p || '').trim();
  if (!t) return '';
  return /쪽$/.test(t) ? t : `${t}쪽`;
}
/* 질문을 남긴 사람 — 앱에서 선생님이 올린 질문은 '교사 질문' 대신 선생님 이름으로 보여 줍니다 */
function goyAuthorHTML(x) {
  const author = String((x && x.author_name) || '').trim();
  if (!author) return '<b>이름 없음</b>';
  if (x.source === 'app' && author === TEACHER_WRITER) {
    const tn = String(x.teacher_name || '').trim();
    return `<b class="gq-teacher">${esc(tn ? tn + ' 선생님' : '선생님')}</b>`;
  }
  if (goyQNameClickable(author)) {
    return `<button type="button" class="gq-who" data-gq-stu="${esc(author)}" title="${esc(author)} 이력 보기"><b>${esc(author)}</b></button>`;
  }
  return `<b>${esc(author)}</b>`;
}
/* 이름이 사람 이름인지 — '리딩존'·'교사 질문' 같은 표시는 눌러도 이력이 없습니다 */
function goyQNameClickable(name) {
  const n = String(name || '').trim();
  if (!n || isNonStudentName(n) || n === '리딩존' || n === '선생님') return false;
  return canSeeGoyeoseHistory();
}

/* ============================================================
   ✍️ 교사 연구질문 올리기 · 고치기 (2026-12-21)
   ------------------------------------------------------------
   · 반 질문·글(writings)에 작성자 '교사 질문'으로 저장합니다.
   · 고여세 반에 올리면 그 반의 질문이 되어 고여세 아카이브
     (고여세 질문 모아 보기 — goyeose_question_board)에 '교사 연구질문'으로
     함께 모여 다른 고여세 선생님들도 볼 수 있습니다.
   · 고치기·지우기는 그 반 주인 선생님(올린 선생님)만 할 수 있어요.
     · 새 글: student_submit (반 코드 + '교사 질문') — 명단에 이름을 더하지 않음
     · 고치기: writing_update (반 코드 + '교사 질문') — 명단·학생 칸을 건드리지 않음
     · 지우기: writing_delete (선생님 확인) — 반 주인만
   opts: { mode:'edit', cls, writing, classes, fixed, onSaved }
   ============================================================ */
function openResearchQuestionForm(opts) {
  const o = opts || {};
  const isEdit = o.mode === 'edit';
  const w = o.writing || null;
  let classes = (o.classes || []).slice();
  if (o.cls && !classes.some((c) => String(c.id) === String(o.cls.id))) classes = [o.cls].concat(classes);
  let curCls = o.cls || (classes.length === 1 ? classes[0] : null);
  let classBooks = [];

  modal(`
    <div class="spread wrap" style="gap:8px">
      <h2 style="margin:0">✍️ 교사 연구질문 ${isEdit ? '수정' : '올리기'}</h2>
      <button type="button" class="btn sm ghost" data-close>닫기</button>
    </div>
    <p class="small muted" style="margin:4px 0 12px">${isEdit
      ? '고친 연구질문은 이 반의 질문·글과 고여세 아카이브에 바로 반영돼요.'
      : '읽은 책에서 함께 나눌 연구질문을 남겨요.'}</p>
    <form id="rq-form">
      <label class="field" id="rq-class-field"><span>올리는 반</span>
        ${(!o.fixed && !isEdit && classes.length > 1)
          ? `<select id="rq-class"><option value="">반을 골라 주세요</option>${classes.map((c) => `<option value="${esc(c.id)}" ${curCls && String(c.id) === String(curCls.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`
          : `<div class="rq-classbox" id="rq-class">${curCls ? `<b>${esc(curCls.name)}</b>${curCls.is_goyeose ? ' <span class="tag green">🌿 고여세 아카이브에 저장</span>' : ''}` : '<span class="muted">고여세 반이 없어요</span>'}</div>`}
      </label>
      <div class="formline">
        <label class="field"><span>책</span>
          <select id="rq-book"><option value="">책을 골라 주세요</option></select>
        </label>
        <label class="field"><span>쪽수 <span class="tiny muted">(선택)</span></span>
          <input id="rq-page" inputmode="numeric" placeholder="예: 48" value="${esc(w ? (w.page || '') : '')}">
        </label>
      </div>
      <label class="field hide" id="rq-book-custom-field"><span>책 제목</span>
        <input id="rq-book-custom" placeholder="책 제목을 직접 적어 주세요">
      </label>
      <div id="rq-bookinfo" class="tiny muted" style="margin:-8px 0 10px"></div>
      <div class="field"><div class="field-head"><span>연구질문</span>
        <button type="button" class="fs-open" id="rq-fs">⛶ 전체화면</button></div>
        <textarea id="rq-content" style="min-height:150px" placeholder="예: p.48에서 주인공이 그렇게 말한 까닭은 무엇일까요?&#10;질문이 여러 개면 줄을 나누어 적어 주세요.">${esc(w ? (w.content || '') : '')}</textarea>
        <div class="charcount" id="rq-cc"></div>
      </div>
      <label class="field"><span>날짜</span>
        <input id="rq-date" type="date" value="${esc(w && w.session_date ? String(w.session_date).slice(0, 10) : todayISO())}">
      </label>
      <p class="tiny muted" id="rq-hint" style="margin:-6px 0 4px"></p>
      <div class="row wrap" style="justify-content:space-between;margin-top:10px;gap:8px">
        ${isEdit ? '<button type="button" class="btn sm ghost" id="rq-del" style="color:var(--rose)">삭제</button>' : '<span></span>'}
        <div class="row">
          <button type="button" class="btn ghost" data-close>취소</button>
          <button type="submit" class="btn primary" id="rq-save">${isEdit ? '저장' : '올리기'}</button>
        </div>
      </div>
    </form>`, {
    sheetClass: 'sheet-goyeose',
    onMount(wrap, close) {
      const classSel = $('#rq-class', wrap);
      const isClassSelect = !!(classSel && classSel.tagName === 'SELECT');
      const bookSel = $('#rq-book', wrap);
      const bookCustomField = $('#rq-book-custom-field', wrap);
      const bookCustom = $('#rq-book-custom', wrap);
      const bookInfo = $('#rq-bookinfo', wrap);
      const hint = $('#rq-hint', wrap);
      const ta = $('#rq-content', wrap);
      const allowCustom = isEdit ? !(w && w.book_id) : true;

      growTextarea(ta, 340);
      bindCharCount(ta, $('#rq-cc', wrap));

      const paintBookInfo = () => {
        const v = bookSel.value;
        if (v && v !== '__custom') {
          const cb = classBooks.find((b) => String(b.book_id) === String(v));
          if (cb) {
            bookInfo.textContent = [cb.author, cb.publisher, cb.pages ? `${cb.pages}쪽` : ''].filter(Boolean).join(' · ');
            return;
          }
        }
        bookInfo.textContent = '';
      };
      const syncBook = () => {
        const custom = bookSel.value === '__custom';
        bookCustomField.classList.toggle('hide', !custom);
        paintBookInfo();
      };
      const updateHint = () => {
        if (!hint) return;
        if (curCls && curCls.is_goyeose) {
          hint.innerHTML = `🌿 <b>${esc(curCls.name)}</b> 반에 올라가고, <b>고여세 아카이브</b>의 <b>교사 연구질문</b>에도 함께 저장돼요${curCls.goyeose_season ? ` (${esc(curCls.goyeose_season)})` : ''}.`;
        } else if (curCls) {
          hint.innerHTML = `이 연구질문은 <b>${esc(curCls.name)}</b> 반에만 보여요. 다른 선생님에게는 보이지 않아요.`;
        } else {
          hint.textContent = '';
        }
      };
      const fillBooks = async (forCls, prefill) => {
        classBooks = [];
        bookSel.innerHTML = '<option value="">책을 골라 주세요</option>';
        if (forCls) {
          try { classBooks = await rpc('class_books_list', targs({ p_class_id: forCls.id })) || []; }
          catch (e) { classBooks = []; }
        }
        const seen = new Set();
        const list = classBooks.filter((b) => {
          if (!b || !b.book_id || seen.has(String(b.book_id))) return false;
          seen.add(String(b.book_id)); return true;
        });
        const items = list.map((b) => `<option value="${esc(b.book_id)}">${esc(b.title)}${b.read_on ? ` · ${fmtDate(String(b.read_on).slice(0, 10))}` : ''}</option>`);
        if (prefill && prefill.bookId && !seen.has(String(prefill.bookId))) {
          items.unshift(`<option value="${esc(prefill.bookId)}">${esc(prefill.title || '지금 책')}</option>`);
          seen.add(String(prefill.bookId));
        }
        if (allowCustom) items.push('<option value="__custom">✏️ 목록에 없는 책 — 직접 적기</option>');
        bookSel.innerHTML = `<option value="">책을 골라 주세요</option>${items.join('')}`;
        if (prefill) {
          if (prefill.bookId && seen.has(String(prefill.bookId))) bookSel.value = String(prefill.bookId);
          else if (prefill.title && allowCustom) { bookSel.value = '__custom'; bookCustom.value = prefill.title; }
        }
        syncBook();
      };

      if (isClassSelect) {
        classSel.addEventListener('change', async () => {
          curCls = classes.find((c) => String(c.id) === classSel.value) || null;
          updateHint();
          await fillBooks(curCls, null);
        });
      }
      bookSel.addEventListener('change', syncBook);
      $('#rq-fs', wrap).addEventListener('click', () => {
        const pv = bookSel.value;
        const bt = pv === '__custom' ? bookCustom.value.trim()
          : ((classBooks.find((b) => String(b.book_id) === String(pv)) || {}).title || '');
        openFullscreenWriter(ta, {
          title: '✍️ 교사 연구질문',
          sub: [bt ? `《${bt}》` : '', curCls ? curCls.name : ''].filter(Boolean).join(' · '),
        });
      });

      updateHint();
      fillBooks(curCls, isEdit ? { bookId: w.book_id, title: w.book_title } : null).then(() => {
        if (isEdit && w && w.page) $('#rq-page', wrap).value = w.page;
      });

      $('#rq-form', wrap).addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isClassSelect) {
          curCls = classes.find((c) => String(c.id) === classSel.value) || null;
          if (!curCls) { toast('올리는 반을 골라 주세요.', 'err'); classSel.focus(); return; }
        }
        if (!curCls) { toast('올리는 반이 없어요.', 'err'); return; }
        const bv = bookSel.value;
        const custom = bv === '__custom';
        const bookTitle = custom ? bookCustom.value.trim() : '';
        const bookId = (!custom && bv) ? bv : null;
        if (!bookId && !bookTitle) { toast('책을 골라 주세요.', 'err'); (custom ? bookCustom : bookSel).focus(); return; }
        const content = ta.value.trim();
        if (!content) { toast('연구질문을 적어 주세요.', 'err'); ta.focus(); return; }
        let joinCode = curCls.join_code || '';
        if (!joinCode) {
          try {
            const fresh = await rpc('class_list', targs()) || [];
            const hit = fresh.find((c) => String(c.id) === String(curCls.id));
            if (hit && hit.join_code) joinCode = hit.join_code;
          } catch (e2) { /* 아래에서 안내 */ }
        }
        if (!joinCode) { toast('반 정보를 찾을 수 없어요. 화면을 새로고쳐 다시 시도해 주세요.', 'err'); return; }
        const rawPage = $('#rq-page', wrap).value.trim();
        const page = /^\d+$/.test(rawPage) ? `${rawPage}쪽` : rawPage;
        const date = $('#rq-date', wrap).value || todayISO();
        const pickedTitle = bookId
          ? ((classBooks.find((b) => String(b.book_id) === String(bookId)) || {}).title
            || (isEdit && w && String(w.book_id) === String(bookId) ? (w.book_title || '') : ''))
          : bookTitle;
        const btn = $('#rq-save', wrap);
        busy(btn, true);
        try {
          if (isEdit) {
            await rpc('writing_update', {
              p_code: joinCode, p_name: TEACHER_WRITER, p_writing_id: w.id,
              p_kind: '질문', p_content: content, p_round: w.round || '', p_page: page,
              p_session_date: date, p_book_id: bookId, p_book_title: custom ? bookTitle : '', p_topic: '',
            }, 20000);
            close();
            toast('연구질문을 고쳤어요');
            if (o.onSaved) o.onSaved({
              id: w.id, kind: '질문', student_name: TEACHER_WRITER, book_id: bookId,
              book_title: pickedTitle, page: page, content: content, session_date: date,
            });
          } else {
            await rpc('student_submit', {
              p_code: joinCode, p_name: TEACHER_WRITER, p_book_id: bookId, p_kind: '질문',
              p_content: content, p_round: '', p_page: page, p_session_date: date,
              p_book_title: custom ? bookTitle : '', p_topic: '',
            }, 20000);
            close();
            toast(curCls.is_goyeose ? '연구질문을 올렸어요 · 🌿 고여세 아카이브에 함께 저장됐어요' : '연구질문을 올렸어요');
            if (o.onSaved) o.onSaved({ cls: curCls, bookId: bookId, bookTitle: pickedTitle });
          }
        } catch (err) { toast(err.message, 'err'); busy(btn, false); }
      });

      const delBtn = $('#rq-del', wrap);
      if (delBtn) delBtn.addEventListener('click', async () => {
        if (!(await modalConfirm('이 연구질문을 지울까요?', '되돌릴 수 없어요.', '지우기', true))) return;
        busy(delBtn, true);
        try {
          await rpc('writing_delete', targs({ p_writing_id: w.id }));
          close();
          toast('연구질문을 지웠어요');
          if (o.onSaved) o.onSaved({ deleted: true, id: w.id });
        } catch (err) { toast(err.message, 'err'); busy(delBtn, false); }
      });
    },
  });
}

/* ============================================================
   ✍️ 학생 질문·글 대신 올리기 (2026-12-23)
   ------------------------------------------------------------
   · 교사 화면 명단 → 학생 이름을 눌러 연 기록 화면 위의
     `+ 질문·글 대신 올리기` 버튼으로 엽니다.
   · 학생 명의(writings.student_name) 그대로 저장 — my_writings ·
     class_writings · anthology · 고여세 질문 현황에 학생이 직접 쓴 글과
     똑같이 반영됩니다.
   · 사진은 학생 글쓰기와 같은 `📷 사진으로 쓰기` 칸을 그대로 씁니다
     (📷 사진 그대로 올리기 / ✨ 글씨로 변환해서 넣기).
   · 서버 RPC: teacher_student_submit — 반 담당 교사 또는 운영진(is_admin)만.
   opts: { cls, student: { id, name }, onSaved }
   ============================================================ */
async function openTeacherStudentSubmit(opts) {
  const o = opts || {};
  const cls = o.cls;
  const st = o.student || {};
  if (!cls) { toast('반을 찾을 수 없어요.', 'err'); return; }
  /* 학생 이름 고르기 목록 — 명단(승인된 학생)을 넘겨받습니다.
     한 학생만 넘어온 경우에도 그 학생으로 올릴 수 있게. */
  const list = (o.roster && o.roster.length ? o.roster : (st.id && st.name ? [st] : []))
    .filter((r) => r && r.id && r.name && r.is_approved !== false);
  if (!list.length) { toast('먼저 명단에 학생을 추가해 주세요.', 'err'); return; }
  const preId = (st.id && list.some((r) => String(r.id) === String(st.id))) ? String(st.id) : '';
  const studentOptsHTML = `<option value="" ${preId ? '' : 'selected'}>학생 고르기</option>`
    + list.map((r) => `<option value="${esc(r.id)}" ${String(r.id) === preId ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
  let classBooks = [];
  try { classBooks = (await rpc('class_books_list', targs({ p_class_id: cls.id }))) || []; }
  catch (e) { classBooks = []; }
  /* 우리 반 책 기본 차례 — 진행중인 책이 맨 앞에 옵니다. 기본값은 그 책. */
  const books = classBooks.slice().sort(cbClassOrderCmp);
  const curBook = books.find((b) => cbStateOf(b) === '진행중') || books[0] || null;
  const bookOpts = [];
  const seen = new Set();
  books.forEach((b) => {
    if (b && b.book_id && !seen.has(String(b.book_id))) {
      seen.add(String(b.book_id));
      bookOpts.push({ id: b.book_id, title: b.title || '책' });
    }
  });
  const defBookId = curBook && curBook.book_id ? String(curBook.book_id) : '';

  modal(`
    <div class="spread wrap" style="gap:8px;margin-bottom:2px">
      <h2 style="margin:0">✍️ 질문·글 대신 올리기</h2>
      <button type="button" class="btn sm ghost" data-close>닫기</button>
    </div>
    <div class="ts-who">
      <span class="ts-who-ico" aria-hidden="true">👤</span>
      <select id="ts-student" aria-label="학생 이름 고르기">${studentOptsHTML}</select>
      <span class="ts-who-tail">학생 이름으로 올리기</span>
    </div>
    <form id="ts-form">
      <div class="chips" id="ts-kind" style="margin-bottom:12px">
        <button type="button" class="chip on" data-ts-kind="질문">질문</button>
        <button type="button" class="chip" data-ts-kind="글쓰기">글쓰기</button>
      </div>
      <div class="formline">
        <label class="field"><span>책</span>
          <select id="ts-book">
            ${bookOpts.map((b) => `<option value="${esc(b.id)}" ${String(b.id) === defBookId ? 'selected' : ''}>${esc(b.title)}</option>`).join('')}
            <option value="" ${bookOpts.length ? '' : 'selected'}>책 없음</option>
          </select>
        </label>
        <label class="field"><span>날짜</span>
          <input type="date" id="ts-date" value="${todayISO()}">
        </label>
      </div>
      <div class="formline">
        <label class="field" id="ts-page-field"><span>쪽수 <span class="tiny muted">(선택)</span></span>
          <input type="text" id="ts-page" inputmode="numeric" placeholder="예: 48">
        </label>
        <label class="field hide" id="ts-topic-field"><span>글쓰기 주제 <span class="tiny muted">(제목 · 선택)</span></span>
          <input type="text" id="ts-topic" placeholder="선생님 주제와 다를 때만 적어 주세요">
        </label>
      </div>
      <div class="field" style="margin-bottom:6px"><div class="field-head"><span>내용</span>
        <button type="button" class="fs-open" id="ts-fs">⛶ 전체화면</button></div>
        <textarea id="ts-content" style="min-height:150px"></textarea>
        <div class="charcount" id="ts-cc"></div>
      </div>
      ${writingPhotoBoxHTML()}
      <p class="tiny muted" id="ts-note" style="margin:-2px 0 10px"></p>
      <div class="row" style="justify-content:flex-end;gap:8px">
        <button type="button" class="btn ghost" data-close>취소</button>
        <button type="submit" class="btn primary" id="ts-save">질문 저장</button>
      </div>
    </form>`, {
    sheetClass: 'sheet-teacher-submit',
    onMount(wrap, close) {
      let kind = '질문';
      const f = $('#ts-form', wrap);
      const ta = $('#ts-content', wrap);
      const bookSel = $('#ts-book', wrap);
      const pageField = $('#ts-page-field', wrap);
      const topicField = $('#ts-topic-field', wrap);
      const wp = $('[data-wpbox]', wrap);
      const studentSel = $('#ts-student', wrap);
      const noteEl = $('#ts-note', wrap);
      const curStudent = () => list.find((r) => String(r.id) === String(studentSel.value)) || null;
      const syncStudent = () => {
        const s = curStudent();
        if (noteEl) {
          noteEl.innerHTML = s
            ? `저장하면 <b>${esc(s.name)}</b> 학생 이름으로 남고, 학생 화면·반 질문·글·문집에 그대로 보여요.`
            : '학생 이름을 고르면 그 이름으로 남고, 학생 화면·반 질문·글·문집에 그대로 보여요.';
        }
      };
      studentSel.addEventListener('change', syncStudent);
      syncStudent();
      growTextarea(ta, 320);
      bindCharCount(ta, $('#ts-cc', wrap));
      initWritingPhotoBox(wp, {
        getTextarea: () => ta,
        getAuth: () => ({
          code: (store.teacher && store.teacher.code) || '',
          name: (store.teacher && store.teacher.name) || '',
        }),
      });
      const syncKind = () => {
        $$('[data-ts-kind]', wrap).forEach((b) => b.classList.toggle('on', b.dataset.tsKind === kind));
        pageField.classList.toggle('hide', kind !== '질문');
        topicField.classList.toggle('hide', kind !== '글쓰기');
        ta.setAttribute('placeholder', kind === '글쓰기'
          ? '학생이 쓴 글을 그대로 옮겨 적어 주세요.'
          : '학생이 남긴 질문을 그대로 옮겨 적어 주세요.');
        const save = $('#ts-save', wrap);
        if (save) save.textContent = kind === '질문' ? '질문 저장' : '글 저장';
        try { if (ta._grow) ta._grow(); } catch (e) { /* 무시 */ }
      };
      $$('[data-ts-kind]', wrap).forEach((b) => b.addEventListener('click', () => { kind = b.dataset.tsKind; syncKind(); }));
      syncKind();
      $('#ts-fs', wrap).addEventListener('click', () => {
        const b = books.find((x) => String(x.book_id) === String(bookSel.value));
        const sNow = curStudent();
        openFullscreenWriter(ta, {
          title: `✍️ ${sNow ? sNow.name : '학생'} 이름으로`,
          sub: [b ? `《${b.title}》` : '', kind].filter(Boolean).join(' · '),
        });
      });
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (wp && wp._hasPendingChoice && wp._hasPendingChoice()) {
          toast('고른 사진을 어떻게 할지 골라 주세요 — 📷 사진 그대로 올리기 / ✨ 글씨로 변환해서 넣기', 'err');
          return;
        }
        const stu = curStudent();
        if (!stu) { toast('학생 이름을 먼저 골라 주세요.', 'err'); studentSel.focus(); return; }
        const content = ta.value.trim();
        const photoCount = wp && wp._photoCount ? wp._photoCount() : 0;
        if (!content && !photoCount) { toast('내용을 적거나 사진을 붙여 주세요.', 'err'); ta.focus(); return; }
        const btn = $('#ts-save', wrap);
        busy(btn, true);
        try {
          const urls = wp && wp._serialize ? await wp._serialize(cls.id) : [];
          const rawPage = kind === '질문' ? $('#ts-page', wrap).value.trim() : '';
          const page = /^\d+$/.test(rawPage) ? `${rawPage}쪽` : rawPage;
          const r = await rpc('teacher_student_submit', targs({
            p_class_id: cls.id,
            p_student_id: stu.id,
            p_book_id: bookSel.value || null,
            p_kind: kind,
            p_content: content,
            p_round: '',
            p_page: page,
            p_session_date: $('#ts-date', wrap).value || todayISO(),
            p_book_title: '',
            p_topic: kind === '글쓰기' ? $('#ts-topic', wrap).value.trim() : '',
            p_photo_urls: urls,
          }));
          close();
          toast(`${stu.name} 학생 이름으로 ${kind === '질문' ? '질문' : '글'}을 올렸어요`);
          if (typeof o.onSaved === 'function') await o.onSaved(r || {});
          else render();
        } catch (err) { toast(err.message, 'err'); busy(btn, false); }
      });
    }
  });
}

/* ============================================================
   🔒 열람 전용 보호 (2026-12-22 지영님 지시)
   ------------------------------------------------------------
   "화면 열람은 하면서 참고할 수 있게 하고, 다른 자료로 백업하거나 하는 건 못 하게 막아 줘."
   · 일반 고여세 선생님(운영진 is_admin 아님)이 고여세 질문 아카이브에서
     리딩존 연구질문·다른 선생님 질문·다른 반 학생 질문을 화면으로는 읽지만
     드래그 복사·우클릭·인쇄(PDF 저장)는 못 하게 막습니다.
   · 자기 반(class_id ∈ 내 반) 질문·본인 연구질문과 운영진(is_admin) 화면에는 절대 걸지 않습니다.
   · 브라우저 화면 캡처·AI 비전까지 막을 수는 없어서 화면에 열람 전용 안내를 함께 보여 줍니다.
   ============================================================ */
const RO_TOAST_MSG = '열람 전용 자료라 복사·저장이 제한돼 있어요.';
const RO_BADGE_TEXT = '🔒 열람 전용 · 다른 자료로의 복사·백업은 제한돼 있어요.';
const RO_PRINT_TEXT = '열람 전용 자료는 인쇄할 수 없습니다.';
let roToastAt = 0;
function roToast() {
  const now = Date.now();
  if (now - roToastAt < 1200) return;
  roToastAt = now;
  toast(RO_TOAST_MSG);
}
function roHitNode(e) {
  const t = e.target instanceof Element ? e.target : (e.target && e.target.parentElement);
  if (!t) return false;
  if (t.closest('input, textarea, select, [contenteditable="true"]')) return false;
  return !!t.closest('[data-ro="1"]');
}
function roSelectionHits(root) {
  const sel = window.getSelection ? window.getSelection() : null;
  if (!sel || !sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  if (range.collapsed) return false;
  const nodes = root.querySelectorAll('[data-ro="1"]');
  for (let i = 0; i < nodes.length; i += 1) {
    try { if (range.intersectsNode(nodes[i])) return true; } catch (e) { /* 무시 */ }
  }
  const ac = range.commonAncestorContainer;
  const acEl = ac && ac.nodeType === 1 ? ac : (ac && ac.parentElement);
  return !!(acEl && acEl.closest('[data-ro="1"]'));
}
function bindRoGuard(root) {
  if (!root || root.dataset.roGuardBound) return;
  root.dataset.roGuardBound = '1';
  root.addEventListener('contextmenu', (e) => {
    if (roHitNode(e)) { e.preventDefault(); roToast(); }
  });
  const onCopyCut = (e) => {
    if (roSelectionHits(root)) { e.preventDefault(); roToast(); }
  };
  root.addEventListener('copy', onCopyCut);
  root.addEventListener('cut', onCopyCut);
}
/* 인쇄·PDF 저장 막기 — 보호 중인 창이 열려 있으면 인쇄할 때 내용 대신 안내 문구만 나옵니다. */
function startRoPrintGuard(wrap) {
  let note = $('#ro-print-note');
  if (!note) {
    note = el(`<div id="ro-print-note" class="ro-print-only">🔒 ${RO_PRINT_TEXT}</div>`);
    document.body.appendChild(note);
  }
  document.body.classList.add('ro-print-guard');
  const root = $('#modal-root');
  if (!root || !wrap) return;
  const mo = new MutationObserver(() => {
    if (!document.body.contains(wrap)) {
      mo.disconnect();
      if (!$('#modal-root [data-ro="1"]')) {
        document.body.classList.remove('ro-print-guard');
        const n = $('#ro-print-note'); if (n) n.remove();
      }
    }
  });
  mo.observe(root, { childList: true });
}
function roBadgeHtml() { return `<div class="ro-badge">${RO_BADGE_TEXT}</div>`; }

async function openGoyeoseQuestions(opts) {
  const o = opts || {};
  const viewOnly = !isListAdmin();   /* 운영진(대표·운영자, is_admin)은 자유롭게 — 일반 선생님만 보호 */
  let season = o.season || '전체';
  let kind = o.kind || '';
  let book = String(o.book || '').trim();
  let q = '';
  let items = [];
  let seasons = [];
  let kinds = [];
  let lastSync = '';
  let bookOnly = !!book;
  let viewMode = 'season';
  let myClasses = [];
  let pagedMode = null;        /* null=아직 모름, true=서버 페이지 나눔 RPC 사용, false=예전 RPC */
  let boardTotal = 0;          /* 거르개에 맞는 전체 건수 */
  let boardTruncated = false;  /* 거르개 없는 전체 보기에서 서버가 일부만 줄 때 */
  const GQ_BATCH = 120;        /* 한 번에 그리는 질문 수 — 나머지는 ‘더 보기’로 (v125) */
  let shownMax = GQ_BATCH;     /* 지금까지 그린 수 */

  const m = modal(`
    <div class="spread wrap" style="gap:8px">
      <h2 style="margin:0">📚 고여세 질문 모아 보기</h2>
      <button class="btn sm ghost" data-close>닫기</button>
    </div>
    ${viewOnly ? roBadgeHtml() : ''}
    <p class="small muted" style="margin:4px 0 10px">고여세 질문을 <b>시즌별·책별</b>로 모았어요. <b>리딩존 · 교사 연구질문 · 학생질문</b>을 갈라 보고, <b>책 제목</b>을 누르면 그 책 질문만, <b>이름</b>을 누르면 그 아이 이력으로 가요${o.className ? ` · 지금 반: <b>${esc(o.className)}</b>` : ''}.</p>
    <div class="searchbox" style="margin-bottom:8px"><input id="gq-q" placeholder="책 제목·작성자·질문 내용으로 찾기"></div>
    <div class="row wrap" style="gap:6px;margin-bottom:8px">
      <div class="chips" id="gq-kinds" style="margin:0"></div>
    </div>
    <div class="row wrap" style="gap:6px;margin-bottom:8px;align-items:center">
      <div class="chips" id="gq-view" style="margin:0">
        <button type="button" class="chip on" data-gv="season">🗂 시즌별</button>
        <button type="button" class="chip" data-gv="book">📚 책별</button>
      </div>
      <div class="chips" id="gq-seasons" style="margin:0"></div>
    </div>
    <div class="row wrap" style="margin-bottom:10px;gap:6px;align-items:center">
      <div class="searchbox" style="flex:1 1 170px;min-width:140px"><input id="gq-stu" placeholder="🙋 아이 이름으로 찾기"></div>
      <button type="button" class="btn sm ghost" id="gq-stu-go">아이 이력</button>
      <button type="button" class="btn sm primary" id="gq-new">✍️ 연구질문 올리기</button>
      ${isListAdmin() ? '<button type="button" class="btn sm ghost" id="gq-add">＋ 질문 넣기</button>' : ''}
      <span class="tiny muted" id="gq-sync" style="margin-left:auto"></span>
    </div>
    <div id="gq-body"><div class="empty">불러오는 중…</div></div>
    <p class="tiny muted" style="margin:12px 0 0;text-align:right">긴 질문·자료는 <a href="/cafe/#cards" target="_blank" rel="noopener">🗂 고여세 자료실</a>에서도 볼 수 있어요.</p>`, {
    sheetClass: 'sheet-goyeose',
    onMount(wrap, close) {
      const body = $('#gq-body', wrap);
      const chipBox = $('#gq-seasons', wrap);
      const kindBox = $('#gq-kinds', wrap);
      if (viewOnly) { bindRoGuard(wrap); startRoPrintGuard(wrap); }

      const seasonLabel = (s) => (s ? goySeasonLabel(seasons, s) : '시즌 미지정');
      const matchTerm = (v, nq) => String(v || '').replace(/\s+/g, '').toLowerCase().includes(nq);

      const drawKindChips = () => {
        const n = (k) => items.filter((x) => goyQKindOf(x) === k).length;
        const list = [{ key: '', label: '전체', n: items.length }]
          .concat(GOY_QKINDS.map((z) => ({ key: z.key, label: `${z.icon} ${z.label}`, n: n(z.key) })));
        kindBox.innerHTML = list.map((z) => `<button type="button" class="chip ${kind === z.key ? 'on' : ''}" data-qk="${z.key}">${z.label} <b>${z.n}</b></button>`).join('');
        $$('[data-qk]', kindBox).forEach((b) => b.addEventListener('click', () => {
          kind = b.dataset.qk;
          shownMax = GQ_BATCH;
          drawKindChips(); draw();
        }));
      };

      const drawChips = () => {
        const list = [{ season: '전체' }].concat(seasons.slice().sort((a, b) => (b.seq || 0) - (a.seq || 0)));
        chipBox.innerHTML = list.map((s) => `<button type="button" class="chip ${season === s.season ? 'on' : ''}" data-se="${esc(s.season)}">${s.season === '전체' ? '전체 시즌' : esc(s.season)}</button>`).join('');
        $$('[data-se]', chipBox).forEach((b) => b.addEventListener('click', () => {
          season = b.dataset.se;
          drawChips();
          if (pagedMode) reloadFromServer(); else draw();
        }));
      };

      const itemHTML = (x, inBookView) => {
        const mineCls = x.class_id && myClasses.some((c) => String(c.id) === String(x.class_id));
        const isTeacherQ = String(x.author_name || '').trim() === TEACHER_WRITER;
        const canEditHere = x.source === 'app' && isTeacherQ && mineCls;
        /* 내 반 질문은 보호하지 않고, 카페 질문·다른 반 질문만 열람 전용으로 표시 */
        const roItem = viewOnly && !(x.source === 'app' && mineCls);
        const foot = x.source === 'app'
          ? `<div class="gq-foot">
              <span class="tiny muted">${canEditHere ? '내가 올린 연구질문' : '분류는 작성자로 정해져요'}</span>
              ${canEditHere
                ? `<button type="button" class="btn sm ghost" data-gq-edit="${esc(x.id)}">✏️ 수정</button>
                   <button type="button" class="btn sm ghost" data-gq-del="${esc(x.id)}" style="color:var(--rose)">삭제</button>`
                : ''}
            </div>`
          : `<div class="gq-foot">
              <span class="tiny muted">분류</span>
              <div class="gq-kindbar" role="group" aria-label="질문 분류 바꾸기">
                ${GOY_QKINDS.filter((z) => GOY_SETTABLE_KINDS.indexOf(z.key) >= 0)
                  .slice().sort((a, b) => (a.key === '학생' ? -1 : b.key === '학생' ? 1 : a.key === '교사' ? -1 : 1))
                  .map((z) => `<button type="button" class="gq-kchip${goyQKindOf(x) === z.key ? ' on' : ''}" data-gq-kind="${z.key}" data-gq-id="${esc(x.id)}" title="${esc(z.hint)}">${z.icon} ${z.key}</button>`).join('')}
              </div>
              ${o.classId && !(x.source === 'app' && String(x.class_id) === String(o.classId))
                ? `<button type="button" class="btn sm ghost" data-gq-copy="${esc(x.id)}" data-gq-src="${esc(x.source)}">＋ 이 반에 담기</button>`
                : ''}
            </div>`;
        return `
          <div class="gq-q${roItem ? ' ro-item' : ''}"${roItem ? ' data-ro="1"' : ''}>
            <div class="gq-meta">
              ${goyQKindTag(x)}
              ${x.page ? `<span class="tag">📄 ${esc(goyPageLabel(x.page))}</span>` : ''}
              ${goyIsResearch(x) && goyQKindOf(x) !== '리딩존' ? '<span class="tag research">&lt;연구질문&gt;</span>' : ''}
              ${goyAuthorHTML(x)}
              ${x.book_title
                ? (inBookView ? '' : `<button type="button" class="gq-book" data-gq-book="${esc(x.book_title)}" title="이 책 질문만 보기">📖 ${esc(x.book_title)}</button>`)
                : '<span class="muted">책 미지정</span>'}
              ${x.session_date ? `<span>${fmtDate(x.session_date)}</span>` : ''}
              ${x.source === 'cafe' ? '<span class="tag">카페</span>' : (x.source === 'manual' ? '<span class="tag">직접 넣음</span>' : (x.class_name ? `<span class="tag navy">${esc(x.class_name)}</span>` : ''))}
              ${viewMode === 'book' && x.season ? `<span class="tag green">${esc(seasonLabel(x.season))}</span>` : ''}
            </div>
            <div class="gq-text">${nl2br(x.content || '')}</div>
            ${foot}
          </div>`;
      };

      const draw = () => {
        const nq = String(q || '').replace(/\s+/g, '').toLowerCase();
        const list = items.filter((x) => {
          if (season !== '전체' && (x.season || '') !== season) return false;
          if (kind && goyQKindOf(x) !== kind) return false;
          if (bookOnly && goyNormTitle(x.book_title) !== goyNormTitle(book)) return false;
          if (!nq) return true;
          return [x.content, x.book_title, x.author_name, x.teacher_name].some((v) => matchTerm(v, nq));
        });
        $$('#gq-view [data-gv]', wrap).forEach((b) => b.classList.toggle('on', b.dataset.gv === viewMode));
        if (!list.length) {
          body.innerHTML = `<div class="card empty"><span class="ico">🌿</span>${items.length
            ? '찾는 질문이 없어요. 다른 시즌·종류나 다른 말로 찾아보세요.'
            : '아직 고여세 질문이 없어요.<br><span class="small muted">고여세 반의 [질문·글]에서 질문을 남기거나 ✍️ 연구질문 올리기로 선생님 연구질문을 올리면 여기에 시즌별로 모입니다.</span>'}</div>`;
          return;
        }
        const bySeason = {};
        list.forEach((x) => { const k = x.season || ''; (bySeason[k] = bySeason[k] || []).push(x); });
        const seasonKeys = Object.keys(bySeason).sort((a, b) => {
          const sa = (seasons.find((s) => s.season === a) || {}).seq || 0;
          const sb = (seasons.find((s) => s.season === b) || {}).seq || 0;
          return sb - sa || String(a).localeCompare(String(b), 'ko');
        });
        const kindCount = (arr, k) => arr.filter((x) => goyQKindOf(x) === k).length;
        const seasonCount = new Set(list.map((x) => x.season || '')).size;
        const bookInfo = bookOnly
          ? `<div class="card flat gq-bookbar">
              <div class="spread wrap" style="gap:8px;align-items:center">
                <div style="min-width:0"><span class="tiny muted">책으로 보고 있어요</span>
                  <div class="gq-bookbar-t">📖 ${esc(book || '책 제목 없음')}</div>
                  <div class="tiny muted">질문 ${list.length}개 · 시즌 ${seasonCount}개 · 🌿 ${kindCount(list, '리딩존')} · ✍️ ${kindCount(list, '교사')} · 🙋 ${kindCount(list, '학생')}</div>
                </div>
                <button type="button" class="btn sm ghost" id="gq-book-off">책 거르기 해제</button>
              </div>
            </div>` : '';

        let budget = shownMax;
        const take = (arr) => {
          if (budget <= 0) return [];
          const part = arr.slice(0, budget);
          budget -= part.length;
          return part;
        };
        let groupsHtml = '';
        if (viewMode === 'book') {
          const byBook = {};
          const titleOf = {};
          list.forEach((x) => {
            const k = goyNormTitle(x.book_title) || '__none';
            if (!byBook[k]) { byBook[k] = []; titleOf[k] = String(x.book_title || '').trim(); }
            byBook[k].push(x);
          });
          const bookKeys = Object.keys(byBook).sort((a, b) => {
            const la = byBook[a].reduce((m, x) => { const d = String(x.session_date || x.created_at || '').slice(0, 10); return d > m ? d : m; }, '');
            const lb = byBook[b].reduce((m, x) => { const d = String(x.session_date || x.created_at || '').slice(0, 10); return d > m ? d : m; }, '');
            if (la !== lb) return lb.localeCompare(la);
            return String(titleOf[a] || '책 미지정').localeCompare(String(titleOf[b] || '책 미지정'), 'ko');
          });
          groupsHtml = bookKeys.map((k) => {
            const arr = byBook[k];
            const part = take(arr);
            if (!part.length) return '';
            const sc = new Set(arr.map((x) => x.season || '')).size;
            return `
            <div class="gq-season">
              <h3 class="gq-season-h">📖 ${esc(titleOf[k] || '책 미지정')} <span class="tiny muted">${arr.length}개${sc ? ` · 시즌 ${sc}개` : ''}</span>
                <span class="tiny muted">· 🌿 ${kindCount(arr, '리딩존')} · ✍️ ${kindCount(arr, '교사')} · 🙋 ${kindCount(arr, '학생')}</span>
              </h3>
              <div class="stack gq-list">${part.map((x) => itemHTML(x, true)).join('')}</div>
            </div>`;
          }).join('');
        } else {
          groupsHtml = seasonKeys.map((k) => {
            const arr = bySeason[k];
            const part = take(arr);
            if (!part.length) return '';
            return `
            <div class="gq-season">
              <h3 class="gq-season-h">${k ? esc(seasonLabel(k)) : '시즌 미지정'} <span class="tiny muted">${arr.length}개</span>
                ${arr.filter((x) => x.book_title).length ? `<span class="tiny muted">· 책 ${new Set(arr.map((x) => goyNormTitle(x.book_title)).filter(Boolean)).size}권</span>` : ''}
              </h3>
              <div class="stack gq-list">${part.map((x) => itemHTML(x, false)).join('')}</div>
            </div>`;
          }).join('');
        }
        const remain = Math.max(0, list.length - shownMax);
        const moreHTML = remain ? `<div style="text-align:center;margin:14px 0 4px">
            <button type="button" class="btn sm" id="gq-more">더 보기 <span class="tiny muted">(${remain.toLocaleString('ko-KR')}개 남음)</span></button>
          </div>` : '';

        body.innerHTML = `
          ${bookInfo}
          ${boardTruncated ? `<div class="ro-note">전체 ${boardTotal.toLocaleString('ko-KR')}건 중 최근 ${items.length}건만 불러왔어요. 시즌을 고르거나 검색어를 넣으면 그 안에서 찾아볼 수 있어요.</div>` : ''}
          <p class="tiny muted" style="margin:0 0 8px">질문 ${list.length}개 · ${viewMode === 'book'
            ? `책 ${new Set(list.map((x) => goyNormTitle(x.book_title) || '__none')).size}권`
            : `시즌 ${seasonKeys.length}개`} · 🌿 리딩존 ${kindCount(list, '리딩존')} · ✍️ 교사 ${kindCount(list, '교사')} · 🙋 학생 ${kindCount(list, '학생')}</p>
          ${groupsHtml}
          ${moreHTML}`;

        const off = $('#gq-book-off', body);
        if (off) off.addEventListener('click', () => {
          bookOnly = false; book = '';
          shownMax = GQ_BATCH;
          if (pagedMode) reloadFromServer(); else draw();
        });
        const moreBtn = $('#gq-more', body);
        if (moreBtn) moreBtn.addEventListener('click', () => { shownMax += GQ_BATCH; draw(); });

        $$('[data-gq-book]', body).forEach((btn) => btn.addEventListener('click', async () => {
          book = btn.dataset.gqBook || '';
          bookOnly = true;
          if (pagedMode) await reloadFromServer(); else draw();
          const bar = $('.gq-bookbar', body);
          if (bar) bar.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }));
        $$('[data-gq-stu]', body).forEach((btn) => btn.addEventListener('click', () => {
          openGoyeoseStudentByName(btn.dataset.gqStu);
        }));

        $$('[data-gq-kind]', body).forEach((btn) => btn.addEventListener('click', async () => {
          const id = btn.dataset.gqId;
          const k = btn.dataset.gqKind;
          const it = items.find((x) => String(x.id) === String(id));
          if (!it || goyQKindOf(it) === k) return;
          busy(btn, true);
          try {
            await rpc('goyeose_question_set_kind', targs({ p_id: id, p_kind: k }), 20000);
            it.question_kind = k;
            drawKindChips();
            draw();
            toast(`${k} 질문으로 바꿨어요`);
          } catch (e) { toast(e.message, 'err'); busy(btn, false); }
        }));

        $$('[data-gq-copy]', body).forEach((btn) => btn.addEventListener('click', async () => {
          busy(btn, true);
          try {
            const fn = btn.dataset.gqSrc === 'cafe' ? 'goyeose_question_to_class' : 'goyeose_question_copy';
            const args = btn.dataset.gqSrc === 'cafe'
              ? targs({ p_question_id: btn.dataset.gqCopy, p_class_id: o.classId })
              : targs({ p_writing_id: btn.dataset.gqCopy, p_class_id: o.classId });
            const r = await rpc(fn, args);
            if (r && r.copied) {
              toast(`${r.class_name || '이 반'}에 담았어요 · 질문·글에서 볼 수 있어요`);
              try { if (o.onCopied) o.onCopied(); } catch (e2) { /* 다음 화면 갱신 */ }
            } else {
              toast((r && r.reason) || '이미 담겨 있어요');
            }
          } catch (e) { toast(e.message, 'err'); }
          busy(btn, false);
        }));

        /* 내가 고여세 반에 올린 연구질문만 — 그 자리에서 고치거나 지웁니다 */
        $$('[data-gq-edit]', body).forEach((btn) => btn.addEventListener('click', async () => {
          const it = items.find((x) => String(x.id) === String(btn.dataset.gqEdit));
          if (!it) return;
          const cls = myClasses.find((c) => String(c.id) === String(it.class_id));
          if (!cls) { toast('이 반의 선생님만 고칠 수 있어요.', 'err'); return; }
          busy(btn, true);
          try {
            const rows = await rpc('class_writings', targs({ p_class_id: cls.id }));
            const row = (rows || []).find((w) => String(w.id) === String(it.id));
            if (!row) throw new Error('질문을 찾을 수 없어요.');
            busy(btn, false);
            openResearchQuestionForm({
              mode: 'edit', cls: cls, writing: row,
              onSaved: () => {
                load();
                try { if (o.onCopied) o.onCopied(); } catch (e2) { /* 아래 화면 갱신 */ }
              },
            });
          } catch (e) { toast(e.message, 'err'); busy(btn, false); }
        }));
        $$('[data-gq-del]', body).forEach((btn) => btn.addEventListener('click', async () => {
          if (!(await modalConfirm('이 연구질문을 지울까요?', '되돌릴 수 없어요.', '지우기', true))) return;
          busy(btn, true);
          try {
            await rpc('writing_delete', targs({ p_writing_id: btn.dataset.gqDel }));
            toast('연구질문을 지웠어요');
            load();
            try { if (o.onCopied) o.onCopied(); } catch (e2) { /* 아래 화면 갱신 */ }
          } catch (e) { toast(e.message, 'err'); busy(btn, false); }
        }));
      };

      const PAGE = 50;
      /* 서버 페이지 나눔 RPC(goyeose_question_board[p_limit·p_offset] — 2026-12-22 SQL)가
         적용되면 50건씩 나춰 받고, 아직이면(예전 RPC) 한 번에 받습니다.
         일반 선생님은 거르개 없는 전체 보기에서 최대 200건까지만 받습니다(통째 덤프 방지).
         운영진(is_admin)은 1회 5,000건이 허용되므로 페이지 전64도 없이 한 번에 받습니다 (v125). */
      const fetchBoardPages = async (flt) => {
        const base = {};
        if (flt.season && flt.season !== '전체') base.p_season = flt.season;
        if (flt.q) base.p_q = flt.q;
        if (flt.book) base.p_book = flt.book;
        if (pagedMode !== false) {
          try {
            if (isListAdmin()) {
              /* 운영진: p_limit 5000 한 번 호출 (기존 50건×38번 → 1번) */
              const r = await rpc('goyeose_question_board', targs(Object.assign({ p_limit: 5000, p_offset: 0 }, base)), 40000);
              if (!r || !Object.prototype.hasOwnProperty.call(r, 'total')) {
                const err = new Error('legacy'); err.legacy = true; throw err;
              }
              pagedMode = true;
              return { res: r, items: r.items || [], paged: true };
            }
            const all = [];
            let meta = null;
            let off = 0;
            for (let i = 0; i < 60; i += 1) {            /* 최대 3,000건 */
              const r = await rpc('goyeose_question_board', targs(Object.assign({ p_limit: PAGE, p_offset: off }, base)), 40000);
              if (!r || !Object.prototype.hasOwnProperty.call(r, 'total')) {
                const err = new Error('legacy'); err.legacy = true; throw err;
              }
              pagedMode = true;
              meta = r;
              all.push.apply(all, r.items || []);
              if (!r.has_more) break;
              const got = (r.items || []).length;
              if (!got) break;
              off += got;
            }
            return { res: meta || {}, items: all, paged: true };
          } catch (e) {
            if (!e.legacy && !/p_limit|p_offset|Could not find|schema cache|function/i.test(String(e.message || ''))) throw e;
            pagedMode = false;
          }
        }
        const r = await rpc('goyeose_question_board', targs(), 40000);
        return { res: r || {}, items: (r && r.items) || [], paged: false };
      };

      const loadWith = async (flt) => {
        const f = Object.assign({ season: '', q: '', book: '' }, flt || {});
        body.innerHTML = '<div class="empty">불러오는 중…</div>';
        try {
          const [pack, ss, clsList] = await Promise.all([
            fetchBoardPages(f),
            goySeasons(),
            rpc('class_list', targs()).catch(() => store.classes || []),
          ]);
          const res = pack.res || {};
          items = pack.items || [];
          seasons = res.seasons || ss || [];
          kinds = res.kinds || [];
          lastSync = (res.status && res.status.last_sync) || '';
          myClasses = Array.isArray(clsList) ? clsList : (store.classes || []);
          boardTotal = Number(res.total != null ? res.total : items.length);
          boardTruncated = !!(pack.paged && res.truncated);
          shownMax = GQ_BATCH;
        } catch (e) {
          body.innerHTML = `<div class="card empty">${esc(e.message)}</div>`;
          return;
        }
        const sy = $('#gq-sync', wrap);
        if (sy) sy.textContent = lastSync ? `시트 동기화 ${lastSync}` : '';
        drawChips();
        drawKindChips();
        draw();
      };
      const reloadFromServer = () => loadWith({
        season: season === '전체' ? '' : season,
        q: q,
        book: bookOnly ? book : '',
      });
      const load = () => loadWith({});

      $('#gq-q', wrap).addEventListener('input', debounce((e) => {
        q = e.target.value.trim();
        shownMax = GQ_BATCH;
        if (pagedMode) reloadFromServer(); else draw();
      }, 220));
      const stuGo = () => {
        const nm = String($('#gq-stu', wrap).value || '').trim();
        if (!nm) { toast('아이 이름을 넣어 주세요.'); return; }
        openGoyeoseStudentByName(nm);
      };
      $('#gq-stu-go', wrap).addEventListener('click', stuGo);
      $('#gq-stu', wrap).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); stuGo(); } });
      $$('#gq-view [data-gv]', wrap).forEach((b) => b.addEventListener('click', () => {
        viewMode = b.dataset.gv === 'book' ? 'book' : 'season';
        shownMax = GQ_BATCH;
        draw();
      }));
      const newBtn = $('#gq-new', wrap);
      if (newBtn) newBtn.addEventListener('click', async () => {
        let clsList = myClasses;
        if (!clsList.length) {
          try { clsList = await rpc('class_list', targs()) || []; } catch (e) { clsList = store.classes || []; }
          myClasses = clsList;
        }
        const goyCls = (clsList || []).filter((c) => c && c.is_goyeose);
        if (!goyCls.length) {
          toast('고여세 반을 먼저 만들면 연구질문을 올릴 수 있어요. (반 정보 수정 → 고여세 그룹 반으로 지정)', 'err');
          return;
        }
        const preset = goyCls.find((c) => String(c.id) === String(o.classId)) || (goyCls.length === 1 ? goyCls[0] : null);
        openResearchQuestionForm({
          classes: goyCls, cls: preset,
          onSaved: () => {
            load();
            try { if (o.onCopied) o.onCopied(); } catch (e2) { /* 아래 화면 갱신 */ }
          },
        });
      });
      const addBtn = $('#gq-add', wrap);
      if (addBtn) addBtn.addEventListener('click', () => openGoyeoseQuestionAdd(load, season));
      load();
    },
  });
  return m;
}

/* ============================================================
   📊 고여세 질문 업로드 현황 — 대표 선생님(관리자) 전용 출석부 (2026-12-22)
   ------------------------------------------------------------
   지영님 요청: "고여세 시즌동안 교사들이 본인 연구질문과 학생들 질문을
   정리해서 올려야 하는데, 한 시즌동안 단계의 책에 질문 업로드 여부를
   관리자가 출석확인하듯 확인 가능하면 좋겠어. 어느 반 어느 선생님이
   몇 번 올렸는지."
   · 서버 RPC goyeose_question_status (대표 선생님만) — 모든 선생님의
     고여세 반·반 책(class_books)·질문(writings kind='질문')을 돌려줍니다.
   · 작성자 '교사 질문'(또는 예전 '공통') → 교사 연구질문, 그 밖 → 학생질문.
   · 행 = 고여세 반(반 이름·담당 선생님·요약), 열 = 그 반의 회차별 책.
     반마다 책이 달라 칸 안에 책 제목을 함께 보여 줍니다.
   · 칸을 누르면 그 반·그 책에 올라온 질문을 아래에 펼쳐 보여 줍니다.
   ============================================================ */
const QS_STAGE_GROUPS = ['새싹', '나무', '열매', '우리고전', '한국사', '세계사'];
function qsStageGroupOf(cls) {
  const raw = String((cls && (cls.goyeose_stage || cls.stage || cls.name)) || '');
  const key = goyMatStageKey(raw) || raw;
  if (key.indexOf('새싹') >= 0) return '새싹';
  if (key.indexOf('나무') >= 0) return '나무';
  if (key.indexOf('열매') >= 0) return '열매';
  if (key.indexOf('우리고전') >= 0) return '우리고전';
  if (key.indexOf('한국사') >= 0) return '한국사';
  if (key.indexOf('세계사') >= 0) return '세계사';
  return String(key || '기타').split(/\s+/)[0] || '기타';
}
function qsNormTitle(t) {
  return String(t || '').toLowerCase().replace(/\s+/g, '').replace(/[·.,:;'"“”‘’《》〈〉<>()\[\]\-–—_/\\~!?]+/g, '');
}
function qsStageOrder(name) {
  const i = QS_STAGE_GROUPS.indexOf(name);
  return i < 0 ? 99 : i;
}

async function openGoyeoseUploadStatus(opts) {
  const o = opts || {};
  if (!isListAdmin()) { toast(ADMIN_ONLY_WORD, 'err'); return null; }
  let season = o.season || '';              /* '' = 아직 안 정함 → 반이 있는 가장 최근 시즌 */
  let stage = o.stage || '전체';
  let mode = (o.mode === 'teacher' || o.mode === 'student') ? o.mode : 'all';
  let data = null;
  let errMsg = '';
  let detailKey = '';
  let calc = {};                            /* 반 id → { books, byBook:[{t,s,items}], extra:[…] } */

  const m = modal(`
    <div class="spread wrap" style="gap:8px">
      <div>
        <span class="kicker muted small">운영진 전용 · 출석 확인</span>
        <h2 style="margin:2px 0 0">📊 고여세 질문 업로드 현황</h2>
      </div>
      <div class="row" style="gap:6px">
        <button type="button" class="btn sm ghost" id="qs-refresh">↻ 새로고침</button>
        <button type="button" class="btn sm ghost" data-close>닫기</button>
      </div>
    </div>
    <p class="small muted" style="margin:6px 0 10px">고여세 시즌 동안 각 반 선생님이 <b>단계의 책마다</b> 연구질문·학생 질문을 올렸는지 출석부처럼 봅니다. <b>칸을 누르면</b> 그 반·그 책에 올라온 질문을 바로 볼 수 있어요.</p>
    <div class="qs-filters">
      <div class="qs-frow"><span class="qs-flabel">시즌</span><div class="chips" id="qs-seasons" style="margin:0"></div></div>
      <div class="qs-frow"><span class="qs-flabel">단계</span><div class="chips" id="qs-stages" style="margin:0"></div></div>
      <div class="qs-frow"><span class="qs-flabel">표시</span><div class="chips" id="qs-modes" style="margin:0">
        <button type="button" class="chip" data-qs-mode="all">전체</button>
        <button type="button" class="chip" data-qs-mode="teacher">✍️ 연구질문</button>
        <button type="button" class="chip" data-qs-mode="student">🙋 학생질문</button>
      </div></div>
    </div>
    <div id="qs-summary" class="qs-summary"></div>
    <div id="qs-body"><div class="empty">불러오는 중…</div></div>
    <div id="qs-detail"></div>`, {
    sheetClass: 'sheet-qstatus',
    onMount(wrap, close) {
      const body = $('#qs-body', wrap);
      const sumBox = $('#qs-summary', wrap);
      const detBox = $('#qs-detail', wrap);
      const seasonBox = $('#qs-seasons', wrap);
      const stageBox = $('#qs-stages', wrap);
      const modeBox = $('#qs-modes', wrap);

      const modeN = (x) => (mode === 'teacher' ? x.t : mode === 'student' ? x.s : x.t + x.s);
      const modeLabel = () => (mode === 'teacher' ? '연구질문' : mode === 'student' ? '학생질문' : '전체');
      const seasonLabel = (s) => {
        const z = ((data && data.seasons) || []).find((x) => x.season === s);
        return z && z.term ? `${s} · ${z.term}` : s;
      };

      const drawChips = () => {
        const bs = ((data && data.by_season) || []).filter((x) => x.season);
        const allN = bs.reduce((a, x) => a + (Number(x.n) || 0), 0);
        const slist = [{ season: '전체', n: allN }].concat(bs.map((x) => ({ season: x.season, n: x.n })));
        seasonBox.innerHTML = slist.map((x) => `<button type="button" class="chip ${season === x.season ? 'on' : ''}" data-qs-season="${esc(x.season)}" title="${x.season === '전체' ? '모든 시즌' : esc(seasonLabel(x.season))}">${x.season === '전체' ? '전체 시즌' : esc(x.season)} <b>${x.n || 0}</b></button>`).join('');

        const classes = (data && data.classes) || [];
        const cnt = {};
        classes.forEach((c) => { const g = qsStageGroupOf(c); cnt[g] = (cnt[g] || 0) + 1; });
        stageBox.innerHTML = ['전체'].concat(QS_STAGE_GROUPS).map((g) => {
          const n = g === '전체' ? classes.length : (cnt[g] || 0);
          return `<button type="button" class="chip ${stage === g ? 'on' : ''}" data-qs-stage="${g}">${g === '전체' ? '전체' : esc(g)} <b>${n}</b></button>`;
        }).join('');

        $$('[data-qs-mode]', modeBox).forEach((b) => b.classList.toggle('on', b.dataset.qsMode === mode));
      };

      const drawSummary = (shown) => {
        let totBooks = 0, upBooks = 0, tTot = 0, sTot = 0;
        const emptyCls = [];
        shown.forEach((c) => {
          const cc = calc[String(c.id)] || { byBook: [], extra: [] };
          let ct = 0, cs = 0;
          cc.byBook.forEach((b) => { totBooks++; if (modeN(b) > 0) upBooks++; ct += b.t; cs += b.s; });
          cc.extra.forEach((q) => { if (q.teacher_q) ct++; else cs++; });
          tTot += ct; sTot += cs;
          if (modeN({ t: ct, s: cs }) === 0) emptyCls.push(c);
        });
        const rate = totBooks ? Math.round((upBooks / totBooks) * 100) : 0;
        const missBooks = totBooks - upBooks;
        const noBooks = totBooks === 0 && shown.length > 0;
        const teachers = Array.from(new Set(shown.map((c) => String(c.teacher_name || '').trim()).filter(Boolean)));
        const inSeason = ((data && data.classes) || []);
        const withCls = new Set(inSeason.map((c) => String(c.teacher_name || '').trim()));
        const noCls = ((data && data.teachers) || []).map((t) => t.name).filter((n) => n && !withCls.has(String(n).trim()));

        const missHtml = noBooks
          ? '아직 반 책 목록이 없는 반이 있어요 (반 정보 수정 → 단계를 고르면 책이 들어와요)'
          : (missBooks || emptyCls.length
            ? `아직 질문이 없는 책 <b>${missBooks}권</b>${emptyCls.length ? ` · 시작 전인 반 <b>${emptyCls.length}개</b>` : ''}
             ${emptyCls.length ? `<span style="display:block;margin-top:2px">${esc(emptyCls.slice(0, 4).map((c) => `${c.teacher_name || ''} ${c.stage || c.name}`.trim()).join(', '))}${emptyCls.length > 4 ? ` 외 ${emptyCls.length - 4}개` : ''}</span>` : ''}`
            : '모든 반·책에 질문이 올라왔어요');

        sumBox.innerHTML = `
          <div class="qs-card"><span class="qs-cl">🏫 고여세 반</span><b>${shown.length}<small>개 반</small></b><span class="qs-cd">선생님 ${teachers.length}명${stage !== '전체' ? ` · ${esc(stage)} 단계` : ''}</span></div>
          <div class="qs-card ${upBooks ? 'upload' : ''}"><span class="qs-cl">📈 업로드 완료율</span><b>${rate}<small>%</small></b><span class="qs-cd">${upBooks}/${totBooks}권 · ${esc(modeLabel())}</span></div>
          <div class="qs-card"><span class="qs-cl">✍️ 연구질문</span><b>${tTot}<small>건</small></b><span class="qs-cd">선생님이 올린 연구질문</span></div>
          <div class="qs-card"><span class="qs-cl">🙋 학생질문</span><b>${sTot}<small>건</small></b><span class="qs-cd">아이들이 올린 질문</span></div>
          <div class="qs-card miss ${noBooks ? 'warn' : ((missBooks || emptyCls.length) ? 'warn' : 'done')}"><span class="qs-cl">${noBooks ? '⚠️ 반 책 없음' : ((missBooks || emptyCls.length) ? '⚠️ 미업로드' : '🎉 모두 업로드')}</span><b>${noBooks ? '책 0권' : ((missBooks || emptyCls.length) ? missBooks + '<small>권 남음</small>' : '완료')}</b><span class="qs-cd">${missHtml}</span></div>
          ${noCls.length ? `<div class="qs-note">🌿 ${season && season !== '전체' ? '이 시즌 ' : ''}반이 아직 없는 고여세 선생님 ${noCls.length}명 · ${esc(noCls.join(', '))}</div>` : ''}`;
      };

      const badgeHtml = (x) => {
        const n = modeN(x);
        if (!n) return '<span class="qs-badge zero">—</span>';
        let label;
        if (mode === 'teacher') label = `✅ ${x.t}`;
        else if (mode === 'student') label = `✅ ${x.s}`;
        else if (x.t && x.s) label = `연${x.t}·학${x.s}`;
        else if (x.t) label = `연${x.t}`;
        else label = `학${x.s}`;
        return `<span class="qs-badge has">${label}</span>`;
      };

      const drawDetail = () => {
        if (!detailKey || !data) { detBox.innerHTML = ''; return; }
        const sep = detailKey.lastIndexOf('|');
        const cid = detailKey.slice(0, sep), jkey = detailKey.slice(sep + 1);
        const c = ((data.classes) || []).find((x) => String(x.id) === cid);
        const cc = c ? calc[cid] : null;
        if (!c || !cc) { detBox.innerHTML = ''; return; }
        const isExtra = jkey === 'extra';
        const j = Number(jkey);
        const book = isExtra ? null : cc.books[j];
        if (!book && !isExtra) { detBox.innerHTML = ''; return; }
        const rawItems = isExtra ? cc.extra : ((cc.byBook[j] || {}).items || []);
        const allT = rawItems.filter((q) => q.teacher_q).length;
        const allS = rawItems.length - allT;
        const list = mode === 'all' ? rawItems : rawItems.filter((q) => (mode === 'teacher' ? q.teacher_q : !q.teacher_q));
        const title = isExtra ? '목록에 없는 책의 질문' : book.title;
        const dt = book && book.read_on ? fmtDate(book.read_on) : '';
        const qHtml = (q) => {
          const who = q.teacher_q
            ? `<b class="gq-teacher">${esc(c.teacher_name || '선생님')} 선생님</b>`
            : `<b>${esc(q.author_name || '이름 없음')}</b>`;
          return `<div class="gq-q qs-q">
            <div class="gq-meta">
              <span class="tag qkind ${q.teacher_q ? 'navy' : 'green'}">${q.teacher_q ? '✍️ 교사 연구질문' : '🙋 학생질문'}</span>
              ${who}
              ${isExtra && q.book_title ? `<span class="tag">📖 ${esc(q.book_title)}</span>` : ''}
              ${q.page ? `<span class="tag">📄 ${esc(goyPageLabel(q.page))}</span>` : ''}
              ${q.session_date ? `<span>${fmtDate(q.session_date)}</span>` : ''}
            </div>
            <div class="gq-text">${nl2br(q.content || '')}</div>
          </div>`;
        };
        detBox.innerHTML = `
          <div class="card flat qs-detail">
            <div class="spread wrap" style="gap:8px">
              <div style="min-width:0">
                <div class="tiny muted">${esc(c.name)} · ${esc(c.teacher_name || '')} 선생님</div>
                <div class="qs-detail-title">📖 ${esc(title)}</div>
                <div class="tiny muted">${dt ? dt + ' · ' : ''}✍️ 연구질문 ${allT}개 · 🙋 학생질문 ${allS}개${mode !== 'all' ? ` · 지금 <b>${esc(modeLabel())}</b>만 보는 중` : ''}</div>
              </div>
              <button type="button" class="btn sm ghost" id="qs-detail-x">닫기</button>
            </div>
            <div class="qs-qlist">
              ${list.length
                ? list.map(qHtml).join('')
                : `<p class="small muted" style="margin:10px 0 2px">${rawItems.length
                    ? `이 표시(${esc(modeLabel())})에 해당하는 질문은 없어요. 표시를 <b>전체</b>로 바꾸면 ${rawItems.length}건이 보여요.`
                    : '아직 이 책에 올라온 질문이 없어요.'}</p>`}
            </div>
          </div>`;
        const xb = $('#qs-detail-x', detBox);
        if (xb) xb.addEventListener('click', () => { detailKey = ''; draw(); });
      };

      const draw = () => {
        if (!data) {
          sumBox.innerHTML = '';
          detBox.innerHTML = '';
          body.innerHTML = `<div class="card empty">⚠️ ${esc(errMsg || '현황을 불러오지 못했어요.')}</div>`;
          return;
        }
        const classes = (data.classes || []).slice().sort((a, b) => {
          const ga = qsStageOrder(qsStageGroupOf(a)), gb = qsStageOrder(qsStageGroupOf(b));
          return ga - gb
            || String(a.stage || a.name || '').localeCompare(String(b.stage || b.name || ''), 'ko')
            || String(a.teacher_name || '').localeCompare(String(b.teacher_name || ''), 'ko')
            || String(a.name || '').localeCompare(String(b.name || ''), 'ko');
        });
        const shown = stage === '전체' ? classes : classes.filter((c) => qsStageGroupOf(c) === stage);

        calc = {};
        shown.forEach((c) => {
          const books = c.books || [];
          const byBook = books.map(() => ({ t: 0, s: 0, items: [] }));
          const extra = [];
          (c.questions || []).forEach((q) => {
            let idx = -1;
            if (q.book_id) idx = books.findIndex((b) => b.book_id && String(b.book_id) === String(q.book_id));
            if (idx < 0) {
              const k = qsNormTitle(q.book_title);
              if (k) idx = books.findIndex((b) => qsNormTitle(b.title) === k);
            }
            if (idx < 0) extra.push(q);
            else { if (q.teacher_q) byBook[idx].t++; else byBook[idx].s++; byBook[idx].items.push(q); }
          });
          calc[String(c.id)] = { books, byBook, extra };
        });

        drawChips();
        drawSummary(shown);

        if (!shown.length) {
          body.innerHTML = `<div class="card empty"><span class="ico">🌿</span>${classes.length
            ? '이 단계에는 고여세 반이 없어요. 다른 단계나 <b>전체</b>를 눌러 보세요.'
            : `이 시즌에 만든 고여세 반이 아직 없어요.<br><span class="small muted">선생님들이 [내 반]에서 고여세 반을 만들면(또는 반 정보 수정에서 <b>고여세 그룹 반으로 지정</b>하면) 여기에 반·책·질문 현황이 나타납니다.</span>`}</div>`;
          drawDetail();
          return;
        }

        const maxBooks = shown.reduce((mx, c) => Math.max(mx, ((calc[String(c.id)] || {}).books || []).length), 0);
        const titleKey = (c) => (((calc[String(c.id)] || {}).books) || []).map((b) => qsNormTitle(b.title)).join('|');
        const sameTitles = maxBooks > 0 && shown.every((c) => (((calc[String(c.id)] || {}).books) || []).length === maxBooks && titleKey(c) === titleKey(shown[0]));
        const firstBooks = maxBooks ? (((calc[String(shown[0].id)] || {}).books) || []) : [];

        let head = `<tr><th class="qs-th-l qs-sticky">반 · 담당 선생님</th>`;
        for (let j = 0; j < maxBooks; j++) {
          head += sameTitles
            ? `<th class="qs-th-b qs-th-title" title="${esc(firstBooks[j].title)}">${esc(firstBooks[j].title)}</th>`
            : `<th class="qs-th-b" title="회차 순 책 ${j + 1}">회차 ${j + 1}</th>`;
        }
        head += '</tr>';

        const rows = shown.map((c) => {
          const cc = calc[String(c.id)] || { books: [], byBook: [], extra: [] };
          const books = cc.books || [];
          let ct = 0, cs = 0;
          cc.byBook.forEach((b) => { ct += b.t; cs += b.s; });
          cc.extra.forEach((q) => { if (q.teacher_q) ct++; else cs++; });
          const clsN = mode === 'teacher' ? ct : mode === 'student' ? cs : ct + cs;
          const upN = cc.byBook.filter((b) => modeN(b) > 0).length;
          const grp = qsStageGroupOf(c);
          let tds = '';
          for (let j = 0; j < maxBooks; j++) {
            const b = books[j];
            if (!b) { tds += '<td class="qs-td qs-na"></td>'; continue; }
            const x = cc.byBook[j] || { t: 0, s: 0, items: [] };
            const n = modeN(x);
            const key = `${c.id}|${j}`;
            const on = detailKey === key;
            const dt = b.read_on ? fmtDate(b.read_on) : '';
            const tip = `${b.title}${dt ? ' · ' + dt : ''} · ${n ? (mode === 'teacher' ? `연구질문 ${x.t}건` : mode === 'student' ? `학생질문 ${x.s}건` : `연구질문 ${x.t}건 · 학생질문 ${x.s}건`) : '아직 질문 없음'}`;
            tds += `<td class="qs-td"><button type="button" class="qs-cbtn ${n ? 'has' : 'zero'}${on ? ' on' : ''}" data-qs-cls="${esc(c.id)}" data-qs-j="${j}" title="${esc(tip)}">
              ${sameTitles ? '' : `<span class="qs-bt">${esc(b.title)}</span>`}
              <span class="qs-bd">${badgeHtml(x)}</span>
            </button></td>`;
          }
          return `<tr>
            <th class="qs-rowh qs-sticky" scope="row">
              <span class="qs-cname">${esc(c.name)}</span>
              <span class="qs-cmeta">👩‍🏫 <b>${esc(c.teacher_name || '선생님 미상')}</b> 선생님${grp ? ` · 🌿 ${esc(c.stage || grp)}` : ''}</span>
              <span class="qs-csum"><b>${upN}/${books.length}권 · ${clsN}건</b></span>
              ${!books.length ? '<span class="tiny muted">반 책 목록이 아직 없어요</span>' : ''}
              ${cc.extra.length ? `<button type="button" class="qs-xbtn" data-qs-cls="${esc(c.id)}" data-qs-j="extra">목록 밖 책 질문 ${cc.extra.length}건</button>` : ''}
            </th>
            ${tds || '<td class="qs-td qs-na"></td>'}
          </tr>`;
        }).join('');

        body.innerHTML = `
          <p class="tiny muted qs-hint">왼쪽 고정 칸 = 반·담당 선생님(${shown.length}개 반) · 오른쪽 = 그 반의 회차별 책. ${sameTitles ? '책 제목은 위 머리글이에요.' : '반마다 책이 달라 칸 안에 책 제목을 적었어요.'} <b>옆으로 밀어</b> 나머지 회차를 보고, <b>칸을 누르면</b> 질문이 아래에 펼쳐져요.</p>
          <div class="qs-scroll">
            <table class="qs-table" id="qs-table" aria-label="고여세 반별 질문 업로드 현황">
              <thead>${head}</thead>
              <tbody>${rows}</tbody>
            </table>
          </div>`;

        $$('.qs-cbtn, .qs-xbtn', body).forEach((btn) => btn.addEventListener('click', () => {
          const key = `${btn.dataset.qsCls}|${btn.dataset.qsJ}`;
          detailKey = detailKey === key ? '' : key;
          draw();
          if (detailKey) {
            const d = $('#qs-detail', wrap);
            if (d && d.firstChild && d.scrollIntoView) {
              try { d.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { /* 무시 */ }
            }
          }
        }));
        drawDetail();
      };

      const load = async () => {
        body.innerHTML = '<div class="empty">불러오는 중…</div>';
        sumBox.innerHTML = '';
        detBox.innerHTML = '';
        try {
          const want = (season === '' || season === '전체') ? null : season;
          data = await rpc('goyeose_question_status', targs({ p_season: want }), 30000);
          errMsg = '';
        } catch (e) {
          data = null;
          errMsg = (e && e.message) || String(e);
          draw();
          return;
        }
        if (season === '') {
          const bs = ((data && data.by_season) || []).filter((x) => x.season);
          if (bs.length) { season = bs[0].season; return load(); }
          season = '전체';
        }
        draw();
      };

      seasonBox.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-qs-season]');
        if (!b) return;
        season = b.dataset.qsSeason || '전체';
        detailKey = '';
        load();
      });
      stageBox.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-qs-stage]');
        if (!b) return;
        stage = b.dataset.qsStage || '전체';
        detailKey = '';
        draw();
      });
      modeBox.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-qs-mode]');
        if (!b) return;
        mode = b.dataset.qsMode === 'teacher' ? 'teacher' : (b.dataset.qsMode === 'student' ? 'student' : 'all');
        detailKey = '';
        draw();
      });
      const rf = $('#qs-refresh', wrap);
      if (rf) rf.addEventListener('click', () => { detailKey = ''; load(); });
      load();
    },
  });
  return m;
}

/* 책 하나의 시즌별 질문 — 도서 목록·반 읽은 책의 책에서 바로 */
function openGoyBookQuestions(title, opts) {
  const t = String(title || '').trim();
  return openGoyeoseQuestions(Object.assign({ book: t }, opts || {}));
}

async function classWritings(body, cls, query) {
  body.innerHTML = '<div class="empty">불러오는 중…</div>';
  const [writings, roster] = await Promise.all([
    rpc('class_writings', targs({ p_class_id: cls.id })),
    rpc('class_roster', targs({ p_class_id: cls.id })),
  ]);
  /* 명단에서 빠진 이전 학생(유은 등)도 그동안 남긴 질문·글은 계속 볼 수 있게
     필터에 이름을 남긴다. 명단 순서 다음에 이전 학생을 가나다순으로 붙인다.
     단 '공통'·'교사 질문'은 학생이 아니라 선생님이 남긴 질문이므로
     학생 목록·학생 수·필터의 학생 항목에서는 뺀다. */
  const rosterNames = roster.map((r) => r.name);
  const hasTeacherWritings = writings.some((w) => w.student_name === TEACHER_WRITER);
  const formerStudents = Array.from(new Set(writings.map((w) => w.student_name).filter(Boolean)))
    .filter((n) => rosterNames.indexOf(n) < 0 && !isNonStudentName(n))
    .sort((a, b) => a.localeCompare(b, 'ko'));
  const students = rosterNames.concat(formerStudents);
  const bookNames = Array.from(new Set(writings.map((w) => w.book_title).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, 'ko'));

  const qBook = (query && query.get('book')) || '';
  const qBookTitle = (query && query.get('bookTitle')) || '';
  const qStudent = (query && query.get('student')) || '';
  const qGroup = (query && query.get('group')) || '';
  const qSort = (query && query.get('sort')) || '';
  const qYear = (query && query.get('year')) || '';
  const filterState = { student: '', kind: '', q: '', book: '', bookId: '', year: '' };
  const startBook = qBook ? writings.find((w) => String(w.book_id) === qBook) : null;
  if (startBook) { filterState.bookId = qBook; filterState.book = startBook.book_title || ''; }
  if (!startBook && qBookTitle) filterState.book = qBookTitle;
  if (qStudent) filterState.student = qStudent;
  if (qYear) filterState.year = qYear;
  /* 학생을 걸러 볼 때(명단 → 학생 이름)는 그 학생이 이전 반에서 남긴 질문·글도 함께 보여 줍니다.
     서버 teacher_student_record 가 person_key 로 이어진 반 글만 골라 주므로
     같은 이름의 다른 학생(예: 사기꾼 반의 다른 서우)은 섞이지 않습니다. */
  const histByStudent = {};     /* 학생 이름 → 다른 반 글 (class_label 포함) */
  const histLoading = {};
  const allHist = () => [].concat(...Object.keys(histByStudent).map((k) => histByStudent[k] || []));
  const findW = (id) => writings.find((x) => String(x.id) === String(id))
    || allHist().find((x) => String(x.id) === String(id));
  const loadHist = async (name) => {
    if (!name || isNonStudentName(name)) return [];
    if (histByStudent[name]) return histByStudent[name];
    if (histLoading[name]) return histLoading[name];
    histLoading[name] = (async () => {
      try {
        const rows = await rpc('teacher_student_record', targs({ p_class_id: cls.id, p_student: name }), 20000);
        histByStudent[name] = (rows || [])
          .filter((w) => String(w.class_id) !== String(cls.id))
          .map((w) => Object.assign({}, w, { class_label: '이전 반 · ' + classNick(w.class_name || '') }));
      } catch (e) { histByStudent[name] = []; }
      delete histLoading[name];
      return histByStudent[name];
    })();
    return histLoading[name];
  };
  /* 이전 반 책·해도 거르기 칸에 고를 수 있게 칸 목록을 다시 맞춥니다 */
  const syncFilterOptions = () => {
    const all = writings.concat(allHist());
    const bsel = $('#f-book', body);
    if (bsel) {
      const cur = bsel.value;
      const names = Array.from(new Set(all.map((w) => w.book_title).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ko'));
      bsel.innerHTML = '<option value="">모든 책</option>' + names.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
      bsel.value = cur;
    }
    const ysel = $('#f-year', body);
    if (ysel) {
      const cur = ysel.value;
      const ys = Array.from(new Set(all.map((w) => String(dateSortValue(w)).slice(0, 4)).filter((y) => /^\d{4}$/.test(y))))
        .sort((a, b) => b.localeCompare(a));
      ysel.innerHTML = '<option value="">모든 해</option>' + ys.map((y) => `<option value="${y}">${y}년</option>`).join('');
      ysel.value = cur;
    }
  };
  const loadHistAndDraw = (name) => {
    if (!name) { draw(); return; }
    draw();
    loadHist(name).then(() => { syncFilterOptions(); if (filterState.student === name) draw(); });
  };
  const years = Array.from(new Set(writings.map((w) => String(dateSortValue(w)).slice(0, 4)).filter((y) => /^\d{4}$/.test(y))))
    .sort((a, b) => b.localeCompare(a));
  // 보기 방식: 책별 · 날짜별 · 학생별 — 책을 골라 들어왔거나 group=date 면 날짜별로 시작합니다.
  let groupMode = qGroup === 'student' ? 'student'
    : (qGroup === 'date' || qGroup === 'book') ? qGroup
    : (filterState.bookId || qBookTitle ? 'date' : 'book');
  /* 묶음 안 차례: 최신순·수업순(날짜) · 쪽수순 · 이름순 */
  let itemSort = (qSort === 'page' || qSort === 'name') ? qSort : 'date';
  // 기본은 책 묶음이 모두 접힌 상태입니다. 펼친 책만 기억합니다.
  const expanded = new Set();
  const autoOpen = new Set();
  let autoOpenDone = false;

  body.innerHTML = `
    <div id="f-stuhead"></div>
    <div class="card tight" style="margin-bottom:14px">
      <div class="rq-cta">
        <div class="rq-cta-t">
          <b>✍️ 교사 연구질문</b>
          <span class="tiny muted">${cls.is_goyeose
            ? '올리면 🌿 고여세 아카이브의 <b>교사 연구질문</b>에도 함께 저장돼요.'
            : '이 반에만 보여요. 다른 선생님에게는 보이지 않아요.'}</span>
        </div>
        <div class="rq-cta-acts">
          <button type="button" class="btn sm ts-new" id="f-new-tsubmit">+ 학생 대신 올리기</button>
          <button type="button" class="btn sm primary" id="f-new-rq">✍️ 연구질문 올리기</button>
        </div>
      </div>
      <div class="row wrap wfilter">
        <div class="searchbox"><input id="f-q" type="text" autocomplete="off" placeholder="내용·책 제목으로 찾기"></div>
        <select id="f-student" aria-label="학생으로 거르기">
          <option value="">모든 학생</option>
          ${rosterNames.map((s) => `<option ${s === filterState.student ? 'selected' : ''}>${esc(s)}</option>`).join('')}
          ${formerStudents.map((s) => `<option value="${esc(s)}" ${s === filterState.student ? 'selected' : ''}>${esc(s)} (이전 학생)</option>`).join('')}
          ${hasTeacherWritings ? `<option value="${TEACHER_WRITER}" ${filterState.student === TEACHER_WRITER ? 'selected' : ''}>✍️ 교사 질문 (선생님)</option>` : ''}
        </select>
        <select id="f-kind" aria-label="종류로 거르기">
          <option value="">전체 종류</option><option>질문</option><option>글쓰기</option><option>생각</option>
        </select>
        <select id="f-book" aria-label="책으로 거르기">
          <option value="">모든 책</option>
          ${bookNames.map((b) => `<option ${b === filterState.book ? 'selected' : ''}>${esc(b)}</option>`).join('')}
        </select>
        <select id="f-year" aria-label="해로 거르기">
          <option value="">모든 해</option>
          ${years.map((y) => `<option value="${y}" ${y === filterState.year ? 'selected' : ''}>${y}년</option>`).join('')}
        </select>
      </div>
      <div class="row wrap" style="margin-top:8px;gap:8px;align-items:center">
        <span class="small muted">보기</span>
        <div class="chips" id="f-group" style="margin:0">
          <button type="button" class="chip" data-group="book">📚 책별</button>
          <button type="button" class="chip" data-group="date">📅 날짜별</button>
          <button type="button" class="chip" data-group="student">👤 학생별</button>
        </div>
        <span class="small muted">차례</span>
        <div class="chips" id="f-sort" style="margin:0" title="펼쳤을 때 안의 차례">
          <button type="button" class="chip" data-sort="desc">↓ 최신순</button>
          <button type="button" class="chip" data-sort="asc">↑ 수업순</button>
          <button type="button" class="chip" data-isort="page">📖 쪽수순</button>
          <button type="button" class="chip" data-isort="name">가 이름순</button>
        </div>
        ${cls.is_goyeose
          ? `<button type="button" class="btn sm gold" id="f-goyeose" style="margin-left:auto">📚 고여세 전체 질문</button>
             <button class="btn sm ghost" id="f-fold">모두 접기</button>`
          : '<button class="btn sm ghost" id="f-fold" style="margin-left:auto">모두 접기</button>'}
      </div>
      <div class="row wrap" style="margin-top:8px;gap:8px">
        <span class="small muted" id="f-count"></span>
        <span class="row wrap" id="f-onfilter" style="gap:6px"></span>
      </div>
    </div>
    <div class="stack" id="wlist"></div>`;

  const showOnfilter = () => {
    const box = $('#f-onfilter', body);
    if (!box) return;
    box.innerHTML = [
      filterState.student ? `<span class="fchip">${isNonStudentName(filterState.student) ? '✍️' : '학생'} <b>${esc(filterState.student)}</b><button type="button" data-clear="student" title="해제">✕</button></span>` : '',
      filterState.book ? `<span class="fchip">책 <b>${esc(filterState.book)}</b><button type="button" data-clear="book" title="해제">✕</button></span>` : '',
      filterState.year ? `<span class="fchip">${esc(filterState.year)}년 <button type="button" data-clear="year" title="해제">✕</button></span>` : '',
    ].join('');
    $$('[data-clear]', box).forEach((btn) => btn.addEventListener('click', () => {
      if (btn.dataset.clear === 'student') {
        filterState.student = '';
        const sel = $('#f-student', body); if (sel) sel.value = '';
      } else if (btn.dataset.clear === 'year') {
        filterState.year = '';
        const sel = $('#f-year', body); if (sel) sel.value = '';
      } else {
        filterState.book = ''; filterState.bookId = '';
        expanded.clear(); autoOpen.clear(); autoOpenDone = false;
        const sel = $('#f-book', body); if (sel) sel.value = '';
      }
      draw();
    }));
  };

  /* 대신 올리기로 저장한 뒤 — 반 질문·글을 다시 받아 목록·편수를 바로 맞춥니다. */
  const refreshWritings = async () => {
    try {
      const fresh = await rpc('class_writings', targs({ p_class_id: cls.id }));
      writings.length = 0;
      (fresh || []).forEach((x) => writings.push(x));
    } catch (e) { /* 새로 받지 못해도 아래 draw 는 그대로 */ }
    draw();
  };
  /* 대신 올릴 수 있는 학생 — 이 반 명단의 승인된 학생만 */
  const submittable = roster.filter((r) => r && r.id && r.name && r.is_approved !== false);

  /* 명단에서 학생 이름을 눌러 들어오면(또는 학생으로 걸러 보면) 맨 위에
     그 학생 기록 머리띠와 `+ 질문·글 대신 올리기` 버튼을 보여 줍니다. */
  const paintStudentHead = () => {
    const box = $('#f-stuhead', body);
    if (!box) return;
    const nm = filterState.student;
    const r = (nm && !isNonStudentName(nm)) ? roster.find((x) => x.name === nm) : null;
    if (!r) { box.innerHTML = ''; return; }
    const histRows = histByStudent[nm] || [];
    const mine = writings.concat(histRows).filter((w) => w.student_name === nm).length;
    box.innerHTML = `
      <div class="card tight ts-head">
        <div class="ts-head-t">
          <div class="tiny muted">👤 학생 기록</div>
          <b class="ts-head-name">${esc(nm)}</b>
          <span class="ts-head-n">질문·글 ${mine}편${histRows.length ? ` <span class="tiny muted">· 이전 반 ${histRows.length}편 포함</span>` : ''}</span>
        </div>
        <button type="button" class="btn primary ts-open" id="f-tsubmit">+ 질문·글 대신 올리기</button>
      </div>`;
    const btn = $('#f-tsubmit', box);
    if (btn) btn.addEventListener('click', () => openTeacherStudentSubmit({
      cls: cls,
      roster: submittable,
      student: { id: r.id, name: r.name },
      onSaved: refreshWritings,
    }));
  };

  const commentFor = async (wid) => {
    const w = findW(wid);
    if (!w) return;
    /* 차수별 코멘트 이력은 수정본 이력(writing_versions)에 함께 담겨 있습니다.
       못 받아와도 지금 코멘트만으로 쓸 수 있게 그냥 넘어갑니다. */
    let hist = commentHistoryOf(w);
    try {
      const d = await rpc('writing_versions', targs({ p_writing_id: wid }));
      if (d) hist = commentHistoryOf(Object.assign({}, w, d));
    } catch (e) { /* 이력 없이도 코멘트는 남길 수 있어요 */ }
    const cur = Number(w.version) || 1;
    const nowC = hist.filter((c) => c.v === cur).slice(-1)[0] || null;
    modal(`
      <h2 style="margin-bottom:2px">선생님 코멘트</h2>
      <p class="small muted" style="margin-bottom:10px">${esc(w.student_name)} · ${esc(w.book_title || '책 미지정')} · 지금 <b>${esc(verLabel(cur))}</b></p>
      ${w.topic ? `<div class="wtopic" style="margin-bottom:4px">${esc(w.topic)}</div>` : ''}
      <div class="card flat" style="background:var(--ivory-2);border:0;max-height:180px;overflow:auto">
        <div class="small" style="white-space:pre-wrap">${esc(w.content)}</div>
      </div>
      ${writingPhotosHTML(w)}
      ${charCountLine(w.content)}
      ${hist.length ? `<div class="c-hist">
        <div class="tiny muted" style="margin:10px 0 2px">지금까지 남긴 코멘트 ${hist.length}개</div>
        ${hist.map((c) => `<div class="tc-hist${c.v === cur ? ' now' : ''}">
          <span class="tag ver">${esc(c.draft)} 코멘트</span>${c.at ? ` <span class="tiny muted">${fmtDate(c.at)}</span>` : ''}
          <div class="tc-hist-body">${nl2br(c.text)}</div></div>`).join('')}
      </div>` : ''}
      <label class="field" style="margin-top:12px"><span>${esc(verLabel(cur))} 코멘트</span>
        <textarea id="c-body" style="min-height:110px" placeholder="${esc(verLabel(cur))} 원고에 남길 말을 적어 주세요.">${esc(nowC ? nowC.text : '')}</textarea>
      </label>
      <p class="tiny muted">비우고 저장하면 <b>이번 차수(${esc(verLabel(cur))}) 코멘트만</b> 지워지고, 앞 차수 코멘트는 그대로 남아요.</p>
      <div class="row" style="justify-content:flex-end;margin-top:10px">
        <button class="btn ghost" data-close>취소</button>
        <button class="btn primary" id="c-save">저장</button>
      </div>`, {
      onMount(wrap, close) {
        const ta = $('#c-body', wrap);
        setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 40);
        $('#c-save', wrap).addEventListener('click', async () => {
          const v = ta.value.trim();
          const btn = $('#c-save', wrap);
          busy(btn, true);
          try {
            const r = await rpc('writing_comment', targs({ p_writing_id: wid, p_comment: v }));
            w.teacher_comment = r.teacher_comment;
            w.commented_at = r.commented_at;
            w.comment_history = r.comment_history || w.comment_history || [];
            close();
            toast(v ? `${verLabel(cur)} 코멘트를 남겼어요` : `${verLabel(cur)} 코멘트를 지웠어요`);
            draw();
          } catch (e) { toast(e.message, 'err'); busy(btn, false); }
        });
      }
    });
  };

  const editFor = async (wid) => {
    const w = findW(wid);
    if (!w) return;
    let classBooks = [];
    try { classBooks = await rpc('class_books_list', targs({ p_class_id: cls.id })); } catch (e) { classBooks = []; }
    const opts = [];
    const seen = new Set();
    classBooks.forEach((b) => { if (b.book_id && !seen.has(String(b.book_id))) { seen.add(String(b.book_id)); opts.push({ id: b.book_id, title: b.title }); } });
    if (w.book_id && !seen.has(String(w.book_id))) opts.push({ id: w.book_id, title: w.book_title || '지금 책' });
    opts.sort((a, b) => String(a.title).localeCompare(String(b.title), 'ko'));
    const names = students.slice();
    if (w.student_name && !names.includes(w.student_name) && !isNonStudentName(w.student_name)) names.push(w.student_name);
    /* 선생님이 함께 남긴 질문으로 돌리거나 되돌릴 수 있게 맨 뒤에 둔다. */
    if (w.student_name === TEACHER_WRITER || !names.includes(TEACHER_WRITER)) names.push(TEACHER_WRITER);
    modal(`
      <h2 style="margin-bottom:2px">질문·글 수정</h2>
      <p class="small muted" style="margin-bottom:10px">${esc(w.student_name)} · ${esc(w.book_title || '책 미지정')} · ${w.kind === '글쓰기' ? `지금 <b>${esc(verLabel(w.version))}</b>` : esc(verLabel(w.version))}</p>
      <form id="we-form">
        <div class="row wrap" style="gap:10px">
          <label class="field" style="flex:1;min-width:110px"><span>종류</span>
            <select name="kind"><option ${w.kind === '질문' ? 'selected' : ''}>질문</option><option ${w.kind === '글쓰기' ? 'selected' : ''}>글쓰기</option><option ${w.kind === '생각' ? 'selected' : ''}>생각</option></select>
          </label>
          <label class="field" style="flex:1;min-width:120px"><span>작성자</span>
            <select name="student">${names.map((n) => `<option value="${esc(n)}" ${n === w.student_name ? 'selected' : ''}>${esc(n)}${n === TEACHER_WRITER ? ' (선생님)' : ''}</option>`).join('')}</select>
          </label>
          <label class="field" style="flex:1;min-width:140px"><span>날짜</span>
            <input type="date" name="date" value="${w.session_date ? String(w.session_date).slice(0, 10) : ''}">
          </label>
        </div>
        <label class="field"><span>책</span>
          <select name="book"><option value="">책 없음</option>${opts.map((b) => `<option value="${b.id}" ${String(b.id) === String(w.book_id) ? 'selected' : ''}>${esc(b.title)}</option>`).join('')}</select>
        </label>
        <div class="row wrap" style="gap:10px">
          <label class="field" style="flex:1;min-width:110px"><span>회차</span><input name="round" value="${esc(w.round || '')}" placeholder="예: 3/12"></label>
          <label class="field" style="flex:1;min-width:110px" data-page><span>쪽수</span><input name="page" value="${esc(w.page || '')}" placeholder="질문일 때"></label>
        </div>
        <label class="field" data-topic><span>글쓰기 주제 <span class="tiny muted">(선택)</span></span><input name="topic" value="${esc(w.topic || '')}" placeholder="선생님 주제와 다른 주제로 쓸 때만 적어 주세요"></label>
        <div class="chkrow hide" data-bump>
          <label class="chk"><input type="checkbox" name="bump" checked>
            <span id="we-bump-label">이 수정으로 차수 올리기</span></label>
          <div class="tiny muted" style="margin-top:4px">고치기 전 원고는 <b>📖 수정 이력</b>에 그대로 남고, 코멘트도 차수별로 따로 달려요.</div>
        </div>
        <label class="field"><span>본문</span><textarea name="content" style="min-height:180px">${esc(w.content || '')}</textarea>
          <div class="charcount" data-cc></div></label>
        ${writingPhotoBoxHTML()}
        <p class="tiny muted">종류를 바꾸면 책·주제·쪽수도 함께 정리돼요. 글쓰기 주제는 선택이라 선생님 주제와 다를 때만 적으면 돼요.</p>
        <div class="row" style="justify-content:space-between;margin-top:10px">
          <button type="button" class="btn sm ghost" id="we-del" style="color:var(--rose)">삭제</button>
          <div class="row">
            <button type="button" class="btn ghost" data-close>취소</button>
            <button type="submit" class="btn primary">저장</button>
          </div>
        </div>
      </form>`, {
      onMount(wrap, close) {
        const f = $('#we-form', wrap);
        const bumpBox = $('[data-bump]', wrap);
        const bumpLabel = $('#we-bump-label', wrap);
        const syncKind = () => {
          const k = f.kind.value;
          $('[data-topic]', wrap).classList.toggle('hide', k !== '글쓰기');
          $('[data-page]', wrap).classList.toggle('hide', k === '글쓰기');
          /* 차수 올리기는 지금 글쓰기인 글을 고칠 때만 — 질문·생각에서 막 넘어온 글은 그대로 초안입니다 */
          const canBump = k === '글쓰기' && w.kind === '글쓰기';
          bumpBox.classList.toggle('hide', !canBump);
          if (canBump) bumpLabel.innerHTML = `이 수정으로 <b>${esc(verLabel(w.version))} → ${esc(verLabel(w.version + 1))}</b> 차수 올리기`;
        };
        f.kind.addEventListener('change', syncKind);
        syncKind();
        const contentTa = $('textarea[name="content"]', wrap);
        bindCharCount(contentTa, $('[data-cc]', wrap));
        const editWp = $('[data-wpbox]', wrap);
        initWritingPhotoBox(editWp, {
          getTextarea: () => contentTa, initialUrls: w.photo_urls || [],
          getAuth: () => ({ code: (store.teacher && store.teacher.code) || '', name: (store.teacher && store.teacher.name) || '' }),
        });
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (editWp && editWp._hasPendingChoice && editWp._hasPendingChoice()) {
            toast('고른 사진을 어떻게 할지 골라 주세요 — 📷 사진 그대로 올리기 / ✨ 글씨로 변환해서 넣기', 'err');
            return;
          }
          const photoCount = editWp && editWp._photoCount ? editWp._photoCount() : 0;
          if (!f.content.value.trim() && !photoCount) { toast('내용을 적거나 사진을 붙여 주세요.', 'err'); f.content.focus(); return; }
          const btn = $('button[type=submit]', f);
          busy(btn, true);
          try {
            const bump = !bumpBox.classList.contains('hide') && $('input[name="bump"]', f).checked;
            const urls = editWp && editWp._serialize ? await editWp._serialize(cls.id) : [];
            const r = await rpc('teacher_writing_update', targs({
              p_writing_id: wid,
              p_kind: f.kind.value,
              p_book_id: f.book.value || null,
              p_student: f.student.value,
              p_date: f.date.value || null,
              p_round: f.round.value.trim(),
              p_page: f.page.value.trim(),
              p_topic: f.topic.value.trim(),
              p_content: f.content.value,
              p_bump_version: bump,
              p_photo_urls: urls,
            }));
            const idx = writings.findIndex((x) => x.id === wid);
            if (idx >= 0) writings[idx] = Object.assign({}, writings[idx], r);
            else { const hw = findW(wid); if (hw) Object.assign(hw, r); }
            close();
            toast(r && r.bumped ? `${verLabel(r.version)}으로 올려 저장했어요` : '수정했어요');
            draw();
          } catch (err) { toast(err.message, 'err'); busy(btn, false); }
        });
        $('#we-del', wrap).addEventListener('click', async () => {
          if (!(await modalConfirm('이 글을 지울까요?', '되돌릴 수 없어요.', '지우기', true))) return;
          try {
            await rpc('writing_delete', targs({ p_writing_id: wid }));
            const idx = writings.findIndex((x) => x.id === wid);
            if (idx >= 0) writings.splice(idx, 1);
            else Object.keys(histByStudent).forEach((k) => { histByStudent[k] = (histByStudent[k] || []).filter((x) => String(x.id) !== String(wid)); });
            close();
            toast('지웠어요');
            draw();
          } catch (err) { toast(err.message, 'err'); }
        });
      }
    });
  };

  /* ---------- 글쓰기 수정본: 한 판씩 옆으로 넘겨 보기 ----------
     초안 → 1차 수정 → … → 지금 을 페이지처럼 한 장씩 넘기고,
     그 판이 어떤 선생님 코멘트 뒤에 쓴 글인지 위에 함께 보여 줍니다. */
  const versionsFor = async (wid) => {
    const w = findW(wid) || {};
    let d;
    try { d = await rpc('writing_versions', targs({ p_writing_id: wid })); }
    catch (e) { toast(e.message, 'err'); return; }

    const pages = (d.versions || []).map((v) => ({
      version: Number(v.version) || 1,
      topic: v.topic || '', content: v.content || '',
      photo_urls: Array.isArray(v.photo_urls) ? v.photo_urls : [],
      at: v.saved_at || '', current: false,
    }));
    pages.push({
      version: Number(d.version) || 1,
      topic: d.topic || '', content: d.content || '',
      photo_urls: Array.isArray(d.photo_urls) ? d.photo_urls : (w.photo_urls || []),
      at: d.updated_at || '', current: true,
    });

    /* 선생님 코멘트 이력 (오래된 것 → 최근 것) — 어느 차수 원고에 단 코멘트인지 함께 */
    const ms = (t) => { const n = t ? new Date(t).getTime() : 0; return isNaN(n) ? 0 : n; };
    const cmts = commentHistoryOf(Object.assign({}, w, d));
    pages.forEach((p) => {
      const t = ms(p.at);
      p.before = cmts.filter((c) => ms(c.at) <= t).slice(-1)[0] || null;
      p.after = cmts.filter((c) => ms(c.at) > t)[0] || null;
    });

    const pageHTML = (p, i) => {
      const box = [];
      if (p.before) box.push(`
        <div class="vcom follow">
          <div class="vcom-head">💬 <b>${esc(p.before.draft)} 코멘트</b> 뒤에 ${i === 0 ? '쓴' : '고쳐 쓴'} 원고예요${fmtDate(p.before.at) ? ` <span>· ${fmtDate(p.before.at)}</span>` : ''}</div>
          <div class="vcom-body">${nl2br(p.before.text)}</div>
        </div>`);
      if (p.after) box.push(`
        <div class="vcom on-me">
          <div class="vcom-head">💬 <b>${esc(p.after.draft)} 코멘트</b>가 이 원고에 달렸어요${fmtDate(p.after.at) ? ` <span>· ${fmtDate(p.after.at)}</span>` : ''}</div>
          <div class="vcom-body">${nl2br(p.after.text)}</div>
          <div class="vcom-note">${p.current ? '아직 고쳐 쓰기 전이에요.' : '다음 판에서 이 코멘트를 보고 고쳐 썼어요.'}</div>
        </div>`);
      return `${box.join('')}
        <div class="vhead">
          <b>${verLabel(p.version)}</b>${p.current ? '<span class="vnow">지금</span>' : ''}
          <span class="vtime">${fmtDate(p.at)}</span>
        </div>
        ${p.topic ? `<div class="vtopic">${esc(p.topic)}</div>` : ''}
        ${String(p.content || '').trim() ? `<div class="vbody">${esc(p.content)}</div>` : ''}
        ${writingPhotosHTML({ photo_urls: p.photo_urls })}`;
    };

    const chipText = (p) => (p.current ? '지금' : verLabel(p.version));
    modal(`
      <h2 style="margin-bottom:2px">글쓰기 수정본</h2>
      <p class="small muted" style="margin-bottom:10px">${esc(d.student_name || '')}${d.book_title ? ` · ${esc(d.book_title)}` : ''} · 모두 ${pages.length}판${pages.length > 1 ? ' — 옆으로 넘겨 보세요' : ''}</p>
      <div class="vchips" id="v-chips">
        ${pages.map((p, i) => `<button type="button" class="vchip${i === pages.length - 1 ? ' on' : ''}" data-vp="${i}">${chipText(p)}</button>`).join('')}
      </div>
      <div class="vpage" id="v-page"></div>
      <div class="vnav">
        <button type="button" class="btn sm ghost" id="v-prev">◀ 이전 판</button>
        <span class="vcount"><b id="v-now">${pages.length}</b> / ${pages.length}</span>
        <button type="button" class="btn sm ghost" id="v-next">다음 판 ▶</button>
      </div>
      <div class="row" style="justify-content:space-between;margin-top:10px">
        <span class="vhint">${pages.length > 1 ? '← → 키로도 넘길 수 있어요' : '이전 원고는 아직 없어요'}</span>
        <button class="btn" data-close>닫기</button>
      </div>`, {
      sheetClass: 'sheet-versions',
      onMount(wrap, close) {
        const body = $('#v-page', wrap);
        const chips = $$('.vchip', wrap);
        const prev = $('#v-prev', wrap), next = $('#v-next', wrap);
        let cur = pages.length - 1;
        const go = (i) => {
          cur = Math.max(0, Math.min(pages.length - 1, i));
          body.innerHTML = pageHTML(pages[cur], cur);
          body.scrollTop = 0;
          chips.forEach((c, k) => c.classList.toggle('on', k === cur));
          if (chips[cur]) $('#v-chips', wrap).scrollLeft = Math.max(0, chips[cur].offsetLeft - 14);
          $('#v-now', wrap).textContent = String(cur + 1);
          prev.disabled = cur === 0;
          next.disabled = cur === pages.length - 1;
        };
        chips.forEach((c) => c.addEventListener('click', () => go(Number(c.dataset.vp))));
        prev.addEventListener('click', () => go(cur - 1));
        next.addEventListener('click', () => go(cur + 1));

        /* 폰에서 좌우로 쓸어도 한 판씩 */
        let sx = 0, sy = 0, track = false;
        body.addEventListener('touchstart', (e) => {
          if (e.touches.length !== 1) { track = false; return; }
          track = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        }, { passive: true });
        body.addEventListener('touchend', (e) => {
          if (!track) return; track = false;
          const t = e.changedTouches[0]; if (!t) return;
          const dx = t.clientX - sx, dy = t.clientY - sy;
          if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
          go(cur + (dx < 0 ? 1 : -1));
        }, { passive: true });

        const onKey = (e) => {
          if (!document.body.contains(wrap)) { document.removeEventListener('keydown', onKey); return; }
          if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); }
          else if (e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); }
        };
        document.addEventListener('keydown', onKey);
        go(pages.length - 1);
      }
    });
  };

  const bindItemEvents = (root) => {
    $$('[data-student]', root).forEach((btn) => btn.addEventListener('click', () => {
      filterState.student = btn.dataset.student;
      const sel = $('#f-student', body); if (sel) sel.value = filterState.student;
      loadHistAndDraw(filterState.student);
    }));
    $$('[data-comment]', root).forEach((btn) => btn.addEventListener('click', () => commentFor(btn.dataset.comment)));
    $$('[data-wedit]', root).forEach((btn) => btn.addEventListener('click', () => {
      const w = findW(btn.dataset.wedit);
      /* 선생님이 올린 연구질문은 전용 창으로 — 고여세 반이면 아카이브와 같은 내용으로 고쳐집니다 */
      if (w && isResearchQuestionWriting(w)) {
        openResearchQuestionForm({
          mode: 'edit', cls: cls, writing: w, fixed: true,
          onSaved: (info) => {
            if (!info) { render(); return; }
            if (info.deleted) {
              const i = writings.findIndex((x) => String(x.id) === String(w.id));
              if (i >= 0) writings.splice(i, 1);
            } else {
              Object.assign(w, info);
            }
            draw();
          },
        });
        return;
      }
      editFor(btn.dataset.wedit);
    }));
    $$('[data-vhist]', root).forEach((btn) => btn.addEventListener('click', () => versionsFor(btn.dataset.vhist)));
    $$('[data-del]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!(await modalConfirm('이 글을 지울까요?', '되돌릴 수 없어요.', '지우기', true))) return;
      try {
        await rpc('writing_delete', targs({ p_writing_id: b.dataset.del }));
        toast('지웠어요');
        render();
      } catch (e) { toast(e.message, 'err'); }
    }));
  };

  const draw = () => {
    paintStudentHead();
    const extra = filterState.student ? (histByStudent[filterState.student] || []) : [];
    const list = (extra.length ? writings.concat(extra) : writings).filter((w) => {
      if (filterState.student && w.student_name !== filterState.student) return false;
      if (filterState.kind && w.kind !== filterState.kind) return false;
      if (filterState.bookId && String(w.book_id) !== filterState.bookId) return false;
      if (filterState.book && w.book_title !== filterState.book) return false;
      if (filterState.year && String(dateSortValue(w)).slice(0, 4) !== filterState.year) return false;
      if (filterState.q) {
        const q = filterState.q.toLowerCase();
        if (!((w.content || '').toLowerCase().includes(q) || (w.book_title || '').toLowerCase().includes(q)
          || (w.student_name || '').toLowerCase().includes(q) || (w.topic || '').toLowerCase().includes(q))) return false;
      }
      return true;
    });
    const books = groupByBook(list);
    const wl = $('#wlist', body);
    const countEl = $('#f-count', body);
    const foldBtn = $('#f-fold', body);
    showOnfilter();
    $$('[data-group]', body).forEach((btn) => btn.classList.toggle('on', btn.dataset.group === groupMode));
    $$('[data-sort]', body).forEach((btn) => btn.classList.toggle('on', itemSort === 'date' && btn.dataset.sort === dateSortDir));
    $$('[data-isort]', body).forEach((btn) => btn.classList.toggle('on', btn.dataset.isort === itemSort));

    if (!list.length) {
      if (countEl) countEl.textContent = '0편';
      if (foldBtn) foldBtn.classList.add('hide');
      wl.innerHTML = `<div class="card empty"><span class="ico">🕊️</span>해당하는 글이 없어요.</div>`;
      return;
    }

    if (groupMode === 'date') {
      if (countEl) countEl.textContent = `${list.length}편 · 날짜 ${groupByDate(list).length}일`;
      if (foldBtn) foldBtn.classList.add('hide');
      wl.innerHTML = `<div class="stack">${dateGroupsHTML(list, { deletable: true, teach: true, itemOrder: itemSort, showClass: true })}</div>`;
      bindItemEvents(wl);
      return;
    }

    if (groupMode === 'student') {
      if (countEl) countEl.textContent = `${list.length}편 · 학생 ${groupByStudent(list).length}명`;
      if (foldBtn) foldBtn.classList.add('hide');
      wl.innerHTML = `<div class="stack">${studentGroupsHTML(list, { deletable: true, teach: true, itemOrder: itemSort, showClass: true })}</div>`;
      bindItemEvents(wl);
      return;
    }

    if (countEl) countEl.textContent = `${list.length}편 · 책 ${books.length}권`;
    if (foldBtn) foldBtn.classList.remove('hide');
    // 책 한 권만 보고 있을 때는 그 책을 펼쳐서 바로 보여 줍니다(처음 한 번만).
    if (books.length === 1 && (filterState.book || filterState.bookId) && !autoOpenDone) {
      autoOpen.add(books[0].key);
      autoOpenDone = true;
    }
    if (foldBtn) {
      const openCount = books.filter((b) => expanded.has(b.key) || autoOpen.has(b.key)).length;
      const allFolded = books.length > 0 && openCount === 0;
      foldBtn.textContent = allFolded ? '모두 펼치기' : '모두 접기';
      foldBtn.onclick = () => {
        if (allFolded) {
          autoOpen.forEach((k) => expanded.add(k));
          autoOpen.clear();
          books.forEach((b) => expanded.add(b.key));
        } else { expanded.clear(); autoOpen.clear(); }
        draw();
      };
    }
    const isCollapsed = (b) => !expanded.has(b.key) && !autoOpen.has(b.key);
    wl.innerHTML = books.map((b, bi) => bookGroupHTML(b, bi, isCollapsed(b), { deletable: true, teach: true, itemOrder: itemSort, showClass: true })).join('');
    $$('[data-bk]', wl).forEach((btn) => btn.addEventListener('click', () => {
      const key = books[Number(btn.dataset.bk)].key;
      if (expanded.has(key) || autoOpen.has(key)) { expanded.delete(key); autoOpen.delete(key); }
      else expanded.add(key);
      draw();
    }));
    $$('[data-bkview]', wl).forEach((btn) => btn.addEventListener('click', () => {
      const b = books[Number(btn.dataset.bkview)];
      const first = b.items[0] || {};
      filterState.book = b.title === '책 미지정' ? '' : b.title;
      filterState.bookId = first.book_id || '';
      autoOpen.clear(); expanded.clear(); expanded.add(b.key);
      autoOpenDone = true;
      const sel = $('#f-book', body); if (sel) sel.value = filterState.book;
      draw();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    bindItemEvents(wl);
  };

  // 보기 버튼 (책별 · 날짜별 · 학생별)과 차례(쪽수순·이름순) — 주소의 group=·sort= 도 함께 맞춰 둔다
  const syncGroupHash = () => {
    try {
      const u = new URL(location.href);
      const hp = u.hash.split('?');
      const p = new URLSearchParams(hp[1] || '');
      p.set('group', groupMode);
      if (itemSort === 'page' || itemSort === 'name') p.set('sort', itemSort);
      else p.delete('sort');
      u.hash = `${hp[0]}?${p.toString()}`;
      history.replaceState(null, '', u.toString());
    } catch (e) { /* 주소를 못 바꿔도 화면은 그대로 */ }
  };
  $$('[data-group]', body).forEach((btn) => btn.addEventListener('click', () => {
    groupMode = btn.dataset.group;
    if (groupMode !== 'book') { expanded.clear(); autoOpen.clear(); }
    syncGroupHash();
    draw();
  }));
  $$('[data-sort]', body).forEach((btn) => btn.addEventListener('click', () => {
    itemSort = 'date';
    dateSortDir = btn.dataset.sort === 'asc' ? 'asc' : 'desc';
    syncGroupHash();
    draw();
  }));
  $$('[data-isort]', body).forEach((btn) => btn.addEventListener('click', () => {
    itemSort = btn.dataset.isort === 'name' ? 'name' : 'page';
    syncGroupHash();
    draw();
  }));
  $('#f-year', body).addEventListener('change', (e) => { filterState.year = e.target.value; draw(); });

  $('#f-q', body).addEventListener('input', debounce((e) => { filterState.q = e.target.value.trim(); draw(); }, 180));
  $('#f-student', body).addEventListener('change', (e) => { filterState.student = e.target.value; loadHistAndDraw(filterState.student); });
  $('#f-kind', body).addEventListener('change', (e) => { filterState.kind = e.target.value; draw(); });
  $('#f-book', body).addEventListener('change', (e) => { filterState.book = e.target.value; filterState.bookId = ''; expanded.clear(); autoOpen.clear(); autoOpenDone = false; draw(); });
  const goyBtn = $('#f-goyeose', body);
  if (goyBtn) goyBtn.addEventListener('click', () => openGoyeoseQuestions({ classId: cls.id, className: cls.name, book: filterState.book || '', onCopied: () => render() }));
  const newTSubmitBtn = $('#f-new-tsubmit', body);
  if (newTSubmitBtn) newTSubmitBtn.addEventListener('click', () => {
    if (!submittable.length) { toast('먼저 명단에 학생을 추가해 주세요.', 'err'); return; }
    const pre = submittable.find((r) => r.name === filterState.student) || null;
    openTeacherStudentSubmit({
      cls: cls, roster: submittable, student: pre, onSaved: refreshWritings,
    });
  });
  const newRqBtn = $('#f-new-rq', body);
  if (newRqBtn) newRqBtn.addEventListener('click', () => openResearchQuestionForm({
    cls: cls, fixed: true,
    onSaved: (info) => {
      store.classes = null;
      const hp = new URLSearchParams();
      hp.set('tab', 'writings'); hp.set('group', 'date');
      const target = `#/teacher/class/${cls.id}?${hp.toString()}`;
      if (location.hash === target) render(); else location.hash = target;
    },
  }));
  draw();
  /* 명단에서 학생 이름을 눌러 들어왔으면 그 학생의 이전 반 기록도 곧 붙여 그립니다 */
  if (filterState.student) loadHistAndDraw(filterState.student);

  /* 🔔 알림의 '바로 보기'로 들어오면 그 글을 화면 가운데로 끌어와 잠깐 빛나게 합니다. */
  const qW = (query && query.get('w')) || '';
  if (qW) {
    const hit = body.querySelector(`[data-wid="${qW}"]`);
    if (hit) {
      try { hit.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { hit.scrollIntoView(); }
      hit.classList.add('alert-hit');
      setTimeout(() => hit.classList.remove('alert-hit'), 4500);
    }
  }
}

async function classRoster(body, cls) {
  const rosterAll = await rpc('class_roster', targs({ p_class_id: cls.id }));
  /* 승인을 기다리는 학생(반 코드로 새로 들어온 이름)과 이미 승인된 학생을 나눕니다. */
  const pendingSt = rosterAll.filter((r) => r.is_approved === false);
  const roster = rosterAll.filter((r) => r.is_approved !== false);
  body.innerHTML = `
    ${pendingSt.length ? `<div class="card" style="margin-bottom:14px;border:1px solid #E7C97A;background:#FFF9EC">
      <div class="spread wrap" style="gap:8px">
        <h3 style="margin:0">⏳ 승인을 기다리는 학생 ${pendingSt.length}명</h3>
        <span class="tiny muted">반 코드로 들어왔어요</span>
      </div>
      <p class="tiny muted" style="margin:6px 0 10px">허락하면 그 학생은 바로 반에 들어와 공지·책·퀴즈를 보고 글을 쓸 수 있어요. 거절하면 명단에서 지워집니다.</p>
      <div class="stack" style="gap:8px">
        ${pendingSt.map((r) => `
          <div class="spread wrap" style="gap:8px;background:#fff;border:1px solid #EDE3C8;border-radius:12px;padding:8px 10px">
            <div><b>${esc(r.name)}</b>
              <span class="tiny muted">${r.created_at ? `${fmtNoticeWhen(r.created_at)} 신청` : '신청'}</span></div>
            <div class="row wrap" style="gap:6px">
              <button type="button" class="btn sm primary" data-approve="${r.id}" data-name="${esc(r.name)}">✓ 허락</button>
              <button type="button" class="btn sm ghost" style="color:var(--rose)" data-reject="${r.id}" data-name="${esc(r.name)}">거절</button>
            </div>
          </div>`).join('')}
      </div>
    </div>` : ''}
    <div class="card">
      <div class="spread" style="margin-bottom:12px">
        <h3>학생 명단 ${roster.length}명</h3>
        <form id="add-student" class="row">
          <input name="name" placeholder="학생 이름" required style="width:150px">
          <button class="btn sm primary" type="submit">추가</button>
        </form>
      </div>
      ${roster.length ? `<div class="roster-scroll" style="overflow-x:auto"><table class="table">
        <thead><tr><th>이름</th><th>수업 시작일</th><th>남긴 글</th><th></th></tr></thead>
        <tbody>${roster.map((r) => `
          <tr><td class="c-roster-name"><div class="row" style="gap:6px;align-items:center;white-space:nowrap"><a class="linkbtn roster-name" href="#/teacher/class/${cls.id}?tab=writings&student=${encodeURIComponent(r.name)}" title="${esc(r.name)} 글만 보기">${esc(r.name)}</a>${canSeeGoyeoseHistory() ? `<button class="btn sm ghost goy-mini" data-goy-name="${esc(r.name)}" title="이 학생의 고여세 이력과 별도 개인수업 이력 보기">🌿 이력</button>` : ''}</div></td>
          <td class="c-roster-start">${r.started_on ? `<span class="tag gold">${fmtDate(r.started_on)}</span>` : '<span class="tiny muted">전체</span>'}</td>
          <td class="c-roster-count"><span class="rc-lbl">남긴 글 </span>${r.writing_count}편</td>
          <td class="c-roster-acts"><div class="row wrap" style="justify-content:flex-end;gap:6px"><button class="btn sm ghost" data-start="${r.id}" data-name="${esc(r.name)}" data-on="${r.started_on || ''}">시작일</button><button class="btn sm ghost" data-ren="${r.id}" data-name="${esc(r.name)}">이름 수정</button><button class="btn sm ghost" data-move="${r.id}" data-name="${esc(r.name)}" data-on="${r.started_on || ''}">반 옮기기</button><button class="btn sm ghost" data-rm="${r.id}" style="color:var(--rose)">명단에서 빼기</button></div></td></tr>`).join('')}
        </tbody></table></div>`
        : `<div class="empty"><span class="ico">🙋</span>아직 학생이 없어요. 이름을 넣어 두면 학생이 반 코드로 들어올 때 자동으로 연결됩니다.</div>`}
      <p class="tiny muted" style="margin-top:12px">학생은 반 코드와 이름만으로 들어오고, 명단에 없는 이름이면 자동으로 추가되어 <b>선생님 허락을 기다립니다</b>. 위에서 <b>허락</b>을 누르면 그때부터 반에 들어올 수 있어요. <b>수업 시작일</b>을 넣으면 그 학생의 '우리 반 책'은 그날 이후에 읽은 책만 보여요. 학생 화면에는 탈퇴 버튼이 없어요 — 명단 정리는 이 화면의 <b>명단에서 빼기</b>로 합니다.</p>
    </div>`;

  $$('[data-approve]', body).forEach((b) => b.addEventListener('click', async () => {
    busy(b, true);
    try {
      await rpc('teacher_student_approve', targs({ p_class_id: cls.id, p_student_id: b.dataset.approve, p_approve: true }));
      noteClassPendingChanged(cls.id, (Number(cls.pending_count) || 0) - 1);
      toast(`${b.dataset.name} 학생을 들여보냈어요`); render();
    } catch (e) { toast(e.message, 'err'); busy(b, false); }
  }));
  $$('[data-reject]', body).forEach((b) => b.addEventListener('click', async () => {
    if (!(await modalConfirm(`${b.dataset.name} 학생의 신청을 거절할까요?`, '명단에서 지워집니다.', '거절', true))) return;
    busy(b, true);
    try {
      await rpc('teacher_student_approve', targs({ p_class_id: cls.id, p_student_id: b.dataset.reject, p_approve: false }));
      noteClassPendingChanged(cls.id, (Number(cls.pending_count) || 0) - 1);
      toast('신청을 거절했어요'); render();
    } catch (e) { toast(e.message, 'err'); busy(b, false); }
  }));

  $('#add-student', body).addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = e.target.name;
    if (!inp.value.trim()) return;
    if (isNonStudentName(inp.value.trim())) { toast(`'${inp.value.trim()}'은(는) 학생 이름으로 쓸 수 없어요.`, 'err'); return; }
    try {
      await rpc('student_add', targs({ p_class_id: cls.id, p_student: inp.value.trim() }));
      toast('추가했어요'); render();
    } catch (err) { toast(err.message, 'err'); }
  });
  $$('[data-goy-name]', body).forEach((b) => b.addEventListener('click', () => {
    openGoyeoseStudentByName(b.dataset.goyName);
  }));
  $$('[data-ren]', body).forEach((b) => b.addEventListener('click', () => {
    modal(`
      <h2 style="margin-bottom:2px">학생 이름 수정</h2>
      <p class="small muted" style="margin-bottom:10px">그 학생이 남긴 질문·글의 이름도 함께 바뀝니다.</p>
      <label class="field"><span>새 이름</span><input id="ren-name" value="${esc(b.dataset.name || '')}"></label>
      <div class="row" style="justify-content:flex-end;margin-top:10px">
        <button class="btn ghost" data-close>취소</button>
        <button class="btn primary" id="ren-save">저장</button>
      </div>`, {
      onMount(wrap, close) {
        const inp = $('#ren-name', wrap);
        setTimeout(() => inp.focus(), 40);
        $('#ren-save', wrap).addEventListener('click', async () => {
          const v = inp.value.trim();
          if (!v) { toast('새 이름을 넣어 주세요.', 'err'); return; }
          const btn = $('#ren-save', wrap);
          busy(btn, true);
          try {
            await rpc('student_rename', targs({ p_student_id: b.dataset.ren, p_new_name: v }));
            close(); toast('이름을 바꿨어요'); render();
          } catch (e) { toast(e.message, 'err'); busy(btn, false); }
        });
      }
    });
  }));
  $$('[data-move]', body).forEach((b) => b.addEventListener('click', () => openStudentMove(cls, {
    id: b.dataset.move, name: b.dataset.name || '', startedOn: b.dataset.on || '',
  })));
  $$('[data-start]', body).forEach((b) => b.addEventListener('click', () => {
    const name = b.dataset.name || '';
    modal(`
      <h2 style="margin-bottom:2px">수업 시작일</h2>
      <p class="small muted" style="margin-bottom:10px"><b>${esc(name)}</b> 학생은 이 날 이후에 읽은 책만 '우리 반 책'에서 봅니다. 비우면 반 전체 책을 봅니다.</p>
      <label class="field"><span>수업 시작한 날</span><input type="date" id="start-date" value="${b.dataset.on || ''}"></label>
      <div class="row" style="justify-content:flex-end;margin-top:10px">
        <button class="btn ghost" data-close>취소</button>
        <button class="btn ghost" id="start-clear" style="color:var(--rose)">시작일 없애기</button>
        <button class="btn primary" id="start-save">저장</button>
      </div>`, {
      onMount(wrap, close) {
        const inp = $('#start-date', wrap);
        const save = async (value) => {
          const btn = $('#start-save', wrap);
          busy(btn, true);
          try {
            await rpc('teacher_student_set_started_on', targs({ p_student_id: b.dataset.start, p_started_on: value }));
            close();
            toast(value ? `${name} · ${fmtDate(value)}부터 보여요` : `${name} · 시작일을 없앴어요`);
            render();
          } catch (e) { toast(e.message, 'err'); busy(btn, false); }
        };
        $('#start-save', wrap).addEventListener('click', () => save(inp.value || null));
        $('#start-clear', wrap).addEventListener('click', () => save(null));
      }
    });
  }));
  $$('[data-rm]', body).forEach((b) => b.addEventListener('click', async () => {
    if (!(await modalConfirm('명단에서 뺄까요?', '남긴 글은 그대로 남습니다.', '빼기', true))) return;
    try { await rpc('student_remove', targs({ p_student_id: b.dataset.rm })); toast('뺐어요'); render(); }
    catch (err) { toast(err.message, 'err'); }
  }));
}

/* 명단의 학생을 다른 반으로 옮기거나, 두 반에 함께 넣습니다.
   서버 RPC teacher_student_move 가 같은 사람 열쇠(person_key)를 이어 주어서,
   옛 반에서 쓴 질문·글쓰기·읽은 책 목록이 새 반의 학생 화면과 선생님 '학생 기록' 화면에
   (이전 반 이름표와 함께) 그대로 따라옵니다. */
async function studentMove(oldId, targetId, mode, name) {
  try {
    return await rpc('teacher_student_move', targs({
      p_student_id: oldId, p_target_class_id: targetId, p_mode: mode === 'both' ? 'both' : 'move',
    }));
  } catch (e) {
    /* 아직 새 함수가 없는 DB(예전 함수만 있을 때)만 예전 두 단계로 */
    if (!/could not find the function|schema cache|does not exist/i.test(String((e && e.message) || ''))) throw e;
    await rpc('student_add', targs({ p_class_id: targetId, p_student: name }));
    if (mode !== 'both') await rpc('student_remove', targs({ p_student_id: oldId }));
    return { ok: true, mode: mode === 'both' ? 'both' : 'move' };
  }
}
async function openStudentMove(cls, st) {
  let classes = store.classes;
  if (!classes) {
    try { classes = await rpc('class_list', targs()); store.classes = classes; }
    catch (e) { toast(e.message, 'err'); return; }
  }
  const others = (classes || []).filter((c) => c.id !== cls.id);
  if (!others.length) {
    modal(`
      <h2 style="margin-bottom:4px">반 옮기기</h2>
      <p class="small muted">옮길 다른 반이 아직 없어요. 새 반을 먼저 만들어 주세요.</p>
      <div class="row" style="justify-content:flex-end;margin-top:10px">
        <button class="btn ghost" data-close>닫기</button>
      </div>`);
    return;
  }
  const name = st.name || '';
  const optLabel = (c) => `${c.name} (${c.student_count || 0}명)`;
  const modeRow = (value, title, desc, checked) => `
    <label class="row" style="align-items:flex-start;gap:8px;background:#FAF7F0;border:1px solid #E7DFCE;border-radius:12px;padding:10px 12px;margin-bottom:8px;cursor:pointer">
      <input type="radio" name="mv-mode" value="${value}"${checked ? ' checked' : ''} style="width:18px;margin-top:3px">
      <span style="flex:1"><b>${title}</b><span class="tiny muted" style="display:block">${desc}</span></span>
    </label>`;
  modal(`
    <h2 style="margin-bottom:4px">반 옮기기</h2>
    <p class="small muted" style="margin-bottom:10px"><b>${esc(name)}</b> 학생을 '${esc(cls.name)}' 반 명단에서 다른 반으로 옮깁니다.</p>
    <label class="field"><span>옮길 반</span>
      <select id="mv-class">${others.map((c) => `<option value="${esc(c.id)}">${esc(optLabel(c))}</option>`).join('')}</select>
    </label>
    <div class="field"><span>처리 방식</span>
      ${modeRow('move', '반 옮기기', '이 반 명단에서 빼고, 고른 반으로 보냅니다.', true)}
      ${modeRow('both', '다른 반에도 함께 넣기', '두 반 명단에 모두 남습니다.', false)}
    </div>
    <p class="small muted">옛 반에서 남긴 질문·글쓰기·읽은 책은 그대로 남아, 새 반 화면에서 <b>이전 반 이름표</b>와 함께 보입니다.${st.startedOn ? ' 시작일은 옮긴 반 명단에서 다시 정해 주세요.' : ''}</p>
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="mv-go">옮기기</button>
    </div>`, {
    onMount(wrap, close) {
      $('#mv-go', wrap).addEventListener('click', async () => {
        const btn = $('#mv-go', wrap);
        const targetId = $('#mv-class', wrap).value;
        const mode = ($('input[name="mv-mode"]:checked', wrap) || {}).value || 'move';
        const target = others.find((c) => c.id === targetId);
        if (!target) { toast('옮길 반을 골라 주세요.', 'err'); return; }
        busy(btn, true);
        try {
          await studentMove(st.id, targetId, mode, name);
          store.classes = null;
          close();
          toast(`${name} → ${target.name} 반${mode === 'move' ? '으로 옮겼어요' : '에도 함께 넣었어요'} · 기록도 따라갑니다`);
          render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
}

async function classQuiz(body, cls) {
  const [quizzes, lookup, allHistory] = await Promise.all([
    rpc('quiz_list', targs()),
    rpc('quiz_lookup', { p_code: cls.join_code }),
    rpc('quiz_history', targs()).catch(() => []),
  ]);
  const active = lookup && lookup.active;
  const history = (allHistory || []).filter((h) => String(h.class_id) === String(cls.id));
  const openBooks = {};          /* 책별 접힘 상태 (기본: 접힘) */

  body.innerHTML = `
    <div class="card tight" style="margin-bottom:14px">
      <div class="spread">
        <div>
          <h3>실시간 퀴즈</h3>
          <p class="small muted" style="margin:0">학생은 반 코드 <b>${esc(cls.join_code)}</b>로 들어와 참여합니다.</p>
        </div>
        <a class="btn sm" href="#/teacher/quizzes">퀴즈 만들기</a>
      </div>
    </div>
    ${active ? `<div class="card" style="border-color:var(--gold)">
      <div class="spread">
        <div><span class="tag gold">진행 중</span> <b>${esc(active.title)}</b>
        <span class="small muted">· ${active.status === 'waiting' ? '대기 중' : '진행 중'} · ${active.joined}명 참여</span></div>
        <a class="btn primary" href="#/teacher/quiz/${active.id}">이어서 진행 →</a>
      </div></div>` : ''}
    <div class="card tight" style="margin-bottom:14px">
      <div class="row wrap" style="gap:8px;align-items:center">
        <div class="searchbox" style="flex:1;min-width:200px;max-width:420px"><input id="cq-q" placeholder="책 제목·퀴즈 제목으로 검색" autocomplete="off"></div>
        <button type="button" class="btn sm ghost hide" id="cq-toggle-all">모두 펼치기</button>
      </div>
      <div class="small muted" id="cq-count" style="margin-top:8px"></div>
    </div>
    <div class="stack" id="cq-list"></div>
    <div class="card flat" style="margin-top:16px">
      <div class="spread" style="margin-bottom:8px"><h3 style="margin:0">🏁 이 반의 지난 퀴즈</h3>
        <span class="small muted" id="cq-hcount">끝난 퀴즈 ${history.length}개</span></div>
      <div class="stack" id="cq-history"></div>
    </div>`;

  const drawQuizzes = (term) => {
    const q = String(term || '').trim();
    const box = $('#cq-list', body);
    const btnAll = $('#cq-toggle-all', body);
    const cnt = $('#cq-count', body);
    if (q) {
      const list = quizzes.filter((x) => quizHit(x, q));
      box.innerHTML = list.map((x) => quizRowHTML(x, {
        classes: [{ id: cls.id, name: cls.name }], showSelect: false, classId: cls.id, startLabel: '이 반에서 시작',
      })).join('')
        || `<div class="card empty"><span class="ico">🔍</span>‘${esc(q)}’에 맞는 퀴즈가 없어요. <a href="#/teacher/quizzes">퀴즈 만들기</a></div>`;
      if (cnt) cnt.textContent = `${list.length}개 찾았어요 (전체 ${quizzes.length}개)`;
      if (btnAll) btnAll.classList.add('hide');
      bindQuizRows(box, { onDeleted: () => render() });
      return;
    }
    const groups = quizBookGroups(quizzes);
    const anyClosed = groups.some((g) => !openBooks[g.key]);
    box.innerHTML = groups.length
      ? quizBookListHTML(groups, openBooks, null, { classId: cls.id, showSelect: false, startLabel: '이 반에서 시작' })
      : `<div class="card empty"><span class="ico">⚡</span>퀴즈가 없어요. <a href="#/teacher/quizzes">하나 만들어 보세요.</a></div>`;
    if (cnt) cnt.textContent = `퀴즈 ${quizzes.length}개 · 책 ${groups.length}권 — 책을 눌러 펼친 뒤 이 반에서 시작하세요.`;
    if (btnAll) {
      btnAll.classList.toggle('hide', !groups.length);
      btnAll.textContent = anyClosed ? '모두 펼치기' : '모두 접기';
    }
    bindQuizRows(box, { onDeleted: () => render() });
    $$('[data-qbook]', box).forEach((n) => n.addEventListener('click', () => {
      const k = n.dataset.qbook;
      openBooks[k] = !openBooks[k];
      drawQuizzes('');
    }));
  };

  const drawHistory = () => {
    const box = $('#cq-history', body);
    box.innerHTML = history.map(quizHistoryRowHTML).join('')
      || '<div class="small muted">이 반에서 끝난 퀴즈가 아직 없어요.</div>';
    const cnt = $('#cq-hcount', body);
    if (cnt) cnt.textContent = `끝난 퀴즈 ${history.length}개`;
    bindQuizHistory(box, history, drawHistory);
  };

  drawQuizzes('');
  drawHistory();

  const qInput = $('#cq-q', body);
  if (qInput) qInput.addEventListener('input', debounce((e) => drawQuizzes(e.target.value), 140));
  const btnAll = $('#cq-toggle-all', body);
  if (btnAll) btnAll.addEventListener('click', () => {
    const groups = quizBookGroups(quizzes);
    const anyClosed = groups.some((g) => !openBooks[g.key]);
    groups.forEach((g) => { openBooks[g.key] = anyClosed; });
    drawQuizzes('');
  });
}

function classAnthologyTab(body, cls) {
  body.innerHTML = `
    <div class="card">
      <h3>연간 문집 만들기</h3>
      <p class="small muted">이 반의 글을 모아 인쇄용 PDF와 이북(EPUB)으로 묶습니다.</p>
      <a class="btn primary" href="#/teacher/anthology?class=${cls.id}">문집 만들기 →</a>
    </div>`;
}

/* ============================================================
   CATALOG
   ============================================================ */
const CAT_TTL = 10 * 60 * 1000; /* 남이 공유한 목록이 오래 남지 않게 10분 */
/* 여러 권 선택 이동에서 화면을 다시 그려도 보던 단계(칩)는 그대로 두기 */
let catalogStageKey = '';
/* 남이 공유한 책은 내 것이 아니라 단계를 옮길 수 없다 (book_update 도 거절) */
function canMoveBook(b) { return !!b && !b.shared_by_other; }
async function loadCatalog() {
  if (store.catalog) return store.catalog;
  const cached = readJSON(sessionStorage.getItem(catKey()));
  if (cached && Array.isArray(cached.rows) && cached.rows.length
      && Date.now() - (cached.t || 0) < CAT_TTL) {
    store.catalog = cached.rows;
    return cached.rows;
  }
  const data = await rpc('catalog', targs());
  store.catalog = data;
  try { sessionStorage.setItem(catKey(), JSON.stringify({ t: Date.now(), rows: data })); } catch (e) {}
  return data;
}

/* ---------- 목록(단계) · 시리즈 묶음 ---------- */
const SERIES_DEFS = [
  { key: 'wanni', label: '푸른 사자 와니니', re: /^푸른\s*사자\s*와니니/ },
  { key: 'bike', label: '불량한 자전거 여행', re: /^불량한\s*자전거\s*여행/ },
  { key: 'space', label: '우주 학교', re: /^우주\s*학교/ },
  { key: 'sherlock', label: '셜록 홈즈', re: /^셜록\s*홈즈/ },
];
function seriesOf(title) {
  const t = String(title || '').trim();
  return SERIES_DEFS.find((d) => d.re.test(t)) || null;
}
function groupSeries(list) {
  const numOf = (t) => {
    const m = String(t || '').match(/(\d+)\s*(?:권)?\s*$/);
    return m ? Number(m[1]) : 0;
  };
  const out = [];
  const done = new Set();
  list.forEach((b) => {
    const d = seriesOf(b.title);
    if (!d) { out.push({ type: 'book', book: b }); return; }
    if (done.has(d.key)) return;
    const members = list.filter((x) => { const s = seriesOf(x.title); return s && s.key === d.key; })
      .sort((a, b2) => numOf(a.title) - numOf(b2.title) || String(a.title).localeCompare(String(b2.title), 'ko'));
    if (members.length < 2) { out.push({ type: 'book', book: b }); return; }
    done.add(d.key);
    out.push({ type: 'series', def: d, books: members });
  });
  return out;
}
function seriesCovers(books) {
  const cs = books.slice(0, 3);
  return `<span class="ser-covers">${cs.map((b, i) => `<span class="ser-cover" style="left:${i * 12}px;z-index:${9 - i}">${b.cover_url
    ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : `<span class="ph">📕</span>`}</span>`).join('')}</span>`;
}

async function viewCatalog() {
  renderTopbar('catalog');
  await syncTeacherFlags();
  if (!store.teacher) return;
  const [books, myLists] = await Promise.all([
    loadCatalog(),
    rpc('my_lists', targs()).catch(() => []),
  ]);
  const myId = (store.teacher && store.teacher.id)
    || ((books.find((b) => b.mine) || {}).owner_teacher_id) || null;
  const listByName = {};
  myLists.forEach((l) => { listByName[l.name] = l; });

  const keyOf = (b) => (MERGED_STAGES.includes(b.stage) && (!b.owner_teacher_id || b.mine))
    ? `stage|${b.stage}`
    : `${b.owner_teacher_id || ''}|${b.stage}`;
  const units = [];
  const seenKeys = new Set();
  books.forEach((b) => {
    const k = keyOf(b);
    if (seenKeys.has(k)) return;
    seenKeys.add(k);
    const ownerId = b.owner_teacher_id || null;
    const merged = k.startsWith('stage|');
    units.push({
      key: k, stage: b.stage, ownerId: merged ? null : ownerId,
      ownerName: b.owner_name || '',
      mine: merged ? false : (!!ownerId && !!b.mine),
      common: merged || !ownerId,
      merged,
      shared: !merged && !!ownerId && !b.mine,
    });
  });
  myLists.forEach((l) => {
    const k = `${myId}|${l.name}`;
    if (seenKeys.has(k)) return;
    seenKeys.add(k);
    units.push({ key: k, stage: l.name, ownerId: myId, ownerName: store.teacher.name,
      mine: true, common: false, shared: false });
  });
  const stageRank = (u) => {
    const i = STAGE_ORDER.indexOf(u.stage);
    if (u.common || (u.mine && i >= 0)) return [0, i < 0 ? 900 : i, 0];
    if (u.mine) {
      const l = listByName[u.stage];
      return [1, l && l.seq != null ? l.seq : 900, 0];
    }
    return [2, 0, 0];
  };
  /* '⇅ 목록 순서'에서 정한 순서가 있으면 그 순서를 먼저 따랐다. */
  const orderNames = listOrderNames();
  const orderIdx = (nm) => { const i = orderNames.indexOf(nm); return i < 0 ? 9999 : i; };
  units.sort((a, b) => {
    const oa = orderIdx(a.stage), ob = orderIdx(b.stage);
    if (oa !== ob) return oa - ob;
    const ra = stageRank(a), rb = stageRank(b);
    if (ra[0] !== rb[0]) return ra[0] - rb[0];
    if (ra[1] !== rb[1]) return ra[1] - rb[1];
    return String(a.ownerName).localeCompare(String(b.ownerName), 'ko')
      || String(a.stage).localeCompare(String(b.stage), 'ko');
  });

  const state = {
    stageKey: (units.some((u) => u.key === catalogStageKey) ? catalogStageKey : ''),
    q: '', view: 'card', open: {},
    sel: false, picked: new Set(), selStage: '', selMode: '', visible: [],
  };

  const chipHtml = (u) => {
    const n = books.filter((b) => keyOf(b) === u.key).length;
    const mineN = u.merged ? books.filter((b) => keyOf(b) === u.key && b.mine).length : 0;
    const mineShared = u.merged
      ? books.filter((b) => keyOf(b) === u.key && b.mine && b.is_shared).length : 0;
    const mineLocked = mineN - mineShared;
    const icon = u.shared ? '🌐 ' : (u.mine && listByName[u.stage] ? '🗂 ' : (u.mine ? '🔒 ' : ''));
    const owner = u.shared ? `<span class="tiny muted">${esc(u.ownerName)} 샘</span>` : '';
    const sharing = u.mine && listByName[u.stage] && listByName[u.stage].is_shared
      ? '<span class="tiny" title="다른 선생님과 공유 중">🌐</span>' : '';
    const lock = (u.merged && (mineShared || mineLocked))
      ? `<span class="tiny" title="${mineShared ? `내 이름으로 공유한 책 ${mineShared}권` : ''}${mineShared && mineLocked ? ' · ' : ''}${mineLocked ? `나만 보는 책 ${mineLocked}권` : ''}">${mineShared ? '🌐' : ''}${mineLocked ? '🔒' : ''}</span>` : '';
    return `<button class="chip${u.key === state.stageKey ? ' on' : ''}" data-key="${esc(u.key)}">${icon}${esc(u.stage)} ${owner}${sharing}${lock} <span class="tiny muted">${n}</span></button>`;
  };

  $('#view').innerHTML = `
    <div class="spread" style="margin-bottom:8px">
      <div><h1>도서 목록</h1>
        <p class="small muted" style="margin:2px 0 0">${books.length}권 · 단계별 인문고전 목록과 수업 자료</p>
        <p class="tiny muted" style="margin:4px 0 0">반별로 학생에게 보여줄 목록은 <a href="#/teacher">내 반</a> → 반을 연 뒤 <b>📚 학생에게 보여줄 책 → 바꾸기</b>에서 정해요.</p></div>
      <div class="searchbox" style="max-width:320px"><input id="book-q" placeholder="책 제목·지은이·출판사로 찾기"></div>
    </div>
    <div class="chips" id="stage-chips" style="margin:16px 0">
      <button class="chip${state.stageKey ? '' : ' on'}" data-key="">전체</button>
      ${units.map(chipHtml).join('')}
      <button class="chip ghost-chip" id="add-list" title="내 개인 목록 만들기">＋ 내 목록</button>
      <button class="chip ghost-chip" id="browse-lists" title="다른 선생님이 공유한 목록까지 둘러보고 내 목록으로 가져오기">🌐 목록 둘러보기</button>
      <button class="chip ghost-chip" id="list-order" title="목록 순서를 내 마음대로 바꾸기">⇅ 목록 순서</button>
    </div>
    <div id="list-tools"></div>
    <div class="small muted" id="cat-count" style="margin-bottom:10px"></div>
    <div class="spread" style="margin:-4px 0 10px">
      <span></span>
      <div class="chips" id="view-toggle">
        <button type="button" class="chip on" data-vmode="card">🖼 크게 보기</button>
        <button type="button" class="chip" data-vmode="list">☰ 작게 보기</button>
        <button type="button" class="chip" id="sel-toggle" title="체크해서 여러 권을 한 번에 다른 단계로 옮기기">☑️ 선택 이동</button>
        <button type="button" class="chip hide" id="book-order" title="이 목록 안의 책 순서를 바꾸기">⇅ 책 순서</button>
      </div>
    </div>
    <div class="grid books" id="book-grid"></div>
    <div id="book-table" class="hide"></div>
    <div id="sel-bar" class="selbar hide"></div>`;

  /* ---------- 여러 권 선택 이동 ---------- */
  const pickedOf = (b) => state.picked.has(String(b.id));
  const selBoxHTML = (b, inline) => {
    if (!canMoveBook(b)) {
      return `<span class="selbox na${inline ? ' inl' : ''}" title="다른 선생님이 공유한 책이라 옮길 수 없어요">🔒</span>`;
    }
    const on = pickedOf(b);
    return `<span class="selbox${inline ? ' inl' : ''}${on ? ' on' : ''}" aria-hidden="true">${on ? '✓' : ''}</span>`;
  };
  const stageOptions = (() => {
    const set = new Set();
    units.forEach((u) => { if (u.stage) set.add(u.stage); });
    myLists.forEach((l) => { if (l.name) set.add(l.name); });
    STAGE_ORDER.forEach((s) => set.add(s));
    return orderStages(Array.from(set).filter(Boolean));
  })();

  const bookCard = (b) => `
      <a class="bookcard${state.sel ? ' selmode' : ''}${state.sel && pickedOf(b) ? ' picked' : ''}" href="#/teacher/catalog/${b.id}"${state.sel ? ` data-selbook="${esc(String(b.id))}"` : ''}>
        ${state.sel ? selBoxHTML(b, false) : ''}
        <div class="cover">${b.cover_url
          ? `<img src="${esc(b.cover_url)}" alt="${esc(b.title)} 표지" loading="lazy" onerror="this.parentNode.innerHTML='<span class=ph>${esc(b.title)}</span>'">`
          : `<span class="ph">${esc(b.title)}</span>`}</div>
        <div class="meta">
          <span class="t">${esc(b.title)}</span>
          <span class="a">${esc(b.author || '지은이 미상')}</span>
          <span class="a">${esc(b.publisher || '')}${b.pages ? ` · ${b.pages}쪽` : ''}</span>
          <span class="row" style="gap:4px;align-self:flex-start">
            ${b.mine && MERGED_STAGES.includes(b.stage) && !b.is_shared ? '<span class="tag navy">🔒 나만 보기</span>' : ''}
            ${b.shared_by_other ? `<span class="tag green">공유</span>` : ''}
            ${b.material_count ? `<span class="tag gold">자료 ${b.material_count}</span>` : ''}
          </span>
        </div>
      </a>`;

  const draw = () => {
    const list = books.filter((b) => {
      if (state.stageKey && keyOf(b) !== state.stageKey) return false;
      if (state.q) {
        const q = state.q.toLowerCase();
        if (!((b.title || '').toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q)
          || (b.publisher || '').toLowerCase().includes(q))) return false;
      }
      return true;
    });
    syncOrderBtn();
    state.visible = list;
    $('#cat-count').textContent = `${list.length}권`;
    $('#book-grid').classList.toggle('hide', state.view === 'list');
    $('#book-table').classList.toggle('hide', state.view !== 'list');

    const units2 = groupSeries(list);
    $('#book-grid').innerHTML = units2.map((u) => {
      if (u.type === 'book') return bookCard(u.book);
      const open = !!state.open[u.def.key];
      return `<div class="card tight series-card" style="grid-column:1/-1">
        <div class="spread" data-series="${u.def.key}" style="cursor:pointer">
          <div class="row" style="gap:12px;align-items:center;min-width:0">
            ${seriesCovers(u.books)}
            <div style="min-width:0">
              <b style="font-family:'Jua',sans-serif;font-weight:400;font-size:17px;color:var(--navy)">📚 ${esc(u.def.label)} 시리즈</b>
              <div class="small muted">${u.books.length}권 · ${open ? '접기' : '눌러서 펼치기'}</div>
            </div>
          </div>
          <button type="button" class="btn sm ghost" data-series="${u.def.key}">${open ? '접기 ▴' : '펼치기 ▾'}</button>
        </div>
        ${open ? `<div class="grid books" style="margin-top:12px">${u.books.map(bookCard).join('')}</div>` : ''}
      </div>`;
    }).join('') || `<div class="card empty" style="grid-column:1/-1"><span class="ico">🔍</span>찾는 책이 없어요.</div>`;

    $('#book-table').innerHTML = (() => {
      if (!units2.length) return `<div class="card empty"><span class="ico">🔍</span>찾는 책이 없어요.</div>`;
      const rowOf = (b, extra) => `<tr class="bt-row${extra}${state.sel && pickedOf(b) ? ' picked' : ''}" ${
        state.sel ? `data-selbook="${esc(String(b.id))}"` : `data-href="#/teacher/catalog/${b.id}"`}>${
        state.sel ? `<td class="bt-sel">${selBoxHTML(b, true)}</td>` : ''}${bookTableCells(b)}</tr>`;
      const rows = units2.map((u) => {
        if (u.type === 'book') return rowOf(u.book, '');
        const open = !!state.open[u.def.key];
        const head = `<tr class="series-row" data-series="${u.def.key}" style="cursor:pointer">
          <td colspan="${state.sel ? 7 : 6}"><span class="series-line">📚 <b>${esc(u.def.label)} 시리즈</b>
            <span class="tag gold">${u.books.length}권</span>
            <span class="small muted">${open ? '접기 ▴' : '펼치기 ▾'}</span></span></td></tr>`;
        const members = open ? u.books.map((b) => rowOf(b, ' series-member')).join('') : '';
        return head + members;
      }).join('');
      return `<div class="card tight" style="overflow-x:auto">
        <table class="table bt-table${state.sel ? ' sel' : ''}">
          <thead><tr>${state.sel ? '<th class="bt-sel"></th>' : ''}<th>표지</th><th>제목</th><th>지은이</th><th>출판사</th><th>단계</th><th>쪽수</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`;
    })();
    if (state.sel) {
      $$('[data-selbook]', $('#book-grid')).forEach((n) => n.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        togglePick(n.dataset.selbook);
      }));
      $$('tr[data-selbook]', $('#book-table')).forEach((tr) => tr.addEventListener('click', (e) => {
        e.preventDefault();
        togglePick(tr.dataset.selbook);
      }));
    } else {
      bindBookTable($('#book-table'));
    }
    $$('[data-series]', $('#book-grid')).forEach((n) => n.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const k = n.dataset.series;
      state.open[k] = !state.open[k];
      draw();
    }));
    $$('[data-series]', $('#book-table')).forEach((n) => n.addEventListener('click', (e) => {
      e.preventDefault();
      const k = n.dataset.series;
      state.open[k] = !state.open[k];
      draw();
    }));
    drawSelBar();
  };

  /* 선택 모드: 체크한 책을 모아 한 번에 다른 단계(목록)로 옮깁니다. */
  const togglePick = (id) => {
    const b = books.find((x) => String(x.id) === String(id));
    if (!b || !canMoveBook(b)) return;
    const k = String(b.id);
    if (state.picked.has(k)) state.picked.delete(k); else state.picked.add(k);
    paintPick();
  };
  const paintPick = () => {
    $$('[data-selbook]', $('#view')).forEach((n) => {
      const on = state.picked.has(n.dataset.selbook);
      n.classList.toggle('picked', on);
      const box = $('.selbox', n);
      if (box && !box.classList.contains('na')) {
        box.classList.toggle('on', on);
        box.textContent = on ? '✓' : '';
      }
    });
    drawSelBar();
  };
  const drawSelBar = () => {
    const bar = $('#sel-bar');
    if (!bar) return;
    bar.classList.toggle('hide', !state.sel);
    if (!state.sel) { bar.innerHTML = ''; return; }
    const movable = state.visible.filter(canMoveBook);
    const allOn = movable.length > 0 && movable.every(pickedOf);
    const n = state.picked.size;
    const outside = state.stageKey
      ? books.filter((b) => pickedOf(b) && keyOf(b) !== state.stageKey).length : 0;
    bar.innerHTML = `
      <div class="selbar-in">
        <b class="cnt">${n}권 선택됨</b>
        ${outside ? `<span class="tiny muted">다른 단계 ${outside}권 포함</span>` : ''}
        <button type="button" class="btn sm ghost" id="sel-all">${allOn ? '보이는 책 선택 해제' : '보이는 책 모두 선택'}</button>
        <span class="grow"></span>
        <select id="sel-mode" title="옮기면서 공유 방식을 바꿀 때 고릅니다" style="width:auto;min-width:132px;max-width:46vw">
          <option value=""${state.selMode === '' ? ' selected' : ''}>공유 방식 그대로</option>
          <option value="teacher"${state.selMode === 'teacher' ? ' selected' : ''}>🌐 내 이름으로 공유</option>
          ${isListAdmin() ? `<option value="common"${state.selMode === 'common' ? ' selected' : ''}>📚 이름 없이 기본 목록에</option>` : ''}
          <option value="private"${state.selMode === 'private' ? ' selected' : ''}>🔒 나만 보기</option>
        </select>
        <select id="sel-stage" title="옮길 단계(목록)" style="width:auto;min-width:132px;max-width:46vw">
          <option value="">옮길 단계…</option>
          ${stageOptions.map((s) => `<option value="${esc(s)}"${state.selStage === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}
        </select>
        <button type="button" class="btn sm gold" id="sel-go"${n ? '' : ' disabled'}>옮기기</button>
        <button type="button" class="btn sm ghost" id="sel-close">닫기</button>
      </div>
      ${state.visible.some((b) => !canMoveBook(b))
        ? '<div class="tiny muted" style="margin-top:4px">🔒 표시된 책은 다른 선생님이 공유한 책이라 옮길 수 없어요.</div>' : ''}`;
    $('#sel-all').addEventListener('click', () => {
      const list2 = state.visible.filter(canMoveBook);
      const all2 = list2.length > 0 && list2.every(pickedOf);
      list2.forEach((b) => {
        const k = String(b.id);
        if (all2) state.picked.delete(k); else state.picked.add(k);
      });
      paintPick();
    });
    $('#sel-stage').addEventListener('change', (e) => { state.selStage = e.target.value; });
    const selModeBox = $('#sel-mode');
    if (selModeBox) selModeBox.addEventListener('change', (e) => { state.selMode = e.target.value; });
    $('#sel-go').addEventListener('click', runMove);
    $('#sel-close').addEventListener('click', () => {
      state.sel = false; state.picked.clear(); state.selStage = ''; state.selMode = '';
      const t = $('#sel-toggle'); if (t) t.classList.remove('on');
      draw();
    });
  };

  const runMove = async () => {
    const to = state.selStage;
    const pickedMode = state.selMode;
    const items = books.filter((b) => pickedOf(b) && canMoveBook(b));
    if (!items.length) { toast('옮길 책을 먼저 체크해 주세요', 'err'); return; }
    if (!to) {
      toast('옮길 단계를 먼저 골라 주세요', 'err');
      const s = $('#sel-stage'); if (s) s.focus();
      return;
    }
    const commonCnt = items.filter((b) => !b.owner_teacher_id).length;
    const modeNote = state.selMode === 'teacher' ? '\n\n옮긴 책은 내 이름으로 공유돼 다른 선생님 화면에도 보여요.'
      : state.selMode === 'private' ? '\n\n옮긴 책은 나만 보는 책이 돼요.'
        : state.selMode === 'common' ? '\n\n옮긴 책은 이름 없는 기본 목록 책이 돼요. (공용이라 수업 메모는 지워져요)'
          : '';
    const msg = `선택한 ${items.length}권을 '${to}' 단계로 옮길까요?`
      + (commonCnt
        ? (state.selMode === 'common' || (state.selMode === '' && isListAdmin())
          ? `\n\n공용 책 ${commonCnt}권이 모든 선생님 화면에서 함께 바뀌어요. (공용 원본을 그대로 고침)`
          : `\n\n공용 책 ${commonCnt}권은 내 화면에서만 옮겨져요. (원본은 그 자리에 그대로)`)
        : '')
      + modeNote;
    if (!(await modalConfirm('선택한 책을 옮길까요?', msg, '옮기기', false))) return;
    const btn = $('#sel-go');
    if (btn) { btn.disabled = true; btn.textContent = `옮기는 중… 0/${items.length}`; }
    let ok = 0, copied = 0;
    const fails = [];
    for (const b of items) {
      try {
        const res = await rpc('book_update', targs({
          p_book_id: b.id,
          p_title: b.title || '',
          p_author: b.author || '',
          p_publisher: b.publisher || '',
          p_pages: b.pages || null,
          p_stage: to,
          p_cover_url: b.cover_url || '',
          p_note: b.note || '',
          p_link: b.link || '',
          p_share_mode: pickedMode || null,
        }));
        if (res && res.changed_copy) copied += 1;
        ok += 1;
      } catch (e) { fails.push(`${b.title} — ${e.message}`); }
      if (btn) btn.textContent = `옮기는 중… ${ok + fails.length}/${items.length}`;
    }
    clearCatalogCache();
    state.sel = false; state.picked.clear(); state.selStage = ''; state.selMode = '';
    if (fails.length) {
      toast(`${ok}권 옮겼어요 · ${fails.length}권은 못 옮겼어요`, 'err');
      console.warn('옮기지 못한 책:', fails);
    } else {
      const tail = copied
        ? (pickedMode === 'teacher' ? ` · ${copied}권은 내 이름으로 공유` : ` · ${copied}권은 내 화면에만`)
        : '';
      toast(`${ok}권을 '${to}' 단계로 옮겼어요${tail}`);
    }
    render();
  };

  /* ---------- ⇅ 책 순서: 지금 열린 목록의 책 순서를 바꿀 수 있는지 ----------
     내 목록(내 책)은 내가, 공용 단계·공용 책은 대표 선생님(이지영)만 바꿀 수 있다.
     다른 선생님이 공유한 목록은 그 선생님 책이라 바꿀 수 없다. */
  const orderAllowed = () => {
    const u = units.find((x) => x.key === state.stageKey);
    if (!u || u.shared) return false;
    if (isListAdmin()) return true;
    return !!(u.mine && !u.common);
  };
  const stageBooks = () => books.filter((b) => keyOf(b) === state.stageKey);
  const stageLabel = () => {
    const u = units.find((x) => x.key === state.stageKey);
    return (u && u.stage) || '';
  };
  const syncOrderBtn = () => {
    const btn = $('#book-order');
    if (!btn) return;
    const n = state.stageKey ? stageBooks().length : 0;
    btn.classList.toggle('hide', !(orderAllowed() && n > 1));
    btn.title = n > 1
      ? `${stageLabel()} ${n}권의 순서를 바꿉니다`
      : '책이 두 권 이상인 목록에서 순서를 바꿀 수 있어요';
  };

  const drawTools = () => {
    const box = $('#list-tools');
    const u = units.find((x) => x.key === state.stageKey);
    if (!u) { box.innerHTML = ''; return; }
    if (u.common) {
      const n = books.filter((b) => keyOf(b) === u.key).length;
      const mineN = books.filter((b) => keyOf(b) === u.key && b.mine).length;
      box.innerHTML = `
      <div class="card tight" style="margin-bottom:12px">
        <div class="spread wrap" style="gap:8px">
          <div><span class="tag green">공용</span> <b>${esc(u.stage)}</b>
            <span class="tag">🌐 공용 기본 목록</span>
            <div class="small muted">${n}권 · ${isListAdmin()
              ? '운영진만 이 공용 목록을 직접 고칠 수 있어요. 다른 선생님이 고치면 내 화면에만 저장됩니다.'
              : '고치면 내 화면에만 저장되고 공용 원본은 그대로예요.'}${mineN
              ? ` 이 중 <b>${mineN}권</b>은 내가 넣은·고친 책이에요.` : ''}</div></div>
          <div class="row wrap">
            <button class="btn sm gold" id="pl-add">＋ 이 단계에 책 추가</button>
          </div>
        </div>
      </div>`;
      const a = $('#pl-add'); if (a) a.addEventListener('click', () => openBookAdd(u.stage, {}));
      return;
    }
    if (u.mine && !listByName[u.stage]) {
      const n = books.filter((b) => keyOf(b) === u.key).length;
      box.innerHTML = `
      <div class="card tight" style="margin-bottom:12px;border-color:var(--gold)">
        <div class="spread wrap" style="gap:8px">
          <div><span class="tag gold">내 자료</span> <b>${esc(u.stage)}</b>
            <span class="tag navy">🔒 나만 보기</span>
            <div class="small muted">${n}권 · 이 단계는 다른 선생님께 보이지 않아요. 내 반 학생에게는 우리 반 책으로 넣은 것만 보여요.</div></div>
          <div class="row wrap">
            <button class="btn sm gold" id="pl-add">＋ 이 단계에 책 추가</button>
          </div>
        </div>
      </div>`;
      const a = $('#pl-add'); if (a) a.addEventListener('click', () => openBookAdd(u.stage, {}));
      return;
    }
    if (u.mine) {
      const lst = listByName[u.stage] || {};
      const sh = !!lst.is_shared;
      box.innerHTML = `
      <div class="card tight" style="margin-bottom:12px;border-color:var(--gold)">
        <div class="spread wrap" style="gap:8px">
          <div>
            <span class="tag gold">내 목록</span> <b>${esc(u.stage)}</b>
            <span class="tag ${sh ? 'green' : 'navy'}">${sh ? '🌐 다른 선생님과 공유 중' : '🔒 나만 보기'}</span>
            <div class="small muted">${sh
              ? '책 정보(제목·지은이·출판사)만 다른 선생님께 보여요. 수업 메모·자료·아이들 글은 나만 봅니다.'
              : '나와 내 학생에게만 보여요. 필요하면 다른 선생님과 공유할 수 있어요.'}</div>
          </div>
          <div class="row wrap">
            <button class="btn sm gold" id="pl-add">＋ 이 목록에 책 추가</button>
            <button class="btn sm ghost" id="pl-rename">이름·공유 설정</button>
            <button class="btn sm ghost" id="pl-del" style="color:var(--rose)">목록 지우기</button>
          </div>
        </div>
      </div>`;
      const a = $('#pl-add'); if (a) a.addEventListener('click', () => openBookAdd(u.stage, { sharedInit: sh }));
      const r = $('#pl-rename'); if (r) r.addEventListener('click', () => openListRename(lst));
      const d = $('#pl-del'); if (d) d.addEventListener('click', () => openListDelete(lst));
      return;
    }
    box.innerHTML = `
      <div class="card tight" style="margin-bottom:12px">
        <div class="spread wrap" style="gap:8px">
          <div><span class="tag green">공유</span> <b>${esc(u.ownerName)}</b> 선생님이 공유한 <b>${esc(u.stage)}</b> 목록
            <div class="small muted">책 정보만 보여요. 수업 메모·자료·아이들 글은 볼 수 없어요. 책을 고치면 내 화면에만 저장돼요.</div></div>
          <span class="tag">읽기 전용</span>
        </div>
      </div>`;
  };

  $$('#stage-chips [data-key]').forEach((c) => c.addEventListener('click', () => {
    state.stageKey = c.dataset.key;
    catalogStageKey = c.dataset.key;
    state.open = {};
    $$('#stage-chips [data-key]').forEach((x) => x.classList.toggle('on', x === c));
    drawTools();
    draw();
  }));
  $('#add-list').addEventListener('click', openListCreate);
  const browseBtn = $('#browse-lists');
  if (browseBtn) browseBtn.addEventListener('click', () => openListBrowse({ mode: 'copy' }));
  $('#list-order').addEventListener('click', () => openListOrder(units.map((u) => u.stage), myLists));
  const orderBtn = $('#book-order');
  if (orderBtn) orderBtn.addEventListener('click', () => {
    if (!orderAllowed()) return;
    openBookOrder(stageLabel(), stageBooks());
  });
  $$('#view-toggle [data-vmode]').forEach((c) => c.addEventListener('click', () => {
    state.view = c.dataset.vmode;
    $$('#view-toggle .chip').forEach((x) => x.classList.toggle('on', x === c));
    draw();
  }));
  $('#book-q').addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); draw(); }, 160));
  $('#sel-toggle').addEventListener('click', () => {
    state.sel = !state.sel;
    if (!state.sel) { state.picked.clear(); state.selStage = ''; state.selMode = ''; }
    $('#sel-toggle').classList.toggle('on', state.sel);
    draw();
  });
  drawTools();
  draw();
}

/* ---------- 내 목록 만들기 · 고치기 ---------- */
const SHARE_NOTE = '책 정보(제목·지은이·출판사·표지·쪽수)만 다른 선생님께 보여요. 수업 메모·수업 자료·아이들 글은 그대로 나만 봅니다.';
const PRIVATE_NOTE = '나만 볼 수 있어요. 내 반 학생에게는 우리 반 책으로 넣은 것만 보여요.';
function sharePicker(prefix, on) {
  return `
    <div class="field"><span>공개 범위</span>
      <div class="chips" id="${prefix}-share">
        <button type="button" class="chip ${on ? '' : 'on'}" data-share="0">🔒 나만 보기 (비공개)</button>
        <button type="button" class="chip ${on ? 'on' : ''}" data-share="1">🌐 다른 선생님과 공유</button>
      </div>
      <div class="small muted" id="${prefix}-share-note" style="margin-top:6px">${on ? SHARE_NOTE : PRIVATE_NOTE}</div>
    </div>`;
}
function bindSharePicker(wrap, prefix, initial) {
  const st = { shared: !!initial };
  const btns = $$(`#${prefix}-share [data-share]`, wrap);
  btns.forEach((b) => b.addEventListener('click', () => {
    st.shared = b.dataset.share === '1';
    btns.forEach((x) => x.classList.toggle('on', x === b));
    $(`#${prefix}-share-note`, wrap).textContent = st.shared ? SHARE_NOTE : PRIVATE_NOTE;
  }));
  return st;
}

function openListCreate() {
  modal(`
    <h2 style="margin-bottom:4px">내 목록 만들기</h2>
    <p class="small muted">내가 읽히고 싶은 책을 나만의 목록으로 모아 둘 수 있어요.</p>
    <label class="field"><span>목록 이름</span><input id="pl-name" placeholder="예: 겨울방학 특별반" maxlength="20"></label>
    ${sharePicker('pl', false)}
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="pl-save">만들기</button>
    </div>`, {
    onMount(wrap, close) {
      setTimeout(() => $('#pl-name', wrap).focus(), 30);
      const share = bindSharePicker(wrap, 'pl', false);
      $('#pl-save', wrap).addEventListener('click', async () => {
        const nm = $('#pl-name', wrap).value.trim();
        if (!nm) { toast('목록 이름을 넣어 주세요.', 'err'); return; }
        const btn = $('#pl-save', wrap);
        busy(btn, true);
        try {
          await rpc('list_create', targs({ p_list_name: nm, p_is_shared: share.shared }));
          clearCatalogCache();
          close(); toast(`'${nm}' 목록을 만들었어요${share.shared ? ' · 다른 선생님과 공유' : ''}`); render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
}

function openListRename(lst) {
  if (!lst || !lst.id) return;
  modal(`
    <h2 style="margin-bottom:4px">목록 설정</h2>
    <p class="small muted">이름과 공개 범위를 바꿀 수 있어요.</p>
    <label class="field"><span>목록 이름</span><input id="pl-rname" value="${esc(lst.name)}" maxlength="20"></label>
    ${sharePicker('plr', !!lst.is_shared)}
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="pl-rsave">저장</button>
    </div>`, {
    onMount(wrap, close) {
      const share = bindSharePicker(wrap, 'plr', !!lst.is_shared);
      $('#pl-rsave', wrap).addEventListener('click', async () => {
        const nm = $('#pl-rname', wrap).value.trim();
        if (!nm) { toast('이름을 넣어 주세요.', 'err'); return; }
        const btn = $('#pl-rsave', wrap);
        busy(btn, true);
        try {
          await rpc('list_rename', targs({ p_list_id: lst.id, p_new_name: nm, p_is_shared: share.shared }));
          clearCatalogCache();
          close(); toast('저장했어요'); render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
}

async function openListDelete(lst) {
  if (!lst) return;
  if (!(await modalConfirm(`'${lst.name}' 목록을 지울까요?`, `이 목록에 넣은 책 ${lst.book_count || 0}권도 함께 지워집니다.`, '지우기', true))) return;
  rpc('list_delete', targs({ p_list_id: lst.id }))
    .then(() => {
      clearCatalogCache();
      toast('목록을 지웠어요'); render();
    })
    .catch((e) => toast(e.message, 'err'));
}

/* ---------- ⇅ 목록 순서 ----------
   지금 보이는 칩 순서를 시작점으로, ▲ ▼ 로 바꿔서 저장한다.
   저장하면 도서 목록 칩·책 고치기 창의 단계 목록이 이 순서를 따른다. */
function openListOrder(currentOrder, myLists) {
  const order = [];
  const push = (n) => { const s = String(n || '').trim(); if (s && order.indexOf(s) < 0) order.push(s); };
  (currentOrder || []).forEach(push);
  (myLists || []).forEach((l) => push(l.name));
  STAGE_ORDER.forEach(push);
  const first = order.slice();

  modal(`
    <h2 style="margin-bottom:4px">⇅ 목록 순서</h2>
    <p class="small muted">▲ ▼ 로 순서를 바꾸고 저장을 누르면, 도서 목록 칩과 책 고치기 창의 단계 순서가 함께 바뀝니다.</p>
    <div id="lo-list" style="margin-top:6px"></div>
    <div class="row wrap" style="justify-content:space-between;margin-top:12px">
      <button type="button" class="btn sm ghost" id="lo-reset">지금 순서로 되돌리기</button>
      <span class="row" style="gap:6px">
        <button type="button" class="btn ghost" data-close>취소</button>
        <button type="button" class="btn primary" id="lo-save">저장</button>
      </span>
    </div>`, {
    onMount(wrap, close) {
      const listBox = $('#lo-list', wrap);
      const draw = () => {
        listBox.innerHTML = order.map((nm, i) => `
          <div class="row" style="gap:8px;align-items:center;justify-content:space-between;padding:5px 2px;border-bottom:1px solid var(--ivory-2)">
            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${i + 1}.</b> ${esc(nm)}</span>
            <span class="row" style="gap:4px;flex:none">
              <button type="button" class="btn sm ghost" data-up="${i}"${i === 0 ? ' disabled' : ''} title="위로">▲</button>
              <button type="button" class="btn sm ghost" data-down="${i}"${i === order.length - 1 ? ' disabled' : ''} title="아래로">▼</button>
            </span>
          </div>`).join('');
        $$('[data-up]', listBox).forEach((b) => b.addEventListener('click', () => {
          const i = Number(b.dataset.up);
          if (i < 1) return;
          [order[i - 1], order[i]] = [order[i], order[i - 1]];
          draw();
        }));
        $$('[data-down]', listBox).forEach((b) => b.addEventListener('click', () => {
          const i = Number(b.dataset.down);
          if (i >= order.length - 1) return;
          [order[i + 1], order[i]] = [order[i], order[i + 1]];
          draw();
        }));
      };
      draw();
      $('#lo-reset', wrap).addEventListener('click', () => {
        order.length = 0;
        first.forEach((n) => order.push(n));
        draw();
      });
      $('#lo-save', wrap).addEventListener('click', async () => {
        const btn = $('#lo-save', wrap);
        busy(btn, true);
        try {
          const res = await rpc('teacher_list_order_save', targs({ p_order: order.slice() }));
          saveTeacher(Object.assign({}, store.teacher, {
            list_order: (res && Array.isArray(res.list_order)) ? res.list_order : order.slice(),
          }));
          close();
          toast('목록 순서를 저장했어요');
          render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
}

/* ---------- ⇅ 책 순서 ----------
   지금 연 목록(단계)의 책을 지금 순서대로 늘어놓고 ▲ ▼ (⤒ ⤓) 로 바꾼다.
   저장하면 books.seq 가 1,2,3… 으로 다시 매겨져 도서 목록이 그 순서를 따른다.
   서버(books_reorder)가 최종 판단: 공용 책은 대표 선생님만, 내 책은 내가 바꾼다. */
function openBookOrder(stageName, list) {
  const order = (list || []).map((b) => ({
    id: String(b.id), title: b.title || '', author: b.author || '', cover: b.cover_url || '',
  }));
  if (order.length < 2) { toast('책이 두 권 이상인 목록에서 순서를 바꿀 수 있어요.', 'err'); return; }
  const first = order.map((b) => b.id);

  modal(`
    <h2 style="margin-bottom:4px">⇅ 책 순서</h2>
    <p class="small muted" style="margin-bottom:8px"><b>${esc(stageName)}</b> 목록 ${order.length}권이에요. ▲ ▼ 는 한 칸씩, ⤒ ⤓ 는 맨 위·맨 아래로 옮깁니다. 저장하면 이 순서대로 보여요.</p>
    <div id="bo-list" class="bo-list"></div>
    <div class="row wrap" style="justify-content:space-between;margin-top:12px">
      <button type="button" class="btn sm ghost" id="bo-reset">처음 순서로</button>
      <span class="row" style="gap:6px">
        <button type="button" class="btn ghost" data-close>취소</button>
        <button type="button" class="btn primary" id="bo-save">저장</button>
      </span>
    </div>`, {
    onMount(wrap, close) {
      const box = $('#bo-list', wrap);
      const shifted = () => order.map((b) => b.id).join('|') !== first.join('|');
      const paint = () => {
        box.innerHTML = order.map((b, i) => `
          <div class="bo-row${shifted() && i !== first.indexOf(b.id) ? ' moved' : ''}">
            <span class="bo-n">${i + 1}</span>
            <span class="bo-cover">${b.cover ? `<img src="${esc(b.cover)}" alt="" loading="lazy">` : '<span class="ph">📕</span>'}</span>
            <span class="bo-t">
              <b>${esc(b.title)}</b>
              <span class="tiny muted">${esc(b.author)}</span>
            </span>
            <span class="row bo-btns">
              <button type="button" class="btn sm ghost" data-bo="top" data-i="${i}"${i === 0 ? ' disabled' : ''} title="맨 위로">⤒</button>
              <button type="button" class="btn sm ghost" data-bo="up" data-i="${i}"${i === 0 ? ' disabled' : ''} title="위로">▲</button>
              <button type="button" class="btn sm ghost" data-bo="down" data-i="${i}"${i === order.length - 1 ? ' disabled' : ''} title="아래로">▼</button>
              <button type="button" class="btn sm ghost" data-bo="bottom" data-i="${i}"${i === order.length - 1 ? ' disabled' : ''} title="맨 아래로">⤓</button>
            </span>
          </div>`).join('');
        $$('[data-bo]', box).forEach((btn) => btn.addEventListener('click', () => {
          const i = Number(btn.dataset.i);
          const to = btn.dataset.bo === 'top' ? 0
            : btn.dataset.bo === 'up' ? i - 1
            : btn.dataset.bo === 'down' ? i + 1
            : order.length - 1;
          if (to < 0 || to >= order.length || to === i) return;
          const [x] = order.splice(i, 1);
          order.splice(to, 0, x);
          paint();
          const moved = $(`[data-bo="${btn.dataset.bo}"][data-i="${to}"]`, box);
          if (moved) moved.focus();
        }));
      };
      paint();
      $('#bo-reset', wrap).addEventListener('click', () => { order.sort((a, b) => first.indexOf(a.id) - first.indexOf(b.id)); paint(); });
      $('#bo-save', wrap).addEventListener('click', async () => {
        const btn = $('#bo-save', wrap);
        busy(btn, true);
        try {
          const res = await rpc('books_reorder', targs({ p_book_ids: order.map((b) => b.id) }));
          clearCatalogCache();
          close();
          toast(`'${stageName}' 책 순서를 저장했어요${res && res.reordered ? ` · ${res.reordered}권` : ''}`);
          render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
}

/* ---------- 인터넷 서점(알라딘)에서 표지·정보 찾기 ---------- */
function bookSearchPanelHTML() {
  return `
    <div class="booksearch" data-bs>
      <button type="button" class="btn sm gold wide" data-bs-open>🔍 인터넷 서점에서 표지·정보 찾기</button>
      <div class="bs-body hide">
        <div class="row wrap" style="gap:6px">
          <div class="searchbox" style="flex:1"><input data-bs-q placeholder="책 제목을 넣고 Enter" autocomplete="off"></div>
          <button type="button" class="btn sm" data-bs-go>찾기</button>
        </div>
        <div class="bs-results"></div>
        <p class="tiny muted" style="margin:6px 0 0">알라딘 검색 결과예요. 책을 누르면 제목·지은이·출판사·표지 주소가 채워집니다.</p>
      </div>
    </div>`;
}

function bindBookSearch(wrap, apply) {
  const box = $('[data-bs]', wrap);
  if (!box) return;
  const body = $('.bs-body', box);
  const q = $('[data-bs-q]', box);
  const out = $('.bs-results', box);

  $('[data-bs-open]', box).addEventListener('click', () => {
    body.classList.toggle('hide');
    if (!body.classList.contains('hide')) setTimeout(() => q.focus(), 40);
  });

  const search = async () => {
    const term = q.value.trim();
    if (!term) { q.focus(); return; }
    out.innerHTML = '<div class="small muted" style="padding:8px 2px">서점에서 찾는 중…</div>';
    try {
      const r = await fetch('/api/book-search?q=' + encodeURIComponent(term));
      if (!r.ok) throw new Error('검색 서버 응답 ' + r.status);
      const data = await r.json();
      const list = (data && data.results) || [];
      if (!list.length) { out.innerHTML = '<div class="small muted" style="padding:8px 2px">찾는 책이 없어요. 제목을 짧게 넣어 보세요.</div>'; return; }
      out.innerHTML = list.map((b, i) => `
        <button type="button" class="bs-item" data-bs-pick="${i}">
          <span class="bs-cover">${b.cover ? `<img src="${esc(b.cover)}" alt="" loading="lazy">` : '<span class="ph">📕</span>'}</span>
          <span class="bs-info">
            <b>${esc(b.title)}</b>
            <span class="small muted">${esc(b.author || '')}${b.publisher ? ' · ' + esc(b.publisher) : ''}${b.pubdate ? ' · ' + esc(b.pubdate) : ''}</span>
          </span>
          <span class="btn sm ghost">넣기</span>
        </button>`).join('');
      $$('[data-bs-pick]', out).forEach((btn) => btn.addEventListener('click', () => {
        const b = list[Number(btn.dataset.bsPick)];
        apply(b);
        toast('서점 정보를 넣었어요');
      }));
    } catch (e) {
      out.innerHTML = `<div class="small muted" style="padding:8px 2px">불러오지 못했어요: ${esc(e.message)}<br>인터넷 서점 검색은 inbookclub.vercel.app 주소에서 열었을 때만 돼요.</div>`;
    }
  };

  $('[data-bs-go]', box).addEventListener('click', search);
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
}

/* ---------- 공유 방식 3가지 고르기 ----------
   'teacher' 내 이름으로 공유 / 'common' 이름 없이 기본 목록 / 'private' 나만 보기.
   'common'(공용 목록 직접 고치기)은 대표 선생님(이지영)에게만 보여 준다. */
const SHARE_MODE = {
  teacher: {
    chip: '🌐 내 이름으로 공유',
    note: () => (isListAdmin()
      ? '다른 선생님 화면에도 보이고, 이지영 선생님이 넣은 책으로 표시돼요.'
      : '다른 선생님 화면에도 보이고, 내 이름으로 표시돼요.'),
  },
  common: {
    chip: '📚 이름 없이 기본 목록에',
    note: () => '다른 선생님 화면에 원래 있던 목록 책처럼(이름 없이) 보여요. 공용 책이라 수업 메모는 저장되지 않아요.',
  },
  private: {
    chip: '🔒 나만 보기',
    note: () => '나와 내 반 학생에게만 보여요.',
  },
};
function shareModeField(id, modes, initial) {
  return `
    <div class="field"><span>공유 방식</span>
      <div class="chips" id="${id}">
        ${modes.map((m) => `<button type="button" class="chip${m === initial ? ' on' : ''}" data-mode="${m}">${SHARE_MODE[m].chip}</button>`).join('')}
      </div>
      <div class="small muted" id="${id}-note" style="margin-top:6px">${SHARE_MODE[initial].note()}</div>
    </div>`;
}
function bindShareMode(wrap, id, initial) {
  const st = { mode: initial };
  const btns = $$(`#${id} [data-mode]`, wrap);
  btns.forEach((b) => b.addEventListener('click', () => {
    st.mode = b.dataset.mode;
    btns.forEach((x) => x.classList.toggle('on', x === b));
    const n = $(`#${id}-note`, wrap);
    if (n) n.textContent = SHARE_MODE[st.mode].note();
  }));
  return st;
}

function openBookAdd(stageName, opts) {
  const o = opts || {};
  const admin = isListAdmin();
  const commonStage = MERGED_STAGES.includes(stageName);
  const shareOn = !!o.sharedInit;
  /* 대표 선생님이 공용 단계(새싹·나무·열매·우리고전·한국사·세계사)에 넣는 책은 기본이 '내 이름으로 공유'(전체에 보임).
     다른 선생님과 내 개인 목록은 지금처럼 '나만 보기'가 기본. */
  const modes = admin
    ? (commonStage ? ['teacher', 'common', 'private'] : ['teacher', 'private'])
    : ['private', 'teacher'];
  const initial = (admin && commonStage) ? 'teacher' : (shareOn ? 'teacher' : 'private');
  modal(`
    <h2 style="margin-bottom:4px">'${esc(stageName)}'에 책 추가</h2>
    <p class="small muted">넣을 책을 적고, 다른 선생님께 어떻게 보일지 골라 주세요.</p>
    <button type="button" class="btn sm ghost wide" id="ab-browse" style="margin-bottom:8px">📚 앱의 다른 목록에서 책 고르기</button>
    ${bookSearchPanelHTML()}
    <label class="field" style="margin-top:8px"><span>제목</span><input id="ab-title" placeholder="책 제목"></label>
    <div class="row wrap" style="gap:10px">
      <label class="field" style="flex:1;min-width:130px"><span>지은이</span><input id="ab-author"></label>
      <label class="field" style="flex:1;min-width:130px"><span>출판사</span><input id="ab-pub"></label>
    </div>
    <div class="row wrap" style="gap:10px">
      <label class="field" style="flex:1;min-width:110px"><span>쪽수</span><input id="ab-pages" type="number" min="0"></label>
      <label class="field" style="flex:1;min-width:130px"><span>분야</span><input id="ab-genre" placeholder="예: 문학"></label>
    </div>
    <label class="field"><span>표지 이미지 주소 (선택)</span><input id="ab-cover" placeholder="https://..."></label>
    <label class="field"><span>메모 (선택)</span><textarea id="ab-note" style="min-height:70px"></textarea></label>
    ${shareModeField('ab-mode', modes, initial)}
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="ab-save">추가</button>
    </div>`, {
    onMount(wrap, close) {
      setTimeout(() => $('#ab-title', wrap).focus(), 30);
      const mode = bindShareMode(wrap, 'ab-mode', initial);
      const browse = $('#ab-browse', wrap);
      if (browse) browse.addEventListener('click', () => openListBrowse({
        mode: 'pick',
        onPick(b) {
          $('#ab-title', wrap).value = b.title || '';
          $('#ab-author', wrap).value = b.author || '';
          $('#ab-pub', wrap).value = b.publisher || '';
          $('#ab-cover', wrap).value = b.cover_url || '';
          const pg = $('#ab-pages', wrap); if (pg) pg.value = b.pages || '';
          const gn = $('#ab-genre', wrap); if (gn) gn.value = b.genre || '';
          toast('앱에 있던 책 정보를 채웠어요');
        },
      }));
      bindBookSearch(wrap, (b) => {
        $('#ab-title', wrap).value = b.title || '';
        $('#ab-author', wrap).value = b.author || '';
        $('#ab-pub', wrap).value = b.publisher || '';
        $('#ab-cover', wrap).value = b.cover || '';
      });
      $('#ab-save', wrap).addEventListener('click', async () => {
        const title = $('#ab-title', wrap).value.trim();
        if (!title) { toast('책 제목을 넣어 주세요.', 'err'); return; }
        const btn = $('#ab-save', wrap);
        busy(btn, true);
        try {
          const res = await rpc('book_create', targs({
            p_stage: stageName, p_title: title,
            p_author: $('#ab-author', wrap).value.trim(),
            p_publisher: $('#ab-pub', wrap).value.trim(),
            p_pages: $('#ab-pages', wrap).value ? Number($('#ab-pages', wrap).value) : null,
            p_cover_url: $('#ab-cover', wrap).value.trim(),
            p_link: '', p_note: $('#ab-note', wrap).value.trim(),
            p_genre: $('#ab-genre', wrap).value.trim(),
            p_share_mode: mode.mode,
          }));
          clearCatalogCache();
          close();
          toast(addShareToast(res && res.share_mode, res && res.note_cleared));
          render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
}

/* 책을 넣은·고친 뒤 공유 방식에 맞는 안내 */
function addShareToast(md, noteCleared) {
  const base = md === 'common' ? '기본 목록에 넣었어요 (이름 없이)'
    : md === 'teacher' ? (isListAdmin() ? '전체에 보이게 넣었어요 · 이지영 선생님 이름으로' : '전체에 보이게 넣었어요 · 내 이름으로')
      : '나만 보게 넣었어요';
  return base + (noteCleared ? ' · 공용 책이라 수업 메모는 지웠어요' : '');
}

/* ---------- 🌐 목록 둘러보기 ----------
   다른 선생님이 공유한 목록·앱 안의 모든 목록을 한 창에서 열람하고,
   고른 책을 내 목록으로 가져옵니다(책 정보 복사).
   pick 모드에서는 고른 책 한 권을 지금 쓰는 입력칸에 채웁니다. */
async function openListBrowse(opts) {
  const o = opts || {};
  const pickMode = o.mode === 'pick';
  let books = [];
  let myLists = [];
  try { books = await loadCatalog(); } catch (e) { books = []; }
  try { myLists = await rpc('my_lists', targs()); } catch (e) { myLists = []; }
  const myId = (store.teacher && store.teacher.id)
    || ((books.find((b) => b.mine) || {}).owner_teacher_id) || null;
  const nmTitle = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();

  /* 목록(단계) 단위 — 공용 / 내 목록 / 다른 선생님 공유 */
  const units = [];
  const seen = new Set();
  books.forEach((b) => {
    const ownerId = b.owner_teacher_id || null;
    const k = `${ownerId || ''}|${b.stage}`;
    if (seen.has(k)) return;
    seen.add(k);
    const mine = !!ownerId && !!myId && String(ownerId) === String(myId);
    units.push({ key: k, stage: b.stage, ownerId, ownerName: b.owner_name || '', mine, common: !ownerId, shared: !!ownerId && !mine });
  });
  myLists.forEach((l) => {
    const k = `${myId || ''}|${l.name}`;
    if (seen.has(k)) return;
    seen.add(k);
    units.push({ key: k, stage: l.name, ownerId: myId, ownerName: (store.teacher && store.teacher.name) || '나', mine: true, common: false, shared: false });
  });
  const rank = (u) => (u.common ? 0 : u.mine ? 1 : 2);
  const orderIdx = (nm) => {
    const i = listOrderNames().indexOf(nm);
    if (i >= 0) return i;
    const j = STAGE_ORDER.indexOf(nm);
    return j < 0 ? 900 : j;
  };
  units.sort((a, b) => rank(a) - rank(b)
    || orderIdx(a.stage) - orderIdx(b.stage)
    || String(a.stage).localeCompare(String(b.stage), 'ko')
    || String(a.ownerName).localeCompare(String(b.ownerName), 'ko'));
  const unitOf = (b) => `${b.owner_teacher_id || ''}|${b.stage}`;
  const labelOf = (u) => (u.common ? `📚 ${u.stage}` : u.mine ? `🗂 ${u.stage}` : `🌐 ${u.ownerName} 샘 · ${u.stage}`);

  const state = { unit: '', q: '', picked: new Set() };
  const targets = myLists.map((l) => ({ name: l.name, shared: !!l.is_shared }));

  const m = modal(`
    <h2 style="margin-bottom:2px">🌐 목록 둘러보기</h2>
    <p class="small muted" style="margin-bottom:8px">${pickMode
      ? '앱에 이미 들어 있는 책을 골라 지금 넣는 책으로 채웁니다.'
      : '다른 선생님이 공유한 목록까지 모두 볼 수 있어요. 고른 책은 내 목록으로 가져갑니다.'}
      다른 선생님 목록에서는 <b>책 정보만</b> 보이고 수업 메모·자료·아이들 글은 볼 수 없어요.</p>
    <div class="chips" id="lb-units" style="margin:0 0 8px;overflow-x:auto;flex-wrap:nowrap;padding-bottom:4px"></div>
    <div class="searchbox" style="margin-bottom:8px"><input id="lb-q" placeholder="제목·지은이·출판사로 찾기" autocomplete="off"></div>
    <div class="lb-list" id="lb-list"></div>
    ${pickMode ? '' : `<div class="row wrap" style="gap:8px;align-items:center;margin-top:10px">
      <b class="small" id="lb-count">0권 선택</b>
      <span class="small muted">→</span>
      <select id="lb-target" style="width:auto;min-width:150px;max-width:52vw">
        <option value="">내 목록 고르기…</option>
        ${targets.map((t) => `<option value="${esc(t.name)}" ${o.targetStage === t.name ? 'selected' : ''}>${esc(t.name)}${t.shared ? ' (공유 중)' : ''}</option>`).join('')}
      </select>
      <button type="button" class="btn primary" id="lb-add" disabled>내 목록에 넣기</button>
      <button type="button" class="btn ghost" data-close>닫기</button>
    </div>
    ${targets.length ? '' : `<p class="tiny muted" style="margin-top:8px">아직 내 목록이 없어요. 도서 목록에서 <b>＋ 내 목록</b>으로 먼저 만들어 주세요.</p>`}`}
    `, {
    sheetClass: 'sheet-browse',
    onMount(wrap, close) {
      const unitBox = $('#lb-units', wrap);
      const listBox = $('#lb-list', wrap);
      const qEl = $('#lb-q', wrap);
      const target = $('#lb-target', wrap);
      const addBtn = $('#lb-add', wrap);
      const countEl = $('#lb-count', wrap);

      const drawUnits = () => {
        const chip = (key, label, n) => `<button type="button" class="chip${state.unit === key ? ' on' : ''}" data-lbunit="${esc(key)}" style="flex:none">${label} <span class="tiny muted">${n}</span></button>`;
        unitBox.innerHTML = chip('', '전체', books.length)
          + units.map((u) => chip(u.key, esc(labelOf(u)), books.filter((b) => unitOf(b) === u.key).length)).join('');
        $$('[data-lbunit]', unitBox).forEach((b) => b.addEventListener('click', () => {
          state.unit = b.dataset.lbunit;
          drawUnits(); drawList();
        }));
      };

      const shownBooks = () => books.filter((b) => {
        if (state.unit && unitOf(b) !== state.unit) return false;
        if (!state.q) return true;
        const q = state.q.toLowerCase();
        return (b.title || '').toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q)
          || (b.publisher || '').toLowerCase().includes(q);
      });

      const paintCount = () => {
        if (countEl) countEl.textContent = `${state.picked.size}권 선택`;
        if (addBtn) addBtn.disabled = !state.picked.size || !(target && target.value);
      };

      const drawList = () => {
        const list = shownBooks();
        if (!list.length) {
          listBox.innerHTML = '<div class="small muted" style="padding:10px 2px">찾는 책이 없어요.</div>';
          return;
        }
        listBox.innerHTML = list.map((b) => {
          const u = units.find((x) => x.key === unitOf(b)) || { stage: b.stage, common: !b.owner_teacher_id, mine: !!b.mine, ownerName: b.owner_name || '', shared: !!b.shared_by_other };
          const on = state.picked.has(String(b.id));
          return `<button type="button" class="lb-item${on ? ' on' : ''}" data-lbbook="${esc(String(b.id))}">
            <span class="bs-cover">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : '<span class="ph">📕</span>'}</span>
            <span class="bs-info"><b>${esc(b.title)}</b>
              <span class="small muted">${esc(b.author || '지은이 미상')}${b.publisher ? ' · ' + esc(b.publisher) : ''}</span>
              <span class="tiny muted">${esc(labelOf(u))}</span>
            </span>
            <span class="lb-mark">${pickMode ? '이 책으로' : (on ? '✓' : '＋')}</span>
          </button>`;
        }).join('');
        $$('[data-lbbook]', listBox).forEach((btn) => btn.addEventListener('click', () => {
          const b = books.find((x) => String(x.id) === btn.dataset.lbbook);
          if (!b) return;
          if (pickMode) {
            if (typeof o.onPick === 'function') o.onPick(b);
            close();
            return;
          }
          const k = String(b.id);
          if (state.picked.has(k)) state.picked.delete(k); else state.picked.add(k);
          btn.classList.toggle('on', state.picked.has(k));
          const mark = $('.lb-mark', btn);
          if (mark) mark.textContent = state.picked.has(k) ? '✓' : '＋';
          paintCount();
        }));
        paintCount();
      };

      qEl.addEventListener('input', debounce(() => { state.q = qEl.value.trim(); drawList(); }, 150));
      if (target) target.addEventListener('change', paintCount);
      if (addBtn) addBtn.addEventListener('click', async () => {
        const stage = target.value;
        if (!stage) { toast('어느 내 목록에 넣을지 골라 주세요.', 'err'); target.focus(); return; }
        const picked = books.filter((b) => state.picked.has(String(b.id)));
        if (!picked.length) { toast('책을 먼저 골라 주세요.', 'err'); return; }
        const t = targets.find((x) => x.name === stage) || { name: stage, shared: false };
        const mode = t.shared ? 'teacher' : 'private';
        const existing = new Set(books.filter((b) => b.stage === stage && b.mine).map((b) => nmTitle(b.title)));
        let ok = 0, skipped = 0;
        const fails = [];
        busy(addBtn, true);
        for (const b of picked) {
          if (existing.has(nmTitle(b.title))) { skipped += 1; continue; }
          try {
            await rpc('book_create', targs({
              p_stage: stage, p_title: b.title || '', p_author: b.author || '',
              p_publisher: b.publisher || '', p_pages: b.pages || null,
              p_cover_url: b.cover_url || '', p_link: b.link || '', p_note: '',
              p_genre: b.genre || '', p_share_mode: mode,
            }));
            existing.add(nmTitle(b.title));
            ok += 1;
          } catch (e) { fails.push(`${b.title} — ${e.message}`); }
          if (addBtn) addBtn.textContent = `넣는 중… ${ok + fails.length + skipped}/${picked.length}`;
        }
        clearCatalogCache();
        if (addBtn) { addBtn.textContent = '내 목록에 넣기'; busy(addBtn, false); }
        state.picked.clear();
        close();
        toast(`${ok}권을 '${stage}' 목록에 넣었어요${skipped ? ` · 이미 있던 ${skipped}권은 건너뛰었어요` : ''}${fails.length ? ` · ${fails.length}권 실패` : ''}`, fails.length ? 'err' : undefined);
        if (fails.length) console.warn('못 넣은 책:', fails);
        render();
      });
      drawUnits(); drawList();
    }
  });
  return m;
}

async function viewBook(bookId, query) {
  renderTopbar('catalog');
  await syncTeacherFlags();
  if (!store.teacher) return;
  const qs = query || new URLSearchParams();
  const classParam = qs.get('class') || '';
  let detail;
  try { detail = await rpc('book_detail', targs({ p_book_id: bookId })); }
  catch (e) { detail = null; }
  let bookWritings = [];
  try { bookWritings = await rpc('teacher_book_writings', targs({ p_book_id: bookId })); }
  catch (e) { bookWritings = []; }
  renderTopbar('catalog');
  if (!detail) {
    const back = classParam ? `#/teacher/class/${classParam}?tab=books` : '#/teacher/catalog';
    $('#view').innerHTML = `<a href="${back}" class="small muted">← 돌아가기</a>
      <div class="card" style="margin-top:10px">이 책을 도서 목록에서 찾을 수 없어요. <a href="${back}">읽은 책 목록으로 돌아가기</a></div>`;
    return;
  }
  const b = detail.book;
  const mats = detail.materials || [];
  const myId = (store.teacher && store.teacher.id) || null;
  const isMyBook = !!myId && String(b.owner_teacher_id || '') === String(myId);

  /* 이 책에 연결된 퀴즈 — 반을 골라 바로 시작 */
  let bookQuizzes = [];
  let quizClasses = [];
  try {
    const [allQuizzes, clsList] = await Promise.all([rpc('quiz_list', targs()), rpc('class_list', targs())]);
    bookQuizzes = (allQuizzes || []).filter((x) => String(x.book_id || '') === String(b.id));
    quizClasses = clsList || [];
  } catch (e) { bookQuizzes = []; }

  /* 반에서 들어왔으면 그 반의 글쓰기 주제·돌아갈 곳을 챙긴다. */
  const fromClass = classParam ? quizClasses.find((c) => String(c.id) === String(classParam)) : null;
  let classBook = null;
  if (fromClass) {
    try {
      const cbs = await rpc('class_books_list', targs({ p_class_id: fromClass.id }));
      classBook = (cbs || []).find((x) => String(x.book_id || '') === String(b.id) || String(x.id) === String(b.id)) || null;
    } catch (e) { classBook = null; }
  }
  const backHref = fromClass ? `#/teacher/class/${fromClass.id}?tab=books` : '#/teacher/catalog';
  const backLabel = fromClass ? `← ${esc(fromClass.name)} 읽은 책` : '← 도서 목록';

  /* 단계(목록) 옮기기 — 도서 목록에 있는 단계 + 내 목록 이름 */
  let stageOptions = [];
  try {
    const [cat, myL] = await Promise.all([
      rpc('catalog', targs()).catch(() => []),
      rpc('my_lists', targs()).catch(() => []),
    ]);
    const set = new Set();
    (cat || []).forEach((x) => { if (x.stage) set.add(x.stage); });
    (myL || []).forEach((l) => { if (l.name) set.add(l.name); });
    stageOptions = Array.from(set);
  } catch (e) { stageOptions = []; }
  if (b.stage && !stageOptions.includes(b.stage)) stageOptions.push(b.stage);
  if (!stageOptions.length) stageOptions = STAGE_ORDER.slice();
  stageOptions = orderStages(stageOptions);

  /* 이 책이 들어 있는 내 반들 — 반별 글쓰기 주제를 불러와 고칠 수 있게 모읍니다. */
  const topicRows = [];
  for (const c of (quizClasses || [])) {
    try {
      const cbs = await rpc('class_books_list', targs({ p_class_id: c.id }));
      (cbs || []).filter((x) => String(x.book_id || '') === String(b.id)
        || (!x.book_id && String(x.title || '') === String(b.title || '')))
        .forEach((cb) => topicRows.push({ classId: c.id, className: c.name, cb }));
    } catch (e) { /* 한 반을 못 불러와도 나머지는 보여 줍니다 */ }
  }
  topicRows.sort((a, b2) => (String(a.classId) === String(classParam) ? -1 : 0)
    - (String(b2.classId) === String(classParam) ? -1 : 0)
    || a.className.localeCompare(b2.className, 'ko'));

  const matHtml = mats.map((m) => {
    const img = isImageUrl(m.url) ? m.url : '';
    return `
    <div class="card tight mat-card" style="margin-bottom:10px">
      <div class="spread" style="align-items:flex-start">
        <div style="min-width:0">
          <span class="tag ${m.kind === 'file' ? 'green' : m.kind === 'note' ? 'navy' : 'gold'}">${m.kind === 'file' ? '파일' : m.kind === 'note' ? '메모' : '링크'}</span>
          <b style="margin-left:6px">${esc(m.title)}</b>
        </div>
        ${m.mine ? `<span class="row" style="gap:4px;flex:none">
          <button class="btn sm ghost" data-editmat="${m.id}">수정</button>
          <button class="btn sm ghost" data-delmat="${m.id}" style="color:var(--rose)">삭제</button></span>` : ''}
      </div>
      ${img ? `<a class="mat-img" href="${esc(img)}" target="_blank" rel="noopener" title="원본 이미지 열기">
        <img src="${esc(img)}" alt="${esc(m.title)}" loading="lazy">
      </a>` : ''}
      ${(m.url && !img) ? `<div class="small" style="margin-top:4px;overflow-wrap:anywhere"><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.url)}</a></div>` : ''}
      ${m.body ? `<div class="small muted" style="white-space:pre-wrap;margin-top:4px">${esc(m.body)}</div>` : ''}
      ${img ? `<div class="small" style="margin-top:6px"><a href="${esc(img)}" target="_blank" rel="noopener">원본 열기 ↗</a></div>` : ''}
    </div>`;
  }).join('');

  $('#view').innerHTML = `
    <a href="${backHref}" class="small muted">${backLabel}</a>
    <div class="card" style="margin-top:10px">
      <div class="row" style="gap:20px; align-items:flex-start; flex-wrap:wrap">
        <div style="width:170px;flex:none">
          <div class="cover" style="border-radius:12px;overflow:hidden;box-shadow:0 10px 24px rgba(27,42,74,.18);aspect-ratio:3/4;background:#EFE7D6;display:grid;place-items:center">
            ${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="${esc(b.title)} 표지">` : `<span class="ph">${esc(b.title)}</span>`}
          </div>
        </div>
        <div class="grow" style="min-width:240px">
          <span class="tag navy">${esc(b.stage)}${b.seq ? ' · ' + b.seq + '번' : ''}</span>
          ${detail.shared_by_other
            ? `<span class="tag green">🌐 ${esc(detail.owner_name || '다른 선생님')} 선생님 공유</span>`
            : (b.owner_teacher_id ? '<span class="tag gold">내 목록</span>' : '')}
          <h1 style="margin:8px 0 4px;font-size:clamp(23px,3.6vw,32px)">${esc(b.title)}</h1>
          <p class="muted" style="margin:0 0 8px">${esc(b.author || '지은이 미상')} · ${esc(b.publisher || '출판사 미상')}${b.pages ? ' · ' + b.pages + '쪽' : ''}</p>
          ${b.genre ? `<span class="tag">${esc(b.genre)}</span>` : ''}
          ${b.note ? `<div class="card flat" style="margin-top:12px;background:var(--ivory-2);border:0"><div class="small" style="white-space:pre-wrap">🗒️ ${esc(b.note)}</div></div>` : ''}
          ${fromClass && classBook && (classBook.writing_topic || '').trim() ? `<div class="card flat" style="margin-top:12px;background:#FFFAEF;border:1px solid var(--gold-2)">
            <div class="tiny muted">✍️ ${esc(fromClass.name)} 글쓰기 주제</div>
            <div style="white-space:pre-wrap;margin-top:2px">${esc(classBook.writing_topic)}</div>
          </div>` : ''}
          <div class="row wrap" style="margin-top:12px">
            ${b.link ? `<a class="btn sm" href="${esc(b.link)}" target="_blank" rel="noopener">서점 정보 보기</a>` : ''}
            ${canSeeGoyeoseHistory() ? `<button type="button" class="btn sm gold" id="book-goy-q">📚 이 책의 고여세 시즌별 질문</button>` : ''}
            <span class="small muted">이 책으로 남긴 글 ${bookWritings.length}편</span>
            <button class="btn sm ghost" id="edit-book">도서 정보 수정</button>
            ${detail.shared_by_other ? '<span class="small muted">고쳐도 원본은 그대로, 내 화면에만 저장돼요.</span>' : ''}
            ${detail.mine ? `<select id="stage-move" class="btn sm ghost" style="width:auto;min-width:130px" title="이 책을 다른 단계(목록)로 옮기기">
              <option value="">📚 단계 옮기기…</option>
              ${stageOptions.filter((s) => s !== b.stage).map((s) => `<option value="${esc(s)}">→ ${esc(s)}</option>`).join('')}
            </select>` : ''}
            ${isMyBook
              ? '<button class="btn sm ghost" id="del-book" style="color:var(--rose)">이 책 지우기</button>'
              : '<button class="btn sm ghost" id="hide-book" style="color:var(--rose)">내 목록에서 빼기</button>'}
            ${(!b.owner_teacher_id && isListAdmin())
              ? '<button class="btn sm ghost" id="del-common" style="color:var(--rose)" title="운영진만: 모든 선생님 화면의 공용 목록에서 지웁니다">공용 목록에서 지우기</button>'
              : ''}
          </div>
        </div>
      </div>
    </div>

    ${fromClass ? `<div class="card" style="margin-top:16px" id="cb-edit">
      <div class="spread wrap" style="gap:8px">
        <h3 style="margin:0">📚 ${esc(fromClass.name)} 읽은 책</h3>
        ${classBook ? '<span class="tag gold">이 반 책</span>' : '<span class="tag">이 반 책 아님</span>'}
      </div>
      ${classBook ? `
      ${cbSchedHTML(classBook, { full: true }) ? `<div class="cb-detail-sched">${cbSchedHTML(classBook, { full: true })}
        <div class="tiny muted" style="margin-top:4px">수업 날짜·횟수는 <a href="#/teacher/class/${fromClass.id}?tab=books">${esc(fromClass.name)} 책 목록</a>의 <b>✏️수정</b>에서 바꿀 수 있어요.</div></div>` : ''}
      <div class="row wrap" style="gap:10px;align-items:flex-end;margin-top:10px">
        <label class="field" style="max-width:200px;margin:0"><span>읽은 날짜</span>
          <input type="date" id="cb-date" value="${classBook.read_on ? String(classBook.read_on).slice(0, 10) : ''}"></label>
        <button type="button" class="btn sm primary" id="cb-save">날짜 저장</button>
        <button type="button" class="btn sm ghost" id="cb-del" style="color:var(--rose)">이 반에서 빼기</button>
        <a class="btn sm ghost" href="#/teacher/class/${fromClass.id}?tab=writings&book=${b.id}&group=date">이 책 질문·글</a>
      </div>
      <p class="tiny muted" style="margin:8px 0 0">읽은 날짜를 고치거나 반에서 빼는 건 이 책 안에서 합니다. 아이들이 남긴 글은 그대로 남아요.</p>`
        : `<p class="small muted" style="margin:8px 0 0">이 책은 아직 ${esc(fromClass.name)}의 읽은 책에 없어요. <a href="#/teacher/class/${fromClass.id}?tab=books">반 읽은 책</a>에서 <b>＋ 책 추가</b>로 넣을 수 있어요.</p>`}
    </div>` : ''}

    <div class="card" style="margin-top:16px" id="topic-card">
      <div class="spread wrap" style="gap:8px;margin-bottom:8px">
        <h3 style="margin:0">✍️ 글쓰기 주제</h3>
        <span class="small muted">반별로 저장돼요${topicRows.length > 1 ? ` · ${topicRows.length}개 반` : ''}</span>
      </div>
      ${topicRows.length ? topicRows.map((r, i) => `
        <div class="topic-row" data-topic-row="${esc(r.cb.id)}">
          <div class="spread wrap" style="gap:6px;margin-bottom:4px">
            <b class="small">${esc(r.className)}</b>
            ${r.cb.read_on ? `<span class="tag gold">${fmtDate(r.cb.read_on)}</span>` : ''}
          </div>
          <textarea class="topic-input" data-topic-input="${esc(r.cb.id)}" style="min-height:82px" placeholder="이 책으로 낸 글쓰기 주제를 적어 두세요">${esc(r.cb.writing_topic || '')}</textarea>
          <div class="row" style="justify-content:flex-end;margin-top:4px">
            <button type="button" class="btn sm primary" data-topic-save="${esc(r.cb.id)}">저장</button>
          </div>
        </div>`).join('')
        : `<p class="small muted" style="margin:0">이 책이 들어 있는 내 반이 없어요. 반의 <b>📚 읽은 책</b>에 책을 먼저 넣으면 여기에서 글쓰기 주제를 쓸 수 있어요.</p>`}
    </div>

    <div class="card" style="margin-top:16px" id="book-writings">
      <div class="spread wrap" style="margin-bottom:12px;gap:8px">
        <h3 style="margin:0">이 책으로 남긴 질문·글 <span class="tag gold">${bookWritings.length}편</span></h3>
        <div class="row wrap" style="gap:6px;align-items:center">
          ${(fromClass && fromClass.is_goyeose)
            ? `<button type="button" class="btn sm gold" id="bw-goyeose">📚 고여세 전체 질문</button>` : ''}
          <select id="bw-year" style="width:auto;min-width:105px">
            <option value="">모든 해</option>
            ${Array.from(new Set(bookWritings.map((w) => String(dateSortValue(w)).slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))).sort((a, b) => b.localeCompare(a)).map((y) => `<option value="${y}">${y}년</option>`).join('')}
          </select>
          <span class="small muted">차례</span>
          <div class="chips" id="bw-sort" style="margin:0">
            <button type="button" class="chip on" data-bwsort="desc">↓ 최신순</button>
            <button type="button" class="chip" data-bwsort="asc">↑ 수업순</button>
            <button type="button" class="chip" data-bwisort="page">📖 쪽수순</button>
            <button type="button" class="chip" data-bwisort="name">가 이름순</button>
          </div>
          <div class="chips" id="bw-group" style="margin:0">
            <button type="button" class="chip on" data-bwgroup="date">📅 날짜별</button>
            <button type="button" class="chip" data-bwgroup="student">👤 학생별</button>
          </div>
        </div>
      </div>
      <div id="bw-body"><div class="empty">불러오는 중…</div></div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="spread" style="margin-bottom:12px">
        <h3 style="margin:0">⚡ 이 책의 퀴즈</h3>
        <a class="btn sm ghost" href="#/teacher/quizzes">퀴즈 전체 보기</a>
      </div>
      <div class="stack" id="book-quiz">
        ${bookQuizzes.length
          ? bookQuizzes.map((x) => quizRowHTML(x, { classes: quizClasses, thumb: false, showBook: false, classId: fromClass ? fromClass.id : '', startLabel: fromClass ? '이 반에서 퀴즈 시작' : '퀴즈 시작' })).join('')
          : `<div class="empty"><span class="ico">⚡</span>이 책에 연결된 퀴즈가 아직 없어요. <a href="#/teacher/quizzes">퀴즈 만들기</a>에서 이 책을 골라 만들 수 있어요.</div>`}
      </div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="spread" style="margin-bottom:12px">
        <h3>수업 자료실</h3>
        <div class="row">
          <button class="btn sm gold" id="add-mat">+ 자료 붙이기</button>
        </div>
      </div>
      ${matHtml || `<div class="empty"><span class="ico">📎</span>아직 자료가 없어요. 수업 PPT·활동지 링크나 파일을 붙여 두세요.</div>`}
    </div>`;

  bindQuizRows($('#book-quiz'), { onDeleted: () => render() });
  mountBookWritings(b.id, bookWritings, { classId: fromClass ? fromClass.id : '' });

  /* 📚 이 책의 고여세 시즌별 질문 — 책을 누르면 그 책으로 아이들이 낸 질문이 시즌별로 */
  const goyQBtn = $('#book-goy-q');
  if (goyQBtn) goyQBtn.addEventListener('click', () => openGoyBookQuestions(b.title, {
    classId: fromClass && fromClass.is_goyeose ? fromClass.id : undefined,
    className: fromClass && fromClass.is_goyeose ? fromClass.name : '',
  }));

  const editBookBtn = $('#edit-book');
  if (editBookBtn) editBookBtn.addEventListener('click', () => {
    const adminNow = isListAdmin();
    const inCommonStage = MERGED_STAGES.includes(b.stage);
    /* 고를 수 있는 공유 방식 */
    const editModes = detail.shared_by_other
      ? ['private']
      : (adminNow
        ? (inCommonStage ? ['common', 'teacher', 'private'] : ['teacher', 'private'])
        : ['teacher', 'private']);
    const curMode = isMyBook
      ? (b.is_shared ? 'teacher' : 'private')
      : (detail.shared_by_other ? 'private' : (adminNow && inCommonStage ? 'common' : 'private'));
    modal(`
      <h2 style="margin-bottom:2px">도서 정보 수정</h2>
      <p class="small muted" style="margin-bottom:10px">${detail.shared_by_other
        ? '다른 선생님이 공유한 책이라, 고치면 내 화면에만 저장돼요.'
        : '고친 내용을 다른 선생님 화면에 어떻게 보여 줄지 아래에서 골라 주세요.'}</p>
      <form id="book-form">
        ${bookSearchPanelHTML()}
        <label class="field" style="margin-top:8px"><span>제목</span><input name="title" required value="${esc(b.title || '')}"></label>
        <div class="row wrap" style="gap:10px">
          <label class="field" style="flex:1;min-width:130px"><span>지은이</span><input name="author" value="${esc(b.author || '')}"></label>
          <label class="field" style="flex:1;min-width:130px"><span>출판사</span><input name="publisher" value="${esc(b.publisher || '')}"></label>
        </div>
        <div class="row wrap" style="gap:10px">
          <label class="field" style="flex:1;min-width:110px"><span>쪽수</span><input name="pages" type="number" min="0" value="${b.pages || ''}"></label>
          <label class="field" style="flex:1;min-width:130px"><span>단계(목록)</span>
            <select name="stage">
              ${stageOptions.map((s) => `<option value="${esc(s)}" ${s === b.stage ? 'selected' : ''}>${esc(s)}</option>`).join('')}
            </select></label>
        </div>
        <label class="field"><span>새 단계 이름으로 옮기기 (선택)</span>
          <input name="stage_new" placeholder="예: 2027 새싹 · 비우면 위에서 고른 단계로"></label>
        <label class="field"><span>표지 이미지 주소</span><input name="cover_url" value="${esc(b.cover_url || '')}" placeholder="https://..."></label>
        <label class="field"><span>서점 링크</span><input name="link" value="${esc(b.link || '')}" placeholder="https://..."></label>
        <label class="field"><span>수업 메모</span><textarea name="note" style="min-height:90px" placeholder="이 책으로 수업할 때 기억할 점">${esc(b.note || '')}</textarea></label>
        ${shareModeField('eb-mode', editModes, curMode)}
        <div class="row" style="justify-content:flex-end;margin-top:10px">
          <button type="button" class="btn ghost" data-close>취소</button>
          <button type="submit" class="btn primary">저장</button>
        </div>
      </form>`, {
      onMount(wrap, close) {
        const f = $('#book-form', wrap);
        const mode = bindShareMode(wrap, 'eb-mode', curMode);
        bindBookSearch(wrap, (hit) => {
          f.title.value = hit.title || '';
          f.author.value = hit.author || '';
          f.publisher.value = hit.publisher || '';
          f.cover_url.value = hit.cover || '';
          if (hit.link) f.link.value = hit.link;
        });
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const toStage = (f.stage_new.value.trim() || f.stage.value.trim());
          if (mode.mode === 'common' && !MERGED_STAGES.includes(toStage)) {
            toast('이름 없이 기본 목록에 넣는 건 새싹·나무·열매·우리고전·한국사·세계사에서만 할 수 있어요.', 'err');
            return;
          }
          const btn = $('button[type=submit]', f);
          busy(btn, true);
          try {
            const res = await rpc('book_update', targs({
              p_book_id: b.id,
              p_title: f.title.value.trim(),
              p_author: f.author.value.trim(),
              p_publisher: f.publisher.value.trim(),
              p_pages: f.pages.value ? Number(f.pages.value) : null,
              p_stage: toStage,
              p_cover_url: f.cover_url.value.trim(),
              p_note: f.note.value.trim(),
              p_link: f.link.value.trim(),
              p_share_mode: mode.mode,
            }));
            clearCatalogCache();
            close();
            const newId = res && res.changed_copy && res.id ? String(res.id) : '';
            const md = (res && res.share_mode) || mode.mode;
            const tail = (res && res.note_cleared) ? ' · 공용 책이라 수업 메모는 지울었어요' : '';
            if (newId && newId !== String(b.id)) {
              toast(md === 'teacher'
                ? '내 이름으로 공유했어요 · 다른 선생님도 고친 내용을 볼 수 있어요'
                : '내 화면에만 저장했어요 · 원본은 그대로예요');
              const href = `#/teacher/catalog/${newId}${classParam ? `?class=${classParam}` : ''}`;
              if (location.hash === href) render(); else location.hash = href;
            } else {
              toast(md === 'common' ? `저장했어요 · 기본 목록(이름 없이) 함께 바뀜${tail}`
                : md === 'teacher' ? '저장했어요 · 내 이름으로 공유' : '저장했어요 · 나만 보기');
              render();
            }
          } catch (err) { toast(err.message, 'err'); busy(btn, false); }
        });
      }
    });
  });
  const stageMove = $('#stage-move');
  if (stageMove) stageMove.addEventListener('change', async () => {
    const to = stageMove.value;
    if (!to) return;
    stageMove.value = '';
    const note = b.owner_teacher_id
      ? ''
      : '\n\n공용 책이라 내 화면에서만 옮겨져요. (원본은 그 자리에 그대로) 전체 공유를 바꾸려면 도서 정보 수정에서 체크해 주세요.';
    if (!(await modalConfirm(`'${b.title}'을(를) '${to}' 단계로 옮길까요?`, note.trim(), '옮기기', false))) return;
    try {
      const res = await rpc('book_update', targs({
        p_book_id: b.id,
        p_title: b.title || '',
        p_author: b.author || '',
        p_publisher: b.publisher || '',
        p_pages: b.pages || null,
        p_stage: to,
        p_cover_url: b.cover_url || '',
        p_note: b.note || '',
        p_link: b.link || '',
        p_apply_common: false,
      }));
      clearCatalogCache();
      const newId = res && res.changed_copy && res.id ? String(res.id) : '';
      toast(newId ? `'${to}' 단계로 옮겼어요 · 내 화면에만` : `'${to}' 단계로 옮겼어요`);
      if (newId && newId !== String(b.id)) {
        const href = `#/teacher/catalog/${newId}${classParam ? `?class=${classParam}` : ''}`;
        if (location.hash === href) render(); else location.hash = href;
      } else render();
    } catch (e) { toast(e.message, 'err'); }
  });
  const delBook = $('#del-book');
  if (delBook) delBook.addEventListener('click', async () => {
    if (!(await modalConfirm('이 책을 내 목록에서 지울까요?', '아이들이 남긴 글은 그대로 남습니다.', '지우기', true))) return;
    try {
      await rpc('book_delete', targs({ p_book_id: b.id }));
      clearCatalogCache();
      toast('지웠어요'); location.hash = '#/teacher/catalog';
    } catch (e) { toast(e.message, 'err'); }
  });
  const hideBook = $('#hide-book');
  if (hideBook) hideBook.addEventListener('click', async () => {
    if (!(await modalConfirm('이 책을 내 목록에서 뺄까요?', '다른 선생님 화면과 공용 목록에는 그대로 남고, 내 화면에서만 안 보여요. (내 반 책으로 넣은 것은 그대로 남습니다)', '빼기', true))) return;
    try {
      await rpc('book_delete', targs({ p_book_id: b.id }));
      clearCatalogCache();
      toast('내 목록에서 뺐어요'); location.hash = '#/teacher/catalog';
    } catch (e) { toast(e.message, 'err'); }
  });
  const delCommon = $('#del-common');
  if (delCommon) delCommon.addEventListener('click', async () => {
    if (!(await modalConfirm(`'${b.title}'을(를) 공용 목록에서 지울까요?`, '모든 선생님 화면에서 사라집니다. 아이들이 남긴 글은 책 제목만 남기고 그대로 보관해요.\n(내 화면에서만 빼려면 \'내 목록에서 빼기\')', '지우기', true))) return;
    try {
      await rpc('book_delete', targs({ p_book_id: b.id, p_mode: 'delete' }));
      clearCatalogCache();
      toast('공용 목록에서 지웠어요'); location.hash = '#/teacher/catalog';
    } catch (e) { toast(e.message, 'err'); }
  });
  /* 반 읽은 책: 이 책 안에서 읽은 날짜 고치기 · 반에서 빼기 */
  const cbSave = $('#cb-save');
  if (cbSave && classBook && fromClass) cbSave.addEventListener('click', async () => {
    const dateEl = $('#cb-date');
    const v = (dateEl && dateEl.value) || null;
    busy(cbSave, true);
    try {
      await rpc('teacher_book_update', targs({
        p_class_book_id: classBook.id,
        p_title: classBook.title || b.title,
        p_read_on: v,
        p_writing_topic: classBook.writing_topic || '',
        p_archived: false,
      }));
      toast(v ? `읽은 날짜를 ${fmtDate(v)}로 저장했어요` : '읽은 날짜를 비웠어요');
      render();
    } catch (e) { toast(e.message, 'err'); busy(cbSave, false); }
  });
  const cbDel = $('#cb-del');
  if (cbDel && classBook && fromClass) cbDel.addEventListener('click', async () => {
    if (!(await modalConfirm(`'${b.title}'을(를) ${fromClass.name} 읽은 책에서 뺄까요?`, '아이들이 남긴 질문·글은 그대로 남습니다.', '빼기', true))) return;
    try {
      await rpc('teacher_book_delete', targs({ p_class_book_id: classBook.id }));
      toast('반 읽은 책에서 뺐어요');
      location.hash = `#/teacher/class/${fromClass.id}?tab=books`;
    } catch (e) { toast(e.message, 'err'); }
  });

  /* 글쓰기 주제 — 반별로 저장 */
  $$('[data-topic-save]').forEach((btn) => btn.addEventListener('click', async () => {
    const id = btn.dataset.topicSave;
    const ta = $(`[data-topic-input="${id}"]`);
    const v = ta ? ta.value.trim() : '';
    busy(btn, true);
    try {
      await rpc('teacher_book_topic', targs({ p_class_book_id: id, p_topic: v }));
      const row = topicRows.find((r) => String(r.cb.id) === String(id));
      if (row) row.cb.writing_topic = v;
      toast(v ? '글쓰기 주제를 저장했어요' : '글쓰기 주제를 비웠어요');
      busy(btn, false);
    } catch (e) { toast(e.message, 'err'); busy(btn, false); }
  }));

  $('#add-mat').addEventListener('click', () => openMaterialModal(b.id));
  const bwGoyeose = $('#bw-goyeose');
  if (bwGoyeose) bwGoyeose.addEventListener('click', () => openGoyeoseQuestions({
    classId: fromClass ? fromClass.id : '',
    className: fromClass ? fromClass.name : '',
    book: b.title,
    onCopied: () => render(),
  }));
  $$('[data-editmat]').forEach((x) => x.addEventListener('click', () => {
    const m = mats.find((y) => String(y.id) === x.dataset.editmat);
    if (m) openMaterialModal(b.id, m);
  }));
  $$('[data-delmat]').forEach((x) => x.addEventListener('click', async () => {
    if (!(await modalConfirm('이 자료를 지울까요?', '', '지우기', true))) return;
    try {
      await rpc('material_delete', targs({ p_material_id: x.dataset.delmat }));
      clearCatalogCache();
      toast('지웠어요'); render();
    } catch (e) { toast(e.message, 'err'); }
  }));
}

/* 이 책으로 남긴 질문·글 — 반 순서(내 반 먼저) · 날짜별(기본)·학생별 보기 */
function mountBookWritings(bookId, list, o) {
  const opts = o || {};
  const root = $('#bw-body');
  if (!root) return;
  const toggle = $('#bw-group');
  const sortBox = $('#bw-sort');
  const yearSel = $('#bw-year');
  if (!list.length) {
    root.innerHTML = `<div class="empty"><span class="ico">✍️</span>아직 이 책으로 남긴 질문·글이 없어요.</div>`;
    if (toggle) toggle.classList.add('hide');
    if (sortBox) sortBox.classList.add('hide');
    if (yearSel) yearSel.classList.add('hide');
    return;
  }
  /* 반별로 묵고, class 파라미터에서 들어온 반을 맨 위로 */
  const byClass = new Map();
  list.forEach((w) => {
    if (!byClass.has(w.class_id)) byClass.set(w.class_id, { id: w.class_id, name: w.class_name || '반 미지정', items: [] });
    byClass.get(w.class_id).items.push(w);
  });
  let mode = 'date';
  /* 정렬: 최신순·수업순(날짜) · 쪽수순 · 이름순 */
  let itemOrder = 'date';
  const draw = () => {
    const shown = list.filter((w) => !yearSel || !yearSel.value || String(dateSortValue(w)).slice(0, 4) === yearSel.value);
    if (!shown.length) {
      root.innerHTML = `<div class="empty"><span class="ico">🗓️</span>${esc(yearSel.value)}년에 남긴 질문·글이 없어요.</div>`;
      return;
    }
    const byClass = new Map();
    shown.forEach((w) => {
      if (!byClass.has(w.class_id)) byClass.set(w.class_id, { id: w.class_id, name: w.class_name || '반 미지정', items: [] });
      byClass.get(w.class_id).items.push(w);
    });
    const sections = Array.from(byClass.values()).sort((a, b) => {
      const A = opts.classId && String(a.id) === String(opts.classId) ? 0 : 1;
      const B = opts.classId && String(b.id) === String(opts.classId) ? 0 : 1;
      if (A !== B) return A - B;
      return String(a.name).localeCompare(String(b.name), 'ko');
    });
    root.innerHTML = sections.map((s) => {
      const kc = kindCounts(s.items);
      const sel = opts.classId && String(s.id) === String(opts.classId);
      return `
        <div style="margin-bottom:18px">
          <div class="spread wrap" style="margin-bottom:8px;gap:8px">
            <b>${esc(s.name)} <span class="tiny muted">${s.items.length}편${kc.q ? ` · 질문 ${kc.q}` : ''}${kc.w ? ` · 글쓰기 ${kc.w}` : ''}${kc.t ? ` · 💡 생각 ${kc.t}` : ''}</span>
              ${sel ? '<span class="tag green">이 반</span>' : ''}</b>
            <a class="btn sm ghost" href="#/teacher/class/${s.id}?tab=writings&book=${bookId}&group=date${itemOrder === 'page' || itemOrder === 'name' ? `&sort=${itemOrder}` : ''}">이 반 질문·글에서 수정·관리 →</a>
          </div>
          ${itemOrder === 'page'
            ? pageListHTML(s.items, {})
            : itemOrder === 'name'
              ? `<div class="stack">${studentGroupsHTML(s.items, { itemOrder: 'name' })}</div>`
              : (mode === 'date'
                ? `<div class="stack">${dateGroupsHTML(s.items, {})}</div>`
                : `<div class="stack">${studentGroupsHTML(s.items, {})}</div>`)}
        </div>`;
    }).join('');
    if (toggle) {
      $$('[data-bwgroup]', toggle).forEach((btn) => btn.classList.toggle('on', btn.dataset.bwgroup === mode));
      /* 쪽수순·이름순에서는 묶음 보기(날짜별·학생별)를 숨깁니다 — 차례가 보기를 대신해요. */
      toggle.classList.toggle('hide', itemOrder !== 'date');
    }
    if (sortBox) {
      $$('[data-bwsort]', sortBox).forEach((btn) => btn.classList.toggle('on', itemOrder === 'date' && btn.dataset.bwsort === dateSortDir));
      $$('[data-bwisort]', sortBox).forEach((btn) => btn.classList.toggle('on', btn.dataset.bwisort === itemOrder));
    }
  };
  if (toggle) {
    $$('[data-bwgroup]', toggle).forEach((btn) => btn.addEventListener('click', () => {
      mode = btn.dataset.bwgroup === 'student' ? 'student' : 'date';
      draw();
    }));
  }
  if (sortBox) {
    $$('[data-bwsort]', sortBox).forEach((btn) => btn.addEventListener('click', () => {
      itemOrder = 'date';
      dateSortDir = btn.dataset.bwsort === 'asc' ? 'asc' : 'desc';
      draw();
    }));
    $$('[data-bwisort]', sortBox).forEach((btn) => btn.addEventListener('click', () => {
      itemOrder = btn.dataset.bwisort === 'name' ? 'name' : 'page';
      draw();
    }));
  }
  if (yearSel) yearSel.addEventListener('change', draw);
  draw();
}


function openMaterialModal(bookId, material) {
  const m = material || null;
  modal(`
    <h2 style="margin-bottom:4px">${m ? '수업 자료 고치기' : '수업 자료 붙이기'}</h2>
    <p class="small muted">${m ? '메모는 물론 링크·파일 주소와 이름도 고칠 수 있어요.' : '링크(드라이브·유튜브·노션)나 파일, 짧은 메모를 붙일 수 있어요.'}</p>
    <form id="mat-form">
      <label class="field"><span>자료 이름</span><input name="title" required value="${m ? esc(m.title) : ''}" placeholder="예: 3회차 활동지"></label>
      <label class="field"><span>종류</span>
        <select name="kind">
          <option value="link"${m && m.kind === 'link' ? ' selected' : ''}>링크</option>
          <option value="file"${m && m.kind === 'file' ? ' selected' : ''}>파일</option>
          <option value="note"${m && m.kind === 'note' ? ' selected' : ''}>메모</option>
        </select>
      </label>
      <label class="field" data-for="link file"><span>주소 (URL)</span><input name="url" value="${m ? esc(m.url || '') : ''}" placeholder="https://..."></label>
      <label class="field" data-for="link file note"><span>메모 (선택)</span><textarea name="body" style="min-height:90px" placeholder="설명을 적어 두세요">${m ? esc(m.body || '') : ''}</textarea></label>
      <label class="field hide" data-for="file"><span>파일 올리기 (20MB까지)</span><input type="file" name="file"></label>
      <div class="row" style="justify-content:flex-end">
        <button type="button" class="btn ghost" data-close>취소</button>
        <button class="btn primary" type="submit">${m ? '저장' : '붙이기'}</button>
      </div>
    </form>`, {
    onMount(wrap, close) {
      const form = $('#mat-form', wrap);
      const sel = form.kind;
      const sync = () => {
        $$('[data-for]', wrap).forEach((n) => {
          n.classList.toggle('hide', !n.dataset.for.split(' ').includes(sel.value));
        });
      };
      sel.addEventListener('change', sync); sync();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = form.querySelector('button[type=submit]');
        busy(btn, true);
        try {
          let url = form.url.value.trim();
          const file = form.file && form.file.files[0];
          if (sel.value === 'file' && file) {
            const path = `${bookId}/${safeStorageName(file.name, { type: file.type, fallback: 'file' })}`;
            const { error } = await sb.storage.from('materials').upload(path, file, { upsert: false, contentType: file.type || undefined });
            if (error) throw new Error('파일 올리기에 실패했어요: ' + error.message);
            const { data } = sb.storage.from('materials').getPublicUrl(path);
            url = data.publicUrl;
          }
          await rpc(m ? 'material_update' : 'material_add', m
            ? targs({ p_material_id: m.id, p_title: form.title.value.trim(), p_kind: sel.value, p_url: url, p_body: form.body.value.trim() })
            : targs({ p_book_id: bookId, p_title: form.title.value.trim(), p_kind: sel.value, p_url: url, p_body: form.body.value.trim() }));
          clearCatalogCache();
          close(); toast(m ? '자료를 고쳤어요' : '자료를 붙였어요'); render();
        } catch (err) { toast(err.message || String(err), 'err'); }
        busy(btn, false);
      });
    }
  });
}

/* ============================================================
   QUIZZES (list + create)
   ============================================================ */
/* ---------- 퀴즈 목록 공통: 검색 · 책별 묶기 · 결과 기록 ---------- */
function quizHit(x, term) {
  const q = String(term || '').trim().toLowerCase();
  if (!q) return true;
  return String(x.title || '').toLowerCase().includes(q)
    || String(x.book_title || '').toLowerCase().includes(q);
}
function quizBookGroups(quizzes) {
  const map = new Map();
  (quizzes || []).forEach((x) => {
    const key = x.book_id ? String(x.book_id) : '__none';
    if (!map.has(key)) map.set(key, { key, title: x.book_title || '책 미지정', cover: x.cover_url || '', items: [] });
    const g = map.get(key);
    if (!g.cover && x.cover_url) g.cover = x.cover_url;
    g.items.push(x);
  });
  return Array.from(map.values()).sort((a, b) => (b.items.length - a.items.length) || a.title.localeCompare(b.title, 'ko'));
}
function quizRowHTML(x, opts) {
  const o = opts || {};
  const showBook = o.showBook !== false;
  return `
    <div class="card tight">
      <div class="spread wrap" style="gap:10px">
        <div style="display:flex;gap:12px;align-items:center;min-width:0">
          ${o.thumb === false ? '' : (x.cover_url
            ? `<img src="${esc(x.cover_url)}" alt="" style="width:44px;height:58px;object-fit:cover;border-radius:5px;flex:none">`
            : `<div style="width:44px;height:58px;border-radius:5px;background:var(--ivory-2);display:grid;place-items:center;flex:none">⚡</div>`)}
          <div style="min-width:0">
            <b style="word-break:keep-all">${esc(x.title)}</b>
            <div class="small muted">${showBook && x.book_title ? esc(x.book_title) + ' · ' : ''}문제 ${x.question_count}개 · ${x.mine ? '내 퀴즈' : '함께 쓰는 퀴즈'}</div>
          </div>
        </div>
        <div class="row wrap" style="gap:8px">
          ${o.showSelect === false
            ? `<input type="hidden" data-class-for="${x.id}" value="${esc(o.classId || '')}">`
            : `<select data-class-for="${x.id}" style="width:auto;min-width:130px">
            ${(o.classes || []).map((c) => `<option value="${c.id}"${o.classId && String(o.classId) === String(c.id) ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>`}
          <button class="btn sm gold" data-run="${x.id}">${o.startLabel || '시작'}</button>
          ${x.mine ? `<button class="btn sm ghost" data-delq="${x.id}" data-title="${esc(x.title)}" style="color:var(--rose)">삭제</button>` : ''}
        </div>
      </div>
    </div>`;
}
function bindQuizRows(root, opts) {
  const o = opts || {};
  if (!root) return;
  $$('[data-run]', root).forEach((b) => b.addEventListener('click', async () => {
    const qid = b.dataset.run;
    const sel = root.querySelector(`[data-class-for="${qid}"]`);
    if (!sel || !sel.value) { toast('먼저 반을 골라 주세요.', 'err'); return; }
    if (!(await modalConfirm('지금 이 반에서 퀴즈를 시작할까요?', '이전 진행 중인 퀴즈는 종료됩니다.', '시작', false))) return;
    busy(b, true);
    try {
      const s = await rpc('quiz_start', targs({ p_class_id: sel.value, p_quiz_id: qid }));
      location.hash = `#/teacher/quiz/${s.id}`;
    } catch (e) { toast(e.message, 'err'); busy(b, false); }
  }));
  $$('[data-delq]', root).forEach((b) => b.addEventListener('click', async () => {
    if (!(await modalConfirm(`'${b.dataset.title || '퀴즈'}'를 지울까요?`, '진행했던 결과 기록은 그대로 남습니다.', '지우기', true))) return;
    busy(b, true);
    try {
      await rpc('quiz_delete', targs({ p_quiz_id: b.dataset.delq }));
      toast('지웠어요');
      if (o.onDeleted) o.onDeleted(b.dataset.delq); else render();
    } catch (e) { toast(e.message, 'err'); busy(b, false); }
  }));
}
function quizHistoryRowHTML(h) {
  return `
    <div class="card tight">
      <div class="spread wrap" style="gap:8px">
        <div style="min-width:0">
          <b style="word-break:keep-all">${esc(h.title)}</b>
          <div class="small muted">${esc(h.class_name || '')} · ${fmtDate(h.ended_at || h.created_at)} · ${h.question_count}문항 · ${h.players}명</div>
        </div>
        <div class="row wrap" style="gap:8px">
          <span class="tag gold">최고 ${h.top_score}점</span>
          <span class="tag">평균 ${h.avg_score}점</span>
          <a class="btn sm ghost" href="#/teacher/quiz/${h.id}">결과 보기 →</a>
          <button class="btn sm ghost" data-delsess="${h.id}" data-title="${esc(h.title)}" style="color:var(--rose)">삭제</button>
        </div>
      </div>
    </div>`;
}
function bindQuizHistory(root, rows, onChange) {
  if (!root) return;
  $$('[data-delsess]', root).forEach((b) => b.addEventListener('click', async () => {
    if (!(await modalConfirm(`'${b.dataset.title}' 퀴즈 기록을 지울까요?`, '참여한 아이들의 점수와 답안도 함께 지워지고, 되돌릴 수 없어요. (퀴즈 문제 자체는 남습니다)', '지우기', true))) return;
    busy(b, true);
    try {
      await rpc('quiz_session_delete', targs({ p_session_id: b.dataset.delsess }));
      toast('퀴즈 기록을 지웠어요');
      const i = rows.findIndex((x) => String(x.id) === String(b.dataset.delsess));
      if (i >= 0) rows.splice(i, 1);
      onChange();
    } catch (e) { toast(e.message, 'err'); busy(b, false); }
  }));
}
/* 책별로 접힌 퀴즈 목록을 그린다. term이 있으면 맞는 퀴즈만 펼쳐 보여 준다. */
function quizBookListHTML(groups, openBooks, classes, opts) {
  const o = opts || {};
  return groups.map((g) => {
    const isOpen = !!openBooks[g.key];
    const nQ = g.items.reduce((a, x) => a + (Number(x.question_count) || 0), 0);
    return `
      <section class="bookgroup">
        <header class="bg-head" data-qbook="${esc(g.key)}" style="cursor:pointer">
          <span class="bg-cover">${g.cover ? `<img src="${esc(g.cover)}" alt="" loading="lazy">` : `<span class="ph">📕</span>`}</span>
          <div class="bg-info">
            <h3 style="margin:0">${esc(g.title)}</h3>
            <div class="small muted">퀴즈 ${g.items.length < 10 ? '0' : ''}${g.items.length}개 · 문제 ${nQ}개</div>
          </div>
          <button type="button" class="btn sm ghost">${isOpen ? '접기 ▴' : '펼치기 ▾'}</button>
        </header>
        ${isOpen ? `<div class="bg-body" data-qbookbody="${esc(g.key)}">${g.items.map((x) => quizRowHTML(x, { classes, showBook: false, thumb: false, startLabel: o.startLabel, showSelect: o.showSelect, classId: o.classId })).join('')}</div>` : ''}
      </section>`;
  }).join('');
}

async function viewQuizzes(query) {
  renderTopbar('quizzes');
  const [quizzes, classes, books, history] = await Promise.all([
    rpc('quiz_list', targs()), rpc('class_list', targs()), loadCatalog(),
    rpc('quiz_history', targs()).catch(() => []),
  ]);
  $('#view').innerHTML = `
    <div class="spread" style="margin-bottom:16px">
      <div><h1>퀴즈</h1><p class="small muted" style="margin:2px 0 0">함께 쓰는 퀴즈 템플릿을 반에서 바로 시작할 수 있어요.</p></div>
      <button class="btn primary" id="new-quiz">+ 새 퀴즈 만들기</button>
    </div>
    <div class="card tight" style="margin-bottom:14px">
      <div class="row wrap" style="gap:8px;align-items:center">
        <div class="searchbox" style="max-width:420px;flex:1;min-width:200px"><input id="quiz-q" placeholder="책 제목·퀴즈 제목으로 검색" autocomplete="off"></div>
        <button class="btn sm ghost hide" id="quiz-toggle-all">모두 펼치기</button>
      </div>
      <div class="small muted" id="quiz-qcount" style="margin-top:8px"></div>
    </div>
    <div class="stack" id="quiz-list"></div>
    <div class="card flat" style="margin-top:16px">
      <div class="spread" style="margin-bottom:8px"><h3 style="margin:0">🏁 지난 퀴즈 결과</h3>
        <span class="small muted" id="quiz-hcount">끝난 퀴즈 ${history.length}개</span></div>
      <div class="stack" id="quiz-history"></div>
    </div>
    <div class="card flat" style="margin-top:16px">
      <h3>어떻게 진행되나요?</h3>
      <ol class="small muted" style="margin:6px 0 0;padding-left:18px">
        <li>퀴즈를 골라 <b>시작</b>을 누르면 대기 화면이 열립니다.</li>
        <li>아이들은 반 코드로 들어와 <b>퀴즈 참여</b>를 누르고 이름을 넣습니다.</li>
        <li><b>시작</b>을 누르면 문제가 뜨고, 아이들이 동시에 답합니다.</li>
        <li>문제별 정답 분포와 점수가 실시간으로 보입니다. <b>정답 공개 → 다음 문제</b>.</li>
      </ol>
    </div>`;

  const openBooks = {};          /* 책별 접힘 상태 (기본: 접힘) */

  const drawQuizzes = (term) => {
    const q = String(term || '').trim();
    const box = $('#quiz-list');
    const btnAll = $('#quiz-toggle-all');
    const cnt = $('#quiz-qcount');
    if (q) {
      const list = quizzes.filter((x) => quizHit(x, q));
      box.innerHTML = list.map((x) => quizRowHTML(x, { classes })).join('')
        || `<div class="card empty"><span class="ico">🔍</span>‘${esc(q)}’에 맞는 퀴즈가 없어요.</div>`;
      if (cnt) cnt.textContent = `${list.length}개 찾았어요 (전체 ${quizzes.length}개)`;
      if (btnAll) btnAll.classList.add('hide');
      bindQuizRows(box, { onDeleted: () => render() });
      return;
    }
    const groups = quizBookGroups(quizzes);
    const anyClosed = groups.some((g) => !openBooks[g.key]);
    box.innerHTML = groups.length
      ? quizBookListHTML(groups, openBooks, classes)
      : `<div class="card empty"><span class="ico">⚡</span>아직 퀴즈가 없어요. <b>새 퀴즈 만들기</b>로 하나 만들어 보세요.</div>`;
    if (cnt) cnt.textContent = `퀴즈 ${quizzes.length}개 · 책 ${groups.length}권 — 책을 눌러 펼쳐 보세요.`;
    if (btnAll) {
      btnAll.classList.toggle('hide', !groups.length);
      btnAll.textContent = anyClosed ? '모두 펼치기' : '모두 접기';
    }
    bindQuizRows(box, { onDeleted: () => render() });
    $$('[data-qbook]', box).forEach((n) => n.addEventListener('click', () => {
      const k = n.dataset.qbook;
      openBooks[k] = !openBooks[k];
      drawQuizzes('');
    }));
  };

  /* --- 지난 퀴즈 결과: 회차별 삭제 --- */
  const drawHistory = () => {
    const box = $('#quiz-history');
    box.innerHTML = history.map(quizHistoryRowHTML).join('') || '<div class="small muted">아직 끝난 퀴즈가 없어요.</div>';
    const cnt = $('#quiz-hcount');
    if (cnt) cnt.textContent = `끝난 퀴즈 ${history.length}개`;
    bindQuizHistory(box, history, drawHistory);
  };

  drawQuizzes('');
  drawHistory(history);

  const qInput = $('#quiz-q');
  if (qInput) qInput.addEventListener('input', debounce((e) => drawQuizzes(e.target.value), 140));
  const btnAll = $('#quiz-toggle-all');
  if (btnAll) btnAll.addEventListener('click', () => {
    const groups = quizBookGroups(quizzes);
    const anyClosed = groups.some((g) => !openBooks[g.key]);
    groups.forEach((g) => { openBooks[g.key] = anyClosed; });
    drawQuizzes('');
  });
  $('#new-quiz').addEventListener('click', () => openQuizBuilder(books, classes, query));
}

function openQuizBuilder(books, classes, query) {
  const qs = [{ q: '', choices: ['', '', '', ''], answer: 0 }];
  const m = modal(`
    <h2 style="margin-bottom:4px">새 퀴즈 만들기</h2>
    <p class="small muted">문제마다 보기 2~4개와 정답을 고릅니다. 저장하면 함께 쓰는 퀴즈로 등록됩니다.</p>
    <label class="field"><span>퀴즈 제목</span><input id="q-title" placeholder="예: 빨간 머리 앤 1~10장"></label>
    <label class="field"><span>책 (선택)</span>
      <select id="q-book"><option value="">— 책 고르기 —</option>
        ${books.map((b) => `<option value="${b.id}">${esc(b.stage)} · ${esc(b.title)}</option>`).join('')}
      </select>
    </label>
    <div id="q-list" class="stack"></div>
    <button class="btn sm" id="q-add" style="margin-top:10px">+ 문제 추가</button>
    <div class="row" style="justify-content:flex-end;margin-top:18px">
      <button type="button" class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="q-save">저장</button>
    </div>`, {
    onMount(wrap, close) {
      const list = $('#q-list', wrap);
      const draw = () => {
        list.innerHTML = qs.map((q, i) => `
          <div class="card tight">
            <div class="spread"><b>문제 ${i + 1}</b>${qs.length > 1 ? `<button class="btn sm ghost" data-delq="${i}" style="color:var(--rose)">빼기</button>` : ''}</div>
            <input data-f="q" data-i="${i}" value="${esc(q.q)}" placeholder="문제를 적어 주세요" style="margin:8px 0">
            ${q.choices.map((c, j) => `
              <label class="row" style="margin-bottom:6px">
                <input type="radio" name="ans${i}" data-f="ans" data-i="${i}" value="${j}" ${q.answer === j ? 'checked' : ''} style="width:18px">
                <input data-f="c" data-i="${i}" data-j="${j}" value="${esc(c)}" placeholder="보기 ${j + 1}" style="flex:1">
              </label>`).join('')}
            <div class="tiny muted">왼쪽 동그라미가 정답입니다.</div>
          </div>`).join('');
        $$('input', list).forEach((inp) => {
          inp.addEventListener('input', (e) => {
            const t = e.target;
            if (t.dataset.f === 'q') qs[+t.dataset.i].q = t.value;
            if (t.dataset.f === 'c') qs[+t.dataset.i].choices[+t.dataset.j] = t.value;
            if (t.dataset.f === 'ans') qs[+t.dataset.i].answer = +t.value;
          });
        });
        $$('[data-delq]', list).forEach((b) => b.addEventListener('click', () => { qs.splice(+b.dataset.delq, 1); draw(); }));
      };
      draw();
      $('#q-add', wrap).addEventListener('click', () => { qs.push({ q: '', choices: ['', '', '', ''], answer: 0 }); draw(); });
      $('#q-save', wrap).addEventListener('click', async () => {
        const title = $('#q-title', wrap).value.trim();
        if (!title) { toast('퀴즈 제목을 넣어 주세요.', 'err'); return; }
        const clean = qs.map((q) => ({
          q: q.q.trim(),
          choices: q.choices.map((c) => c.trim()).filter(Boolean),
          answer: q.answer,
        })).filter((q) => q.q && q.choices.length >= 2);
        if (!clean.length) { toast('문제를 하나 이상 채워 주세요.', 'err'); return; }
        clean.forEach((q) => { if (q.answer >= q.choices.length) q.answer = 0; });
        const btn = $('#q-save', wrap);
        busy(btn, true);
        try {
          const bookId = $('#q-book', wrap).value || null;
          await rpc('quiz_create', targs({ p_title: title, p_book_id: bookId, p_questions: clean }));
          close(); toast('퀴즈를 저장했어요'); render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
  return m;
}

/* ---------- 퀴즈 최종 결과 ---------- */
function quizResultHTML(r) {
  const s = r.session || {};
  const players = r.players || [];
  const questions = (r.questions || []).filter((q) => (q.q || '').trim() || (q.choices || []).length);
  const avg = players.length ? Math.round((players.reduce((a, p) => a + (Number(p.score) || 0), 0) / players.length) * 10) / 10 : 0;
  const medal = (i) => (i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}`);
  return `
    <div class="card" style="margin-top:16px;border-color:var(--gold)">
      <div class="spread wrap" style="gap:10px;margin-bottom:4px">
        <h2 style="margin:0">🏁 최종 결과</h2>
        <span class="small muted">${esc(s.class_name || '')} · ${questions.length}문항 · ${players.length}명 참여 · 평균 ${avg}점</span>
      </div>

      <h3 style="margin:14px 0 8px">순위</h3>
      <div class="stack">
        ${players.map((p, i) => `
          <div class="roundrow ${i < 3 ? 'top' : ''}" data-attendee="${p.id}" style="cursor:pointer">
            <span class="roundrank">${medal(i)}</span>
            <span class="roundname">${esc(p.name)}</span>
            <span class="small muted">${p.correct}/${questions.length}문항 정답</span>
            <span class="roundscore">${p.score}점</span>
          </div>`).join('') || '<div class="small muted">참여한 학생이 없어요.</div>'}
      </div>
      ${players.length ? '<p class="tiny muted" style="margin:6px 0 0">이름을 누르면 그 학생이 고른 답을 문항별로 볼 수 있어요.</p>' : ''}

      <h3 style="margin:20px 0 8px">문항별 결과</h3>
      <div class="stack">
        ${questions.map((q, qi) => {
          const total = q.answered || 0;
          const correct = q.correct || 0;
          const rate = total ? Math.round((correct / total) * 100) : 0;
          const dist = {};
          (q.distribution || []).forEach((d) => { dist[d.choice] = d.n; });
          const maxN = Math.max(1, ...Object.values(dist));
          const choices = Array.isArray(q.choices) ? q.choices : [];
          return `<div class="card tight">
            <div class="spread" style="gap:8px;align-items:flex-start">
              <div><span class="tag navy">${qi + 1}번</span> <b>${esc(q.q || '')}</b></div>
              <span class="tag ${rate >= 70 ? 'green' : rate >= 40 ? 'gold' : 'rose'}">정답 ${correct}/${total} · ${rate}%</span>
            </div>
            ${choices.map((c, ci) => {
              const n = dist[ci] || 0;
              const isAns = ci === (q.answer | 0);
              return `<div class="choice small-choice ${isAns ? 'correct' : ''}">
                <div class="fill" style="width:${(n / maxN) * 100}%"></div>
                <span class="idx">${ci + 1}</span><span class="lbl">${esc(c)}</span>
                <span class="n">${n}명${isAns ? ' ✓' : ''}</span></div>`;
            }).join('')}
          </div>`;
        }).join('') || '<div class="small muted">문항이 없어요.</div>'}
      </div>
    </div>

    <div id="attendee-modal"></div>`;
}

function bindQuizResults(root, r) {
  const players = r.players || [];
  const questions = r.questions || [];
  $$('[data-attendee]', root).forEach((row) => row.addEventListener('click', () => {
    const p = players.find((x) => String(x.id) === row.dataset.attendee);
    if (!p) return;
    const byQ = {};
    (p.answers || []).forEach((a) => { byQ[a.q_index] = a; });
    modal(`
      <h2 style="margin-bottom:2px">${esc(p.name)}</h2>
      <p class="small muted" style="margin-bottom:12px">${p.score}점 · ${p.correct}/${questions.length}문항 정답</p>
      <div class="stack">
        ${questions.map((q, qi) => {
          const a = byQ[qi];
          const choices = Array.isArray(q.choices) ? q.choices : [];
          const picked = a ? choices[a.choice] : '(답하지 않음)';
          return `<div class="card tight" style="border-color:${a ? (a.is_correct ? 'var(--green, #4C7A5A)' : 'var(--rose)') : 'var(--line)'}">
            <div class="small muted">${qi + 1}번 · ${esc(q.q || '')}</div>
            <div class="row wrap" style="gap:8px;align-items:center;margin-top:4px">
              <span class="tag ${a ? (a.is_correct ? 'green' : 'rose') : ''}">${a ? (a.is_correct ? '정답' : '오답') : '무응답'}</span>
              <b>${esc(picked || '')}</b>
            </div>
            <div class="tiny muted" style="margin-top:4px">정답: ${esc(choices[(q.answer | 0)] || '')}</div>
          </div>`;
        }).join('')}
      </div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" data-close>닫기</button></div>`);
  }));
}

async function renderQuizResults(sessionId, target) {
  if (!target || target.dataset.done === sessionId) return;
  target.dataset.done = sessionId;
  target.innerHTML = '<div class="empty">결과를 모으는 중…</div>';
  try {
    const r = await rpc('quiz_results', targs({ p_session_id: sessionId }));
    target.innerHTML = quizResultHTML(r);
    bindQuizResults(target, r);
  } catch (e) {
    target.dataset.done = '';
    target.innerHTML = `<div class="card"><p class="muted">결과를 불러오지 못했어요: ${esc(e.message)}</p></div>`;
  }
}

/* ============================================================
   QUIZ RUN (teacher)
   ============================================================ */
async function viewQuizRun(sessionId) {
  renderTopbar('quizzes');
  const root = $('#view');
  let lastState = null;
  let gone = false;   /* 기록을 지운 뒤에는 폴링으로 다시 그리지 않는다 */

  const draw = (st) => {
    if (gone) return;
    lastState = st;
    const s = st.session;
    const q = st.question || { q: '', choices: [] };
    const dist = {};
    (st.distribution || []).forEach((d) => { dist[d.choice] = d.n; });
    const total = st.total_answers || 0;
    const maxN = Math.max(1, ...Object.values(dist));
    root.innerHTML = `
      <div class="spread" style="margin-bottom:8px">
        <div>
          <a href="#/teacher/class/${s.class_id}?tab=quiz" class="small muted">← ${esc(s.class_name)}</a>
          <h1 style="margin-top:2px">${esc(s.title)}</h1>
          <p class="small muted" style="margin:2px 0 0">
            문제 ${s.current_index + 1} / ${s.question_count} ·
            ${s.status === 'waiting' ? '학생 입장 기다리는 중' : s.status === 'running' ? '진행 중' : '끝났어요'}
          </p>
        </div>
        <div class="card tight" style="text-align:center;padding:10px 16px">
          <div class="tiny muted">반 코드</div>
          <div class="display" style="font-size:22px;letter-spacing:.14em">${esc(s.join_code)}</div>
        </div>
      </div>

      <div class="grid" style="grid-template-columns:1.6fr 1fr;gap:16px" id="quiz-grid">
        <div class="card">
          ${s.status === 'waiting' ? `
            <div class="empty"><span class="ico">⏳</span>
              <b>학생들을 기다리는 중이에요</b>
              <p class="small muted">학생은 반 코드 <b>${esc(s.join_code)}</b>로 들어와 퀴즈 참여를 누릅니다.</p>
              <p class="small muted">지금 <b>${st.players.length}명</b> 입장</p>
            </div>
            <button class="btn primary wide" id="q-open">퀴즈 시작하기</button>
          ` : `
            <div class="quizbar"><span>문제 ${s.current_index + 1}</span><span>${total}명 답함 · 정답 ${st.correct_count}명</span></div>
            <h2 style="margin-bottom:16px">${esc(q.q || '')}</h2>
            <div id="choices">
              ${(q.choices || []).map((c, i) => {
                const n = dist[i] || 0;
                const pct = total ? Math.round((n / Math.max(total, 1)) * 100) : 0;
                const isCorrect = s.reveal && i === q.answer;
                return `<div class="choice ${isCorrect ? 'correct' : ''}">
                  <div class="fill" style="width:${s.reveal ? (n / maxN) * 100 : 0}%"></div>
                  <span class="idx">${i + 1}</span><span class="lbl">${esc(c)}</span>
                  <span class="n">${n}명${s.reveal ? ` ${pct}%` : ''}</span></div>`;
              }).join('')}
            </div>
            <div class="row wrap" style="margin-top:16px">
              ${s.status === 'running' && !s.reveal ? `<button class="btn gold" id="q-reveal">정답 공개</button>` : ''}
              ${s.status === 'running' ? `<button class="btn primary" id="q-next">${s.current_index + 1 >= s.question_count ? '퀴즈 끝내기' : '다음 문제 →'}</button>` : ''}
              ${s.status === 'ended' ? `<a class="btn" href="#/teacher/quizzes">퀴즈 목록으로</a>
                <button class="btn ghost" id="q-delsess" style="color:var(--rose)">이 기록 삭제</button>` : `<button class="btn ghost" id="q-end" style="color:var(--rose)">종료</button>`}
            </div>
          `}
        </div>
        <div class="card">
          <div class="spread" style="margin-bottom:8px"><h3>참여자 ${st.players.length}명</h3>
            <span class="tiny muted">${s.status === 'running' ? '답한 사람은 초록불' : ''}</span></div>
          <div id="players">
            ${st.players.map((p, i) => `
              <div class="playerrow ${p.answered_current ? 'ready' : ''}">
                <span class="rank">${i + 1}</span>
                <span class="dot"></span>
                <span>${esc(p.name)}</span>
                <span class="sc">${p.score}점</span>
              </div>`).join('') || `<div class="small muted">아직 아무도 들어오지 않았어요.</div>`}
          </div>
          ${s.status !== 'ended' ? `<hr><p class="tiny muted">아이들이 <b>${esc(s.join_code)}</b>로 들어와 참여합니다. 화면은 자동으로 새로 고쳐집니다.</p>` : ''}
        </div>
      </div>
      <div id="quiz-results"></div>
      <style>@media(max-width:820px){#quiz-grid{grid-template-columns:1fr !important}}</style>`;

    if (s.status === 'ended') renderQuizResults(sessionId, $('#quiz-results'));
    const bind = (id, fn) => { const b = $('#' + id); if (b) b.addEventListener('click', fn); };
    bind('q-open', async () => { await advance(sessionId, 'open'); await tick(); });
    bind('q-reveal', async () => { await advance(sessionId, 'reveal'); await tick(); });
    bind('q-next', async () => { await advance(sessionId, 'next'); await tick(); });
    bind('q-end', async () => {
      if (!(await modalConfirm('퀴즈를 지금 끝낼까요?', '', '끝내기', true))) return;
      await advance(sessionId, 'end'); await tick();
    });
    bind('q-delsess', async () => {
      if (!(await modalConfirm(`'${s.title}' 퀴즈 기록을 지울까요?`, '참여한 아이들의 점수와 답안도 함께 지워지고, 되돌릴 수 없어요. (퀴즈 문제 자체는 남습니다)', '지우기', true))) return;
      try {
        await rpc('quiz_session_delete', targs({ p_session_id: sessionId }));
        gone = true;
        toast('퀴즈 기록을 지웠어요');
        location.hash = '#/teacher/quizzes';
      } catch (e) { toast(e.message, 'err'); }
    });
  };

  let lastKey = '';
  const tick = async () => {
    if (gone) return;
    try {
      const st = await rpc('quiz_state', targs({ p_session_id: sessionId }));
      const key = JSON.stringify(st, (k, v) => (k === 'last_seen' ? undefined : v));
      if (key === lastKey) return;   // 바뀐 게 없으면 다시 그리지 않음
      lastKey = key;
      draw(st);
      if (st.session.status === 'ended' && channel) { /* keep polling to show results */ }
    } catch (e) {
      root.innerHTML = `<div class="card"><h3>퀴즈를 열 수 없어요</h3><p class="muted">${esc(e.message)}</p></div>`;
    }
  };

  const advance = async (id, action) => {
    try { await rpc('quiz_advance', targs({ p_session_id: id, p_action: action })); }
    catch (e) { toast(e.message, 'err'); }
  };

  let channel = null;
  try {
    channel = sb.channel('quiz-' + sessionId, { config: { broadcast: { self: true } } });
    channel.on('broadcast', { event: 'tick' }, () => { tick(); });
    channel.subscribe();
  } catch (e) { /* realtime 없이 폴링만 */ }

  await tick();
  store.timers.push(setInterval(tick, 1400));
}

/* ============================================================
   ANTHOLOGY — 표지 디자인 · 컬러칩
   ============================================================ */
const COVER_STYLES = [
  { id: 'classic', name: '클래식 네이비·골드', hint: '단정한 가운데 정렬' },
  { id: 'storybook', name: '동화책 프레임', hint: '둥근 이중 테두리·별' },
  { id: 'botanical', name: '보태니컬 보더', hint: '이중 보더·잎 장식' },
  { id: 'minimal', name: '미니멀 갤러리', hint: '여백과 세로선' },
  { id: 'custom', name: '내 표지 올리기', hint: '직접 만든 이미지' },
];

const COLOR_THEMES = [
  { id: 'navy', name: '네이비 & 골드', primary: '#1B2A4A', accent: '#C59B48', bg: '#FBF3E2', sub: '#8A7F68' },
  { id: 'forest', name: '포레스트 그린 & 크림', primary: '#1E4631', accent: '#B38B4D', bg: '#F4F7F2', sub: '#6E7D70' },
  { id: 'terracotta', name: '테라코타 & 아이보리', primary: '#8C3B2B', accent: '#D48C56', bg: '#FDF6EF', sub: '#8A6B5C' },
  { id: 'lavender', name: '라벤더 & 차콜', primary: '#3A334B', accent: '#9C89B8', bg: '#F6F4FA', sub: '#787085' },
  { id: 'mono', name: '모노 먹색 & 웜그레이', primary: '#222428', accent: '#7A7770', bg: '#F5F4F1', sub: '#6E6C66' },
];

/* 보태니컬 표지의 잎 장식 */
const LEAF_SVG = '<svg class="pc-leaf" viewBox="0 0 64 30" aria-hidden="true"><path d="M32 28V15" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
  + '<path d="M32 19c-7 0-14-4-16-13 6-1 13 2 16 9" fill="currentColor" opacity=".5"/>'
  + '<path d="M32 16c7 0 14-4 16-12-6-1-13 2-16 8" fill="currentColor" opacity=".8"/>'
  + '<circle cx="32" cy="28" r="2" fill="currentColor"/></svg>';

/* 표지·컬러 고르기는 이 브라우저에 남겨 두었다가 다음에 열면 그대로 이어집니다 */
const ANTH_PREF_KEY = 'inbook.anthology.cover';
function readAnthPrefs() {
  try { return JSON.parse(localStorage.getItem(ANTH_PREF_KEY) || '{}') || {}; } catch (e) { return {}; }
}

function hexRgb(h) {
  let s = String(h || '').replace('#', '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  const n = parseInt(s, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbHex(r, g, b) {
  const f = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + f(r) + f(g) + f(b);
}
/* 두 색을 섞습니다 (t=0 → a, t=1 → b) */
function mixColor(a, b, t) {
  const A = hexRgb(a), B = hexRgb(b), k = t == null ? 0.5 : t;
  return rgbHex(A.r + (B.r - A.r) * k, A.g + (B.g - A.g) * k, A.b + (B.b - A.b) * k);
}
function themeOf(data) {
  const id = (data && data.colorTheme) || 'navy';
  return COLOR_THEMES.find((t) => t.id === id) || COLOR_THEMES[0];
}
function coverStyleOf(data) {
  const id = (data && data.coverStyle) || 'classic';
  return COVER_STYLES.some((c) => c.id === id) ? id : 'classic';
}
/* 고른 컬러칩에서 파생 색까지 계산합니다. */
function palette(t) {
  const p = Object.assign({}, t);
  p.line = mixColor(t.accent, '#ffffff', 0.66);
  p.lineSoft = mixColor(t.accent, '#ffffff', 0.8);
  p.paper = mixColor(t.bg, '#ffffff', 0.55);
  p.shelfA = mixColor(t.bg, '#ffffff', 0.16);
  p.shelfB = mixColor(t.bg, t.accent, 0.14);
  p.boardA = mixColor(t.accent, '#ffffff', 0.12);
  p.boardB = mixColor(t.accent, '#000000', 0.24);
  return p;
}
function themeVars(t) {
  const p = palette(t);
  return `--pb-primary:${p.primary};--pb-accent:${p.accent};--pb-bg:${p.bg};--pb-sub:${p.sub};`
    + `--pb-line:${p.line};--pb-line-soft:${p.lineSoft};--pb-paper:${p.paper};`
    + `--pb-shelf-a:${p.shelfA};--pb-shelf-b:${p.shelfB};--pb-board-a:${p.boardA};--pb-board-b:${p.boardB}`;
}
function periodText(data, dflt) {
  if (!data.from && !data.to) return dflt || '한 해 동안';
  return `${data.from ? fmtLong(data.from) : ''}${data.from && data.to ? ' ~ ' : ''}${data.to ? fmtLong(data.to) : ''}`;
}

const CLUB_NAME = '인문고전 북클럽';
/* 표지 부제 — 선생님이 직접 고친 문구를 씁니다. 정하지 않았으면 '○○ 선생님과 아이들' */
function coverSubText(data) {
  if (data && typeof data.coverSub === 'string') return data.coverSub.trim();
  const teacher = (data && data.teacher) || '';
  return teacher ? `${teacher} 선생님과 아이들` : '';
}
/* 표지 맨 아래 문구 — 고른 방식에 따라 줄을 만든다 (빈 배열이면 아무것도 그리지 않음) */
function coverMetaLines(data) {
  const mode = (data && data.coverMeta) || 'period-count-club';
  const period = periodText(data, '한 해 동안');
  const count = (data && data.count) || 0;
  if (mode === 'none') return [];
  if (mode === 'custom') {
    return String((data && data.coverMetaCustom) || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
  }
  if (mode === 'club') return [CLUB_NAME];
  if (mode === 'period-club') return [period, CLUB_NAME];
  return [period, `${count}편의 질문과 글`, CLUB_NAME];
}
/* 화면용 표지 문구 — 이야기책 표지는 모임명을 맨 아래 발치(foot)로 내립니다 */
function coverMetaParts(data, style) {
  const lines = coverMetaLines(data);
  const foot = (style === 'storybook' && lines.includes(CLUB_NAME)) ? CLUB_NAME : '';
  const bodyLines = foot ? lines.filter((l) => l !== CLUB_NAME) : lines;
  const body = bodyLines.length
    ? `<div class="pc-meta">${bodyLines.map((l) => (style === 'minimal' && l === CLUB_NAME
      ? `<span class="pc-brand">${esc(l)}</span>` : esc(l))).join('<br>')}</div>`
    : '';
  return { body, foot: foot ? `<div class="pc-foot">${esc(foot)}</div>` : '' };
}

/* 표지 한 장 — 미리보기·인쇄·이북이 같은 마크업을 씁니다 (색·크기는 CSS 변수와 em) */
function coverHTML(data) {
  const style = coverStyleOf(data);
  const cls = (data.class && data.class.name) || '';
  const title = String(data.title || (cls ? cls + ' 문집' : '문집'));
  const subText = coverSubText(data);
  const attr = `style="${themeVars(themeOf(data))}"`;

  if (style === 'custom') {
    return `<div class="p-cover p-cover-custom" ${attr}>${data.customCover
      ? `<img src="${esc(data.customCover)}" alt="${esc(title)} 표지">`
      : `<div class="pc-inner"><div class="pc-kicker">${esc(cls)}</div>`
        + `<div class="pc-noimg">표지 이미지를 올려 주세요</div></div>`}</div>`;
  }

  const head = `<div class="pc-kicker">${esc(cls)}</div>`;
  const sub = subText ? `<div class="pc-sub">${esc(subText)}</div>` : '';
  const meta = coverMetaParts(data, style);
  let inner = '';

  if (style === 'storybook') {
    inner = `<div class="pc-frame">
      <span class="pc-spark s1">✦</span><span class="pc-spark s2">✦</span>
      <span class="pc-spark s3">✧</span><span class="pc-spark s4">✧</span>
      <div class="pc-ribbon">${esc(cls)}</div>
      <h1 class="pc-title">${esc(title)}</h1>
      <div class="pc-dots">· · ·</div>
      ${sub}
      ${meta.body}
      ${meta.foot}
    </div>`;
  } else if (style === 'botanical') {
    inner = `<div class="pc-inner pcb">
      <span class="pc-sprout top">${LEAF_SVG}</span>
      ${head}
      <h1 class="pc-title">${esc(title)}</h1>
      ${sub}
      ${meta.body}
      ${meta.foot}
      <span class="pc-sprout bottom">${LEAF_SVG}</span>
    </div>`;
  } else if (style === 'minimal') {
    inner = `<div class="pc-inner pcm">
      ${head}
      <h1 class="pc-title">${esc(title)}</h1>
      ${sub}
      ${meta.body}
      ${meta.foot}
    </div>`;
  } else {
    inner = `<div class="pc-inner pcc">
      ${head}
      <div class="pc-rule"></div>
      <h1 class="pc-title">${esc(title)}</h1>
      <div class="pc-rule"></div>
      ${sub}
      ${meta.body}
      ${meta.foot}
    </div>`;
  }
  return `<div class="p-cover p-cover-${style}" ${attr}>${inner}</div>`;
}

/* ============================================================
   ANTHOLOGY (teacher)
   ============================================================ */
async function viewAnthology(query) {
  renderTopbar('anthology');
  const classes = store.classes || await rpc('class_list', targs());
  if (!classes.length) {
    $('#view').innerHTML = `<div class="card empty"><span class="ico">📖</span>먼저 반을 만들어 주세요.</div>`;
    return;
  }
  const sel = query.get('class') || classes[0].id;
  const roster = await rpc('class_roster', targs({ p_class_id: sel }));
  const books = await rpc('class_writings', targs({ p_class_id: sel }));

  const bookMap = {};
  books.forEach((w) => { if (w.book_title) bookMap[w.book_title] = (bookMap[w.book_title] || 0) + 1; });

  /* ---------- 표지·컬러 고르기 (이 브라우저에 기억) ---------- */
  const prefs = readAnthPrefs();
  let coverStyle = COVER_STYLES.some((c) => c.id === prefs.coverStyle) ? prefs.coverStyle : 'classic';
  let themeId = COLOR_THEMES.some((t) => t.id === prefs.themeId) ? prefs.themeId : 'navy';
  let customCover = (typeof prefs.customCover === 'string' && /^data:image\//.test(prefs.customCover)) ? prefs.customCover : '';
  let customName = prefs.customName || '';
  /* 표지 글자 — 부제는 null이면 기본(○○ 선생님과 아이들), ''이면 그 줄을 그리지 않습니다 */
  let coverSub = (typeof prefs.coverSub === 'string') ? prefs.coverSub : null;
  const META_MODES = ['period-count-club', 'period-club', 'club', 'custom', 'none'];
  let coverMeta = META_MODES.includes(prefs.coverMeta) ? prefs.coverMeta : 'period-count-club';
  let coverMetaCustom = typeof prefs.coverMetaCustom === 'string' ? prefs.coverMetaCustom : '';
  let lastData = null;

  const savePrefs = () => {
    try {
      localStorage.setItem(ANTH_PREF_KEY, JSON.stringify({
        coverStyle, themeId, customName, coverSub, coverMeta, coverMetaCustom,
        customCover: customCover.length <= 1600000 ? customCover : '',
      }));
    } catch (e) { /* 용량이 모자라면 이번 화면에서만 씁니다 */ }
  };

  const sampleCover = (style) => ({
    title: '문집 제목', class: { name: '우리 반' }, teacher: '선생님', count: 12,
    coverStyle: style, colorTheme: themeId, customCover,
    coverSub: coverSub == null ? '선생님과 아이들' : coverSub,
    coverMeta, coverMetaCustom,
  });
  const coverPickBtn = (id, name, inner) => `<button type="button" class="cover-pick ${coverStyle === id ? 'on' : ''}" data-cover="${id}">
      <span class="cover-thumb">${inner}</span><span class="cp-name">${esc(name)}</span></button>`;
  const thumbsHTML = () => COVER_STYLES.map((c) => {
    if (c.id === 'custom') {
      return coverPickBtn('custom', c.name, customCover
        ? `<img src="${esc(customCover)}" alt="내 표지">`
        : '<span class="cover-empty">＋<b>내 표지</b></span>');
    }
    return coverPickBtn(c.id, c.name, coverHTML(sampleCover(c.id)));
  }).join('');
  const themeBtn = (t) => `<button type="button" class="theme-pick ${themeId === t.id ? 'on' : ''}" data-theme="${t.id}" title="${esc(t.name)}">
      <span class="tp-swatch" style="--sw-pri:${t.primary};--sw-acc:${t.accent};--sw-bg:${t.bg}"></span>
      <span class="tp-name">${esc(t.name)}</span></button>`;

  $('#view').innerHTML = `
    <h1 style="margin-bottom:4px">연간 문집</h1>
    <p class="small muted" style="margin-bottom:16px">반·기간·책·학생을 골라 한 해의 글을 책으로 묶습니다.</p>
    <div class="card">
      <div class="formline">
        <label class="field"><span>반</span>
          <select id="a-class">${classes.map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        </label>
        <label class="field"><span>학생 (선택)</span>
          <select id="a-student"><option value="">전체 학생</option>
            ${roster.map((r) => `<option>${esc(r.name)}</option>`).join('')}</select>
        </label>
        <label class="field"><span>시작일</span><input type="date" id="a-from"></label>
        <label class="field"><span>끝일</span><input type="date" id="a-to"></label>
        <label class="field"><span>책 (선택)</span>
          <select id="a-book"><option value="">전체 책</option>
            ${Object.keys(bookMap).sort().map((b) => `<option>${esc(b)}</option>`).join('')}</select>
        </label>
        <label class="field"><span>문집 제목</span><input id="a-title" placeholder="예: 2026년 북클럽 문집"></label>
      </div>
      <div class="row wrap" style="margin-top:6px">
        <button class="btn primary" id="a-preview">미리보기</button>
        <button class="btn" id="a-print">🖨️ 인쇄용 PDF</button>
        <button class="btn gold" id="a-epub">📗 이북(EPUB) 내려받기</button>
      </div>
      <p class="tiny muted" style="margin-top:10px">인쇄용 PDF는 인쇄 창에서 “PDF로 저장”을 고르면 됩니다. (A5 책 크기)</p>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="spread" style="margin-bottom:10px">
        <h3>표지 디자인</h3>
        <span class="tiny muted">네 가지 중에 고르거나, 내가 만든 표지를 올려요</span>
      </div>
      <div class="cover-picks" id="a-covers">${thumbsHTML()}</div>
      <div id="a-custom-box" class="${coverStyle === 'custom' ? '' : 'hide'}" style="margin-top:12px">
        <div class="cover-up">
          <div class="cover-up-th" id="a-cover-th"></div>
          <div class="grow">
            <b class="small">내가 만든 표지 이미지</b>
            <p class="tiny muted" style="margin:2px 0 8px">PNG·JPG·WebP · A5(148×210mm) 비율이면 페이지에 꼭 차게 들어가요. 글자는 가장자리에서 5mm 안쪽에 두면 잘리지 않아요.</p>
            <div class="row wrap" style="gap:8px">
              <label class="btn sm primary" for="a-cover-file" id="a-cover-pickbtn" role="button" tabindex="0">이미지 고르기</label>
              <button type="button" class="btn sm ghost ${customCover ? '' : 'hide'}" id="a-cover-del">지우기</button>
            </div>
          </div>
        </div>
        <input type="file" id="a-cover-file" accept="image/*" class="file-vh">
      </div>
      <div class="spread" style="margin:18px 0 10px">
        <h3>전체 구성 컬러</h3>
        <span class="tiny muted">표지·책장·차례·본문에 함께 입혀져요</span>
      </div>
      <div class="theme-picks" id="a-themes">${COLOR_THEMES.map(themeBtn).join('')}</div>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="spread" style="margin-bottom:10px">
        <h3>표지 글자</h3>
        <span class="tiny muted">제목 아래 문구와 맨 아래 문구를 바꿔요</span>
      </div>
      <p class="tiny muted" style="margin:-2px 0 12px">고른 글자는 미리보기·인쇄용 PDF·이북(EPUB) 표지에 똑같이 들어가고, 이 브라우저에 기억해 둡니다.</p>
      <label class="field"><span>제목 아래 문구</span>
        <input id="a-sub" maxlength="60" placeholder="예: 함께 읽고 생각한 기록" value="${esc(coverSub == null ? '' : coverSub)}">
      </label>
      <div class="chips" id="a-sub-chips" style="margin-top:8px"></div>
      <p class="tiny muted" id="a-sub-hint" style="margin:8px 0 0"></p>
      <div class="spread" style="margin:20px 0 8px">
        <h3>맨 아래 문구</h3>
        <span class="tiny muted">기간·편수·모임명 중에 골라요</span>
      </div>
      <div class="chips" id="a-meta-chips"></div>
      <label class="field ${coverMeta === 'custom' ? '' : 'hide'}" id="a-meta-custom-box" style="margin-top:12px"><span>직접 입력 (줄바꿈도 돼요)</span>
        <textarea id="a-meta-custom" rows="2" maxlength="120" style="min-height:64px" placeholder="예: 2026년 겨울 · 대방반 친구들의 기록">${esc(coverMetaCustom)}</textarea>
      </label>
    </div>

    <div id="a-preview-box" style="margin-top:18px"></div>`;

  const opts = () => ({
    p_class_id: $('#a-class').value,
    p_student: $('#a-student').value || null,
    p_from: $('#a-from').value || null,
    p_to: $('#a-to').value || null,
    p_book_id: null,
    p_student_book: $('#a-book').value || '',
    p_title: $('#a-title').value.trim(),
  });

  const load = async () => {
    const o = opts();
    const data = await rpc('anthology', targs({
      p_class_id: o.p_class_id, p_student: o.p_student, p_from: o.p_from, p_to: o.p_to, p_book_id: null,
    }));
    /* 💡 생각 메모는 수업 글이 아니라 나만의 메모라 문집에는 넣지 않습니다 */
    data.entries = (data.entries || []).filter((e) => String(e.kind || '') !== '생각');
    data.count = data.entries.length;
    // 문집 책장 페이지에 쓸 '이 기간에 읽은 책' 목록(표지 포함)
    try {
      const cb = await rpc('class_books_list', targs({ p_class_id: o.p_class_id }));
      data.classBooks = (cb || []).filter((b) => {
        if (!o.p_from && !o.p_to) return true;
        const d = String(b.read_on || '').slice(0, 10);
        if (!d) return true;
        return (!o.p_from || d >= o.p_from) && (!o.p_to || d <= o.p_to);
      });
    } catch (e) { data.classBooks = []; }
    // 책 제목 필터는 화면에서 처리
    if (o.p_student_book) {
      data.entries = data.entries.filter((e) => e.book_title === o.p_student_book);
      const names = {};
      data.entries.forEach((e) => { names[e.student_name] = (names[e.student_name] || 0) + 1; });
      data.students = Object.keys(names).sort().map((n) => ({ name: n, n: names[n] }));
      data.count = data.entries.length;
    }
    data.title = o.p_title || `${data.class.name} 문집`;
    return data;
  };

  $('#a-class').addEventListener('change', () => { location.hash = `#/teacher/anthology?class=${$('#a-class').value}`; });

  /* --- 고른 표지·컬러를 문집 데이터에 실어 보냅니다 --- */
  const withCover = (data) => Object.assign(data, {
    coverStyle, colorTheme: themeId, customCover,
    coverSub: coverSub == null ? null : coverSub,
    coverMeta, coverMetaCustom,
  });

  const drawThumbs = () => {
    const box = $('#a-covers');
    if (!box) return;
    box.innerHTML = thumbsHTML();
    $$('[data-cover]', box).forEach((b) => b.addEventListener('click', () => {
      coverStyle = b.dataset.cover;
      $('#a-custom-box').classList.toggle('hide', coverStyle !== 'custom');
      drawThumbs(); savePrefs(); refreshPreview();
    }));
  };

  const drawUpload = () => {
    const th = $('#a-cover-th');
    if (!th) return;
    th.innerHTML = customCover ? `<img src="${esc(customCover)}" alt="내 표지 미리보기">` : '<span class="tiny muted">없음</span>';
    $('#a-cover-del').classList.toggle('hide', !customCover);
  };

  const refreshPreview = () => {
    if (!lastData) return;
    $('#a-preview-box').innerHTML = previewHtml(withCover(lastData));
  };

  $$('[data-theme]', $('#a-themes')).forEach((b) => b.addEventListener('click', () => {
    themeId = b.dataset.theme;
    $$('[data-theme]', $('#a-themes')).forEach((x) => x.classList.toggle('on', x === b));
    drawThumbs(); savePrefs(); refreshPreview();
  }));

  const fileEl = $('#a-cover-file');
  $('#a-cover-pickbtn').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileEl.click(); }
  });
  fileEl.addEventListener('change', () => {
    const f = fileEl.files && fileEl.files[0];
    fileEl.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type)) { toast('이미지 파일만 올릴 수 있어요.', 'err'); return; }
    if (f.size > 8 * 1024 * 1024) { toast('8MB 이하 이미지를 올려 주세요.', 'err'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      customCover = String(reader.result || '');
      customName = f.name || '';
      drawUpload(); drawThumbs(); savePrefs(); refreshPreview();
      toast('표지를 올렸어요');
    };
    reader.onerror = () => toast('이미지를 읽지 못했어요.', 'err');
    reader.readAsDataURL(f);
  });
  $('#a-cover-del').addEventListener('click', () => {
    customCover = ''; customName = '';
    drawUpload(); drawThumbs(); savePrefs(); refreshPreview();
    toast('표지 이미지를 지웠어요');
  });

  /* --- 표지 글자: 제목 아래 문구 · 맨 아래 문구 --- */
  const subDefaultText = () => ((lastData && lastData.teacher) ? `${lastData.teacher} 선생님과 아이들` : '');
  const SUB_PRESETS = ['함께 읽고 생각한 우리의 기록', '한 해 동안 우리가 쓴 이야기', '질문으로 이어 온 한 해'];
  const subChips = () => [
    { v: null, label: subDefaultText() ? `${subDefaultText()} (기본)` : '기본 문구' },
    ...SUB_PRESETS.map((v) => ({ v, label: v })),
    { v: '', label: '문구 없음' },
  ];
  const subHint = () => {
    if (coverSub == null) {
      const d = subDefaultText();
      return d
        ? `지금은 '${esc(d)}'이 들어갑니다. 위에 다른 말을 쓰면 그 문구로 바뀌고, 비우면 이 줄이 없어져요.`
        : '지금은 선생님 이름으로 만든 기본 문구가 들어갑니다. 위에 다른 말을 쓰면 그 문구로 바뀌고, 비우면 이 줄이 없어져요.';
    }
    if (coverSub === '') return '제목 아래 문구를 넣지 않습니다.';
    return `'${esc(coverSub)}'가 들어갑니다.`;
  };
  const drawSubChips = () => {
    const box = $('#a-sub-chips');
    if (!box) return;
    const items = subChips();
    box.innerHTML = items.map((it, i) => `<button type="button" class="chip ${coverSub === it.v ? 'on' : ''}" data-subi="${i}">${esc(it.label)}</button>`).join('');
    $$('[data-subi]', box).forEach((b) => b.addEventListener('click', () => {
      coverSub = items[Number(b.dataset.subi)].v;
      const el = $('#a-sub');
      if (el) el.value = coverSub == null ? '' : coverSub;
      drawSubChips(); savePrefs(); drawThumbs(); refreshPreview();
    }));
    const hint = $('#a-sub-hint');
    if (hint) hint.innerHTML = subHint();
  };

  const META_CHOICES = [
    { id: 'period-count-club', label: '기간 · 편수 · 모임명', hint: '한 해 동안 · 308편의 질문과 글 · 인문고전 북클럽' },
    { id: 'period-club', label: '기간 · 모임명', hint: '편수를 빼고 기간과 모임명만' },
    { id: 'club', label: '모임명만', hint: '인문고전 북클럽' },
    { id: 'custom', label: '직접 입력', hint: '원하는 문구를 직접 씁니다' },
    { id: 'none', label: '문구 없이', hint: '표지에 제목만 남겨요' },
  ];
  const drawMetaChips = () => {
    const box = $('#a-meta-chips');
    if (!box) return;
    box.innerHTML = META_CHOICES.map((m) => `<button type="button" class="chip ${coverMeta === m.id ? 'on' : ''}" data-meta="${m.id}" title="${esc(m.hint)}">${esc(m.label)}</button>`).join('');
    $$('[data-meta]', box).forEach((b) => b.addEventListener('click', () => {
      coverMeta = b.dataset.meta;
      drawMetaChips(); savePrefs(); drawThumbs(); refreshPreview();
    }));
    const cbox = $('#a-meta-custom-box');
    if (cbox) cbox.classList.toggle('hide', coverMeta !== 'custom');
  };

  let subTimer = null;
  $('#a-sub').addEventListener('input', () => {
    clearTimeout(subTimer);
    subTimer = setTimeout(() => {
      coverSub = $('#a-sub').value.trim();
      drawSubChips(); savePrefs(); drawThumbs(); refreshPreview();
    }, 200);
  });
  let metaTimer = null;
  $('#a-meta-custom').addEventListener('input', () => {
    clearTimeout(metaTimer);
    metaTimer = setTimeout(() => {
      coverMetaCustom = $('#a-meta-custom').value;
      if (coverMetaCustom.trim() && coverMeta !== 'custom') { coverMeta = 'custom'; drawMetaChips(); }
      savePrefs(); drawThumbs(); refreshPreview();
    }, 200);
  });

  /* 문집 제목을 고치면 열려 있는 미리보기도 바로 따라갑니다 */
  let titleTimer = null;
  $('#a-title').addEventListener('input', () => {
    if (!lastData) return;
    clearTimeout(titleTimer);
    titleTimer = setTimeout(() => {
      lastData.title = $('#a-title').value.trim() || `${lastData.class.name} 문집`;
      refreshPreview();
    }, 220);
  });

  drawUpload(); drawThumbs(); drawSubChips(); drawMetaChips();

  $('#a-preview').addEventListener('click', async () => {
    try {
      lastData = await load();
      refreshPreview();
      drawSubChips();
    } catch (e) { toast(e.message, 'err'); }
  });
  $('#a-print').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true);
    try {
      const data = withCover(await load());
      lastData = data;
      if (!data.entries.length) { toast('조건에 맞는 글이 없어요.', 'err'); busy(btn, false); return; }
      renderPrint(data);
      await waitForImages($('#print-area'));
      window.print();
    } catch (err) { toast(err.message, 'err'); }
    busy(btn, false);
  });
  $('#a-epub').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true);
    try {
      const data = withCover(await load());
      lastData = data;
      if (!data.entries.length) { toast('조건에 맞는 글이 없어요.', 'err'); busy(btn, false); return; }
      const blob = await buildEpub(data);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(data.title || '문집').replace(/[\\/:*?"<>|]/g, '_')}.epub`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('이북 파일을 만들었어요');
    } catch (err) { console.error(err); toast('이북을 만드는 중 문제가 생겼어요: ' + err.message, 'err'); }
    busy(btn, false);
  });
}

function labelFor(name) {
  /* 선생님이 함께 남긴 질문은 학생 이름 대신 '교사 질문'으로 묶어 보여 준다. */
  return (name === '공통' || name === TEACHER_WRITER) ? TEACHER_WRITER : name;
}

function groupEntries(data) {
  const byStudent = new Map();
  data.entries.forEach((e) => {
    const who = (e.student_name === '공통') ? TEACHER_WRITER : e.student_name;
    if (!byStudent.has(who)) byStudent.set(who, []);
    byStudent.get(who).push(Object.assign({}, e, { student_name: who }));
  });
  const arr = Array.from(byStudent.entries()).map(([name, entries]) => ({
    name,
    entries: entries.slice().sort((a, b) => String(a.d).localeCompare(String(b.d))),
  }));
  /* 교사 질문은 맨 뒤에 */
  arr.sort((a, b) => {
    if (a.name === TEACHER_WRITER) return 1;
    if (b.name === TEACHER_WRITER) return -1;
    return a.name.localeCompare(b.name, 'ko');
  });
  return arr.map((g) => Object.assign({}, g, { label: labelFor(g.name) }));
}

/* ---------- 문집: 책 모으기 · 책장 페이지 · 도서별 차례 ---------- */
function anthologyBooks(data) {
  const map = new Map();
  const order = [];
  const ensure = (title, cover, author, readOn) => {
    const t = String(title || '').trim() || '이름 없는 책';
    if (!map.has(t)) {
      const b = { title: t, cover: '', author: '', count: 0, entries: [], read_on: '' };
      map.set(t, b);
      order.push(b);
    }
    const b = map.get(t);
    if (!b.cover && cover) b.cover = cover;
    if (!b.author && author) b.author = author;
    if (!b.read_on && readOn) b.read_on = String(readOn).slice(0, 10);
    return b;
  };
  // 반에서 읽은 책 먼저, 그다음 글에만 있는 책
  (data.classBooks || []).forEach((c) => {
    if (c && c.title) ensure(c.title, c.cover_url, c.author, c.read_on);
  });
  (data.entries || []).forEach((e) => {
    const b = ensure(e.book_title, e.cover_url, e.author, e.read_on);
    b.count++;
    b.entries.push(e);
  });
  /* '함께 읽은 책' 순서 = 반에서 읽은 날짜(read_on) 차례. 수정·등록 순서(seq)나
     글에 붙은 날짜가 아니라 실제 수업에서 읽은 날짜를 따르고, 날짜가 없는 책은 뒤로. */
  const seq = new Map(order.map((b, i) => [b, i]));
  return order.slice().sort((a, b) => {
    const ar = a.read_on || '', br = b.read_on || '';
    if (!ar && !br) return seq.get(a) - seq.get(b);
    if (!ar) return 1;
    if (!br) return -1;
    return ar.localeCompare(br) || seq.get(a) - seq.get(b);
  });
}

/* 한 학생의 질문·글을 책별로 묶는다. 같은 책의 질문과 글은 한 페이지 흐름으로
   이어지고, 책이 바뀔 때마다 새 페이지(인쇄) · 새 파일(EPUB)로 넘어간다. */
function bookPartsOf(entries, books) {
  const order = new Map();
  (books || []).forEach((b, i) => { if (b && !order.has(b.title)) order.set(b.title, i); });
  const map = new Map();
  (entries || []).forEach((e) => {
    const t = String(e.book_title || '').trim() || '함께 읽은 책';
    if (!map.has(t)) map.set(t, { title: t, entries: [] });
    map.get(t).entries.push(e);
  });
  const arr = Array.from(map.values());
  arr.forEach((p) => p.entries.sort((a, b) =>
    String(a.d || '').localeCompare(String(b.d || ''))
    || String(a.student_name || '').localeCompare(String(b.student_name || ''), 'ko')));
  arr.sort((a, b) => {
    const ia = order.has(a.title) ? order.get(a.title) : 9999;
    const ib = order.has(b.title) ? order.get(b.title) : 9999;
    return ia - ib || a.title.localeCompare(b.title, 'ko');
  });
  return arr;
}

/* "함께 읽은 책장" — 나무 선반 위에 이 기간에 읽은 책 표지를 진열한 페이지 */
function shelfHTML(data, opts) {
  const o = opts || {};
  const books = anthologyBooks(data);
  if (!books.length) return '';
  const perRow = o.perRow || 4;
  const rows = [];
  for (let i = 0; i < books.length; i += perRow) rows.push(books.slice(i, i + perRow));
  const period = (data.from || data.to)
    ? `${data.from ? fmtLong(data.from) : ''}${data.from && data.to ? ' ~ ' : ''}${data.to ? fmtLong(data.to) : ''}`
    : '함께한 시간';
  return `
    <section class="p-shelf">
      <header class="shelf-head">
        <div class="shelf-kicker">${esc(data.class.name || '')}</div>
        <h2>함께 읽은 책장</h2>
        <div class="shelf-rule"></div>
        <div class="shelf-note">${esc(period)} · ${books.length}권의 책</div>
      </header>
      <div class="shelves">
        ${rows.map((row) => `
          <div class="shelf-row">
            <div class="shelf-items">
              ${row.map((b) => `
                <div class="shelf-book">
                  <div class="sb-cover">${b.cover
                    ? `<img src="${esc(b.cover)}" alt="${esc(b.title)} 표지">`
                    : `<span class="sb-spine"><i>${esc(b.title)}</i></span>`}</div>
                  <div class="sb-title">${esc(b.title)}</div>
                  ${b.author ? `<div class="sb-author">${esc(b.author)}</div>` : ''}
                </div>`).join('')}
            </div>
            <div class="shelf-board"></div>
          </div>`).join('')}
      </div>
      <div class="shelf-foot">인문고전 북클럽</div>
    </section>`;
}

/* 차례 — 책 제목만 한 줄씩. 아이들 질문·글은 본문(학생별 장)에 있습니다. */
function bookTocHTML(data, opts) {
  const o = opts || {};
  const books = anthologyBooks(data).filter((b) => b.entries.length);
  if (!books.length) return '';
  return books.map((b) => {
    const href = typeof o.links === 'function' ? o.links(b) : '';
    const line = `<span class="tb-t">${esc(b.title)}</span><span class="tb-n">${b.entries.length}편</span>`
      + (b.author ? `<span class="tb-author">· ${esc(b.author)}</span>` : '');
    return `<li class="toc-book">${href ? `<a href="${esc(href)}">${line}</a>` : line}</li>`;
  }).join('');
}

function previewHtml(data) {
  const groups = groupEntries(data);
  const books = anthologyBooks(data);
  const t = themeOf(data);
  /* '교사 질문'은 학생 수에 넣지 않고 따로 보여 줍니다. */
  const teacherGroup = groups.find((g) => g.name === TEACHER_WRITER);
  const studentCount = groups.filter((g) => g.name !== TEACHER_WRITER).length;
  return `
    <div class="card anth-pv" style="${themeVars(t)}">
      <div class="spread" style="margin-bottom:10px">
        <h3>${esc(data.title || data.class.name + ' 문집')}</h3>
        <span class="tag gold">${data.count}편 · 학생 ${studentCount}명${teacherGroup ? ` · 교사 질문 ${teacherGroup.entries.length}편` : ''} · 책 ${books.filter((b) => b.entries.length).length}권</span>
      </div>
      <div class="small muted" style="margin-bottom:14px">
        ${esc(data.class.name)} · ${esc(data.teacher)} 선생님
        ${data.from || data.to ? ` · ${data.from ? fmtDate(data.from) : ''}${data.from && data.to ? ' ~ ' : ''}${data.to ? fmtDate(data.to) : ''}` : ''}
      </div>
      <div class="pv-cover">${coverHTML(data)}</div>
      <div class="pv-cap">표지 · 인쇄용 PDF 첫 장과 똑같이 나옵니다</div>
      <div class="preview-paper">
        ${shelfHTML(data, { perRow: 5 })}
        <div class="toc preview-toc">
          <h2>차례</h2>
          <ol class="toc-books">${bookTocHTML(data)}</ol>
        </div>
      </div>
      ${groups.map((g) => `
        <div style="margin-bottom:18px">
          <h4 style="border-bottom:1px solid var(--pb-line,var(--line));padding-bottom:6px">${esc(g.label || g.name)} <span class="tiny muted">${g.entries.length}편</span></h4>
          ${g.entries.slice(0, 3).map((e) => `
            <div style="margin:10px 0">
              <div class="tiny muted">${e.book_title ? esc(e.book_title) + ' · ' : ''}${e.kind}${e.d ? ' · ' + fmtDate(e.d) : ''}</div>
              ${e.kind === '글쓰기' && e.topic ? `<div class="wtopic" style="font-size:15px;margin:2px 0">${esc(e.topic)}</div>` : ''}
              <div class="small" style="white-space:pre-wrap">${esc(e.content).slice(0, 200)}${e.content.length > 200 ? '…' : ''}</div>
              ${writingPhotosHTML(e)}
            </div>`).join('')}
          ${g.entries.length > 3 ? `<div class="tiny muted">… 외 ${g.entries.length - 3}편</div>` : ''}
        </div>`).join('')}
    </div>`;
}


/* 인쇄 전에 표지 이미지가 다 그려질 때까지 기다립니다(빈 칸으로 찍히지 않게). */
function waitForImages(root) {
  const imgs = Array.from(root.querySelectorAll('img'));
  const waits = imgs.map((img) => {
    if (img.complete && img.naturalWidth) return Promise.resolve();
    return new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 6000);
    });
  });
  return Promise.all(waits).then(() => new Promise((r) => setTimeout(r, 150)));
}

function renderPrint(data) {
  const groups = groupEntries(data);
  const area = $('#print-area');
  const books = anthologyBooks(data);
  const booksWithWritings = books.filter((b) => b.entries.length);
  /* 고른 컬러칩을 인쇄 CSS 변수로 넘깁니다 */
  area.setAttribute('style', themeVars(themeOf(data)));
  area.innerHTML = `
    ${coverHTML(data)}
    ${shelfHTML(data, { perRow: 4 })}
    <div class="toc">
      <h2>차례</h2>
      <div class="toc-sub">책 ${booksWithWritings.length}권 · 글 ${data.count}편</div>
      <ol class="toc-books">${bookTocHTML(data)}</ol>
    </div>
    ${groups.map((g, gi) => `
      <section class="student">
        <h2 class="sec">${esc(g.label || g.name)}</h2>
        ${bookPartsOf(g.entries, books).map((bp, bi) => `
          <div class="bookpart${bi ? ' newpage' : ''}">
            <div class="bp-head">${esc(bp.title)}</div>
            ${bp.entries.map((e) => `
              <div class="entry" id="w-${esc(e.id || '')}">
                <div class="eh">${e.kind ? esc(e.kind) : ''}${e.d ? ' · ' + fmtDate(e.d) : ''}${e.page ? ' · ' + esc(e.page) : ''}</div>
                ${e.kind === '글쓰기' && e.topic ? `<div class="etopic">${esc(e.topic)}</div>` : ''}
                ${String(e.content || '').trim() ? `<div class="ec"><span class="eq">${e.kind === '질문' ? 'Q.' : '✎'}</span>${esc(e.content)}</div>` : ''}
                ${writingPhotosHTML(e)}
              </div>`).join('')}
          </div>`).join('')}
        ${gi === groups.length - 1 ? '<div class="p-foot">인문고전 북클럽으로 만든 문집</div>' : ''}
      </section>`).join('')}`;
  return area;
}

/* ---------------- EPUB ---------------- */
function xesc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function paraHtml(text, cls) {
  return String(text || '').split(/\n+/).filter((x) => x.trim()).map((p) => `<p class="${cls || ''}">${xesc(p)}</p>`).join('');
}

/* 이북 스타일 — 고른 컬러칩을 이북 CSS에도 그대로 넣습니다 */
function epubCss(t) {
  const p = palette(t);
  return `@charset "utf-8";
body{margin:0;padding:0;font-family:"Gowun Dodum","Apple SD Gothic Neo","Malgun Gothic",serif;color:#28313f;line-height:1.8}
h1{font-family:"Jua","Apple SD Gothic Neo",sans-serif;color:${p.primary};font-size:1.9em;margin:.4em 0 .2em}
h2{font-family:"Jua","Apple SD Gothic Neo",sans-serif;color:${p.primary};font-size:1.4em;border-bottom:1px solid ${p.accent};padding-bottom:.25em;margin:1.2em 0 .8em}
h1.who{font-size:1.55em;margin:.2em 0 .1em}
h2.bp{font-family:"Jua","Apple SD Gothic Neo",sans-serif;color:${p.primary};font-size:1.18em;border-bottom:1px solid ${p.line};padding-bottom:.2em;margin:.2em 0 .9em}
p{margin:.5em 0;text-indent:0}
.title-page{text-align:center;padding:22% 8% 0}
.title-page .sub{color:${p.sub};letter-spacing:.12em;font-size:.95em}
.title-page .rule{width:38%;height:1px;background:${p.accent};margin:1.6em auto}
.meta{color:${p.sub};font-size:.9em;margin-top:2.5em}
.entry{margin:0 0 1.4em}
.entry .eh{color:${p.sub};font-size:.82em;margin-bottom:.15em}
.entry .etopic{font-family:"Jua","Apple SD Gothic Neo",sans-serif;color:${p.primary};font-size:1.05em;margin:.1em 0 .3em}
.entry .wphoto-p{margin:.5em 0;text-align:center}
.entry .wphoto-p img{max-width:100%;height:auto;border-radius:4px}
.q{color:${p.accent};font-weight:bold;margin-right:.25em}
.toc ol{padding-left:1.4em}
.toc li{margin:.35em 0}
.toc .toc-books{list-style:none;padding-left:0;margin:0}
.toc .toc-book{margin:.55em 0;border-bottom:1px dashed ${p.line};padding-bottom:.4em}
.toc .toc-book a{text-decoration:none;color:${p.primary}}
.tb-t{font-family:"Jua","Apple SD Gothic Neo",sans-serif;color:${p.primary};font-size:1.02em}
.tb-n{color:${p.sub};font-size:.85em;margin-left:.35em}
.tb-author{color:${p.sub};font-size:.85em;margin-left:.45em}
.shelf{background:${p.shelfA};padding:6% 5%;border-radius:8px}
.shelf .kicker{color:${p.sub};letter-spacing:.12em;font-size:.9em;text-align:center}
.shelf h2{text-align:center;border:0;margin:.2em 0 .1em}
.shelf .note{text-align:center;color:${p.sub};font-size:.85em;margin-bottom:1.2em}
.shelf-row{margin:0 0 1.8em}
.shelf-items{display:flex;flex-wrap:wrap;justify-content:center;gap:.6em}
.shelf-book{width:22%;text-align:center;font-size:.72em}
.shelf-book img{width:100%;max-width:120px;border:1px solid ${p.line};border-radius:3px}
.sb-spine{display:block;height:8em;background:linear-gradient(120deg,${p.boardB},${p.boardA});color:#FFF7E6;border-radius:3px;padding:.6em .3em;font-size:.8em;overflow:hidden}
.shelf-board{height:7px;background:linear-gradient(180deg,${p.boardA},${p.boardB});border-radius:2px;margin-top:.3em}
.sb-title{font-family:"Jua",sans-serif;color:${p.primary};margin-top:.4em}
.sb-author{color:${p.sub};font-size:.9em}
.toc-book{margin:0 0 .9em}
.tb-list{margin:.2em 0 0;padding-left:1.2em;font-size:.92em}
.tb-list li{margin:.15em 0}
.tb-who{color:${p.primary};font-weight:bold}
.tb-kind{color:${p.accent};margin-left:.35em;font-size:.9em}
.tb-date{color:${p.sub};margin-left:.35em;font-size:.9em}
.tb-topic{display:block;color:#5C5445;font-size:.92em}
/* ---- 표지 ---- */
.cover{text-align:center;margin:0;padding:0}
.cover .in{padding:24% 8% 0}
.cover .kicker{color:${p.sub};letter-spacing:.14em;font-size:.9em}
.cover h1{font-size:1.9em;line-height:1.32;margin:.4em 0 .3em}
.cover .rule{width:38%;height:1px;background:${p.accent};margin:1.6em auto}
.cover .sub{color:${p.primary};font-size:1em}
.cover .meta{color:${p.sub};font-size:.9em;margin-top:2.4em;line-height:1.75}
.cover .foot{color:${p.sub};font-size:.8em;letter-spacing:.18em;margin-top:2.6em}
.cover-storybook{padding:3% 2%}
.cover-storybook .frame{border:3px solid ${p.accent};border-radius:14px;padding:4%}
.cover-storybook .frame2{border:1px solid ${p.accent};border-radius:10px;padding:22% 8%}
.cover-storybook .spark{color:${p.accent};font-size:1.1em;letter-spacing:.5em}
.cover-storybook .ribbon{color:${p.sub};letter-spacing:.18em;font-size:.8em;border:1px solid ${p.accent};border-radius:2em;padding:.2em .9em;display:inline-block;margin:.8em 0}
.cover-storybook .spot{color:${p.accent};letter-spacing:.4em;margin:.5em 0}
.cover-botanical{padding:3% 2%}
.cover-botanical .frame{border:2px solid ${p.accent};padding:4%}
.cover-botanical .frame2{border:1px solid ${p.accent};padding:20% 8%}
.cover-botanical .orn{color:${p.accent};font-size:1.2em;letter-spacing:.5em}
.cover-minimal{text-align:left}
.cover-minimal .in{padding:18% 8% 0 10%;border-left:4px solid ${p.accent}}
.cover-minimal h1{font-size:2.1em;line-height:1.3}
.cover-custom{padding:0;text-align:center}
.cover-custom img{max-width:100%;height:auto}`;
}

/* 이북 표지 페이지 — 표지 디자인별 마크업 */
function epubCoverHTML(data, coverHref) {
  const style = coverStyleOf(data);
  const cls = (data.class && data.class.name) || '';
  const title = data.title || `${cls} 문집`;
  const subText = coverSubText(data);
  const sub = subText ? `<div class="sub">${xesc(subText)}</div>` : '';
  const metaLines = coverMetaLines(data);
  const footLine = (style === 'storybook' && metaLines.includes(CLUB_NAME)) ? CLUB_NAME : '';
  const bodyLines = footLine ? metaLines.filter((l) => l !== CLUB_NAME) : metaLines;
  const meta = bodyLines.length ? `<div class="meta">${bodyLines.map(xesc).join('<br/>')}</div>` : '';
  const foot = footLine ? `<div class="foot">${xesc(footLine)}</div>` : '';
  if (style === 'custom') {
    if (!coverHref) return `<div class="cover cover-classic"><div class="in"><div class="kicker">${xesc(cls)}</div><h1>${xesc(title)}</h1>${sub}</div></div>`;
    return `<div class="cover cover-custom"><img src="${xesc(coverHref)}" alt="${xesc(title)}"/></div>`;
  }
  const head = `<div class="kicker">${xesc(cls)}</div>`;
  if (style === 'storybook') {
    return `<div class="cover cover-storybook"><div class="frame"><div class="frame2">
<div class="spark">✦ ✧ ✦</div>
<div class="ribbon">${xesc(cls)}</div>
<h1>${xesc(title)}</h1>
<div class="spot">· · ·</div>
${sub}
${meta}
${foot}
</div></div></div>`;
  }
  if (style === 'botanical') {
    return `<div class="cover cover-botanical"><div class="frame"><div class="frame2">
<div class="orn">❧</div>
${head}
<h1>${xesc(title)}</h1>
${sub}
${meta}
<div class="orn">❧</div>
</div></div></div>`;
  }
  if (style === 'minimal') {
    return `<div class="cover cover-minimal"><div class="in">
${head}
<h1>${xesc(title)}</h1>
${sub}
${meta}
</div></div>`;
  }
  return `<div class="cover cover-classic"><div class="in">
${head}
<div class="rule"></div>
<h1>${xesc(title)}</h1>
<div class="rule"></div>
${sub}
${meta}
</div></div>`;
}

/* JSZip(EPUB 라이브러리)은 문집 EPUB 내보내기를 누를 때만 내려받습니다 (v125 — 첫 로딩 절약) */
let jsZipPromise = null;
function loadJSZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!jsZipPromise) {
    jsZipPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
      s.async = true;
      s.onload = () => { if (window.JSZip) resolve(window.JSZip); else reject(new Error('EPUB 라이브러리를 불러오지 못했어요.')); };
      s.onerror = () => { jsZipPromise = null; reject(new Error('EPUB 라이브러리를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.')); };
      document.head.appendChild(s);
    });
  }
  return jsZipPromise;
}

async function buildEpub(data) {
  if (!window.JSZip) await loadJSZip();
  if (!window.JSZip) throw new Error('EPUB 라이브러리를 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.');
  const zip = new JSZip();
  const groups = groupEntries(data);
  const books = anthologyBooks(data);
  const title = data.title || `${data.class.name} 문집`;
  const uuid = 'urn:uuid:' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-ijiinbook');

  /* 0) 직접 올린 표지 이미지 — 있으면 zip에 담아 표지로 씁니다 */
  const imgItems = [];
  let coverHref = '';
  if (coverStyleOf(data) === 'custom' && /^data:image\//.test(String(data.customCover || ''))) {
    try {
      const r = await fetch(data.customCover);
      const blob = await r.blob();
      if (blob && /^image\//.test(blob.type || '')) {
        const ext = /png/.test(blob.type) ? 'png' : /gif/.test(blob.type) ? 'gif' : /webp/.test(blob.type) ? 'webp' : 'jpg';
        coverHref = `images/custom-cover.${ext}`;
        zip.file('OEBPS/' + coverHref, await blob.arrayBuffer());
        imgItems.push({ id: 'cover-image', href: coverHref, type: blob.type || 'image/jpeg', props: 'cover-image' });
      }
    } catch (e) { console.error('표지 이미지를 담지 못했어요', e); }
  }

  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);

  const css = epubCss(themeOf(data));
  zip.file('OEBPS/style.css', css);

  const files = [];
  const period = (data.from || data.to)
    ? `${data.from ? fmtLong(data.from) : ''}${data.from && data.to ? ' ~ ' : ''}${data.to ? fmtLong(data.to) : ''}`
    : '한 해 동안';
  const xhead = (t) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ko" lang="ko"><head><title>${xesc(t)}</title>
<meta charset="utf-8"/><link rel="stylesheet" type="text/css" href="style.css"/></head><body>`;

  // 1) 표지 — 고른 표지 디자인과 컬러칩이 그대로 이북 표지가 됩니다
  zip.file('OEBPS/title.xhtml', xhead(title) + '\n' + epubCoverHTML(data, coverHref) + '</body></html>');
  files.push({ id: 'title', href: 'title.xhtml', title: title });

  // 2) 책장 페이지 (표지 이미지를 파일에 담아 넣습니다)
  for (let i = 0; i < books.length; i++) {
    const b = books[i];
    if (!b.cover) continue;
    try {
      const r = await fetch(b.cover, { mode: 'cors' });
      if (!r.ok) continue;
      const blob = await r.blob();
      if (!blob || !/^image\//.test(blob.type || '')) continue;
      const ext = /png/.test(blob.type) ? 'png' : /gif/.test(blob.type) ? 'gif' : /webp/.test(blob.type) ? 'webp' : 'jpg';
      const href = `images/cover-${i + 1}.${ext}`;
      zip.file('OEBPS/' + href, await blob.arrayBuffer());
      b.epubImg = href;
      imgItems.push({ id: `img-${i + 1}`, href, type: blob.type || 'image/jpeg' });
    } catch (e) { /* 표지를 못 담아도 책장은 글자로 나옵니다 */ }
  }

  if (books.length) {
    const perRow = 3;
    const rows = [];
    for (let i = 0; i < books.length; i += perRow) rows.push(books.slice(i, i + perRow));
    zip.file('OEBPS/shelf.xhtml', xhead('함께 읽은 책장') + `
<div class="shelf">
  <div class="kicker">${xesc(data.class.name)}</div>
  <h2>함께 읽은 책장</h2>
  <div class="note">${xesc(period)} · ${books.length}권의 책</div>
  ${rows.map((row) => `
  <div class="shelf-row">
    <div class="shelf-items">
      ${row.map((b) => `<div class="shelf-book">
        ${b.epubImg ? `<img src="${xesc(b.epubImg)}" alt="${xesc(b.title)} 표지"/>` : `<span class="sb-spine">${xesc(b.title)}</span>`}
        <div class="sb-title">${xesc(b.title)}</div>
        ${b.author ? `<div class="sb-author">${xesc(b.author)}</div>` : ''}
      </div>`).join('\n      ')}
    </div>
    <div class="shelf-board"></div>
  </div>`).join('')}
</div></body></html>`);
    files.push({ id: 'shelf', href: 'shelf.xhtml', title: '함께 읽은 책장' });
  }

  // 2.5) 글에 붙인 사진 — 이북 안에 파일로 담아 본문에 넣습니다
  const entryPhotos = {};
  let photoNo = 0;
  for (const g of groups) {
    for (const e of (g.entries || [])) {
      const urls = Array.isArray(e.photo_urls) ? e.photo_urls.slice(0, 4) : [];
      if (!urls.length || !e.id) continue;
      const list = [];
      for (const u of urls) {
        try {
          const r = await fetch(u, { mode: 'cors' });
          if (!r.ok) continue;
          const blob = await r.blob();
          if (!blob || !/^image\//.test(blob.type || '')) continue;
          const ext = /png/.test(blob.type) ? 'png' : /gif/.test(blob.type) ? 'gif' : /webp/.test(blob.type) ? 'webp' : 'jpg';
          photoNo += 1;
          const href = `images/w-${photoNo}.${ext}`;
          zip.file('OEBPS/' + href, await blob.arrayBuffer());
          imgItems.push({ id: `wimg-${photoNo}`, href, type: blob.type || 'image/jpeg' });
          list.push(href);
        } catch (err) { /* 사진을 못 담아도 글은 그대로 들어갑니다 */ }
      }
      if (list.length) entryPhotos[String(e.id)] = list;
    }
  }

  // 3) 차례 — 책 제목만 깔끔하게 (책을 누르면 그 책 첫 글로 이동)
  //    학생 한 명의 글도 책이 바뀌면 다른 파일(다른 페이지)로 나눕니다.
  const groupParts = groups.map((g) => bookPartsOf(g.entries, books));
  const partHref = (gi, bi) => `ch-${gi + 1}-${bi + 1}.xhtml`;
  const entryHref = {};
  groupParts.forEach((parts, gi) => parts.forEach((p, bi) => {
    p.entries.forEach((e) => { if (e.id) entryHref[e.id] = `${partHref(gi, bi)}#w-${e.id}`; });
  }));
  const tocBookLines = books.filter((x) => x.entries.length).map((b) => {
    const es = b.entries.slice().sort((a, b2) => String(a.student_name || '').localeCompare(String(b2.student_name || ''), 'ko') || String(a.d || '').localeCompare(String(b2.d || '')));
    const first = es.find((e) => e.id && entryHref[e.id]);
    const href = first ? entryHref[first.id] : '';
    const line = `<span class="tb-t">${xesc(b.title)}</span> <span class="tb-n">${es.length}편</span>`
      + (b.author ? ` <span class="tb-author">· ${xesc(b.author)}</span>` : '');
    return `  <li class="toc-book">${href ? `<a href="${xesc(href)}">${line}</a>` : line}</li>`;
  }).join('\n');
  const tocHtml = xhead('차례') + `
<div class="toc"><h2>차례</h2>
<div class="note" style="color:#7A7A72;font-size:.88em;margin-bottom:1em">책 ${books.filter((b) => b.entries.length).length}권 · 글 ${data.count}편</div>
<ol class="toc-books">
${tocBookLines}
</ol></div></body></html>`;
  zip.file('OEBPS/toc.xhtml', tocHtml);
  files.push({ id: 'toc', href: 'toc.xhtml', title: '차례' });

  // 4) 학생별 장 — 그 학생이 쓴 책마다 파일을 따로 만들어 책이 바뀌면 페이지가 바뀝니다.
  const navGroups = [];
  groups.forEach((g, gi) => {
    const kids = [];
    groupParts[gi].forEach((p, bi) => {
      const name = `ch-${gi + 1}-${bi + 1}`;
      const html = xhead(g.label || g.name) + `
<h1 class="who">${xesc(g.label || g.name)}</h1>
<h2 class="bp">${xesc(p.title)}</h2>
${p.entries.map((e) => `<div class="entry" id="w-${xesc(e.id || '')}">
  <div class="eh">${e.kind ? xesc(e.kind) : ''}${e.d ? ' · ' + xesc(fmtDate(e.d)) : ''}${e.page ? ' · ' + xesc(e.page) : ''}</div>
  ${e.kind === '글쓰기' && e.topic ? `<p class="etopic">${xesc(e.topic)}</p>` : ''}
  ${String(e.content || '').split(/\n+/).filter((x) => x.trim()).map((par, pi) => `<p>${pi === 0 ? `<span class="q">${e.kind === '질문' ? 'Q.' : '✎'}</span>` : ''}${xesc(par)}</p>`).join('')}
  ${((entryPhotos[String(e.id || '')] || []).map((h) => `<p class="wphoto-p"><img src="${xesc(h)}" alt="글에 붙인 사진"/></p>`)).join('')}
</div>`).join('')}
</body></html>`;
      zip.file(`OEBPS/${name}.xhtml`, html);
      files.push({ id: name, href: `${name}.xhtml`, title: `${p.title}` });
      kids.push({ href: `${name}.xhtml`, title: p.title });
    });
    navGroups.push({ title: g.label || g.name, kids });
  });

  const today = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="ko">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${uuid}</dc:identifier>
    <dc:title>${xesc(title)}</dc:title>
    <dc:creator>${xesc(data.teacher)} 선생님과 ${xesc(data.class.name)} 아이들</dc:creator>
    <dc:language>ko</dc:language>
    <dc:publisher>인문고전 북클럽</dc:publisher>
    <dc:date>${today.slice(0, 10)}</dc:date>
    <dc:description>${xesc(data.class.name)} 아이들의 질문과 글을 모은 문집</dc:description>
    <meta property="dcterms:modified">${today}</meta>
    ${imgItems.some((i) => i.props) ? '<meta name="cover" content="cover-image"/>' : ''}
  </metadata>
  <manifest>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    ${files.map((f) => `<item id="${xesc(f.id)}" href="${xesc(f.href)}" media-type="application/xhtml+xml"/>`).join('\n    ')}
    ${imgItems.map((i) => `<item id="${xesc(i.id)}" href="${xesc(i.href)}" media-type="${xesc(i.type)}"${i.props ? ` properties="${i.props}"` : ''}/>`).join('\n    ')}
  </manifest>
  <spine>
    ${files.map((f) => `<itemref idref="${xesc(f.id)}"/>`).join('\n    ')}
  </spine>
</package>`;
  zip.file('OEBPS/content.opf', opf);

  const frontFiles = files.filter((f) => ['title', 'shelf', 'toc'].indexOf(f.id) >= 0);
  const nav = xhead('차례') + `
<nav epub:type="toc" id="toc"><h2>차례</h2><ol>
${frontFiles.map((f) => `<li><a href="${xesc(f.href)}">${xesc(f.title)}</a></li>`).join('\n')}
${navGroups.map((g) => {
  const first = g.kids[0] ? g.kids[0].href : 'toc.xhtml';
  const sub = g.kids.length > 1
    ? `<ol>${g.kids.map((k) => `<li><a href="${xesc(k.href)}">${xesc(k.title)}</a></li>`).join('')}</ol>` : '';
  return `<li><a href="${xesc(first)}">${xesc(g.title)}</a>${sub}</li>`;
}).join('\n')}
</ol></nav></body></html>`;
  zip.file('OEBPS/nav.xhtml', nav);

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/epub+zip',
    compression: 'DEFLATE',
  });
  return blob;
}


/* ============================================================
   STUDENT
   ============================================================ */
function viewStudentLogin(query) {
  renderTopbar();
  const pre = query.get('code') || '';
  $('#view').innerHTML = `
    <div style="max-width:440px;margin:16px auto">
      <h1 style="margin-bottom:4px">반 들어가기</h1>
      <p class="small muted" style="margin-bottom:16px">선생님께 받은 <b>반 코드</b>와 내 이름만 넣으면 돼요. 가입은 없고, 처음 들어올 땐 선생님 허락을 기다려요.</p>
      <form class="card" id="s-login">
        <label class="field"><span>반 코드</span>
          <input name="code" required maxlength="6" placeholder="예: AB12CD" value="${esc(pre)}"
            style="text-transform:uppercase;letter-spacing:.18em;font-family:'Jua',sans-serif;font-size:20px;text-align:center">
        </label>
        <label class="field"><span>내 이름</span><input name="name" required placeholder="예: 서우"></label>
        <button class="btn primary wide" type="submit">들어가기</button>
      </form>
      <p class="center small muted" style="margin-top:14px"><a href="#/teacher/login">선생님이신가요?</a></p>
    </div>`;

  $('#s-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button[type=submit]');
    busy(btn, true);
    try {
      const code = f.code.value.trim().toUpperCase();
      const nm = f.name.value.trim();
      if (isNonStudentName(nm)) { toast(`'${nm}'은(는) 학생 이름으로 쓸 수 없어요.`, 'err'); busy(btn, false); return; }
      const info = await rpc('student_join', { p_code: code, p_name: nm });
      if (info && info.pending) { busy(btn, false); studentPendingNotice(nm, info); return; }
      loginStudent(code, nm, info);
      toast(`${classNick(info.class_name)} 반에 들어왔어요`);
      location.hash = '#/student';
    } catch (err) { toast(err.message, 'err'); }
    busy(btn, false);
  });
}

async function viewStudentHome() {
  renderTopbar('home');
  const st = store.student;
  /* 반 코드로 처음 들어온 학생은 선생님 허락을 기다립니다 — 승인 전에는 아무것도 안 보입니다. */
  const info = await rpc('student_join', { p_code: st.code, p_name: st.name });
  if (info && info.pending) {
    /* 이 반만 승인 대기 — 예전처럼 연결 반 전체를 지우지 않고, 다른 반이 있으면 그 반으로 돌아갑니다 */
    const hadOther = dropPendingClass(st.name, info);
    if (hadOther) { if (location.hash === '#/student') render(); else location.hash = '#/student'; }
    else if (location.hash !== '#/student/login') location.hash = '#/student/login';
    return;
  }
  const [read, mineList, lookup] = await Promise.all([
    rpc('student_class_books', { p_code: st.code, p_student_name: st.name }),
    rpc('my_writings', sargs()),
    rpc('quiz_lookup', { p_code: st.code }),
  ]);
  /* 우리 반 책은 다가오는 수업 순 — 진행중 → 예정(가까운 날 순) → 지난 책(최근에 마친 순) → 날짜 미정.
     (연도 칩 '전체/2026년/2025년'과 크게·작게 보기 모두 이 순서를 그대로 씁니다)
     반을 옮겨 온 학생이면 student_class_books 가 이전 반에서 읽은 책도 prev:true 로 함께 돌려줍니다.
     이전 반 책은 지금 반 책과 섞지 않고 아래 '이전 반에서 읽은 책' 섹션에 읽은 날 최신순으로 따로 모읍니다 (v133) */
  const cur = read.filter((b) => !b.prev).sort(cbClassOrderCmp);
  const prevBooks = read.filter((b) => b.prev)
    .sort((a, b) => String(b.read_on || '').localeCompare(String(a.read_on || ''))
      || (Number(b.seq) || 0) - (Number(a.seq) || 0));
  const prevNicks = Array.from(new Set(prevBooks.map((b) => classNick(b.class_name)))).filter(Boolean);
  saveStudent(Object.assign({}, st, { info }));
  // 같은 사람(person_key)으로 이어진 다른 반(linked_classes)도 '내 반' 칩에 합칩니다
  mergeLinkedClasses(info);
  // 처음 그린 상단바·'내 반' 칩은 저장해 둔 옛 이름일 수 있으니,
  // 서버에서 받은 새 반 이름으로 바로 다시 그립니다.
  repaintTopbar();
  // 연결된 다른 반 이름도 뒤에서 맞춰 둡니다 (이름이 바뀌었으면 상단바가 다시 그려짐)
  refreshClassNames([st.code]);
  const active = lookup && lookup.active;
  const entries = studentEntries();
  const multi = entries.length > 1;
  const notices = Array.isArray(info.notices) ? info.notices : [];
  /* 📢 우리 반 공지 — 모임 날짜가 지나면 다음 회차 공지로 저절로 바뀝니다 (2026-12-17).
     · 지금 맨 위에 뜨는 것: 아직 지나지 않은 가장 가까운 회차 공지(또는 📌 고정한 공지)
     · 지난 회차 공지는 아래 '지난 공지'로, 아직 오지 않은 회차는 아예 보지 않습니다.
     · 날짜 없는 일반 공지만 있는 반은 예전처럼 마지막에 쓴 1건이 보입니다. */
  const shownNotices = arrangeNotices(notices, { forStudent: true });
  const noticeHome = shownNotices.length ? `<div class="card notice-home" style="margin:14px 0">
      <div class="spread" style="margin-bottom:2px">
        <h2 style="font-size:20px">📢 우리 반 공지</h2>
        <span class="tiny muted">${esc(classNick(info.class_name))} 반</span>
      </div>
      <div class="stack" id="sh-notice-list" style="margin-top:10px;gap:0"></div>
      ${shownNotices.length >= 2 ? `<div class="notice-more-row">
        <button type="button" class="btn sm ghost notice-more-btn" id="sh-notice-more">📋 지난 공지 ${shownNotices.length - 1}건 더 보기</button>
      </div>` : ''}
    </div>` : '';

  $('#view').innerHTML = `
    <div class="spread" style="margin-bottom:6px">
      <div>
        <span class="small muted">${esc(info.class_name)} · ${esc(info.teacher_name)} 선생님</span>
        <h1 style="margin-top:2px">안녕, ${esc(st.name)}!</h1>
        ${multi ? `<p class="small muted" style="margin:6px 0 0">지금 <b>${esc(classNick(info.class_name))}</b> 반 · 연결된 반 ${entries.length}개 — 맨 위 <b>내 반</b>에서 눌러 바꿔요.</p>` : ''}
      </div>
    </div>

    ${active ? `<a class="card" href="#/student/quiz/${active.id}" style="display:block;border-color:var(--gold);background:#FFF9EC;margin:14px 0">
      <div class="spread">
        <div><span class="tag gold">지금 하는 중</span> <b>${esc(active.title)}</b>
          <div class="small muted">${active.joined}명 참여 · 문제 ${active.question_count}개 · 눌러서 참여!</div></div>
        <span class="btn sm gold">참여하기 →</span>
      </div></a>` : ''}

    ${noticeHome}

    <div class="grid c3" style="margin:14px 0">
      <a class="card" href="#/student/write">
        <h3>✍️ 오늘의 질문 · 글쓰기 · 💡 생각</h3>
        <p class="small muted" style="margin:0">읽은 책에 대해 궁금한 것과 생각을 남겨요. 읽다가 떠오른 메모는 💡 생각으로.</p>
      </a>
      <a class="card" href="#/student/anthology">
        <h3>📖 내 문집</h3>
        <p class="small muted" style="margin:0">${multi
          ? `연결된 ${entries.length}개 반에서 남긴 글을 한 번에 모아 보고 책으로 만들어요.`
          : `내가 남긴 ${mineList.length}편을 모아 보고 책으로 만들어요.`}</p>
      </a>
      <a class="card" href="#/student/quizzes">
        <h3>⚡ 퀴즈</h3>
        <p class="small muted" style="margin:0">${active ? '지금 하는 퀴즈가 있어요!' : '실시간 퀴즈에 참여해요.'}</p>
      </a>
    </div>

    <div class="spread" style="margin:24px 0 10px">
      <h2>우리 반 책</h2>
      <span class="small muted"><span id="rb-count">${cur.length}</span>권 · <a href="#/student/catalog">도서 목록 전체 →</a></span>
    </div>
    <p class="small muted" style="margin:-4px 0 10px">${info.started_on
      ? `<b>${fmtDate(info.started_on)} 수업 시작</b> 이후에 함께 읽은 책만 보여요. 책을 누르면 기본 정보를 볼 수 있어요.`
      : '이 반에서 함께 읽은 책이에요. 책을 누르면 기본 정보를 볼 수 있어요.'}</p>
    <div class="spread wrap" style="margin-bottom:10px;gap:8px">
      <div class="chips" id="rb-years"></div>
      <div class="chips" id="rb-view">
        <button type="button" class="chip on" data-rbview="card">🖼 크게 보기</button>
        <button type="button" class="chip" data-rbview="mini">☰ 작게 보기</button>
      </div>
    </div>
    <div class="grid books" id="rb-grid"></div>
    <div id="rb-list" class="hide"></div>
    ${prevBooks.length ? `
    <div class="spread wrap" style="margin:30px 0 10px">
      <h2>이전 반에서 읽은 책 <span id="rb-prev-count">${prevBooks.length}</span>권</h2>
      ${prevNicks.length ? `<span class="small muted">${esc(prevNicks.join(' · '))}</span>` : ''}
    </div>
    <p class="small muted" style="margin:-4px 0 10px">전에 다닌 반에서 함께 읽은 책이에요. 책을 누르면 기본 정보를 볼 수 있어요.</p>
    <div class="grid books" id="rb-prev-grid"></div>
    <div id="rb-prev-list" class="hide"></div>` : ''}`;

  const grid = $('#rb-grid');
  const mini = $('#rb-list');

  /* 📢 우리 반 공지 — 맨 위 1건만 깔끔하게, 그 전 공지는 버튼을 눌러 창에서 */
  if (shownNotices.length) {
    const listEl = $('#sh-notice-list');
    listEl.innerHTML = noticeItemHTML(shownNotices[0]);
    bindNoticeImages(listEl);
    const moreBtn = $('#sh-notice-more');
    if (moreBtn) moreBtn.addEventListener('click', () => openOlderNoticesModal(shownNotices.slice(1), info.class_name));
  }
  const years = Array.from(new Set(cur.map((b) => (b.read_on ? String(b.read_on).slice(0, 4) : '')).filter(Boolean)))
    .sort((a, b) => b.localeCompare(a));
  let year = 'all';
  let view = 'card';

  const bindBooks = (root) => {
    $$('[data-book]', root).forEach((el) => el.addEventListener('click', () => openStudentBook(el.dataset.book)));
  };

  /* 책 카드 — 이전 반 책(isPrev)에는 진행중·예정 배지와 수업 일정을 붙이지 않고 읽은 날짜만 보여 줍니다 (v133) */
  const bookCardHTML = (b, isPrev) => `
      <button type="button" class="bookcard" data-book="${b.book_id || b.id}">
        <div class="cover">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : `<span class="ph">${esc(b.title)}</span>`}</div>
        <div class="meta"><span class="t">${esc(b.title)}</span><span class="a">${esc(b.author || '')}</span>
          <span class="tiny muted">${esc(b.publisher || '')}${b.pages ? ' · ' + b.pages + '쪽' : ''}${b.read_on && (isPrev || !cbSchedDates(b).length) ? ' · ' + fmtDate(b.read_on) : ''}</span>
          ${b.prev && b.class_name ? `<span class="tag cls" title="이전 반에서 함께 읽은 책">이전 반 · ${esc(classNick(b.class_name))}</span>` : ''}
          ${isPrev ? '' : cbSchedHTML(b)}
          ${(b.writing_topic || '').trim() ? `<span class="rb-topic" title="${esc(b.writing_topic)}">✍️ 글쓰기 주제</span>` : ''}</div>
      </button>`;
  const bookMiniHTML = (b, isPrev) => `
      <button type="button" class="mini-book" data-book="${b.book_id || b.id}">
        <span class="th">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : '<span class="ph">📕</span>'}</span>
        <span class="info">
          <span class="t">${esc(b.title)}</span>
          <span class="a">${esc(b.author || '')}${b.publisher ? ' · ' + esc(b.publisher) : ''}</span>
          ${b.prev && b.class_name ? `<span class="tag cls mini" style="align-self:flex-start" title="이전 반에서 함께 읽은 책">이전 반 · ${esc(classNick(b.class_name))}</span>` : ''}
          ${isPrev ? '' : cbSchedHTML(b, { cls: 'mini' })}
          ${(b.writing_topic || '').trim() ? `<span class="rb-topic mini" title="${esc(b.writing_topic)}">✍️ 글쓰기 주제</span>` : ''}
        </span>
        ${b.read_on && (isPrev || !cbSchedDates(b).length) ? `<span class="d">${fmtDate(b.read_on)}</span>` : ''}
      </button>`;

  const drawBooks = () => {
    const shown = year === 'all' ? cur : cur.filter((b) => String(b.read_on || '').slice(0, 4) === year);
    const cnt = $('#rb-count');
    if (cnt) cnt.textContent = shown.length;
    grid.classList.toggle('hide', view === 'mini');
    mini.classList.toggle('hide', view !== 'mini');
    grid.innerHTML = shown.length ? shown.map((b) => bookCardHTML(b, false)).join('')
      : `<div class="card empty" style="grid-column:1/-1"><span class="ico">📚</span>${cur.length ? esc(year) + '년에 읽은 책이 없어요.' : '아직 우리 반이 함께 읽은 책이 없어요.'}</div>`;
    mini.innerHTML = shown.length ? `<div class="books-mini">${shown.map((b) => bookMiniHTML(b, false)).join('')}</div>`
      : `<div class="card empty"><span class="ico">📚</span>${cur.length ? esc(year) + '년에 읽은 책이 없어요.' : '아직 우리 반이 함께 읽은 책이 없어요.'}</div>`;
    /* 이전 반에서 읽은 책 — 연도 칩과 상관없이 아래 섹션에 읽은 날 최신순, 진행중·예정 배지 없이 */
    const pg = $('#rb-prev-grid');
    const pm = $('#rb-prev-list');
    if (pg && pm) {
      pg.classList.toggle('hide', view === 'mini');
      pm.classList.toggle('hide', view !== 'mini');
      pg.innerHTML = prevBooks.map((b) => bookCardHTML(b, true)).join('');
      pm.innerHTML = `<div class="books-mini">${prevBooks.map((b) => bookMiniHTML(b, true)).join('')}</div>`;
      bindBooks(pg);
      bindBooks(pm);
    }
    bindBooks(grid);
    bindBooks(mini);
  };

  const drawYears = () => {
    const box = $('#rb-years');
    if (!box) return;
    if (!years.length) { box.innerHTML = ''; return; }
    box.innerHTML = ['all'].concat(years).map((y) =>
      `<button type="button" class="chip ${year === y ? 'on' : ''}" data-year="${y}">${y === 'all' ? '전체' : y + '년'}</button>`).join('');
    $$('[data-year]', box).forEach((b) => b.addEventListener('click', () => { year = b.dataset.year; drawYears(); drawBooks(); }));
  };

  drawYears(); drawBooks();
  $$('#rb-view [data-rbview]').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.rbview === 'mini' ? 'mini' : 'card';
    $$('#rb-view [data-rbview]').forEach((x) => x.classList.toggle('on', x === b));
    drawBooks();
  }));
}

/* ---------- 학생: 도서 목록 ---------- */
async function viewStudentCatalog(query) {
  renderTopbar('catalog');
  const books = await rpc('student_books', sargs());
  const stages = Array.from(new Set(books.map((b) => b.stage))).filter(Boolean)
    .sort((a, b) => {
      const ia = STAGE_ORDER.indexOf(a), ib = STAGE_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'ko');
    });
  let stage = query.get('stage') || '';
  let q = '';
  let view = 'card';

  $('#view').innerHTML = `
    <h1 style="margin-bottom:4px">도서 목록</h1>
    <p class="small muted" style="margin-bottom:14px">함께 읽는 책 ${books.length}권. 책을 누르면 기본 정보를 볼 수 있어요.</p>
    <div class="card tight" style="margin-bottom:14px">
      <div class="row wrap">
        <div class="searchbox" style="flex:2"><input id="sc-q" placeholder="제목·지은이·출판사로 찾기"></div>
        <span class="small muted" id="sc-count"></span>
      </div>
      <div class="spread" style="margin-top:10px;gap:10px">
        <div class="chips" id="sc-stages">
          <button type="button" class="chip ${stage === '' ? 'on' : ''}" data-stage="">전체</button>
          ${stages.map((s) => `<button type="button" class="chip ${stage === s ? 'on' : ''}" data-stage="${esc(s)}">${esc(s)}</button>`).join('')}
        </div>
        <div class="chips" id="sc-view">
          <button type="button" class="chip on" data-vmode="card">🖼 크게 보기</button>
          <button type="button" class="chip" data-vmode="list">☰ 작게 보기</button>
        </div>
      </div>
    </div>
    <div class="grid books" id="sc-grid"></div>
    <div id="sc-table" class="hide"></div>`;

  const draw = () => {
    const list = books.filter((b) => {
      if (stage && b.stage !== stage) return false;
      if (q) {
        const k = q.toLowerCase();
        if (!((b.title || '').toLowerCase().includes(k) || (b.author || '').toLowerCase().includes(k)
          || (b.publisher || '').toLowerCase().includes(k))) return false;
      }
      return true;
    });
    $('#sc-count').textContent = `${list.length}권`;
    $('#sc-grid').classList.toggle('hide', view === 'list');
    $('#sc-table').classList.toggle('hide', view !== 'list');
    const grid = $('#sc-grid');
    grid.innerHTML = list.map((b) => `
      <button type="button" class="bookcard" data-book="${b.id}">
        <div class="cover">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : `<span class="ph">${esc(b.title)}</span>`}</div>
        <div class="meta"><span class="t">${esc(b.title)}</span><span class="a">${esc(b.author || '')}</span>
          ${b.class_count ? `<span class="tiny muted">우리 반 ${b.class_count}편</span>` : ''}</div>
      </button>`).join('') || `<div class="card empty"><span class="ico">🔍</span>찾는 책이 없어요.</div>`;
    $$('[data-book]', grid).forEach((el) => el.addEventListener('click', () => openStudentBook(el.dataset.book)));
    const tbl = $('#sc-table');
    tbl.innerHTML = bookTableHTML(list, (b) => `
      <tr data-book-open="${b.id}">
        ${bookTableCells(b)}
      </tr>`) || `<div class="card empty"><span class="ico">🔍</span>찾는 책이 없어요.</div>`;
    bindBookTable(tbl);
  };

  $('#sc-q').addEventListener('input', debounce((e) => { q = e.target.value.trim(); draw(); }, 160));
  $$('#sc-stages [data-stage]').forEach((b) => b.addEventListener('click', () => {
    stage = b.dataset.stage;
    $$('#sc-stages [data-stage]').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  }));
  $$('#sc-view [data-vmode]').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.vmode;
    $$('#sc-view [data-vmode]').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  }));
  draw();
}

async function openStudentBook(id) {
  const st = store.student;
  let b = null;
  let mine = [];
  let mineErr = null;
  let classBooks = [];
  try {
    /* 책 정보와 내 질문·글을 같이 받아 옵니다. 내 글을 못 받아도 책 정보는 보여 줍니다. */
    const pack = await Promise.all([
      rpc('student_book', { p_code: st.code, p_book_id: id, p_student_name: st.name }),
      rpc('my_writings', sargs()).catch((e) => { mineErr = e; return []; }),
      /* 반 선생님이 적어 둔 글쓰기 주제 — 내가 속한 반 코드로만 받아 옵니다. */
      rpc('student_class_books', { p_code: st.code, p_student_name: st.name }).catch(() => []),
    ]);
    b = pack[0];
    /* 이전 반에서 쓴 글은 그 글이 있는 반의 코드(_code)로 고쳐야 해서 함께 담아 둡니다 */
    mine = (pack[1] || []).map((w) => Object.assign({}, w, {
      _code: w.class_code || st.code, _name: w.student_name || st.name,
      class_label: (w.class_code && w.class_code !== st.code) ? ('이전 반 · ' + classNick(w.class_name || '')) : '',
    }));
    classBooks = pack[2] || [];
  } catch (e) { toast(e.message, 'err'); return; }
  if (!b) { toast('책을 찾을 수 없어요.', 'err'); return; }

  /* 이 책에 대한 우리 반 글쓰기 주제 (없으면 아무것도 안 보여 줌).
     이전 반에서 읽은 책(prev:true)이면 '이전 반 · ○○' 이름표를 붙이고 진행중·예정 배지는 빼고 보여 줍니다 (v133) */
  const classBookHit = classBooks.find((x) => String(x.book_id || '') === String(b.id)
    || (!x.book_id && String(x.title || '') === String(b.title || '')));
  const hitPrev = !!(classBookHit && classBookHit.prev);
  const hitNick = hitPrev ? classNick((classBookHit && classBookHit.class_name) || '') : '';
  const hitLabel = hitPrev ? `이전 반${hitNick ? ' · ' + esc(hitNick) : ''} ` : '';
  const classTopic = classBookHit ? String(classBookHit.writing_topic || '').trim() : '';
  const classSched = classBookHit ? cbSchedHTML(classBookHit, { full: true, noBadge: hitPrev }) : '';

  /* 이 책에 내가 남긴 질문·글 — 책 id가 같거나, 책 id 없이 제목만 같은 옛 글도 함께 봅니다. */
  const rows = mine
    .filter((w) => w.book_id === b.id || (!w.book_id && w.book_title === b.title))
    .sort((x, y) => cmpDateText(dateSortValue(x), dateSortValue(y), 'desc')
      || String(y.created_at || '').localeCompare(String(x.created_at || '')));
  const kc = kindCounts(rows);
  const longText = (t) => String(t || '').replace(/\s/g, '').length > 180
    || String(t || '').split('\n').length > 5;

  const itemHTML = (w) => {
    const v = Number(w.version) || 1;
    const d = dateKeyOf(w);
    const long = longText(w.content);
    return `
      <li class="witem">
        <div class="wmeta">
          ${kindBadgeHTML(w)}
          ${w.class_label ? `<span class="tag cls" title="이전 반에서 쓴 글">${esc(w.class_label)}</span>` : ''}
          ${w.kind === '글쓰기' ? `<span class="tag ver">${verLabel(w.version)}</span>` : ''}
          ${d ? `<span>${fmtDate(d)}</span>` : '<span class="tiny muted">날짜 미상</span>'}
          ${w.kind !== '글쓰기' && w.page ? `<span>· ${esc(w.page)}</span>` : ''}
          <span class="wacts"><button type="button" class="btn sm ghost" data-editw="${w.id}">${w.kind === '글쓰기' ? `✏️ 고쳐서 ${v + 1}차 쓰기` : '✏️ 고치기'}</button></span>
        </div>
        ${w.kind === '글쓰기' && w.topic ? `<div class="wtopic">${esc(w.topic)}</div>` : (w.kind === '글쓰기' && classTopic ? `<div class="wtopic tiny muted">✍️ 선생님 주제</div>` : '')}
        <div class="wbody" data-body="${w.id}"${long ? ' style="max-height:9.5em;overflow:hidden"' : ''}>${nl2br(w.content)}</div>
        ${writingPhotosHTML(w)}
        <div class="row" style="justify-content:space-between;align-items:center;gap:8px">
          ${long ? `<button type="button" class="linkbtn small" data-more="${w.id}">더 보기</button>` : '<span></span>'}
          <span class="charcount" style="margin:0">${charCountText(w.content)}</span>
        </div>
        ${commentBlockHTML(w, {})}
      </li>`;
  };

  modal(`
    <div class="row" style="gap:16px;align-items:flex-start">
      <div class="bg-cover" style="width:92px;height:128px;border-radius:10px;flex:none">
        ${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="">` : `<span class="ph" style="font-size:22px">📕</span>`}
      </div>
      <div style="flex:1;min-width:0">
        ${b.stage ? `<span class="tag">${esc(b.stage)}</span>` : ''}
        <h2 style="margin:6px 0 2px;font-size:22px">${esc(b.title)}</h2>
        <div class="small muted">${esc(b.author || '지은이 미상')}${b.publisher ? ' · ' + esc(b.publisher) : ''}</div>
      </div>
    </div>
    ${classTopic ? `<div class="card flat" style="margin-top:14px;background:#FFFAEF;border:1px solid var(--gold-2)">
      <div class="tiny muted">✍️ ${hitPrev ? hitLabel + '글쓰기 주제' : '선생님 글쓰기 주제'}</div>
      <div style="white-space:pre-wrap;margin-top:2px;line-height:1.75">${esc(classTopic)}</div>
    </div>` : ''}
    ${classSched ? `<div class="card flat cb-detail-sched">
      <div class="tiny muted">📅 ${hitPrev ? hitLabel + '수업 일정' : '우리 반 수업 일정'}</div>
      ${classSched}
    </div>` : ''}
    <hr>
    <div class="row wrap" style="gap:22px">
      <div><div class="tiny muted">분야</div><b>${esc(b.genre || '-')}</b></div>
      <div><div class="tiny muted">쪽수</div><b>${b.pages ? b.pages + '쪽' : '-'}</b></div>
      <div><div class="tiny muted">우리 반</div><b>${b.class_readers || 0}명 · ${b.class_count || 0}편</b></div>
    </div>
    <hr>
    <div class="spread wrap" style="gap:8px;margin-bottom:6px">
      <h3 style="margin:0">내가 쓴 질문 · 글쓰기 <span class="tag gold" style="margin-left:4px">${rows.length}편</span></h3>
      ${rows.length ? `<span class="tiny muted">질문 ${kc.q} · 글쓰기 ${kc.w}${kc.t ? ` · 💡 생각 ${kc.t}` : ''}</span>` : ''}
    </div>
    ${mineErr ? '<p class="tiny muted" style="margin:0">내 글을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>' : ''}
    ${rows.length ? `
      <p class="tiny muted" style="margin:0 0 2px">고쳐서 저장하면 차수가 올라가요 (초안 → 1차 수정 → 2차 수정).</p>
      <ol class="witems" id="sbm-list">${rows.map(itemHTML).join('')}</ol>`
      : '<p class="small muted" style="margin:12px 0 4px">🕊️ 아직 이 책에 남긴 질문·글이 없어요. 아래 버튼으로 첫 질문이나 글쓰기를 남겨 볼까요?</p>'}
    <div class="row wrap" style="justify-content:space-between;margin-top:18px;gap:8px">
      <button class="btn ghost" data-close>닫기</button>
      <a class="btn primary" href="#/student/write?book=${b.id}" data-close>+ 새 질문 · 글쓰기 추가</a>
    </div>`, {
    onMount(wrap, close) {
      $$('[data-editw]', wrap).forEach((btn) => btn.addEventListener('click', () => {
        const w = rows.find((x) => String(x.id) === btn.dataset.editw);
        if (!w) return;
        close();
        openEditWriting(w);
      }));
      $$('[data-more]', wrap).forEach((btn) => btn.addEventListener('click', () => {
        const body = wrap.querySelector(`[data-body="${btn.dataset.more}"]`);
        if (!body) return;
        const opened = btn.dataset.open === '1';
        body.style.maxHeight = opened ? '9.5em' : 'none';
        body.style.overflow = opened ? 'hidden' : 'visible';
        btn.dataset.open = opened ? '' : '1';
        btn.textContent = opened ? '더 보기' : '접기';
      }));
    }
  });
}

/* ---------- 학생: 내 글 고치기 ---------- */
async function openEditWriting(w) {
  if (!w) return;
  /* 여러 반을 연결해 쓰면, 고칠 글은 그 글이 있는 반의 코드·이름으로 고칩니다. */
  const wcode = w._code || (store.student && store.student.code);
  const wname = w._name || (store.student && store.student.name);
  let books = [];
  try { books = await rpc('student_books', { p_code: wcode, p_name: wname }); } catch (e) { books = []; }
  const sorted = books.slice().sort((a, b) => (b.class_count || 0) - (a.class_count || 0) || a.title.localeCompare(b.title, 'ko'));
  const when = w.session_date ? String(w.session_date).slice(0, 10) : '';
  modal(`
    <h2 style="margin-bottom:4px">내 글 고치기</h2>
    <p class="small muted">내가 쓴 질문·글만 고칠 수 있어요.</p>
    ${w.teacher_comment ? `<div class="tcom" style="margin-bottom:12px">
      <div class="tcom-head"><b>선생님 코멘트</b>${w.commented_at ? `<span class="tiny muted">${fmtDate(w.commented_at)}</span>` : ''}</div>
      <div class="tcom-body">${nl2br(w.teacher_comment)}</div></div>` : ''}
    <label class="field"><span>책</span>
      <select id="e-book">
        <option value="">그대로 두기 (${esc(w.book_title || '책 없음')})</option>
        ${sorted.map((b) => `<option value="${b.id}" ${b.id === w.book_id ? 'selected' : ''}>${esc(b.title)}</option>`).join('')}
      </select>
    </label>
    <div class="formline">
      <label class="field"><span>종류</span>
        <select id="e-kind"><option ${w.kind === '질문' ? 'selected' : ''}>질문</option><option ${w.kind === '글쓰기' ? 'selected' : ''}>글쓰기</option><option ${w.kind === '생각' ? 'selected' : ''}>생각</option></select>
      </label>
      <label class="field"><span>날짜</span><input type="date" id="e-date" value="${esc(when)}"></label>
      <label class="field" id="e-page-wrap"><span>쪽수 <b style="color:var(--rose)">*</b></span><input id="e-page" value="${esc(w.page || '')}" inputmode="numeric" placeholder="예: 48"></label>
    </div>
    <label class="field" id="e-topic-wrap"><span>글쓰기 주제 <span class="tiny muted">(선택)</span></span><input id="e-topic" value="${esc(w.topic || '')}" placeholder="선생님 주제와 다를 때만 적어 주세요"><span class="tiny muted" style="margin:2px 0 0">비워 두면 주제 없이 저장돼요.</span></label>
    <p class="tiny muted" id="e-ver" style="margin:-4px 0 10px"></p>
    <div class="field"><div class="field-head"><span>내용</span>
      <button type="button" class="fs-open" id="e-fs">⛶ 전체화면</button></div>
      <textarea id="e-content" class="write-content">${esc(w.content || '')}</textarea>
      <div class="charcount" data-cc></div></div>
    ${writingPhotoBoxHTML()}
    <div class="row" style="justify-content:flex-end">
      <button class="btn ghost" data-close>취소</button>
      <button class="btn primary" id="e-save">저장</button>
    </div>`, {
    sheetClass: 'sheet-write',
    onMount(wrap, close) {
      const kindSel = $('#e-kind', wrap);
      const pageWrap = $('#e-page-wrap', wrap);
      const topicWrap = $('#e-topic-wrap', wrap);
      const verNote = $('#e-ver', wrap);
      const pageLab = $('#e-page-wrap > span', wrap);
      const syncKind = () => {
        const k = kindSel.value;
        /* 쪽수는 질문이면 꼭, 생각이면 골라서 / 주제는 글쓰기에만 */
        pageWrap.classList.toggle('hide', k === '글쓰기');
        topicWrap.classList.toggle('hide', k !== '글쓰기');
        if (pageLab) {
          pageLab.innerHTML = k === '질문'
            ? '쪽수 <b style="color:var(--rose)">*</b>'
            : '쪽수 <span class="tiny muted">(선택)</span>';
        }
        if (k === '생각') {
          verNote.innerHTML = '💡 생각은 읽다가 떠오른 메모예요. 차수·선생님 코멘트 없이 저장돼요.';
        } else if (k === '글쓰기') {
          const v = Number(w.version) || 1;
          verNote.innerHTML = (w.kind === '글쓰기')
            ? `지금 <b>${verLabel(v)}</b> · 내용이나 주제를 바꿔 저장하면 <b>${verLabel(v + 1)}</b>이 돼요. 선생님께서 수정본 번호를 보실 수 있어요.`
            : `질문을 글쓰기로 바꾸면 오늘의 글쓰기로 들어가 초안이 돼요.`;
        } else {
          verNote.textContent = '오늘의 질문에는 선생님 코멘트가 달리지 않아요.';
        }
      };
      kindSel.addEventListener('change', syncKind);
      syncKind();

      /* 내용 칸 — 쓴 만큼 늘어나고, ⛶ 로 화면 전체에 띄워 쓸 수 있어요. */
      const contentTa = $('#e-content', wrap);
      growTextarea(contentTa, Math.round((window.innerHeight || 800) * 0.5));
      bindCharCount(contentTa, $('[data-cc]', wrap));
      const editWp = $('[data-wpbox]', wrap);
      initWritingPhotoBox(editWp, {
        getTextarea: () => contentTa, initialUrls: w.photo_urls || [],
        getAuth: () => ({ code: wcode, name: wname }),
      });
      const classScopeForEdit = async () => {
        try {
          const inf = await rpc('student_join', { p_code: wcode, p_name: wname });
          if (inf && inf.class_id) return inf.class_id;
        } catch (e) { /* 코드로 대신 */ }
        return wcode;
      };
      $('#e-fs', wrap).addEventListener('click', () => {
        const bkSel = $('#e-book', wrap);
        const bk = bkSel.value ? sorted.find((b) => String(b.id) === bkSel.value) : null;
        const bkTitle = bk ? bk.title : (w.book_title || '');
        const kind = kindSel.value;
        const topic = $('#e-topic', wrap).value.trim();
        const page = $('#e-page', wrap).value.trim();
        openFullscreenWriter(contentTa, {
          title: bkTitle ? `《${bkTitle}》` : '내 글 고치기',
          sub: [kind === '생각' ? '💡 생각' : kind,
            kind === '질문' ? (page ? `${page}쪽` : '쪽수 없음')
              : (kind === '생각' ? (page ? `${page}쪽 메모` : '생각 메모') : (topic || '글쓰기')),
            $('#e-date', wrap).value ? fmtLong($('#e-date', wrap).value) : ''].filter(Boolean).join(' · '),
        });
      });

      $('#e-save', wrap).addEventListener('click', async () => {
        const kind = kindSel.value;
        const content = $('#e-content', wrap).value.trim();
        const page = $('#e-page', wrap).value.trim();
        const topic = $('#e-topic', wrap).value.trim();
        if (editWp && editWp._hasPendingChoice && editWp._hasPendingChoice()) {
          toast('고른 사진을 어떻게 할지 골라 주세요 — 📷 사진 그대로 올리기 / ✨ 글씨로 변환해서 넣기', 'err');
          return;
        }
        const photoCount = editWp && editWp._photoCount ? editWp._photoCount() : 0;
        if (kind === '질문' && !page) { toast('쪽수를 넣어 주세요.', 'err'); $('#e-page', wrap).focus(); return; }
        if (!content && !photoCount) { toast('내용을 적거나 사진을 붙여 주세요.', 'err'); return; }
        const btn = $('#e-save', wrap);
        busy(btn, true);
        try {
          const urls = editWp && editWp._serialize ? await editWp._serialize(await classScopeForEdit()) : [];
          const r = await rpc('writing_update', {
            p_code: wcode, p_name: wname,
            p_writing_id: w.id,
            p_kind: kind,
            p_content: content,
            p_page: kind === '글쓰기' ? '' : (page ? (/^\d+$/.test(page) ? `${page}쪽` : page) : ''),
            p_session_date: $('#e-date', wrap).value || null,
            p_book_id: $('#e-book', wrap).value || null,
            p_book_title: '',
            p_topic: kind === '글쓰기' ? topic : '',
            p_photo_urls: urls,
          });
          close();
          toast(kind === '글쓰기' && r && r.version > 1 ? `${verLabel(r.version)}으로 저장했어요` : (kind === '생각' ? '💡 생각을 고쳤어요' : '고쳤어요'));
          render();
        } catch (e) { toast(e.message, 'err'); busy(btn, false); }
      });
    }
  });
}

/* ---------- 학생: 퀴즈 ---------- */
async function viewStudentQuizzes() {
  renderTopbar('quizzes');
  const list = await rpc('student_quiz_list', { p_code: store.student.code });
  const active = list.filter((s) => s.status !== 'ended');
  const past = list.filter((s) => s.status === 'ended');
  const badge = (st) => st === 'running' ? '<span class="tag gold">진행 중</span>'
    : st === 'waiting' ? '<span class="tag navy">시작 전</span>' : '<span class="tag">끝남</span>';
  const card = (s) => `
    <a class="card" href="#/student/quiz/${s.id}" style="display:block">
      <div class="spread">
        <div style="min-width:0">
          <div class="row" style="gap:8px">${badge(s.status)}<b>${esc(s.title)}</b></div>
          <div class="small muted" style="margin-top:4px">문제 ${s.question_count}개 · ${s.players}명 참여 · ${fmtDate(s.created_at)}</div>
        </div>
        <span class="btn sm ${s.status === 'ended' ? '' : 'primary'}">${s.status === 'ended' ? '결과 보기' : '참여하기'} →</span>
      </div>
    </a>`;
  $('#view').innerHTML = `
    <h1 style="margin-bottom:4px">퀴즈</h1>
    <p class="small muted" style="margin-bottom:16px">선생님이 여는 실시간 퀴즈예요. 지금 하는 퀴즈를 누르면 바로 들어가요.</p>
    ${active.length ? `<h3 style="margin:4px 0 10px">지금 · 다음 퀴즈</h3><div class="stack">${active.map(card).join('')}</div>` : ''}
    ${past.length ? `<h3 style="margin:22px 0 10px">지난 퀴즈</h3><div class="stack">${past.map(card).join('')}</div>` : ''}
    ${list.length ? '' : `<div class="card empty"><span class="ico">⚡</span>아직 퀴즈가 없어요.</div>`}`;
}

/* ---------- 학생: 내 문집 ---------- */
async function viewStudentAnthology(query) {
  renderTopbar('anthology');
  const st = store.student;
  // 반 배지·필터에 쓰는 반 이름을 서버 기준 최신으로 맞춘 뒤 그립니다
  await refreshClassNames();
  const entries = studentEntries();
  const multi = entries.length > 1;
  let scope = (query && query.get('cls')) || 'all';
  if (scope !== 'all' && !entries.some((e) => e.code === scope)) scope = 'all';

  // 연결된 반마다 내 질문·글을 받아 한 목록으로 합칩니다. (어느 반 글인지 표시)
  const packs = await Promise.all(entries.map(async (e) => {
    try {
      const items = await rpc('my_writings', { p_code: e.code, p_name: e.name });
      return { entry: e, items: items || [] };
    } catch (err) {
      return { entry: e, items: [], err };
    }
  }));
  /* 반을 옮겨 온 학생은 my_writings 가 이전 반 글까지 함께 돌려줍니다.
     연결된 반이 여럿이면 같은 글이 여러 번 올 수 있으니 id 로 한 번만 담고,
     글마다 '실제로 있는 반(class_code)'을 _code · _scope 에 둡니다 —
     고치기·지우기와 '○○만' 고르기가 그 글이 있는 반 기준으로 맞습니다. */
  const merged = [];
  const seenIds = new Set();
  packs.forEach((p) => {
    p.items.forEach((w) => {
      const wid = String(w.id || '');
      if (wid && seenIds.has(wid)) return;
      if (wid) seenIds.add(wid);
      merged.push(Object.assign({}, w, {
        _code: w.class_code || p.entry.code,
        _name: w.student_name || p.entry.name,
        _scope: w.class_code || p.entry.code,
        class_label: w.class_name ? classNick(w.class_name) : p.entry.nick,
      }));
    });
  });
  const failed = packs.filter((p) => p.err).map((p) => p.entry.nick);

  /* 반 책의 '읽은 날짜'(read_on) — 예전에 가져온 글은 수업날짜(session_date)가 비어 있어
     최신순이 책 제목 순서로 흐트러집니다. 그 책을 반에서 읽은 날짜를 수업날짜로
     대신 쓰고, 문집 '함께 읽은 책'도 이 날짜 차례로 진열합니다. */
  const classBooksByCode = new Map();
  await Promise.all(entries.map(async (e) => {
    try {
      const cb = await rpc('student_class_books', { p_code: e.code, p_student_name: e.name });
      classBooksByCode.set(e.code, cb || []);
    } catch (err) { classBooksByCode.set(e.code, []); }
  }));
  const readOnOf = (code, bookId, title) => {
    const t = goyNormTitle(title);
    const hit = (classBooksByCode.get(code) || []).find((b) =>
      (bookId && String(b.book_id) === String(bookId)) || (t && goyNormTitle(b.title) === t));
    return hit && hit.read_on ? String(hit.read_on).slice(0, 10) : '';
  };
  merged.forEach((w) => { if (!w.read_on) w.read_on = readOnOf(w._code, w.book_id, w.book_title); });

  const list = scope === 'all' ? merged : merged.filter((w) => w._scope === scope);
  /* 어느 반 글인지 이름표 — 반이 여럿에 걸쳐 있거나(이전 반 글 포함) 지금 반 글이 아니면 붙입니다 */
  const listClasses = Array.from(new Set(list.map((w) => String(w._scope || '')))).filter(Boolean);
  const showClassBadge = scope === 'all'
    && (listClasses.length > 1 || list.some((w) => w._scope && w._scope !== st.code));
  const scopeEntry = entries.find((e) => e.code === scope);
  const scopeNick = scopeEntry ? scopeEntry.nick : '전체 반';

  $('#view').innerHTML = `
    <h1 style="margin-bottom:4px">내 문집</h1>
    <p class="small muted" style="margin-bottom:14px">${esc(st.name)} 님이 남긴 질문과 글만 모았어요. 다른 친구의 글은 보이지 않아요.</p>

    ${multi ? `<div class="chips" id="sa-scope" style="margin-bottom:12px">
      <button type="button" class="chip ${scope === 'all' ? 'on' : ''}" data-sascope="all">📚 전체 반 모아보기</button>
      ${entries.map((e) => `<button type="button" class="chip ${scope === e.code ? 'on' : ''}" data-sascope="${esc(e.code)}">${esc(e.nick)}만</button>`).join('')}
    </div>` : ''}

    <div class="card tight" style="margin-bottom:14px">
      <div class="spread">
        <div>
          <b>내 질문·글 ${list.length}편</b>
          <span class="small muted">· 책 ${groupByBook(list).length}권${multi ? ` · ${esc(scope === 'all' ? `연결된 반 ${entries.length}개` : scopeNick + ' 반')}` : ''}</span>
        </div>
        <a class="btn sm" href="#/student/write">+ 질문·글쓰기</a>
      </div>
      ${failed.length ? `<p class="tiny muted" style="margin:8px 0 0">${esc(failed.join(' · '))} 반 글을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</p>` : ''}
    </div>

    <div class="spread wrap" style="margin-bottom:10px;gap:8px">
      <div class="chips" id="sa-years"></div>
      <div class="chips" id="sa-sort">
        <button type="button" class="chip on" data-sasort="desc">↓ 최신순</button>
        <button type="button" class="chip" data-sasort="asc">↑ 수업순</button>
      </div>
    </div>
    <div class="stack" id="sa-list"></div>

    <div class="card" style="margin-top:20px">
      <h3 style="margin-bottom:8px">책으로 만들기</h3>
      <p class="tiny muted" style="margin:-2px 0 10px">${multi
        ? (scope === 'all' ? '지금은 연결된 모든 반의 글을 한 문집으로 묶습니다.' : `${esc(scopeNick)} 반 글만 묶습니다.`)
        : ''} 💡 생각 메모는 수업 글이 아니라서 문집에 넣지 않아요.</p>
      <div class="formline">
        <label class="field"><span>시작일 (선택)</span><input type="date" id="sa-from"></label>
        <label class="field"><span>끝일 (선택)</span><input type="date" id="sa-to"></label>
      </div>
      <label class="field"><span>문집 제목</span><input id="sa-title" placeholder="2026년 북클럽 문집"></label>
      <div class="row wrap" style="margin-top:6px">
        <button class="btn primary" id="sa-preview">미리보기</button>
        <button class="btn" id="sa-print">🖨️ 인쇄용 PDF</button>
        <button class="btn gold" id="sa-epub">📗 이북(EPUB) 내려받기</button>
      </div>
      <p class="tiny muted" style="margin-top:10px">인쇄용 PDF는 인쇄 창에서 “PDF로 저장”을 고르면 됩니다. (A5 책 크기)</p>
    </div>
    <div id="sa-preview-box" style="margin-top:18px"></div>`;

  const expanded = new Set();  // 기본은 접힘
  const years = Array.from(new Set(list.map((w) => String(dateSortValue(w)).slice(0, 4)).filter((y) => /^\d{4}$/.test(y))))
    .sort((a, b) => b.localeCompare(a));
  let year = 'all';

  const drawYears = () => {
    const box = $('#sa-years');
    if (!box) return;
    if (!years.length) { box.innerHTML = ''; return; }
    box.innerHTML = ['all'].concat(years).map((y) =>
      `<button type="button" class="chip ${year === y ? 'on' : ''}" data-sayear="${y}">${y === 'all' ? '전체' : y + '년'}</button>`).join('');
    $$('[data-sayear]', box).forEach((b) => b.addEventListener('click', () => {
      year = b.dataset.sayear;
      drawYears(); drawList();
    }));
  };

  const drawList = () => {
    const root = $('#sa-list');
    const shown = year === 'all' ? list : list.filter((w) => String(dateSortValue(w)).slice(0, 4) === year);
    const myBooks = groupByBook(shown);
    $$('[data-sasort]').forEach((b) => b.classList.toggle('on', b.dataset.sasort === dateSortDir));
    if (!shown.length) {
      root.innerHTML = `<div class="card empty"><span class="ico">🕊️</span>${list.length ? esc(year) + '년에 남긴 질문·글이 없어요.' : '아직 남긴 질문·글이 없어요. 첫 글을 남겨 볼까요?'}</div>`;
      return;
    }
    root.innerHTML = myBooks.map((b, bi) => bookGroupHTML(b, bi, !expanded.has(b.key), {
      deletable: true, onlyMine: true, editable: true, showClass: showClassBadge,
    })).join('');
    $$('[data-bk]', root).forEach((btn) => btn.addEventListener('click', () => {
      const key = myBooks[Number(btn.dataset.bk)].key;
      if (expanded.has(key)) expanded.delete(key); else expanded.add(key);
      drawList();
    }));
    $$('[data-edit]', root).forEach((b) => b.addEventListener('click', () => {
      openEditWriting(list.find((w) => w.id === b.dataset.edit));
    }));
    $$('[data-del]', root).forEach((b) => b.addEventListener('click', async () => {
      const w = list.find((x) => x.id === b.dataset.del);
      if (!(await modalConfirm('내 글을 지울까요?', '', '지우기', true))) return;
      try {
        await rpc('student_delete', {
          p_code: (w && w._code) || st.code, p_name: (w && w._name) || st.name,
          p_writing_id: b.dataset.del,
        });
        toast('지웠어요'); render();
      } catch (e) { toast(e.message, 'err'); }
    }));
  };
  $$('[data-sasort]').forEach((b) => b.addEventListener('click', () => {
    dateSortDir = b.dataset.sasort === 'asc' ? 'asc' : 'desc';
    drawList();
  }));
  $$('[data-sascope]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.sascope === scope) return;
    const target = '#/student/anthology' + (b.dataset.sascope === 'all' ? '' : '?cls=' + encodeURIComponent(b.dataset.sascope));
    if (location.hash === target) render(); else location.hash = target;
  }));
  drawYears(); drawList();

  const load = async () => {
    const from = $('#sa-from').value || null;
    const to = $('#sa-to').value || null;
    const title = $('#sa-title').value.trim() || `${st.name}의 문집`;
    const chosen = scope === 'all' ? entries : entries.filter((e) => e.code === scope);
    /* 이 기간에 읽은 책 — 문집 책장과 '함께 읽은 책' 순서를 읽은 날짜로 맞추는 데 씁니다. */
    const inRange = (code) => (classBooksByCode.get(code) || []).filter((b) => {
      const d = String(b.read_on || '').slice(0, 10);
      if (!d) return true;
      return (!from || d >= from) && (!to || d <= to);
    });
    const booksFor = (codes) => {
      const seen = new Set();
      const out = [];
      codes.forEach((code) => inRange(code).forEach((b) => {
        const t = String(b.title || '').trim();
        if (!t) return;
        const k = goyNormTitle(t) || t;
        if (seen.has(k)) return;
        seen.add(k); out.push(b);
      }));
      return out;
    };
    if (chosen.length === 1) {
      const data = await rpc('student_anthology', {
        p_code: chosen[0].code, p_name: chosen[0].name, p_from: from, p_to: to,
      });
      /* 💡 생각 메모는 문집에 넣지 않습니다 */
      data.entries = (data.entries || []).filter((e) => String(e.kind || '') !== '생각');
      /* '○○만' 골랐을 때는 그 반 글만 — 서버는 반을 옮겨 온 학생의 이전 반 글까지 함께 돌려줍니다 */
      if (scope !== 'all') {
        data.entries = data.entries.filter((e) => (e.class_code || chosen[0].code) === scope);
      }
      data.count = data.entries.length;
      data.title = title;
      data.classBooks = booksFor([chosen[0].code]);
      return data;
    }
    // 여러 반: 반마다 받아 한 문집으로 합칩니다.
    const datas = await Promise.all(chosen.map((e) => rpc('student_anthology', {
      p_code: e.code, p_name: e.name, p_from: from, p_to: to,
    })));
    const all = [];
    const seenE = new Set();
    datas.forEach((d) => (d.entries || []).forEach((e) => {
      if (String(e.kind || '') === '생각') return;
      const k = String(e.id || '');
      if (k && seenE.has(k)) return;     /* 반마다 같은 글을 함께 돌려주면 한 번만 (이전 반 글 포함) */
      if (k) seenE.add(k);
      all.push(e);
    }));
    all.sort((a, b) => String(a.book_title || '').localeCompare(String(b.book_title || ''), 'ko')
      || String(a.d || '').localeCompare(String(b.d || '')));
    const teachers = Array.from(new Set(datas.map((d) => d.teacher).filter(Boolean)));
    return {
      title,
      class: { id: '', name: chosen.map((e) => e.nick).join(' · '), description: '', schedule: '' },
      teacher: teachers.join(' · '),
      from, to,
      count: all.length,
      students: [],
      entries: all,
      classBooks: booksFor(chosen.map((e) => e.code)),
    };
  };

  $('#sa-preview').addEventListener('click', async () => {
    try {
      const data = await load();
      if (!data.entries.length) { toast('아직 남긴 글이 없어요.', 'err'); return; }
      $('#sa-preview-box').innerHTML = previewHtml(data);
    } catch (e) { toast(e.message, 'err'); }
  });
  $('#sa-print').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true);
    try {
      const data = await load();
      if (!data.entries.length) { toast('조건에 맞는 글이 없어요.', 'err'); busy(btn, false); return; }
      renderPrint(data);
      await waitForImages($('#print-area'));
      window.print();
    } catch (err) { toast(err.message, 'err'); }
    busy(btn, false);
  });
  $('#sa-epub').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true);
    try {
      const data = await load();
      if (!data.entries.length) { toast('조건에 맞는 글이 없어요.', 'err'); busy(btn, false); return; }
      const blob = await buildEpub(data);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(data.title || '문집').replace(/[\\/:*?"<>|]/g, '_')}.epub`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('이북 파일을 만들었어요');
    } catch (err) { console.error(err); toast('이북을 만드는 중 문제가 생겼어요: ' + err.message, 'err'); }
    busy(btn, false);
  });
}

async function viewStudentWrite(query) {
  renderTopbar('home');
  const st = store.student;
  const [books, cbRows, , sInfo] = await Promise.all([
    rpc('student_books', sargs()),
    /* 내 반 선생님이 적어 둔 글쓰기 주제 — 내 반 코드로만 받아 옵니다. */
    rpc('student_class_books', { p_code: st.code, p_student_name: st.name }).catch(() => []),
    refreshClassNames(),
    /* 사진을 올릴 반 id (materials 버킷 writings/{반 id}/ 경로) */
    rpc('student_join', { p_code: st.code, p_name: st.name }).catch(() => null),
  ]);
  const className = (sInfo && sInfo.class_id) || st.code;
  /* 책 id → 우리 반 글쓰기 주제 */
  const classTopicOf = {};
  (cbRows || []).forEach((cb) => {
    const k = String(cb.book_id || '');
    const t = String(cb.writing_topic || '').trim();
    if (k && t) classTopicOf[k] = t;
  });
  const withWritings = books.filter((b) => b.class_count > 0).slice(0, 12);
  let picked = null;
  let mode = '질문';

  $('#view').innerHTML = `
    <a href="#/student" class="small muted">← 우리 반</a>
    <h1 style="margin:8px 0 4px">질문 · 글쓰기 · 생각</h1>
    <p class="small muted" style="margin-bottom:16px">책을 고르고 <b>질문 · 글쓰기 · 💡 생각</b>을 남겨요.</p>
    ${studentEntries().length > 1 ? `<p class="small" style="margin:-8px 0 16px"><span class="tag cls">${esc(classNick(st.info && st.info.class_name))}</span> 반에 남겨요. 다른 반에 쓰려면 맨 위 <b>내 반</b>에서 바꿔 주세요.</p>` : ''}
    <form class="card" id="w-form">
      <div id="b-chosen" class="hide" style="margin-bottom:16px"></div>
      <div id="b-chooser">
        <label class="field"><span>어떤 책을 읽었나요?</span>
          <div class="searchbox"><input id="b-search" placeholder="책 제목으로 찾기 (예: 앨리스)"></div>
        </label>
        <div id="b-pick" class="grid books" style="grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px;max-height:280px;overflow:auto;margin-bottom:14px"></div>
      </div>

      <div class="chips" id="mode-tabs" style="margin-bottom:8px">
        <button type="button" class="chip on" data-mode="질문">오늘의 질문</button>
        <button type="button" class="chip" data-mode="글쓰기">오늘의 글쓰기</button>
        <button type="button" class="chip" data-mode="생각">💡 생각 남기기</button>
      </div>
      <p class="tiny muted" id="mode-hint" style="margin:0 0 12px">궁금한 것을 ‘왜 ~일까요?’처럼 질문으로 적어요. 달력에서 날짜를 고르고 쪽수를 꼭 넣어 주세요.</p>

      <div id="entries-q"></div>
      <div id="entries-w" class="hide"></div>
      <div id="entries-p" class="hide"></div>
      <button type="button" class="btn sm" id="add-entry" style="margin-bottom:14px">+ 질문 하나 더 쓰기</button>
      <button class="btn primary wide" type="submit" id="w-submit">오늘의 질문 남기기</button>
    </form>`;

  const boxFor = (m) => (m === '질문' ? $('#entries-q') : (m === '생각' ? $('#entries-p') : $('#entries-w')));
  const modeOfBox = (box) => (box.id === 'entries-q' ? '질문' : (box.id === 'entries-p' ? '생각' : '글쓰기'));
  const MODE_LABEL = { '질문': '오늘의 질문', '글쓰기': '오늘의 글쓰기', '생각': '💡 생각' };
  const ENTRY_HINT = {
    '질문': '날짜와 쪽수를 넣어 주세요',
    '글쓰기': '날짜를 넣고, 주제는 다를 때만 적어 주세요',
    '생각': '날짜만 넣으면 돼요 · 쪽수는 있어도 없어도 괜찮아요',
  };
  const ENTRY_PLACE = {
    '질문': '예: 왜 주인공은 그렇게 했을까요?',
    '글쓰기': '오늘 읽은 부분에서 든 생각을 적어 주세요.',
    '생각': '책을 읽다가 떠오른 것, 수업에 쓸 아이디어, 궁금한 낱말… 자유롭게 메모하세요.',
  };

  const entryHTML = (m) => `
    <div class="entry-block" data-entry>
      <div class="eh"><b class="en">1번째</b><span class="tiny muted">${ENTRY_HINT[m] || ''}</span></div>
      <div class="formline">
        <label class="field"><span>날짜</span><input type="date" data-f="date" value="${todayISO()}"></label>
        ${m === '질문'
          ? `<label class="field"><span>쪽수 <b style="color:var(--rose)">*</b></span><input data-f="page" inputmode="numeric" placeholder="예: 48"></label>`
          : (m === '생각'
            ? `<label class="field"><span>쪽수 <span class="tiny muted">(선택)</span></span><input data-f="page" inputmode="numeric" placeholder="예: 48 (비워도 돼요)"></label>`
            : `<label class="field" style="flex:2"><span>글쓰기 주제 <span class="tiny muted">(선택)</span></span><input data-f="topic" placeholder="선생님 주제와 다를 때만 적어 주세요"><span class="tiny muted" style="margin:2px 0 0">비워 두면 선생님 주제로 쓴 글이 돼요.</span></label>`)}
      </div>
      <div class="field" style="margin-bottom:6px"><div class="field-head"><span>내용</span>
        <button type="button" class="fs-open" data-fs>⛶ 전체화면</button></div>
        <textarea data-f="content" placeholder="${ENTRY_PLACE[m] || ''}"></textarea>
        <div class="charcount" data-cc></div>
      </div>
      ${writingPhotoBoxHTML()}
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn sm ghost" data-rm-entry style="color:var(--rose)">이 칸 빼기</button></div>
    </div>`;

  const renumber = (box) => {
    const items = $$('[data-entry]', box);
    items.forEach((b, i) => { $('.en', b).textContent = `${i + 1}번째`; });
    $$('[data-rm-entry]', box).forEach((b) => b.classList.toggle('hide', items.length < 2));
  };
  const addEntry = (m, focus) => {
    const box = boxFor(m);
    box.insertAdjacentHTML('beforeend', entryHTML(m));
    renumber(box);
    const last = $$('[data-entry]', box).pop();
    if (last) {
      const ta = $('[data-f="content"]', last);
      growTextarea(ta);
      bindCharCount(ta, $('[data-cc]', last));
      initWritingPhotoBox($('[data-wpbox]', last), {
        getTextarea: () => $('[data-f="content"]', last),
        getAuth: () => ({ code: st.code, name: st.name }),
      });
      const fsBtn = $('[data-fs]', last);
      if (fsBtn) fsBtn.addEventListener('click', () => {
        const b = fsBtn.closest('[data-entry]');
        const date = $('[data-f="date"]', b) ? $('[data-f="date"]', b).value : '';
        const page = $('[data-f="page"]', b) ? $('[data-f="page"]', b).value.trim() : '';
        const topic = $('[data-f="topic"]', b) ? $('[data-f="topic"]', b).value.trim() : '';
        const pb = books.find((x) => String(x.id) === String(picked));
        const kindLabel = MODE_LABEL[m] || '글쓰기';
        const kindSub = m === '질문'
          ? (page ? `${page}쪽` : '쪽수 없음')
          : (m === '생각' ? (page ? `${page}쪽 메모` : '생각 메모')
            : (topic || (classTopicOf[String(picked)] ? '선생님 주제' : '글쓰기')));
        openFullscreenWriter(ta, {
          title: pb ? `《${pb.title}》` : kindLabel,
          sub: [pb ? kindLabel : '책을 아직 고르지 않았어요', kindSub,
            date ? fmtLong(date) : ''].filter(Boolean).join(' · '),
        });
      });
    }
    if (focus && last) { const ta = $('[data-f="content"]', last); if (ta) ta.focus(); }
  };
  [$('#entries-q'), $('#entries-w')].forEach((box) => box.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm-entry]');
    if (!rm) return;
    rm.closest('[data-entry]').remove();
    if (!$$('[data-entry]', box).length) addEntry(modeOfBox(box), false);
    renumber(box);
  }));
  addEntry('질문', false);
  addEntry('글쓰기', false);
  addEntry('생각', false);

  const syncMode = () => {
    $$('[data-mode]').forEach((x) => x.classList.toggle('on', x.dataset.mode === mode));
    ['질문', '글쓰기', '생각'].forEach((m) => { boxFor(m).classList.toggle('hide', mode !== m); });
    $$('textarea[data-f="content"]', boxFor(mode)).forEach((t) => { if (t._grow) t._grow(); });
    $('#mode-hint').textContent = mode === '질문'
      ? '궁금한 것을 ‘왜 ~일까요?’처럼 질문으로 적어요. 달력에서 날짜를 고르고 쪽수를 꼭 넣어 주세요.'
      : (mode === '생각'
        ? '책을 읽으며 수업과 상관없이 떠오른 메모를 자유롭게 적어요. 날짜만 넣으면 되고 쪽수는 비워도 돼요. (선생님 코멘트는 붙지 않아요.)'
        : '오늘 읽은 부분에서 든 생각을 자유롭게 적어요. 달력에서 날짜를 고르고, 주제는 선생님 주제와 다를 때만 적어 주세요.');
    $('#w-submit').textContent = mode === '생각' ? '💡 생각 남기기' : (mode === '질문' ? '오늘의 질문 남기기' : '오늘의 글쓰기 남기기');
    $('#add-entry').textContent = mode === '생각' ? '+ 생각 하나 더 쓰기' : (mode === '질문' ? '+ 질문 하나 더 쓰기' : '+ 글쓰기 하나 더 쓰기');
  };

  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    syncMode();
  }));
  syncMode();

  const renderPicked = () => {
    const pb = books.find((b) => b.id === picked);
    const chosen = $('#b-chosen');
    const chooser = $('#b-chooser');
    if (!chosen || !chooser) return;
    if (!pb) { chosen.classList.add('hide'); chosen.innerHTML = ''; chooser.classList.remove('hide'); return; }
    chooser.classList.add('hide');
    chosen.classList.remove('hide');
    const tTopic = classTopicOf[String(picked)] || '';
    /* 주제가 한 줄로 짧을 때만 '이 주제로 쓰기' — 긴 주제는 읽으며 쓰도록 두고 입력란은 비워 둡니다. */
    const tUse = !!tTopic && tTopic.length <= 120 && tTopic.split('\n').filter((x) => x.trim()).length <= 1;
    chosen.innerHTML = `
      <div class="row" style="gap:14px;align-items:center;border:1px solid var(--line,#E6DFD0);border-radius:12px;padding:12px">
        <span class="bt-thumb" style="width:64px;height:88px;flex:none">${pb.cover_url
          ? `<img src="${esc(pb.cover_url)}" alt="">` : `<span class="ph mini">📕</span>`}</span>
        <div style="flex:1;min-width:0">
          <div class="tiny muted">오늘 읽은 책</div>
          <b style="font-size:18px">${esc(pb.title)}</b>
          <div class="small muted">${esc(pb.author || '지은이 미상')}${pb.publisher ? ' · ' + esc(pb.publisher) : ''}${pb.pages ? ' · ' + pb.pages + '쪽' : ''}</div>
        </div>
        <button type="button" class="btn sm ghost" id="b-change">다른 책 고르기</button>
      </div>
      ${tTopic ? `<div class="card flat" style="margin-top:10px;background:#FFFAEF;border:1px solid var(--gold-2)">
        <div class="spread wrap" style="gap:8px;align-items:center">
          <div class="tiny muted">✍️ 선생님 글쓰기 주제</div>
          ${tUse ? '<button type="button" class="btn sm ghost" id="b-topic-use">이 주제로 쓰기</button>' : ''}
        </div>
        <div style="white-space:pre-wrap;margin-top:2px;line-height:1.75">${esc(tTopic)}</div>
        <div class="tiny muted" style="margin-top:6px">이 주제로 그대로 쓰면 아래 <b>글쓰기 주제</b> 칸은 비워 두어도 돼요.</div>
      </div>` : ''}`;
    $('#b-change').addEventListener('click', () => {
      picked = null;
      renderPicked();
      const s = $('#b-search'); if (s) s.focus();
    });
    const useTopic = $('#b-topic-use');
    if (useTopic) useTopic.addEventListener('click', () => {
      mode = '글쓰기';
      syncMode();
      const box = boxFor('글쓰기');
      if (!$$('[data-entry]', box).length) addEntry('글쓰기', false);
      let filled = 0;
      $$('[data-entry]', box).forEach((row) => {
        const inp = $('[data-f="topic"]', row);
        if (inp && !inp.value.trim()) { inp.value = tTopic; filled += 1; }
      });
      const first = $$('[data-entry]', box)[0];
      const ta = first ? $('[data-f="content"]', first) : null;
      if (ta) { ta.focus(); ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      toast(filled ? '선생님 글쓰기 주제를 넣었어요. 아래에 내 생각을 써 보세요.' : '이미 주제가 적혀 있어요.');
    });
  };

  const drawPick = (q) => {
    const list = (q ? books.filter((b) => (b.title || '').toLowerCase().includes(q.toLowerCase())) : withWritings).slice(0, 30);
    $('#b-pick').innerHTML = list.map((b) => `
      <button type="button" class="bookcard" data-book="${b.id}" data-title="${esc(b.title)}" style="${picked === b.id ? 'outline:2px solid var(--gold)' : ''}">
        <div class="cover" style="aspect-ratio:3/4">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : `<span class="ph">${esc(b.title)}</span>`}</div>
        <div class="meta"><span class="t" style="font-size:13px">${esc(b.title)}</span></div>
      </button>`).join('') || `<div class="small muted">찾는 책이 없어요. 검색어를 바꿔 보세요.</div>`;
    $$('[data-book]', $('#b-pick')).forEach((card) => card.addEventListener('click', () => {
      picked = card.dataset.book;
      drawPick($('#b-search').value.trim());
      renderPicked();
    }));
  };
  drawPick('');
  const preBook = query && query.get('book');
  if (preBook) {
    const pb = books.find((b) => b.id === preBook);
    if (pb) picked = pb.id;
  }
  renderPicked();
  $('#b-search').addEventListener('input', debounce((e) => drawPick(e.target.value.trim()), 150));
  $('#add-entry').addEventListener('click', () => addEntry(mode, true));

  $('#w-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!picked) { toast('먼저 책을 골라 주세요.', 'err'); return; }
    const box = boxFor(mode);
    /* 고른 사진을 아직 어떻게 할지 안 골랐으면 먼저 골라 달라고 알려 줍니다 */
    const pendingEntry = $$('[data-entry]', box).find((b) => {
      const wp = $('[data-wpbox]', b);
      return wp && wp._hasPendingChoice && wp._hasPendingChoice();
    });
    if (pendingEntry) {
      toast('고른 사진을 어떻게 할지 골라 주세요 — 📷 사진 그대로 올리기 / ✨ 글씨로 변환해서 넣기', 'err');
      pendingEntry.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const rows = $$('[data-entry]', box).map((b) => {
      const wp = $('[data-wpbox]', b);
      return {
        el: b,
        wp,
        photos: wp && wp._photoCount ? wp._photoCount() : 0,
        date: $('[data-f="date"]', b).value,
        page: ($('[data-f="page"]', b) ? $('[data-f="page"]', b).value.trim() : ''),
        topic: ($('[data-f="topic"]', b) ? $('[data-f="topic"]', b).value.trim() : ''),
        content: $('[data-f="content"]', b).value.trim(),
      };
    }).filter((r) => r.content || r.page || r.topic || r.photos);
    if (!rows.length) { toast('내용을 적거나 사진을 붙여 주세요.', 'err'); return; }
    if (mode === '질문') {
      const missingPage = rows.find((r) => !r.page);
      if (missingPage) {
        toast('쪽수를 넣어 주세요. (한 개씩 모두 필요해요)', 'err');
        const inp = $('[data-f="page"]', missingPage.el); inp.focus(); inp.style.borderColor = 'var(--rose)';
        return;
      }
    }
    const missingContent = rows.find((r) => !r.content && !r.photos);
    if (missingContent) {
      toast('내용을 적어 주세요.', 'err');
      $('[data-f="content"]', missingContent.el).focus();
      return;
    }
    const btn = $('#w-submit');
    busy(btn, true);
    let done = 0;
    try {
      for (const r of rows) {
        const page = mode === '글쓰기' ? '' : (/^\d+$/.test(r.page) ? `${r.page}쪽` : r.page);
        if (r.photos && btn) btn.textContent = '사진 올리는 중…';
        const urls = r.wp && r.wp._serialize ? await r.wp._serialize(className) : [];
        await rpc('student_submit', sargs({
          p_book_id: picked, p_kind: mode, p_content: r.content,
          p_page: page, p_session_date: r.date || todayISO(), p_book_title: '',
          p_topic: mode === '글쓰기' ? r.topic : '',
          p_photo_urls: urls,
        }));
        done += 1;
      }
      toast(done > 1 ? `${done}개 남겼어요!` : '남겼어요!');
      location.hash = '#/student';
    } catch (err) {
      toast(done ? `${done}개는 남겼고, 다음 것에서 문제가 생겼어요: ${err.message}` : err.message, 'err');
    }
    busy(btn, false);
  });
}

async function viewStudentQuiz(sessionId) {
  renderTopbar();
  const st = store.student;
  const root = $('#view');
  let joined = false;

  const start = async () => {
    try {
      const r = await rpc('quiz_join', { p_session_id: sessionId, p_code: st.code, p_name: st.name });
      joined = true;
      if (r.ended) { await tick(); return; }
      await tick();
      store.timers.push(setInterval(tick, 1200));
    } catch (e) {
      root.innerHTML = `<div class="card"><h3>참여할 수 없어요</h3><p class="muted">${esc(e.message)}</p><a class="btn" href="#/student">돌아가기</a></div>`;
    }
  };

  const endedHtml = (title) => `<div class="card center"><span class="ico">🏁</span>
      <h2>${esc(title || '퀴즈')}</h2><p class="muted">이미 끝난 퀴즈예요.</p>
      <a class="btn" href="#/student">우리 반으로</a></div>`;

  let lastKey = '';
  const tick = async () => {
    if (!joined) return;
    let s;
    try { s = await rpc('quiz_my_state', { p_session_id: sessionId, p_code: st.code, p_name: st.name }); }
    catch (e) { return; }
    if (!s.joined) {
      if (s.status === 'ended') {
        root.innerHTML = `<div class="card center"><span class="ico">🏁</span><h2>${esc(s.title || '퀴즈')}</h2>
          <p class="muted">이미 끝난 퀴즈예요. 다음에 또 만나요!</p>
          <a class="btn" href="#/student">우리 반으로</a></div>`;
        return;
      }
      start(); return;
    }
    const key = JSON.stringify(s, (k, v) => (k === 'last_seen' ? undefined : v));
    if (key === lastKey) return;
    lastKey = key;
    if (s.status === 'ended') {
      root.innerHTML = `
        <div class="card center">
          <span class="ico">🏁</span>
          <h2>${esc(s.title)} 끝!</h2>
          <p class="muted">내 점수</p>
          <div class="display" style="font-size:44px;color:var(--gold)">${s.my_score} <span style="font-size:20px">/ ${s.question_count}</span></div>
          <hr>
          <h3 style="margin-bottom:8px">순위</h3>
          ${(s.leaders || []).map((l, i) => `<div class="playerrow"><span class="rank">${i + 1}</span><span>${esc(l.name)}</span><span class="sc">${l.score}점</span></div>`).join('')}
          <a class="btn primary" href="#/student" style="margin-top:16px">우리 반으로</a>
        </div>`;
      return;
    }
    const q = s.question || { q: '', choices: [] };
    const answered = s.my_answer !== null && s.my_answer !== undefined;
    const reveal = s.reveal;
    const canAnswer = s.status === 'running' && !answered;
    root.innerHTML = `
      <div class="spread" style="margin-bottom:10px">
        <a href="#/student" class="small muted">← 나가기</a>
        <span class="tag ${s.status === 'waiting' ? 'gold' : 'green'}">${s.status === 'waiting' ? '곧 시작해요' : '진행 중'}</span>
      </div>
      <div class="card">
        <div class="quizbar"><span>문제 ${s.current_index + 1} / ${s.question_count}</span><span>${s.answered_count}명 답함</span></div>
        ${s.status === 'waiting' ? `<div class="empty"><span class="ico">⏳</span>선생님이 시작하면 문제가 떠요.<br><span class="small muted">이 화면을 그대로 두세요.</span></div>`
          : `
          <h2 style="margin-bottom:16px">${esc(q.q || '')}</h2>
          <div id="choices">
            ${(q.choices || []).map((c, i) => {
              const mine = answered && Number(s.my_answer) === i;
              const correct = reveal && Number(q.answer) === i;
              const wrong = reveal && mine && Number(q.answer) !== i;
              return `<button class="choice ${correct ? 'correct' : wrong ? 'wrong' : mine ? 'picked' : ''}" data-c="${i}" ${canAnswer ? '' : 'disabled'}>
                <span class="idx">${i + 1}</span><span class="lbl">${esc(c)}</span></button>`;
            }).join('')}
          </div>
          ${answered ? `<p class="center small ${reveal ? (Number(s.my_answer) === Number(q.answer) ? '' : '') : 'muted'}">
              ${reveal ? (Number(s.my_answer) === Number(q.answer) ? '✅ 정답이에요!' : '아쉬워요, 다음 문제!') : '내 답을 보냈어요. 다른 친구들을 기다려요…'}</p>` : ''}
          ${canAnswer ? '<p class="tiny muted center">보기를 누르면 바로 제출됩니다.</p>' : ''}
        `}
        <hr>
        <div class="spread"><span class="small muted">내 점수</span><span class="display" style="font-size:20px;color:var(--gold)">${s.my_score}점</span></div>
      </div>
      ${(s.leaders || []).length ? `<div class="card" style="margin-top:14px"><h3 style="margin-bottom:8px">앞선 친구들</h3>
        ${s.leaders.map((l, i) => `<div class="playerrow"><span class="rank">${i + 1}</span><span>${esc(l.name)}</span><span class="sc">${l.score}점</span></div>`).join('')}</div>` : ''}`;

    $$('[data-c]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!canAnswer) return;
      try {
        await rpc('quiz_answer', {
          p_session_id: sessionId, p_code: st.code, p_name: st.name,
          p_q_index: s.current_index, p_choice: Number(b.dataset.c),
        });
        if (channel) channel.send({ type: 'broadcast', event: 'tick', payload: { q: s.current_index } }).catch(() => {});
        await tick();
      } catch (e) { toast(e.message, 'err'); }
    }));
  };

  let channel = null;
  try {
    channel = sb.channel('quiz-' + sessionId, { config: { broadcast: { self: true } } });
    channel.on('broadcast', { event: 'tick' }, () => { tick(); });
    channel.subscribe();
  } catch (e) {}

  await start();
  store.timers.push(setInterval(() => { if (!joined) start(); }, 3000));
}

/* ============================================================
   boot
   ============================================================ */
window.addEventListener('DOMContentLoaded', () => {
  // 로그아웃 버튼은 상단바·학생 홈 어디에 있든 화면을 다시 그려도 계속 동작하도록
  //(버튼마다 리스너를 붙이지 않고) 한 곳에서 받습니다.
  document.addEventListener('click', (e) => {
    const helpBtn = e.target.closest && e.target.closest('[data-alert-help]');
    if (helpBtn) { e.preventDefault(); openAlertPermHelp(); return; }
    const permBtn = e.target.closest && e.target.closest('[data-alert-perm]');
    if (permBtn) { e.preventDefault(); askAlertPermission(); return; }
    const t = e.target.closest && e.target.closest('[data-alert-toggle]');
    if (t) { e.preventDefault(); toggleSubmitAlert(); return; }
    const apBtn = e.target.closest && e.target.closest('[data-approval-go]');
    if (apBtn) { e.preventDefault(); goApprovalTarget(apBtn.dataset.approvalGo); return; }
    const wpBtn = e.target.closest && e.target.closest('[data-wphoto]');
    if (wpBtn) { e.preventDefault(); e.stopPropagation(); openNoticeImage(wpBtn.dataset.wphoto, '첨부한 사진 크게 보기'); return; }
    const b = e.target.closest && e.target.closest('[data-logout]');
    if (!b) return;
    e.preventDefault();
    askLogout(b.dataset.logout === 'teacher' ? 'teacher' : 'student');
  });
  if (!location.hash) location.hash = '#/';
  render();
  /* 앱을 켜 둔 채였다가 다시 열 때도 반 이름을 새로 맞춥니다 (수업 중 반 이름 변경 반영) */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncClassNamesOnResume();
      /* 화면으로 돌아오면 밀려 있던 확인을 바로 한 번 (꺼져 있던 동안은 건너뛰었으므로) */
      if (alertWatch.running) pollSubmissions(true);
    }
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) syncClassNamesOnResume(); });
  window.addEventListener('focus', syncClassNamesOnResume);
  // 홈 화면에 추가(PWA) — 오프라인 첫 화면용 서비스 워커
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  /* 브라우저 알림을 누르면 서비스 워커가 보내는 '그 글 열기' */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      const d = (e.data || {});
      if (d.type !== 'open-alert' || !d.url) return;
      const h = String(d.url).replace(/^.*#/, '#');
      if (h && h !== location.hash) location.hash = h;
      else render();
    });
  }
});
