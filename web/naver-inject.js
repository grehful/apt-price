// 앱 안 네이버 화면에 넣는 스크립트.
// 1) 화면이 불러오는 매물 목록(JSON)을 앱에 복사한다 → 앱 시세표에 반영
// 2) '매물' 탭, 고른 평형(window.__aptPys), '유사평형' 묶기를 자동으로 선택해 본다
(function () {
  if (!window.__aptHooked) {
    window.__aptHooked = true;
    var want = /article|real|price|deal|trade|graph|chart/i;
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

  // ---- 평형 / 유사평형 자동 선택 ----
  var pys = window.__aptPys || [];
  if (window.__aptAutoFor === location.href) return;
  window.__aptAutoFor = location.href;

  var isOn = function (e) {
    var inp = e.querySelector && e.querySelector('input[type=checkbox],input[type=radio]');
    if (inp) return inp.checked;
    var a = function (n) { return e.getAttribute && e.getAttribute(n) === 'true'; };
    return a('aria-checked') || a('aria-pressed') || a('aria-selected') || /(^|[\s_-])(on|is-?active|active|selected|checked)($|[\s_-])/i.test(e.className || '');
  };
  var text = function (e) { return (e.textContent || '').replace(/\s+/g, ' ').trim(); };
  var pyRe = new RegExp('^(' + pys.join('|') + ')(평형?|[A-Z]{1,2})?$');
  var done = { tab: false, sim: false, py: false }, tries = 0;

  var t = setInterval(function () {
    tries++;
    if (tries > 24 || (done.tab && done.sim && done.py)) { clearInterval(t); return; }
    var els = [].slice.call(document.querySelectorAll('button,a,label,li,[role=tab],[role=button],[role=checkbox],[role=switch],[role=option]'));
    if (!done.tab) {
      var tab = els.filter(function (e) { return /^매물(\s?\d[\d,]*(개|건)?)?$/.test(text(e)); })[0];
      if (tab) { if (!isOn(tab)) tab.click(); done.tab = true; }
    }
    if (!done.sim) {
      var s = els.filter(function (e) { var x = text(e); return x.length < 14 && x.indexOf('유사평형') >= 0; })[0];
      if (s) { if (!isOn(s)) s.click(); done.sim = true; }
    }
    if (!done.py && pys.length) {
      var p = els.filter(function (e) { return pyRe.test(text(e)); })[0];
      if (p) { if (!isOn(p)) p.click(); done.py = true; }
    }
  }, 500);
})();
