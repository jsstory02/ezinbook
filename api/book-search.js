/* ============================================================
   /api/book-search?q=검색어
   인터넷 서점(알라딘)에서 책을 찾아 제목·지은이·출판사·표지·출간일·링크를 돌려줍니다.
   - 도서 추가·수정 화면의 "🔍 인터넷 서점에서 표지·정보 찾기"가 부릅니다.
   - 서버에서 대신 조회하므로 브라우저의 교차 출처(CORS) 문제가 없습니다.
   ============================================================ */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/122.0 Safari/537.36';

const MAX_RESULTS = 6;

function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAladin(html) {
  const starts = [];
  const head = /<div class="ss_book_box" itemId="\d+"/g;
  let m;
  while ((m = head.exec(html)) !== null) starts.push(m.index);

  const out = [];
  for (let k = 0; k < starts.length; k++) {
    const blk = html.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : html.length);
    const item = /itemId="(\d+)"/.exec(blk);
    const title = /class="bo3">([^<]*)<\/a>/.exec(blk);
    if (!title) continue;

    let cover = /<img[^>]*class="front_cover[^"]*"[^>]*src="([^"]+)"/.exec(blk);
    if (!cover) cover = /<img[^>]*src="([^"]+)"[^>]*class="front_cover[^"]*"/.exec(blk);
    // 표지 이미지 태그 모양이 달라도 알라딘 표지 주소는 찾아냅니다(예: class="front_cover i_cover")
    if (!cover) cover = /(https?:\/\/image\.aladin\.co\.kr\/[^"'\s]+?\.(?:jpg|jpeg|png|gif|webp))/.exec(blk);

    // <li> … (지은이) … | 출판사 | 출간일 </li> 형태에서 지은이·출판사·출간일을 뽑습니다.
    let info = '';
    const lis = blk.match(/<li>[\s\S]*?<\/li>/g) || [];
    for (const li of lis) {
      const txt = stripTags(li);
      if (/\(지은이\)|\(글\)|\(저\)/.test(txt) || txt.indexOf(' | ') >= 0) {
        info = txt;
        if (txt.indexOf(' | ') >= 0) break;
      }
    }
    const parts = info.split(' | ').map((p) => p.trim());
    let author = parts[0] || '';
    author = author
      .replace(/\s*\((지은이|글|저|지음|엮음|편|그림|옮긴이|감수|원저|구성)[^)]*\)/g, '')
      .replace(/\s*외\s*$/, '')
      .replace(/^[,\s]+|[,\s]+$/g, '');

    out.push({
      title: stripTags(title[1]),
      author: author,
      publisher: parts[1] || '',
      pubdate: parts[2] || '',
      cover: cover ? cover[1] : '',
      link: item ? `https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=${item[1]}` : '',
    });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

module.exports = async function handler(req, res) {
  const q = String((req.query && req.query.q) || '').trim().slice(0, 100);

  // 같은 검색어는 CDN에 하루 정도 캐시해 알라딘에 부담을 주지 않습니다.
  res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');

  if (!q) {
    res.status(200).json({ ok: true, q: '', results: [] });
    return;
  }

  const url =
    'https://www.aladin.co.kr/search/wsearchresult.aspx?SearchTarget=Book&SearchWord=' +
    encodeURIComponent(q);

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(url, {
      signal: ctl.signal,
      headers: {
        'User-Agent': UA,
        'Accept-Language': 'ko-KR,ko;q=0.9',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!r.ok) throw new Error(`서점 응답 ${r.status}`);
    const html = await r.text();
    const results = parseAladin(html);
    res.status(200).json({ ok: true, q, results });
  } catch (e) {
    const msg = e && e.name === 'AbortError' ? '서점 응답이 늦어요.' : (e && e.message) || '검색에 실패했어요.';
    res.status(502).json({ ok: false, q, error: msg, results: [] });
  } finally {
    clearTimeout(timer);
  }
};
