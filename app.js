/* CdS Tascabile — app di consultazione del Codice della Strada (vanilla JS, offline) */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const DATA = { cds: null, inf: [], sin: {}, ord: { meta: {}, ordinanze: [] } };
const IDX = { arts: [], byNum: {}, infByArt: {} };

/* ---------------- utilità ---------------- */
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])'/g, '$1').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
}
const STOP = new Set('di a da in con su per tra fra il lo la i gli le un uno una e o ed del dello della dei degli delle al allo alla ai agli alle dal dalla nel nella sul sulla che non senza art articolo comma c cds codice strada infrazione violazione'.split(' '));
function stem(w) { return w.length > 4 && /[aeiou]$/.test(w) ? w.slice(0, -1) : w; }
const euro = n => {
  if (n == null) return '—';
  const [i, d] = Number(n).toFixed(2).split('.');
  return '€ ' + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d !== '00' ? ',' + d : '');
};
const store = {
  get(k, d) { try { const v = localStorage.getItem('cds.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cds.' + k, JSON.stringify(v)); } catch { } }
};
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 1800); }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copiato'); }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Copiato'); }
}
const artLabel = n => 'art. ' + String(n).replace('-', '-');
function cit(norme) {
  // es. "art. 7 c. 1 e 14 C.d.S." · "art. 158 c. 2 lett. g) e c. 4-bis C.d.S."
  const by = [];
  norme.filter(x => x.ruolo !== 'rif' && x.ruolo !== 'accessoria').forEach(x => {
    let g = by.find(g => g.art === x.art); if (!g) by.push(g = { art: x.art, c: [] });
    if (x.c && !g.c.some(c => c.c === x.c && c.lett === x.lett)) g.c.push(x);
  });
  const join = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1] : a.join('');
  const parts = by.map(g => {
    if (!g.c.length) return 'art. ' + g.art;
    const anyLett = g.c.some(c => c.lett);
    const items = g.c.map((c, i) => (anyLett || i === 0 ? 'c. ' : '') + c.c + (c.lett ? ' lett. ' + c.lett + ')' : ''));
    return 'art. ' + g.art + ' ' + join(items);
  });
  return join(parts) + ' C.d.S.';
}

/* ---------------- dati ---------------- */
async function loadJSON(url, fallback) {
  try { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw 0; return await r.json(); }
  catch { return fallback; }
}
async function loadAll() {
  const [cds, inf, sin, ord] = await Promise.all([
    loadJSON('data/cds.json', null), loadJSON('data/prontuario.json', { infrazioni: [] }),
    loadJSON('data/sinonimi.json', {}), loadJSON('data/ordinanze.json', { meta: {}, ordinanze: [] })
  ]);
  DATA.cds = cds; DATA.inf = inf.infrazioni || []; DATA.infMeta = inf.meta || {}; DATA.sin = sin; DATA.ord = ord;
  buildIndex();
}
function buildIndex() {
  if (DATA.cds) {
    const pathOf = {};
    DATA.cds.struttura.forEach(s => s.articoli.forEach(n => pathOf[n] = s));
    IDX.arts = DATA.cds.ordine.map(n => {
      const a = DATA.cds.articoli[n];
      return { n, a, s: pathOf[n], nr: norm(a.r), nc: a.c.map(c => norm(c.t)) };
    });
    IDX.arts.forEach((x, i) => { IDX.byNum[x.n] = i; });
  }
  IDX.infByArt = {};
  DATA.inf.forEach(f => {
    f._n = norm([f.titolo, f.categoria, (f.keywords || []).join(' '), cit(f.norme)].join(' '));
    f.norme.forEach(x => (IDX.infByArt[x.art] ||= new Set()).add(f));
  });
}

