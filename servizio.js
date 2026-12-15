/* Foglio di servizio: foto o PDF salvati SOLO sul telefono (IndexedDB). Nulla viene inviato in rete. */
(() => {
  const DB = 'cds-servizio', ST = 'fogli', TIENI_GIORNI = 7;

  function db() {
    return new Promise((ok, ko) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'data' });
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
    });
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((ok, ko) => {
      const t = d.transaction(ST, mode), s = t.objectStore(ST); let out;
      Promise.resolve(fn(s)).then(v => { out = v; });
      t.oncomplete = () => ok(out); t.onerror = () => ko(t.error);
    });
  }
  const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const tutti = () => tx('readonly', s => req(s.getAll()));
  const leggi = data => tx('readonly', s => req(s.get(data)));
  const salva = f => tx('readwrite', s => req(s.put(f)));
  const elimina = data => tx('readwrite', s => req(s.delete(data)));

  const isoDi = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const oggi = () => isoDi(new Date());
  const domani = () => { const d = new Date(); d.setDate(d.getDate() + 1); return isoDi(d); };
  const GG = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  const MM = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  function etichetta(iso) {
    const d = new Date(iso + 'T12:00:00');
    const rel = iso === oggi() ? 'Oggi · ' : iso === domani() ? 'Domani · ' : '';
    return rel + GG[d.getDay()] + ' ' + d.getDate() + ' ' + MM[d.getMonth()];
  }
  const breve = iso => { const d = new Date(iso + 'T12:00:00'); return (iso === oggi() ? 'Oggi' : iso === domani() ? 'Domani' : GG[d.getDay()].slice(0, 3) + ' ' + d.getDate()); };

  // I fogli più vecchi di una settimana si cancellano da soli.
  async function pulisci() {
    const lim = new Date(); lim.setDate(lim.getDate() - TIENI_GIORNI);
    const l = isoDi(lim);
    for (const f of await tutti()) if (f.data < l) await elimina(f.data);
  }

  /* ---- conversione dei file: immagini ridimensionate, PDF trasformati in immagini ---- */
  const MAXLATO = 2600;
  async function canvasBlob(cv) { return new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.86)); }
  async function daImmagine(file) {
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, MAXLATO / Math.max(bmp.width, bmp.height));
      if (k === 1 && file.size < 2.5e6) return [file];
      const cv = document.createElement('canvas');
      cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      return [await canvasBlob(cv)];
    } catch (_) { return [file]; }
  }
  let pdfjs = null;
  async function daPdf(file, avanz) {
    if (!pdfjs) {
      pdfjs = await import('./lib/pdfjs/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('lib/pdfjs/pdf.worker.min.mjs', location.href).href;
    }
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const out = [];
    for (let i = 1; i <= Math.min(doc.numPages, 12); i++) {
      avanz && avanz(`Pagina ${i} di ${doc.numPages}…`);
      const pg = await doc.getPage(i);
      const v0 = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: Math.min(3, MAXLATO / Math.max(v0.width, v0.height)) });
      const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: ctx, viewport: vp }).promise;
      out.push(await canvasBlob(cv));
    }
    return out;
  }
  async function converti(files, avanz) {
    const pagine = [];
    for (const f of files) {
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')) pagine.push(...await daPdf(f, avanz));
      else if ((f.type || '').startsWith('image/')) pagine.push(...await daImmagine(f));
    }
    return pagine;
  }

  /* ---- file arrivati con "Condividi" da WhatsApp (Android): li lascia il service worker ---- */
  async function fileCondivisi() {
    if (!('caches' in window)) return [];
    const c = await caches.open('cds-condivisi');
    const ks = await c.keys(), out = [];
    for (const k of ks) {
      const r = await c.match(k); const b = await r.blob();
      out.push(new File([b], decodeURIComponent(r.headers.get('X-Nome') || 'foglio'), { type: b.type }));
    }
    return out;
  }
  async function svuotaCondivisi() { if ('caches' in window) await caches.delete('cds-condivisi'); }

  /* ---- schermate ---- */
  const urls = [];
  const url = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
  const liberaUrl = () => { while (urls.length) URL.revokeObjectURL(urls.pop()); };

  async function viewServizio(params) {
    setTitle('Servizio'); setTab('servizio');
    liberaUrl();
    await pulisci().catch(() => { });
    if (params.get('condiviso')) {
      const f = await fileCondivisi();
      if (f.length) return formImporta(f, true);
    }
    const fogli = (await tutti().catch(() => [])).sort((a, b) => a.data.localeCompare(b.data));
    const t = oggi();
    const scelto = params.get('d') || (fogli.find(f => f.data === t) || fogli.find(f => f.data > t) || fogli[fogli.length - 1] || {}).data;
    const f = fogli.find(x => x.data === scelto);
    view.innerHTML = `
      <div class="srv-top"><label class="btn primary">+ Aggiungi foglio di un giorno<input id="srvFile" type="file" accept="image/*,application/pdf" multiple hidden></label></div>
      ${fogli.length ? `<div class="section-title">Giorni salvati</div><div class="chips seg srv-giorni">${fogli.map(x => `<a class="chip ${x.data === scelto ? 'sel' : ''}" href="#/servizio?d=${x.data}">${esc(breve(x.data))}</a>`).join('')}</div>` : ''}
      ${f ? `
        <div class="srv-head"><h2>${esc(etichetta(f.data))}</h2>${f.nota ? `<div class="crumbs">${esc(f.nota)}</div>` : ''}</div>
        <div class="srv-pagine">${f.pagine.map((p, i) => `<button class="srv-pag" data-i="${i}" aria-label="Apri la pagina ${i + 1} a schermo intero"><img src="${url(p)}" alt="Foglio di servizio, pagina ${i + 1}"></button>`).join('')}</div>
        <p class="hint">Tocca una pagina per ingrandirla.</p>
        <div class="toolbar"><button class="btn" id="srvAgg">Aggiungi pagine a questo giorno</button><button class="btn" id="srvDel">Elimina questo giorno</button></div>`
      : `<div class="empty"><p><b>Nessun foglio salvato.</b></p><p>Tocca «Aggiungi foglio di un giorno» e scegli la foto o il PDF del servizio che ricevi su WhatsApp: resta solo su questo telefono. Puoi salvare più giorni (oggi, domani, i prossimi).</p></div>`}
      <div class="callout"><b>Riservatezza.</b> I fogli restano solo in questo telefono e non vengono inviati a nessuno. Si cancellano da soli dopo ${TIENI_GIORNI} giorni, oppure con «Elimina».</div>
      ${/Android/i.test(navigator.userAgent) ? '<p class="hint">Da WhatsApp: tieni premuta la foto → Condividi → CdS Tascabile (con l\'app installata sulla schermata Home).</p>' : '<p class="hint">Su iPhone: da WhatsApp salva la foto, poi qui tocca «Aggiungi foglio di un giorno».</p>'}`;
    $('#srvFile').addEventListener('change', e => { const fs = [...e.target.files]; if (fs.length) formImporta(fs, false); });
    if (f) {
      view.querySelectorAll('.srv-pag').forEach(b => b.addEventListener('click', () => apriZoom(f.pagine, +b.dataset.i)));
      $('#srvDel').addEventListener('click', async () => { if (confirm('Eliminare dal telefono il foglio di ' + etichetta(f.data) + '?')) { await elimina(f.data); location.hash = '#/servizio'; } });
      $('#srvAgg').addEventListener('click', () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*,application/pdf'; i.multiple = true; i.onchange = () => i.files.length && formImporta([...i.files], false, f.data); i.click(); });
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  }

  function formImporta(files, condivisi, dataFissa) {
    setTitle('Aggiungi foglio', true); setTab('servizio');
    const d0 = dataFissa || (new Date().getHours() >= 14 ? domani() : oggi());
    view.innerHTML = `
      <div class="srv-head"><h2>${files.length === 1 ? '1 file' : files.length + ' file'} da salvare</h2><div class="crumbs">${files.map(f => esc(f.name || 'foto')).join(', ')}</div></div>
      ${dataFissa ? `<p>Le pagine verranno aggiunte al foglio di <b>${esc(etichetta(dataFissa))}</b>.</p>` : `
      <div class="section-title">Per quale giorno è il servizio?</div>
      <div class="chips seg"><button class="chip ${d0 === oggi() ? 'sel' : ''}" data-d="${oggi()}">Oggi</button><button class="chip ${d0 === domani() ? 'sel' : ''}" data-d="${domani()}">Domani</button></div>
      <label class="srv-campo">Altra data <input type="date" id="srvData" value="${d0}"></label>
      <label class="srv-campo">Nota (facoltativa) <input type="text" id="srvNota" maxlength="80" placeholder="es. turno pomeridiano, servizio straordinario"></label>`}
      <div class="toolbar"><button class="btn primary" id="srvOk">Salva sul telefono</button><button class="btn" id="srvNo">Annulla</button></div>
      <p class="hint" id="srvStato" role="status"></p>`;
    const inData = $('#srvData');
    view.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => { inData.value = b.dataset.d; view.querySelectorAll('[data-d]').forEach(x => x.classList.toggle('sel', x === b)); }));
    inData && inData.addEventListener('change', () => view.querySelectorAll('[data-d]').forEach(x => x.classList.toggle('sel', x.dataset.d === inData.value)));
    $('#srvNo').addEventListener('click', async () => { if (condivisi) await svuotaCondivisi(); location.hash = '#/servizio'; });
    $('#srvOk').addEventListener('click', async e => {
      const btn = e.currentTarget, stato = $('#srvStato');
      const data = dataFissa || inData.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) { stato.textContent = 'Scegli una data.'; return; }
      btn.disabled = true; stato.textContent = 'Preparo le pagine…';
      try {
        const pagine = await converti(files, m => { stato.textContent = m; });
        if (!pagine.length) { stato.textContent = 'Nessuna immagine o PDF leggibile.'; btn.disabled = false; return; }
        const prima = await leggi(data);
        let nota = dataFissa ? (prima && prima.nota) : $('#srvNota').value.trim();
        if (prima && !dataFissa && !confirm(`C'è già un foglio per ${etichetta(data)}. Aggiungo queste pagine a quelle esistenti?\n(Annulla = sostituisci)`)) {
          await salva({ data, nota, pagine, salvato: Date.now() });
        } else {
          await salva({ data, nota: nota || (prima && prima.nota) || '', pagine: [...(prima ? prima.pagine : []), ...pagine], salvato: Date.now() });
        }
        if (condivisi) await svuotaCondivisi();
        location.hash = '#/servizio?d=' + data;
      } catch (err) {
        stato.textContent = 'Non sono riuscito a leggere il file' + (navigator.onLine ? '.' : ' (per i PDF serve la rete la prima volta).');
        btn.disabled = false;
      }
    });
  }

  function apriZoom(pagine, i) {
    let z = 1;
    const ov = document.createElement('div');
    ov.className = 'srv-zoom'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Foglio di servizio a schermo intero');
    ov.innerHTML = `<div class="srv-zbar">
        <button class="btn" data-a="-" aria-label="Riduci">−</button><button class="btn" data-a="+" aria-label="Ingrandisci">+</button>
        ${pagine.length > 1 ? `<button class="btn" data-a="p" aria-label="Pagina precedente">‹</button><span class="srv-n"></span><button class="btn" data-a="n" aria-label="Pagina successiva">›</button>` : ''}
        <button class="btn" data-a="x" aria-label="Chiudi">Chiudi</button></div>
      <div class="srv-zarea"><img alt=""></div>`;
    document.body.appendChild(ov);
    const img = ov.querySelector('img'), area = ov.querySelector('.srv-zarea'), n = ov.querySelector('.srv-n');
    const mostra = () => { img.src = url(pagine[i]); img.style.width = (100 * z) + '%'; if (n) n.textContent = `${i + 1}/${pagine.length}`; };
    const chiudi = () => { ov.remove(); document.removeEventListener('keydown', tasti); };
    const tasti = e => { if (e.key === 'Escape') chiudi(); };
    document.addEventListener('keydown', tasti);
    ov.querySelector('.srv-zbar').addEventListener('click', e => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      ({ '+': () => { z = Math.min(5, z * 1.5); }, '-': () => { z = Math.max(1, z / 1.5); }, p: () => { i = (i - 1 + pagine.length) % pagine.length; z = 1; }, n: () => { i = (i + 1) % pagine.length; z = 1; }, x: () => { chiudi(); } })[a.dataset.a]();
      if (a.dataset.a !== 'x') mostra();
    });
    // doppio tocco: ingrandisce sul punto toccato
    let ult = 0;
    area.addEventListener('click', e => {
      const t = Date.now(); if (t - ult > 300) { ult = t; return; } ult = 0;
      const r = img.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      z = z >= 2.5 ? 1 : z * 2; mostra();
      requestAnimationFrame(() => { area.scrollLeft = fx * img.offsetWidth - area.clientWidth / 2; area.scrollTop = fy * img.offsetHeight - area.clientHeight / 2; });
    });
    mostra();
  }

  /* riquadro nella pagina iniziale */
  async function riquadroServizio(el) {
    if (!el) return;
    try {
      await pulisci();
      const fogli = await tutti(), t = oggi(), dm = domani();
      const o = fogli.find(f => f.data === t), d = fogli.find(f => f.data === dm);
      const testo = o ? 'Foglio di oggi' + (d ? ' e di domani' : '') : d ? 'Foglio di domani' : 'Importa il foglio di servizio';
      const sub = o || d ? 'Salvato su questo telefono · tocca per aprirlo' : 'Foto o PDF da WhatsApp, resta solo sul telefono';
      el.innerHTML = `<a class="card item srv-card" href="#/servizio"><div class="row"><div class="grow"><div class="ttl">${esc(testo)}</div><div class="sub">${esc(sub)}</div></div>${ICON.chev}</div></a>`;
    } catch (_) { el.innerHTML = ''; }
  }

  window.viewServizio = viewServizio;
  window.riquadroServizio = riquadroServizio;
})();
