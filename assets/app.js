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
    set(k, v) { try { v === null ? localStorage.removeItem('webook_' + k) : localStorage.setItem('webook_' + k, JSON.stringify(v)); } catch {} },
  };
  const S = {
    cfg: null, bookings: [], users: [], today: null, now: 0, sel: null, online: true, loadedOnce: false,
    room: store.get('room', ''),        // codice della WeRoom (dopo la password)
    meId: store.get('me', null),        // id dell'utente collegato su questo dispositivo
    keyToken: store.get('ktok', ''),    // prova che chi ha la chiave ha messo il PIN
    prefs: store.get('prefs', {}),      // { needKey }
    sheetOpen: false,
  };
  const me = () => S.users.find((u) => u.id === S.meId) || null;
  const userOf = (id) => S.users.find((u) => u.id === id) || null;
  const setMe = (id, tok = '') => { S.meId = id; S.keyToken = tok; store.set('me', id); store.set('ktok', tok || null); render(); };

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
  const isMine = (b) => S.meId && b.user_id === S.meId;
  const keyIcon = (uid) => userOf(uid)?.has_key ? ' 🔑' : '';

  // nome → username suggerito: "Mario De Santìs" → "mario.desantis"
  const suggestUsername = (name) => {
    const parts = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return parts.join('');
    let base = (parts[0] + '.' + parts.slice(1).join('')).slice(0, 20).replace(/[._]+$/, '');
    let u = base, i = 2;
    while (S.users.some((x) => x.username === u)) u = base.slice(0, 18) + i++;
    return u;
  };
  // come lo salverà il server: "mario de SANTIS" → "Mario De Santis"
  const normName = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

  /* ---------- API ---------- */
  async function api(action, params = {}, body = null) {
    const qs = new URLSearchParams({ action, ...params }).toString();
    const headers = { 'X-WeRoom': S.room };
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${API}${API.includes('?') ? '&' : '?'}${qs}`, body
      ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers, cache: 'no-store' });
    let data = {};
    try { data = await res.json(); } catch {}
    if (data.gate) { S.room = ''; store.set('room', null); showGate(); }
    if (data.login && S.meId) { setMe(null); setTimeout(() => openLogin(data.error), 50); }
    if (!res.ok) { const e = new Error(data.error || 'Errore di rete'); e.status = res.status; e.data = data; throw e; }
    return data;
  }
  const post = (action, body = {}) => api(action, {}, { user_id: S.meId, key_token: S.keyToken, ...body });

  async function load() {
    if (!S.room) return showGate();
    try {
      if (!S.cfg) S.cfg = await api('config');
      const d = await api('data', { from: S.cfg.today, to: addDays(S.cfg.today, S.cfg.max_days_ahead + 1) });
      const sig = JSON.stringify([d.bookings, d.users, d.now]);
      S.today = d.today; S.now = d.now;
      if (!S.sel || S.sel < S.today) S.sel = firstOpenDay(S.today);
      setOnline(true);
      if (sig !== S.lastSig) {
        S.lastSig = sig; S.bookings = d.bookings; S.users = d.users;
        if (S.meId && !me()) setMe(null);           // account eliminato
        render();
      }
      if (!S.loadedOnce) { S.loadedOnce = true; handleHash(); }
    } catch (e) {
      if (e.data?.gate) return;
      setOnline(false);
      if (!S.cfg) $('#now').innerHTML = `<i class="dot"></i><div><strong>Non riesco a collegarmi</strong><span>Controlla la connessione, riprovo da solo.</span></div>`;
    }
  }
  function setOnline(on) {
    if (S.online !== on && !on) toast('Connessione persa, riprovo…');
    if (S.online !== on && on && S.loadedOnce) toast('Di nuovo online');
    S.online = on; $('#live').classList.toggle('off', !on);
  }
  function firstOpenDay(from) {
    for (let i = 0; i < 14; i++) { const d = addDays(from, i); if (isOpenDay(d)) return d; }
    return from;
  }

  /* ---------- occhio: mostra / nascondi password ---------- */
  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.9 3.9M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>';
  function addEyes(root) {
    root.querySelectorAll('input[type=password]').forEach((inp) => {
      let wrap = inp.parentElement;
      if (!wrap.classList.contains('pw')) { wrap = document.createElement('div'); wrap.className = 'pw'; inp.before(wrap); wrap.appendChild(inp); }
      let btn = wrap.querySelector('.eye');
      if (!btn) { btn = document.createElement('button'); btn.type = 'button'; btn.className = 'eye'; wrap.appendChild(btn); }
      const draw = () => { const shown = inp.type === 'text'; btn.innerHTML = shown ? EYE_OFF : EYE; btn.setAttribute('aria-label', shown ? 'Nascondi password' : 'Mostra password'); };
      btn.onclick = () => { inp.type = inp.type === 'password' ? 'text' : 'password'; draw(); inp.focus(); };
      draw();
    });
  }
  addEyes(document.getElementById('gate'));

  /* ---------- password della WeRoom ---------- */
  function showGate() {
    const g = $('#gate'); if (!g.hidden) return;
    g.hidden = false; document.body.classList.add('gated');
    setTimeout(() => $('#gatePw').focus(), 50);
  }
  async function enterRoom() {
    const pw = $('#gatePw').value; const err = $('#gateErr'); const btn = $('#gateGo');
    if (!pw) return;
    btn.disabled = true; btn.textContent = 'Controllo…';
    try {
      const r = await api('enter', {}, { password: pw });
      S.room = r.key; store.set('room', r.key);
      $('#gate').hidden = true; document.body.classList.remove('gated'); $('#gatePw').value = ''; $('#gatePw').type = 'password'; addEyes($('#gate'));
      await load();
      if (!me()) openLogin('Benvenuto nella WeRoom! Ora dicci chi sei.');
    } catch (e) { err.textContent = e.message; err.classList.add('show'); $('#gatePw').select(); }
    btn.disabled = false; btn.textContent = 'Entra';
  }

  /* ---------- render ---------- */
  function render() {
    if (!S.cfg || !S.today) return;
    $('#roomName').textContent = S.cfg.room_name;
    renderNow(); renderDays(); renderTimeline(); renderAccount();
  }

  function renderAccount() {
    const u = me(); const b = $('#btnMe');
    const initials = u ? u.name.split(' ').map((w) => w[0]).slice(0, 2).join('') : '';
    b.innerHTML = u
      ? `<span class="avatar${u.has_key ? ' key' : ''}">${esc(initials)}</span>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>`;
    b.setAttribute('aria-label', u ? `Profilo di ${u.name}` : 'Accedi');
  }

  function renderNow() {
    const el = $('#now'); const c = S.cfg; const t = S.today; const m = S.now;
    const cur = bookingAt(t, m);
    const upcoming = S.bookings.filter((b) => b.day > t || (b.day === t && b.start > m)).sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);
    let cls = '', title = '', sub = '';
    if (cur) {
      cls = 'busy'; title = `Occupata · ${esc(cur.name)}`;
      let end = cur.end, nx;
      while ((nx = S.bookings.find((b) => b.day === t && b.start === end))) end = nx.end;
      sub = `fino alle ${hm(cur.end)}` + (end !== cur.end ? ` · poi occupata fino alle ${hm(end)}` : '');
    } else if (isOpenDay(t) && m >= c.open && m < c.close) {
      const next = upcoming.find((b) => b.day === t);
      title = 'Libera adesso';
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
    let rows = '', free = 0;
    for (let m = c.open; m < c.close; m += c.slot) {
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
        <b>${esc(b.name)}${keyIcon(b.user_id)}${isMine(b) ? ' · tu' : ''}</b><span>${hm(b.start)}–${hm(b.end)}</span>${short ? '' : key}</button>`;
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
    addEyes($('#sheetBody'));
    if (onMount) onMount($('#sheetBody'));
  }
  function closeSheet() {
    $('#scrim').classList.remove('open'); $('#sheet').classList.remove('open'); S.sheetOpen = false;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }
  const errBox = (root, sel = '.err') => (t) => { const e = root.querySelector(sel); e.textContent = t; e.classList.toggle('show', !!t); };

  /* ---------- accesso ---------- */
  function userRow(u, extra = '') {
    return `<button class="item user" data-uid="${u.id}"><span class="av${u.has_key ? ' key' : ''}">${esc(u.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span>
      <span class="m"><b>${esc(u.name)}${u.has_key ? ' 🔑' : ''}</b><span class="hint" style="margin:0">@${esc(u.username)}</span></span>${extra}</button>`;
  }
  function filterUsers(q) {
    q = q.trim().toLowerCase();
    return S.users.filter((u) => !q || u.name.toLowerCase().includes(q) || u.username.includes(q));
  }

  function openLogin(msg = '') {
    openSheet(`
      <h3>Chi sei?</h3>
      <p class="sub">${esc(msg || 'Cerca il tuo nome e toccalo. Niente password: resti collegato su questo dispositivo.')}</p>
      <div class="field"><input class="input" id="lq" placeholder="Cerca nome o username" autocomplete="off"></div>
      <div class="list" id="ll"></div>
      <button class="btn ghost" id="lReg" style="margin-top:14px">Non ci sei? Registrati</button>`, (root) => {
      const list = root.querySelector('#ll');
      const draw = () => {
        const us = filterUsers(root.querySelector('#lq').value);
        list.innerHTML = us.length ? us.map((u) => userRow(u)).join('') : `<div class="empty">${S.users.length ? 'Nessuno con questo nome.' : 'Ancora nessun iscritto: sii il primo!'}</div>`;
      };
      draw();
      root.querySelector('#lq').oninput = draw;
      list.onclick = (e) => { const r = e.target.closest('[data-uid]'); if (r) confirmMe(userOf(+r.dataset.uid)); };
      root.querySelector('#lReg').onclick = () => openRegister();
    });
  }
  function confirmMe(u) {
    openSheet(`<div class="center"><span class="av big${u.has_key ? ' key' : ''}">${esc(u.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span></div>
      <h3 class="center">Sei ${esc(u.name)}?</h3><p class="sub center">@${esc(u.username)}${u.has_key ? ' · 🔑 ha la chiave' : ''}</p>
      <div class="err"></div>
      ${u.has_key ? `<div class="field"><label for="cPin">PIN della chiave</label>
        <input class="input" id="cPin" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Serve per entrare negli account con la chiave"></div>` : ''}
      <button class="btn" id="cYes">Sì, sono io</button><button class="btn ghost" id="cNo">No, torna alla lista</button>`, (root) => {
      const err = errBox(root); const pin = root.querySelector('#cPin');
      const go = async () => {
        const btn = root.querySelector('#cYes');
        try {
          btn.disabled = true;
          const r = u.has_key ? await api('login', {}, { user_id: u.id, pin: pin.value.trim() }) : { key_token: '' };
          setMe(u.id, r.key_token); closeSheet(); toast(`Ciao ${u.name.split(' ')[0]}!`);
        } catch (e) { err(e.message); if (pin) pin.select(); }
        btn.disabled = false;
      };
      root.querySelector('#cYes').onclick = go;
      if (pin) { pin.onkeydown = (e) => { if (e.key === 'Enter') go(); }; setTimeout(() => pin.focus(), 300); }
      root.querySelector('#cNo').onclick = () => openLogin();
    });
  }

  function openRegister() {
    const f = { userTouched: false, hasKey: false };
    openSheet(`
      <h3>Registrati</h3>
      <p class="sub">Una volta sola. Poi per entrare tocchi il tuo nome.</p>
      <div class="err"></div>
      <div class="field"><label for="rName">Nome e cognome</label>
        <input class="input" id="rName" autocomplete="name" autocapitalize="words" placeholder="Es. Maria Rossi">
        <p class="hint" id="rPrev" style="margin:6px 0 0"></p></div>
      <div class="field"><label for="rUser">Username</label>
        <input class="input" id="rUser" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="es. maria.rossi">
        <p class="hint" id="rUserHint" style="margin:6px 0 0">Lettere minuscole, numeri, punto e _ (3-20).</p></div>
      <div class="field"><span class="label">Chiave dell'aula</span><div class="choice">
        <button type="button" class="opt" data-key="0"><span class="ic">🙋</span><div><b>Non ho la chiave</b><span>Quando prenoti puoi chiedere che qualcuno apra</span></div></button>
        <button type="button" class="opt" data-key="1"><span class="ic">🔑</span><div><b>Ho la chiave</b><span>Serve il PIN di chi ha le chiavi</span></div></button>
      </div></div>
      <div id="rKey" hidden>
        <div class="field"><label for="rPin">PIN di chi ha le chiavi</label><input class="input" id="rPin" type="password" autocomplete="off" autocapitalize="none" spellcheck="false"></div>
        <div class="field"><label for="rPhone">Numero WhatsApp</label><input class="input" id="rPhone" type="tel" inputmode="tel" placeholder="Es. 333 123 4567">
          <p class="hint" style="margin:6px 0 0">Chi prenota senza chiave potrà scriverti con un tocco.</p></div>
      </div>
      <button class="btn" id="rGo">Registrati</button>
      <button class="btn ghost" id="rBack">Sono già registrato</button>`, (root) => {
      const err = errBox(root);
      const nameEl = root.querySelector('#rName'), userEl = root.querySelector('#rUser'), hint = root.querySelector('#rUserHint');
      const checkUser = () => {
        const u = userEl.value.trim().toLowerCase();
        if (!u) { hint.textContent = 'Lettere minuscole, numeri, punto e _ (3-20).'; hint.style.color = ''; return; }
        const valid = /^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$/.test(u), taken = S.users.some((x) => x.username === u);
        hint.textContent = !valid ? 'Solo lettere minuscole, numeri, punto e _ (3-20), senza punto alla fine.' : taken ? `"${u}" è già preso` : `✓ @${u} è libero`;
        hint.style.color = valid && !taken ? 'var(--free)' : 'var(--busy)';
      };
      nameEl.oninput = () => {
        const n = normName(nameEl.value);
        root.querySelector('#rPrev').textContent = n.includes(' ') ? `Comparirai come: ${n}` : '';
        if (!f.userTouched) { userEl.value = suggestUsername(nameEl.value); checkUser(); }
      };
      userEl.oninput = () => { f.userTouched = true; userEl.value = userEl.value.toLowerCase().replace(/\s/g, ''); checkUser(); };
      const drawKey = () => {
        root.querySelectorAll('.opt').forEach((o) => o.classList.toggle('on', (o.dataset.key === '1') === f.hasKey));
        root.querySelector('#rKey').hidden = !f.hasKey;
      };
      root.querySelectorAll('.opt').forEach((o) => o.onclick = () => { f.hasKey = o.dataset.key === '1'; drawKey(); });
      drawKey();
      root.querySelector('#rBack').onclick = () => openLogin();
      root.querySelector('#rGo').onclick = async () => {
        const name = normName(nameEl.value), user = userEl.value.trim().toLowerCase();
        if (!name.includes(' ')) { err('Scrivi nome e cognome.'); return nameEl.focus(); }
        const btn = root.querySelector('#rGo'); btn.disabled = true; btn.textContent = 'Registro…';
        try {
          const r = await api('register', {}, { full_name: name, username: user, has_key: f.hasKey, pin: root.querySelector('#rPin').value.trim(), phone: root.querySelector('#rPhone').value });
          S.users.push(r.user); setMe(r.user.id, r.key_token); S.lastSig = null; load();
          closeSheet(); toast(`Benvenuto ${r.user.name.split(' ')[0]}!`);
          if (/\b(gatt[oaie]|miao|cat)\b/i.test(r.user.name + ' ' + r.user.username)) setTimeout(cat, 500);
        } catch (e) { err(e.message); }
        btn.disabled = false; btn.textContent = 'Registrati';
      };
      setTimeout(() => nameEl.focus(), 300);
    });
  }

  /* ---------- profilo ---------- */
  function openProfile() {
    const u = me(); if (!u) return openLogin();
    const mine = S.bookings.filter(isMine).sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);
    openSheet(`
      <div class="center"><span class="av big${u.has_key ? ' key' : ''}">${esc(u.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span></div>
      <h3 class="center">${esc(u.name)}</h3>
      <p class="sub center">@${esc(u.username)} · ${u.has_key ? '🔑 hai la chiave' : 'senza chiave'}</p>
      <span class="label">Le tue prenotazioni</span>
      <div class="list" id="pList" style="margin-bottom:16px">${mine.length ? mine.map((b) => { const d = parseDay(b.day); return `
        <button class="item" data-id="${b.id}"><span class="d"><span>${DOW[d.getDay()]}</span><b>${d.getDate()}</b></span>
        <span class="m"><b>${hm(b.start)}–${hm(b.end)}</b><span class="hint" style="margin:0">${b.needs_key ? (b.claimed_by ? '🔑 apre ' + esc(b.claimed_by) : '🙋 in attesa di chi apre') : (u.has_key ? '🔑 apri tu' : '')}</span></span></button>`; }).join('')
        : '<div class="empty">Nessuna prenotazione in arrivo.</div>'}</div>
      <button class="btn" id="pNew">Nuova prenotazione</button>
      ${u.has_key ? '<button class="btn ghost" id="pHist">Storico ultimi 7 giorni</button>' : ''}
      <button class="btn ghost" id="pKey">${u.has_key ? 'Chiave e numero WhatsApp' : 'Ho anche io la chiave'}</button>
      <button class="btn ghost" id="pOut">Esci da questo dispositivo</button>
      <button class="btn danger" id="pDel">Elimina il mio account</button>`, (root) => {
      root.querySelector('#pList').onclick = (e) => { const i = e.target.closest('[data-id]'); if (i) openDetail(i.dataset.id); };
      root.querySelector('#pNew').onclick = () => openBook();
      root.querySelector('#pKey').onclick = openKeyEdit;
      const h = root.querySelector('#pHist'); if (h) h.onclick = openHistory;
      root.querySelector('#pOut').onclick = () => { setMe(null); closeSheet(); toast('Sei uscito'); };
      root.querySelector('#pDel').onclick = async () => {
        if (!confirm('Eliminare il tuo account? Le tue prenotazioni future verranno cancellate.')) return;
        try { await post('delete_user', { id: u.id }); setMe(null); closeSheet(); toast('Account eliminato'); S.lastSig = null; load(); } catch (e) { toast(e.message); }
      };
    });
  }
  function openKeyEdit() {
    const u = me(); const f = { hasKey: u.has_key };
    openSheet(`<h3>La chiave</h3><p class="sub">Chi ha la chiave può dire "apro io" e cancellare le prenotazioni di tutti.</p>
      <div class="err"></div>
      <div class="field"><div class="choice">
        <button type="button" class="opt" data-key="0"><span class="ic">🙋</span><div><b>Non ho la chiave</b></div></button>
        <button type="button" class="opt" data-key="1"><span class="ic">🔑</span><div><b>Ho la chiave</b></div></button></div></div>
      <div id="kWrap">
        ${u.has_key ? '' : '<div class="field"><label for="kPin">PIN di chi ha le chiavi</label><input class="input" id="kPin" type="password" autocomplete="off" autocapitalize="none" spellcheck="false"></div>'}
        <div class="field"><label for="kPhone">Numero WhatsApp</label><input class="input" id="kPhone" type="tel" inputmode="tel" value="${esc(u.phone)}"></div></div>
      <button class="btn" id="kGo">Salva</button><button class="btn ghost" id="kBack">Indietro</button>`, (root) => {
      const err = errBox(root);
      const draw = () => { root.querySelectorAll('.opt').forEach((o) => o.classList.toggle('on', (o.dataset.key === '1') === f.hasKey)); root.querySelector('#kWrap').hidden = !f.hasKey; };
      root.querySelectorAll('.opt').forEach((o) => o.onclick = () => { f.hasKey = o.dataset.key === '1'; draw(); }); draw();
      root.querySelector('#kBack').onclick = openProfile;
      root.querySelector('#kGo').onclick = async () => {
        try {
          const r = await post('update_me', { has_key: f.hasKey, pin: root.querySelector('#kPin')?.value.trim() || '', phone: root.querySelector('#kPhone').value });
          S.keyToken = r.key_token; store.set('ktok', r.key_token || null);
          S.lastSig = null; await load(); toast('Salvato'); openProfile();
        } catch (e) { err(e.message); }
      };
    });
  }

  /* ---------- storico (solo chi ha la chiave) ---------- */
  async function openHistory() {
    openSheet('<h3>Storico</h3><p class="sub">Carico…</p>');
    let d;
    try { d = await post('history'); } catch (e) { openSheet(`<h3>Storico</h3><p class="sub">${esc(e.message)}</p><button class="btn ghost" id="hBack">Indietro</button>`, (r) => r.querySelector('#hBack').onclick = openProfile); return; }
    const all = d.bookings;
    // "usata" = non cancellata e già iniziata; per quella in corso conta il tempo fino ad adesso
    const done = all.filter((b) => !b.cancelled_at && (b.day < d.today || (b.day === d.today && b.start <= d.now)));
    const used = (b) => (b.day === d.today ? Math.min(b.end, d.now) : b.end) - b.start;
    const hours = done.reduce((t, b) => t + used(b), 0);
    const people = {};
    for (const b of done) {
      const p = people[b.user_id] ??= { id: b.user_id, name: b.name, n: 0, min: 0, days: new Set() };
      p.n++; p.min += used(b); p.days.add(b.day);
    }
    const who = Object.values(people).sort((a, b) => b.min - a.min || a.name.localeCompare(b.name));
    const dayName = (day) => day === d.today ? 'Oggi' : day === addDays(d.today, -1) ? 'Ieri' : longDay(day).replace(/^./, (c) => c.toUpperCase());
    const stamp = (dt) => { if (!dt) return ''; const [dd, tt] = dt.split(' '); const [, m, g] = dd.split('-'); return `${+g}/${+m} alle ${tt.slice(0, 5)}`; };
    const days = [...new Set(all.map((b) => b.day))];
    const row = (b) => {
      const st = [];
      if (b.cancelled_at) st.push(`<span class="tag no">✕ cancellata da ${esc(b.cancelled_by || '?')}</span>`);
      else if (b.day === d.today && b.start <= d.now && b.end > d.now) st.push('<span class="tag ok">in corso</span>');
      else if (b.day === d.today && b.start > d.now) st.push('<span class="tag">in programma</span>');
      if (!b.cancelled_at && b.needs_key) st.push(b.claimed_by ? `<span class="tag ok">🔑 aperta da ${esc(b.claimed_by)}</span>` : '<span class="tag">🙋 nessuno aveva confermato</span>');
      return `<div class="hrow${b.cancelled_at ? ' gone' : ''}"><div class="ht">${hm(b.start)}<br><small>${hm(b.end)}</small></div>
        <div class="hm"><b>${esc(b.name)}${keyIcon(b.user_id)}</b>${st.length ? `<div class="tags">${st.join('')}</div>` : ''}
        ${b.note ? `<span>📝 ${esc(b.note)}</span>` : ''}<span>prenotata il ${stamp(b.created_at)}${b.cancelled_at ? ` · cancellata il ${stamp(b.cancelled_at)}` : ''}</span></div></div>`;
    };
    openSheet(`<h3>Storico</h3>
      <p class="sub">Dal ${shortDay(d.from)} a oggi. Le prenotazioni più vecchie di 7 giorni si cancellano da sole.</p>
      <div class="hstats"><div><b>${done.length}</b><span>${done.length === 1 ? 'volta usata' : 'volte usata'}</span></div><div><b>${hours ? dur(hours) : '0 h'}</b><span>in totale</span></div><div><b>${who.length}</b><span>${who.length === 1 ? 'persona' : 'persone'}</span></div></div>
      ${who.length ? `<div class="hday">Chi ha usato l'aula</div>${who.map((p) => `<div class="hrow"><span class="av${userOf(p.id)?.has_key ? ' key' : ''}">${esc(p.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span>
        <div class="hm"><b>${esc(p.name)}${keyIcon(p.id)}</b><span>${p.n} ${p.n === 1 ? 'volta' : 'volte'} · ${[...p.days].sort().map(shortDay).join(', ')}</span></div><b class="htot">${dur(p.min)}</b></div>`).join('')}
      <h3 class="hsplit">Giorno per giorno</h3>` : ''}
      ${days.length ? days.map((day) => `<div class="hday">${dayName(day)}</div>${all.filter((b) => b.day === day).map(row).join('')}`).join('') : '<div class="empty">Nessuna prenotazione negli ultimi 7 giorni.</div>'}
      <button class="btn ghost" id="hBack" style="margin-top:16px">Indietro</button>`, (root) => root.querySelector('#hBack').onclick = openProfile);
  }

  /* ---------- lista utenti ---------- */
  function openUsers() {
    const u = me();
    openSheet(`<h3>Utenti</h3><p class="sub">${S.users.length} iscritti · 🔑 = ha la chiave. Non ricordi il tuo username? Cercalo qui.</p>
      <div class="field"><input class="input" id="uq" placeholder="Cerca nome o username" autocomplete="off"></div>
      <div class="list" id="ul"></div>
      ${u ? '' : '<button class="btn" id="uLogin" style="margin-top:14px">Accedi o registrati</button>'}`, (root) => {
      const list = root.querySelector('#ul');
      const draw = () => {
        const us = filterUsers(root.querySelector('#uq').value);
        list.innerHTML = us.length ? us.map((x) => userRow(x,
          (x.has_key && x.phone ? `<a class="mini wa" href="https://wa.me/${x.phone}" target="_blank" rel="noopener" aria-label="WhatsApp ${esc(x.name)}">WhatsApp</a>` : '')
          + (u?.has_key && x.id !== u.id ? `<span class="mini del" data-del="${x.id}">Rimuovi</span>` : '')
          + (x.id === u?.id ? '<span class="mini">tu</span>' : ''))).join('') : '<div class="empty">Nessuno trovato.</div>';
      };
      draw();
      root.querySelector('#uq').oninput = draw;
      list.onclick = async (e) => {
        if (e.target.closest('a')) return;
        const del = e.target.closest('[data-del]');
        if (del) {
          const x = userOf(+del.dataset.del);
          if (!confirm(`Rimuovere ${x.name}? Le sue prenotazioni future verranno cancellate.`)) return;
          try { await post('delete_user', { id: x.id }); S.users = S.users.filter((y) => y.id !== x.id); S.lastSig = null; load(); draw(); toast('Utente rimosso'); } catch (er) { toast(er.message); }
          return;
        }
        const r = e.target.closest('[data-uid]');
        if (r && !u) confirmMe(userOf(+r.dataset.uid));
      };
      const l = root.querySelector('#uLogin'); if (l) l.onclick = () => openLogin();
    });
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
    const u = me();
    if (!u) return openLogin('Per prenotare, prima dicci chi sei.');
    if (day < S.today || !isOpenDay(day) || !freeStarts(day).length) {
      for (let i = 0; i < S.cfg.max_days_ahead; i++) { const d = addDays(day < S.today ? S.today : day, i); if (freeStarts(d).length) { day = d; break; } }
    }
    const f = { day, start, end, needKey: !!S.prefs.needKey };
    openSheet(`
      <h3>Prenota l'aula</h3>
      <p class="sub">Prenoti come <b style="color:var(--ink)">${esc(u.name)}${u.has_key ? ' 🔑' : ''}</b>. La vedono subito tutti.</p>
      <div class="err" id="bErr"></div>
      <div class="field"><label for="bDay">Giorno</label>
        <input class="input" type="date" id="bDay" min="${S.today}" max="${addDays(S.today, S.cfg.max_days_ahead)}"></div>
      <div class="field"><div class="row2">
        <div><label class="label" for="bStart">Dalle</label><select class="input" id="bStart"></select></div>
        <div><label class="label" for="bEnd">Alle</label><select class="input" id="bEnd"></select></div></div>
        <div class="chips" id="bChips"></div></div>
      ${u.has_key ? '' : `<div class="field"><span class="label">Chi apre?</span><div class="choice">
        <button type="button" class="opt" data-key="0"><span class="ic">🚪</span><div><b>Trovo già aperto / ci penso io</b><span>Non serve avvisare nessuno</span></div></button>
        <button type="button" class="opt" data-key="1"><span class="ic">🙋</span><div><b>Mi serve qualcuno che apra</b><span>Dopo la prenotazione li avvisi su WhatsApp con un tocco</span></div></button>
      </div></div>`}
      <div class="field"><label for="bNote">Nota <span style="font-weight:400">(facoltativa)</span></label>
        <input class="input" id="bNote" maxlength="200" placeholder="Es. studio di gruppo, riunione…"></div>
      <button class="btn" id="bGo">Prenota</button>`, (root) => {
      const dayEl = root.querySelector('#bDay'), sEl = root.querySelector('#bStart'), eEl = root.querySelector('#bEnd');
      const showErr = errBox(root, '#bErr');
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
        root.querySelectorAll('.opt').forEach((o) => o.classList.toggle('on', (o.dataset.key === '1') === f.needKey));
        root.querySelector('#bGo').textContent = `Prenota ${relDay(f.day)} ${hm(f.start)}–${hm(f.end)}`;
      };
      fill();
      dayEl.onchange = () => { if (dayEl.value) { f.day = dayEl.value; f.start = f.end = null; fill(); } };
      sEl.onchange = () => { f.start = +sEl.value; f.end = null; fill(); };
      eEl.onchange = () => { f.end = +eEl.value; fill(); };
      root.querySelector('#bChips').onclick = (e) => { const b = e.target.closest('.chip'); if (b && !b.disabled) { f.end = f.start + +b.dataset.d; fill(); } };
      root.querySelectorAll('.opt').forEach((o) => o.onclick = () => { f.needKey = o.dataset.key === '1'; fill(); });
      root.querySelector('#bGo').onclick = async () => {
        const btn = root.querySelector('#bGo'); btn.disabled = true; btn.textContent = 'Prenoto…';
        const note = root.querySelector('#bNote').value.trim();
        try {
          const r = await post('create', { day: f.day, start: f.start, end: f.end, needs_key: f.needKey && !u.has_key, note });
          if (!u.has_key) { S.prefs.needKey = f.needKey; store.set('prefs', S.prefs); }
          if (/\b(gatt[oaie]|miao|cat)\b/i.test(note)) setTimeout(cat, 600);
          S.sel = f.day; S.lastSig = null; await load();
          showDone({ id: r.id, day: f.day, start: f.start, end: f.end, name: u.name, needs_key: f.needKey && !u.has_key });
        } catch (e) {
          showErr(e.status === 409 ? `Troppo tardi: ${e.message}. Ho aggiornato gli orari liberi.` : e.message);
          if (e.status === 409) { S.lastSig = null; await load(); f.start = f.end = null; }
          btn.disabled = false; fill();
        }
      };
    });
  }

  function waText(b) {
    return `Ciao! Sono ${b.name}, ho prenotato l'auletta WePhysics ${relDay(b.day)} (${longDay(b.day)}) dalle ${hm(b.start)} alle ${hm(b.end)} ma non ho le chiavi. Qualcuno può aprirmi? 🔑\n${location.origin + location.pathname}#b${b.id}`;
  }

  function showDone(b) {
    let keyPart = '';
    if (b.needs_key) {
      const kh = S.users.filter((k) => k.has_key && k.phone);
      keyPart = `<p class="hint" style="text-align:center">Ora avvisa chi ha le chiavi su WhatsApp: il messaggio è già scritto. Quando qualcuno conferma, lo vedi sulla prenotazione.</p>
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
    const u = me(), mine = isMine(b), boss = !!u?.has_key, booker = userOf(b.user_id);
    let keyRow;
    if (b.needs_key) keyRow = b.claimed_by
      ? `<div><span class="ic">🔑</span><p style="margin:0"><b>Apre ${esc(b.claimed_by)}</b><span>Confermato</span></p></div>`
      : `<div><span class="ic">🙋</span><p style="margin:0"><b>Serve qualcuno che apra</b><span>Ancora nessuno ha confermato</span></p></div>`;
    else keyRow = booker?.has_key ? `<div><span class="ic">🔑</span><p style="margin:0"><b>Ha la chiave</b><span>Apre da solo/a</span></p></div>` : '';
    openSheet(`
      <h3>${esc(b.name)}${keyIcon(b.user_id)}${mine ? ' · tu' : ''}</h3>
      <p class="sub">${booker ? '@' + esc(booker.username) + ' · ' : ''}${longDay(b.day)}</p>
      <div class="kv">
        <div><span class="ic">🕘</span><p style="margin:0"><b>${hm(b.start)}–${hm(b.end)}</b><span>${dur(b.end - b.start)}</span></p></div>
        ${keyRow}
        ${b.note ? `<div><span class="ic">📝</span><p style="margin:0"><b>Nota</b><span>${esc(b.note)}</span></p></div>` : ''}
      </div>
      ${b.needs_key && !b.claimed_by && boss && !isPast(b.day, b.end) ? '<button class="btn" id="dClaim">Ho la chiave: apro io</button>' : ''}
      ${b.needs_key && b.claimed_by && boss ? '<button class="btn ghost" id="dUnclaim">Non può più aprire</button>' : ''}
      ${b.needs_key && !b.claimed_by && !boss && !u ? '<p class="hint center">Hai la chiave? Accedi per dire "apro io".</p>' : ''}
      ${mine && b.needs_key && !b.claimed_by ? '<button class="btn ghost" id="dRemind">Avvisa di nuovo su WhatsApp</button>' : ''}
      <button class="btn ghost" id="dShare">Condividi</button>
      ${mine ? '<button class="btn danger" id="dCancel">Cancella prenotazione</button>' : ''}
      ${!mine && boss ? '<button class="btn danger" id="dCancel">Cancella (hai la chiave)</button>' : ''}`, (root) => {
      const on = (sel, fn) => { const el = root.querySelector(sel); if (el) el.onclick = fn; };
      const again = async (msg) => { toast(msg); S.lastSig = null; await load(); openDetail(b.id); };
      on('#dClaim', async () => { try { await post('claim', { id: b.id }); again('Grazie! Ora tutti vedono che apri tu'); } catch (e) { toast(e.message); } });
      on('#dUnclaim', async () => { try { await post('unclaim', { id: b.id }); again('Fatto, torna "serve chi apre"'); } catch (e) { toast(e.message); } });
      on('#dRemind', () => window.open(`https://wa.me/?text=${encodeURIComponent(waText(b))}`, '_blank'));
      on('#dShare', async () => {
        const text = `${b.name} · auletta WePhysics ${longDay(b.day)}, ${hm(b.start)}–${hm(b.end)}`;
        const url = `${location.origin + location.pathname}#b${b.id}`;
        if (navigator.share) { try { await navigator.share({ title: 'WeBook', text, url }); } catch {} }
        else { try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Link copiato'); } catch { prompt('Copia il link', url); } }
      });
      on('#dCancel', async () => {
        if (!confirm(mine ? 'Vuoi davvero cancellare la tua prenotazione?' : `Cancellare la prenotazione di ${b.name}?`)) return;
        try { await post('cancel', { id: b.id }); closeSheet(); toast('Prenotazione cancellata'); S.lastSig = null; load(); }
        catch (e) { toast(e.message); }
      });
    });
  }

  function openInfo() {
    const c = S.cfg;
    const days = c ? c.open_days.map((d) => DOW_LONG[d % 7]).join(', ') : '';
    openSheet(`<h3>Come funziona</h3><p class="sub">Niente più messaggi persi nel gruppo.</p>
      <div class="kv">
        <div><span class="ic">👤</span><p style="margin:0"><b>Registrati una volta</b><span>Poi per entrare tocchi il tuo nome nella lista. Niente password.</span></p></div>
        <div><span class="ic">👀</span><p style="margin:0"><b>Guarda il calendario</b><span>Rosso = occupata, tocca un orario libero per prenotarlo. Si aggiorna da solo per tutti.</span></p></div>
        <div><span class="ic">⏱️</span><p style="margin:0"><b>Blocchi da mezz'ora</b><span>${c ? `Dalle ${hm(c.open)} alle ${hm(c.close)}, ${days}.` : ''} L'aula si prenota tutta intera.</span></p></div>
        <div><span class="ic">🔑</span><p style="margin:0"><b>Non hai la chiave?</b><span>Scegli "mi serve qualcuno che apra": chi ha la chiave lo vede e risponde "apro io".</span></p></div>
        <div><span class="ic">✋</span><p style="margin:0"><b>Cambi idea?</b><span>Cancella e prenota di nuovo. Chi ha la chiave può cancellare qualsiasi prenotazione.</span></p></div>
        <div><span class="ic">📱</span><p style="margin:0"><b>Mettila sul telefono</b><span>iPhone: Condividi → "Aggiungi alla schermata Home". Android: menu ⋮ → "Aggiungi a schermata Home".</span></p></div>
      </div><button class="btn" id="iOk">Ho capito</button>`, (root) => root.querySelector('#iOk').onclick = closeSheet);
  }

  function handleHash() {
    const h = location.hash;
    if (h === '#utenti') return openUsers();
    const m = h.match(/^#b(\d+)$/);
    if (m) { const b = S.bookings.find((x) => String(x.id) === m[1]); if (b) { S.sel = b.day; render(); } openDetail(m[1]); }
  }

  /* ---------- easter egg: tocca 5 volte "WeBook" e arriva il gatto ---------- */
  let catTaps = 0, catTimer, catBusy = false;
  const CAT_HTML = `<div class="cat-walk">
    <svg class="wcat" viewBox="0 -6 200 138" aria-hidden="true">
      <g class="tail"><path d="M62 58 C48 57 39 49 39 38 C39 27 46 21 51 17 C56 13 54 6 48 7 C42 8 43 15 49 16" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="round"/></g>
      <g class="leg far hind"><path class="up" d="M60 58 L76 58 L71 93 L63 93 Z"/><g class="low"><path d="M63 91 L70 91 L69 121 L64 121 Z"/><ellipse cx="67.5" cy="122.5" rx="5.8" ry="3.6"/></g></g>
      <g class="leg far fore"><path class="up" d="M133 58 L146 58 L143 93 L136 93 Z"/><g class="low"><path d="M136 91 L143 91 L142 121 L137 121 Z"/><ellipse cx="141" cy="122.5" rx="5.8" ry="3.6"/></g></g>
      <g class="bodyg">
        <path d="M58 64 C54 50 66 42 84 44 C104 46 122 43 136 44 C150 45 156 54 154 64 C152 74 140 77 124 75 C104 73 86 78 72 76 C62 74 59 70 58 64 Z"/>
        <ellipse cx="72" cy="61" rx="17" ry="15"/>
        <ellipse cx="143" cy="60" rx="12" ry="13.5"/>
        <g class="headg">
          <path d="M135 54 C139 43 146 33 154 27 L169 35 C163 43 157 55 151 66 Z"/>
          <circle cx="161" cy="26" r="11.5"/>
          <path d="M168 22 C175 23 179 27 178 30.5 C175 33.5 170 34 165 32.5 Z"/>
          <path d="M151 22 L150.5 3 L161 15 Z"/>
          <path d="M159.5 16 L168 1 L171.5 19 Z"/>
        </g>
      </g>
      <g class="leg near hind"><path class="up" d="M64 58 L82 58 L76 95 L67 95 Z"/><g class="low"><path d="M67 93 L75 93 L74 121 L68 121 Z"/><ellipse cx="72" cy="122.5" rx="6.2" ry="3.8"/></g></g>
      <g class="leg near fore"><path class="up" d="M139 58 L153 58 L150 95 L142 95 Z"/><g class="low"><path d="M142 93 L150 93 L149 121 L143 121 Z"/><ellipse cx="147.5" cy="122.5" rx="6.2" ry="3.8"/></g></g>
    </svg></div><div class="cat-sit"><div class="cat-img"></div></div>`;
  function cat() {
    if (catBusy) return; catBusy = true;
    const el = document.createElement('div'); el.className = 'cat walking';
    el.innerHTML = '<div class="cat-say">Sono il gatto di Mongelli, saluti!</div>' + CAT_HTML;
    document.body.appendChild(el); document.body.classList.add('cat-on');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const walk = (from, to) => el.animate([{ left: from }, { left: to }], { duration: reduce ? 1200 : 3200, easing: 'linear', fill: 'forwards' }).finished;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const paws = setInterval(() => {
      if (!el.classList.contains('walking')) return;
      const r = el.getBoundingClientRect(); if (r.right < 0 || r.left > innerWidth) return;
      const p = document.createElement('span'); p.className = 'paw'; p.textContent = '🐾';
      p.style.left = (r.left + 40) + 'px'; p.style.bottom = 'calc(4px + env(safe-area-inset-bottom))';
      document.body.appendChild(p); setTimeout(() => p.remove(), 2600);
    }, 450);
    if (navigator.vibrate) navigator.vibrate([30, 60, 30]);
    (async () => {
      await walk('-140px', 'calc(50% - 60px)');
      el.classList.remove('walking'); el.classList.add('sitting');      // si siede come nel logo
      await wait(2600);
      el.classList.remove('sitting'); await wait(250); el.classList.add('walking');
      await walk('calc(50% - 60px)', 'calc(100% + 30px)');
      clearInterval(paws); el.remove(); catBusy = false; document.body.classList.remove('cat-on');
    })();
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
  $('#btnMe').onclick = () => S.cfg && (me() ? openProfile() : openLogin());
  $('#btnUsers').onclick = () => S.cfg && openUsers();
  $('#linkInfo').onclick = (e) => { e.preventDefault(); openInfo(); };
  $('#gateGo').onclick = enterRoom;
  $('#gatePw').onkeydown = (e) => { if (e.key === 'Enter') enterRoom(); };
  $('#scrim').onclick = closeSheet;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.sheetOpen) closeSheet(); });
  window.addEventListener('scroll', () => $('#top').classList.toggle('scrolled', scrollY > 4), { passive: true });
  window.addEventListener('hashchange', () => S.loadedOnce && handleHash());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  window.addEventListener('online', load);

  load();
  setInterval(() => { if (!document.hidden && S.room) load(); }, POLL_MS);

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
