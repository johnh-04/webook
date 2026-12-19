/* WeBook — logica dell'app (JavaScript semplice, niente librerie) */
(() => {
  'use strict';

  const API = window.WEBOOK_API || 'api/';
  const POLL_MS = 5000;              // ogni 5 secondi controlla le novità
  const STRIP_DAYS = 21;             // giorni mostrati nella striscia in alto
  const DOW = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const DOW_LONG = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- stato ---------- */
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem('webook_' + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('webook_' + k, JSON.stringify(v)); } catch {} },
  };
  const S = {
    cfg: null, bookings: [], today: null, now: 0, sel: null, online: true, loadedOnce: false,
    mine: store.get('mine', {}),           // { idPrenotazione: token }
    prefs: store.get('prefs', {}),         // { name, hasKey, khName, pin }
    keyholders: null, sheetOpen: false,
  };
  const savePrefs = () => store.set('prefs', S.prefs);
  const saveMine = () => store.set('mine', S.mine);

  /* ---------- date & orari ---------- */
  const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const fmtDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return fmtDay(d); };
  const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const isoDow = (s) => { const w = parseDay(s).getDay(); return w === 0 ? 7 : w; };
  const isOpenDay = (s) => S.cfg.open_days.includes(isoDow(s));
  const longDay = (s) => { const d = parseDay(s); return `${DOW_LONG[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  const shortDay = (s) => { const d = parseDay(s); return `${DOW[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`; };
  const relDay = (s) => s === S.today ? 'oggi' : s === addDays(S.today, 1) ? 'domani' : shortDay(s);
  const dur = (m) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) : ''}`;

  const dayBookings = (day) => S.bookings.filter((b) => b.day === day).sort((a, b) => a.start - b.start);
  const bookingAt = (day, m) => S.bookings.find((b) => b.day === day && b.start <= m && b.end > m);
  const isPast = (day, slotEnd) => day < S.today || (day === S.today && slotEnd <= S.now);
  const isMine = (b) => !!S.mine[b.id];

  /* ---------- API ---------- */
  async function api(action, params = {}, body = null) {
    const qs = new URLSearchParams({ action, ...params }).toString();
    const res = await fetch(`${API}${API.includes('?') ? '&' : '?'}${qs}`, body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { cache: 'no-store' });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) { const e = new Error(data.error || 'Errore di rete'); e.status = res.status; throw e; }
    return data;
  }

  async function load() {
    try {
      if (!S.cfg) S.cfg = await api('config');
      const to = addDays(S.cfg.today, S.cfg.max_days_ahead + 1);
      const d = await api('bookings', { from: S.cfg.today, to });
      const sig = JSON.stringify(d.bookings) + d.now;
      S.today = d.today; S.now = d.now;
      if (!S.sel || S.sel < S.today) S.sel = firstOpenDay(S.today);
      setOnline(true);
      if (sig !== S.lastSig) { S.lastSig = sig; S.bookings = d.bookings; render(); }
      cleanMine();
      if (!S.loadedOnce) { S.loadedOnce = true; handleHash(); }
    } catch (e) {
      setOnline(false);
      if (!S.cfg) $('#now').innerHTML = `<i class="dot"></i><div><strong>Non riesco a collegarmi</strong><span>Controlla la connessione, riprovo da solo.</span></div>`;
    }
  }
  function setOnline(on) {
    if (S.online !== on && !on) toast('Connessione persa, riprovo…');
    if (S.online !== on && on && S.loadedOnce) toast('Di nuovo online');
    S.online = on; $('#live').classList.toggle('off', !on);
  }
  function cleanMine() {
    let changed = false;
    for (const id of Object.keys(S.mine)) {
      if (!S.bookings.some((b) => String(b.id) === id)) { delete S.mine[id]; changed = true; }
    }
    if (changed) saveMine();
  }
  function firstOpenDay(from) {
    for (let i = 0; i < 14; i++) { const d = addDays(from, i); if (isOpenDay(d)) return d; }
    return from;
  }

  /* ---------- render ---------- */
  function render() {
    if (!S.cfg) return;
    $('#roomName').textContent = S.cfg.room_name;
    renderNow(); renderDays(); renderTimeline();
    const n = S.bookings.filter(isMine).length;
    $('#mineCount').hidden = !n; $('#mineCount').textContent = n;
  }

  function renderNow() {
    const el = $('#now'); const c = S.cfg; const t = S.today; const m = S.now;
    const cur = bookingAt(t, m);
    const upcoming = S.bookings.filter((b) => b.day > t || (b.day === t && b.start > m)).sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);
    let cls = '', title = '', sub = '';
    if (cur) {
      cls = 'busy'; title = `Occupata · ${esc(cur.name)}`;
      // fino a quando resta occupata di fila
      let end = cur.end, nx;
      while ((nx = S.bookings.find((b) => b.day === t && b.start === end))) end = nx.end;
      sub = `fino alle ${hm(cur.end)}` + (end !== cur.end ? ` · poi occupata fino alle ${hm(end)}` : '');
    } else if (isOpenDay(t) && m >= c.open && m < c.close) {
      const next = upcoming.find((b) => b.day === t);
      cls = ''; title = 'Libera adesso';
      sub = next ? `fino alle ${hm(next.start)} · poi ${esc(next.name)}` : `per il resto della giornata (fino alle ${hm(c.close)})`;
    } else {
      cls = 'closed'; title = 'Fuori orario';
      const n = upcoming[0];
      sub = n ? `Prossima: ${relDay(n.day)} alle ${hm(n.start)} · ${esc(n.name)}` : 'Nessuna prenotazione in arrivo';
    }
    el.className = 'now ' + cls;
    el.innerHTML = `<i class="dot"></i><div><strong>${title}</strong><span>${sub}</span></div>`;
  }

  function renderDays() {
    const c = S.cfg; const total = c.close - c.open; let html = '';
    const days = []; for (let i = 0; i < STRIP_DAYS; i++) days.push(addDays(S.today, i));
    if (!days.includes(S.sel)) days.push(S.sel);
    for (const d of days) {
      const open = isOpenDay(d); const dd = parseDay(d);
      const used = dayBookings(d).reduce((s, b) => s + (b.end - b.start), 0);
      const pct = open ? Math.min(100, Math.round(used / total * 100)) : 0;
      html += `<button class="day${d === S.sel ? ' sel' : ''}${open ? '' : ' closed'}" data-day="${d}" aria-label="${longDay(d)}${pct ? `, occupata al ${pct}%` : ''}">
        <span class="dw">${d === S.today ? 'oggi' : DOW[dd.getDay()]}</span><span class="dn">${dd.getDate()}</span><span class="bar"><i style="width:${pct}%"></i></span></button>`;
    }
    html += `<label class="day pick" aria-label="Scegli un'altra data">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
      <input type="date" id="pickDate" min="${S.today}" max="${addDays(S.today, c.max_days_ahead)}"></label>`;
    const strip = $('#days'); const sl = strip.scrollLeft;
    strip.innerHTML = html; strip.scrollLeft = sl;
  }

  function renderTimeline() {
    const c = S.cfg; const day = S.sel; const tl = $('#timeline');
    $('#dayTitle').textContent = day === S.today ? `Oggi, ${longDay(day).split(' ').slice(1).join(' ')}` : longDay(day);
    if (!isOpenDay(day)) {
      $('#freeCount').textContent = '';
      tl.innerHTML = `<div class="closed-day"><strong>Aula non prenotabile</strong>Questo giorno l'auletta è chiusa.</div>`;
      return;
    }
    let rows = '', free = 0, i = 0;
    for (let m = c.open; m < c.close; m += c.slot, i++) {
      const b = bookingAt(day, m); const past = isPast(day, m + c.slot);
      const label = `<span class="t">${hm(m)}</span>`;
      if (b) rows += `<div class="slot">${label}</div>`;
      else if (past) rows += `<div class="slot past">${label}</div>`;
      else { free += c.slot; rows += `<button class="slot free" data-start="${m}">${label}<span class="f">+ Libero</span></button>`; }
    }
    for (const b of dayBookings(day)) {
      const top = (b.start - c.open) / c.slot, h = (b.end - b.start) / c.slot;
      const key = b.needs_key ? (b.claimed_by ? `<span class="tag ok">🔑 apre ${esc(b.claimed_by.split(' ')[0])}</span>` : `<span class="tag">🔑 serve chi apre</span>`) : '';
      const short = h < 2;
      rows += `<button class="bk${isMine(b) ? ' mine' : ''}${isPast(day, b.end) ? ' ended' : ''}${short ? ' short' : ''}" data-id="${b.id}"
        style="top:calc(var(--row) * ${top} + 3px);height:calc(var(--row) * ${h} - 6px)">
        <b>${esc(b.name)}${isMine(b) ? ' · tu' : ''}</b><span>${hm(b.start)}–${hm(b.end)}</span>${short ? '' : key}</button>`;
    }
    if (day === S.today && S.now >= c.open && S.now < c.close) {
      rows += `<div class="nowline" style="top:calc(var(--row) * ${(S.now - c.open) / c.slot})"></div>`;
    }
    tl.innerHTML = rows;
    $('#freeCount').textContent = free ? `${dur(free)} liberi` : 'tutto pieno';
  }

  /* ---------- sheet ---------- */
  function openSheet(html, onMount) {
    $('#sheetBody').innerHTML = html;
    $('#scrim').classList.add('open'); $('#sheet').classList.add('open'); S.sheetOpen = true;
    $('#sheet').scrollTop = 0;
    if (onMount) onMount($('#sheetBody'));
  }
  function closeSheet() {
    $('#scrim').classList.remove('open'); $('#sheet').classList.remove('open'); S.sheetOpen = false;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }

  /* ---------- prenota ---------- */
  function freeStarts(day) {
    const c = S.cfg; const out = [];
    if (!isOpenDay(day)) return out;
    for (let m = c.open; m < c.close; m += c.slot) if (!bookingAt(day, m) && !isPast(day, m + c.slot)) out.push(m);
    return out;
  }
  function maxEnd(day, start) {
    const c = S.cfg;
    const next = dayBookings(day).find((b) => b.start >= start + c.slot);
    let lim = next ? next.start : c.close;
    if (c.max_minutes) lim = Math.min(lim, start + c.max_minutes);
    return lim;
  }

  function openBook(day = S.sel, start = null, end = null) {
    if (day < S.today || !isOpenDay(day) || !freeStarts(day).length) {
      // cerca il primo giorno con qualcosa di libero
      for (let i = 0; i < S.cfg.max_days_ahead; i++) { const d = addDays(day < S.today ? S.today : day, i); if (freeStarts(d).length) { day = d; break; } }
    }
    const f = { day, start, end, hasKey: S.prefs.hasKey !== false };
    openSheet(`
      <h3>Prenota l'aula</h3>
      <p class="sub">La prenotazione è visibile subito a tutti.</p>
      <div class="err" id="bErr"></div>
      <div class="field"><label for="bDay">Giorno</label>
        <input class="input" type="date" id="bDay" min="${S.today}" max="${addDays(S.today, S.cfg.max_days_ahead)}"></div>
      <div class="field"><div class="row2">
        <div><label class="label" for="bStart">Dalle</label><select class="input" id="bStart"></select></div>
        <div><label class="label" for="bEnd">Alle</label><select class="input" id="bEnd"></select></div></div>
        <div class="chips" id="bChips"></div></div>
      <div class="field"><label for="bName">Nome e cognome</label>
        <input class="input" id="bName" autocomplete="name" autocapitalize="words" placeholder="Es. Maria Rossi" value="${esc(S.prefs.name || '')}"></div>
      <div class="field"><span class="label">Chiavi</span><div class="choice">
        <button type="button" class="opt" data-key="1"><span class="ic">🔑</span><div><b>Ho le chiavi</b><span>Apro da solo/a</span></div></button>
        <button type="button" class="opt" data-key="0"><span class="ic">🙋</span><div><b>Mi serve qualcuno che apra</b><span>Avvisiamo tutti quelli che hanno le chiavi</span></div></button>
      </div></div>
      <div class="field"><label for="bNote">Nota <span style="font-weight:400">(facoltativa)</span></label>
        <input class="input" id="bNote" maxlength="200" placeholder="Es. studio di gruppo, riunione…"></div>
      <button class="btn" id="bGo">Prenota</button>`, (root) => {
      const dayEl = root.querySelector('#bDay'), sEl = root.querySelector('#bStart'), eEl = root.querySelector('#bEnd');
      const fill = () => {
        dayEl.value = f.day;
        const starts = freeStarts(f.day);
        if (!starts.length) {
          sEl.innerHTML = '<option>—</option>'; eEl.innerHTML = '<option>—</option>'; root.querySelector('#bChips').innerHTML = '';
          showErr(isOpenDay(f.day) ? 'Questo giorno è tutto pieno.' : 'Questo giorno l\'aula non è prenotabile.');
          root.querySelector('#bGo').disabled = true; return;
        }
        showErr(''); root.querySelector('#bGo').disabled = false;
        if (f.start == null || !starts.includes(f.start)) f.start = starts[0];
        const lim = maxEnd(f.day, f.start);
        if (f.end == null || f.end <= f.start || f.end > lim) f.end = Math.min(f.start + 60, lim);
        sEl.innerHTML = starts.map((m) => `<option value="${m}"${m === f.start ? ' selected' : ''}>${hm(m)}</option>`).join('');
        let opts = ''; for (let m = f.start + S.cfg.slot; m <= lim; m += S.cfg.slot) opts += `<option value="${m}"${m === f.end ? ' selected' : ''}>${hm(m)}  (${dur(m - f.start)})</option>`;
        eEl.innerHTML = opts;
        root.querySelector('#bChips').innerHTML = [30, 60, 90, 120, 180].map((d) =>
          `<button type="button" class="chip${f.end - f.start === d ? ' on' : ''}" data-d="${d}" ${f.start + d > lim ? 'disabled' : ''}>${dur(d)}</button>`).join('');
        root.querySelectorAll('.opt').forEach((o) => o.classList.toggle('on', (o.dataset.key === '1') === f.hasKey));
        root.querySelector('#bGo').textContent = `Prenota ${relDay(f.day)} ${hm(f.start)}–${hm(f.end)}`;
      };
      const showErr = (t) => { const e = root.querySelector('#bErr'); e.textContent = t; e.classList.toggle('show', !!t); };
      f.refill = fill; fill();
      dayEl.onchange = () => { if (dayEl.value) { f.day = dayEl.value; f.start = f.end = null; fill(); } };
      sEl.onchange = () => { f.start = +sEl.value; f.end = null; fill(); };
      eEl.onchange = () => { f.end = +eEl.value; fill(); };
      root.querySelector('#bChips').onclick = (e) => { const b = e.target.closest('.chip'); if (b && !b.disabled) { f.end = f.start + +b.dataset.d; fill(); } };
      root.querySelectorAll('.opt').forEach((o) => o.onclick = () => { f.hasKey = o.dataset.key === '1'; fill(); });
      root.querySelector('#bGo').onclick = async () => {
        const name = root.querySelector('#bName').value.trim().replace(/\s+/g, ' ');
        if (name.length < 3 || !name.includes(' ')) { showErr('Scrivi nome e cognome, così tutti sanno chi c\'è.'); root.querySelector('#bName').focus(); return; }
        const btn = root.querySelector('#bGo'); btn.disabled = true; btn.textContent = 'Prenoto…';
        try {
          const r = await api('create', {}, { day: f.day, start: f.start, end: f.end, name, needs_key: !f.hasKey, note: root.querySelector('#bNote').value.trim() });
          S.mine[r.id] = r.token; saveMine();
          S.prefs.name = name; S.prefs.hasKey = f.hasKey; savePrefs();
          if (/\b(gatt[oaie]|miao|cat)\b/i.test(name + ' ' + (root.querySelector('#bNote').value || ''))) setTimeout(cat, 600);
          S.sel = f.day; S.lastSig = null; await load();
          showDone({ id: r.id, day: f.day, start: f.start, end: f.end, name, needs_key: !f.hasKey }, r.notified || []);
        } catch (e) {
          showErr(e.status === 409 ? `Troppo tardi: ${e.message}. Ho aggiornato gli orari liberi.` : e.message);
          if (e.status === 409) { S.lastSig = null; await load(); f.start = f.end = null; fill(); }
          btn.disabled = false; if (e.status !== 409) fill();
        }
      };
    });
  }

  async function getKeyholders() {
    if (S.keyholders) return S.keyholders;
    try { S.keyholders = (await api('keyholders_public')).keyholders; } catch { S.keyholders = []; }
    return S.keyholders;
  }

  function waText(b) {
    return `Ciao! Sono ${b.name}, ho prenotato l'auletta WePhysics ${relDay(b.day)} (${longDay(b.day)}) dalle ${hm(b.start)} alle ${hm(b.end)} ma non ho le chiavi. Qualcuno può aprirmi? 🔑\n${location.origin + location.pathname}#b${b.id}`;
  }

  async function showDone(b, notified) {
    let keyPart = '';
    if (b.needs_key) {
      const kh = (await getKeyholders()).filter((k) => k.phone);
      const how = notified.length ? `Ho avvisato chi ha le chiavi (${notified.join(' e ')}).` : 'Avvisa chi ha le chiavi con un messaggio.';
      keyPart = `<p class="hint" style="text-align:center">${how} Quando qualcuno conferma, lo vedi qui sulla prenotazione.</p>
        <div class="wa-list">${kh.map((k) => `<a class="btn wa sm" target="_blank" rel="noopener" href="https://wa.me/${k.phone}?text=${encodeURIComponent(waText(b))}">Scrivi a ${esc(k.name)} su WhatsApp</a>`).join('')}
        <a class="btn ghost sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(waText(b))}">Manda sul gruppo WhatsApp</a></div>`;
    }
    openSheet(`<div class="big-ok">✓</div>
      <h3 class="center">Prenotata!</h3>
      <p class="sub center">${longDay(b.day)}<br><b style="color:var(--ink)">${hm(b.start)}–${hm(b.end)}</b> · ${esc(b.name)}</p>
      ${keyPart}
      <button class="btn ghost" id="ics">Aggiungi al calendario</button>
      <button class="btn" id="ok">Fatto</button>`, (root) => {
      root.querySelector('#ok').onclick = closeSheet;
      root.querySelector('#ics').onclick = () => downloadIcs(b);
    });
  }

  function downloadIcs(b) {
    const d = b.day.replace(/-/g, '');
    const t = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}00`;
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WeBook//IT', 'BEGIN:VEVENT', `UID:webook-${b.id}@webook`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
      `DTSTART;TZID=Europe/Rome:${d}T${t(b.start)}`, `DTEND;TZID=Europe/Rome:${d}T${t(b.end)}`,
      `SUMMARY:${S.cfg.room_name} (WeBook)`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    a.download = 'webook.ics'; a.click();
  }

  /* ---------- dettaglio ---------- */
  function openDetail(id) {
    const b = S.bookings.find((x) => String(x.id) === String(id));
    if (!b) { toast('Prenotazione non trovata (forse è stata cancellata)'); return; }
    const mine = isMine(b), hasPin = !!S.prefs.pin;
    let keyRow = '';
    if (b.needs_key) keyRow = b.claimed_by
      ? `<div><span class="ic">🔑</span><p style="margin:0"><b>Apre ${esc(b.claimed_by)}</b><span>Confermato</span></p></div>`
      : `<div><span class="ic">🙋</span><p style="margin:0"><b>Serve qualcuno che apra</b><span>Ancora nessuno ha confermato</span></p></div>`;
    else keyRow = `<div><span class="ic">🔑</span><p style="margin:0"><b>Ha le chiavi</b><span>Apre da solo/a</span></p></div>`;
    openSheet(`
      <h3>${esc(b.name)}${mine ? ' · tu' : ''}</h3>
      <p class="sub">${longDay(b.day)}</p>
      <div class="kv">
        <div><span class="ic">🕘</span><p style="margin:0"><b>${hm(b.start)}–${hm(b.end)}</b><span>${dur(b.end - b.start)}</span></p></div>
        ${keyRow}
        ${b.note ? `<div><span class="ic">📝</span><p style="margin:0"><b>Nota</b><span>${esc(b.note)}</span></p></div>` : ''}
      </div>
      ${b.needs_key && !b.claimed_by && !mine && !isPast(b.day, b.end) ? '<button class="btn" id="dClaim">Ho le chiavi: apro io</button>' : ''}
      ${b.needs_key && b.claimed_by && hasPin ? '<button class="btn ghost" id="dUnclaim">Non posso più aprire</button>' : ''}
      ${mine && b.needs_key && !b.claimed_by ? '<button class="btn ghost" id="dRemind">Avvisa di nuovo su WhatsApp</button>' : ''}
      <button class="btn ghost" id="dShare">Condividi</button>
      ${mine ? '<button class="btn danger" id="dCancel">Cancella prenotazione</button>' : ''}
      ${!mine && hasPin ? '<button class="btn danger" id="dAdminCancel">Cancella (area chiavi)</button>' : ''}`, (root) => {
      const on = (sel, fn) => { const el = root.querySelector(sel); if (el) el.onclick = fn; };
      on('#dClaim', () => openClaim(b));
      on('#dUnclaim', async () => { try { await api('unclaim', {}, { id: b.id, pin: S.prefs.pin }); toast('Fatto, gli altri lo vedono subito'); refreshThen(() => openDetail(b.id)); } catch (e) { toast(e.message); } });
      on('#dRemind', () => window.open(`https://wa.me/?text=${encodeURIComponent(waText(b))}`, '_blank'));
      on('#dShare', async () => {
        const text = `${b.name} · auletta WePhysics ${longDay(b.day)}, ${hm(b.start)}–${hm(b.end)}`;
        const url = `${location.origin + location.pathname}#b${b.id}`;
        if (navigator.share) { try { await navigator.share({ title: 'WeBook', text, url }); } catch {} }
        else { try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Link copiato'); } catch { prompt('Copia il link', url); } }
      });
      const cancel = async (body) => {
        if (!confirm('Vuoi davvero cancellare questa prenotazione?')) return;
        try { await api('cancel', {}, body); delete S.mine[b.id]; saveMine(); closeSheet(); toast('Prenotazione cancellata'); S.lastSig = null; load(); }
        catch (e) { toast(e.message); }
      };
      on('#dCancel', () => cancel({ id: b.id, token: S.mine[b.id] }));
      on('#dAdminCancel', () => cancel({ id: b.id, pin: S.prefs.pin }));
    });
  }
  async function refreshThen(fn) { S.lastSig = null; await load(); fn(); }

  async function openClaim(b) {
    const kh = await getKeyholders();
    const sel = S.prefs.khName || '';
    openSheet(`
      <h3>Apro io 🔑</h3>
      <p class="sub">${esc(b.name)} · ${relDay(b.day)} alle ${hm(b.start)}</p>
      <div class="err" id="cErr"></div>
      <div class="field"><label for="cName">Chi sei?</label>
        ${kh.length ? `<select class="input" id="cName">${kh.map((k) => `<option${k.name === sel ? ' selected' : ''}>${esc(k.name)}</option>`).join('')}</select>`
                    : `<input class="input" id="cName" placeholder="Nome e cognome" value="${esc(sel)}">`}</div>
      <div class="field"><label for="cPin">PIN di chi ha le chiavi</label>
        <input class="input" id="cPin" type="password" inputmode="numeric" autocomplete="off" value="${esc(S.prefs.pin || '')}">
        <p class="hint">Lo chiedi una volta sola, poi resta salvato su questo telefono.</p></div>
      <button class="btn" id="cGo">Confermo, apro io</button>
      <button class="btn ghost" id="cBack">Indietro</button>`, (root) => {
      root.querySelector('#cBack').onclick = () => openDetail(b.id);
      root.querySelector('#cGo').onclick = async () => {
        const name = root.querySelector('#cName').value.trim(), pin = root.querySelector('#cPin').value.trim();
        const err = root.querySelector('#cErr');
        try {
          await api('claim', {}, { id: b.id, keyholder: name, pin });
          S.prefs.khName = name; S.prefs.pin = pin; savePrefs();
          toast('Grazie! Ora tutti vedono che apri tu'); refreshThen(() => openDetail(b.id));
        } catch (e) { err.textContent = e.message; err.classList.add('show'); }
      };
    });
  }

  /* ---------- le mie / info ---------- */
  function openMine() {
    const list = S.bookings.filter(isMine).sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);
    openSheet(`<h3>Le mie prenotazioni</h3><p class="sub">Quelle fatte da questo dispositivo.</p>
      <div class="list">${list.length ? list.map((b) => { const d = parseDay(b.day); return `
        <button class="item" data-id="${b.id}"><span class="d"><span>${DOW[d.getDay()]}</span><b>${d.getDate()}</b></span>
        <span class="m"><b>${hm(b.start)}–${hm(b.end)}</b><span class="hint" style="margin:0">${b.needs_key ? (b.claimed_by ? '🔑 apre ' + esc(b.claimed_by) : '🙋 in attesa di chi apre') : '🔑 hai le chiavi'}</span></span></button>`; }).join('')
      : '<div class="empty">Nessuna prenotazione in arrivo.</div>'}</div>
      <button class="btn" id="mNew" style="margin-top:16px">Nuova prenotazione</button>`, (root) => {
      root.querySelectorAll('.item').forEach((i) => i.onclick = () => openDetail(i.dataset.id));
      root.querySelector('#mNew').onclick = () => openBook();
    });
  }
  function openInfo() {
    const c = S.cfg;
    const days = c ? c.open_days.map((d) => DOW_LONG[d % 7]).join(', ') : '';
    openSheet(`<h3>Come funziona</h3><p class="sub">Niente più messaggi persi nel gruppo.</p>
      <div class="kv">
        <div><span class="ic">👀</span><p style="margin:0"><b>Guarda il calendario</b><span>Rosso = occupata, tocca un orario libero per prenotarlo. Si aggiorna da solo per tutti.</span></p></div>
        <div><span class="ic">⏱️</span><p style="margin:0"><b>Blocchi da mezz'ora</b><span>${c ? `Dalle ${hm(c.open)} alle ${hm(c.close)}, ${days}.` : ''} L'aula si prenota tutta intera.</span></p></div>
        <div><span class="ic">🔑</span><p style="margin:0"><b>Non hai le chiavi?</b><span>Spunta "mi serve qualcuno che apra": avvisiamo chi le ha e vedi chi viene.</span></p></div>
        <div><span class="ic">📱</span><p style="margin:0"><b>Mettila sul telefono</b><span>iPhone: Condividi → "Aggiungi alla schermata Home". Android: menu ⋮ → "Installa app".</span></p></div>
        <div><span class="ic">✋</span><p style="margin:0"><b>Cambi idea?</b><span>Cancellala dalle tue prenotazioni, così l'aula torna libera.</span></p></div>
      </div><button class="btn" id="iOk">Ho capito</button>`, (root) => root.querySelector('#iOk').onclick = closeSheet);
  }

  function handleHash() {
    const m = location.hash.match(/^#b(\d+)$/);
    if (m) { const b = S.bookings.find((x) => String(x.id) === m[1]); if (b) S.sel = b.day, render(); openDetail(m[1]); }
  }


  /* ---------- easter egg: tocca 5 volte "WeBook" e arriva il gatto ---------- */
  let catTaps = 0, catTimer, catBusy = false;
  const CAT_SVG = `<svg viewBox="0 0 120 90" fill="currentColor" aria-hidden="true">
    <g class="bubble"><rect x="58" y="0" width="54" height="24" rx="12" fill="var(--accent)"/><path d="M70 22l-6 8 12-8z" fill="var(--accent)"/>
      <text x="85" y="16.5" text-anchor="middle" font-size="12" font-weight="800" fill="var(--accent-ink)" font-family="inherit">Miao!</text></g>
    <path class="tail" d="M22 54c-10-2-16-10-15-20 1-6 6-8 8-5s-2 5-2 8c0 6 5 10 11 11z"/>
    <rect class="leg" x="28" y="66" width="6" height="20" rx="3"/><rect class="leg b" x="36" y="66" width="6" height="20" rx="3"/>
    <rect class="leg b" x="66" y="66" width="6" height="20" rx="3"/><rect class="leg" x="74" y="66" width="6" height="20" rx="3"/>
    <g class="body">
      <ellipse cx="54" cy="60" rx="34" ry="14"/>
      <circle cx="88" cy="46" r="15"/>
      <path d="M77 38l1-16 10 11zM99 38l-1-16-10 11z"/>
      <ellipse cx="85" cy="44" rx="2.2" ry="3" fill="var(--bg)"/><ellipse cx="94" cy="44" rx="2.2" ry="3" fill="var(--bg)"/>
      <path d="M89.5 50l-2 2h4z" fill="#f29bb4"/>
      <path d="M100 50l11-2M100 53l11 1M77 50l-10-2M77 53l-10 1" stroke="currentColor" stroke-width="1" stroke-linecap="round" opacity=".6"/>
    </g></svg>`;
  function cat() {
    if (catBusy) return; catBusy = true;
    const el = document.createElement('div'); el.className = 'cat'; el.innerHTML = CAT_SVG;
    document.body.appendChild(el); document.body.classList.add('cat-on');
    const paws = setInterval(() => {
      const r = el.getBoundingClientRect(); if (r.left < 0 || r.left > innerWidth) return;
      const p = document.createElement('span'); p.className = 'paw'; p.textContent = '🐾';
      p.style.left = (r.left + 30) + 'px'; p.style.bottom = 'calc(4px + env(safe-area-inset-bottom))';
      document.body.appendChild(p); setTimeout(() => p.remove(), 2600);
    }, 500);
    setTimeout(() => { clearInterval(paws); el.remove(); catBusy = false; document.body.classList.remove('cat-on'); }, 7100);
    if (navigator.vibrate) navigator.vibrate([30, 60, 30]);
  }
  document.querySelector('.brand').addEventListener('click', (e) => {
    e.preventDefault(); scrollTo({ top: 0, behavior: 'smooth' });
    clearTimeout(catTimer); catTimer = setTimeout(() => (catTaps = 0), 1500);
    if (++catTaps >= 5) { catTaps = 0; cat(); }
  });

  /* ---------- toast ---------- */
  let tt;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2600); }

  /* ---------- eventi ---------- */
  $('#days').addEventListener('click', (e) => { const b = e.target.closest('.day[data-day]'); if (b) { S.sel = b.dataset.day; render(); } });
  $('#days').addEventListener('change', (e) => { if (e.target.id === 'pickDate' && e.target.value) { S.sel = e.target.value; render(); } });
  $('#timeline').addEventListener('click', (e) => {
    const bk = e.target.closest('.bk'); if (bk) return openDetail(bk.dataset.id);
    const sl = e.target.closest('.slot.free'); if (sl) openBook(S.sel, +sl.dataset.start);
  });
  $('#fab').onclick = () => S.cfg && openBook();
  $('#btnMine').onclick = () => S.cfg && openMine();
  $('#btnInfo').onclick = openInfo;
  $('#scrim').onclick = closeSheet;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.sheetOpen) closeSheet(); });
  window.addEventListener('scroll', () => $('#top').classList.toggle('scrolled', scrollY > 4), { passive: true });
  window.addEventListener('hashchange', () => S.loadedOnce && handleHash());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  window.addEventListener('online', load);

  load();
  setInterval(() => { if (!document.hidden) load(); }, POLL_MS);

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
