// 네이버 부동산 응답 해석 (앱과 테스트가 함께 쓰는 순수 함수)
(function (root) {
  const ID_RE = /(?:complex(?:es)?\/(?:info\/)?|[?&](?:hscpNo|complexNo)=)(\d{2,10})/;

  // 주소(최종 이동 주소 포함)나 페이지 본문에서 단지 번호 찾기
  function findComplexId(url, body) {
    let m = String(url || '').match(ID_RE);
    if (m) return m[1];
    const b = String(body || '');
    m = b.match(/"(?:hscpNo|complexNo)"\s*:\s*"?(\d{2,10})/) || b.match(/complex\/info\/(\d{2,10})/) || b.match(/complexes\/(\d{2,10})/);
    return m ? m[1] : null;
  }

  // "12억 5,000" → 125000 (만원), "8,500" → 8500, 숫자는 그대로
  function parsePrice(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    const s = String(v || '').replace(/\s/g, '');
    if (!s) return null;
    const m = s.match(/^(?:([\d,.]+)억)?([\d,]*)$/);
    if (!m || (!m[1] && !m[2])) return null;
    const eok = m[1] ? parseFloat(m[1].replace(/,/g, '')) : 0;
    const man = m[2] ? parseInt(m[2].replace(/,/g, ''), 10) : 0;
    return Math.round(eok * 10000 + man);
  }

  // 125000 → "12.5억", 8500 → "8,500만"
  function fmt(man) {
    if (man == null) return '-';
    if (man >= 10000) {
      const e = man / 10000;
      return (Math.round(e * 100) / 100).toString() + '억';
    }
    return man.toLocaleString('ko-KR') + '만';
  }

  function range(a) {
    if (!a.length) return '-';
    const lo = Math.min(...a), hi = Math.max(...a);
    return lo === hi ? fmt(lo) : fmt(lo) + '~' + fmt(hi);
  }

  const TRADE = { A1: '매매', B1: '전세', B2: '월세' };

  // 매물 목록 JSON → 목록 배열 (응답 모양이 조금 달라도 견딤)
  function articleList(json) {
    if (!json || typeof json !== 'object') return null;
    const r = json.result || json;
    const list = r.list || r.articleList || json.articleList || json.list;
    return Array.isArray(list) ? list : null;
  }

  function hasMore(json) {
    const r = (json && (json.result || json)) || {};
    return r.moreDataYn === 'Y' || r.isMoreData === true;
  }

  // 매물들 → 평형별 요약 [{label, area, sale:{range,n}, jeonse:{range,n}}]
  function summarize(articles) {
    const g = new Map();
    for (const a of articles) {
      const trade = a.tradTpNm || TRADE[a.tradTpCd] || TRADE[a.tradeTypeCode] || a.tradeTypeName;
      if (trade !== '매매' && trade !== '전세') continue;
      const price = parsePrice(a.prc ?? a.hanPrc ?? a.dealOrWarrantPrc ?? a.prcInfo);
      if (price == null || price <= 0) continue;
      const ex = parseFloat(a.spc2 ?? a.exclusiveArea ?? a.area2);
      const sup = parseFloat(a.spc1 ?? a.supplyArea ?? a.area1);
      if (!isFinite(ex)) continue;
      const key = Math.round(ex);
      if (!g.has(key)) g.set(key, { area: key, sup: isFinite(sup) ? sup : null, sale: [], jeonse: [] });
      const row = g.get(key);
      if (row.sup == null && isFinite(sup)) row.sup = sup;
      (trade === '매매' ? row.sale : row.jeonse).push(price);
    }
    return [...g.values()]
      .sort((x, y) => x.area - y.area)
      .map(r => ({
        label: (r.sup ? Math.round(r.sup / 3.3058) + '평 · ' : '') + '전용 ' + r.area + '㎡',
        area: r.area,
        sale: { range: range(r.sale), n: r.sale.length },
        jeonse: { range: range(r.jeonse), n: r.jeonse.length },
      }));
  }

  // 페이지 제목 "잠실엘스 : 네이버페이 부동산" → "잠실엘스"
  function cleanTitle(t) {
    return String(t || '').split(/\s[:|\-–]\s/)[0].replace(/\s*-?\s*네이버.*$/, '').trim();
  }

  const api = { findComplexId, parsePrice, fmt, summarize, articleList, hasMore, cleanTitle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Naver = api;
})(this);
