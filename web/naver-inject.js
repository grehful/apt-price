// 앱 안 네이버 화면에 넣는 스크립트.
// 1) 화면이 불러오는 매물 목록(JSON)을 앱에 복사한다 → 앱 시세표에 반영
// 2) 매물 목록 데이터에서 매매 + 고른 평형만 남긴다
// 3) 화면의 평형 항목 글자, 공시가격·보유세를 앱에 기록한다 (글자 조각만 가볍게 훑는다)
(function () {
  if (!window.__aptHooked) {
    window.__aptHooked = true;
    var want = /article|real|price|deal|trade|graph|chart|tax|public|official|pblntf|pyeong|space|complex/i;
    var send = function (u, t) {
      try {
        if (typeof t === 'string' && t.length < 3000000 && /^\s*[\[{]/.test(t) && want.test(u) && window.LandSpy) {
          window.LandSpy.capture(String(u), t);
          // 매물 목록에 다음 페이지가 더 있는지 기억 (화면 내리기를 언제 멈출지)
          if (/article\/list/i.test(u)) {
            try { var jj = JSON.parse(t), r0 = jj.result || jj; window.__aptHasNext = r0.hasNextPage !== false && r0.moreDataYn !== 'N'; } catch (e2) {}
          }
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
      if (ex > 0) return ex >= 55 && ex < 66 ? 25 : ex >= 66 && ex < 80 ? 30 : ex >= 80 && ex <= 90 ? 33 : ex >= 105 && ex <= 125 ? 40 : 0;
      var p = sup / 3.3058;
      return p >= 22.5 && p < 27.5 ? 25 : p >= 27.5 && p < 31.5 ? 30 : p >= 31.5 && p < 36 ? 33 : p >= 38 && p < 43.5 ? 40 : 0;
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
      // 매물 목록을 앱이 걸러내지 않는다: 네이버 앱과 같은 결과가 보이게 (거래유형·면적은 네이버 자체 선택으로)
      if (!window.__aptDataFilter) return t;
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

  var text = function (e) { return (e.textContent || '').replace(/\s+/g, ' ').trim(); };

  // 글자 조각(텍스트 노드)만 훑는다. 화면 전체 요소를 도는 것보다 훨씬 가볍다.
  var eachText = function (fn) {
    if (!document.body) return;
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n, c = 0;
    while ((n = w.nextNode()) && c < 6000) {
      c++;
      var t = n.nodeValue;
      if (!t || t.length > 60) continue;
      t = t.replace(/\s+/g, ' ').trim();
      if (t && fn(t, n.parentElement) === false) return;
    }
  };

  // ---- 면적 선택 창을 사람처럼 조작: 열기 → '유사면적 묶기' 켜기 → 고른 평형 선택 → '적용' ----
  var bandSup = function (p) { // 공급 평
    return p >= 22.5 && p < 27.5 ? 25 : p >= 27.5 && p < 31.5 ? 30 : p >= 31.5 && p < 36 ? 33 : p >= 38 && p < 47 ? 40 : 0;
  };
  var bandEx2 = function (ex) {
    return ex >= 55 && ex < 66 ? 25 : ex >= 66 && ex < 80 ? 30 : ex >= 80 && ex <= 90 ? 33 : ex >= 105 && ex <= 125 ? 40 : 0;
  };
  // 초록색 체크(선택됨)인지: 요소와 그 안쪽의 배경색·채움색을 본다
  var isGreen = function (root) {
    if (!root) return false;
    var list = [root].concat([].slice.call(root.querySelectorAll('*')).slice(0, 40));
    for (var i = 0; i < list.length; i++) {
      var cs = getComputedStyle(list[i]);
      var cols = [cs.backgroundColor, cs.fill, cs.borderColor];
      for (var j = 0; j < cols.length; j++) {
        var m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(cols[j] || '');
        if (m && (m[4] === undefined || +m[4] > 0.5) && +m[2] > 150 && +m[1] < 120 && +m[3] < 160 && +m[2] - +m[1] > 60) return true;
      }
    }
    return false;
  };
  var visible = function (el) { return !!(el && el.getClientRects().length); };
  var findText = function (re, maxLen) {
    var hit = null;
    eachText(function (t, el) { if (t.length <= (maxLen || 30) && re.test(t) && visible(el)) { hit = el; return false; } });
    return hit;
  };
  var rowOf = function (el) {
    for (var a = el, d = 0; a && d < 5; a = a.parentElement, d++) {
      if (a.tagName === 'LI' || a.getAttribute('role') === 'option' || a.getAttribute('role') === 'checkbox') return a;
    }
    var r = el;
    for (var k = 0; k < 2 && r.parentElement; k++) r = r.parentElement;
    return r;
  };
  if ((window.__aptPys || []).length && /complexes\/\d+/.test(location.pathname) && window.__aptPickFor !== location.pathname) {
    window.__aptPickFor = location.pathname;
    var st = 0, tries = 0, opened = 0, stuck = 0, clicked = [];
    var picker = setInterval(function () {
      tries++;
      if (tries > 100 || st === 4) { clearInterval(picker); return; }
      try {
        var sheet = findText(/^면적\s?선택$/, 10);
        if (st === 0) {
          if (sheet) { st = 1; return; }
          if (tries % 4 !== 1 || opened >= 3) return;
          // 매물 목록 위 필터의 면적 단추(예: '109.2A㎡', '면적')를 눌러 창을 연다
          var opener = null;
          [].slice.call(document.querySelectorAll('button,[role=button]')).some(function (b) {
            var t = text(b);
            if (t.length > 16 || /\(/.test(t) || !visible(b)) return false;
            if (/^(면적|평형|전체\s?면적)/.test(t) || /^[\d.]+\s*[A-Z]{0,2}\s*(㎡|m²|평)/.test(t)) { opener = b; return true; }
            return false;
          });
          if (opener) { opened++; opener.click(); }
          return;
        }
        if (!sheet) return;
        if (st === 1) {
          var sim = findText(/^유사\s?면적\s?묶기$/, 10);
          if (!sim) return;
          var simRoot = sim.parentElement || sim;
          if (!isGreen(simRoot)) sim.click();
          st = 2; return;
        }
        if (st === 2) {
          var want = window.__aptPys, rows = [], seen = [];
          eachText(function (t, el) {
            // '109.2A㎡ (84.99A)', '109㎡ (84.99)', '136~138㎡ (108~110)' 같은 줄
            var m = t.match(/^([\d.]+)(?:\s*~\s*[\d.]+)?\s*[A-Z]{0,2}\s*(㎡|m²|m2|평)\s*\(\s*(전용\s*)?([\d.]+)(?:\s*~\s*([\d.]+))?/);
            if (!m || !visible(el)) return;
            // 앞 숫자가 공급면적, 괄호 안이 전용면적. 평형은 공급면적(네이버의 'OO평')으로 나눈다
            var supv = parseFloat(m[1]);
            if (m[2] !== '평') supv = supv / 3.3058;
            var exv = 0;
            var row = rowOf(el);
            if (seen.indexOf(row) >= 0) return;
            seen.push(row);
            rows.push({ row: row, band: bandSup(supv) });
          });
          stuck++;
          if (!rows.length) { if (stuck > 6) st = 3; return; } // 줄을 못 읽어도 '적용'은 누른다
          if (stuck > 8) { st = 3; return; }
          // 한 번에 하나씩, 같은 줄은 한 번만 누른다 (되풀이하며 시간 끌지 않게)
          for (var i = 0; i < rows.length; i++) {
            var key = text(rows[i].row).slice(0, 30);
            if (clicked.indexOf(key) >= 0) continue;
            var on = isGreen(rows[i].row), need = want.indexOf(rows[i].band) >= 0;
            if (on !== need) { clicked.push(key); rows[i].row.click(); return; }
          }
          st = 3;
          // 바로 이어서 '적용'
          var ap0 = findText(/^적용(하기)?$/, 6);
          if (ap0) { var b0 = ap0; for (var u0 = 0; b0 && u0 < 3 && b0.tagName !== 'BUTTON'; u0++) b0 = b0.parentElement; (b0 && b0.tagName === 'BUTTON' ? b0 : ap0).click(); st = 4; }
          return;
        }
        if (st === 3) {
          var apply = findText(/^적용(하기)?$/, 6);
          if (apply) {
            var btn = apply;
            for (var up3 = 0; btn && up3 < 3 && btn.tagName !== 'BUTTON'; up3++) btn = btn.parentElement;
            (btn && btn.tagName === 'BUTTON' ? btn : apply).click();
            st = 4;
          }
        }
      } catch (e) { window.__aptPickErr = String(e); st = 4; }
    }, 200);
  }

  // ---- 앱이 부르면 탭(예: '시세')을 누른다 ----
  window.__aptClickTab = function (name) {
    // '시세|30' → 시세 탭을 누르고, 그 화면의 면적 선택을 30평형(공급 28~31평)으로 맞춘다
    var parts = String(name).split('|'); name = parts[0];
    var wantBand = parts[1] ? +parts[1] : 0;
    // '시세|30|4-5-6-7-8|121971' → 그 평형 번호마다 네이버 실거래 목록(1년)을 직접 불러온다 (응답은 위의 fetch 기록으로 앱에 간다)
    if (parts[2] && parts[3]) {
      var nos = parts[2].split('-'), cx = parts[3];
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      var ymd = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
      var now = new Date(), from = new Date(now.getFullYear() - 3, now.getMonth(), now.getDate());
      nos.forEach(function (no, i) {
        setTimeout(function () {
          try {
            fetch('/front-api/v1/complex/pyeong/realPrice/list?complexNumber=' + cx + '&pyeongTypeNumber=' + no +
              '&startDate=' + ymd(from) + '&endDate=' + ymd(now) + '&tradeType=A1&realEstateType=A01', { credentials: 'include' })
              .catch(function () {});
          } catch (e) {}
        }, 300 * i);
      });
    }
    window.__aptArea = null;
    // 글자 조각이 정확히 name 인 것 중 화면 위쪽(탭 막대)에 있는 것을 누른다
    var best = null, bestY = 1e9;
    eachText(function (t, el) {
      if (t !== name || !el || !el.getClientRects().length) return;
      var y = el.getBoundingClientRect().top + window.scrollY;
      if (y < bestY) { best = el; bestY = y; }
    });
    window.__aptTabFound = !!best;
    if (best) {
      window.scrollTo(0, 0);
      var tgt = best.closest('a,button,[role=tab],li') || best;
      tgt.click();
      // 실거래 줄을 화면에서 읽어 앱에 보낸다 (여러 번: 늦게 그려질 수 있어서)
      var k = 0, more = 0, picked = !wantBand, iv = setInterval(function () {
        k++;
        // 1) 시세 화면의 면적 단추(예: '29평', '96.4A㎡')에서 이 평형 것을 고른다
        if (!picked) {
          var r = pickArea(wantBand);
          if (r === 'done' || k > 6) picked = true; else return;
        }
        if (window.__aptArea && window.__aptArea.band && window.__aptArea.band !== wantBand) return; // 다른 평형 화면이면 읽지 않는다
        scrapeDeals();
        // 실거래 목록의 '더보기'를 몇 번 눌러 1년치가 보이게 한다
        if (k > 2 && more < 6) {
          var mb = null;
          eachText(function (t, el) { if (!mb && /^(실거래가?\s?)?더\s?보기$/.test(t) && el && el.getClientRects().length) mb = el; });
          if (mb) { more++; (mb.closest('a,button') || mb).click(); }
          else window.scrollBy(0, 600);
        }
        if (k >= 18) { clearInterval(iv); if (!lastDeals && window.LandSpy && window.LandSpy.dealsDom) window.LandSpy.dealsDom(JSON.stringify({ u: location.href, rows: [], area: window.__aptArea })); }
      }, 700);
    }
    return !!best;
  };

  // 시세 화면의 면적 단추 찾기: '29평', '32A평', '96.4㎡', '96A㎡' 같은 짧은 글자
  var areaInfo = function (t) {
    var m = t.match(/^(?:공급\s*)?([\d.]+)\s*[A-Z]{0,2}\s*(평|㎡|m²)(\s*\(.*\))?$/);
    if (!m) return null;
    var v = parseFloat(m[1]); if (!(v > 0)) return null;
    var p = m[2] === '평' ? v : v / 3.3058; // 앞 숫자는 공급 기준
    var b = bandSup(p);
    return { p: Math.round(p * 10) / 10, band: b };
  };
  var isSel = function (el) {
    for (var e = el, u = 0; e && u < 4; e = e.parentElement, u++) {
      if (e.getAttribute && (e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-pressed') === 'true' || e.getAttribute('aria-checked') === 'true')) return true;
      if (/(^|[\s_-])(is_?)?(selected|active|on|checked|current)([\s_-]|$)/i.test(String(e.className && e.className.baseVal != null ? e.className.baseVal : e.className))) return true;
    }
    return false;
  };
  var areaTries = 0;
  var pickArea = function (want) {
    var cands = [];
    eachText(function (t, el) {
      if (t.length > 24 || !el || !el.getClientRects().length) return;
      var a = areaInfo(t); if (!a) return;
      cands.push({ t: t, el: el, a: a, sel: isSel(el) });
    });
    var labels = cands.map(function (c) { return c.t + (c.sel ? '*' : ''); });
    if (!cands.length) { window.__aptArea = { labels: [], note: '면적 단추 없음' }; return areaTries++ > 3 ? 'done' : 'wait'; }
    var mine = cands.filter(function (c) { return c.a.band === want; });
    var cur = cands.filter(function (c) { return c.sel; })[0];
    if (cur && cur.a.band === want) { window.__aptArea = { labels: labels, sel: cur.t, band: want }; return 'done'; }
    if (mine.length && areaTries < 4) {
      areaTries++;
      var tgt = mine[0].el; tgt = tgt.closest('button,a,[role=tab],[role=option],li,label') || tgt;
      tgt.click();
      window.__aptArea = { labels: labels, clicked: mine[0].t, band: want };
      return 'wait';
    }
    // 이 평형 단추가 안 보이면: 지금 골라진 단추가 있으면 그 평형으로 표시(다르면 읽지 않음), 없으면 그냥 읽는다
    window.__aptArea = { labels: labels, sel: cur ? cur.t : '', band: cur ? cur.a.band : (mine.length ? want : 0), note: mine.length ? '' : '이 평형 단추 없음' };
    return 'done';
  };

  // 날짜와 가격이 함께 있는 짧은 줄 = 실거래 줄로 보고 글자를 모은다
  var lastDeals = '';
  var scrapeDeals = function () {
    if (!document.body || !window.LandSpy || !window.LandSpy.dealsDom) return;
    var DATE = /(20\d{2}|\d{2})[.\-\/]\s?(\d{1,2})[.\-\/]\s?(\d{1,2})/, PRICE = /\d\s*억|\d{1,3}(,\d{3})+/;
    // 글자 조각 사이에 띄어쓰기를 넣어 읽는다 (span 이 붙어 있으면 '2026.12.0133억'처럼 붙어버려서)
    var spaced = function (el) {
      var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), n, out = [];
      while ((n = w.nextNode()) && out.length < 40) { var t = n.nodeValue.trim(); if (t) out.push(t); }
      return out.join(' ');
    };
    var rows = [], seen = {};
    var els = document.body.querySelectorAll('li,tr,div,a,dl');
    for (var i = 0; i < els.length && rows.length < 150; i++) {
      var e = els[i], x = spaced(e);
      if (x.length < 8 || x.length > 90 || !DATE.test(x) || !PRICE.test(x)) continue;
      if (/평균|기준|추정|시세|공시|KB|호가|최고|최저|원$/.test(x)) continue; // 실거래가 아닌 줄은 뺀다
      // 안쪽에 같은 조건의 더 작은 줄이 있으면 그걸 쓴다
      var inner = false;
      for (var c = e.firstElementChild; c; c = c.nextElementSibling) { var cx = spaced(c); if (DATE.test(cx) && PRICE.test(cx)) { inner = true; break; } }
      if (inner || seen[x]) continue;
      seen[x] = 1; rows.push(x);
    }
    var key = rows.join('\n');
    if (!rows.length || key === lastDeals) return;
    lastDeals = key;
    window.LandSpy.dealsDom(JSON.stringify({ u: location.href, rows: rows, area: window.__aptArea }));
  };

  // ---- 전체 업데이트 때: 화면을 끝까지 내려서 매물을 모두 불러오게 한다 ----
  if (window.__aptScroll && !window.__aptScrolling) {
    window.__aptScrolling = true;
    var lastH = 0, same = 0, n = 0;
    var scroller = setInterval(function () {
      n++;
      var el = document.scrollingElement || document.documentElement;
      var h = el.scrollHeight;
      window.scrollTo(0, h);
      // 목록이 안쪽 상자에서 스크롤되는 경우도 내린다
      [].slice.call(document.querySelectorAll('div,ul,section,main')).forEach(function (d) {
        if (d.scrollHeight > d.clientHeight + 200 && /(auto|scroll)/.test(getComputedStyle(d).overflowY)) d.scrollTop = d.scrollHeight;
      });
      if (h === lastH) same++; else { same = 0; lastH = h; }
      // 네이버가 '다음 페이지 없음'이라고 하면 멈추고, 있으면 끝까지 내린다
      if (window.__aptHasNext === false || same >= 8 || n > 80) clearInterval(scroller);
    }, 350);
  }

  // ---- 네이버 화면 정보 기록 (평형 항목 글자·주소) ----
  if (!window.__aptDiag) {
    window.__aptDiag = true;
    var diagT = null, lastDiag = '';
    var diag = function () {
      if (!document.body || !window.LandSpy || !window.LandSpy.diag) return;
      var seen = {}, chips = [];
      eachText(function (t, el) {
        if (t.length > 30 || !/(㎡|m²|평)/.test(t) || seen[t] || !el) return;
        var full = text(el);
        if (full.length > 40) full = t;
        if (seen[full]) return;
        seen[full] = 1;
        chips.push(full + ' <' + el.tagName.toLowerCase() + '>');
        if (chips.length >= 40) return false;
      });
      // 면적 선택 목록과 '유사면적' 부분의 생김새(HTML)를 줄여서 기록
      var shrink = function (el, max) {
        if (!el) return '';
        var h = el.outerHTML.replace(/\s(style|d|src|srcset|data-[\w-]*src)="[^"]*"/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>').replace(/\s+/g, ' ');
        return h.slice(0, max);
      };
      var areaLi = null, simEl = null;
      eachText(function (t, el) {
        if (!areaLi && /\(전용\s*[\d.]+/.test(t)) areaLi = el;
        if (!simEl && /유사\s?(면적|평형)/.test(t)) simEl = el;
        if (areaLi && simEl) return false;
      });
      var box = areaLi;
      for (var up = 0; box && up < 4 && !/^(UL|OL)$/.test(box.tagName) && box.getAttribute('role') !== 'listbox'; up++) box = box.parentElement;
      var simBox = simEl;
      for (var up2 = 0; simBox && up2 < 3 && !/^(BUTTON|LABEL|LI)$/.test(simBox.tagName); up2++) simBox = simBox.parentElement;
      var key = JSON.stringify({ u: location.href, links: [], chips: chips, areaHtml: shrink(box || areaLi, 1800), simHtml: shrink(simBox || simEl, 500) });
      if (key === lastDiag) return;
      lastDiag = key;
      window.LandSpy.diag(key);
    };
    new MutationObserver(function () { clearTimeout(diagT); diagT = setTimeout(diag, 2000); })
      .observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(diag, 2000);
  }

  // ---- 화면에 보이는 공시가격·보유세를 앱에 기록 ----
  if (!window.__aptTax) {
    window.__aptTax = true;
    var LABELS = [['gongsi', /^공시\s?가(격)?/], ['prop', /^재산세/], ['jong', /^(종합부동산세|종부세)/], ['total', /^(총\s?)?보유세/]];
    var MONEY = /(\d[\d,]*(?:\.\d+)?\s*억(?:\s*[\d,]+)?(?:\s*만)?\s*원?|\d[\d,]*\s*만\s*원|\d[\d,]{3,}\s*원)/;
    var lastTax = '', taxTimer = null;
    var scanTax = function () {
      if (!window.LandSpy || !window.LandSpy.taxInfo) return;
      var got = {}, area = null, n = 0;
      eachText(function (x, el) {
        if (!el || x.length > 30) return;
        for (var j = 0; j < LABELS.length; j++) {
          var k = LABELS[j][0];
          if (got[k] != null || !LABELS[j][1].test(x)) continue;
          var lab = x.match(LABELS[j][1])[0];
          var cand = [x.slice(lab.length), text(el).slice(lab.length)];
          if (el.nextElementSibling) cand.push(text(el.nextElementSibling));
          if (el.parentElement) cand.push(text(el.parentElement).replace(text(el), ''));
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
      });
      if (!n) return;
      got.area = area;
      var key = JSON.stringify(got);
      if (key === lastTax) return;
      lastTax = key;
      window.LandSpy.taxInfo(key);
    };
    new MutationObserver(function () { clearTimeout(taxTimer); taxTimer = setTimeout(scanTax, 1500); })
      .observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    setTimeout(scanTax, 1500);
  }
})();
