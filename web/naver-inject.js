// 앱 안 네이버 화면에 넣는 스크립트.
// 1) 화면이 불러오는 매물 목록(JSON)을 앱에 복사한다 → 앱 시세표에 반영
// 2) '매물' 탭, '유사면적/유사평형 묶기'를 자동으로 선택해 보고,
// 3) 매물 카드마다 거래유형·면적을 읽어 매매 + 고른 평형(유사면적 묶음)만 보이게 한다
(function () {
  if (!window.__aptHooked) {
    window.__aptHooked = true;
    var want = /article|real|price|deal|trade|graph|chart|tax|public|official|pblntf|pyeong|space|complex/i;
    var send = function (u, t) {
      try {
        if (typeof t === 'string' && t.length < 3000000 && /^\s*[\[{]/.test(t) && want.test(u) && window.LandSpy) {
          window.LandSpy.capture(String(u), t);
        }
      } catch (e) {}
    };
    var abs = function (u) { try { return new URL(u, location.href).href; } catch (e) { return String(u); } };

    // ---- 매물 목록 데이터에서 '매매 + 고른 평형(유사면적)'만 남기기 ----
    var TT = ['tradTpNm', 'tradeTypeName', 'tradeTypeNm', 'tradTpCd', 'tradeTypeCode', 'tradeType'];
    var EX = ['spc2', 'area2', 'exclusiveArea', 'exclusiveSpace', 'exclusiveSize'];
    var SUP = ['spc1', 'area1', 'supplyArea', 'supplySpace', 'supplySize'];
    var TMAP = { A1: '매매', B1: '전세', B2: '월세', DEAL: '매매', LEASE: '전세', RENT: '월세', '매매': '매매', '전세': '전세', '월세': '월세' };
    var fld = function (o, k) {
      if (o[k] != null && o[k] !== '') return o[k];
      var subs = ['spaceInfo', 'priceInfo', 'areaInfo'];
      for (var i = 0; i < subs.length; i++) { var so = o[subs[i]]; if (so && typeof so === 'object' && so[k] != null && so[k] !== '') return so[k]; }
      return null;
    };
    var tradeOf = function (o) { for (var i = 0; i < TT.length; i++) { var v = fld(o, TT[i]); if (v != null && TMAP[String(v)]) return TMAP[String(v)]; } return null; };
    var areaOfObj = function (o, keys) {
      for (var i = 0; i < keys.length; i++) { var v = fld(o, keys[i]); if (v == null) continue; var n = parseFloat(String(v).replace(/[^\d.]/g, '')); if (n > 0) return n; }
      return 0;
    };
    var bandOf = function (ex, sup) {
      if (ex > 0) return ex >= 55 && ex < 66 ? 25 : ex >= 66 && ex < 80 ? 30 : ex >= 80 && ex <= 90 ? 33 : 0;
      var p = sup / 3.3058;
      return p >= 22.5 && p < 27.5 ? 25 : p >= 27.5 && p < 31.5 ? 30 : p >= 31.5 && p < 36 ? 33 : 0;
    };
    var findArt = function (v, d) {
      if (!v || typeof v !== 'object' || Array.isArray(v) || d > 3) return null;
      if (tradeOf(v) && (areaOfObj(v, EX) || areaOfObj(v, SUP))) return v;
      for (var k in v) { var r = findArt(v[k], d + 1); if (r) return r; }
      return null;
    };
    var removed = 0;
    var keep = function (a) {
      if (tradeOf(a) !== '매매') return false;
      return (window.__aptPys || []).indexOf(bandOf(areaOfObj(a, EX), areaOfObj(a, SUP))) >= 0;
    };
    var filt = function (v, d) {
      if (d > 10) return v;
      if (Array.isArray(v)) {
        var out = [];
        for (var i = 0; i < v.length; i++) {
          var a = findArt(v[i], 0);
          if (a) { if (keep(a)) out.push(v[i]); else removed++; }
          else out.push(filt(v[i], d + 1));
        }
        return out;
      }
      if (v && typeof v === 'object') for (var k in v) v[k] = filt(v[k], d + 1);
      return v;
    };
    var active = function () {
      if (!(window.__aptPys || []).length) return false;
      try { return !(window.LandSpy && window.LandSpy.filterOn && !window.LandSpy.filterOn()); } catch (e) { return true; }
    };
    var filterText = function (u, t) {
      if (!/article/i.test(u) || !active() || typeof t !== 'string' || !/^\s*[\[{]/.test(t)) return t;
      try {
        removed = 0;
        var o = filt(JSON.parse(t), 0);
        if (!removed) return t;
        window.__aptNet = (window.__aptNet || 0) + removed;
        if (window.__aptFilter) window.__aptFilter.run();
        return JSON.stringify(o);
      } catch (e) { return t; }
    };
    window.__aptFilterText = filterText;

    var of = window.fetch;
    if (of) {
      window.fetch = function (input, init) {
        var u = abs((input && input.url) || input);
        return of.apply(this, arguments).then(function (r) {
          if (!want.test(u)) return r;
          return r.clone().text().then(function (t) {
            send(u, t);
            var ft = filterText(u, t);
            if (ft === t) return r;
            var nr = new Response(ft, { status: r.status, statusText: r.statusText, headers: r.headers });
            try { Object.defineProperty(nr, 'url', { value: r.url }); } catch (e) {}
            return nr;
          }, function () { return r; });
        });
      };
    }

    // XHR: responseText / response 를 걸러진 값으로 보이게 한다
    var xo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) { this.__aptU = abs(u); this.__aptF = undefined; return xo.apply(this, arguments); };
    var P = XMLHttpRequest.prototype;
    var dText = Object.getOwnPropertyDescriptor(P, 'responseText');
    var dResp = Object.getOwnPropertyDescriptor(P, 'response');
    var filtered = function (x, raw) {
      if (x.readyState !== 4 || !x.__aptU || !want.test(x.__aptU)) return raw;
      if (x.__aptF === undefined) { send(x.__aptU, raw); x.__aptF = filterText(x.__aptU, raw); }
      return x.__aptF;
    };
    if (dText && dText.get) {
      Object.defineProperty(P, 'responseText', { configurable: true, get: function () { return filtered(this, dText.get.call(this)); } });
    }
    if (dResp && dResp.get) {
      Object.defineProperty(P, 'response', {
        configurable: true,
        get: function () {
          var rt = this.responseType;
          if (rt === '' || rt === 'text') return filtered(this, dText.get.call(this));
          if (rt === 'json' && this.readyState === 4 && this.__aptU && want.test(this.__aptU)) {
            var raw = dResp.get.call(this);
            try { var t = JSON.stringify(raw); var f = filtered(this, t); return f === t ? raw : JSON.parse(f); } catch (e) { return raw; }
          }
          return dResp.get.call(this);
        },
      });
    }
  }

  // 새 주소(fin.land)가 '페이지를 찾을 수 없습니다'면 예전 모바일 주소로
  setTimeout(function () {
    try {
      var m = location.pathname.match(/complexes\/(\d+)/);
      if (m && /fin\.land/.test(location.host) && document.body && /페이지를 찾을 수 없/.test(document.body.innerText || '')) {
        location.replace('https://m.land.naver.com/complex/info/' + m[1] + '?tradTpCd=A1&ptpNo=&bildNo=&articleListYN=Y');
      }
    } catch (e) {}
  }, 2500);

  // ---- '매물' 탭 / '유사평형' 자동 선택 ----
  var pys = window.__aptPys || [];
  var text = function (e) { return (e.textContent || '').replace(/\s+/g, ' ').trim(); };
  if (window.__aptAutoFor !== location.href) {
    window.__aptAutoFor = location.href;
    var isOn = function (e) {
      var inp = e.querySelector && e.querySelector('input[type=checkbox],input[type=radio]');
      if (inp) return inp.checked;
      var a = function (n) { return e.getAttribute && e.getAttribute(n) === 'true'; };
      return a('aria-checked') || a('aria-pressed') || a('aria-selected') || /(^|[\s_-])(on|is-?active|active|selected|checked)($|[\s_-])/i.test(e.className || '');
    };
    var done = { tab: false, sim: false }, tries = 0;
    var t = setInterval(function () {
      tries++;
      if (tries > 24 || (done.tab && done.sim)) { clearInterval(t); return; }
      var els = [].slice.call(document.querySelectorAll('button,a,label,li,[role=tab],[role=button],[role=checkbox],[role=switch]'));
      if (!done.tab) {
        var tab = els.filter(function (e) { return /^매물(\s?\d[\d,]*(개|건)?)?$/.test(text(e)); })[0];
        if (tab) { if (!isOn(tab)) tab.click(); done.tab = true; }
      }
      if (!done.sim) {
        var s = els.filter(function (e) { var x = text(e); return x.length < 14 && /유사\s?(평형|면적)|면적\s?묶기|평형\s?묶기/.test(x); })[0];
        if (s) { if (!isOn(s)) s.click(); done.sim = true; }
      }
    }, 500);
  }

  // ---- 네이버 화면 정보 기록 (평형 링크·면적 버튼 글자) ----
  if (!window.__aptDiag) {
    window.__aptDiag = true;
    var diagT = null, lastDiag = '';
    var diag = function () {
      if (!document.body || !window.LandSpy || !window.LandSpy.diag) return;
      var links = [].slice.call(document.querySelectorAll('a[href*="yeong"],a[href*="Pyeong"],a[href*="space"]')).slice(0, 40)
        .map(function (a) { return { h: a.getAttribute('href'), t: text(a).slice(0, 40) }; });
      var seen = {}, chips = [];
      var els = document.querySelectorAll('button,a,li,[role=tab],[role=option],[role=button],label,span');
      for (var i = 0; i < els.length && chips.length < 40; i++) {
        var x = text(els[i]);
        if (x.length > 24 || !/(㎡|m²|평)/.test(x) || seen[x]) continue;
        seen[x] = 1;
        chips.push(x + ' <' + els[i].tagName.toLowerCase() + (els[i].getAttribute('role') ? ' ' + els[i].getAttribute('role') : '') + '>');
      }
      var key = JSON.stringify({ u: location.href, links: links, chips: chips });
      if (key === lastDiag) return;
      lastDiag = key;
      window.LandSpy.diag(key);
    };
    new MutationObserver(function () { clearTimeout(diagT); diagT = setTimeout(diag, 1200); })
      .observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(diag, 1500);
  }

  // ---- 화면에 보이는 공시가격·보유세를 앱에 기록 ----
  if (!window.__aptTax) {
    var LABELS = [['gongsi', /^공시\s?가(격)?/], ['prop', /^재산세/], ['jong', /^(종합부동산세|종부세)/], ['total', /^(총\s?)?보유세/]];
    var MONEY = /(\d[\d,]*(?:\.\d+)?\s*억(?:\s*[\d,]+)?(?:\s*만)?\s*원?|\d[\d,]*\s*만\s*원|\d[\d,]{3,}\s*원)/;
    var lastTax = '', taxTimer = null;
    var scanTax = function () {
      if (!document.body || !window.LandSpy || !window.LandSpy.taxInfo) return;
      var got = {}, area = null, n = 0;
      var els = document.body.querySelectorAll('dt,dd,th,td,span,div,strong,em,p,li,label,b,h3,h4');
      for (var i = 0; i < els.length; i++) {
        var el = els[i], x = text(el);
        if (!x || x.length > 30) continue;
        for (var j = 0; j < LABELS.length; j++) {
          var k = LABELS[j][0];
          if (got[k] != null || !LABELS[j][1].test(x)) continue;
          var lab = x.match(LABELS[j][1])[0];
          var cand = [x.slice(lab.length)];
          if (el.nextElementSibling) cand.push(text(el.nextElementSibling));
          if (el.parentElement) cand.push(text(el.parentElement).replace(x, ''));
          for (var c = 0; c < cand.length; c++) {
            if (cand[c].length > 60) continue;
            var m = cand[c].match(MONEY);
            if (!m) continue;
            got[k] = m[1]; n++;
            for (var a = el, d = 0; a && d < 7 && !area; a = a.parentElement, d++) {
              var tx = text(a);
              if (tx.length > 600) break;
              var am = tx.match(/[\d.]+\s*[A-Z]?\s*\/\s*[\d.]+\s*[A-Z]?\s*(㎡|m²|m2)/) || tx.match(/전용\s*(면적)?\s*[\d.]+/) || tx.match(/[\d.]+\s*[A-Z]{0,2}\s*(㎡|m²|m2)/);
              if (am) area = am[0];
            }
            break;
          }
        }
      }
      if (!n) return;
      got.area = area;
      var key = JSON.stringify(got);
      if (key === lastTax) return;
      lastTax = key;
      window.LandSpy.taxInfo(key);
    };
    window.__aptTax = scanTax;
    new MutationObserver(function () { clearTimeout(taxTimer); taxTimer = setTimeout(scanTax, 700); })
      .observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    setTimeout(scanTax, 800);
  }

  // ---- 고른 평형 매물만 보이기: 화면의 매물 카드마다 면적을 읽어서 다른 평형은 숨긴다 ----
  window.__aptPysNow = pys;
  if (!pys.length) { window.__aptFilter && window.__aptFilter.off(); return; }
  if (window.__aptFilter) { window.__aptFilter.run(); return; }

  var TRADE_RE = /(매매|전세|월세)\s*\d/g;
  var bandEx = function (ex) { return ex >= 55 && ex < 66 ? 25 : ex >= 66 && ex < 80 ? 30 : ex >= 80 && ex <= 90 ? 33 : null; };
  var bandPy = function (p) { return p >= 22.5 && p < 27.5 ? 25 : p >= 27.5 && p < 31.5 ? 30 : p >= 31.5 && p < 36 ? 33 : null; };
  // 카드 글자에서 평형 묶음 찾기. 모르면 undefined
  var bandOfText = function (x) {
    var m = x.match(/([\d.]+)\s*[A-Z]?\s*\/\s*([\d.]+)\s*[A-Z]?\s*(㎡|m²|m2)/);
    if (m) return bandEx(parseFloat(m[2]));
    m = x.match(/전용\s*(면적)?\s*([\d.]+)/);
    if (m) return bandEx(parseFloat(m[2]));
    m = x.match(/(^|[^\d])(\d{2})\s*평/);
    if (m) return bandPy(parseInt(m[2], 10));
    m = x.match(/([\d.]+)\s*[A-Z]{0,2}\s*(㎡|m²|m2)/);
    if (m) { var n = parseFloat(m[1]); return n > 100 ? bandPy(n / 3.3058) : bandEx(n); }
    return undefined;
  };
  var count = function (x) { var m = x.match(TRADE_RE); return m ? m.length : 0; };

  var bar = document.createElement('div');
  bar.setAttribute('style', 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647;' +
    'background:#c8371e;color:#fff;font:600 14px/1.2 sans-serif;padding:11px 16px;border-radius:999px;' +
    'box-shadow:0 4px 14px rgba(0,0,0,.25);white-space:nowrap;max-width:92vw;overflow:hidden;text-overflow:ellipsis');
  var on = !(window.LandSpy && window.LandSpy.filterOn && !window.LandSpy.filterOn()), hidden = [], timer = null;

  function cards() {
    var out = [], seen = new Set();
    var all = document.body ? document.body.querySelectorAll('li,div,a,article') : [];
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (e === bar || bar.contains(e)) continue;
      var x = text(e);
      if (x.length > 600 || count(x) !== 1 || !/(㎡|m²|m2|평)/.test(x)) continue;
      // 부모도 매물 1개짜리면 부모가 카드
      var p = e.parentElement;
      if (p && p !== document.body && text(p).length <= 600 && count(text(p)) === 1) continue;
      if (!seen.has(e)) { seen.add(e); out.push(e); }
    }
    return out;
  }

  function run() {
    var want = window.__aptPysNow || [];
    for (var i = 0; i < hidden.length; i++) hidden[i].style.removeProperty('display');
    hidden = [];
    var cs = cards(), shown = 0, unknown = 0;
    for (var j = 0; j < cs.length; j++) {
      var x = text(cs[j]);
      var tr = (x.match(/(매매|전세|월세)\s*\d/) || [])[1];
      var b = bandOfText(x);
      if (b === undefined && tr === '매매') { unknown++; continue; }
      if (on && (tr !== '매매' || want.indexOf(b) < 0)) { cs[j].style.setProperty('display', 'none', 'important'); hidden.push(cs[j]); }
      else shown++;
    }
    if (!document.body) return;
    // 화면 아래 빨간 안내 버튼은 띄우지 않는다 (불편하다는 요청)
    if (bar.parentNode) bar.parentNode.removeChild(bar);
    var label = want.join('·') + '평형';
    var net = window.__aptNet || 0;
    bar.style.display = '';
    if (!cs.length) {
      if (!net && on) { bar.style.display = 'none'; return; }
      bar.textContent = on ? '매매 · ' + label + '만 보는 중 (' + net + '개 숨김) · 전체 보기' : '전체 매물 보는 중 · ' + label + '만 보기';
      return;
    }
    bar.textContent = on
      ? '매매 · ' + label + '만 보는 중 · ' + shown + '개 (' + (hidden.length + net) + '개 숨김) · 전체 보기'
      : '전체 매물 보는 중 · ' + label + '만 보기';
  }
  bar.addEventListener('click', function (e) {
    e.preventDefault(); e.stopPropagation(); on = !on;
    // 목록 데이터 단계에서 거른 것도 함께 켜고 끄려면 다시 불러와야 한다
    if (window.LandSpy && window.LandSpy.setFilter) { window.LandSpy.setFilter(on); window.__aptNet = 0; location.reload(); return; }
    run();
  });
  var schedule = function () { clearTimeout(timer); timer = setTimeout(run, 300); };
  new MutationObserver(function (ms) {
    for (var i = 0; i < ms.length; i++) if (ms[i].target !== bar && !bar.contains(ms[i].target)) { schedule(); return; }
  }).observe(document.documentElement, { childList: true, subtree: true });
  window.__aptFilter = { run: schedule, off: function () { on = false; run(); } };
  schedule();
})();
