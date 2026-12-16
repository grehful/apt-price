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
        sale: { range: range(sale), n: sale.length, lo: sale.length ? Math.min(...sale) : null, hi: sale.length ? Math.max(...sale) : null },
        jeonse: { range: range(jeonse), n: jeonse.length, lo: jeonse.length ? Math.min(...jeonse) : null, hi: jeonse.length ? Math.max(...jeonse) : null },
      };
    });
  }


  // ---- 실거래 ----
  const EX = ['spc2', 'area2', 'exclusiveArea', 'exclusiveSpace', 'exclusiveSize'];
  const SUP = ['spc1', 'area1', 'supplyArea', 'supplySpace', 'supplySize'];
  const TT = ['tradTpNm', 'tradeTypeName', 'tradeTypeNm', 'tradTpCd', 'tradeTypeCode', 'tradeType'];
  const AID = ['atclNo', 'articleNo', 'articleNumber', 'articleId'];

  function dealDate(f) {
    const ok = (y, m, d) => (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) ? Date.UTC(y, m - 1, d) : null;
    const y = pick(f, ['tradeYear', 'dealYear', 'contractYear']), m = pick(f, ['tradeMonth', 'dealMonth', 'contractMonth']);
    if (y != null && m != null) {
      const dd = pick(f, ['tradeDate', 'tradeDay', 'dealDay', 'contractDay']);
      const day = parseInt(String(dd ?? '15').replace(/\D/g, '').slice(-2), 10) || 15;
      return ok(+y, +m, day);
    }
    const s = pick(f, ['tradeDate', 'dealDate', 'contractDate', 'tradeYmd', 'dealYmd', 'cntrcDate']);
    if (s != null) {
      const d = String(s).replace(/\D/g, '');
      if (d.length === 8) return ok(+d.slice(0, 4), +d.slice(4, 6), +d.slice(6, 8));
      if (d.length === 6) return ok(+d.slice(0, 4), +d.slice(4, 6), 15);
    }
    return null;
  }

  // 실거래 목록 JSON → [{key, t(ms), trade, price(만원), ex, sup}]
  function extractDeals(json, url) {
    const urlTrade = TRADE[(String(url || '').match(/(?:tradeType|tradTpCd)=([A-Z0-9]+)/) || [])[1]];
    const out = [], seen = new Set();
    (function walk(v, ctx, d) {
      if (d > 9 || !v || typeof v !== 'object') return;
      if (Array.isArray(v)) { for (const x of v) walk(x, ctx, d + 1); return; }
      const f = Object.assign({}, v, v.priceInfo || {}, v.spaceInfo || {});
      const c = { ex: num(pick(f, EX)) || ctx.ex, sup: num(pick(f, SUP)) || ctx.sup, trade: TRADE[pick(f, TT)] || ctx.trade };
      const t = dealDate(f);
      if (t != null && pick(f, AID) == null) {
        let trade = c.trade;
        let p = parsePrice(pick(f, ['dealPrice', 'tradePrice', 'dealAmount', 'realPrice', 'formattedPrice', 'price', 'prc']));
        if (p == null) {
          const l = parsePrice(pick(f, ['leasePrice', 'deposit', 'warrantPrice', 'warrantyPrice']));
          if (l != null) { p = l; trade = trade || '전세'; }
        }
        if (p != null && p > 0) {
          trade = trade || '매매';
          if (trade !== '월세') {
            const fl = pick(f, ['floor', 'flr', 'floorInfo']) ?? '';
            const ex = c.ex || null, sup = c.sup || null;
            const key = [t, trade, p, ex || sup || '', fl].join('|');
            if (!seen.has(key)) { seen.add(key); out.push({ key, t, trade, price: p, ex, sup, floor: String(fl) }); }
          }
          return;
        }
      }
      for (const k in v) walk(v[k], c, d + 1);
    })(json, { ex: NaN, sup: NaN, trade: urlTrade }, 0);
    return out;
  }

  function median(a) {
    if (!a.length) return null;
    const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  }

  // 호가 기록용: 평형별 매매/전세 중간값
  function snapshot(arts, pys) {
    return PYS.filter(p => pys.includes(p)).map(py => {
      const g = arts.filter(a => bandOf(a) === py);
      return { py, s: median(g.filter(a => a.trade === '매매').map(a => a.price)), j: median(g.filter(a => a.trade === '전세').map(a => a.price)) };
    }).filter(r => r.s != null || r.j != null);
  }

  // 페이지 제목 "잠실엘스 : 네이버페이 부동산" → "잠실엘스"
  function cleanTitle(t) {
    return String(t || '').split(/\s[:|\-–]\s/)[0].replace(/\s*-?\s*네이버.*$/, '').trim();
  }

  const api = { PYS, findComplexId, parsePrice, fmt, extract, extractDeals, median, snapshot, hasMore, bandOf, summarize, cleanTitle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Naver = api;
})(this);
