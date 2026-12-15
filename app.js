/* CdS Tascabile — app di consultazione del Codice della Strada (vanilla JS, offline) */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const DATA = { config: {}, cds: null, inf: [], conc: [], auto: [], proc: [], sin: {}, ord: { meta: {}, ordinanze: [] } };
const IDX = { arts: [], byNum: {}, infByArt: {} };

/* ---------------- utilità ---------------- */
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])'/g, '$1').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
}
const STOP = new Set(('di a da in con su per tra fra il lo la i gli le un uno una e o ed del dello della dei degli delle al allo alla ai agli alle dal dalla nel nella sul sulla sui nei negli dagli dalle col coi che non senza art articolo comma c cds codice strada infrazione violazione multa sanzione ' +
  'mentre ha hanno aveva avevano ho si se sono era stato stata stati ce c qualcuno persona tizio tipo cosa come quando dove perche pero anche ancora gia piu molto poco quello quella quelli questo questa suo sua suoi loro mi ti ci vi li ne fatto fa fare messo messa preso presa dato data mai sempre stesso davanti dietro vicino sopra sotto lui lei auto macchina veicolo mezzo').split(' '));
const SUFFISSI = ['azioni', 'azione', 'amente', 'mente', 'ando', 'endo', 'iata', 'iato', 'iati', 'iate', 'ioni', 'ione', 'ata', 'ato', 'ati', 'ate', 'uta', 'uto', 'uti', 'ute', 'ita', 'ito', 'are', 'ere', 'ire', 'ava', 'eva', 'iva'];
function stem(w) {
  // radice italiana "leggera": parcheggiata -> parchegg, revisione -> revis, guidava -> guid
  if (w.length <= 4 || /\d/.test(w)) return w;
  for (const x of SUFFISSI) if (w.endsWith(x) && w.length - x.length >= 4) return w.slice(0, -x.length);
  return /[aeiou]$/.test(w) ? w.slice(0, -1) : w;
}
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
    if (x.c && !g.c.some(c => c.c === x.c && c.lett === x.lett && c.num === x.num)) g.c.push(x);
  });
  const join = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1] : a.join('');
  const allCds = by.every(g => !EXTRA[g.art]);
  const parts = by.map(g => {
    const suf = !allCds && !EXTRA[g.art] ? ' C.d.S.' : '';
    if (!g.c.length) return artName(g.art) + suf;
    const anyLett = g.c.some(c => c.lett);
    const items = g.c.map((c, i) => (anyLett || i === 0 ? 'c. ' : '') + cLab(c.c) + (c.lett ? ' lett. ' + c.lett + ')' : '') + (c.num ? ' n. ' + c.num + ')' : ''));
    return artName(g.art) + ' ' + join(items) + suf;
  });
  return join(parts) + (allCds ? ' C.d.S.' : '');
}

const CAT = {
  'Sosta e fermata': '#2563eb', 'Circolazione urbana': '#7c3aed', // unslop-ignore: colore di categoria 'Sicurezza alla guida': '#dc2626',
  'Comportamento alla guida': '#ea580c', 'Velocità': '#d97706', 'Documenti e veicolo': '#0d9488',
  'Alcol e droghe': '#be185d', 'Incidenti': '#475569'
};
CAT['Strade e segnaletica'] = '#64748b'; CAT['Veicoli e trasporti'] = '#0891b2';
CAT['Monopattini'] = '#0284c7';
const catStyle = c => `--cat:${CAT[c] || 'var(--accent)'}`;
function catOfArt(art) {
  const n = parseInt(art, 10);
  if (n <= 43) return 'Strade e segnaletica';
  if (n === 80 || n === 94 || (n >= 93 && n <= 103) || (n >= 115 && n <= 139) || n === 180 || n === 181 || n === 192 || n === 193) return 'Documenti e veicolo';
  if (n <= 114 || n === 164 || n === 167 || n === 168 || n === 169 || n === 174 || n === 178 || n === 179) return 'Veicoli e trasporti';
  if (n === 141 || n === 142) return 'Velocità';
  if (n >= 157 && n <= 160) return 'Sosta e fermata';
  if (n >= 170 && n <= 173) return 'Sicurezza alla guida';
  if (n === 186 || n === 187) return 'Alcol e droghe';
  if (n === 189) return 'Incidenti';
  return 'Comportamento alla guida';
}
const ridotto = imp => imp && imp.riducibile !== false && imp.riducibile !== null ? Math.round(imp.min * 70) / 100 : null;

let EXTRA = {};
const cLab = c => String(c).replace(/(vicies|decies)-(semel|bis|ter|quater|quinquies)$/, '$1 $2');
const artName = n => EXTRA[n] ? EXTRA[n].sigla : 'art. ' + n;
const ArtName = n => EXTRA[n] ? EXTRA[n].sigla : 'Art. ' + n;

