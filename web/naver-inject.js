// 앱 안 네이버 화면에 넣는 스크립트.
// 1) 화면이 불러오는 매물 목록(JSON)을 앱에 복사한다 → 앱 시세표에 반영
// 2) '매물' 탭, '유사면적/유사평형 묶기'를 자동으로 선택해 보고,
// 3) 매물 카드마다 거래유형·면적을 읽어 매매 + 고른 평형(유사면적 묶음)만 보이게 한다
(function () {
  if (!window.__aptHooked) {
    window.__aptHooked = true;
    var want = /article|real|price|deal|trade|graph|chart|tax|public|official|pblntf/i;
    var send = function (u, t) {
      try {
        if (typeof t === 'string' && t.length < 3000000 && /^\s*[\[{]/.test(t) && want.test(u) && window.LandSpy) {
          window.LandSpy.capture(String(u), t);
        }
      } catch (e) {}
    };
    var abs = function (u) { try { return new URL(u, location.href).href; } catch (e) { return String(u); } };

    var of = window.fetch;
    if (of) {
      window.fetch = function (input, init) {
        var u = abs((input && input.url) || input);
        return of.apply(this, arguments).then(function (r) {
          try { r.clone().text().then(function (t) { send(u, t); }, function () {}); } catch (e) {}
          return r;
        });
      };
    }
    var xo = XMLHttpRequest.prototype.open, xs = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, u) { this.__aptU = abs(u); return xo.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function () {
      var x = this;
      x.addEventListener('load', function () {
        try { if (!x.responseType || x.responseType === 'text') send(x.__aptU, x.responseText); } catch (e) {}
      });
      return xs.apply(this, arguments);
    };
  }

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
  var bandEx = function (ex) { return ex >= 50 && ex < 66 ? 25 : ex >= 66 && ex < 80 ? 30 : ex >= 80 && ex <= 100 ? 33 : null; };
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
    if (!document.body.contains(bar)) document.body.appendChild(bar);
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