/* ---------------- ricerca ---------------- */
const SUFF = 'bis|ter|quater|quinquies|sexies|septies|octies|novies|decies';
const ART_RE = new RegExp(`^\\s*(?:art(?:icolo|t)?\\.?\\s*)?(\\d{1,3})(?:\\s*-?\\s*(${SUFF}))?(?:\\s*(?:,|\\.)?\\s*(?:c(?:omma|o)?\\.?)?\\s*(\\d{1,2})(?:\\s*-?\\s*(${SUFF}))?)?\\s*$`, 'i');
function parseArt(q) {
  const m = q.match(ART_RE); if (!m) return null;
  const art = m[1] + (m[2] ? '-' + m[2].toLowerCase() : '');
  const c = m[3] ? m[3] + (m[4] ? '-' + m[4].toLowerCase() : '') : null;
  return { art, c };
}
function expandTerms(q) {
  const words = norm(q).split(/[^a-z0-9-]+/).filter(w => w && !STOP.has(w));
  const used = new Set();
  const groups = [];
  // sinonimi su frasi intere prima (es. "zona traffico limitato")
  const nq = norm(q);
  for (const [k, alts] of Object.entries(DATA.sin)) {
    const nk = norm(k);
    if (nk.includes(' ') && nq.includes(nk)) { groups.push([nk, ...alts.map(norm)]); nk.split(' ').forEach(w => used.add(w)); }
  }
  for (const w of words) {
    if (used.has(w)) continue;
    const alts = [stem(w)];
    for (const [k, list] of Object.entries(DATA.sin)) {
      const nk = norm(k);
      if (nk === w || (w.length >= 4 && nk.startsWith(w)) || stem(nk) === stem(w)) alts.push(...list.map(norm), nk);
    }
    groups.push([...new Set(alts)]);
  }
  return groups;
}
const hit = (txt, group) => group.some(a => txt.includes(a));

function search(q) {
  const res = { jump: null, infArt: [], inf: [], arts: [], groups: [] };
  if (!q.trim()) return res;
  const pa = parseArt(q);
  if (pa && IDX.byNum[pa.art] != null) {
    res.jump = pa;
    res.infArt = [...(IDX.infByArt[pa.art] || [])].filter(f => !pa.c || f.norme.some(x => x.art === pa.art && x.c === pa.c));
    return res;
  }
  const groups = expandTerms(q); res.groups = groups;
  if (!groups.length) return res;
  // infrazioni
  res.inf = DATA.inf.map(f => {
    let s = 0; for (const g of groups) { if (!hit(f._n, g)) return null; s += hit(norm(f.titolo), g) ? 3 : 1; }
    const nq = norm(q), nt = norm(f.titolo + ' ' + (f.keywords || []).join(' | '));
    if (nq.length > 3 && nt.includes(nq)) s += 10;
    return { f, s };
  }).filter(Boolean).sort((a, b) => b.s - a.s).map(x => x.f);
  // articoli
  for (const x of IDX.arts) {
    let s = 0, best = -1, bestS = 0;
    const inR = groups.map(g => hit(x.nr, g));
    x.nc.forEach((t, i) => {
      let cs = 0, all = true;
      groups.forEach((g, gi) => { if (hit(t, g)) cs += 1; else if (!inR[gi]) all = false; });
      if (all && cs) { s += cs; if (cs > bestS) { bestS = cs; best = i; } }
    });
    const rAll = inR.every(Boolean);
    if (rAll) s += 12 * groups.length;
    if (s > 0 && (rAll || best >= 0)) res.arts.push({ x, s, best: best < 0 ? 0 : best });
  }
  res.arts.sort((a, b) => b.s - a.s);
  return res;
}
function highlight(html, groups) {
  if (!groups || !groups.length) return html;
  // evidenzia sul testo già escapato, ignorando accenti/apostrofi in modo semplice
  const alts = [...new Set(groups.flat())].filter(a => a.length >= 3).sort((a, b) => b.length - a.length);
  if (!alts.length) return html;
  const pat = alts.map(a => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/a/g, "[aàá]'?").replace(/e/g, "[eèé]'?").replace(/i/g, "[iìí]'?").replace(/o/g, "[oòó]'?").replace(/u/g, "[uùú]'?").replace(/ /g, '\\s+'));
  const re = new RegExp('(' + pat.join('|') + ')', 'gi');
  return html.split(/(<[^>]+>)/).map(p => p.startsWith('<') ? p : p.replace(re, '<mark>$1</mark>')).join('');
}
function snippet(text, groups, len = 220) {
  const n = norm(text);
  let pos = -1;
  for (const g of groups) for (const a of g) { const i = n.indexOf(a); if (i >= 0 && (pos < 0 || i < pos)) pos = i; }
  // la normalizzazione può accorciare il testo di pochi caratteri: tolleriamo lo scarto
  let start = Math.max(0, pos - 70);
  let s = text.replace(/\n/g, ' ').slice(start, start + len);
  return (start > 0 ? '… ' : '') + s + (start + len < text.length ? ' …' : '');
}