/* ---------------- dati ---------------- */
async function loadJSON(url, fallback) {
  try { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw 0; return await r.json(); }
  catch { return fallback; }
}
// Avvio in due tempi: prima i dati leggeri (prontuario, procedure) per mostrare subito l'app,
// poi in background il testo del Codice e le schede generate; le ordinanze solo quando servono.
async function loadFast() {
  const [inf, sin, extra, proc, frasi, config] = await Promise.all([
    loadJSON('data/prontuario.json', { infrazioni: [] }), loadJSON('data/sinonimi.json', {}),
    loadJSON('data/altre-norme.json', { norme: {} }), loadJSON('data/procedure.json', { procedure: [] }), loadJSON('data/frasi.json', { frasi: {} }), loadJSON('data/config.json', {})
  ]);
  DATA.config = config || {};
  DATA.frasi = frasi.frasi || {};
  DATA.proc = proc.procedure || []; DATA.procMeta = proc.meta || {};
  DATA.proc.forEach(p => { p._t = norm(p.titolo); p._k = norm((p.keywords || []).join(' | ') + ' ' + (p.sottotitolo || '')); p._n = p._t + ' ' + p._k; });
  EXTRA = extra.norme || {};
  DATA.inf = inf.infrazioni || []; DATA.conc = inf.concorsi || []; DATA.infMeta = inf.meta || {}; DATA.sin = sin;
  buildIndex();
}
async function loadHeavy() {
  const [cds, auto] = await Promise.all([loadJSON('data/cds.json', null), loadJSON('data/auto.json', { schede: [] })]);
  if (cds) for (const [k, a] of Object.entries(EXTRA)) {
    cds.articoli[k] = a; cds.ordine.push(k);
    cds.struttura.push({ titolo: ['ALT', 'Altre norme sulla circolazione'], capo: null, sezione: null, articoli: [k] });
  }
  DATA.auto = auto.schede || []; DATA.cds = cds; DATA.heavy = true;
  buildIndex();
}
let ordPromise = null;
function loadOrd() {
  return ordPromise ||= loadJSON('data/ordinanze.json', { meta: {}, ordinanze: [] }).then(o => { DATA.ord = o; DATA.ordLoaded = true; });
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
  IDX.infByArt = {}; IDX.infById = {}; IDX.infByComma = {};
  DATA.inf.forEach(f => { IDX.infById[f.id] = f; f.norme.forEach(x => { if (x.c) (IDX.infByComma[x.art + '/' + x.c] ||= new Set()).add(f); }); });
  const key = (n) => n.art + '/' + (n.c || '') + '/' + (n.lett || '');
  const curSig = new Map();
  DATA.inf.forEach(f => { const p = f.norme.filter(n => n.ruolo === 'precetto').map(key).sort().join('|'); const z = f.norme.filter(n => n.ruolo === 'sanzione').map(key).sort().join('|'); curSig.set(p + '#' + z, f.id); });
  IDX.autoByArt = {};
  DATA.auto.forEach(f => {
    f.categoria = catOfArt(f.art);
    const p = f.norme.filter(n => n.ruolo === 'precetto').map(key).sort().join('|'); const z = f.norme.filter(n => n.ruolo === 'sanzione').map(key).sort().join('|');
    f._dup = curSig.get(p + '#' + z) || null;
    f._t = norm(f.titolo); f._k = norm(f.rubrica);
    f._n = norm([f.titolo, f.intro, f.rubrica, 'art ' + f.art].join(' '));
    IDX.infById[f.id] = f;
    (IDX.autoByArt[f.art] ||= []).push(f);
  });
  DATA.conc.forEach(k => {
    k._v = k.violazioni.map(id => IDX.infById[id]).filter(Boolean);
    k._norme = k._v.flatMap(f => f.norme);
    k._n = norm([k.titolo, (k.keywords || []).join(' '), k._v.map(f => f.titolo).join(' ')].join(' '));
    k._t = norm(k.titolo); k._k = norm((k.keywords || []).join(' | '));
  });
  DATA.inf.forEach(f => {
    f._t = norm(f.titolo); f._k = norm((f.keywords || []).join(' | '));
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
const REF_RE = new RegExp(`(\\d{1,3})(?:\\s*-?\\s*(${SUFF}))?(?:\\s*,?\\s*(?:c(?:omma|o)?\\.?)\\s*(\\d{1,2}(?:\\.\\d)?)(?:\\s*-?\\s*(${SUFF}))?)?(?:\\s*,?\\s*(?:lett(?:era)?\\.?)\\s*([a-z])(?:\\s*-?\\s*(bis|ter|quater))?\\)?)?`, 'gi');
function parseRefs(q) {
  const refs = []; let rest = q;
  for (const m of q.matchAll(REF_RE)) {
    const prev = refs[refs.length - 1];
    // "7 c.9 e 14": dopo un comma, un numero isolato è un altro comma dello stesso articolo
    if (prev && prev.c && !m[3] && !m[5] && !/art/i.test(q.slice(0, m.index).split(/[+]/).pop().replace(/^.*\d/, ''))) {
      const cn = m[1] + (m[2] ? '-' + m[2].toLowerCase() : '');
      if (DATA.cds.articoli[prev.art].c.some(x => x.n === cn)) { refs.push({ art: prev.art, c: cn, lett: null, sameArt: true }); rest = rest.replace(m[0], ' '); continue; }
    }
    const art = m[1] + (m[2] ? '-' + m[2].toLowerCase() : '');
    if (IDX.byNum[art] == null) return null;
    refs.push({ art, c: m[3] ? m[3] + (m[4] ? '-' + m[4].toLowerCase() : '') : null, lett: m[5] ? m[5].toLowerCase() + (m[6] ? '-' + m[6].toLowerCase() : '') : null });
    rest = rest.replace(m[0], ' ');
  }
  // ammessi solo connettori tra i riferimenti: + , & e art. artt. cds
  if (!refs.length || norm(rest).replace(/\b(artt?|articol[oi]|e|ed|cds|c\.d\.s)\b|[+,&.;/\s]/g, '') !== '') return null;
  return refs;
}
const refMatch = (n, r) => n.art === r.art && (!r.c || n.c === r.c) && (!r.lett || n.lett === r.lett);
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
  const res = { jump: null, infArt: [], inf: [], conc: [], arts: [], groups: [] };
  if (!q.trim()) return res;
  const refs = parseRefs(q);
  if (refs && (refs.length > 1 || refs[0].lett)) {
    res.refs = refs;
    res.conc = DATA.conc.filter(k => refs.every(r => k._norme.some(n => refMatch(n, r))));
    res.inf = DATA.inf.filter(f => refs.every(r => f.norme.some(n => refMatch(n, r))));
    res.auto = DATA.auto.filter(f => !f._dup && refs.every(r => f.norme.some(n => refMatch(n, r))));
    res.infAny = DATA.inf.filter(f => !res.inf.includes(f) && refs.some(r => f.norme.some(n => refMatch(n, r))));
    return res;
  }
  if (/\b160\s*\/\s*2019\b|\bmonopattin/i.test(q) && EXTRA.L160) res.extra = 'L160';
  const pa = parseArt(q);
  if (pa && IDX.byNum[pa.art] != null) {
    res.jump = pa;
    res.infArt = [...(IDX.infByArt[pa.art] || [])].filter(f => !pa.c || f.norme.some(x => x.art === pa.art && x.c === pa.c));
    res.auto = (IDX.autoByArt[pa.art] || []).filter(f => !f._dup && (!pa.c || f.norme.some(x => x.c === pa.c)));
    res.conc = DATA.conc.filter(k => k._norme.some(n => n.art === pa.art && (!pa.c || n.c === pa.c)) || (k.fondamento && k.fondamento.art === pa.art));
    return res;
  }
  const groups = expandTerms(q); res.groups = groups;
  if (!groups.length) return res;
  // punteggio: le parole rare pesano di più, titolo e parole chiave più del resto,
  // le schede che coprono poche parole della ricerca vengono penalizzate
  const nq = ' ' + norm(q) + ' ';
  const boost = {};
  for (const [fr, ids] of Object.entries(DATA.frasi || {})) {
    const nf = norm(fr);
    if (nq.includes(' ' + nf) || (nf.length > 5 && nq.includes(nf))) ids.forEach((id, i) => { boost[id] = Math.max(boost[id] || 0, 40 + nf.length - i * 5); });
  }
  const pool = [...DATA.inf, ...DATA.auto.filter(f => !f._dup)];
  const N = pool.length;
  const idf = groups.map(g => { let df = 0; for (const f of pool) if (hit(f._n, g)) df++; return Math.log(1 + N / (1 + df)); });
  const idfTot = idf.reduce((a, b) => a + b, 0) || 1;
  const parlaMono = /monopattin/.test(nq);
  const score = (f, curated) => {
    let s = 0, cov = 0, covW = 0;
    groups.forEach((g, i) => { const w = hit(f._t, g) || hit(f._k || '', g) ? 3 : hit(f._n, g) ? 1 : 0; if (w) { cov++; covW += idf[i]; s += w * idf[i]; } });
    const c = covW / idfTot;
    let tot = cov ? s * Math.pow(c, 1.5) : 0;
    if (!parlaMono && (f.categoria === 'Monopattini' || f.art === 'L160')) tot *= 0.35;
    if (parlaMono && f.categoria === 'Monopattini') tot = tot * 1.6 + 60;
    if (cov === groups.length && groups.length > 1 && f._n.includes(norm(q))) tot += 10;
    return { tot: tot * (curated ? 1.4 : 1) + (boost[f.id] || 0), c };
  };
  const rank = (list, curated, minCov) => list.map(f => ({ f, ...score(f, curated) }))
    .filter(x => x.tot > 0 && (x.c >= minCov || boost[x.f.id])).sort((a, b) => b.tot - a.tot);
  const ri = rank(DATA.inf, true, 0.5), ra = rank(DATA.auto.filter(f => !f._dup), false, 0.6);
  const top = ri.length ? ri[0].tot : 0;
  res.inf = ri.filter(x => x.tot >= top * 0.25).map(x => x.f);
  res.auto = ra.filter(x => !top || x.tot >= top * 0.35).map(x => x.f);
  res.conc = rank(DATA.conc, true, 0.75).map(x => x.f);
  res.proc = DATA.proc.map(p => ({ p, ...score(p, true), b: boost['proc:' + p.id] || 0 }))
    .filter(x => x.b || x.c >= 0.75).sort((a, b) => (b.tot + b.b) - (a.tot + a.b)).map(x => x.p);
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
  flag: '<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
};
function setTitle(t, back) {
  $('#title').textContent = t; $('#backBtn').hidden = !back;
}
function setTab(tab) { document.querySelectorAll('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab)); }
function infItem(f) {
  const pts = f.punti ? `<span class="badge pts">−${f.punti} pt</span>` : '';
  const pen = f.penale && !f.importo ? '<span class="badge pen">Penale</span>' : '';
  const cc = f.concorsi ? '<span class="badge conc">+ concorso</span>' : f.auto ? '<span class="badge">dal testo</span>' : '';
  return `<a class="card item inf" style="${catStyle(f.categoria)}" href="#/inf/${f.id}"><div class="row"><div class="grow">
    <div class="ttl">${esc(f.titolo)}</div>
    <div class="sub">${esc(cit(f.norme))}${f.penale && !f.importo ? ' · reato' : ''}${f.importo ? ' · <b>' + euro(f.importo.min) + '</b>' : ''}</div></div>
    <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">${pen}${pts}${cc}</div></div></a>`;
}
function concItem(k) {
  const tot = k._v.reduce((a, f) => a + (f.importo ? f.importo.min : 0), 0);
  return `<a class="concorso" href="#/concorso/${k.id}"><div class="k">Concorso di violazioni · ${k._v.length} verbali</div>
    <div class="t">${esc(k.titolo)}</div><div class="s">${k._v.map(f => esc(cit(f.norme).replace(' C.d.S.', ''))).join(' + ')}${tot ? ' · totale ' + euro(tot) : ''}</div></a>`;
}
function artItem(n, extra = '') {
  const a = DATA.cds.articoli[n];
  return `<a class="card item" href="#/art/${n}"><div class="kicker">Art. ${esc(n)}</div><div class="ttl">${esc(a.r)}</div>${extra}</a>`;
}
function noData() {
  return DATA.heavy ? `<div class="empty">${ICON.doc}<p>Il testo del Codice non è disponibile. Controlla la connessione e riapri l'app.</p></div>`
    : '<div class="loading">Caricamento del Codice…</div>';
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
    if (!v.trim() && window.riquadroServizio) riquadroServizio($('#srvBox'));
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
    return `<div id="srvBox"></div>${DATA.proc.length ? `<div class="section-title">Procedure</div><div class="list" style="margin-bottom:6px">${DATA.proc.map(procItem).join('')}</div>` : ''}<div class="section-title">Ricerche rapide</div>
      <div class="chips">${CHIPS.map(c => `<button class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      ${rec.length ? `<div class="section-title">Recenti</div><div class="chips">${rec.map(c => `<button class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      <p class="hint">Puoi cercare per numero di articolo (<b>186</b>, <b>7 c.14</b>, <b>158 c.2 lett. l</b>), per combinato disposto (<b>7 + 158</b>, <b>171 c.1 e 2</b>) o per parola (<b>casco</b>, <b>sosta in ztl</b>, <b>guida senza patente</b>).</p>`;
  }
  if (!DATA.cds) return noData();
  const r = search(q);
  let h = '';
  if (r.refs) {
    const lbl = x => 'Art. ' + x.art + (x.c ? ' c. ' + x.c : '') + (x.lett ? ' lett. ' + x.lett + ')' : '');
    h += `<div class="section-title">Combinato disposto · ${r.refs.map(lbl).map(esc).join(' + ')}</div>`;
    if (r.conc.length) h += `<div class="list">${r.conc.map(concItem).join('')}</div>`;
    if (r.inf.length) h += `<div class="section-title">Schede con tutte le norme · ${r.inf.length}</div><div class="list">${r.inf.map(infItem).join('')}</div>`;
    if (r.auto.length) h += `<div class="section-title">Violazioni dal testo del Codice · ${r.auto.length}</div><div class="list">${r.auto.slice(0, 40).map(infItem).join('')}</div>`;
    if (!r.conc.length && !r.inf.length && !r.auto.length) h += `<div class="callout info">Nessuna scheda contiene tutte queste norme insieme. Sotto trovi le schede che ne contengono almeno una.</div>`;
    h += `<div class="section-title">Articoli</div><div class="refcards">${r.refs.map(x => { const a = DATA.cds.articoli[x.art]; return `<a class="card item jump" href="#/art/${x.art}${x.c ? '/' + x.c : ''}"><div class="grow"><div class="num">${esc(lbl(x))}</div><div class="sub">${esc(a.r)}</div></div></a>`; }).join('')}</div>`;
    if (r.infAny.length) h += `<div class="section-title">Schede con almeno una delle norme · ${r.infAny.length}</div><div class="list">${r.infAny.map(infItem).join('')}</div>`;
    return h;
  }
  if (r.jump) {
    const a = DATA.cds.articoli[r.jump.art];
    h += `<a class="card item jump" href="#/art/${r.jump.art}${r.jump.c ? '/' + r.jump.c : ''}"><div class="num">${esc(r.jump.art)}</div>
      <div class="grow"><div class="ttl">${esc(a.r)}</div><div class="sub">${r.jump.c ? 'Vai al comma ' + esc(r.jump.c) : a.c.length + ' commi'}</div></div>${ICON.chev}</a>`;
    if (r.conc.length) h += `<div class="section-title">Concorso di violazioni</div><div class="list">${r.conc.map(concItem).join('')}</div>`;
    if (r.infArt.length) h += `<div class="section-title">Infrazioni con ${r.jump.c ? 'art. ' + esc(r.jump.art) + ' c. ' + esc(r.jump.c) : 'art. ' + esc(r.jump.art)}</div><div class="list">${r.infArt.map(infItem).join('')}</div>`;
    if (r.auto.length) h += `<div class="section-title">Tutte le violazioni ${r.jump.c ? 'del comma ' + esc(r.jump.c) : "dell'articolo"} · ${r.auto.length}</div><div class="list">${r.auto.slice(0, 60).map(infItem).join('')}</div>`;
    return h;
  }
  if (r.proc && r.proc.length) h += `<div class="section-title">Procedure</div><div class="list">${r.proc.map(procItem).join('')}</div>`;
  if (r.conc.length) h += `<div class="section-title">Concorso di violazioni</div><div class="list">${r.conc.map(concItem).join('')}</div>`;
  if (r.simili && r.simili.length) h += `<div class="section-title">Infrazioni simili</div><div class="list">${r.simili.map(infItem).join('')}</div>`;
  if (r.inf.length) h += `<div class="section-title">Infrazioni · ${r.inf.length}</div><div class="list">${r.inf.slice(0, 12).map(infItem).join('')}</div>`;
  if (r.extra) h += `<a class="card item jump" href="#/art/${r.extra}" style="margin:8px 0"><div class="grow"><div class="ttl">${esc(EXTRA[r.extra].r)}</div><div class="sub">Testo vigente da Normattiva</div></div>${ICON.chev}</a>`;
  if (r.auto && r.auto.length) h += `<div class="section-title">Altre violazioni dal testo del Codice · ${r.auto.length}</div><div class="list">${r.auto.slice(0, 25).map(infItem).join('')}</div>${r.auto.length > 25 ? '<p class="hint">Aggiungi una parola per restringere la ricerca.</p>' : ''}`;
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
  setTitle(num === 'tabella-punti' ? 'Tabella punti' : EXTRA[num] ? 'Monopattini' : 'Art. ' + num, true);
  const q = params.get('q'); const groups = q ? expandTerms(q) : null;
  const crumbs = [s.titolo && (/^(ALT|ALL\.)$/.test(s.titolo[0]) ? s.titolo[1] : `Titolo ${s.titolo[0]} · ${s.titolo[1]}`), s.capo && `Capo ${s.capo[0]} · ${s.capo[1]}`, s.sezione && `Sez. ${s.sezione[0]} · ${s.sezione[1]}`].filter(Boolean).map(esc).join('<br>');
  const fav = isFav('art:' + num);
  const infs = [...(IDX.infByArt[num] || [])];
  const prev = IDX.arts[i - 1], next = IDX.arts[i + 1];
  view.innerHTML = `
  <div class="art-head"><div class="crumbs">${crumbs}</div>
    <h2>${num === 'tabella-punti' ? 'Tabella punti' : EXTRA[num] ? esc(EXTRA[num].sigla) : 'Articolo ' + esc(num)}</h2><div class="rubrica">${esc(a.r)}</div></div>
  <div class="toolbar">
    <button class="btn ${fav ? 'on' : ''}" id="fav">${ICON.star}${fav ? 'Nei preferiti' : 'Preferito'}</button>
    <button class="btn" id="cp">${ICON.copy}Copia articolo</button>
    ${segnalaBtn('articolo ' + num)}
    ${(IDX.autoByArt[num] || []).length ? `<a class="btn primary" href="#/violazioni/${num}">Violazioni (${IDX.autoByArt[num].length})</a>` : ''}
    ${EXTRA[num] ? `<a class="btn primary" href="#/infrazioni?cat=Monopattini">Infrazioni (${(IDX.infByArt[num] || new Set()).size})</a>` : ''}
  </div>
  <div class="card">${a.c.map(c => {
    const abr = /^\(?\(?\s*(comma )?abrogat[oa]/i.test(c.t.trim()) || /^\(\(\s*abrogat/i.test(c.t.trim());
    let t = linkify(esc(c.t), num); if (groups) t = highlight(t, groups);
    const linked = c.n ? [...(IDX.infByComma[num + '/' + c.n] || [])] : [];
    const chips = linked.length ? `<div class="cinf">${linked.map(f => `<a href="#/inf/${f.id}" style="${catStyle(f.categoria)}">${esc(f.titolo)}</a>`).join('')}</div>` : '';
    return `<div class="comma${abr ? ' abr' : ''}" id="c-${esc(c.n)}" data-n="${esc(c.n)}">${c.n ? `<span class="cn">${esc(cLab(c.n))}</span>` : ''}<span class="tx">${t}</span>${chips}</div>`;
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

const IC = {
  pts: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h4M7 14h7"/></svg>',
  acc: '<svg viewBox="0 0 24 24"><path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
};
function amountTiles(imp) {
  const rid = ridotto(imp);
  const ridTxt = imp.riducibile === null ? 'da verificare' : 'non ammesso';
  return `<div class="tiles">
    <div class="tile std"><div class="lbl">Importo da pagare entro 60 giorni</div><div class="val">${euro(imp.min)}</div></div>
    <div class="tile rid"><div class="lbl">Ridotto −30% entro 5 giorni</div><div class="val ${rid == null ? 'na' : ''}">${rid == null ? ridTxt : euro(rid)}</div></div>
    <div class="tile max"><div class="lbl">Massimo edittale</div><div class="val">${euro(imp.max)}</div></div>
  </div>`;
}
function viewInf(id) {
  setTab('infrazioni');
  const f = IDX.infById[id];
  if (!f) { setTitle('Infrazione', true); view.innerHTML = '<div class="empty"><p>Scheda non trovata.</p></div>'; return; }
  setTitle(f.categoria || 'Infrazione', true);
  const c = cit(f.norme); const fav = isFav('inf:' + id);
  const imp = f.importo;
  if (f.auto) return viewAuto(f);
  const noAcc = !f.accessorie || /^nessuna/i.test(f.accessorie);
  const concs = (f.concorsi || []).map(cid => DATA.conc.find(k => k.id === cid)).filter(Boolean);
  view.innerHTML = `
  <div class="inf-head" style="${catStyle(f.categoria)}"><span class="cat-chip">${esc(f.categoria || '')}</span><h2>${esc(f.titolo)}</h2></div>
  <div class="citbox"><span>${esc(c)}</span><button class="icon-btn" id="cpc" aria-label="Copia norma">${ICON.copy}</button></div>
  ${f.penale ? `<div class="callout ${f.importo ? '' : 'danger'}"><b>${f.importo ? 'Attenzione.' : 'Illecito penale.'}</b> ${esc(f.penale)}</div>` : ''}
  ${imp ? `<div class="section-title">Sanzione pecuniaria</div>${amountTiles(imp)}${imp.nota ? `<p class="hint">${esc(imp.nota)}</p>` : ''}` : ''}
  <div class="stats">
    <div class="stat pts ${f.punti ? '' : 'zero'}"><div class="big">${f.punti ? '−' + f.punti : f.punti === null ? '?' : '0'}</div><div class="txt"><b>Punti patente</b>${f.punti ? esc(f.puntiNota || 'Decurtazione') : f.punti === null ? esc(f.puntiNota || 'Vedi tabella') : 'Nessuna decurtazione'}</div></div>
    <div class="stat acc ${noAcc ? 'none' : ''}">${IC.acc}<div class="txt"><b>Accessorie</b>${esc(f.accessorie || 'Nessuna')}</div></div>
    ${f.notturno ? `<div class="stat night">${IC.moon}<div class="txt"><b>Orario notturno</b>Aumento di un terzo se commessa tra le 22 e le 7 (art. 195 c. 2-bis)</div></div>` : ''}
  </div>
  ${concs.length ? `<div class="section-title">Da contestare insieme</div><div class="list">${concs.map(concItem).join('')}</div>` : ''}
  ${f.obbligato ? `<div class="section-title">Chi risponde</div><div class="card note" style="color:var(--text)">${esc(f.obbligato)}</div>` : ''}
  <div class="section-title">Norme</div>
  <div class="card norme">${f.norme.map(n => {
    const ct = commaText(n.art, n.c);
    const t = ct && ct.cm ? ct.cm.t.replace(/\n/g, ' ') : '';
    return `<a class="norma" href="#/art/${n.art}${n.c ? '/' + n.c : ''}"><span class="role">${ROLE[n.ruolo] || n.ruolo}</span>
      <span class="grow"><span class="ref">${esc(ArtName(n.art))}${n.c ? ' c. ' + esc(cLab(n.c)) : ''}${n.lett ? ' lett. ' + esc(n.lett) + ')' : ''}</span>
      ${t ? `<div class="rtxt">${esc(t.slice(0, 150))}${t.length > 150 ? '…' : ''}</div>` : ''}</span></a>`;
  }).join('')}</div>
  ${f.verbale ? `<div class="section-title">Formula per il verbale</div>
  <div class="card"><div class="verbale">${esc(f.verbale)}</div>
  <div style="padding:0 14px 12px"><button class="btn" id="cpv">${ICON.copy}Copia formula</button></div></div>` : ''}
  ${f.note ? `<div class="section-title">Note operative</div><div class="card note">${esc(f.note).replace(/\n/g, '<br>')}</div>` : ''}
  <div class="toolbar" style="margin-top:16px">
    <button class="btn ${fav ? 'on' : ''}" id="fav">${ICON.star}${fav ? 'Nei preferiti' : 'Preferito'}</button>
    ${segnalaBtn('scheda ' + f.titolo)}
  </div>
  <p class="foot">Importi come da testo vigente al ${esc(fmtDate(DATA.cds?.meta?.vigenza || DATA.infMeta.verificato))}. ${esc(DATA.infMeta.avvertenza || '')}</p>`;
  $('#cpc').onclick = () => copy(c);
  if ($('#cpv')) $('#cpv').onclick = () => copy(f.verbale + '\nViolazione ' + c);
  $('#fav').onclick = e => { const on = toggleFav('inf:' + id); e.currentTarget.classList.toggle('on', on); e.currentTarget.innerHTML = ICON.star + (on ? 'Nei preferiti' : 'Preferito'); };
  window.scrollTo(0, 0);
}

function viewAuto(f) {
  const c = cit(f.norme); const fav = isFav('inf:' + f.id);
  const imp = f.importo;
  const acc = (f.accTesto || []);
  const testoNorma = n => {
    const ct = commaText(n.art, n.c); if (!ct || !ct.cm) return '';
    let t = ct.cm.t;
    if (n.lett) { const re = new RegExp('(^|\\n)' + n.lett.replace('-', '\\-') + '\\)\\s([^\\n]*(?:\\n\\d[^\\n]*)*)'); const m = t.match(re); if (m) t = n.lett + ') ' + m[2]; }
    if (n.num) { const m = t.match(new RegExp('(^|\\n)' + n.num.replace('-', '\\-') + '\\)\\s([^\\n]*)')); if (m) t = t.split('\n')[0] + '\n' + n.num + ') ' + m[2]; }
    return t;
  };
  view.innerHTML = `
  <div class="inf-head" style="${catStyle(f.categoria)}"><span class="cat-chip">Art. ${esc(f.art)} · ${esc(f.rubrica.replace(/^\(|\)$/g, ''))}</span><h2>${esc(f.titolo)}</h2></div>
  <div class="citbox"><span>${esc(c)}</span><button class="icon-btn" id="cpc" aria-label="Copia norma">${ICON.copy}</button></div>
  <div class="callout info">Scheda generata dal testo vigente del Codice: controlla sempre le norme riportate qui sotto.</div>
  ${f.penale && !imp ? `<div class="callout danger"><b>Illecito penale.</b> ${esc(f.penale)}</div>` : ''}
  ${imp ? `<div class="section-title">Sanzione pecuniaria</div>${amountTiles(imp)}` : ''}
  ${f.varianti ? `<p class="hint">Altri importi previsti: ${f.varianti.map(esc).join(' · ')}</p>` : ''}
  ${f.noteTesto ? `<div class="callout">${f.noteTesto.map(esc).join('<br>')}</div>` : ''}
  <div class="stats">
    <div class="stat pts ${f.punti ? '' : 'zero'}"><div class="big">${f.punti ? '−' + f.punti : '0'}</div><div class="txt"><b>Punti patente</b>${f.punti ? esc(f.puntiNota || 'Dalla tabella dell’art. 126-bis') : 'Non previsti dalla tabella'}</div></div>
    <div class="stat acc ${acc.length ? '' : 'none'}">${IC.acc}<div class="txt"><b>Accessorie e conseguenze</b>${acc.length ? acc.map(esc).join('<br><br>') : 'Nessuna indicata nel comma sanzionatorio'}</div></div>
    ${f.notturno ? `<div class="stat night">${IC.moon}<div class="txt"><b>Orario notturno</b>Aumento di un terzo se commessa tra le 22 e le 7 (art. 195 c. 2-bis)</div></div>` : ''}
  </div>
  <div class="section-title">Testo delle norme</div>
  <div class="card norme">${f.norme.map(n => `<a class="norma" href="#/art/${n.art}${n.c ? '/' + n.c : ''}"><span class="role">${ROLE[n.ruolo] || n.ruolo}</span>
      <span class="grow"><span class="ref">Art. ${esc(n.art)}${n.c ? ' c. ' + esc(n.c) : ''}${n.lett ? ' lett. ' + esc(n.lett) + ')' : ''}${n.num ? ' n. ' + esc(n.num) + ')' : ''}</span>
      <div class="rtxt" style="white-space:pre-line">${esc(n.ruolo === 'sanzione' && f.sanzioneTesto ? f.sanzioneTesto : testoNorma(n))}</div></span></a>`).join('')}</div>
  <div class="section-title">Contestazione</div>
  <div class="card"><div class="verbale">${esc(f.titolo)}.</div>
  <div style="padding:0 14px 12px"><button class="btn" id="cpv">${ICON.copy}Copia contestazione</button></div></div>
  <div class="toolbar" style="margin-top:16px">
    <button class="btn ${fav ? 'on' : ''}" id="fav">${ICON.star}${fav ? 'Nei preferiti' : 'Preferito'}</button>
    <a class="btn" href="#/violazioni/${f.art}">Tutte le violazioni dell'art. ${esc(f.art)}</a>
    ${segnalaBtn('scheda dal testo ' + f.titolo.slice(0, 80))}
  </div>
  <p class="foot">Testo vigente al ${esc(fmtDate(DATA.cds?.meta?.vigenza))}. Importi e punti estratti automaticamente dal testo e dalla tabella dell'art. 126-bis.</p>`;
  $('#cpc').onclick = () => copy(c);
  $('#cpv').onclick = () => copy(f.titolo + '.\nViolazione ' + c);
  $('#fav').onclick = e => { const on = toggleFav('inf:' + f.id); e.currentTarget.classList.toggle('on', on); e.currentTarget.innerHTML = ICON.star + (on ? 'Nei preferiti' : 'Preferito'); };
  window.scrollTo(0, 0);
}

function viewViolazioni(art, params) {
  setTab('infrazioni');
  if (!DATA.heavy) { setTitle('Violazioni', true); view.innerHTML = noData(); return; }
  if (art) {
    const list = IDX.autoByArt[art] || [];
    const a = DATA.cds?.articoli[art];
    setTitle('Violazioni art. ' + art, true);
    const cur = [...(IDX.infByArt[art] || [])];
    view.innerHTML = `<div class="inf-head"><h2>Art. ${esc(art)} · ${esc(a ? a.r : '')}</h2></div>
      <a class="btn" href="#/art/${art}">Leggi l'articolo</a>
      ${cur.length ? `<div class="section-title">Schede verificate · ${cur.length}</div><div class="list">${cur.map(infItem).join('')}</div>` : ''}
      <div class="section-title">Tutte le violazioni previste · ${list.length}</div><div class="list">${list.map(f => infItem(f._dup ? IDX.infById[f._dup] : f)).join('')}</div>`;
    window.scrollTo(0, 0); return;
  }
  setTitle('Tutte le violazioni', true);
  const arts = Object.keys(IDX.autoByArt);
  view.innerHTML = `
  <div class="searchbox"><label class="searchfield">${ICON.search}<input id="vq" type="search" placeholder="Filtra per articolo o parola" autocomplete="off"></label></div>
  <p class="hint" style="margin:0 2px 10px">${DATA.auto.length} violazioni previste dal testo vigente, raggruppate per articolo.</p>
  <div id="vl"></div>`;
  const render = () => {
    const q = norm($('#vq').value);
    $('#vl').innerHTML = `<div class="card">${arts.filter(a => !q || a.startsWith(q) || norm(DATA.cds.articoli[a].r).includes(q) || IDX.autoByArt[a].some(f => f._n.includes(q))).map(a =>
      `<a class="art-row" href="#/violazioni/${a}"><span class="an">Art. ${esc(a)}</span><span class="ar">${esc(DATA.cds.articoli[a].r)} <span class="badge">${IDX.autoByArt[a].length}</span></span></a>`).join('')}</div>`;
  };
  $('#vq').addEventListener('input', render); render();
}

const PIC = {
  car: '<svg viewBox="0 0 24 24"><path d="M5 17h14M6 17v2M18 17v2M4 13l2-6h12l2 6v4H4z"/><circle cx="8" cy="14" r="1"/><circle cx="16" cy="14" r="1"/></svg>',
  scooter: '<svg viewBox="0 0 24 24"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 18H15l2-12h3M17 6h-2"/></svg>',
  crash: '<svg viewBox="0 0 24 24"><path d="M12 2l2.4 5.2 5.6-1.6-2.4 5.2 4.4 3.6-5.6.6.8 5.6L12 17l-5.2 3.6.8-5.6L2 14.4l4.4-3.6L4 5.6l5.6 1.6z"/></svg>',
  alcohol: '<svg viewBox="0 0 24 24"><path d="M8 3h8l-1 7a3 3 0 0 1-6 0zM12 13v7M8 21h8"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  tow: '<svg viewBox="0 0 24 24"><path d="M3 17V9h6l3 4h5v4"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M17 13l4-6"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  child: '<svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="3"/><path d="M12 9v7M8 12h8M9 21l3-5 3 5"/></svg>',
};
const procState = id => store.get('proc.' + id, { s: [], a: [] });
function procItem(p) {
  const st = procState(p.id), tot = p.passi.length, done = st.s.length;
  return `<a class="card proc-card" href="#/proc/${p.id}"><span class="ico">${PIC[p.icona] || PIC.car}</span>
    <span style="flex:1;min-width:0"><div style="font-weight:700">${esc(p.titolo)}</div><div style="color:var(--muted);font-size:14px">${esc(p.sottotitolo || '')} · ${tot} passi</div>
    ${done ? `<div class="progress"><i style="width:${Math.round(done / tot * 100)}%"></i></div>` : ''}</span>${ICON.chev}</a>`;
}
function refChips(list) {
  return list && list.length ? `<div class="refs">${list.map(r => `<a href="#/art/${r.art}${r.c ? '/' + r.c : ''}">${esc(ArtName(r.art))}${r.c ? ' c. ' + esc(cLab(r.c)) : ''}</a>`).join('')}</div>` : '';
}
function infChips(ids) {
  const fs = (ids || []).map(id => IDX.infById[id]).filter(Boolean);
  return fs.length ? `<div class="cinf">${fs.map(f => `<a href="#/inf/${f.id}" style="${catStyle(f.categoria)}">${esc(f.titolo)}${f.importo ? ' · ' + euro(f.importo.min) : f.penale ? ' · reato' : ''}</a>`).join('')}</div>` : '';
}
function viewProcList() {
  setTitle('Procedure'); setTab('procedure');
  view.innerHTML = `<p class="hint" style="margin:0 2px 12px">Guide passo passo per le situazioni di servizio, con le norme e gli atti da redigere.</p>
    <div class="list">${DATA.proc.map(procItem).join('')}</div>
    <p class="foot">${esc(DATA.procMeta.avvertenza || '')}</p>`;
}
function viewProc(id) {
  setTab('procedure');
  const p = DATA.proc.find(x => x.id === id);
  if (!p) { setTitle('Procedura', true); view.innerHTML = '<div class="empty"><p>Procedura non trovata.</p></div>'; return; }
  setTitle(p.titolo, true);
  const st = procState(id);
  const save = () => store.set('proc.' + id, st);
  view.innerHTML = `
  <div class="inf-head"><span class="cat-chip" style="--cat:var(--accent)">Procedura</span><h2>${esc(p.titolo)}</h2></div>
  <div class="callout info">${esc(DATA.procMeta.avvertenza || '')}</div>
  <div class="section-title" style="display:flex;justify-content:space-between;align-items:center">Passi <button class="btn" id="reset" style="padding:4px 10px;font-size:12.5px;text-transform:none;letter-spacing:0">Azzera</button></div>
  <div class="card">${p.passi.map((s, i) => `
    <div class="step ${st.s.includes(i) ? 'done' : ''}" data-i="${i}">
      <div class="num">${i + 1}</div>
      <div class="st">${esc(s.titolo)}</div>
      ${s.testo ? `<div class="sx">${esc(s.testo)}</div>` : ''}
      ${refChips(s.rif)}${infChips(s.inf)}
      ${(s.bivi || []).map(b => `<div class="bivio"><div class="se">${esc(b.se)}</div><div class="al">${esc(b.allora)}</div>
        ${refChips(b.rif)}${infChips(b.inf)}
        ${b.proc ? `<a class="go" href="#/proc/${b.proc}">Vai alla procedura: ${esc((DATA.proc.find(x => x.id === b.proc) || {}).titolo || '')} ›</a>` : ''}
        ${b.conc ? `<a class="go" href="#/concorso/${b.conc}">Vedi il concorso di violazioni ›</a>` : ''}</div>`).join('')}
    </div>`).join('')}</div>
  <div class="section-title">Atti da redigere</div>
  <div class="card">${p.atti.map((a, i) => `<div class="atto ${st.a.includes(i) ? 'done' : ''}" data-a="${i}"><span class="box"></span>
    <span style="flex:1"><div class="an2">${esc(a.nome)}</div>${a.quando ? `<div class="aq">Quando: ${esc(a.quando)}</div>` : ''}${refChips(a.rif)}</span></div>`).join('')}</div>
  <div class="toolbar" style="margin-top:16px">${segnalaBtn('procedura ' + p.titolo)}</div>
  <p class="foot">Aggiornata al ${esc(fmtDate(DATA.procMeta.aggiornato))}. Tocca il numero o il titolo di un passo per segnarlo come fatto.</p>`;
  view.querySelectorAll('.step').forEach(el => {
    const t = () => { const i = +el.dataset.i; const k = st.s.indexOf(i); k >= 0 ? st.s.splice(k, 1) : st.s.push(i); el.classList.toggle('done', k < 0); save(); };
    el.querySelector('.num').onclick = t; el.querySelector('.st').onclick = t;
  });
  view.querySelectorAll('.atto').forEach(el => el.addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const i = +el.dataset.a; const k = st.a.indexOf(i); k >= 0 ? st.a.splice(k, 1) : st.a.push(i); el.classList.toggle('done', k < 0); save();
  }));
  $('#reset').onclick = () => { st.s = []; st.a = []; save(); viewProc(id); toast('Procedura azzerata'); };
  window.scrollTo(0, 0);
}

function viewConcorso(id) {
  setTab('infrazioni');
  const k = DATA.conc.find(x => x.id === id);
  if (!k) { setTitle('Concorso', true); view.innerHTML = '<div class="empty"><p>Scheda non trovata.</p></div>'; return; }
  setTitle('Concorso di violazioni', true);
  const v = k._v;
  const tot = v.reduce((a, f) => a + (f.importo ? f.importo.min : 0), 0);
  const allRid = v.every(f => f.importo && ridotto(f.importo) != null);
  const totRid = allRid ? v.reduce((a, f) => a + ridotto(f.importo), 0) : null;
  const citAll = v.map(f => cit(f.norme)).join(' + ');
  view.innerHTML = `
  <div class="inf-head"><span class="cat-chip" style="--cat:var(--indigo)">Concorso di violazioni</span><h2>${esc(k.titolo)}</h2></div>
  <div class="card note" style="color:var(--text)">${esc(k.descrizione)}
    ${k.fondamento ? `<div style="margin-top:8px"><a class="btn" href="#/art/${k.fondamento.art}/${k.fondamento.c}">Fondamento: art. ${esc(k.fondamento.art)} c. ${esc(k.fondamento.c)}</a></div>` : ''}</div>
  <div class="section-title">Violazioni da contestare · ${v.length}</div>
  <div class="list">${v.map((f, i) => `${i ? '<div class="plus">+</div>' : ''}${infItem(f)}`).join('')}</div>
  ${tot ? `<div class="section-title">Totale</div>
  <div class="total"><div><div class="lbl">Totale entro 60 giorni</div><div class="val">${euro(tot)}</div></div>
    <div><div class="lbl">Totale ridotto entro 5 giorni</div><div class="val">${totRid != null ? euro(totRid) : '—'}</div></div></div>
  <p class="hint">Somma degli importi minimi${v.some(f => f.importo && f.importo.nota) ? '; per ciclomotori e moto vedi le singole schede' : ''}. Ogni violazione segue il suo verbale e i suoi termini di pagamento.</p>` : ''}
  <div class="citbox"><span style="font-size:15px">${esc(citAll)}</span><button class="icon-btn" id="cpc" aria-label="Copia norme">${ICON.copy}</button></div>
  ${k.note ? `<div class="section-title">Note operative</div><div class="card note">${esc(k.note)}</div>` : ''}
  <div class="toolbar" style="margin-top:16px">${segnalaBtn('concorso ' + k.titolo)}</div>`;
  $('#cpc').onclick = () => copy(citAll);
  window.scrollTo(0, 0);
}

function viewInfList(params) {
  setTitle('Infrazioni'); setTab('infrazioni');
  const cats = [...new Set(DATA.inf.map(f => f.categoria))];
  const sel = params.get('cat');
  const list = DATA.inf.filter(f => !sel || f.categoria === sel);
  view.innerHTML = `
  <a class="card item jump" href="#/violazioni" style="margin-bottom:12px"><div class="grow"><div class="ttl">Tutte le violazioni del Codice</div><div class="sub">${DATA.auto.length} violazioni ricavate dal testo vigente, per articolo</div></div>${ICON.chev}</a>
  <div class="section-title">Schede verificate</div>
  <div class="chips"><a class="chip ${!sel ? 'sel' : ''}" href="#/infrazioni">Tutte</a>${cats.map(c => `<a class="chip ${sel === c ? 'sel' : ''}" style="${catStyle(c)}" href="#/infrazioni?cat=${encodeURIComponent(c)}"><span class="cat-dot"></span>${esc(c)}</a>`).join('')}</div>
  ${list.length ? (sel ? `<div class="list">${list.map(infItem).join('')}</div>` :
      cats.map(c => `<div class="section-title">${esc(c)}</div><div class="list">${DATA.inf.filter(f => f.categoria === c).map(infItem).join('')}</div>`).join(''))
      : '<div class="empty"><p>Prontuario non ancora disponibile.</p></div>'}
  ${!sel && DATA.conc.length ? `<div class="section-title">Concorso di violazioni</div><div class="list">${DATA.conc.map(concItem).join('')}</div>` : ''}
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
    return `<details class="card titolo" data-k="${esc(g.key)}" ${open === g.key ? 'open' : ''}><summary><span class="n">${g.key === 'ALL.' ? 'All.' : g.key === 'ALT' ? 'Altre' : 'Tit. ' + esc(g.key)}</span><span class="t">${esc(g.t ? g.t[1] : '')}<br><span class="badge">${g.key === 'ALL.' ? 'Tabella punti patente' : g.key === 'ALT' ? 'Monopattini elettrici' : 'artt. ' + esc(all[0]) + '–' + esc(all[all.length - 1])}</span></span>${ICON.chev}</summary>
    ${g.parts.map(p => `${p.capo || p.sezione ? `<div class="capo-h">${[p.capo && 'Capo ' + p.capo[0] + ' · ' + p.capo[1], p.sezione && 'Sezione ' + p.sezione[0] + ' · ' + p.sezione[1]].filter(Boolean).map(esc).join('<br>')}</div>` : ''}
      ${p.articoli.map(n => `<a class="art-row" href="#/art/${n}"><span class="an">${n === 'tabella-punti' ? 'Tab.' : EXTRA[n] ? 'L. 160' : 'Art. ' + esc(n)}</span><span class="ar">${esc(DATA.cds.articoli[n].r)}</span></a>`).join('')}`).join('')}
    </details>`;
  }).join('')}`;
  view.querySelectorAll('details.titolo').forEach(d => d.addEventListener('toggle', () => { if (d.open) { store.set('openTit', d.dataset.k); view.querySelectorAll('details.titolo').forEach(o => o !== d && (o.open = false)); } }));
}

function fmtDate(s) { if (!s) return '—'; const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : s; }

/* ---------------- ordinanze di Marsala: sintesi e mappe ---------------- */
const MIS = {
  divieto_transito: { l: 'Divieto di transito', c: '#dc2626', inf: 'ordinanza-comunale' },
  divieto_sosta_rimozione: { l: 'Divieto di sosta con rimozione', c: '#2563eb', inf: 'sosta-divieto-centro' },
  divieto_fermata: { l: 'Divieto di fermata', c: '#65a30d', inf: 'ordinanza-comunale' },
  senso_unico: { l: 'Senso unico', c: '#7c3aed', inf: 'ordinanza-comunale' }, // unslop-ignore: colore di categoria, serve una tinta distinta sulla mappa
  senso_unico_alternato: { l: 'Senso unico alternato', c: '#d97706' },
  obbligo_direzione: { l: 'Obbligo di direzione', c: '#0d9488', inf: 'segnaletica' },
  limitazione_mezzi: { l: 'Limitazione mezzi pesanti', c: '#475569', inf: 'ordinanza-comunale' },
  stallo_riservato: { l: 'Stallo riservato', c: '#0284c7', inf: 'sosta-disabili' },
  ztl: { l: 'Zona a traffico limitato', c: '#92400e', inf: 'ztl' },
  varco: { l: 'Varco elettronico', c: '#111827' },
  divieto_merci: { l: 'Divieto veicoli merci', c: '#475569', inf: 'ordinanza-comunale' },
  carico_scarico: { l: 'Stallo carico e scarico', c: '#ca8a04', inf: 'sosta-carico-scarico' },
  altro: { l: 'Altra disciplina', c: '#64748b' },
};
const misInfo = t => MIS[t] || MIS.altro;
const oggiISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const ddmm = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '';
function statoOrd(s) {
  if (!s) return null;
  const t = oggiISO(), p = s.periodo || {};
  if (s.annullata_da) return { k: 'annullata', l: 'Annullata', c: '#64748b' };
  if (s.giorni) {
    if (s.giorni.includes(t)) return { k: 'attiva', l: 'Oggi', c: '#16a34a' };
    const next = s.giorni.find(g => g > t);
    return next ? { k: 'futura', l: 'Prossima: ' + ddmm(next), c: '#d97706' } : { k: 'scaduta', l: 'Scaduta', c: '#64748b' };
  }
  if (p.dal && t < p.dal) return { k: 'futura', l: 'Dal ' + ddmm(p.dal), c: '#d97706' };
  if (p.al && t > p.al) return { k: 'scaduta', l: 'Scaduta', c: '#64748b' };
  if (p.dal === t && p.al === t) return { k: 'attiva', l: 'Oggi', c: '#16a34a' };
  return { k: 'attiva', l: s.permanente ? 'In vigore' : 'In vigore' + (p.al ? ' fino al ' + ddmm(p.al) : ''), c: '#16a34a' };
}
const misAttiva = (m, s) => { const t = oggiISO(); return !(m.dal && t < m.dal) && !(m.al && t > m.al) && statoOrd(s).k === 'attiva'; };
let ordExtraPromise = null;
function loadOrdExtra() {
  return ordExtraPromise ||= Promise.all([loadJSON('data/ordinanze-sintesi.json', { sintesi: {} }), loadJSON('data/ordinanze-geo.json', {})])
    .then(([s, g]) => { DATA.ordSint = s.sintesi || {}; DATA.ordGeo = g || {}; });
}
let regolePromise = null;
function loadRegole() {
  return regolePromise ||= Promise.all([loadJSON('data/regole-marsala.json', { regole: {} }), loadJSON('data/regole-geo.json', {})])
    .then(([r, g]) => { DATA.regole = r; DATA.regoleGeo = g || {}; });
}
let leafletPromise = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return leafletPromise ||= new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.append(css);
    const js = document.createElement('script'); js.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'; js.onload = res; js.onerror = rej; document.head.append(js);
  });
}
// disegna i luoghi di una o più ordinanze; ritorna l'elenco dei luoghi non trovati
async function disegnaMappa(el, items) {
  try { await loadLeaflet(); } catch { el.innerHTML = '<div class="maperr">Mappa non disponibile senza connessione.</div>'; return; }
  const map = L.map(el, { zoomControl: true, attributionControl: true, scrollWheelZoom: false, tap: true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const b = L.latLngBounds([]), bu = L.latLngBounds([]);
  const extraurbano = n => /^(contrada|c\/da|ss|sp|s\.s|strada statale|strada provinciale)/i.test(n || '');
  // la sosta va sotto (fascia larga e trasparente), le altre misure sopra (linea piena)
  const ordine = f => f.mt === 'divieto_sosta_rimozione' || f.mt === 'ztl' ? 0 : f.tipo === 'punto' ? 2 : 1;
  const tutte = items.flatMap(it => (it.feats || []).map(f => ({ ...f, mt: (it.s.misure[f.m] || {}).tipo, it })));
  tutte.sort((x, y) => ordine(x) - ordine(y));
  for (const f of tutte) {
    const { id, s, soloAttive } = f.it;
    {
      if (!f.coords) continue;
      const m = s.misure[f.m]; if (!m) continue;
      if (soloAttive && !misAttiva(m, s)) continue;
      const mi = misInfo(m.tipo);
      const pop = `<b>${esc(mi.l)}</b><br>${esc(f.nome)}${m.orari ? '<br>' + esc(m.orari) : ''}${items.length > 1 ? `<br><a href="${f.it.href || '#/ord/' + id}">Apri la scheda ›</a>` : ''}`;
      for (const seg of f.coords) {
        let lay;
        if (seg.length === 1) lay = f.tipo === 'punto'
          ? L.circleMarker(seg[0], { radius: 8, color: '#fff', weight: 3, fillColor: mi.c, fillOpacity: 1 })
          : L.circleMarker(seg[0], { radius: 9, color: mi.c, weight: 3, fillOpacity: .35 });
        else if (f.tipo === 'area') lay = L.polygon(seg, { color: mi.c, weight: 3, fillOpacity: .3 });
        else lay = f.mt === 'divieto_sosta_rimozione' || f.mt === 'ztl'
          ? L.polyline(seg, { color: mi.c, weight: 14, opacity: .45, lineCap: 'butt', dashArray: f.tratto_non_trovato ? '10 8' : null })
          : L.polyline(seg, { color: mi.c, weight: 5, opacity: .95, dashArray: f.tratto_non_trovato ? '8 8' : null });
        lay.bindPopup(pop).addTo(map);
        const lb = lay.getBounds ? lay.getBounds() : L.latLng(seg[0]);
        b.extend(lb);
        const cc = lb.getCenter ? lb.getCenter() : lb;
        if (!extraurbano(f.nome) && L.latLng(37.7988, 12.4363).distanceTo(cc) < 2500) bu.extend(lb);
      }
      // tratto intero di pochi metri: aggiungo un pallino, perché a zoom basso la linea sparisce
      if (f.tipo !== 'area' && f.coords.some(sg => sg.length > 1)) {
        const fb = L.latLngBounds(f.coords.flat());
        if (fb.getNorthWest().distanceTo(fb.getSouthEast()) < 30)
          L.circleMarker(fb.getCenter(), { radius: 8, color: '#fff', weight: 2, fillColor: mi.c, fillOpacity: 1 }).bindPopup(pop).addTo(map);
      }
    }
  }
  // con più ordinanze si parte dal centro abitato (le contrade si vedono allontanando la mappa)
  const fit = items.length > 1 && bu.isValid() ? bu : b;
  if (fit.isValid()) map.fitBounds(fit.pad(0.12), { maxZoom: 17 }); else map.setView([37.7988, 12.4363], 14);
  setTimeout(() => map.invalidateSize(), 200);
}
function ordCard(o) {
  const s = DATA.ordSint[o.id], st = statoOrd(s);
  const nuova = o.rilevata && Date.now() - Date.parse(o.rilevata) < 7 * 864e5;
  const href = s ? `#/ord/${o.id}` : (o.pdf || o.url);
  return `<a class="card item ordc" href="${esc(href)}" ${s ? '' : 'target="_blank" rel="noopener"'}><div class="row"><div class="grow">
    <div class="kicker">${esc(o.tipo || 'Ordinanza')} n. ${esc(o.numero || '—')} del ${esc(fmtDate(o.data))} ${nuova ? '<span class="badge acc">Nuova</span>' : ''}</div>
    <div class="ttl ${s ? '' : 'clamp'}">${esc(s ? s.titolo : o.oggetto)}</div>
    ${s ? `<div class="sub">${esc(s.periodo?.testo || '')}</div><div class="mchips">${st ? `<span class="stato" style="--c:${st.c}">${esc(st.l)}</span>` : ''}${[...new Set(s.misure.map(m => m.tipo))].map(t => `<span class="mchip" style="--c:${misInfo(t).c}">${esc(misInfo(t).l)}</span>`).join('')}</div>`
      : (o.pubblicazione ? `<div class="sub">In pubblicazione ${esc(o.pubblicazione)} · sintesi non disponibile</div>` : '')}
    </div>${s ? ICON.chev : ICON.ext}</div></a>`;
}
function viewMarsala(params) {
  setTitle('Ordinanze Marsala'); setTab('marsala');
  if (!DATA.ordLoaded || !DATA.ordSint) {
    view.innerHTML = '<div class="loading">Caricamento delle ordinanze…</div>';
    Promise.all([loadOrd(), loadOrdExtra()]).then(() => { if (location.hash.startsWith('#/marsala')) viewMarsala(params); }); return;
  }
  const { meta = {}, ordinanze = [] } = DATA.ord;
  const q = params.get('q') || '';
  const vista = params.get('v') || 'oggi';
  if (vista === 'regole') return viewRegole(ordinanze.length);
  const attive = ordinanze.filter(o => { const st = statoOrd(DATA.ordSint[o.id]); return st && st.k === 'attiva'; });
  const prossime = ordinanze.filter(o => { const st = statoOrd(DATA.ordSint[o.id]); return st && st.k === 'futura'; });
  view.innerHTML = `
  <div class="chips seg"><a class="chip ${vista === 'oggi' ? 'sel' : ''}" href="#/marsala?v=oggi">In vigore oggi · ${attive.length}</a><a class="chip ${vista === 'tutte' ? 'sel' : ''}" href="#/marsala?v=tutte">Tutte · ${ordinanze.length}</a><a class="chip ${vista === 'regole' ? 'sel' : ''}" href="#/marsala?v=regole">Regole fisse</a></div>
  ${vista === 'oggi' ? `
    <div class="mapbox" id="mapAll"></div>
    <div class="legend">${Object.entries(MIS).filter(([k]) => attive.some(o => DATA.ordSint[o.id].misure.some(m => m.tipo === k))).map(([k, v]) => `<span><i style="background:${v.c}"></i>${esc(v.l)}</span>`).join('')}</div>
    <div class="section-title">In vigore oggi · ${attive.length}</div>
    <div class="list">${attive.map(ordCard).join('') || '<div class="empty"><p>Nessuna ordinanza sintetizzata in vigore oggi.</p></div>'}</div>
    ${prossime.length ? `<div class="section-title">Prossime</div><div class="list">${prossime.map(ordCard).join('')}</div>` : ''}`
  : `<div class="searchbox"><label class="searchfield">${ICON.search}
    <input id="oq" type="search" placeholder="Cerca per via, oggetto o numero" value="${esc(q)}" autocomplete="off"></label></div>
    <div id="olist"></div>`}
  <p class="foot">${meta.ultimo_controllo ? 'Ultimo controllo dell’albo: ' + esc(fmtDateTime(meta.ultimo_controllo)) + '<br>' : ''}Le sintesi aiutano la consultazione: fa fede il provvedimento pubblicato all'albo pretorio.</p>`;
  if (vista === 'oggi') {
    disegnaMappa($('#mapAll'), attive.map(o => ({ id: o.id, s: DATA.ordSint[o.id], feats: DATA.ordGeo[o.id], soloAttive: true })));
    return;
  }
  const render = () => {
    const nq = norm($('#oq').value);
    const list = ordinanze.filter(o => !nq || nq.split(' ').every(w => norm([o.numero, o.oggetto, o.tipo, o.data, o.testo, JSON.stringify(DATA.ordSint[o.id] || '')].join(' ')).includes(w)));
    $('#olist').innerHTML = list.length ? `<div class="list">${list.map(ordCard).join('')}</div>` : `<div class="empty">${ICON.doc}<p>Nessuna ordinanza corrisponde alla ricerca.</p></div>`;
  };
  $('#oq').addEventListener('input', render);
  render();
}
function viewOrd(id) {
  setTab('marsala');
  if (!DATA.ordLoaded || !DATA.ordSint) {
    setTitle('Ordinanza', true); view.innerHTML = '<div class="loading">Caricamento…</div>';
    Promise.all([loadOrd(), loadOrdExtra()]).then(() => { if (location.hash.startsWith('#/ord/')) viewOrd(id); }); return;
  }
  const o = DATA.ord.ordinanze.find(x => x.id === id), s = DATA.ordSint[id];
  if (!o || !s) { setTitle('Ordinanza', true); view.innerHTML = '<div class="empty"><p>Sintesi non disponibile.</p></div>'; return; }
  setTitle('Ordinanza n. ' + o.numero, true);
  const st = statoOrd(s), feats = DATA.ordGeo[id] || [];
  const nonTrov = feats.filter(f => !f.trovato).map(f => f.nome);
  const tratti = feats.filter(f => f.tratto_non_trovato).map(f => f.nome);
  const contest = [...new Set(s.misure.map(m => m.inf || misInfo(m.tipo).inf).filter(Boolean))];
  const rel = s.annulla ? DATA.ord.ordinanze.find(x => x.id === s.annulla) : s.annullata_da ? DATA.ord.ordinanze.find(x => x.id === s.annullata_da) : null;
  view.innerHTML = `
  <div class="inf-head"><span class="stato big" style="--c:${st.c}">${esc(st.l)}</span><h2>${esc(s.titolo)}</h2>
    <div class="crumbs">${esc(o.tipo)} n. ${esc(o.numero)} del ${esc(fmtDate(o.data))}${s.motivo ? ' · ' + esc(s.motivo) : ''}</div></div>
  ${rel ? `<a class="callout ${s.annullata_da ? 'danger' : ''}" style="display:block" href="#/ord/${rel.id}">${s.annullata_da ? 'Annullata e sostituita dalla' : 'Questa ordinanza annulla la'} n. ${esc(rel.numero)} ›</a>` : ''}
  <div class="citbox" style="font-size:16px;font-weight:700"><span>${esc(s.periodo?.testo || '')}</span></div>
  ${feats.some(f => f.coords) ? `<div class="mapbox" id="mapOrd"></div>
    <div class="legend">${[...new Set(s.misure.map(m => m.tipo))].map(t => `<span><i style="background:${misInfo(t).c}"></i>${esc(misInfo(t).l)}</span>`).join('')}</div>` : ''}
  ${nonTrov.length ? `<p class="hint">Non disegnati sulla mappa: ${nonTrov.map(esc).join(', ')}.</p>` : ''}
  ${tratti.length ? `<p class="hint">Tratto non individuato con precisione (linea tratteggiata = intera strada): ${[...new Set(tratti)].map(esc).join(', ')}.</p>` : ''}
  ${s.misure.length ? `<div class="section-title">Misure</div>` : ''}
  <div class="list">${s.misure.map(m => { const mi = misInfo(m.tipo); const att = misAttiva(m, s); return `
    <div class="card misura" style="--c:${mi.c}">
      <div class="mh"><span class="mt">${esc(mi.l)}</span>${m.orari ? `<span class="mo">${esc(m.orari)}</span>` : ''}${m.al && oggiISO() > m.al ? '<span class="badge">conclusa</span>' : ''}</div>
      ${m.dettagli ? `<div class="md">${esc(m.dettagli)}</div>` : ''}
      <ul class="luoghi">${(m.luoghi || []).map(l => `<li><b>${esc(l.strada)}</b>${l.da ? ` · da ${esc(l.da)} a ${esc(l.a || '')}` : ''}${l.nota ? `<span> · ${esc(l.nota)}</span>` : ''}</li>`).join('')}</ul>
    </div>`; }).join('')}</div>
  ${s.deroghe && s.deroghe.length ? `<div class="section-title">Chi può passare o sostare</div><div class="card note" style="color:var(--text)"><ul class="plain">${s.deroghe.map(d => `<li>${esc(d)}</li>`).join('')}</ul></div>` : ''}
  ${s.da_sapere && s.da_sapere.length ? `<div class="section-title">Da sapere</div>${s.da_sapere.map(d => `<div class="callout">${esc(d)}</div>`).join('')}` : ''}
  ${contest.length ? `<div class="section-title">Cosa contestare</div>${infChips(contest)}` : ''}
  <div class="toolbar" style="margin-top:16px">
    ${o.pdf ? `<a class="btn primary" href="${esc(o.pdf)}" target="_blank" rel="noopener">${ICON.doc}Testo integrale (PDF)</a>` : ''}
    <a class="btn" href="${esc(o.url)}" target="_blank" rel="noopener">${ICON.ext}Albo pretorio</a>
    ${segnalaBtn('ordinanza ' + o.numero)}
  </div>
  <p class="foot">Sintesi a supporto della consultazione: fa fede il provvedimento pubblicato.</p>`;
  if ($('#mapOrd')) disegnaMappa($('#mapOrd'), [{ id, s, feats }]);
  window.scrollTo(0, 0);
}
/* ---------- regole permanenti (ZTL, strisce blu…) ---------- */
function regolaCard(id, r) {
  return `<a class="card item ordc" href="#/regola/${id}"><div class="row"><div class="grow">
    <div class="kicker">Regola permanente${r.da_verificare?.length ? ' <span class="badge acc">in parte da verificare</span>' : ''}</div>
    <div class="ttl">${esc(r.titolo)}</div><div class="sub">${esc(r.sottotitolo || r.periodo?.testo || '')}</div>
    <div class="mchips">${[...new Set(r.misure.map(m => m.tipo))].map(t => `<span class="mchip" style="--c:${misInfo(t).c}">${esc(misInfo(t).l)}</span>`).join('')}</div>
    </div>${ICON.chev}</div></a>`;
}
function viewRegole(nTutte) {
  setTitle('Ordinanze Marsala'); setTab('marsala');
  if (!DATA.regole) { view.innerHTML = '<div class="loading">Caricamento…</div>'; loadRegole().then(() => { if (/v=regole/.test(location.hash)) viewRegole(nTutte); }); return; }
  const R = DATA.regole.regole || {}, ids = Object.keys(R);
  const conMappa = ids.filter(id => (DATA.regoleGeo[id] || []).some(f => f.coords));
  const tipi = [...new Set(conMappa.flatMap(id => R[id].misure.filter(m => (m.luoghi || []).length).map(m => m.tipo)))];
  view.innerHTML = `
  <div class="chips seg"><a class="chip" href="#/marsala?v=oggi">In vigore oggi</a><a class="chip" href="#/marsala?v=tutte">Tutte · ${nTutte}</a><a class="chip sel" href="#/marsala?v=regole">Regole fisse</a></div>
  <div class="mapbox" id="mapReg"></div>
  <div class="legend">${tipi.map(t => `<span><i style="background:${misInfo(t).c}"></i>${esc(misInfo(t).l)}</span>`).join('')}</div>
  <div class="section-title">Regole permanenti · ${ids.length}</div>
  <div class="list">${ids.map(id => regolaCard(id, R[id])).join('')}</div>
  <p class="foot">Raccolte dagli atti pubblicati dal Comune e dalla stampa locale (aggiornate al ${esc(fmtDate(DATA.regole.aggiornato))}). Ogni scheda indica le fonti e cosa resta da verificare: fa fede il provvedimento del Comando.</p>`;
  disegnaMappa($('#mapReg'), conMappa.map(id => ({ id, s: R[id], feats: DATA.regoleGeo[id], href: '#/regola/' + id })));
}
function viewRegola(id) {
  setTab('marsala');
  if (!DATA.regole) { setTitle('Regola', true); view.innerHTML = '<div class="loading">Caricamento…</div>'; loadRegole().then(() => { if (location.hash.startsWith('#/regola/')) viewRegola(id); }); return; }
  const s = (DATA.regole.regole || {})[id];
  if (!s) { setTitle('Regola', true); view.innerHTML = '<div class="empty"><p>Scheda non trovata.</p></div>'; return; }
  setTitle(s.titolo, true);
  const feats = DATA.regoleGeo[id] || [];
  const nonTrov = feats.filter(f => !f.trovato).map(f => f.nome);
  const contest = s.inf && s.inf.length ? s.inf : [...new Set(s.misure.map(m => m.inf || misInfo(m.tipo).inf).filter(Boolean))];
  view.innerHTML = `
  <div class="inf-head"><span class="stato big" style="--c:#16a34a">Permanente</span><h2>${esc(s.titolo)}</h2>
    <div class="crumbs">${esc(s.sottotitolo || '')}${s.motivo ? ' · ' + esc(s.motivo) : ''}</div></div>
  <div class="citbox" style="font-size:16px;font-weight:700"><span>${esc(s.periodo?.testo || '')}</span></div>
  ${s.da_verificare?.length ? `<div class="callout"><b>Da verificare</b><ul class="plain">${s.da_verificare.map(d => `<li>${esc(d)}</li>`).join('')}</ul></div>` : ''}
  ${feats.some(f => f.coords) ? `<div class="mapbox" id="mapReg1"></div>
    <div class="legend">${[...new Set(s.misure.filter(m => (m.luoghi || []).length).map(m => m.tipo))].map(t => `<span><i style="background:${misInfo(t).c}"></i>${esc(misInfo(t).l)}</span>`).join('')}</div>` : ''}
  ${nonTrov.length ? `<p class="hint">Non disegnati sulla mappa: ${nonTrov.map(esc).join(', ')}.</p>` : ''}
  ${s.misure.length ? `<div class="section-title">Cosa prevede</div>` : ''}
  <div class="list">${s.misure.map(m => { const mi = misInfo(m.tipo); return `
    <div class="card misura" style="--c:${mi.c}">
      <div class="mh"><span class="mt">${esc(mi.l)}</span>${m.orari ? `<span class="mo">${esc(m.orari)}</span>` : ''}</div>
      ${m.dettagli ? `<div class="md">${esc(m.dettagli)}</div>` : ''}
      ${(m.luoghi || []).length ? `<ul class="luoghi">${m.luoghi.map(l => `<li><b>${esc(l.strada)}</b>${l.incrocio ? ` · incrocio con ${esc(l.incrocio)}` : ''}${l.da ? ` · da ${esc(l.da)} a ${esc(l.a || '')}` : ''}${l.nota ? `<span> · ${esc(l.nota)}</span>` : ''}</li>`).join('')}</ul>` : ''}
    </div>`; }).join('')}</div>
  ${s.deroghe?.length ? `<div class="section-title">Chi può passare o sostare</div><div class="card note" style="color:var(--text)"><ul class="plain">${s.deroghe.map(d => `<li>${esc(d)}</li>`).join('')}</ul></div>` : ''}
  ${s.da_sapere?.length ? `<div class="section-title">Da sapere</div>${s.da_sapere.map(d => `<div class="callout">${esc(d)}</div>`).join('')}` : ''}
  ${contest.length ? `<div class="section-title">Cosa contestare</div>${infChips(contest)}` : ''}
  ${s.fonti?.length ? `<div class="section-title">Fonti</div><div class="list">${s.fonti.map(f => `<a class="card item" href="${esc(f.url)}" target="_blank" rel="noopener"><div class="row"><div class="grow"><div class="ttl" style="font-size:15px">${esc(f.titolo)}</div></div>${ICON.ext}</div></a>`).join('')}</div>` : ''}
  <div class="toolbar" style="margin-top:16px">${segnalaBtn('regola ' + s.titolo)}</div>
  <p class="foot">Scheda di consultazione: fa fede il provvedimento del Comando di Polizia Municipale.</p>`;
  if ($('#mapReg1')) disegnaMappa($('#mapReg1'), [{ id, s, feats }]);
  window.scrollTo(0, 0);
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

function showUpdateBanner() {
  if (document.getElementById('upd')) return;
  const d = document.createElement('div');
  d.id = 'upd'; d.className = 'upd';
  d.innerHTML = '<span>È disponibile una nuova versione dell’app</span><button class="btn primary">Aggiorna</button>';
  d.querySelector('button').onclick = () => location.reload();
  document.body.append(d);
}
function segnalaBtn(oggetto) {
  return `<button class="btn" data-segnala="${esc(oggetto)}">${ICON.flag}Segnala un errore</button>`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-segnala]'); if (!b) return;
  const cfg = DATA.config.segnalazioni || {};
  const titolo = 'CdS Tascabile – segnalazione: ' + b.dataset.segnala;
  const testo = titolo + '\nPagina: ' + location.href + '\n\nCosa non va (errore, importo cambiato, caso mancante):\n';
  if (cfg.email) { location.href = 'mailto:' + cfg.email + '?subject=' + encodeURIComponent(titolo) + '&body=' + encodeURIComponent(testo); return; }
  if (navigator.share) { try { await navigator.share({ title: titolo, text: testo }); return; } catch (err) { if (err.name === 'AbortError') return; } }
  window.open('https://t.me/share/url?url=' + encodeURIComponent(location.href) + '&text=' + encodeURIComponent(testo), '_blank');
});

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
    case 'concorso': return viewConcorso(p[1]);
    case 'violazioni': return viewViolazioni(p[1], params);
    case 'procedure': return viewProcList();
    case 'proc': return viewProc(p[1]);
    case 'ord': return viewOrd(p[1]);
    case 'regola': return viewRegola(p[1]);
    case 'servizio': return window.viewServizio ? viewServizio(params) : setTimeout(route, 60);
    case 'infrazioni': return viewInfList(params);
    case 'codice': return viewCodice();
    case 'marsala': return viewMarsala(params);
    case 'preferiti': return viewFavs();
    default: return viewSearch(params);
  }
}
$('#backBtn').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/cerca');
$('#favNavBtn').onclick = () => location.hash = '#/preferiti';
const THEMES = { auto: ['Tema automatico', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4v16" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>'],
  light: ['Tema chiaro', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'],
  dark: ['Tema scuro', '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>'] };
function applyTheme(t, announce) {
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  $('#themeBtn').innerHTML = THEMES[t][1]; $('#themeBtn').setAttribute('aria-label', THEMES[t][0]);
  if (announce) toast(THEMES[t][0]);
}
applyTheme(store.get('theme', 'auto'));
$('#themeBtn').onclick = () => { const order = ['auto', 'light', 'dark']; const t = order[(order.indexOf(store.get('theme', 'auto')) + 1) % 3]; store.set('theme', t); applyTheme(t, true); };
window.addEventListener('hashchange', route);

(async () => {
  view.innerHTML = '<div class="loading">Caricamento…</div>';
  await loadFast();
  route();
  loadHeavy().then(() => {
    // aggiorna la vista corrente con il testo del Codice, senza perdere quanto scritto nella ricerca
    const q = document.getElementById('q');
    if (q && location.hash.startsWith('#/cerca')) q.dispatchEvent(new Event('input'));
    else if (!/^#\/(proc|procedure|marsala|regola|servizio|preferiti)/.test(location.hash)) route();
  });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(() => { });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) showUpdateBanner(); });
  }
})();
