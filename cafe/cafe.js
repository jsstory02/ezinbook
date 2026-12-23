/* 고여세 자료실 — 카페(readingzone119) 전체공개 자료를 앱 안에서 봅니다. */
(function () {
  'use strict';
  var DATA = null;
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var nf = function (n) { return String(n == null ? 0 : n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  var SEASON_ORDER = ['시즌9', '시즌8', '시즌7', '시즌6', '시즌5', '시즌4', '시즌3', '시즌2', '시즌1'];
  var SEASON_TERM = { '시즌1': '2023 상반기', '시즌2': '2023 하반기', '시즌3': '2024 상반기', '시즌4': '2024 하반기',
    '시즌5': '2025 상반기', '시즌6': '2025 하반기', '시즌7': '2026 상반기', '시즌8': '2026 하반기', '시즌9': '2027 상반기' };
  var STAGE_ORDER = { '새싹': 1, '나무': 2, '열매': 3, '우리고전': 4, '한국사': 5, '세계사': 6 };

  /* ---------- 🔒 질문 아카이브: 정적 JSON이 아니라 로그인한 선생님께만 서버(RPC)에서 받아 옵니다 ----------
     2026-12-22 이전에는 data/cafe.json 안에 질문 1,879건(content)이 들어 있어 로그인 없이도
     통째로 내려받을 수 있었습니다. 이제 질문은 서버(goyeose_questions)에서만 받아 옵니다. */
  var CFG = {
    url: 'https://lijwolhwjbbsokodzrzm.supabase.co',
    anon: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxpandvbGh3amJic29rb2R6cnptIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NzUxNDAsImV4cCI6MjExMjI1MTE0MH0.LASjXZL6b9E_iy83wkVlIyx5_wgoiLg_pdjRTwJDDhc'
  };
  var QSTATE = { state: 'loading', viewOnly: false, isAdmin: false, truncated: false, total: 0 };

  function readTeacher() {
    try { return JSON.parse(localStorage.getItem('ijiin.teacher') || 'null'); } catch (e) { return null; }
  }
  function rpc(fn, args) {
    return fetch(CFG.url + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: CFG.anon, Authorization: 'Bearer ' + CFG.anon, 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {})
    }).then(function (r) {
      return r.text().then(function (t) {
        var d = null;
        try { d = t ? JSON.parse(t) : null; } catch (e) { d = null; }
        if (!r.ok) {
          var msg = (d && (d.message || d.error_description || d.error)) || ('서버 응답 ' + r.status);
          throw new Error(String(msg).replace(/^.*?:\s*/, ''));
        }
        return d;
      });
    });
  }

  function stageRank(name) {
    var full = String(name || '');
    var s = full.split(' ')[0];
    var sub = '가나다라마바'.indexOf(full.split(' ')[1] || '가');
    if (sub < 0) sub = 9;   // '(단계 공통)' 같은 이름은 뒤로
    return (STAGE_ORDER[s] || 9) * 100 + sub;
  }
  function cafeLink(id) { return DATA.meta.cafe + '/' + id; }

  function init() {
    fetch('data/cafe.json').then(function (r) { return r.json(); }).then(function (d) {
      DATA = d;
      $('#meta').textContent = '카페 전체 글 ' + nf(d.meta.articlesTotal) + '건 중 ' +
        nf(d.meta.articlesRead) + '건 본문·댓글 수집 · ' + d.meta.collected + ' 기준';
      $('#b-total').textContent = nf(d.meta.articlesTotal);
      tabs();
      renderBooks();
      renderMyeongsim();
      renderCards();
      renderBoards();
      loadQuestionArchive();
    }).catch(function (e) {
      $('#view').innerHTML = '<div class="empty">자료를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.<br><span class="tiny">' + esc(e && (e.stack || e.message || e)) + '</span></div>';
    });
  }

  function showTab(name, scroll) {
    var btn = $$('#tabs button').filter(function (x) { return x.dataset.tab === name; })[0];
    if (!btn) return;
    $$('#tabs button').forEach(function (x) { x.classList.remove('on'); });
    btn.classList.add('on');
    $$('.sec').forEach(function (s) { s.classList.remove('on'); });
    var sec = $('#sec-' + name);
    if (sec) sec.classList.add('on');
    if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
    if (history.replaceState) history.replaceState(null, '', '#' + name);
    syncPrintGuard(name);
  }

  function tabs() {
    $$('#tabs button').forEach(function (b) {
      b.addEventListener('click', function () { showTab(b.dataset.tab, true); });
    });
    var want = (location.hash || '').replace('#', '');
    if (want) showTab(want, false);
  }

  /* ---------------- 시즌별 도서 ---------------- */
  var curSeason = '시즌8', curClass = '';

  function renderBooks() {
    var books = DATA.books || {};
    var seasons = SEASON_ORDER.filter(function (s) { return books[s]; });
    if (!seasons.length) return;
    if (seasons.indexOf(curSeason) < 0) curSeason = seasons[0];
    $('#season-chips').innerHTML = seasons.map(function (s) {
      return '<button type="button" class="chip ' + (s === curSeason ? 'on' : '') + '" data-season="' + s + '">' +
        esc(s) + ' <span class="tiny">' + nf(Object.keys(books[s]).length) + '개 반</span></button>';
    }).join('');
    $$('[data-season]').forEach(function (b) {
      b.addEventListener('click', function () { curSeason = b.dataset.season; curClass = ''; renderBooks(); });
    });
    var cls = books[curSeason] || {};
    var names = Object.keys(cls).sort(function (a, b) { return stageRank(a) - stageRank(b); });
    $('#class-chips').innerHTML = names.map(function (n) {
      return '<button type="button" class="chip ' + (n === curClass ? 'on' : '') + '" data-class="' + esc(n) + '">' +
        esc(n) + ' <span class="tiny">' + cls[n].length + '권</span></button>';
    }).join('');
    $$('[data-class]').forEach(function (b) {
      b.addEventListener('click', function () { curClass = b.dataset.class; renderBooks(); });
    });

    var box = $('#books-body');
    var show = curClass ? [curClass] : names;
    var html = '';
    show.forEach(function (n) {
      var arr = cls[n] || [];
      html += '<div class="cls-title"><b>' + esc(curSeason) + ' ' + esc(n) + '</b>' +
        '<span>' + arr.length + '권 · ' + (SEASON_TERM[curSeason] || '') + '</span></div><div class="round-list">';
      arr.forEach(function (x) {
        html += '<div class="round"><div class="no">' + (x.round ? x.round + '회' : '—') + '</div>' +
          '<div class="bk"><b>' + esc(x.title) + '</b><span>' + esc(x.date || '날짜 미상') + '</span></div>' +
          (x.article_id ? '<a class="go" href="' + cafeLink(x.article_id) + '" target="_blank" rel="noopener">카페</a>' : '') +
          '</div>';
      });
      html += '</div>';
    });
    box.innerHTML = html || '<div class="empty">이 시즌 도서 목록이 아직 없어요.</div>';
  }

  /* ---------------- 🔒 질문 아카이브: 로그인 확인 + 서버(RPC)에서 받기 ---------------- */
  function showQuestionFilters(show) {
    var season = $('#q-season'); if (season) season.style.display = show ? '' : 'none';
    $$('#sec-q > .row').forEach(function (r) { r.style.display = show ? '' : 'none'; });
  }
  function syncPrintGuard(tabName) {
    var active = (tabName === undefined || tabName === null) ? ((
      $$('#tabs button').filter(function (x) { return x.classList.contains('on'); })[0] || {}).dataset || {}).tab : tabName;
    var on = QSTATE.state === 'ok' && QSTATE.viewOnly && active === 'q';
    document.body.classList.toggle('ro-print-guard', !!on);
  }
  function hideQuestionTrunc() {
    var tn = $('#q-trunc');
    if (tn) { tn.hidden = true; tn.textContent = ''; }
    QSTATE.truncated = false;
  }
  function showQuestionLoginPrompt() {
    showQuestionFilters(false);
    hideQuestionTrunc();
    $('#q-count').textContent = '';
    $('#q-body').innerHTML = '<div class="empty q-login">🔒 질문 아카이브는 <b>선생님 로그인</b> 후 볼 수 있어요.' +
      '<span class="tiny">북클럽 앱에서 선생님으로 로그인한 브라우저에서 열면 그대로 보입니다.</span>' +
      '<a class="go-login" href="/#/teacher/login">선생님으로 로그인 →</a></div>';
    syncPrintGuard();
  }
  function showQuestionError(msg) {
    showQuestionFilters(false);
    hideQuestionTrunc();
    $('#q-count').textContent = '';
    var m = String(msg || '질문을 불러오지 못했어요.');
    $('#q-body').innerHTML = '<div class="empty">⚠️ ' + esc(m) +
      '<br><span class="tiny">선생님 로그인이 풀렸다면 북클럽 앱에서 다시 로그인해 주세요.</span>' +
      '<br><a class="go-login" href="/#/teacher/login">북클럽 앱 열기 →</a></div>';
    syncPrintGuard();
  }
  /* 서버 페이지 나눔(goyeose_question_board[p_limit·p_offset] — 2026-12-22 SQL) 대응.
     · 운영진(is_admin): p_limit 5000 한 번으로 전체(1,880건)를 받습니다.
     · 일반 선생님: 50건씩 이어 받아 서버 상한(200건)까지. 그 뒤 truncated 면 안내 문구.
     · 예전 RPC(p_limit 없음)면 응답에 total 이 없으니 받은 그대로 돌려줍니다. */
  function fetchQuestionBoard(teacher, isAdmin) {
    var base = { p_name: teacher.name, p_code: teacher.code };
    if (isAdmin) {
      return rpc('goyeose_question_board', Object.assign({ p_limit: 5000, p_offset: 0 }, base))
        .catch(function () { return rpc('goyeose_question_board', base); });
    }
    var all = [];
    function next(off) {
      return rpc('goyeose_question_board', Object.assign({ p_limit: 50, p_offset: off }, base)).then(function (r) {
        if (!r || !Object.prototype.hasOwnProperty.call(r, 'total')) return r;   /* 예전 RPC */
        var part = r.items || [];
        all = all.concat(part);
        if (r.has_more && part.length && all.length < 3000) return next(off + part.length);
        return Object.assign({}, r, { items: all });
      });
    }
    return next(0).catch(function () { return rpc('goyeose_question_board', base); });
  }
  function loadQuestionArchive() {
    var teacher = readTeacher();
    if (!teacher || !teacher.name || !teacher.code) {
      QSTATE.state = 'anon';
      showQuestionLoginPrompt();
      return;
    }
    $('#q-body').innerHTML = '<div class="empty">질문 아카이브를 불러오는 중…</div>';
    rpc('teacher_login', { p_name: teacher.name, p_code: teacher.code }).then(function (info) {
      if (!info || !info.id) throw new Error('선생님 로그인이 확인되지 않았어요. 북클럽 앱에서 다시 로그인해 주세요.');
      if (info.is_approved === false) throw new Error('가입 승인을 기다리고 있어요. 승인 후 볼 수 있어요.');
      QSTATE.isAdmin = !!info.is_admin;
      QSTATE.viewOnly = !info.is_admin;
      return fetchQuestionBoard(teacher, QSTATE.isAdmin);
    }).then(function (res) {
      var raw = (res && res.items) || [];
      QSTATE.truncated = !!(res && res.truncated);
      QSTATE.total = (res && res.total != null) ? res.total : raw.length;
      /* 자료실의 질문 아카이브는 카페에서 모은 질문(source='cafe')만 보여 줍니다. */
      DATA.questions = raw.filter(function (x) { return (x.source || 'cafe') === 'cafe'; }).map(function (x) {
        return {
          season: x.season || '', class_name: x.class_name || '', book_title: x.book_title || '',
          session_date: x.session_date || null, article_id: null, article_subject: x.book_title || '',
          source: 'cafe', author: x.author_name || '', kind: x.kind || '질문',
          is_research: !!x.is_research, qkind: x.question_kind || (x.is_research ? '교사' : '학생'),
          content: x.content || '', page: x.page || ''
        };
      });
      QSTATE.state = 'ok';
      showQuestionFilters(true);
      var tn = $('#q-trunc');
      if (tn) {
        tn.hidden = !QSTATE.truncated;
        tn.textContent = QSTATE.truncated
          ? '전체 ' + nf(QSTATE.total) + '건 중 최근 ' + nf(raw.length) + '건만 불러왔어요. 지난 질문은 북클럽 앱의 고여세 질문 모아 보기에서 시즌을 골라 찾아볼 수 있어요.'
          : '';
      }
      applyQuestionGuard();
      renderQuestions();
      syncPrintGuard('q');
    }).catch(function (e) {
      QSTATE.state = 'error';
      showQuestionError(e && e.message ? e.message : e);
    });
  }

  /* 일반 고여세 선생님(비운영진)에게만 거는 열람 전용 보호 — 복사·우클릭·인쇄 차단 */
  function applyQuestionGuard() {
    var sec = $('#sec-q');
    var badge = $('#q-guard');
    if (!sec) return;
    if (!QSTATE.viewOnly) { sec.classList.remove('ro-guard'); if (badge) badge.hidden = true; return; }
    sec.classList.add('ro-guard');
    if (badge) badge.hidden = false;
    if (sec.dataset.roBound) return;
    sec.dataset.roBound = '1';
    var lastToast = 0;
    function warn() {
      var now = Date.now();
      if (now - lastToast < 1200) return;
      lastToast = now;
      var t = $('#ro-toast');
      if (!t) { t = document.createElement('div'); t.id = 'ro-toast'; t.className = 'ro-toast'; document.body.appendChild(t); }
      t.textContent = '열람 전용 자료라 복사·저장이 제한돼 있어요.';
      t.classList.add('on');
      clearTimeout(t._tm);
      t._tm = setTimeout(function () { t.classList.remove('on'); }, 2200);
    }
    function inRo(e) {
      var el = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
      if (!el) return false;
      if (el.closest('input, textarea, select, [contenteditable="true"]')) return false;
      return !!el.closest('#q-body, .q');
    }
    sec.addEventListener('contextmenu', function (e) {
      if (!QSTATE.viewOnly) return;
      if (inRo(e)) { e.preventDefault(); warn(); }
    });
    function onCopy(e) {
      if (!QSTATE.viewOnly) return;
      var sel = window.getSelection && window.getSelection();
      if (!sel || !sel.rangeCount) return;
      var range = sel.getRangeAt(0);
      if (range.collapsed) return;
      var nodes = sec.querySelectorAll('#q-body .q, #q-body .q-book, #q-body');
      for (var i = 0; i < nodes.length; i++) {
        try { if (range.intersectsNode(nodes[i])) { e.preventDefault(); warn(); return; } } catch (err) { /* 무시 */ }
      }
      var ac = range.commonAncestorContainer;
      var acEl = ac && ac.nodeType === 1 ? ac : (ac && ac.parentElement);
      if (acEl && acEl.closest('#q-body')) { e.preventDefault(); warn(); }
    }
    sec.addEventListener('copy', onCopy);
    sec.addEventListener('cut', onCopy);
  }

  /* ---------------- 질문 아카이브 ---------------- */
  var qSeason = '전체', qResearchOnly = false, qText = '', qShown = 60;

  function renderQuestions() {
    var all = DATA.questions || [];
    var seasons = ['전체'].concat(SEASON_ORDER.filter(function (s) {
      return all.some(function (q) { return q.season === s; });
    }));
    $('#q-season').innerHTML = seasons.map(function (s) {
      return '<button type="button" class="chip ' + (s === qSeason ? 'on' : '') + '" data-qseason="' + esc(s) + '">' +
        (s === '전체' ? '전체 시즌' : esc(s)) + '</button>';
    }).join('');
    $$('[data-qseason]').forEach(function (b) {
      b.addEventListener('click', function () { qSeason = b.dataset.qseason; qShown = 60; renderQuestions(); });
    });
    var rb = $('#q-research');
    rb.classList.toggle('on', qResearchOnly);
    rb.onclick = function () { qResearchOnly = !qResearchOnly; qShown = 60; renderQuestions(); };
    var inp = $('#q-input');
    if (!inp.dataset.bound) {
      inp.dataset.bound = '1';
      inp.addEventListener('input', function () { qText = inp.value; qShown = 60; drawQuestions(); });
    }
    drawQuestions();
  }

  function drawQuestions() {
    var all = DATA.questions || [];
    var needle = String(qText || '').replace(/\s+/g, '').toLowerCase();
    var list = all.filter(function (q) {
      if (qSeason !== '전체' && q.season !== qSeason) return false;
      if (qResearchOnly && !q.is_research) return false;
      if (!needle) return true;
      return [q.content, q.book_title, q.author, q.class_name].some(function (v) {
        return String(v || '').replace(/\s+/g, '').toLowerCase().indexOf(needle) >= 0;
      });
    });
    $('#q-count').textContent = nf(list.length) + '건';
    var body = $('#q-body');
    if (!list.length) {
      body.innerHTML = '<div class="empty">찾는 질문이 없어요.<br><span class="tiny">연구질문이 아직 없는 시즌은 카페 글이 회원공개라 담지 못했어요.</span></div>';
      return;
    }
    var groups = {}, order = [];
    list.forEach(function (q) {
      var key = (q.season || '') + '|' + (q.book_title || q.article_subject || '책 미상');
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(q);
    });
    var html = '', shown = 0, used = 0;
    order.forEach(function (key) {
      if (shown >= qShown) return;
      var arr = groups[key], first = arr[0];
      html += '<div class="q-book"><h3>' + esc(first.book_title || first.article_subject || '책 미상') + '</h3>' +
        '<p class="meta">' + esc(first.season || '시즌 미상') + ' · ' + esc(first.class_name || '') +
        ' · ' + arr.length + '건</p>';
      arr.forEach(function (q) {
        if (shown >= qShown) return;
        shown++; used++;
        var long = (q.content || '').length > 220;
        html += '<div class="q"><div class="top">' +
          '<span class="who">' + esc(q.author || '이름 없음') + '</span>' +
          '<span class="tag ' + (q.is_research ? 'res' : '') + '">' + (q.is_research ? '연구질문' : '질문') + '</span>' +
          (q.session_date ? '<span class="tag season">' + esc(q.session_date) + '</span>' : '') +
          (q.article_id ? '<a class="tag" href="' + cafeLink(q.article_id) + '" target="_blank" rel="noopener">카페 글</a>' : '') +
          '</div><div class="body' + (long ? ' clip' : '') + '">' + esc(q.content) + '</div>' +
          (long ? '<button type="button" class="more">더 보기</button>' : '') + '</div>';
      });
      html += '</div>';
    });
    if (shown < list.length) {
      html += '<button type="button" class="chip" id="q-more" style="margin:14px auto;display:block">' +
        (list.length - shown) + '건 더 보기</button>';
    }
    body.innerHTML = html;
    $$('.q .more', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var el = b.previousElementSibling;
        el.classList.toggle('clip');
        b.textContent = el.classList.contains('clip') ? '더 보기' : '접기';
      });
    });
    var more = $('#q-more', body);
    if (more) more.addEventListener('click', function () { qShown += 80; drawQuestions(); });
  }

  /* ---------------- 명심보감·논어 ---------------- */
  function renderMyeongsim() {
    var list = DATA.myeongsim || [];
    var box = $('#my-body');
    if (!list.length) { box.innerHTML = '<div class="empty">자료가 없어요.</div>'; return; }
    var html = '<div class="gal">';
    list.forEach(function (d, i) {
      var first = d.images[0];
      html += '<div class="gcard"><img class="thumb" loading="lazy" src="' + esc(first.src) + '" alt="' + esc(d.stage) + ' ' + esc(d.kind) + '">' +
        '<div class="cap"><b>' + esc(d.stage) + ' · ' + esc(d.kind) + '</b><span>' + d.count + '장</span></div>' +
        '<div class="acts"><a href="#" data-open-my="' + i + '">크게 보기</a>' +
        '<a class="ghost" href="' + esc(d.zip) + '" download>ZIP 받기</a></div></div>';
    });
    html += '</div>';
    box.innerHTML = html;
    $$('[data-open-my]', box).forEach(function (a) {
      a.addEventListener('click', function (e) { e.preventDefault(); openMy(list[+a.dataset.openMy]); });
    });
  }

  function openMy(d) {
    var b = $('#lb-body');
    b.innerHTML = '<h3>' + esc(d.stage) + ' · ' + esc(d.kind) + ' (' + d.count + '장)</h3>' +
      '<p class="lb-note">' + esc(d.subject) + ' · <a href="' + cafeLink(d.articleId) + '" target="_blank" rel="noopener" style="color:#e2c27a">카페 원문</a></p>' +
      '<div class="acts"><a href="' + esc(d.zip) + '" download>전체 ' + d.count + '장 ZIP으로 받기 (' + Math.round(d.zipBytes / 1024) + 'KB)</a></div>' +
      d.images.map(function (im) {
        return '<img class="lbimg" loading="lazy" src="' + esc(im.src) + '" alt="' + esc(im.name) + '">' +
          '<div class="acts"><a href="' + esc(im.src) + '" download="' + esc(im.name) + '">이 장 받기 (' + esc(im.name) + ')</a>' +
          '<a class="ghost" href="' + esc(im.src) + '" target="_blank" rel="noopener">새 창에서 열기</a></div>';
      }).join('');
    showLb();
  }

  /* ---------------- 회차별 도서 소개 ---------------- */
  function renderCards() {
    var cards = DATA.bookCards || [];
    var round9 = DATA.round9 || [];
    var html = '<div class="gal">';
    cards.forEach(function (d, i) {
      var s9 = d.season === '시즌9';
      html += '<div class="gcard"><img class="thumb" loading="lazy" src="' + esc(d.images[0].src) + '" alt="' + esc(d.label) + '">' +
        '<div class="cap"><b>' + esc(d.label) + '</b><span>' + (s9 ? '시즌9 · ' : '시즌8 · ') + d.count + '장 · ' + (s9 ? '모임일정·도서목록' : '표지판·일정표') + '</span></div>' +
        '<div class="acts"><a href="#" data-open-card="' + i + '">크게 보기</a></div></div>';
    });
    html += '</div>';
    $('#cards-body').innerHTML = html;
    $$('[data-open-card]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var d = cards[+a.dataset.openCard];
        var s9 = d.season === '시즌9';
        var b = $('#lb-body');
        b.innerHTML = '<h3>' + esc(d.season || '시즌8') + ' ' + esc(d.label) + '</h3>' +
          '<p class="lb-note">' + (s9
            ? '1번이 모임 일정표, 이어지는 장이 회차별 도서목록이에요. · '
            : '표지판(1~2번)은 회차별 도서, 일정표는 모임 날짜와 제목이에요. · ') +
          '<a href="' + cafeLink(d.articleId) + '" target="_blank" rel="noopener" style="color:#e2c27a">카페 원문</a></p>' +
          d.images.map(function (im, k) {
            return '<img class="lbimg" loading="lazy" src="' + esc(im.src) + '" alt="' + esc(im.name) + '">' +
              '<div class="acts"><a href="' + esc(im.src) + '" download="' + esc(im.name) + '">' +
              (s9 ? (k === 0 ? '모임 일정표 받기' : '도서목록 받기')
                  : (k === 0 ? '회차별 표지판 받기' : k === 1 ? '모임 일정표 받기' : '이 장 받기')) + '</a></div>';
          }).join('');
        showLb();
      });
    });

    var pdfs = DATA.pdfs || [];
    $('#pdf-body').innerHTML = pdfs.length ? pdfs.map(function (p) {
      return '<a href="' + esc(p.src) + '" download><b>' + esc(p.name.replace(/^\d+_/, '')) + '</b>' +
        '<span>' + Math.round(p.bytes / 1024) + 'KB</span></a>';
    }).join('') : '<div class="empty">PDF가 없어요.</div>';

    $('#round9-body').innerHTML = round9.length ? ('<div class="gal">' + round9.map(function (im) {
      return '<div class="gcard"><img class="thumb" loading="lazy" src="' + esc(im.src) + '" alt="' + esc(im.subject) + '">' +
        '<div class="cap"><b>' + esc(im.subject) + '</b><span>' + im.order + '번째 장</span></div>' +
        '<div class="acts"><a href="' + esc(im.src) + '" download>받기</a></div></div>';
    }).join('') + '</div>') : '<div class="empty">시즌9 회차별 도서소개 이미지가 아직 없어요.</div>';
  }

  /* ---------------- 게시판 현황 ---------------- */
  function renderBoards() {
    var rows = DATA.boards || [];
    var blocked = DATA.blocked || [];
    var byName = {};
    blocked.forEach(function (b) { byName[b.name] = b; });
    var html = '<p class="note">회원공개로 남은 글은 네이버 로그인 없이 열 수 없어 본문·댓글을 담지 못했습니다. ' +
      '카페에서 게시판 권한이 아니라 <b>글 하나하나의 공개 설정</b>이 회원공개로 되어 있으면 이렇게 됩니다.</p>' +
      '<table class="tbl"><thead><tr><th>게시판</th><th>시즌</th><th class="n">전체</th><th class="n">담음</th><th class="n">회원공개</th></tr></thead><tbody>';
    rows.filter(function (r) { return r.total > 0; }).forEach(function (r) {
      html += '<tr class="' + (r.blocked ? 'closed' : '') + '"><td>' + esc(r.name) + '</td><td>' + esc(r.season || '공통') + '</td>' +
        '<td class="n">' + r.total + '</td><td class="n">' + r.open + '</td><td class="n">' + (r.blocked || '') + '</td></tr>';
    });
    html += '</tbody></table>';
    if (blocked.length) {
      html += '<h2 class="h2">막힌 게시판</h2><div>';
      blocked.forEach(function (b) {
        html += '<div class="q"><div class="top"><span class="who">' + esc(b.name) + '</span>' +
          '<span class="tag">' + b.count + '건 회원공개</span></div>' +
          '<div class="body muted">' + (b.examples||[]).map(esc).join(' · ') + '</div></div>';
      });
      html += '</div>';
    }
    $('#board-body').innerHTML = html;
  }

  /* ---------------- 라이트박스 ---------------- */
  function showLb() { $('#lb').hidden = false; document.body.style.overflow = 'hidden'; }
  function hideLb() { $('#lb').hidden = true; $('#lb-body').innerHTML = ''; document.body.style.overflow = ''; }
  $('#lb-x').addEventListener('click', hideLb);
  $('#lb').addEventListener('click', function (e) { if (e.target === $('#lb')) hideLb(); });

  init();
})();
