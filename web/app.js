// 관심 단지 시세 – 화면 로직. 네트워크는 안드로이드 쪽 window.Land 가 대신 한다(CORS 없음).
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'apt-price-v1';
  const APPVER = '0.22.0';
  const M = 'https://m.land.naver.com';
  const MAX_ARTS = 700;
  let items = load();
  let formPys = [33];
  const oneHouse = true; // 보유세는 1세대 1주택 기준
  const manWon = w => Naver.fmt(Math.round(w / 10000));
  const busy = {};
  const session = {}; // 네이버 화면을 열어 둔 동안 모은 매물 {id: Map}
  const sessionDeals = {}; // 아직 목록에 없는 단지의 실거래 {id: [...]}
  const sessionTax = {};   // 아직 목록에 없는 단지의 네이버 공시가격·보유세 {id: [...]}

  // 면적 글자 → {ex, sup}.  "109/84㎡", "전용 84.9", "84A㎡", "115㎡"
  function areaOf(t) {
    const s = String(t || '');
    let m = s.match(/([\d.]+)\s*[A-Z]?\s*\/\s*([\d.]+)/);
    if (m) return { ex: parseFloat(m[2]), sup: parseFloat(m[1]) };
    m = s.match(/전용\s*(면적)?\s*([\d.]+)/);
    if (m) return { ex: parseFloat(m[2]), sup: null };
    m = s.match(/([\d.]+)/);
    if (m) { const n = parseFloat(m[1]); return n > 100 ? { ex: null, sup: n } : { ex: n, sup: null }; }
    return null;
  }

  // 지금 네이버 화면이 열려 있는 항목 (그 화면에서 들어온 매물·실거래·보유세는 이 항목에만 넣는다)
  let activeUid = null;
  function targetOf(cid) {
    const a = activeUid && byUid(activeUid);
    if (a && a.id === cid) return a;
    const same = items.filter(x => x.id === cid);
    return same.length === 1 ? same[0] : null; // 같은 단지 항목이 여럿인데 어느 것인지 모르면 넣지 않는다
  }

  // 네이버 공시가격·보유세 기록: it.ntax = {33: {gongsi, prop, jong, total, at}, '?': {...}}
  function mergeTax(it, rows) {
    it.ntax = it.ntax || {};
    for (const r of rows) {
      const b = (r.ex || r.sup) ? Naver.bandOf({ ex: r.ex || null, sup: r.sup || null }) : '?';
      if (b == null) continue;
      const cur = it.ntax[b] || {};
      for (const k of ['gongsi', 'prop', 'jong', 'total']) if (r[k] != null) cur[k] = r[k];
      cur.at = Date.now();
      it.ntax[b] = cur;
    }
  }
  function applyTax(cid, rows) {
    if (!rows.length) return;
    const it = targetOf(cid);
    if (it) {
      const mine = rows.filter(r => !(r.ex || r.sup) || Naver.bandOf({ ex: r.ex || null, sup: r.sup || null }) === it.py);
      if (mine.length) { mergeTax(it, mine); save(); render(); }
    } else sessionTax[cid] = (sessionTax[cid] || []).concat(rows);
  }

  // ---- 네이버 연결 정보 (문제 해결용) ----
  const diagLog = {}; // {id: {page, apis:[]}}
  function diagFor(cid) { return diagLog[cid] || (diagLog[cid] = { page: null, apis: [] }); }
  function logApi(cid, url, j, types, arts) {
    const d = diagFor(cid);
    let path = url; try { const u = new URL(url); path = u.host.split('.')[0] + u.pathname; } catch (e) {}
    const keys = j && typeof j === 'object' ? Object.keys(j.result && typeof j.result === 'object' ? j.result : j).slice(0, 8).join(',') : '';
    d.apis.unshift(`${path} · 키[${keys}] · 평형번호 ${types} · 매물 ${arts}`);
    d.apis = d.apis.slice(0, 15);
  }
  // 네이버 화면의 평형 링크(…articlePyeongTypeNumbers=N) 와 글자(84A㎡ 등)로 평형 번호 알아내기
  window.__diag = (cid, json) => {
    if (!cid) return;
    let o; try { o = JSON.parse(json); } catch (e) { return; }
    diagFor(cid).page = { at: Date.now(), url: o.u, links: o.links || [], chips: o.chips || [], areaHtml: o.areaHtml || '', simHtml: o.simHtml || '' };
    const types = [];
    for (const l of o.links || []) {
      const m = String(l.h || '').match(/PyeongTypeNumbers?=(\d+)(?:[,&]|$)/i);
      if (!m) continue;
      const t = String(l.t || '');
      const pm = t.match(/(\d{2})\s*평/);
      const a = areaOf(t);
      if (pm) types.push({ no: +m[1], ex: null, sup: +pm[1] * 3.3058 });
      else if (a) types.push({ no: +m[1], ex: a.ex, sup: a.sup });
    }
    if (types.length) onTypes(cid, types);
    if (detailId && (byUid(detailId) || {}).id === cid) renderDetail();
  };

  // 유사면적 그룹을 처음 알게 되면, 고른 평형 그룹으로 한 번 다시 연다
  function onGroups(cid, groups) {
    const same = items.filter(x => x.id === cid);
    sessionGroups[cid] = groups;
    let changed = false;
    for (const it0 of same) { if (JSON.stringify(it0.pgroups || null) !== JSON.stringify(groups)) { it0.pgroups = groups; changed = true; } }
    if (changed) save();
    // '네이버에서 보기'로 연 항목이 평형 번호를 처음 알게 되면 그 평형만 보이게 한 번 다시 연다
    const it0 = naverOpen && naverOpen.uid && byUid(naverOpen.uid);
    if (it0 && it0.id === cid && !naverOpen.withPy && !rpa && Naver.groupTypeNumbers(it0.pgroups, [it0.py]).length) openItemNaver(it0);
  }

  function onTypes(cid, types) {
    const same = items.filter(x => x.id === cid);
    if (!same.length) { sessionPtypes[cid] = (sessionPtypes[cid] || []).concat(types); return; }
    let ch = false;
    for (const it0 of same) if (mergePtypes(it0, types)) ch = true;
    if (ch) save();
  }

  // 시세 탭 화면에서 읽은 실거래 줄
  let curPassPy = null; // 지금 업데이트 중인 평형 (줄에 면적이 없으면 이 평형으로 본다)
  const dealDiag = {};
  window.__dealsDom = (cid, json) => {
    if (!cid) return;
    let o; try { o = JSON.parse(json); } catch (e) { return; }
    const it = targetOf(cid);
    const py = it ? it.py : curPassPy;
    const exOf = { 25: 59.9, 30: 74.9, 33: 84.9, 40: 114.9 };
    const ar = o.area || null;
    const d = it ? (dealDiag[it.uid] = it.dd = { at: Date.now(), api: it.dd && it.dd.api }) : diagFor(cid); // 실거래 진단은 항목(평형)마다 따로, 앱을 다시 열어도 남게 저장
    d.area = ar;
    // 시세 화면이 다른 평형을 보여 주고 있으면 그 줄은 이 항목 것이 아니다
    if (ar && ar.band && py && ar.band !== py) { d.dealRows = (o.rows || []).slice(0, 6); d.dealParsed = 0; d.dealTotal = (o.rows || []).length; d.dealFor = `버림(화면이 ${ar.sel || ar.clicked || ''} 평형)`; lastDom[cid] = Date.now(); save(); return; }
    const deals = Naver.parseDealRows(o.rows, { trade: '매매', ex: py ? exOf[py] : null }).map(x => Object.assign(x, { src: 'dom' }));
    d.dealRows = (o.rows || []).slice(0, 6);
    d.dealParsed = deals.length;
    d.dealTotal = (o.rows || []).length;
    d.dealFor = it ? `${it.name} ${it.py}평` : '모름';
    lastAny[cid] = Date.now();
    lastDom[cid] = Date.now();
    if (!deals.length) { save(); return; }
    // 화면 글자의 실거래 줄은 전월세가 섞이고 연도가 없어서 넣지 않는다. 실거래는 네이버 실거래 목록 응답(onRealPrice)으로만 받는다.
    save();
  };
  function dealFits(x, py) {
    if (x.ex == null && x.sup == null) return true;
    return Naver.bandOf(x) === py; // '평'으로 적힌 줄은 공급평으로 본다
  }

  // 네이버 화면에 보인 공시가격·보유세 (글자에서 읽은 값)
  window.__taxInfo = (cid, json) => {
    if (!cid) return;
    let o; try { o = JSON.parse(json); } catch (e) { return; }
    const a = areaOf(o.area) || {};
    const row = { ex: a.ex || null, sup: a.sup || null };
    for (const k of ['gongsi', 'prop', 'jong', 'total']) if (o[k]) row[k] = Naver.money(o[k], k !== 'gongsi');
    applyTax(cid, [row]);
  };
  const DAY = 86400000;
  // 매매 + 고른 평형(단지의 평형 번호를 알면) 으로 여는 새 네이버 주소
  // 매매 + 고른 평형 그룹. 그룹의 '대표 번호'만 넣어야 네이버가 유사면적 묶기를 유지한다
  // (세부 평형 번호를 넣으면 묶기가 풀린다)
  const naverUrl = it => {
    const nums = Naver.groupTypeNumbers(it.pgroups, [it.py]);
    return `https://fin.land.naver.com/complexes/${it.id}?tab=article&articleTradeTypes=A1&articleSortingType=PRICE_ASC` +
      (nums.length ? `&articlePyeongTypeNumbers=${nums.join('-')}` : '');
  };
  let naverOpen = null; // {id, withPy} 지금 네이버 화면에 열린 단지
  const sessionPtypes = {};
  const sessionGroups = {};
  function mergePtypes(it, types) {
    const m = new Map((it.ptypes || []).map(t => [t.no, t]));
    let added = false;
    for (const t of types) if (!m.has(t.no)) { m.set(t.no, t); added = true; }
    it.ptypes = [...m.values()].sort((a, b) => a.no - b.no);
    return added;
  }
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // 호가 기록: 평형별 하루 1개 (같은 날은 덮어씀), 1년치만
  function record(it) {
    if (!it.arts) return;
    const d = today();
    it.hist = (it.hist || []).filter(h => !(h.d === d));
    for (const r of Naver.snapshot(it.arts, [it.py])) it.hist.push({ d, py: r.py, s: r.s, j: r.j });
    const cut = Date.now() - 366 * DAY;
    it.hist = it.hist.filter(h => Date.parse(h.d) >= cut);
  }
  function mergeDeals(it, deals) {
    const m = new Map((it.deals || []).map(x => [x.key, x]));
    for (const x of deals) m.set(x.key, x);
    const cut = Date.now() - 3 * 366 * DAY; // 실거래는 3년치
    it.deals = [...m.values()].filter(x => x.t >= cut).sort((a, b) => b.t - a.t).slice(0, 500);
  }

  // 항목 하나 = '단지 + 평형'. 같은 단지라도 평형이 다르면 완전히 별개로 다룬다.
  //   uid: '단지번호-평형' (예: 22746-33), id: 네이버 단지번호, py: 평형, pys: [py] (옛 코드와 맞추려고 남김)
  function uidOf(id, py) { return `${id}-${py}`; }
  function load() {
    let a; try { a = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { a = []; }
    const out = [];
    for (const it of a) {
      delete it.rows;
      if (it.deals) it.deals = it.deals.filter(x => x.src === 'api');
      if (it.uid && it.py) {
        it.pys = [it.py];
        if (it.arts) it.arts = it.arts.filter(a => Naver.bandOf(a) === it.py); // 평형 나누는 기준이 바뀌어도 그 평형 매물만
        out.push(it); continue;
      }
      // 예전 형식(한 단지에 평형 여러 개)은 평형마다 따로 나눈다
      const pys = Array.isArray(it.pys) && it.pys.length ? it.pys : [33];
      for (const py of pys) {
        const c = JSON.parse(JSON.stringify(it));
        c.py = py; c.pys = [py]; c.uid = uidOf(it.id, py);
        c.arts = (it.arts || []).filter(x => Naver.bandOf(x) === py);
        c.hist = (it.hist || []).filter(h => h.py === py);
        c.deals = (it.deals || []).filter(x => Naver.bandOf(x) === py || (x.ex == null && x.sup == null && pys.length === 1));
        if (c.ntax) c.ntax = { [py]: it.ntax[py], '?': pys.length === 1 ? it.ntax['?'] : undefined };
        delete c.upd;
        if (!out.some(x => x.uid === c.uid)) out.push(c);
      }
    }
    // 평형 기준을 공급평으로 바꾸면서(0.19.4) 예전 기준으로 받은 실거래는 한 번 비운다 (다음 업데이트 때 다시 받음)
    try {
      if (!localStorage.getItem('apt-band3')) { for (const it of out) it.deals = []; localStorage.setItem('apt-band3', '1'); }
    } catch (e) {}
    return out;
  }
  function byUid(uid) { return items.find(x => x.uid === uid); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {} }
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---- 안드로이드 브리지 ----
  const pending = {};
  let seq = 0;
  window.__landDone = (id, status, body, finalUrl) => {
    const p = pending[id]; if (!p) return;
    delete pending[id];
    p({ status, body, url: finalUrl });
  };
  function get(url) {
    if (window.Land) return new Promise(res => { const id = 'r' + (++seq); pending[id] = res; window.Land.get(id, url); });
    return fetch(url).then(async r => ({ status: r.status, body: await r.text(), url: r.url }), () => ({ status: 0, body: '', url }));
  }
  function openItemNaver(it) {
    const url = naverUrl(it);
    activeUid = it.uid;
    naverOpen = { id: it.id, uid: it.uid, withPy: /articlePyeongTypeNumbers/.test(url) };
    openNaver(url, it.id, [it.py]);
  }
  function openNaver(url, cid, pys) {
    if (cid) session[cid] = new Map();
    if (!cid) activeUid = null; // '찾아 추가'처럼 항목 없이 열 때
    const p = (pys || []).join(',');
    if (window.Land) window.Land.openNaver(url, cid || '', p); else window.open(url, '_blank');
  }

  // 실거래 응답의 주소에 든 평형 번호 → 평형형(25/30/33/40)
  function bandsInUrl(it, url) {
    let q; try { q = new URL(url).searchParams; } catch (e) { return []; }
    const nos = [];
    for (const [k, v] of q) if (/pyeong|ptp|areaNo|typeNo/i.test(k)) for (const x of String(v).split(/[-,]/)) { const n = parseInt(x, 10); if (n > 0) nos.push(n); }
    const types = (it.ptypes || []).concat(...(it.pgroups || []).map(g => g.types));
    return [...new Set(nos.map(n => { const t = types.find(t => t.no === n); return t ? Naver.bandOf({ ex: t.ex, sup: t.sup }) : null; }).filter(x => x != null))];
  }
  function onRealPrice(cid, url, j, body) {
    const it = targetOf(cid); if (!it) return;
    const deals = Naver.extractDeals(j, url).filter(x => x.trade === '매매').map(x => Object.assign(x, { src: 'api' }));
    const bands = bandsInUrl(it, url);
    const dd = it.dd || (it.dd = {});
    const scr = dealDiag[it.uid] && dealDiag[it.uid].area;
    let ok, why;
    if (bands.length) { ok = bands.every(b => b === it.py); why = '주소 평형 ' + bands.join(',') + '평형'; }
    else { ok = !!(scr && scr.band === it.py); why = ok ? '시세 화면 평형 일치' : '평형을 알 수 없어 버림'; }
    let path = url; try { const u = new URL(url); path = u.pathname + u.search; } catch (e) {}
    dd.api = (dd.api || []).filter(r => r.p !== path);
    const yr = deals.filter(x => x.t >= Date.now() - 3 * 366 * DAY).length;
    dd.api.unshift({ p: path.slice(0, 220), n: deals.length + (yr < deals.length ? `(3년 안 ${yr})` : ''), ok, why, b: body.slice(0, 300) });
    dd.api = dd.api.slice(0, 10);
    lastAny[cid] = Date.now(); lastDom[cid] = Date.now();
    if (ok && deals.length) mergeDeals(it, deals);
    save(); render(); if (graphId === it.uid) drawGraph();
  }

  // 네이버 화면에서 매물 목록을 불러올 때마다 들어온다
  window.__captured = (cid, url, body) => {
    let j; try { j = JSON.parse(body); } catch (e) { return; }
    cid = cid || Naver.findComplexId(url, '');
    if (!cid) return;
    if (!/gfp|auth\/mount|community/i.test(url)) lastAny[cid] = Date.now();
    if (/article\/list/i.test(url)) { const r0 = j.result || j; hasMore[cid] = r0.hasNextPage === true || r0.moreDataYn === 'Y'; }
    let types = Naver.extractPyeongTypes(j);
    if (/front-api\/.*pyeong/i.test(url) && !/realPrice/i.test(url)) {
      types = types.concat(Naver.extractPyeongGroups(j));
      const groups = Naver.extractGroups(j);
      if (groups.length) onGroups(cid, groups);
      diagFor(cid).groupsRaw = body.slice(0, 2500); // 문제 해결용 원본 일부
    }
    if (/article\/list/i.test(url) && !diagFor(cid).itemRaw) {
      const first = (j.result && j.result.list || j.list || [])[0];
      if (first) diagFor(cid).itemRaw = JSON.stringify(first).slice(0, 900);
    }
    logApi(cid, url, j, types.length, Naver.extract(j).length);
    // 시세·실거래처럼 아직 모르는 데이터는 원본 앞부분을 남겨 둔다 (문제 해결용)
    if (!/article\/list|pyeongGroups|nam\/gfp|auth\/mount|community|gfp/i.test(url)) {
      const d = diagFor(cid);
      let path = url; try { const u = new URL(url); path = u.pathname + (u.search ? u.search.slice(0, 80) : ''); } catch (e) {}
      d.raw = (d.raw || []).filter(r => r.p !== path);
      d.raw.unshift({ p: path, b: body.slice(0, 1200), deals: Naver.extractDeals(j, url).length });
      d.raw = d.raw.slice(0, 6);
    }
    if (types.length) onTypes(cid, types); // 평형 번호를 처음 알게 되면 고른 평형 주소로 다시 연다
    // 실거래 목록 응답(…/realPrice…, 요약·최고/최저 제외)은 평형 번호를 확인해서 그 평형 항목에만 넣는다
    if (/realPrice|real-price|realprice/i.test(url) && !/summary/i.test(url)) onRealPrice(cid, url, j, body);
    applyTax(cid, Naver.extractTax(j));
    const arts = Naver.extract(j);
    if (!arts.length) return;
    lastCap[cid] = Date.now();
    const m = session[cid] || (session[cid] = new Map());
    for (const a of arts) m.set(a.key, a);
    const it = targetOf(cid);
    if (it) {
      // 이 항목의 평형 매물만 남겨서, 받은 거래유형(매매/전세)만 바꾼다
      const mine = [...m.values()].filter(a => Naver.bandOf(a) === it.py);
      if (!mine.length) return;
      it.arts = Naver.mergeArts((it.arts || []).filter(a => Naver.bandOf(a) === it.py), mine).slice(0, MAX_ARTS);
      it.at = Date.now(); it.src = '네이버 화면'; it.err = '';
      record(it); save(); render();
    }
  };

  window.__addFromNaver = (id, title) => {
    const name = Naver.cleanTitle(title) || ('단지 ' + id);
    const m = session[id];
    addComplex(id, name, formPys.slice(), m && m.size ? [...m.values()] : null);
  };

  // ---- 전체 업데이트: 단지마다 네이버 화면을 열어 매물을 받고 다음 단지로 ----
  const lastCap = {}; // {id: 마지막으로 매물 목록을 받은 시각}
  const lastAny = {}; // {id: 마지막으로 아무 데이터나 받은 시각}
  const lastDom = {}; // {id: 시세 탭 화면 줄을 마지막으로 받은 시각}
  const hasMore = {}; // {id: 네이버 매물 목록에 다음 페이지가 더 있는지}
  let rpa = null;
  // 거래유형을 정하지 않고 열어서 매매·전세 매물을 함께 받는다 (전세 호가도 채우려고)
  // 낮은 가격순(PRICE_ASC)으로 열어야 최저가 매물이 맨 앞에 와서 빠지지 않는다. 매매·전세는 따로 연다
  const plainNaverUrl = (it, trade) => `https://fin.land.naver.com/complexes/${it.id}?tab=article&articleTradeTypes=${trade}&articleSortingType=PRICE_ASC`;
  window.__naverClosed = () => { if (rpa) rpa.stop = true; };

  // 한 번 열어서 그 거래유형 매물을 받는다. 받은 건수를 돌려준다
  async function onePass(it, code, label, msg, py) {
    activeUid = it.uid;
    if (window.Land.status) window.Land.status(`${msg} · ${py ? py + '평 ' : ''}${label}`);
    const b0 = lastCap[it.id] || 0;
    // 평형을 알면 그 평형만 고른 화면으로 연다 → 그 평형의 최저가 매물이 맨 앞에 온다
    const nums = py ? Naver.groupTypeNumbers(it.pgroups, [py]) : [];
    curPassPy = py || null;
    const url = plainNaverUrl(it, code) + (nums.length ? `&articlePyeongTypeNumbers=${nums.join('-')}` : '');
    hasMore[it.id] = true;
    openNaver(url, it.id, ['scroll']); // 화면을 내려 매물을 끝까지 받게
    activeUid = it.uid;
    naverOpen = { id: it.id, uid: it.uid, withPy: true };
    const t0 = Date.now();
    while (!rpa.stop && Date.now() - t0 < 40000) {
      await sleep(150);
      const lc = lastCap[it.id] || 0, idle = Date.now() - lc;
      if (lc > b0 && !hasMore[it.id] && idle > 500) break; // 마지막 페이지까지 받았으면 바로 다음으로
      if (lc > b0 && idle > 3000) break;                     // 더 있다는데 3초째 안 오면 그만
      if (lc <= b0 && Date.now() - t0 > 9000) break;         // 9초 동안 하나도 못 받으면 건너뜀
    }
    const m = session[it.id];
    return m ? [...m.values()].filter(a => a.trade === label && (!py || Naver.bandOf(a) === py)).length : 0;
  }

  // 항목 하나 업데이트: 그 평형만 고른 화면에서 매매·전세·실거래를 받는다
  async function updateOne(it, msg) {
    it.upd = { at: Date.now() };
    // 평형 묶음 번호를 아직 모르면 한 번 열어서 알아낸다 (같은 단지 다른 항목이 이미 알면 그걸 쓴다)
    if (!(it.pgroups && it.pgroups.length) && sessionGroups[it.id]) it.pgroups = sessionGroups[it.id];
    if (!(it.pgroups && it.pgroups.length)) {
      await onePass(it, 'A1', '매매', msg, null);
    }
    const sizes = [it.py];
    const dealsBefore = (it.deals || []).length;
    for (const py of sizes) {
      for (const [code, label] of [['A1', '매매'], ['B1', '전세']]) {
        if (rpa.stop) return;
        it.upd[label] = await onePass(it, code, label, msg, py);
      }
      // 이 평형을 고른 화면에서 '시세' 탭을 눌러 실거래를 읽는다
      if (!rpa.stop && window.Land.clickNaverTab) {
        if (window.Land.status) window.Land.status(`${msg} · ${py ? py + '평 ' : ''}실거래가`);
        curPassPy = py || null;
        const nos = Naver.groupTypeNumbers(it.pgroups, [py]);
        window.Land.clickNaverTab('시세|' + py + (nos.length ? '|' + nos.join('-') + '|' + it.id : ''));
        // 화면의 실거래 줄이 들어오고(더보기로 늘어날 수 있음) 2.5초 동안 더 안 늘면 다음으로. 최대 14초
        const t1 = Date.now(), dom0 = lastDom[it.id] || 0;
        while (!rpa.stop && Date.now() - t1 < 14000) {
          await sleep(200);
          const ld = lastDom[it.id] || 0;
          if (ld > dom0 && Date.now() - ld > 2500) break;
        }
      }
    }
    it.dealsGot = (it.deals || []).length - dealsBefore;
  }

  async function runUpdate(list) {
    if (rpa || !list.length) return;
    if (!window.Land) { showMsg('휴대폰 앱에서만 할 수 있어요.'); return; }
    rpa = { stop: false };
    let done = 0;
    render();
    for (let i = 0; i < list.length && !rpa.stop; i++) {
      const it = list[i];
      const msg = list.length > 1 ? `업데이트 중 ${i + 1}/${list.length} · ${it.name} ${it.py}평` : `${it.name} ${it.py}평 업데이트 중`;
      if (window.Land.status) window.Land.status(msg);
      const before = lastCap[it.id] || 0;
      // 매매, 전세를 차례로 '낮은 가격순'으로 연다. 평형은 고르지 않는다 (앱이 평형별로 나눠 계산)
      await updateOne(it, msg);
      if ((lastCap[it.id] || 0) > before) done++;
    }
    // 매매나 전세를 하나도 못 받은 단지는 마지막에 한 번 더 (조금 천천히)
    const zeroKeys = it => Object.keys(it.upd || {}).filter(k => k !== 'at' && !it.upd[k]);
    const retry = list.filter(it => zeroKeys(it).length);
    for (let i = 0; i < retry.length && !rpa.stop; i++) {
      const it = retry[i];
      for (const k of zeroKeys(it)) {
        if (rpa.stop) break;
        if (k !== '매매' && k !== '전세') continue;
        await sleep(800);
        it.upd[k] = await onePass(it, k === '매매' ? 'A1' : 'B1', k, `다시 시도 ${i + 1}/${retry.length} · ${it.name} ${it.py}평`, it.py);
      }
    }
    const stopped = rpa.stop;
    rpa = null;
    save();
    if (!stopped && list.length === items.length && done > 0) { try { localStorage.setItem('apt-lastfull', String(Date.now())); } catch (e) {} }
    if (window.Land.status) window.Land.status('');
    if (!stopped && window.Land.closeNaver) window.Land.closeNaver();
    const dealSum = list.reduce((n, it) => n + Math.max(0, it.dealsGot || 0), 0);
    const dealNote = dealSum ? ` 실거래 ${dealSum}건도 새로 받았어요.` : ' 실거래는 아직 못 읽었어요(네이버 연결 정보에 원본이 기록돼요).';
    activeUid = null;
    showMsg((stopped ? `업데이트를 멈췄어요. ${done}개는 최신 가격으로 바뀌었어요.`
      : done === list.length ? (list.length > 1 ? `${done}개 모두 최신 가격으로 바꿨어요.` : '')
      : `${list.length}개 중 ${done}개만 바꿨어요. 나머지는 네이버에서 매물을 받지 못했어요.`) + dealNote
      + (() => {
        const miss = list.map(it => [it, Object.keys(it.upd || {}).filter(k => k !== 'at' && !it.upd[k])]).filter(x => x[1].length);
        return miss.length ? ` 매물이 없거나 못 받은 것: ${miss.map(([it, ks]) => `${it.name} ${it.py}평(${ks.join('·')})`).join(', ')}` : '';
      })());
    render();
  }

  function showMsg(t) { const m = $('#msg'); m.textContent = t || ''; m.hidden = !t; }
  function when(t) { if (!t) return ''; const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

  // ---- 단지 찾기 ----
  async function searchId(name) {
    const r = await get(M + '/search/result/' + encodeURIComponent(name));
    if (r.status >= 200 && r.status < 400) return Naver.findComplexId(r.url, r.body);
    return null;
  }

  // 평형마다 별개 항목으로 추가한다. 같은 단지·같은 평형이 이미 있으면 건너뛴다
  function addComplex(id, name, pys, arts) {
    showMsg('');
    const added = [], dup = [];
    for (const py of pys.slice().sort((a, b) => b - a)) {
      const uid = uidOf(id, py);
      if (byUid(uid)) { dup.push(py); continue; }
      const same = items.find(x => x.id === id); // 같은 단지 다른 평형이 있으면 이름·평형 번호만 빌린다
      const it = { uid, id, py, pys: [py], name: same ? same.name : name, added: Date.now() };
      if (same && same.pgroups) it.pgroups = same.pgroups;
      if (same && same.ptypes) it.ptypes = same.ptypes;
      if (sessionGroups[id]) it.pgroups = sessionGroups[id];
      if (sessionPtypes[id]) mergePtypes(it, sessionPtypes[id]);
      const mine = (arts || []).filter(a => Naver.bandOf(a) === py);
      if (mine.length) { it.arts = mine.slice(0, MAX_ARTS); it.at = Date.now(); it.src = '네이버 화면'; record(it); }
      if (sessionDeals[id]) mergeDeals(it, sessionDeals[id].filter(x => dealFits(x, py)));
      if (sessionTax[id]) mergeTax(it, sessionTax[id].filter(r => !(r.ex || r.sup) || Naver.bandOf({ ex: r.ex || null, sup: r.sup || null }) === py));
      items.unshift(it); added.push(it);
    }
    save(); render();
    if (dup.length) showMsg(`${name} ${dup.join('·')}평형은 이미 목록에 있어요.`);
    // 새로 넣은 항목은 바로 네이버에서 시세를 받아온다
    const need = added.filter(it => !it.arts);
    if (need.length && window.Land) runUpdate(need);
  }

  // ---- 시세 불러오기 (자동) ----
  async function articles(id, trade) {
    const out = [];
    for (let page = 1; page <= 3; page++) {
      const url = `${M}/complex/getComplexArticleList?hscpNo=${id}&tradTpCd=${trade}&order=prc&showR0=N&page=${page}`;
      const r = await get(url);
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      let j; try { j = JSON.parse(r.body); } catch (e) { throw new Error('응답 형식'); }
      out.push(...Naver.extract(j));
      if (!Naver.hasMore(j)) break;
      await sleep(350);
    }
    return out;
  }

  // ---- 화면 ----
  const chips = (pys, attr) => Naver.PYS.map(p =>
    `<button type="button" class="chip${pys.includes(p) ? ' on' : ''}" ${attr}="${p}" aria-pressed="${pys.includes(p)}">${p}평</button>`).join('');

  function renderForm() { $('#pyForm').innerHTML = chips(formPys, 'data-fp'); }

  // 목록 한 줄에 쓸 짧은 가격 범위: "25~26.5억"
  function shortRange(x) {
    if (!x.n) return '-';
    if (x.lo === x.hi) return Naver.fmt(x.lo);
    if (x.lo >= 10000) return (Math.round(x.lo / 100) / 100) + '~' + Naver.fmt(x.hi);
    return Naver.fmt(x.lo) + '~' + Naver.fmt(x.hi);
  }

  // ---- 첫 화면: 단지마다 한 줄 ----
  function render() {
    const nCx = new Set(items.map(x => x.id)).size;
    $('#cnt').textContent = items.length ? (nCx < items.length ? `${nCx}개 단지 · ${items.length}개 평형` : `${items.length}개 단지`) : '';
    $('#rpa').hidden = !items.length;
    $('#cmpBtn').hidden = items.length < 2;
    $('#rpa').disabled = !!rpa;
    $('#rpa').textContent = rpa ? '업데이트 중…' : '전체 업데이트';
    const L = $('#list');
    if (!items.length) {
      L.innerHTML = '<div class="empty">아직 단지가 없어요.<br>단지명과 평형을 고르고 추가해 보세요.</div>';
    } else {
      L.innerHTML = `<table class="sum"><thead><tr><th>단지</th><th>매매 호가</th><th>전세 호가</th><th>보유세</th></tr></thead><tbody>${items.map(it => {
        const py = it.py;
        const r = it.arts ? Naver.summarize(it.arts, [py])[0] : null;
        const b = busy[it.uid];
        const sale = b ? '<span class="spin"></span>' : r ? `<b>${esc(shortRange(r.sale))}</b>` : '<i>-</i>';
        const jeon = b ? '' : r ? esc(shortRange(r.jeonse)) : '<i>-</i>';
        const tr = b ? null : taxRow(it, py);
        const tax = b ? '' : tr && tr.total != null ? esc(Naver.fmt(tr.total)) : '<i>-</i>';
        const sub = `${py}평형${it.at ? ' · ' + esc(when(it.at).split(' ')[0]) : it.err ? ' · 시세 없음' : ''}`;
        return `<tr data-uid="${esc(it.uid)}"><td><b class="nm">${esc(it.name)}</b><i>${sub}</i></td><td>${sale}</td><td>${jeon}</td><td>${tax}</td></tr>`;
      }).join('')}</tbody></table>`;
    }
    renderDetail();
    if (cmpOpen) renderCmp();
    if (typeof sched !== 'undefined') renderAuto();
  }

  // ---- 상세 화면 ----
  let detailId = null;
  function openDetail(uid) {
    detailId = uid;
    $('#detail').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#detail').scrollTop = 0;
    renderDetail();
  }
  function closeDetail() { detailId = null; $('#detail').hidden = true; document.body.style.overflow = ''; }

  function renderDetail() {
    if (!detailId) return;
    const it = byUid(detailId);
    if (!it) { closeDetail(); return; }
    $('#dTitle').textContent = `${it.name} ${it.py}평형`;
    const b = busy[it.uid];
    let body = '';
    if (b) body = '<div class="st"><span class="spin"></span>네이버 부동산에서 불러오는 중…</div>';
    else if (it.err) body = `<div class="st err">${esc(it.err)}</div>`;
    if (it.arts && !b) {
      const rows = Naver.summarize(it.arts, [it.py]);
      body += `<table><thead><tr><th>평형</th><th>매매 호가</th><th>전세 호가</th></tr></thead><tbody>${rows.map(r =>
        `<tr><td><b>${r.py}평형</b>${r.areas ? `<br><i>${esc(r.areas)}</i>` : ''}</td>
         <td><b>${esc(r.sale.range)}</b>${r.sale.n ? `<i>${r.sale.n}건</i>` : ''}</td>
         <td>${esc(r.jeonse.range)}${r.jeonse.n ? `<i>${r.jeonse.n}건</i>` : ''}</td></tr>`).join('')}</tbody></table>`;
      body += `<div class="st">${[esc(when(it.at)) + ' 기준', esc(it.src || '')].filter(Boolean).join(' · ')}</div>`;
      body += taxBlock(it, [it.py]);
    }
    $('#dBody').innerHTML = `<article class="card" data-uid="${esc(it.uid)}">
      <div class="top"><div><small>단지번호 ${esc(it.id)} · ${it.py}평형</small></div><button class="x" data-a="del" aria-label="목록에서 삭제">×</button></div>
      ${body}
      <div class="acts"><button class="go" data-a="go" ${rpa ? 'disabled' : ''}>새로고침</button><button class="nv" data-a="nv">네이버에서 보기</button><button class="gr" data-a="gr">그래프로 보기</button></div>
    </article>${diagBlock(it)}`;
  }

  // 문제 해결용 기록: 중요한 줄을 먼저, 긴 원본 데이터는 맨 뒤에
  function diagText(it) {
    const d0 = diagLog[it.id], d = Object.assign({}, d0 || { apis: [] }, dealDiag[it.uid] || it.dd || { area: null, dealRows: null });
    const lines = [
      `[단지 시세 ${APPVER} 진단] ${it.name} ${it.py}평형 (단지번호 ${it.id}) · ${when(Date.now())}`,
      `저장된 실거래: ${(it.deals || []).length}건 · 매물: ${(it.arts || []).length}건`,
    ];
    if (it.upd) lines.push(`마지막 업데이트(${when(it.upd.at)}): ${Object.keys(it.upd).filter(k => k !== 'at').map(k => `${k} ${it.upd[k]}건`).join(', ')}`);
    if (d && d.area) lines.push(`시세 화면 면적 단추: ${(d.area.labels || []).join(', ') || '없음'}${d.area.clicked ? ' · 누름 ' + d.area.clicked : ''}${d.area.sel ? ' · 선택됨 ' + d.area.sel : ''}${d.area.note ? ' · ' + d.area.note : ''}`);
    if (d && d.dealRows) lines.push(`시세 탭에서 읽은 줄 ${d.dealTotal || d.dealRows.length}개 중 ${d.dealParsed}건 인식 → ${d.dealFor || ''}:`, ...d.dealRows);
    else lines.push('시세 탭에서 읽은 줄: 없음');
    if (d.at) lines.push(`(시세 탭 기록 시각 ${when(d.at)})`);
    const apis = (dealDiag[it.uid] && dealDiag[it.uid].api) || (it.dd && it.dd.api) || [];
    if (apis.length) { lines.push('실거래 응답:'); for (const r of apis) lines.push(`▶ ${r.p} · ${r.n}건 · ${r.ok ? '넣음' : '안 넣음'}(${r.why})`, r.b); }
    else lines.push('실거래 응답: 없음');
    lines.push(
      `평형 번호: ${(it.ptypes || []).map(t => t.no + '=' + (t.sup ? '공급' + (t.sup / 3.3058).toFixed(1) + '평' : '') + (t.ex ? '/전용' + Math.round(t.ex) : '')).join(', ') || '아직 모름'}`,
      `유사면적 그룹: ${(it.pgroups || []).map(g => g.name + '=' + g.rep + '[' + g.types.map(t => t.no + ':' + (t.sup ? (t.sup / 3.3058).toFixed(1) + '평' : '?') + '/' + (t.ex ? Math.round(t.ex) + '㎡' : '?')).join(' ') + ']').join(', ') || '아직 모름'}`,
      `고른 그룹 평형 번호: ${Naver.groupTypeNumbers(it.pgroups, [it.py]).join('-') || '없음'}`,
      `여는 주소: ${naverUrl(it)}`,
    );
    const bands = {};
    for (const a of it.arts || []) { const k = a.sup ? (a.sup / 3.3058).toFixed(0) + '평' : (a.ex ? '전용' + Math.round(a.ex) : '?'); bands[k] = (bands[k] || 0) + 1; }
    lines.push(`저장된 실거래: ${(it.deals || []).slice(0, 8).map(x => { const t = new Date(x.t); return `${t.getUTCFullYear() % 100}.${t.getUTCMonth() + 1}.${t.getUTCDate()} ${Naver.fmt(x.price)}${x.floor ? ' ' + x.floor + '층' : ''}${x.pyv ? ' ' + x.pyv + '평' : ''}`; }).join(' / ') || '없음'}`);
    lines.push(`저장된 매물 면적별: ${Object.keys(bands).map(k => k + ' ' + bands[k] + '건').join(', ') || '없음'}`);
    if (d && d.page) {
      lines.push(`화면 주소: ${d.page.url}`);
      lines.push(`면적 글자: ${d.page.chips.join(' | ') || '없음'}`);
      lines.push(`면적 선택 부분: ${d.page.areaHtml || '없음'}`);
      lines.push(`유사면적 부분: ${d.page.simHtml || '없음'}`);
    } else lines.push('화면 정보: 이번 실행에서 네이버에서 보기를 아직 안 열었어요');
    if (d && d.apis.length) lines.push('받은 데이터:', ...d.apis);
    if (d && d.groupsRaw) lines.push('평형 그룹 원본:', d.groupsRaw);
    if (d && d.itemRaw) lines.push('매물 1개 원본:', d.itemRaw);
    if (d && d.raw && d.raw.length) {
      lines.push('기타 데이터 원본:');
      for (const r of d.raw) lines.push(`▶ ${r.p} (실거래 ${r.deals}건 읽음)`, r.b);
    }
    return lines.join('\n');
  }
  function diagBlock(it) {
    return `<details class="diag"><summary>네이버 연결 정보 (문제 해결용)</summary>
      <button type="button" class="ghost copydiag" data-a="copy">한 번에 복사</button>
      <pre>${esc(diagText(it))}</pre></details>`;
  }
  async function copyText(t) {
    try { if (window.Land && window.Land.copy) { window.Land.copy(t); return true; } } catch (e) {}
    try { await navigator.clipboard.writeText(t); return true; } catch (e) {}
    try {
      const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (e) { return false; }
  }

  // 보유세: 네이버에서 본 값이 있으면 그 값, 없으면 중층 기준 추정
  function taxRow(it, py) {
    const nt = it.ntax || {};
    const n = nt[py] || nt['?'] || null;
    if (n && (n.prop != null || n.jong != null || n.total != null)) {
      const prop = n.prop, jong = n.jong;
      const total = n.total ?? ((prop ?? 0) + (jong ?? 0));
      return { py, src: 'naver', gongsi: n.gongsi, prop, jong, total, at: n.at };
    }
    if (n && n.gongsi) {
      const t = Naver.holdingTax(n.gongsi * 10000, oneHouse);
      return { py, src: 'gongsi', gongsi: n.gongsi, prop: Math.round(t.prop / 10000), jong: Math.round(t.jong / 10000), total: Math.round(t.total / 10000), at: n.at };
    }
    const r = it.arts ? Naver.midFloorTax(it.arts, py, oneHouse) : null;
    if (!r) return null;
    return { py, src: 'est', gongsi: Math.round(r.gongsi / 10000), prop: Math.round(r.tax.prop / 10000), jong: Math.round(r.tax.jong / 10000), total: Math.round(r.tax.total / 10000), mid: r };
  }

  function taxBlock(it, pys) {
    const rows = (pys || it.pys).slice().sort((a, b) => a - b).map(py => taxRow(it, py)).filter(Boolean);
    const head = `<h3>보유세 <small>연간 · 1세대 1주택 기준</small></h3>`;
    if (!rows.length) return `<section class="tax">${head}<div class="st">아직 값이 없어요. ‘네이버에서 보기’에서 이 단지의 공시가격이나 보유세가 나오는 부분을 열면 자동으로 기록돼요.</div></section>`;
    const f = v => v == null ? '-' : v === 0 ? '없음' : esc(Naver.fmt(v));
    const label = r => r.src === 'naver' ? `네이버 · ${esc(when(r.at).split(' ')[0])}` : r.src === 'gongsi' ? '네이버 공시가로 계산' : `추정 · ${r.mid.midOnly ? '중층' : '전체 층'} ${esc(Naver.fmt(r.mid.price))}`;
    const anyEst = rows.some(r => r.src !== 'naver');
    return `<section class="tax">${head}
      <table><thead><tr><th>평형</th><th>공시가격</th><th>재산세</th><th>종부세</th><th>합계</th></tr></thead><tbody>${rows.map(r =>
        `<tr><td><b>${r.py}평형</b><i class="${r.src === 'naver' ? 'nvsrc' : ''}">${label(r)}</i></td>
         <td>${f(r.gongsi)}</td><td>${f(r.prop)}</td><td>${f(r.jong)}</td><td><b>${f(r.total)}</b></td></tr>`).join('')}</tbody></table>
      <p class="st">‘네이버’ 표시는 앱 안 네이버 화면에서 읽어 기록한 값이에요. ${anyEst ? '나머지는 중층 매매 호가 중간값 × 69%(2026년 공시가격 현실화율)로 공시가격을 추정해 2026년 세율로 계산한 값이라 실제와 다를 수 있어요. ' : ''}‘네이버에서 보기’에서 공시가격이나 보유세 부분을 열면 그 값으로 바뀌어요.</p></section>`;
  }

  $('#pyForm').addEventListener('click', e => {
    const c = e.target.closest('[data-fp]'); if (!c) return;
    const p = +c.dataset.fp;
    formPys = formPys.includes(p) ? formPys.filter(x => x !== p) : formPys.concat(p).sort();
    if (!formPys.length) formPys = [p];
    renderForm();
  });

  $('#f').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#nm').value.trim(); if (!name) return;
    const btn = $('#addBtn'); btn.disabled = true; showMsg('');
    try {
      const id = await searchId(name);
      if (id) { $('#nm').value = ''; addComplex(id, name, formPys.slice(), null); }
      else {
        showMsg(`‘${name}’을(를) 바로 찾지 못했어요. 네이버 부동산 화면에서 단지를 열고 ‘이 단지 추가’를 눌러 주세요.`);
        openNaver(M + '/search/result/' + encodeURIComponent(name), '', formPys);
      }
    } finally { btn.disabled = false; }
  });
  $('#browse').addEventListener('click', () => openNaver(M + '/', '', formPys));
  $('#list').addEventListener('click', e => {
    const tr = e.target.closest('tr[data-uid]'); if (tr) openDetail(tr.dataset.uid);
  });
  $('#dClose').addEventListener('click', closeDetail);
  $('#rpa').addEventListener('click', () => runUpdate(items.slice()));
  $('#dBody').addEventListener('click', e => {
    const it = byUid(detailId); if (!it) return;
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'copy') {
      copyText(diagText(it)).then(ok => { b.textContent = ok ? '복사했어요 ✓' : '복사 실패'; setTimeout(() => { b.textContent = '한 번에 복사'; }, 2000); });
      return;
    }
    if (b.dataset.a === 'go') runUpdate([it]);
    if (b.dataset.a === 'nv') openItemNaver(it);
    if (b.dataset.a === 'gr') openGraph(it);
    if (b.dataset.a === 'del') {
      if (b.dataset.sure) {
        items = items.filter(x => x !== it);
        showMsg(`${it.name} ${it.py}평형을 목록에서 뺐어요.`);
        save(); closeDetail(); render();
      } else {
        b.dataset.sure = 1; b.textContent = '삭제?';
        b.style.fontSize = '14px'; b.style.color = 'var(--acc)'; b.style.minWidth = '64px';
        setTimeout(renderDetail, 3000);
      }
    }
  });

  // ---- 그래프 (최근 3개월) ----
  let graphId = null, gPy = 33, gTrade = '매매', gRange = '3m';
  const RANGES = { '10d': { label: '10일', days: 10 }, '3m': { label: '3개월', days: 91 }, '1y': { label: '1년', days: 365 }, '3y': { label: '3년', days: 1096 } };
  const NS = 'http://www.w3.org/2000/svg';

  function openGraph(it) {
    gPy = it.py;
    graphId = it.uid;
    $('#graph').hidden = false;
    document.body.style.overflow = 'hidden';
    drawGraph();
  }
  function closeGraph() { graphId = null; $('#graph').hidden = true; if (!detailId) document.body.style.overflow = ''; }
  window.__back = () => {
    if (graphId) { closeGraph(); return true; }
    if (detailId) { closeDetail(); return true; }
    if (cmpOpen) { closeCmp(); return true; }
    return false;
  };

  function dealsFor(it, py, trade) {
    return (it.deals || []).filter(x => x.trade === trade && (dealFits(x, py) && it.py === py || Naver.bandOf(x) === py));
  }

  function drawGraph() {
    const it = byUid(graphId); if (!it) { closeGraph(); return; }
    gPy = it.py;
    $('#gTitle').textContent = `${it.name} ${it.py}평형`;
    $('#gPys').innerHTML = '';
    $('#gTrades').innerHTML = ['매매', '전세'].map(t => `<button type="button" class="chip${t === gTrade ? ' on' : ''}" data-gt="${t}">${t}</button>`).join('');

    $('#gRanges').innerHTML = Object.keys(RANGES).map(k => `<button type="button" class="chip${k === gRange ? ' on' : ''}" data-gr="${k}">${RANGES[k].label}</button>`).join('');
    const R0 = RANGES[gRange];
    $('#gLabel').textContent = `최근 ${R0.label} 추이`;
    const now = Date.now(), from = now - R0.days * DAY;
    const key = gTrade === '매매' ? 's' : 'j';
    const ask = (it.hist || []).filter(h => h.py === gPy && h[key] != null).map(h => ({ t: Math.min(Date.parse(h.d + 'T12:00:00'), now), v: h[key] })).filter(p => p.t >= from).sort((a, b) => a.t - b.t);
    const deals = dealsFor(it, gPy, gTrade).filter(x => x.t >= from).sort((a, b) => a.t - b.t);
    // 지금 올라와 있는 매물을 등록일 위치에 (등록일 기준)
    const regs = (it.arts || []).filter(a => a.trade === gTrade && a.rt && Naver.bandOf(a) === gPy && a.rt >= from - DAY)
      .map(a => ({ t: Math.min(a.rt + DAY / 2, now), v: a.price }));

    const svg = $('#gSvg');
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const W = svg.clientWidth || 340, H = 240, L = 48, R = 12, T = 14, B = 28;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const el = (n, a, txt) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; svg.appendChild(e); return e; };

    const vals = ask.map(p => p.v).concat(deals.map(d => d.price), regs.map(p => p.v));
    $('#gEmpty').hidden = vals.length > 0;
    if (!vals.length) {
      const older = dealsFor(it, gPy, gTrade)[0];
      $('#gEmpty').innerHTML = `최근 ${R0.label} ${gPy}평형 ${gTrade} 기록이 없어요.` + (older ? `<br>마지막 실거래는 ${new Date(older.t).getUTCFullYear()}.${new Date(older.t).getUTCMonth() + 1}.${new Date(older.t).getUTCDate()} ${esc(Naver.fmt(older.price))}이에요. 더 긴 기간을 눌러 보세요.` : '<br>전체 업데이트를 하면 네이버 실거래(3년)를 받아와요.');
    }
    let lo = vals.length ? Math.min(...vals) : 0, hi = vals.length ? Math.max(...vals) : 10000;
    const pad = Math.max((hi - lo) * 0.15, hi * 0.02, 300); lo = Math.max(0, lo - pad); hi += pad;
    // 보기 좋은 눈금 간격 (만원): 1천만 ~ 5억
    const step = [1000, 2000, 2500, 5000, 10000, 20000, 50000].find(st => (hi - lo) / st <= 5) || 100000;
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const x = t => L + (t - from) / (now - from) * (W - L - R);
    const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

    // 가로 눈금
    for (let v = lo; v <= hi + 1; v += step) {
      const yy = y(v);
      el('line', { x1: L, x2: W - R, y1: yy, y2: yy, class: 'grid' });
      el('text', { x: L - 6, y: yy + 4, 'text-anchor': 'end', class: 'ax' }, Naver.fmt(v));
    }
    // 아래 눈금: 10일은 2일마다 날짜, 3개월은 매월, 1년은 2개월마다
    const tick = (t, label) => {
      const xx = x(t);
      el('line', { x1: xx, x2: xx, y1: T, y2: H - B, class: 'grid' });
      el('text', { x: xx, y: H - 8, 'text-anchor': 'middle', class: 'ax' }, label);
    };
    const d0 = new Date(from);
    if (gRange === '10d') {
      let d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 1);
      while (d.getTime() <= now) { tick(d.getTime(), `${d.getMonth() + 1}/${d.getDate()}`); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 2); }
    } else {
      const stepM = gRange === '3y' ? 6 : gRange === '1y' ? 2 : 1;
      let m = new Date(d0.getFullYear(), d0.getMonth() + 1, 1);
      while (m.getTime() <= now) {
        tick(m.getTime(), m.getMonth() === 0 || gRange === '3y' ? `${String(m.getFullYear()).slice(2)}.${m.getMonth() + 1}월` : (m.getMonth() + 1) + '월');
        m = new Date(m.getFullYear(), m.getMonth() + stepM, 1);
      }
    }
    // 호가 중간값 선
    if (ask.length > 1) el('polyline', { points: ask.map(p => x(p.t) + ',' + y(p.v)).join(' '), class: 'askl' });
    for (const p of ask) el('circle', { cx: x(p.t), cy: y(p.v), r: 3.5, class: 'askd' });
    // 매물(등록일 기준) 점
    for (const p of regs) el('circle', { cx: x(p.t), cy: y(p.v), r: 3.5, class: 'reg' });
    // 등록일별 중간값 선
    const byDay = {};
    for (const p of regs) (byDay[Math.floor(p.t / DAY)] = byDay[Math.floor(p.t / DAY)] || []).push(p.v);
    const regLine = Object.keys(byDay).sort((a, b) => a - b).map(k => ({ t: (+k + 0.5) * DAY, v: Naver.median(byDay[k]) }));
    if (regLine.length > 1) el('polyline', { points: regLine.map(p => x(Math.min(p.t, now)) + ',' + y(p.v)).join(' '), class: 'regl' });
    // 실거래 점
    for (const d of deals) el('circle', { cx: x(d.t), cy: y(d.price), r: 5, class: 'deal' });

    // 요약과 최근 실거래 목록
    const lastAsk = ask[ask.length - 1];
    const fmtD = t => { const d = new Date(t); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
    $('#gSum').innerHTML = [
      lastAsk ? `<div><span>호가 중간값</span><b>${esc(Naver.fmt(lastAsk.v))}</b><i>${esc(fmtD(lastAsk.t))}</i></div>` : '',
      deals.length ? `<div><span>최근 실거래</span><b>${esc(Naver.fmt(deals[deals.length - 1].price))}</b><i>${esc(fmtD(deals[deals.length - 1].t))}</i></div>` : '',
      deals.length ? `<div><span>${R0.label} 실거래</span><b>${deals.length}건</b><i>${esc(Naver.fmt(Math.min(...deals.map(d => d.price))))}~${esc(Naver.fmt(Math.max(...deals.map(d => d.price))))}</i></div>` : '',
    ].join('');
    $('#gList').innerHTML = deals.length ? '<h3>실거래 내역</h3>' + deals.slice().reverse().slice(0, 15).map(d =>
      `<div class="row"><span>${esc(fmtD(d.t))}</span><b>${esc(Naver.fmt(d.price))}</b><i>${d.ex ? '전용 ' + Math.round(d.ex) + '㎡' : ''}${d.floor ? ' · ' + esc(d.floor) + '층' : ''}</i></div>`).join('') : '';
  }

  $('#gClose').addEventListener('click', closeGraph);
  $('#gPys').addEventListener('click', e => { const c = e.target.closest('[data-gp]'); if (c) { gPy = +c.dataset.gp; drawGraph(); } });
  $('#gRanges').addEventListener('click', e => { const c = e.target.closest('[data-gr]'); if (c) { gRange = c.dataset.gr; drawGraph(); } });
  $('#gTrades').addEventListener('click', e => { const c = e.target.closest('[data-gt]'); if (c) { gTrade = c.dataset.gt; drawGraph(); } });
  $('#gNaver').addEventListener('click', () => { const it = byUid(graphId); if (it) openItemNaver(it); });
  window.addEventListener('resize', () => { if (graphId) drawGraph(); });

  // ---- 두 단지 비교 ----
  let cmpOpen = false, cTrade = '매매', cRange = '3m';
  // 비교는 항목 대 항목. 평형은 항목마다 정해져 있다 (같은 단지 25평 vs 30평도 그냥 두 항목)
  let cPyA = 33, cPyB = 33;
  const pyOfSide = c => c === 'a' ? cPyA : cPyB;
  let cSel = (() => { try { return JSON.parse(localStorage.getItem('apt-cmp') || 'null') || {}; } catch (e) { return {}; } })();

  function openCmp() {
    cmpOpen = true;
    if (!byUid(cSel.a)) cSel.a = items[0] && items[0].uid;
    if (!byUid(cSel.b)) cSel.b = (items.find(x => x.uid !== cSel.a) || items[0] || {}).uid;
    $('#cmp').hidden = false;
    document.body.style.overflow = 'hidden';
    renderCmp();
  }
  function closeCmp() { cmpOpen = false; $('#cmp').hidden = true; document.body.style.overflow = ''; }

  function statsOf(it, py) {
    if (!it) return null;
    const g = (it.arts || []).filter(a => Naver.bandOf(a) === py);
    const sale = g.filter(a => a.trade === '매매').map(a => a.price);
    const jeon = g.filter(a => a.trade === '전세').map(a => a.price);
    const ms = Naver.median(sale), mj = Naver.median(jeon);
    const tr = it.arts ? taxRow(it, py) : null;
    const lo = a => a.length ? Math.min(...a) : null, hi = a => a.length ? Math.max(...a) : null;
    return {
      sale: { n: sale.length, lo: lo(sale), hi: hi(sale), med: ms },
      jeon: { n: jeon.length, lo: lo(jeon), hi: hi(jeon), med: mj },
      ratio: ms && mj ? Math.round(mj / ms * 100) : null,
      perPy: Naver.median(g.filter(a => a.trade === '매매' && a.sup).map(a => Math.round(a.price / (a.sup / 3.3058)))),
      gongsi: tr ? tr.gongsi : null, tax: tr ? tr.total : null, at: it.at,
      deal: (() => {
        const from = Date.now() - RANGES[cRange].days * DAY;
        const ds = dealsFor(it, py, '매매').filter(x => x.t >= from).sort((a, b) => b.t - a.t);
        const p = ds.map(x => x.price);
        return { n: p.length, lo: lo(p), hi: hi(p), last: ds[0] || null };
      })(),
    };
  }

  const lastDeal = d => {
    if (!d) return '-';
    const t = new Date(d.t);
    return `${esc(Naver.fmt(d.price))}<i>${t.getUTCFullYear() % 100}.${t.getUTCMonth() + 1}.${t.getUTCDate()}${d.floor ? ' · ' + esc(d.floor) + '층' : ''}</i>`;
  };

  // 두 그래프가 같은 크기·같은 가격 눈금(y)을 쓰도록
  const CH = 250, CT = 14, CB = 30;
  let cScale = null;

  // ---- 매물·실거래 날짜별 점 그림 (x = 날짜: 매물은 등록일, 실거래는 거래일 / y = 가격) ----
  let dTrade = '매매', dDays = 15;
  const DRANGES = [5, 15, 30];

  function drawDist(A, B) {
    $('#cDistLabel').textContent = `호가 · ${dTrade} (네이버 매물, 등록일 기준)`;
    $('#dTrades').innerHTML = ['매매', '전세'].map(t => `<button type="button" class="chip${t === dTrade ? ' on' : ''}" data-dt="${t}">${t}</button>`).join('');
    $('#dRanges').innerHTML = DRANGES.map(d => `<button type="button" class="chip${d === dDays ? ' on' : ''}" data-dd="${d}">${d}일</button>`).join('');
    const now = Date.now(), from = now - dDays * DAY;
    const listOf = (it, py) => it ? (it.arts || []).filter(a => a.trade === dTrade && Naver.bandOf(a) === py) : [];
    const S = [A, B].map((it, i) => {
      const c = i ? 'b' : 'a', py = pyOfSide(c);
      const L0 = listOf(it, py);
      return {
        c, name: it ? `${it.name} ${py}평` : '',
        regs: L0.filter(a => a.rt && a.rt >= from - DAY).map(a => ({ t: Math.min(a.rt + DAY / 2, now), v: a.price })),
        noDate: L0.filter(a => !a.rt).length,
        deals: [], // 호가 그림에는 실거래를 넣지 않는다
      };
    });
    const svg = $('#cDist');
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const W = svg.clientWidth || 340, H = 250, L = 48, Rr = 12, T = 14, Bt = 28;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px';
    const el = (n, a, txt) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; svg.appendChild(e); return e; };
    const vals = [];
    S.forEach(s => { s.regs.forEach(p => vals.push(p.v)); s.deals.forEach(p => vals.push(p.v)); });
    let lo = vals.length ? Math.min(...vals) : 0, hi = vals.length ? Math.max(...vals) : 10000;
    const pad = Math.max((hi - lo) * 0.12, hi * 0.02, 300); lo = Math.max(0, lo - pad); hi += pad;
    const step = [1000, 2000, 2500, 5000, 10000, 20000, 50000].find(st => (hi - lo) / st <= 5) || 100000;
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const x = t => L + (t - from) / (now - from) * (W - L - Rr);
    const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - Bt);
    for (let v = lo; v <= hi + 1; v += step) {
      el('line', { x1: L, x2: W - Rr, y1: y(v), y2: y(v), class: 'grid' });
      el('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'ax' }, Naver.fmt(v));
    }
    // 날짜 눈금: 5일은 매일, 15일은 3일마다, 30일은 5일마다
    const every = dDays <= 5 ? 1 : dDays <= 15 ? 3 : 5;
    const d0 = new Date(from);
    for (let d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 1); d.getTime() <= now; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + every)) {
      el('line', { x1: x(d.getTime()), x2: x(d.getTime()), y1: T, y2: H - Bt, class: 'grid' });
      el('text', { x: x(d.getTime()), y: H - 10, 'text-anchor': 'middle', class: 'ax' }, `${d.getMonth() + 1}/${d.getDate()}`);
    }
    if (!vals.length) el('text', { x: (L + W) / 2, y: (T + H - Bt) / 2, 'text-anchor': 'middle', class: 'sub' }, `최근 ${dDays}일에 등록된 매물이 없어요`);
    // 같은 날 점이 겹치지 않게 살짝 좌우로
    const jit = (arr) => { const seen = {}; return arr.map(p => { const k = Math.floor(p.t / DAY); seen[k] = (seen[k] || 0) + 1; return { ...p, dx: ((seen[k] - 1) % 5 - 2) * 3 }; }); };
    for (const s of S) for (const p of jit(s.regs)) el('circle', { cx: x(p.t) + p.dx, cy: y(p.v), r: 3.5, class: 'p' + s.c, 'fill-opacity': 0.55 });
    for (const s of S) for (const p of s.deals) el('circle', { cx: x(p.t), cy: y(p.v), r: 5, class: 'd' + s.c + '2' });
    $('#cDistLegend').innerHTML = S.map(s => `<span><i class="lg-${s.c}"></i>${esc(s.name)} 매물 ${s.regs.length}건</span>`).join('');
    const nd = S[0].noDate + S[1].noDate;
    $('#cDistNote').textContent = `점: 매물 하나(등록일 위치)` + (nd ? ` · 등록일 없는 매물 ${nd}건은 빠짐(전체 업데이트하면 채워져요)` : '');
  }

  // 매물 목록 비교: 단지별 싼 순서
  function listCmp(A, B) {
    const col = (it, c) => {
      if (!it) return '<div></div>';
      const py = pyOfSide(c);
      const g = (it.arts || []).filter(a => a.trade === cTrade && Naver.bandOf(a) === py).sort((a, b) => a.price - b.price);
      const lvT = { low: '저층', mid: '중층', high: '고층' };
      return `<div><h3><span class="dot d${c}"></span>${esc(it.name)} ${py}평 <small>${g.length}건</small></h3>${g.slice(0, 12).map(a =>
        `<div class="it"><b>${esc(Naver.fmt(a.price))}</b><i>${[a.dong ? esc(a.dong) + '동' : '', a.fl ? esc(a.fl) + '층' : (a.lv ? lvT[a.lv] : ''), a.ex ? '전용 ' + Math.round(a.ex) + '㎡' : ''].filter(Boolean).join(' · ')}</i></div>`).join('') || '<div class="st">매물 없음</div>'}
        ${g.length > 12 ? `<div class="st">외 ${g.length - 12}건</div>` : ''}</div>`;
    };
    $('#cList').innerHTML = `<p class="glabel">${cTrade} 매물 (싼 순)</p><div class="clist">${col(A, 'a')}${col(B, 'b')}</div>`;
  }

  function renderCmp() {
    if (!cmpOpen) return;
    try { localStorage.setItem('apt-cmp', JSON.stringify(cSel)); } catch (e) {}
    const opts = sel => items.map(x => `<option value="${esc(x.uid)}"${x.uid === sel ? ' selected' : ''}>${esc(x.name)} ${x.py}평</option>`).join('');
    $('#cA').innerHTML = opts(cSel.a); $('#cB').innerHTML = opts(cSel.b);
    const A = byUid(cSel.a), B = byUid(cSel.b);
    cPyA = A ? A.py : 33; cPyB = B ? B.py : 33;
    $('#cPys').innerHTML = '';
    const sa = statsOf(A, cPyA), sb = statsOf(B, cPyB);
    const rng = x => !x.n ? '-' : x.lo === x.hi ? Naver.fmt(x.lo) : `${Naver.fmt(x.lo)}~${Naver.fmt(x.hi)}`;
    const f = v => v == null ? '-' : esc(Naver.fmt(v));
    const row = (k, va, vb) => `<tr><td class="k">${k}</td><td>${va}</td><td>${vb}</td></tr>`;
    let diff = '';
    const nmA = A ? `${A.name} ${cPyA}평` : '', nmB = B ? `${B.name} ${cPyB}평` : '';
    const same = A === B;
    if (cPyA !== cPyB && sa && sb && sa.perPy && sb.perPy && !same) {
      const d = sb.perPy - sa.perPy;
      const tot = sa.sale.med && sb.sale.med ? ` 총액은 ${esc((sb.sale.med > sa.sale.med ? nmB : nmA))}이(가) <b>${esc(Naver.fmt(Math.abs(sb.sale.med - sa.sale.med)))}</b> 더 비싸요.` : '';
      diff = d === 0 ? `<p class="cdiff">평당가는 같아요.${tot}</p>`
        : `<p class="cdiff">평당가로 보면 ${esc(d > 0 ? nmB : nmA)}이(가) 평당 <b>${esc(Naver.fmt(Math.abs(d)))}</b> 더 비싸요.${tot}</p>`;
    } else if (sa && sb && sa.sale.med && sb.sale.med && !same) {
      const d = sb.sale.med - sa.sale.med;
      diff = d === 0 ? `<p class="cdiff">매매 중간값이 <b>같아요</b>.</p>`
        : `<p class="cdiff">${esc(d > 0 ? nmB : nmA)}이(가) 매매 중간값 기준 <b>${esc(Naver.fmt(Math.abs(d)))}</b> 더 비싸요.</p>`;
    }
    $('#cTable').innerHTML = `<table class="cmpt"><thead><tr><th></th><th><span class="dot da"></span> ${esc(A ? A.name : '-')}<i>${cPyA}평형</i></th><th><span class="dot db"></span> ${esc(B ? B.name : '-')}<i>${cPyB}평형</i></th></tr></thead><tbody>
      ${row('매매 호가', `<b>${rng(sa.sale)}</b><i>${sa.sale.n}건</i>`, `<b>${rng(sb.sale)}</b><i>${sb.sale.n}건</i>`)}
      ${row('매매 중간값', f(sa.sale.med), f(sb.sale.med))}
      ${row('평당 매매가<br>(공급 기준)', sa.perPy ? esc(Naver.fmt(sa.perPy)) : '-', sb.perPy ? esc(Naver.fmt(sb.perPy)) : '-')}
      ${row('전세 호가', `${rng(sa.jeon)}<i>${sa.jeon.n}건</i>`, `${rng(sb.jeon)}<i>${sb.jeon.n}건</i>`)}
      ${row('전세 중간값', f(sa.jeon.med), f(sb.jeon.med))}
      ${row('전세가율', sa.ratio ? sa.ratio + '%' : '-', sb.ratio ? sb.ratio + '%' : '-')}
      ${row(`매매 실거래<br>(${RANGES[cRange].label})`, sa.deal.n ? `${rng(sa.deal)}<i>${sa.deal.n}건</i>` : '-', sb.deal.n ? `${rng(sb.deal)}<i>${sb.deal.n}건</i>` : '-')}
      ${row('최근 실거래', lastDeal(sa.deal.last), lastDeal(sb.deal.last))}
      ${row('공시가격', f(sa.gongsi), f(sb.gongsi))}
      ${row('보유세(연)', f(sa.tax), f(sb.tax))}
      ${row('기준', esc(sa.at ? when(sa.at).split(' ')[0] : '-'), esc(sb.at ? when(sb.at).split(' ')[0] : '-'))}
    </tbody></table>${diff}`;
    $('#cTrades').innerHTML = ['매매', '전세'].map(t => `<button type="button" class="chip${t === cTrade ? ' on' : ''}" data-ct="${t}">${t}</button>`).join('');
    $('#cRanges').innerHTML = Object.keys(RANGES).map(k => `<button type="button" class="chip${k === cRange ? ' on' : ''}" data-cr="${k}">${RANGES[k].label}</button>`).join('');
    drawCmp(A, B);
    drawDist(A, B);
    listCmp(A, B);
  }

  function drawCmp(A, B) {
    const R0 = RANGES[cRange];
    $('#cLabel').textContent = `실거래가 · 최근 ${R0.label} ${cTrade} (${cPyA}평 vs ${cPyB}평)`;
    const now = Date.now(), from = now - R0.days * DAY, key = cTrade === '매매' ? 's' : 'j';
    const askOf = (it, py) => it ? (it.hist || []).filter(h => h.py === py && h[key] != null)
      .map(h => ({ t: Math.min(Date.parse(h.d + 'T12:00:00'), now), v: h[key] })).filter(p => p.t >= from).sort((a, b) => a.t - b.t) : [];
    const dealOf = (it, py) => it ? dealsFor(it, py, cTrade).filter(x => x.t >= from) : [];
    const regOf = (it, py) => it ? (it.arts || []).filter(a => a.trade === cTrade && a.rt && Naver.bandOf(a) === py && a.rt >= from - DAY)
      .map(a => ({ t: Math.min(a.rt + DAY / 2, now), v: a.price })) : [];
    // 실거래가 그래프: 실거래만 그린다 (호가는 아래 '호가' 그림에서)
    const S = [{ ask: [], deals: dealOf(A, cPyA), regs: [], c: 'a' }, { ask: [], deals: dealOf(B, cPyB), regs: [], c: 'b' }];
    const svg = $('#cSvg');
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const W = svg.clientWidth || 340, H = CH, L = 48, Rr = 12, T = CT, Bt = CB;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const el = (n, a, txt) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; svg.appendChild(e); return e; };
    const vals = [];
    S.forEach(s => { s.ask.forEach(p => vals.push(p.v)); s.deals.forEach(d => vals.push(d.price)); s.regs.forEach(p => vals.push(p.v)); });
    const trendN = vals.length;
    $('#cEmpty').hidden = trendN > 0;
    if (!trendN) $('#cEmpty').textContent = '이 기간의 실거래 기록이 아직 없어요. 네이버 실거래 데이터를 읽게 되면 여기에 나와요.';
    let lo = vals.length ? Math.min(...vals) : 0, hi = vals.length ? Math.max(...vals) : 10000;
    const pad = Math.max((hi - lo) * 0.15, hi * 0.02, 300); lo = Math.max(0, lo - pad); hi += pad;
    const step = [1000, 2000, 2500, 5000, 10000, 20000, 50000].find(st => (hi - lo) / st <= 5) || 100000;
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    cScale = { lo, hi, step };
    const x = t => L + (t - from) / (now - from) * (W - L - Rr);
    const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - Bt);
    for (let v = lo; v <= hi + 1; v += step) {
      el('line', { x1: L, x2: W - Rr, y1: y(v), y2: y(v), class: 'grid' });
      el('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'ax' }, Naver.fmt(v));
    }
    const d0 = new Date(from);
    const tick = (t, label) => { el('line', { x1: x(t), x2: x(t), y1: T, y2: H - Bt, class: 'grid' }); el('text', { x: x(t), y: H - Bt + 16, 'text-anchor': 'middle', class: 'ax' }, label); };
    if (cRange === '10d') { let d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 1); while (d.getTime() <= now) { tick(d.getTime(), `${d.getMonth() + 1}/${d.getDate()}`); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 2); } }
    else { const sm = cRange === '3y' ? 6 : cRange === '1y' ? 2 : 1; let m = new Date(d0.getFullYear(), d0.getMonth() + 1, 1); while (m.getTime() <= now) { tick(m.getTime(), (cRange === '3y' ? String(m.getFullYear()).slice(2) + '.' : '') + (m.getMonth() + 1) + '월'); m = new Date(m.getFullYear(), m.getMonth() + sm, 1); } }
    for (const s of S) {
      if (s.ask.length > 1) el('polyline', { points: s.ask.map(p => x(p.t) + ',' + y(p.v)).join(' '), class: 'l' + s.c });
      for (const p of s.ask) el('circle', { cx: x(p.t), cy: y(p.v), r: 3.5, class: 'p' + s.c });
      for (const p of s.regs) el('circle', { cx: x(p.t), cy: y(p.v), r: 3, class: 'p' + s.c, 'fill-opacity': 0.35 });
      const byDay = {};
      for (const p of s.regs) (byDay[Math.floor(p.t / DAY)] = byDay[Math.floor(p.t / DAY)] || []).push(p.v);
      const rl = Object.keys(byDay).sort((a, b) => a - b).map(k => ({ t: Math.min((+k + 0.5) * DAY, now), v: Naver.median(byDay[k]) }));
      if (rl.length > 1) el('polyline', { points: rl.map(p => x(p.t) + ',' + y(p.v)).join(' '), class: 'l' + s.c, 'stroke-dasharray': '5 4', 'stroke-width': 1.8 });
      if (s.deals.length > 1) el('polyline', { points: s.deals.slice().sort((p, q) => p.t - q.t).map(d => x(d.t) + ',' + y(d.price)).join(' '), class: 'l' + s.c, 'stroke-width': 1.5, 'stroke-opacity': 0.6 });
      for (const d of s.deals) el('circle', { cx: x(d.t), cy: y(d.price), r: 4.5, class: 'p' + s.c });
    }
    $('#cLegend').innerHTML = `<span><i class="lg-a"></i>${esc(A ? A.name + ' ' + A.py + '평' : '')}</span><span><i class="lg-b"></i>${esc(B ? B.name + ' ' + B.py + '평' : '')}</span><span>점: 실거래(거래일)</span>`;
  }

  $('#cmpBtn').addEventListener('click', openCmp);
  $('#cClose').addEventListener('click', closeCmp);
  $('#cA').addEventListener('change', e => { cSel.a = e.target.value; renderCmp(); });
  $('#cB').addEventListener('change', e => { cSel.b = e.target.value; renderCmp(); });
  $('#cTrades').addEventListener('click', e => { const c = e.target.closest('[data-ct]'); if (c) { cTrade = c.dataset.ct; renderCmp(); } });
  $('#dTrades').addEventListener('click', e => { const c = e.target.closest('[data-dt]'); if (c) { dTrade = c.dataset.dt; drawDist(byUid(cSel.a), byUid(cSel.b)); } });
  $('#dRanges').addEventListener('click', e => { const c = e.target.closest('[data-dd]'); if (c) { dDays = +c.dataset.dd; drawDist(byUid(cSel.a), byUid(cSel.b)); } });
  $('#cRanges').addEventListener('click', e => { const c = e.target.closest('[data-cr]'); if (c) { cRange = c.dataset.cr; renderCmp(); } });

  // ---- 자동 업데이트 (주기·시간) ----
  const DAYOPTS = [[1, '매일'], [2, '2일마다'], [3, '3일마다'], [7, '매주']];
  let sched = { on: false, h: 7, m: 0, days: 1, next: 0 };
  let draft = null;
  const pad2 = n => String(n).padStart(2, '0');
  function loadSched() {
    try { if (window.Land && window.Land.getSchedule) sched = JSON.parse(window.Land.getSchedule()); } catch (e) {}
  }
  function renderAuto() {
    const row = $('#autoRow');
    const avail = !!(window.Land && window.Land.getSchedule) && items.length > 0;
    // 설정해서 켜져 있으면 메인 화면에서는 숨기고, 위쪽 시계 단추로만 연다
    row.hidden = !avail || sched.on;
    $('#clockBtn').hidden = !avail || !sched.on;
    if (row.hidden) return;
    const dl = (DAYOPTS.find(d => d[0] === sched.days) || DAYOPTS[0])[1];
    const nx = sched.next ? new Date(sched.next) : null;
    row.innerHTML = sched.on
      ? `<span>자동 업데이트 <b>${dl} ${pad2(sched.h)}:${pad2(sched.m)}</b>${nx ? `<br><small>다음 ${nx.getMonth() + 1}/${nx.getDate()} ${pad2(nx.getHours())}:${pad2(nx.getMinutes())}</small>` : ''}</span><button id="apOpen" class="ghost">설정</button>`
      : `<span>자동 업데이트 <b>꺼짐</b></span><button id="apOpen" class="ghost">설정</button>`;
  }
  function renderPanel() {
    $('#apOn').innerHTML = [[true, '켜기'], [false, '끄기']].map(([v, t]) => `<button type="button" class="chip${draft.on === v ? ' on' : ''}" data-on="${v}">${t}</button>`).join('');
    $('#apDays').innerHTML = DAYOPTS.map(([v, t]) => `<button type="button" class="chip${draft.days === v ? ' on' : ''}" data-days="${v}">${t}</button>`).join('');
    $('#apTime').value = `${pad2(draft.h)}:${pad2(draft.m)}`;
  }
  $('#clockBtn').addEventListener('click', () => {
    draft = { on: true, h: sched.h, m: sched.m, days: sched.days || 1 };
    $('#autoPanel').hidden = false; renderPanel();
  });
  $('#autoRow').addEventListener('click', e => {
    if (!e.target.closest('#apOpen')) return;
    draft = { on: sched.on || true, h: sched.h, m: sched.m, days: sched.days || 1 };
    if (!sched.on) draft.on = true;
    $('#autoPanel').hidden = false; renderPanel();
  });
  $('#apOn').addEventListener('click', e => { const c = e.target.closest('[data-on]'); if (c) { draft.on = c.dataset.on === 'true'; renderPanel(); } });
  $('#apDays').addEventListener('click', e => { const c = e.target.closest('[data-days]'); if (c) { draft.days = +c.dataset.days; renderPanel(); } });
  $('#apTime').addEventListener('change', e => { const [h, m] = e.target.value.split(':').map(Number); if (h >= 0) { draft.h = h; draft.m = m || 0; } });
  $('#apCancel').addEventListener('click', () => { $('#autoPanel').hidden = true; });
  $('#apSave').addEventListener('click', () => {
    const [h, m] = $('#apTime').value.split(':').map(Number);
    if (h >= 0) { draft.h = h; draft.m = m || 0; }
    if (window.Land && window.Land.setSchedule) window.Land.setSchedule(draft.on, draft.h, draft.m, draft.days);
    try { localStorage.setItem('apt-schedset', String(Date.now())); } catch (e) {} // 저장 전의 지난 예약으로는 자동 시작하지 않게
    loadSched(); renderAuto();
    $('#autoPanel').hidden = true;
    showMsg(draft.on ? `자동 업데이트를 켰어요. ${(DAYOPTS.find(d => d[0] === draft.days) || [0, ''])[1]} ${pad2(draft.h)}:${pad2(draft.m)}에 알림이 와요.` : '자동 업데이트를 껐어요.');
  });

  // 알림을 눌러 열었거나, 예약 시간이 지났는데 아직 업데이트를 안 했으면 자동으로 시작
  window.__autoUpdate = () => { if (items.length) runUpdate(items.slice()); };
  function autoStart() {
    loadSched(); renderAuto();
    if (!window.Land || !items.length) return;
    if (window.Land.consumeAuto && window.Land.consumeAuto()) { runUpdate(items.slice()); return; }
    if (!sched.on || !sched.next) return;
    const lastDue = sched.next - Math.max(1, sched.days) * DAY; // 가장 최근에 지난 예약 시각
    let lastFull = 0; try { lastFull = +localStorage.getItem('apt-lastfull') || 0; } catch (e) {}
    if (Date.now() >= lastDue && lastFull < lastDue && lastDue > (+localStorage.getItem('apt-schedset') || 0)) {
      showMsg('예약한 업데이트 시간이 지나서 지금 업데이트할게요.');
      runUpdate(items.slice());
    }
  }

  renderForm();
  render();
  setTimeout(autoStart, 600);
})();
