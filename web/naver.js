// 네이버 부동산 응답 해석 (앱과 테스트가 함께 쓰는 순수 함수)
(function (root) {
  const ID_RE = /(?:complex(?:es)?\/(?:info\/)?|[?&](?:hscpNo|complexNo)=)(\d{2,10})/;
  const PYS = [25, 30, 33];

  // 주소(최종 이동 주소 포함)나 페이지 본문에서 단지 번호 찾기
  function findComplexId(url, body) {
    let m = String(url || '').match(ID_RE);
    if (m) return m[1];
    const b = String(body || '');
    m = b.match(/"(?:hscpNo|complexNo)"\s*:\s*"?(\d{2,10})/) || b.match(/complex\/info\/(\d{2,10})/) || b.match(/complexes\/(\d{2,10})/);
    return m ? m[1] : null;
  }

  // "12억 5,000" → 125000 (만원), "8,500" → 8500, 원 단위 큰 숫자는 만원으로
  function parsePrice(v) {
    if (typeof v === 'number' && isFinite(v)) return v >= 1e8 ? Math.round(v / 10000) : v;
    const s = String(v ?? '').replace(/\s/g, '');
    if (!s) return null;
    if (/^\d{9,}$/.test(s)) return Math.round(Number(s) / 10000);
    const m = s.match(/^(?:([\d,.]+)억)?([\d,]*)(?:만원?)?$/);
    if (!m || (!m[1] && !m[2])) return null;
    const eok = m[1] ? parseFloat(m[1].replace(/,/g, '')) : 0;
    const man = m[2] ? parseInt(m[2].replace(/,/g, ''), 10) : 0;
    return Math.round(eok * 10000 + man);
  }

  // 125000 → "12.5억", 8500 → "8,500만"
  function fmt(man) {
    if (man == null) return '-';
    if (man >= 10000) return (Math.round(man / 100) / 100).toString() + '억';
    return man.toLocaleString('ko-KR') + '만';
  }

  function range(a) {
    if (!a.length) return '-';
    const lo = Math.min(...a), hi = Math.max(...a);
    return lo === hi ? fmt(lo) : fmt(lo) + '~' + fmt(hi);
  }

  const TRADE = { A1: '매매', B1: '전세', B2: '월세', DEAL: '매매', LEASE: '전세', RENT: '월세', 매매: '매매', 전세: '전세', 월세: '월세' };
  const num = v => { const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return isFinite(n) && n > 0 ? n : NaN; };
  function pick(o, keys) { for (const k of keys) if (o[k] != null && o[k] !== '') return o[k]; return undefined; }

  // 매물 하나로 보이는 객체 → {key, trade, price(만원), ex(전용㎡), sup(공급㎡)}
  function toArticle(o) {
    const f = Object.assign({}, o, o.priceInfo || {}, o.spaceInfo || {}, o.areaInfo || {});
    const trade = TRADE[pick(f, ['tradTpNm', 'tradeTypeName', 'tradeTypeNm', 'tradTpCd', 'tradeTypeCode', 'tradeType'])];
    if (!trade) return null;
    const price = parsePrice(trade === '매매'
      ? pick(f, ['hanPrc', 'prc', 'dealOrWarrantPrc', 'dealOrWarrantPrice', 'dealPrice', 'price'])
      : pick(f, ['hanPrc', 'prc', 'dealOrWarrantPrc', 'dealOrWarrantPrice', 'warrantyPrice', 'warrantPrice', 'deposit', 'price']));
    const ex = num(pick(f, ['spc2', 'area2', 'exclusiveArea', 'exclusiveSpace', 'exclusiveSize']));
    const sup = num(pick(f, ['spc1', 'area1', 'supplyArea', 'supplySpace', 'supplySize']));
    if (price == null || price <= 0 || (!isFinite(ex) && !isFinite(sup))) return null;
    const id = pick(f, ['atclNo', 'articleNo', 'articleNumber', 'articleId']);
    const key = id != null ? String(id) : [trade, price, ex, sup, pick(f, ['flrInfo', 'floorInfo']) || ''].join('|');
    return { key, trade, price, ex: isFinite(ex) ? ex : null, sup: isFinite(sup) ? sup : null };
  }

  // 아무 모양의 JSON에서 매물들을 찾아낸다
  function extract(json) {
    const out = [], seen = new Set();
    (function walk(v, d) {
      if (d > 8 || !v || typeof v !== 'object') return;
      if (Array.isArray(v)) { for (const x of v) walk(x, d + 1); return; }
      const a = toArticle(v);
      if (a) { if (!seen.has(a.key)) { seen.add(a.key); out.push(a); } return; }
      for (const k in v) walk(v[k], d + 1);
    })(json, 0);
    return out;
  }

  function hasMore(json) {
    const r = (json && (json.result || json)) || {};
    return r.moreDataYn === 'Y' || r.isMoreData === true;
  }

  // 유사평형 묶음: 전용면적 기준 (없으면 공급면적 평수로)
  function bandOf(a) {
    if (a.ex != null) {
      if (a.ex >= 50 && a.ex < 66) return 25;
      if (a.ex >= 66 && a.ex < 80) return 30;
      if (a.ex >= 80 && a.ex <= 100) return 33;
      return null;
    }
    const p = a.sup / 3.3058;
    if (p >= 22.5 && p < 27.5) return 25;
    if (p >= 27.5 && p < 31.5) return 30;
    if (p >= 31.5 && p < 36) return 33;
    return null;
  }

  // 고른 평형별 요약 [{py, areas, sale:{range,n}, jeonse:{range,n}}]
  function summarize(arts, pys) {
    const want = PYS.filter(p => (pys && pys.length ? pys : PYS).includes(p));
    return want.map(py => {
      const g = arts.filter(a => bandOf(a) === py);
      const areas = [...new Set(g.filter(a => a.ex != null).map(a => Math.round(a.ex)))].sort((x, y) => x - y);
      const sale = g.filter(a => a.trade === '매매').map(a => a.price);
      const jeonse = g.filter(a => a.trade === '전세').map(a => a.price);
      return {
        py,
        areas: areas.length ? '전용 ' + areas.join('·') + '㎡' : '',
        sale: { range: range(sale), n: sale.length },
        jeonse: { range: range(jeonse), n: jeonse.length },
      };
    });
  }

  // 페이지 제목 "잠실엘스 : 네이버페이 부동산" → "잠실엘스"
  function cleanTitle(t) {
    return String(t || '').split(/\s[:|\-–]\s/)[0].replace(/\s*-?\s*네이버.*$/, '').trim();
  }

  const api = { PYS, findComplexId, parsePrice, fmt, extract, hasMore, bandOf, summarize, cleanTitle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Naver = api;
})(this);
