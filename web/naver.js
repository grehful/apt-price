// 네이버 부동산 응답 해석 (앱과 테스트가 함께 쓰는 순수 함수)
(function (root) {
  const ID_RE = /(?:complex(?:es)?\/(?:info\/)?|[?&](?:hscpNo|complexNo)=)(\d{2,10})/;
  const PYS = [25, 30, 33, 40];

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
    const f = Object.assign({}, o, o.priceInfo || {}, o.spaceInfo || {}, o.areaInfo || {}, o.articleDetail || {}, o.verificationInfo || {});
    const trade = TRADE[pick(f, ['tradTpNm', 'tradeTypeName', 'tradeTypeNm', 'tradTpCd', 'tradeTypeCode', 'tradeType'])];
    if (!trade) return null;
    const price = parsePrice(trade === '매매'
      ? pick(f, ['hanPrc', 'prc', 'dealOrWarrantPrc', 'dealOrWarrantPrice', 'dealPrice', 'price'])
      : pick(f, ['hanPrc', 'prc', 'dealOrWarrantPrc', 'dealOrWarrantPrice', 'warrantyPrice', 'warrantPrice', 'deposit', 'price']));
    const ex = num(pick(f, ['spc2', 'area2', 'exclusiveArea', 'exclusiveSpace', 'exclusiveSize']));
    const sup = num(pick(f, ['spc1', 'area1', 'supplyArea', 'supplySpace', 'supplySize']));
    if (price == null || price <= 0 || (!isFinite(ex) && !isFinite(sup))) return null;
    const fl = floorOf(f);
    const id = pick(f, ['atclNo', 'articleNo', 'articleNumber', 'articleId']);
    const key = id != null ? String(id) : [trade, price, ex, sup, pick(f, ['flrInfo', 'floorInfo']) || ''].join('|');
    const flt = typeof f.floorInfo === 'string' ? f.floorInfo : (pick(f, ['flrInfo']) || '');
    const dong = pick(f, ['dongName', 'bildNm', 'buildingName']) || '';
    // 등록일(노출 시작일·확인일) → ms
    const rs = String(pick(f, ['exposureStartDate', 'articleConfirmDate', 'cfmYmd', 'confirmYmd', 'atclCfmYmd']) || '').replace(/\D/g, '');
    const rt = rs.length >= 8 ? Date.UTC(+rs.slice(0, 4), +rs.slice(4, 6) - 1, +rs.slice(6, 8)) : null;
    return { key, trade, price, ex: isFinite(ex) ? ex : null, sup: isFinite(sup) ? sup : null, lv: fl, fl: String(flt), dong: String(dong), rt };
  }

  // 층 정보 → 'low' | 'mid' | 'high' | null.  "12/25", "중/25", {targetFloor, totalFloor}
  function floorOf(f) {
    let cur, tot;
    const fi = f.floorInfo;
    if (fi && typeof fi === 'object') { cur = fi.targetFloor ?? fi.floor; tot = fi.totalFloor ?? fi.total; }
    else {
      const t = String(pick(f, ['flrInfo', 'floorInfo']) ?? '');
      const m = t.match(/^\s*(\d+|고|중|저)\s*\/\s*(\d+)/);
      if (m) { cur = m[1]; tot = m[2]; }
      else { cur = pick(f, ['floor', 'targetFloor']); tot = pick(f, ['totalFloor', 'topFloor']); }
    }
    if (cur === '고') return 'high';
    if (cur === '중') return 'mid';
    if (cur === '저') return 'low';
    const c = parseInt(cur, 10), n = parseInt(tot, 10);
    if (!(c > 0) || !(n > 0) || c > n) return null;
    const r = c / n;
    return r < 1 / 3 ? 'low' : r > 2 / 3 ? 'high' : 'mid';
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
  // 평형 구분은 네이버가 붙이는 '평' 이름(공급면적 기준)으로 한다: 29평 → 30평형, 32평 → 33평형
  //   공급면적을 모를 때만 전용면적으로 본다
  function bandOf(a) {
    if (a.sup != null && a.sup > 0) {
      const p = a.sup / 3.3058;
      if (p >= 22.5 && p < 27.5) return 25;
      if (p >= 27.5 && p < 31.5) return 30;
      if (p >= 31.5 && p < 36) return 33;
      if (p >= 38 && p < 47) return 40;
      return null;
    }
    if (a.ex != null) {
      if (a.ex >= 55 && a.ex < 66) return 25;
      if (a.ex >= 66 && a.ex < 80) return 30;
      if (a.ex >= 80 && a.ex <= 90) return 33;
      if (a.ex >= 105 && a.ex <= 125) return 40;
      return null;
    }
    const p = a.sup / 3.3058;
    if (p >= 22.5 && p < 27.5) return 25;
    if (p >= 27.5 && p < 31.5) return 30;
    if (p >= 31.5 && p < 36) return 33;
    if (p >= 38 && p < 43.5) return 40;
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

  // ---- 보유세 (2026년 기준, 추정) ----
  // 금액 단위: 원.  공시가격 = 시세 × 현실화율 69% (2026년 공동주택)
  const REAL_RATIO = 0.69;
  const won = man => man * 10000;
  function bracket(x, table) { // table: [[상한, 누적세액, 세율, 하한]...]
    for (const [cap, base, rate, low] of table) if (x <= cap) return base + (x - low) * rate;
    return 0;
  }
  const PROP_STD = [[6e7, 0, 0.001, 0], [1.5e8, 6e4, 0.0015, 6e7], [3e8, 1.95e5, 0.0025, 1.5e8], [Infinity, 5.7e5, 0.004, 3e8]];
  const PROP_ONE = [[6e7, 0, 0.0005, 0], [1.5e8, 3e4, 0.001, 6e7], [3e8, 1.2e5, 0.002, 1.5e8], [Infinity, 4.2e5, 0.0035, 3e8]];
  const JONG = [[3e8, 0, 0.005, 0], [6e8, 1.5e6, 0.007, 3e8], [12e8, 3.6e6, 0.01, 6e8], [25e8, 9.6e6, 0.013, 12e8],
    [50e8, 2.65e7, 0.015, 25e8], [94e8, 6.4e7, 0.02, 50e8], [Infinity, 1.52e8, 0.027, 94e8]];

  function holdingTax(gongsiWon, oneHouse) {
    const g = gongsiWon;
    const ratio = oneHouse ? (g <= 3e8 ? 0.43 : g <= 6e8 ? 0.44 : 0.45) : 0.6;
    const tb = g * ratio;
    const prop = bracket(tb, oneHouse && g <= 9e8 ? PROP_ONE : PROP_STD);
    const city = tb * 0.0014;          // 도시지역분
    const edu = prop * 0.2;            // 지방교육세
    const ded = oneHouse ? 12e8 : 9e8; // 종부세 기본공제
    let jong = 0;
    if (g > ded) {
      const tb2 = (g - ded) * 0.6;
      const raw = bracket(tb2, JONG);
      const dup = tb2 * ratio * 0.004; // 재산세 중복분 공제(근사)
      jong = Math.max(0, raw - dup);
    }
    const rural = jong * 0.2;          // 농어촌특별세
    const r = x => Math.round(x / 1000) * 1000;
    const out = { prop: r(prop + city + edu), jong: r(jong + rural) };
    out.total = out.prop + out.jong;
    return out;
  }

  // 중층 매매 호가 중간값 → 추정 공시가격·보유세
  function midFloorTax(arts, py, oneHouse) {
    const sale = arts.filter(a => a.trade === '매매' && bandOf(a) === py);
    const mid = sale.filter(a => a.lv === 'mid');
    const use = mid.length ? mid : sale;
    const m = median(use.map(a => a.price));
    if (m == null) return null;
    const gongsi = Math.round(won(m) * REAL_RATIO / 1e6) * 1e6;
    return { py, price: m, n: use.length, midOnly: mid.length > 0, gongsi, tax: holdingTax(gongsi, oneHouse) };
  }

  // ---- 단지의 평형 번호 (네이버 주소 articlePyeongTypeNumbers 에 쓰는 값) ----
  const PNO = /^(pyeongTypeNumber|pyeongTypeNo|pyeongNo|pyeongTypeSeq|ptpNo|ptpNum)$/i;
  function extractPyeongTypes(json) {
    const out = new Map();
    (function walk(v, d) {
      if (d > 9 || !v || typeof v !== 'object') return;
      if (Array.isArray(v)) { for (const x of v) walk(x, d + 1); return; }
      for (const k in v) {
        if (!PNO.test(k)) continue;
        const no = parseInt(v[k], 10);
        if (!(no > 0)) continue;
        const f = Object.assign({}, v, v.spaceInfo || {}, v.areaInfo || {});
        const ex = num(pick(f, EX)), sup = num(pick(f, SUP));
        if ((isFinite(ex) || isFinite(sup)) && !out.has(no)) out.set(no, { no, ex: isFinite(ex) ? ex : null, sup: isFinite(sup) ? sup : null });
      }
      for (const k in v) walk(v[k], d + 1);
    })(json, 0);
    return [...out.values()];
  }

  // 네이버 'pyeongGroups'(유사평형 묶음) 응답에서 평형 번호 찾기. 이름을 몰라도 되게 넓게 본다.
  function extractPyeongGroups(json) {
    const out = new Map();
    const isNo = k => /(pyeong.*(no|num|number|seq)s?$)|^(no|num|number|numbers|seq|typeNo|typeNumber|typeNumbers|pyeongTypes?)$/i.test(k);
    const isEx = k => /exclusive|spc2|area2|전용/i.test(k);
    const isSup = k => /supply|spc1|area1|공급/i.test(k);
    const areaIn = (o, test) => {
      for (const k in o) {
        const v = o[k];
        if (v != null && typeof v === 'object' && !Array.isArray(v)) {
          for (const k2 in v) if (test(k2) && typeof v[k2] !== 'object') { const n = num(v[k2]); if (n > 10 && n < 500) return n; }
        } else if (test(k) && v != null) { const n = num(v); if (n > 10 && n < 500) return n; }
      }
      return NaN;
    };
    const add = (no, ex, sup) => {
      no = parseInt(no, 10);
      if (!(no > 0 && no < 500) || out.has(no) || (!isFinite(ex) && !isFinite(sup))) return;
      out.set(no, { no, ex: isFinite(ex) ? ex : null, sup: isFinite(sup) ? sup : null });
    };
    (function walk(v, ctx, d) {
      if (d > 9 || !v || typeof v !== 'object') return;
      if (Array.isArray(v)) { for (const x of v) walk(x, ctx, d + 1); return; }
      const ex = areaIn(v, isEx), sup = areaIn(v, isSup);
      const c = { ex: isFinite(ex) ? ex : ctx.ex, sup: isFinite(sup) ? sup : ctx.sup };
      for (const k in v) {
        if (!isNo(k)) continue;
        const val = v[k];
        if (Array.isArray(val)) { for (const x of val) if (typeof x !== 'object') add(x, c.ex, c.sup); }
        else if (typeof val !== 'object') add(val, c.ex, c.sup);
      }
      for (const k in v) if (v[k] && typeof v[k] === 'object') walk(v[k], c, d + 1);
    })(json, { ex: NaN, sup: NaN }, 0);
    return [...out.values()];
  }

  // 네이버 유사면적 그룹: [{rep(대표 번호), name('33평'), types:[{no, ex, sup}]}]
  function extractGroups(json) {
    const out = [];
    (function walk(v, d) {
      if (d > 8 || !v || typeof v !== 'object') return;
      if (Array.isArray(v)) { for (const x of v) walk(x, d + 1); return; }
      if (v.representativePyeongNumber != null && Array.isArray(v.pyeongTypes)) {
        const types = v.pyeongTypes.map(t => {
          const ex = num(t.exclusiveArea ?? t.exclusiveSpace), sup = num(t.supplyArea ?? t.supplySpace);
          return { no: parseInt(t.number ?? t.pyeongTypeNumber, 10), ex: isFinite(ex) ? ex : null, sup: isFinite(sup) ? sup : null };
        });
        out.push({ rep: parseInt(v.representativePyeongNumber, 10), name: String(v.representativePyeongName || ''), types });
        return;
      }
      for (const k in v) walk(v[k], d + 1);
    })(json, 0);
    return out.filter(g => g.rep > 0);
  }

  // 고른 평형이 들어 있는 그룹의 대표 번호들 (유사면적 묶기를 유지한 채 고르는 번호)
  function repNumbers(groups, pys) {
    return (groups || []).filter(g => g.types.some(t => pys.includes(bandOf({ ex: t.ex, sup: t.sup })))).map(g => g.rep);
  }

  // 고른 평형 그룹에 든 세부 평형 번호 전부 (네이버 주소는 '-'로 이어 붙인다: 10-18-15-…)
  function groupTypeNumbers(groups, pys) {
    const out = [];
    for (const g of groups || []) {
      if (!g.types.some(t => pys.includes(bandOf({ ex: t.ex, sup: t.sup })))) continue;
      for (const t of g.types) if (t.no > 0 && !out.includes(t.no)) out.push(t.no);
    }
    return out;
  }

  // 새로 받은 매물로 바꾸되, 이번에 안 받은 '거래유형 + 평형' 묶음은 전에 받아둔 것을 남긴다
  // (예: 25평만 걸러서 본 뒤에도 30평 매물, 전세 매물이 지워지지 않게)
  // allSizes: 평형을 거르지 않고 받은 경우(전체 업데이트) → 그 거래유형은 통째로 바꾼다 (없어진 매물 정리)
  function mergeArts(oldArts, newArts, allSizes) {
    const k = allSizes ? (a => a.trade) : (a => a.trade + '|' + (bandOf(a) || 'x'));
    const got = new Set(newArts.map(k));
    return newArts.concat((oldArts || []).filter(a => !got.has(k(a))));
  }

  // 고른 평형에 해당하는 평형 번호들
  function pyeongNumbers(types, pys) {
    return (types || []).filter(t => pys.includes(bandOf({ ex: t.ex, sup: t.sup }))).map(t => t.no).sort((a, b) => a - b);
  }

  // ---- 네이버가 보여주는 공시가격·보유세 ----
  // 돈 글자 → 만원.  "17억 2,500만원", "406만원", "4,060,000원", 172500(만원), 1725000000(원)
  function money(v, isTax) {
    if (typeof v === 'number') {
      if (!isFinite(v) || v <= 0) return null;
      if (isTax) return v > 100000 ? Math.round(v / 10000) : v;
      return v >= 1e7 ? Math.round(v / 10000) : v;
    }
    const s = String(v ?? '').replace(/\s/g, '');
    if (/^[\d,]+원$/.test(s)) { const n = Number(s.replace(/[,원]/g, '')); return n > 0 ? Math.round(n / 10000) : null; }
    return parsePrice(s.replace(/원$/, ''));
  }

  const TAXKEY = {
    gongsi: /publicPrice|officialPrice|pblntf|gongsi|publishPrice|announcedPrice|공시가/i,
    prop: /propertyTax|jaesan|재산세/i,
    jong: /comprehensive|jongbu|realEstateTax|종부세|종합부동산세/i,
    total: /holdingTax|totalTax|보유세/i,
  };

  // 아무 모양의 JSON에서 공시가격·세금 값 찾기 → [{ex, sup, gongsi, prop, jong, total}]
  function extractTax(json) {
    const out = [];
    (function walk(v, ctx, d) {
      if (d > 9 || !v || typeof v !== 'object') return;
      if (Array.isArray(v)) { for (const x of v) walk(x, ctx, d + 1); return; }
      const f = Object.assign({}, v, v.spaceInfo || {});
      const c = { ex: num(pick(f, EX)) || ctx.ex, sup: num(pick(f, SUP)) || ctx.sup };
      const row = { ex: c.ex || null, sup: c.sup || null };
      let hit = false;
      for (const k in v) {
        const val = v[k];
        if (val == null || typeof val === 'object') continue;
        for (const t in TAXKEY) {
          if (row[t] == null && TAXKEY[t].test(k)) {
            const m = money(val, t !== 'gongsi');
            if (m != null && m > 0) { row[t] = m; hit = true; }
          }
        }
      }
      if (hit) out.push(row);
      for (const k in v) walk(v[k], c, d + 1);
    })(json, { ex: NaN, sup: NaN }, 0);
    return out;
  }

  // 화면에서 읽은 실거래 줄 → [{key, t, trade, price, ex, floor}]
  // 예: "2026.11.03 25억 5,000 12층", "26.11.03 매매 24억 7층 84㎡"
  function parseDealRows(rows, def) {
    const out = [], seen = new Set();
    for (const raw of rows || []) {
      const x = String(raw).replace(/\s+/g, ' ');
      const dm = x.match(/(20\d{2}|\d{2})[.\-\/]\s?(\d{1,2})[.\-\/]\s?(\d{1,2})/);
      if (!dm) continue;
      let y = +dm[1]; if (y < 100) y += 2000;
      const mo = +dm[2], d = +dm[3];
      if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) continue;
      const t = Date.UTC(y, mo - 1, d);
      const rest = x.replace(dm[0], ' ');
      // '억' 뒤 숫자는 천 단위(5,000 / 5000)만 붙인다 ('33억 12층'의 12는 층)
      const pm = rest.match(/(\d+억(?:\s*\d{0,2},?\d{3}(?!\s*층))?|\d{1,3}(?:,\d{3})+)(?:\s*만)?/);
      if (!pm) continue;
      const price = parsePrice(pm[1].replace(/\s/g, ''));
      if (!price || price < 1000) continue;
      const trade = /전세/.test(x) ? '전세' : /월세/.test(x) ? '월세' : (/매매/.test(x) ? '매매' : (def && def.trade) || '매매');
      if (trade === '월세') continue;
      const fm = x.match(/(\d{1,3})\s*층/);
      const am = x.match(/([\d.]+)\s*[A-Z]?\s*(㎡|m²)/);
      const pm2 = !am && x.match(/(\d{1,2}(?:\.\d)?)\s*[A-Z]?\s*평(?!균|당)/); // '34평', '34A평'
      const pyv = pm2 ? parseFloat(pm2[1]) : null;
      const ex = am ? parseFloat(am[1]) : pyv ? null : (def && def.ex) || null;
      const sup = pyv ? Math.round(pyv * 3.3058 * 10) / 10 : null;
      const key = [t, trade, price, fm ? fm[1] : '', ex || (pyv ? pyv + '평' : '')].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, t, trade, price, ex: ex && ex < 200 ? ex : null, sup, pyv, floor: fm ? fm[1] : '' });
    }
    return out;
  }

  // 페이지 제목 "잠실엘스 : 네이버페이 부동산" → "잠실엘스"
  function cleanTitle(t) {
    return String(t || '').split(/\s[:|\-–]\s/)[0].replace(/\s*-?\s*네이버.*$/, '').trim();
  }

  const api = { parseDealRows, groupTypeNumbers, mergeArts, extractGroups, repNumbers, extractPyeongGroups, extractPyeongTypes, pyeongNumbers, money, extractTax, PYS, findComplexId, parsePrice, fmt, extract, extractDeals, median, snapshot, hasMore, bandOf, summarize, cleanTitle, holdingTax, midFloorTax, REAL_RATIO };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Naver = api;
})(this);
