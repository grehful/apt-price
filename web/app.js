// 관심 단지 시세 – 화면 로직. 네트워크는 안드로이드 쪽 window.Land 가 대신 한다(CORS 없음).
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'apt-price-v1';
  const M = 'https://m.land.naver.com';
  let items = load();
  const busy = {};

  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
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
  function openNaver(url) {
    if (window.Land) window.Land.openNaver(url); else window.open(url, '_blank');
  }
  window.__addFromNaver = (id, title) => {
    const name = Naver.cleanTitle(title) || ('단지 ' + id);
    addComplex(id, name);
  };

  function showMsg(t) { const m = $('#msg'); m.textContent = t || ''; m.hidden = !t; }
  function when(t) { if (!t) return ''; const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

  // ---- 단지 찾기 ----
  async function searchId(name) {
    const r = await get(M + '/search/result/' + encodeURIComponent(name));
    if (r.status >= 200 && r.status < 400) return Naver.findComplexId(r.url, r.body);
    return null;
  }

  function addComplex(id, name) {
    showMsg('');
    if (items.some(x => x.id === id)) { showMsg(`‘${name}’은(는) 이미 목록에 있어요.`); return; }
    const it = { id, name, added: Date.now() };
    items.unshift(it); save(); render();
    refresh(it);
  }

  // ---- 시세 불러오기 ----
  async function articles(id, trade) {
    const out = [];
    for (let page = 1; page <= 3; page++) {
      const url = `${M}/complex/getComplexArticleList?hscpNo=${id}&tradTpCd=${trade}&order=prc&showR0=N&page=${page}`;
      const r = await get(url);
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      let j; try { j = JSON.parse(r.body); } catch (e) { throw new Error('응답 형식'); }
      const list = Naver.articleList(j);
      if (!list) throw new Error('응답 형식');
      out.push(...list);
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
      const all = sale.concat(jeonse);
      it.rows = Naver.summarize(all);
      it.total = { sale: sale.length, jeonse: jeonse.length };
      it.at = Date.now();
    } catch (e) {
      it.err = '자동으로 시세를 못 가져왔어요 (' + e.message + '). ‘네이버에서 보기’로 확인해 주세요.';
    }
    delete busy[it.id];
    save(); render();
  }

  async function refreshAll() {
    for (const it of items) { await refresh(it); await sleep(500); }
  }

  // ---- 화면 ----
  function render() {
    $('#cnt').textContent = items.length ? `${items.length}개 단지` : '';
    $('#all').hidden = items.length < 2;
    const L = $('#list');
    if (!items.length) {
      L.innerHTML = '<div class="empty">아직 단지가 없어요.<br>단지명을 입력하거나 네이버 부동산에서 찾아 추가해 보세요.</div>';
      return;
    }
    L.innerHTML = items.map(it => {
      const b = busy[it.id];
      let body = '';
      if (b) body = '<div class="st"><span class="spin"></span>네이버 부동산에서 불러오는 중…</div>';
      else if (it.err) body = `<div class="st err">${esc(it.err)}</div>`;
      if (it.rows && !b) {
        body += it.rows.length
          ? `<table><thead><tr><th>평형</th><th>매매 호가</th><th>전세 호가</th></tr></thead><tbody>${it.rows.map(r =>
              `<tr><td>${esc(r.label)}</td><td><b>${esc(r.sale.range)}</b>${r.sale.n ? `<i>${r.sale.n}건</i>` : ''}</td><td>${esc(r.jeonse.range)}${r.jeonse.n ? `<i>${r.jeonse.n}건</i>` : ''}</td></tr>`).join('')}</tbody></table>`
          : '<div class="st">지금 올라온 매매·전세 매물이 없어요.</div>';
        body += `<div class="st">${esc(when(it.at))} 기준 · 매매 ${it.total?.sale ?? 0}건, 전세 ${it.total?.jeonse ?? 0}건</div>`;
      }
      return `<article class="card" data-id="${esc(it.id)}">
        <div class="top"><div><h2>${esc(it.name)}</h2><small>단지번호 ${esc(it.id)}</small></div><button class="x" data-a="del" aria-label="삭제">×</button></div>
        ${body}
        <div class="acts"><button class="go" data-a="go" ${b ? 'disabled' : ''}>${it.rows ? '새로고침' : '시세 불러오기'}</button><button class="nv" data-a="nv">네이버에서 보기</button></div>
      </article>`;
    }).join('');
  }

  $('#f').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#nm').value.trim(); if (!name) return;
    const btn = $('#addBtn'); btn.disabled = true; showMsg('');
    try {
      const id = await searchId(name);
      if (id) { $('#nm').value = ''; addComplex(id, name); }
      else {
        showMsg(`‘${name}’을(를) 바로 찾지 못했어요. 네이버 부동산 화면에서 단지를 열고 ‘이 단지 추가’를 눌러 주세요.`);
        openNaver(M + '/search/result/' + encodeURIComponent(name));
      }
    } finally { btn.disabled = false; }
  });
  $('#browse').addEventListener('click', () => openNaver(M + '/'));
  $('#all').addEventListener('click', refreshAll);
  $('#list').addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const id = b.closest('.card').dataset.id;
    const it = items.find(x => x.id === id); if (!it) return;
    if (b.dataset.a === 'go') refresh(it);
    if (b.dataset.a === 'nv') openNaver(`${M}/complex/info/${id}`);
    if (b.dataset.a === 'del') {
      if (b.dataset.sure) { items = items.filter(x => x.id !== id); save(); render(); }
      else { b.dataset.sure = 1; b.textContent = '삭제?'; b.style.fontSize = '14px'; b.style.color = 'var(--acc)'; setTimeout(() => render(), 3000); }
    }
  });

  render();
})();