/* ---------------- collegamenti nel testo ---------------- */
const EXT = /^\W{0,3}(?:,?\s*comm[ai][^,;]{0,20})?\s*(?:,\s*)?(?:del(?:la|l')?\s+(?:decreto|legge|regolamento|codice (?:penale|civile|di procedura)|testo unico|d\.\s?lgs|d\.p\.r|direttiva|regio|trattato|regolamento)|c\.p\.|c\.c\.|del citato decreto|della citata legge|del d\.)/i;
function linkify(textEsc, selfArt) {
  const re = new RegExp(`\\b(art(?:icol[oi]|t)?\\.?\\s+)(\\d{1,3}(?:-?(?:${SUFF}))?)((?:\\s*,\\s*comm[ai]\\s+(\\d{1,2}(?:-?(?:${SUFF}))?))?)`, 'gi');
  return textEsc.replace(re, (m, pre, num, rest, comma, off, str) => {
    const after = str.slice(off + m.length, off + m.length + 70);
    if (EXT.test(after)) return m;
    const n = num.toLowerCase().replace(/(\d)(bis|ter|quater|quinquies|sexies|septies|octies|novies|decies)/, '$1-$2');
    if (IDX.byNum[n] == null) return m;
    const c = comma ? comma.toLowerCase().replace(/(\d)(bis|ter|quater|quinquies|sexies|septies)/, '$1-$2') : '';
    return `${pre}<a class="ref" href="#/art/${n}${c ? '/' + c : ''}">${num}${rest}</a>`;
  });
}

/* ---------------- preferiti / recenti ---------------- */
const favs = () => store.get('favs', []);
function isFav(id) { return favs().includes(id); }
function toggleFav(id) { const f = favs(); const i = f.indexOf(id); i >= 0 ? f.splice(i, 1) : f.unshift(id); store.set('favs', f); toast(i >= 0 ? 'Rimosso dai preferiti' : 'Aggiunto ai preferiti'); return i < 0; }
function pushRecent(q) { q = q.trim(); if (q.length < 2) return; const r = store.get('recent', []).filter(x => x !== q); r.unshift(q); store.set('recent', r.slice(0, 8)); }

/* ---------------- UI comuni ---------------- */
const ICON = {
  star: '<svg viewBox="0 0 24 24"><path d="M12 17.3l-6.2 3.7 1.6-7L2 9.2l7.1-.6L12 2l2.9 6.6 7.1.6-5.4 4.8 1.6 7z"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  doc: '<svg viewBox="0 0 24 24"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/></svg>',
};
function setTitle(t, back) {
  $('#title').textContent = t; $('#backBtn').hidden = !back;
}
function setTab(tab) { document.querySelectorAll('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab)); }
function infItem(f) {
  const pts = f.punti ? `<span class="badge pts">−${f.punti} pt</span>` : '';
  const pen = f.penale && !f.importo ? '<span class="badge pen">Penale</span>' : '';
  return `<a class="card item" href="#/inf/${f.id}"><div class="row"><div class="grow">
    <div class="ttl">${esc(f.titolo)}</div>
    <div class="sub">${esc(cit(f.norme))}${f.importo && !f.penale ? ' · da ' + euro(f.importo.min) : ''}</div></div>
    <div>${pen}${pts}</div></div></a>`;
}
function artItem(n, extra = '') {
  const a = DATA.cds.articoli[n];
  return `<a class="card item" href="#/art/${n}"><div class="kicker">Art. ${esc(n)}</div><div class="ttl">${esc(a.r)}</div>${extra}</a>`;
}
function noData() {
  return `<div class="empty">${ICON.doc}<p>Il testo del Codice non è ancora stato caricato.</p></div>`;
}

/* ---------------- viste ---------------- */
const CHIPS = ['ZTL', 'Casco', 'Cinture', 'Cellulare', 'Revisione', 'Assicurazione', 'Sosta disabili', 'Velocità', 'Semaforo rosso', 'Patente', 'Precedenza pedoni', 'Alcol'];

function viewSearch(params) {
  setTitle('CdS Tascabile'); setTab('cerca');
  const q = params.get('q') || '';
  view.innerHTML = `
  <div class="searchbox"><label class="searchfield">${ICON.search}
    <input id="q" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="Articolo (es. 171, 7 c.14) o parola (es. ZTL)" value="${esc(q)}">
    <button class="icon-btn" id="clr" aria-label="Cancella" ${q ? '' : 'hidden'}>${ICON.x}</button></label></div>
  <div id="res"></div>`;
  const inp = $('#q'), out = $('#res'), clr = $('#clr');
  const render = () => {
    const v = inp.value; clr.hidden = !v;
    history.replaceState(null, '', '#/cerca' + (v ? '?q=' + encodeURIComponent(v) : ''));
    out.innerHTML = renderResults(v);
  };
  let t; inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(render, 140); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { pushRecent(inp.value); inp.blur(); } });
  clr.addEventListener('click', e => { e.preventDefault(); inp.value = ''; render(); inp.focus(); });
  out.addEventListener('click', e => {
    const c = e.target.closest('[data-q]'); if (c) { inp.value = c.dataset.q; render(); return; }
    if (e.target.closest('a')) pushRecent(inp.value);
  });
  render();
  if (!q) setTimeout(() => inp.focus(), 50);
}
function renderResults(q) {
  if (!q.trim()) {
    const rec = store.get('recent', []);
    return `<div class="section-title">Ricerche rapide</div>
      <div class="chips">${CHIPS.map(c => `<button class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      ${rec.length ? `<div class="section-title">Recenti</div><div class="chips">${rec.map(c => `<button class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      <p class="hint">Puoi cercare per numero di articolo (<b>186</b>, <b>7 c.14</b>, <b>9-bis</b>), per parola o frase (<b>casco</b>, <b>sosta disabili</b>, <b>guida senza patente</b>).</p>`;
  }
  if (!DATA.cds) return noData();
  const r = search(q);
  let h = '';
  if (r.jump) {
    const a = DATA.cds.articoli[r.jump.art];
    h += `<a class="card item jump" href="#/art/${r.jump.art}${r.jump.c ? '/' + r.jump.c : ''}"><div class="num">${esc(r.jump.art)}</div>
      <div class="grow"><div class="ttl">${esc(a.r)}</div><div class="sub">${r.jump.c ? 'Vai al comma ' + esc(r.jump.c) : a.c.length + ' commi'}</div></div>${ICON.chev}</a>`;
    if (r.infArt.length) h += `<div class="section-title">Infrazioni con ${r.jump.c ? 'art. ' + esc(r.jump.art) + ' c. ' + esc(r.jump.c) : 'art. ' + esc(r.jump.art)}</div><div class="list">${r.infArt.map(infItem).join('')}</div>`;
    return h;
  }
  if (r.inf.length) h += `<div class="section-title">Infrazioni · ${r.inf.length}</div><div class="list">${r.inf.slice(0, 12).map(infItem).join('')}</div>`;
  if (r.arts.length) {
    h += `<div class="section-title">Articoli · ${r.arts.length}</div><div class="list">` + r.arts.slice(0, 40).map(({ x, best }) => {
      const c = x.a.c[best];
      const sn = c ? `<div class="snip">${c.n ? '<b>c. ' + esc(c.n) + '</b> ' : ''}${highlight(esc(snippet(c.t, r.groups)), r.groups)}</div>` : '';
      return `<a class="card item" href="#/art/${x.n}${c && c.n ? '/' + c.n : ''}?q=${encodeURIComponent(q)}"><div class="kicker">Art. ${esc(x.n)}</div><div class="ttl">${highlight(esc(x.a.r), r.groups)}</div>${sn}</a>`;
    }).join('') + '</div>';
  }
  if (!h) h = `<div class="empty">${ICON.search}<p>Nessun risultato per «${esc(q)}».<br>Prova con un sinonimo o con meno parole.</p></div>`;
  return h;
}

function viewArticle(num, comma, params) {
  setTab('codice');
  if (!DATA.cds) { setTitle('Articolo', true); view.innerHTML = noData(); return; }
  const i = IDX.byNum[num];
  if (i == null) { setTitle('Articolo', true); view.innerHTML = `<div class="empty"><p>Articolo ${esc(num)} non trovato.</p></div>`; return; }
  const x = IDX.arts[i], a = x.a, s = x.s;
  setTitle(num === 'tabella-punti' ? 'Tabella punti' : 'Art. ' + num, true);
  const q = params.get('q'); const groups = q ? expandTerms(q) : null;
  const crumbs = [s.titolo && `Titolo ${s.titolo[0]} · ${s.titolo[1]}`, s.capo && `Capo ${s.capo[0]} · ${s.capo[1]}`, s.sezione && `Sez. ${s.sezione[0]} · ${s.sezione[1]}`].filter(Boolean).map(esc).join('<br>');
  const fav = isFav('art:' + num);
  const infs = [...(IDX.infByArt[num] || [])];
  const prev = IDX.arts[i - 1], next = IDX.arts[i + 1];
  view.innerHTML = `
  <div class="art-head"><div class="crumbs">${crumbs}</div>
    <h2>${num === 'tabella-punti' ? 'Tabella punti' : 'Articolo ' + esc(num)}</h2><div class="rubrica">${esc(a.r)}</div></div>
  <div class="toolbar">
    <button class="btn ${fav ? 'on' : ''}" id="fav">${ICON.star}${fav ? 'Nei preferiti' : 'Preferito'}</button>
    <button class="btn" id="cp">${ICON.copy}Copia articolo</button>
    ${infs.length ? `<a class="btn" href="#inf-coll">Infrazioni (${infs.length})</a>` : ''}
  </div>
  <div class="card">${a.c.map(c => {
    const abr = /^\(?\(?\s*(comma )?abrogat[oa]/i.test(c.t.trim()) || /^\(\(\s*abrogat/i.test(c.t.trim());
    let t = linkify(esc(c.t), num); if (groups) t = highlight(t, groups);
    return `<div class="comma${abr ? ' abr' : ''}" id="c-${esc(c.n)}" data-n="${esc(c.n)}">${c.n ? `<span class="cn">${esc(c.n)}.</span>` : ''}<span class="tx">${t}</span></div>`;
  }).join('')}</div>
  ${infs.length ? `<div class="section-title" id="inf-coll">Infrazioni collegate</div><div class="list">${infs.map(infItem).join('')}</div>` : ''}
  <div class="pager">
    ${prev ? `<a class="btn" href="#/art/${prev.n}">‹ Art. ${esc(prev.n)}</a>` : '<span></span>'}
    ${next ? `<a class="btn" href="#/art/${next.n}">Art. ${esc(next.n)} ›</a>` : '<span></span>'}
  </div>
  <p class="foot">Testo vigente al ${esc(fmtDate(DATA.cds.meta.vigenza))} · Fonte: Normattiva</p>`;
  $('#fav').onclick = e => { const on = toggleFav('art:' + num); e.currentTarget.classList.toggle('on', on); e.currentTarget.innerHTML = ICON.star + (on ? 'Nei preferiti' : 'Preferito'); };
  $('#cp').onclick = () => copy(`Art. ${num} - ${a.r}\n\n` + a.c.map(c => (c.n ? c.n + '. ' : '') + c.t).join('\n\n'));
  view.querySelectorAll('.comma').forEach(el => el.addEventListener('dblclick', () => copy(`Art. ${num}, comma ${el.dataset.n} C.d.S.:\n` + a.c.find(c => c.n === el.dataset.n).t)));
  if (comma) {
    const el = document.getElementById('c-' + comma);
    if (el) { el.classList.add('hl'); requestAnimationFrame(() => el.scrollIntoView({ block: 'start' })); return; }
  }
  window.scrollTo(0, 0);
}

function commaText(art, c) {
  const a = DATA.cds && DATA.cds.articoli[art]; if (!a) return null;
  const cm = c ? a.c.find(x => x.n === c) : null;
  return { a, cm };
}
const ROLE = { precetto: 'Precetto', sanzione: 'Sanzione', accessoria: 'Accessoria', definizione: 'Rif.', rif: 'Rif.' };

function viewInf(id) {
  setTab('infrazioni');
  const f = DATA.inf.find(x => x.id === id);
  if (!f) { setTitle('Infrazione', true); view.innerHTML = '<div class="empty"><p>Scheda non trovata.</p></div>'; return; }
  setTitle(f.categoria || 'Infrazione', true);
  const c = cit(f.norme); const fav = isFav('inf:' + id);
  const imp = f.importo;
  const rid = imp && imp.riducibile !== false && imp.riducibile !== null ? Math.round(imp.min * 70) / 100 : null;
  const ridTxt = imp && imp.riducibile === null ? 'da verificare' : 'non ammesso';
  view.innerHTML = `
  <div class="inf-head"><div class="crumbs">${esc(f.categoria || '')}</div><h2>${esc(f.titolo)}</h2></div>
  <div class="card citazione"><span>${esc(c)}</span><button class="icon-btn" id="cpc" aria-label="Copia norma" style="color:var(--accent)">${ICON.copy}</button></div>
  ${f.penale ? `<div class="callout"><b>${f.importo ? 'Attenzione.' : 'Illecito penale.'}</b> ${esc(f.penale)}</div>` : ''}
  ${imp ? `<div class="section-title">Sanzione pecuniaria</div>
  <div class="amounts">
    <div><div class="lbl">Ridotto −30%<br>entro 5 gg</div><div class="val ${rid == null ? 'na' : ''}">${rid == null ? ridTxt : euro(rid)}</div></div>
    <div><div class="lbl">Misura ridotta<br>entro 60 gg</div><div class="val">${euro(imp.min)}</div></div>
    <div><div class="lbl">Massimo<br>edittale</div><div class="val">${euro(imp.max)}</div></div>
  </div>${imp.nota ? `<p class="hint">${esc(imp.nota)}</p>` : ''}` : ''}
  <div class="section-title">Dettagli</div>
  <div class="card facts">
    <div class="fact"><span class="k">Punti patente</span><span>${f.punti ? '−' + f.punti + (f.puntiNota ? ' · ' + esc(f.puntiNota) : '') : f.punti === null ? esc(f.puntiNota || 'Vedi tabella art. 126-bis') : 'Nessuna decurtazione'}</span></div>
    <div class="fact"><span class="k">Accessorie</span><span>${esc(f.accessorie || 'Nessuna')}</span></div>
    ${f.notturno ? '<div class="fact"><span class="k">Orario notturno</span><span>Aumento di un terzo se commessa tra le 22 e le 7 (art. 195 c. 2-bis)</span></div>' : ''}
    ${f.obbligato ? `<div class="fact"><span class="k">Obbligato</span><span>${esc(f.obbligato)}</span></div>` : ''}
  </div>
  <div class="section-title">Norme</div>
  <div class="card norme">${f.norme.map(n => {
    const ct = commaText(n.art, n.c);
    const t = ct && ct.cm ? ct.cm.t.replace(/\n/g, ' ') : '';
    return `<a class="norma" href="#/art/${n.art}${n.c ? '/' + n.c : ''}"><span class="role">${ROLE[n.ruolo] || n.ruolo}</span>
      <span class="grow"><span class="ref">Art. ${esc(n.art)}${n.c ? ' c. ' + esc(n.c) : ''}${n.lett ? ' lett. ' + esc(n.lett) : ''}</span>
      ${t ? `<div class="rtxt">${esc(t.slice(0, 150))}${t.length > 150 ? '…' : ''}</div>` : ''}</span></a>`;
  }).join('')}</div>
  ${f.verbale ? `<div class="section-title">Formula per il verbale</div>
  <div class="card"><div class="verbale">${esc(f.verbale)}</div>
  <div style="padding:0 14px 12px"><button class="btn" id="cpv">${ICON.copy}Copia formula</button></div></div>` : ''}
  ${f.note ? `<div class="section-title">Note operative</div><div class="card note">${esc(f.note).replace(/\n/g, '<br>')}</div>` : ''}
  <div class="toolbar" style="margin-top:16px">
    <button class="btn ${fav ? 'on' : ''}" id="fav">${ICON.star}${fav ? 'Nei preferiti' : 'Preferito'}</button>
  </div>
  <p class="foot">Importi come da testo vigente al ${esc(fmtDate(DATA.cds?.meta?.vigenza || DATA.infMeta.verificato))}. ${esc(DATA.infMeta.avvertenza || '')}</p>`;
  $('#cpc').onclick = () => copy(c);
  if ($('#cpv')) $('#cpv').onclick = () => copy(f.verbale + '\nViolazione ' + c);
  $('#fav').onclick = e => { const on = toggleFav('inf:' + id); e.currentTarget.classList.toggle('on', on); e.currentTarget.innerHTML = ICON.star + (on ? 'Nei preferiti' : 'Preferito'); };
  window.scrollTo(0, 0);
}

function viewInfList(params) {
  setTitle('Infrazioni'); setTab('infrazioni');
  const cats = [...new Set(DATA.inf.map(f => f.categoria))];
  const sel = params.get('cat');
  const list = DATA.inf.filter(f => !sel || f.categoria === sel);
  view.innerHTML = `
  <div class="chips"><a class="chip ${!sel ? 'sel' : ''}" href="#/infrazioni">Tutte</a>${cats.map(c => `<a class="chip ${sel === c ? 'sel' : ''}" href="#/infrazioni?cat=${encodeURIComponent(c)}">${esc(c)}</a>`).join('')}</div>
  ${list.length ? (sel ? `<div class="list">${list.map(infItem).join('')}</div>` :
      cats.map(c => `<div class="section-title">${esc(c)}</div><div class="list">${DATA.inf.filter(f => f.categoria === c).map(infItem).join('')}</div>`).join(''))
      : '<div class="empty"><p>Prontuario non ancora disponibile.</p></div>'}
  <p class="foot">${DATA.inf.length} schede · ${esc(DATA.infMeta.avvertenza || '')}</p>`;
}

function viewCodice() {
  setTitle('Codice della Strada'); setTab('codice');
  if (!DATA.cds) { view.innerHTML = noData(); return; }
  const groups = [];
  DATA.cds.struttura.forEach(s => {
    const key = s.titolo ? s.titolo[0] : '-';
    let g = groups.find(g => g.key === key); if (!g) groups.push(g = { key, t: s.titolo, parts: [] });
    g.parts.push(s);
  });
  const open = store.get('openTit', null);
  view.innerHTML = `
  <p class="hint" style="margin:0 2px 12px">D.Lgs. 30 aprile 1992, n. 285 · vigente al ${esc(fmtDate(DATA.cds.meta.vigenza))}</p>
  ${groups.map(g => {
    const all = g.parts.flatMap(p => p.articoli);
    return `<details class="card titolo" data-k="${esc(g.key)}" ${open === g.key ? 'open' : ''}><summary><span class="n">${g.key === 'ALL.' ? 'All.' : 'Tit. ' + esc(g.key)}</span><span class="t">${esc(g.t ? g.t[1] : '')}<br><span class="badge">${g.key === 'ALL.' ? 'Tabella punti patente' : 'artt. ' + esc(all[0]) + '–' + esc(all[all.length - 1])}</span></span>${ICON.chev}</summary>
    ${g.parts.map(p => `${p.capo || p.sezione ? `<div class="capo-h">${[p.capo && 'Capo ' + p.capo[0] + ' · ' + p.capo[1], p.sezione && 'Sezione ' + p.sezione[0] + ' · ' + p.sezione[1]].filter(Boolean).map(esc).join('<br>')}</div>` : ''}
      ${p.articoli.map(n => `<a class="art-row" href="#/art/${n}"><span class="an">${n === 'tabella-punti' ? 'Tab.' : 'Art. ' + esc(n)}</span><span class="ar">${esc(DATA.cds.articoli[n].r)}</span></a>`).join('')}`).join('')}
    </details>`;
  }).join('')}`;
  view.querySelectorAll('details.titolo').forEach(d => d.addEventListener('toggle', () => { if (d.open) { store.set('openTit', d.dataset.k); view.querySelectorAll('details.titolo').forEach(o => o !== d && (o.open = false)); } }));
}

function fmtDate(s) { if (!s) return '—'; const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : s; }

function viewMarsala(params) {
  setTitle('Ordinanze Marsala'); setTab('marsala');
  const { meta = {}, ordinanze = [] } = DATA.ord;
  const q = params.get('q') || '';
  const tipi = [...new Set(ordinanze.map(o => o.tipo).filter(Boolean))];
  const sel = params.get('tipo');
  view.innerHTML = `
  <div class="searchbox"><label class="searchfield">${ICON.search}
    <input id="oq" type="search" placeholder="Cerca nelle ordinanze (via, oggetto, numero)" value="${esc(q)}" autocomplete="off"></label></div>
  ${tipi.length > 1 ? `<div class="chips"><a class="chip ${!sel ? 'sel' : ''}" href="#/marsala">Tutte</a>${tipi.map(t => `<a class="chip ${sel === t ? 'sel' : ''}" href="#/marsala?tipo=${encodeURIComponent(t)}">${esc(t)}</a>`).join('')}</div>` : ''}
  <div id="olist"></div>
  <p class="foot">${meta.ultimo_controllo ? 'Ultimo controllo dell’albo: ' + esc(fmtDateTime(meta.ultimo_controllo)) + '<br>' : ''}Fonte: Albo pretorio online del Comune di Marsala. Fa fede il provvedimento pubblicato.</p>`;
  const render = () => {
    const nq = norm($('#oq').value);
    const list = ordinanze.filter(o => (!sel || o.tipo === sel) && (!nq || nq.split(' ').every(w => norm([o.numero, o.oggetto, o.tipo, o.data, o.testo].join(' ')).includes(w))));
    const now = Date.now();
    $('#olist').innerHTML = list.length ? `<div class="list">${list.map(o => {
      const nuova = o.rilevata && now - Date.parse(o.rilevata) < 7 * 864e5;
      return `<a class="card item" href="${esc(o.pdf || o.url)}" target="_blank" rel="noopener"><div class="row"><div class="grow">
        <div class="kicker">${esc(o.tipo || 'Ordinanza')} n. ${esc(o.numero || '—')} del ${esc(fmtDate(o.data))} ${nuova ? '<span class="badge acc">Nuova</span>' : ''}</div>
        <div class="ttl clamp">${esc(o.oggetto)}</div>
        ${o.pubblicazione ? `<div class="sub">In pubblicazione ${esc(o.pubblicazione)}</div>` : ''}</div>${ICON.ext}</div></a>`;
    }).join('')}</div>` : `<div class="empty">${ICON.doc}<p>${ordinanze.length ? 'Nessuna ordinanza corrisponde alla ricerca.' : 'L’archivio delle ordinanze si popolerà con il primo controllo automatico dell’albo pretorio.'}</p></div>`;
  };
  $('#oq').addEventListener('input', render);
  render();
}
function fmtDateTime(s) { const d = new Date(s); return isNaN(d) ? s : d.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }); }

function viewFavs() {
  setTitle('Preferiti', true); setTab('');
  const f = favs();
  const items = f.map(id => {
    const [k, v] = id.split(':');
    if (k === 'art' && DATA.cds?.articoli[v]) return artItem(v);
    if (k === 'inf') { const x = DATA.inf.find(i => i.id === v); if (x) return infItem(x); }
    return '';
  }).join('');
  view.innerHTML = items ? `<div class="list">${items}</div>` : `<div class="empty">${ICON.star}<p>Nessun preferito.<br>Usa la stella su articoli e infrazioni per ritrovarli qui.</p></div>`;
}

/* ---------------- router ---------------- */
function route() {
  const h = location.hash.slice(1) || '/cerca';
  const [path, qs] = h.split('?');
  const params = new URLSearchParams(qs || '');
  const p = path.split('/').filter(Boolean).map(decodeURIComponent);
  $('#favNavBtn').classList.toggle('on', p[0] === 'preferiti');
  switch (p[0]) {
    case 'art': return viewArticle(p[1], p[2], params);
    case 'inf': return viewInf(p[1]);
    case 'infrazioni': return viewInfList(params);
    case 'codice': return viewCodice();
    case 'marsala': return viewMarsala(params);
    case 'preferiti': return viewFavs();
    default: return viewSearch(params);
  }
}
$('#backBtn').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/cerca');
$('#favNavBtn').onclick = () => location.hash = '#/preferiti';
window.addEventListener('hashchange', route);

(async () => {
  view.innerHTML = '<div class="loading">Caricamento…</div>';
  await loadAll();
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
})();
