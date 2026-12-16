// 관심 단지 시세 – 화면 로직. 네트워크는 안드로이드 쪽 window.Land 가 대신 한다(CORS 없음).
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'apt-price-v1';
  const M = 'https://m.land.naver.com';
  const MAX_ARTS = 400;
  let items = load();
  let formPys = [33];
  const busy = {};
  const session = {}; // 네이버 화면을 열어 둔 동안 모은 매물 {id: Map}

  function load() {
    let a; try { a = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { a = []; }
    for (const it of a) { if (!Array.isArray(it.pys) || !it.pys.length) it.pys = [33]; delete it.rows; }
    return a;
  }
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
  function openNaver(url, cid, pys) {
    if (cid) session[cid] = new Map();
    const p = (pys || []).join(',');
    if (window.Land) window.Land.openNaver(url, cid || '', p); else window.open(url, '_blank');
  }

  // 네이버 화면에서 매물 목록을 불러올 때마다 들어온다
  window.__captured = (cid, url, body) => {
    let j; try { j = JSON.parse(body); } catch (e) { return; }
    const arts = Naver.extract(j);
    if (!arts.length) return;
    cid = cid || Naver.findComplexId(url, '');
    if (!cid) return;
    const m = session[cid] || (session[cid] = new Map());
    for (const a of arts) m.set(a.key, a);
    const it = items.find(x => x.id === cid);
    if (it) {
      it.arts = [...m.values()].slice(0, MAX_ARTS);
      it.at = Date.now(); it.src = '네이버 화면'; it.err = '';
      save(); render();
    }
  };

  window.__addFromNaver = (id, title) => {
    const name = Naver.cleanTitle(title) || ('단지 ' + id);
    const m = session[id];
    addComplex(id, name, formPys.slice(), m && m.size ? [...m.values()] : null);
  };

  function showMsg(t) { const m = $('#msg'); m.textContent = t || ''; m.hidden = !t; }
  function when(t) { if (!t) return ''; const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

  // ---- 단지 찾기 ----
  async function searchId(name) {
    const r = await get(M + '/search/result/' + encodeURIComponent(name));
    if (r.status >= 200 && r.status < 400) return Naver.findComplexId(r.url, r.body);
    return null;
  }

  function addComplex(id, name, pys, arts) {
    showMsg('');
    const old = items.find(x => x.id === id);
    if (old) {
      old.pys = [...new Set(old.pys.concat(pys))];
      if (arts) { old.arts = arts.slice(0, MAX_ARTS); old.at = Date.now(); old.src = '네이버 화면'; }
      save(); render();
      showMsg(`‘${old.name}’은(는) 이미 있어서 평형만 더했어요.`);
      return;
    }
    const it = { id, name, pys, added: Date.now() };
    if (arts) { it.arts = arts.slice(0, MAX_ARTS); it.at = Date.now(); it.src = '네이버 화면'; }
    items.unshift(it); save(); render();
    if (!arts) refresh(it);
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

  async function refresh(it) {
    if (busy[it.id]) return;
    busy[it.id] = 1; it.err = ''; render();
    try {
      const sale = await articles(it.id, 'A1');
      await sleep(350);
      const jeonse = await articles(it.id, 'B1');
      it.arts = sale.concat(jeonse).slice(0, MAX_ARTS);
      it.at = Date.now(); it.src = '자동';
    } catch (e) {
      it.err = `자동으로 못 가져왔어요 (${e.message}). ‘네이버에서 보기’를 열면 본 매물로 시세가 채워져요.`;
    }
    delete busy[it.id];
    save(); render();
  }

  async function refreshAll() {
    for (const it of items) { await refresh(it); await sleep(500); }
  }

  // ---- 화면 ----
  const chips = (pys, attr) => Naver.PYS.map(p =>
    `<button type="button" class="chip${pys.includes(p) ? ' on' : ''}" ${attr}="${p}" aria-pressed="${pys.includes(p)}">${p}평</button>`).join('');

  function renderForm() { $('#pyForm').innerHTML = chips(formPys, 'data-fp'); }

  function render() {
    $('#cnt').textContent = items.length ? `${items.length}개 단지` : '';
    $('#all').hidden = items.length < 2;
    const L = $('#list');
    if (!items.length) {
      L.innerHTML = '<div class="empty">아직 단지가 없어요.<br>단지명과 평형을 고르고 추가해 보세요.</div>';
      return;
    }
    L.innerHTML = items.map(it => {
      const b = busy[it.id];
      let body = '';
      if (b) body = '<div class="st"><span class="spin"></span>네이버 부동산에서 불러오는 중…</div>';
      else if (it.err) body = `<div class="st err">${esc(it.err)}</div>`;
      if (it.arts && !b) {
        const rows = Naver.summarize(it.arts, it.pys);
        body += `<table><thead><tr><th>평형</th><th>매매 호가</th><th>전세 호가</th></tr></thead><tbody>${rows.map(r =>
          `<tr><td><b>${r.py}평형</b>${r.areas ? `<br><i>${esc(r.areas)}</i>` : ''}</td>
           <td><b>${esc(r.sale.range)}</b>${r.sale.n ? `<i>${r.sale.n}건</i>` : ''}</td>
           <td>${esc(r.jeonse.range)}${r.jeonse.n ? `<i>${r.jeonse.n}건</i>` : ''}</td></tr>`).join('')}</tbody></table>`;
        body += `<div class="st">${esc(when(it.at))} 기준 · ${esc(it.src || '')} · 매물 ${it.arts.length}건 중 고른 평형만</div>`;
      }
      return `<article class="card" data-id="${esc(it.id)}">
        <div class="top"><div><h2>${esc(it.name)}</h2><small>단지번호 ${esc(it.id)}</small></div><button class="x" data-a="del" aria-label="삭제">×</button></div>
        <div class="chips">${chips(it.pys, 'data-cp')}</div>
        ${body}
        <div class="acts"><button class="go" data-a="go" ${b ? 'disabled' : ''}>${it.arts ? '새로고침' : '시세 불러오기'}</button><button class="nv" data-a="nv">네이버에서 보기</button></div>
      </article>`;
    }).join('');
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
  $('#all').addEventListener('click', refreshAll);
  $('#list').addEventListener('click', e => {
    const card = e.target.closest('.card'); if (!card) return;
    const it = items.find(x => x.id === card.dataset.id); if (!it) return;
    const c = e.target.closest('[data-cp]');
    if (c) {
      const p = +c.dataset.cp;
      it.pys = it.pys.includes(p) ? it.pys.filter(x => x !== p) : it.pys.concat(p).sort();
      if (!it.pys.length) it.pys = [p];
      save(); render(); return;
    }
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'go') refresh(it);
    if (b.dataset.a === 'nv') openNaver(`${M}/complex/info/${it.id}`, it.id, it.pys);
    if (b.dataset.a === 'del') {
      if (b.dataset.sure) { items = items.filter(x => x !== it); save(); render(); }
      else { b.dataset.sure = 1; b.textContent = '삭제?'; b.style.fontSize = '14px'; b.style.color = 'var(--acc)'; setTimeout(render, 3000); }
    }
  });

  renderForm();
  render();
})();
