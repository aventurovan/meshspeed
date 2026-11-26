/* MeshSpeed — Pulpit z widżetami. Jeden układ startowy (jak dotychczasowy Pulpit); każdy dostosowuje go sam:
 * kolejność, szerokość (cały / ½), dodawanie i usuwanie widżetów. Układ zapisany na telefonie. */
import { radio, R, packetsPerMin, airtimePct, sendAdvert } from './radio.js';
import { ble } from './ble.js';
import { chat, C, sortedConvs, sendText } from './chat.js';
import { M, start, stopTap, presetIssue, myPos } from './mapper.js';
import { D, discover, tools } from './tools.js';
import { rpt, sess, myList, refreshOne, refreshAll, isRefreshing, dailyDue, refreshingNow } from './repeater.js';
import { ADV_TYPE, nodeCode } from './protocol.js';
import { $, esc, nf, ago, uptime, store, plural, darkTiles, battPct } from './util.js';
import { PT } from './ui-tools.js';

let go = () => {}, toast = alert, current = () => '';
export function initDash(o) { ({ go, toast, current } = o); }

export const WIDGETS = [
  { id: 'stan', name: 'Stan radia', desc: 'Bateria, kontakty, węzły w zasięgu', g: 'all', fixed: true },
  { id: 'skroty', name: 'Skróty', desc: 'Discovery, Advert, Trace, Widmo, Mapa, Repeatery', g: 'all', fixed: true },
  { id: 'rozmowy', name: 'Ostatnie rozmowy', desc: '3 ostatnie rozmowy', g: 'all', fixed: true },
  { id: 'advert', name: 'Ostatnio usłyszany advert', desc: 'Kod, nazwa, SNR, odległość', g: 'all', fixed: true },
  { id: 'mapa', name: 'Mini mapa', desc: 'Ty i węzły w zasięgu', g: 'all' },
  { id: 'szybka', name: 'Szybka wiadomość', desc: 'Na wybrany kanał', g: 'all', fullOnly: true },
  { id: 'mapper', name: 'Mapper', desc: 'Stan sesji, pingi, start/stop', g: 'all' },
  { id: 'nowe', name: 'Nowe węzły', desc: 'Ostatnio usłyszane spoza kontaktów', g: 'all' },
  { id: 'rpt', name: 'Moje repeatery', desc: 'Bateria, czas pracy · raz na dobę lub ręcznie', g: 'rpt' },
  { id: 'alarmy', name: 'Alarmy repeaterów', desc: 'Niska bateria, brak odpowiedzi, restart', g: 'rpt' },
  { id: 'kanal', name: 'Kanał', desc: 'Szum, zajętość eteru, pakiety/min', g: 'rpt' },
  { id: 'sasiedzi', name: 'Sąsiedzi repeatera', desc: '5 najsilniejszych z SNR', g: 'rpt' },
  { id: 'telemetria', name: 'Telemetria repeatera', desc: 'Temperatura, napięcie, czujniki', g: 'rpt' },
  { id: 'discovery', name: 'Ostatnie Discovery', desc: 'Kto mnie słyszy, przycisk Ponów', g: 'rpt' },
  { id: 'log', name: 'Log odbioru', desc: 'Pakiety na żywo', g: 'rpt', fullOnly: true },
];
const DEFAULT = [{ id: 'stan', size: 'full' }, { id: 'skroty', size: 'full' }, { id: 'rozmowy', size: 'full' }, { id: 'advert', size: 'full' }];
export const layout = () => store.get('dash', DEFAULT);
const saveLayout = (l) => { store.set('dash', l); applyLayout(); renderEdit(); };
const meta = (id) => WIDGETS.find((w) => w.id === id);

/* sekcje widżetów: pierwsze cztery są w HTML, pozostałe tworzymy */
function section(id) {
  let el = document.querySelector(`#dash > [data-w="${id}"]`);
  if (!el) { el = document.createElement('section'); el.className = 'w'; el.dataset.w = id; $('dash').appendChild(el); }
  return el;
}
/* rozmiar faktyczny: widżet ½ bez sąsiada ½ (sam w wierszu) rozciąga się na całą szerokość */
export function effectiveSizes(l = layout()) {
  const out = []; let col = 0;
  for (let i = 0; i < l.length; i++) {
    const want = l[i].size === 'half' && !meta(l[i].id).fullOnly;
    if (!want) { out.push('full'); col = 0; continue; }
    if (col === 1) { out.push('half'); col = 0; continue; }
    const next = l[i + 1];
    if (next && next.size === 'half' && !meta(next.id).fullOnly) { out.push('half'); col = 1; } else { out.push('full'); col = 0; }
  }
  return out;
}
export function applyLayout() {
  const l = layout(), eff = effectiveSizes(l), on = new Map(l.map((x, i) => [x.id, { ...x, i, eff: eff[i] }]));
  for (const w of WIDGETS) {
    const el = section(w.id), x = on.get(w.id);
    el.hidden = !x;
    if (x) { el.style.order = x.i; el.classList.toggle('half', x.eff === 'half'); }
  }
  renderWidgets();
}

const REF = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>';
const snrCol = (s) => (s >= 5 ? 'var(--good)' : s >= 0 ? 'var(--mid)' : 'var(--bad)');
const hhmm = (ts) => (ts ? new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) : '—');
const dateTime = (ts) => (ts ? new Date(ts).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'brak odczytu');
const dayTime = (ts) => { if (!ts) return 'brak odczytu'; const d = new Date(ts), t = new Date(); return (d.toDateString() === t.toDateString() ? 'dziś ' : d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }) + ' ') + hhmm(ts); };
const rname = (pk) => { const c = R.contacts.get(pk); return c ? c.name : nodeCode(pk); };
const head = (title, right = '') => `<div class="whead"><span class="label">${title}</span>${right}</div>`;
const optRpt = (wid) => { const l = myList(), o = store.get('dashOpt', {})[wid]; return l.includes(o) ? o : l[0]; };

/* ---------- widżety ---------- */
const R_ = {
  mapa(el) {
    if (!window.L) return;
    if (!el.querySelector('.wmap')) {
      el.innerHTML = `<div class="wcard" style="padding:0;overflow:hidden"><div class="wmap"></div></div>`;
      el._map = L.map(el.querySelector('.wmap'), { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false });
      darkTiles(L).addTo(el._map); el._lay = L.layerGroup().addTo(el._map);
      el.querySelector('.wmap').addEventListener('click', () => go('wezly'));
    }
    const m = el._map; el._lay.clearLayers();
    const mp = myPos(), me = mp ? [mp.lat, mp.lon] : null;
    const pts = [];
    for (const c of R.contacts.values()) {
      const h = R.heard.get(nodeCode(c.pubKey, (R.dev && R.dev.pathBytes) || 2));
      if (!h || !(c.lat || c.lon)) continue;
      pts.push([c.lat, c.lon]);
      L.circleMarker([c.lat, c.lon], { radius: 6, color: '#0E1512', weight: 2, fillColor: '#6FD3A4', fillOpacity: 1 }).bindTooltip(esc(c.name), { permanent: true, direction: 'right', className: 'map-label' }).addTo(el._lay);
      if (me) L.polyline([me, [c.lat, c.lon]], { color: '#E6EEF0', weight: 1.5, dashArray: '4 5', opacity: 0.7 }).addTo(el._lay);
    }
    if (me) { L.circleMarker(me, { radius: 7, color: '#F0F3F1', weight: 3, fillColor: '#6CB6FF', fillOpacity: 1 }).addTo(el._lay); pts.push(me); }
    setTimeout(() => { m.invalidateSize(); if (pts.length > 1) m.fitBounds(pts, { padding: [24, 24], maxZoom: 12 }); else m.setView(pts[0] || [49.8, 19.0], 11); }, 30);
  },
  szybka(el) {
    const chs = [...C.channels.values()], sel = store.get('dashCh', 0);
    if (el.querySelector('input') && el._chs === chs.length) return;
    el._chs = chs.length;
    el.innerHTML = `<div class="wcard">${head('SZYBKA WIADOMOŚĆ')}<div class="tp-row"><select class="mp-sel" style="height:44px;max-width:40%" aria-label="Kanał">${chs.map((c) => `<option value="${c.idx}" ${c.idx === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('') || '<option>brak kanałów</option>'}</select><input class="search" placeholder="Wiadomość" aria-label="Wiadomość"><button class="send" aria-label="Wyślij"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></button></div></div>`;
    el.querySelector('select').onchange = (e) => store.set('dashCh', +e.target.value);
    const sendIt = async () => {
      const inp = el.querySelector('input'), idx = +el.querySelector('select').value, ch = C.channels.get(idx), conv = ch && C.convs.get(ch.key);
      if (!inp.value.trim() || !conv) return;
      try { await sendText(conv, inp.value); inp.value = ''; toast('Wysłano na ' + conv.title); } catch (e) { toast('Nie wysłano: ' + e.message); }
    };
    el.querySelector('.send').onclick = sendIt;
    el.querySelector('input').onkeydown = (e) => { if (e.key === 'Enter') sendIt(); };
  },
  mapper(el) {
    const issue = R.connected ? presetIssue() : 'radio rozłączone';
    const st = M.running ? (M.paused ? '<span style="color:var(--mid)">pauza</span>' : '<span style="color:var(--good)">● aktywny</span>') : '<span style="color:var(--muted)">○ zatrzymany</span>';
    el.innerHTML = `<div class="wcard">${head('MAPPER SF6', st)}<span class="mono small">pingi ${M.stats.sent} · trafione ${M.stats.hit} · brak ${M.stats.miss}${M.queue.length ? ` · w kolejce ${M.queue.length}` : ''}</span>
      <button class="btn ${M.running ? (M.stopArmed ? 'armed' : '') : 'primary'}" ${!M.running && issue ? 'disabled' : ''}>${M.running ? (M.stopArmed ? 'Dotknij ponownie' : 'Zatrzymaj') : issue ? 'Niedostępny: ' + esc(issue.split('.')[0]) : 'Start'}</button></div>`;
    el.querySelector('button').onclick = async () => { if (M.running) stopTap(); else { try { await start(); } catch (e) { toast(e.message); } } renderWidgets(); };
  },
  nowe(el) {
    const list = [...R.heardAdv.values()].sort((a, b) => b.ts - a.ts).slice(0, 5);
    el.innerHTML = `<div class="wcard">${head('NOWE WĘZŁY', `<button class="link" data-go="wezly">Wszystkie</button>`)}${list.length ? list.map((h) => `<div class="wrow"><span class="code">${nodeCode(h.pubKey)}</span><span><b>${esc(h.name || 'bez nazwy')}</b><small>${esc(ADV_TYPE[h.type] || 'węzeł')} · ${ago(h.ts)}</small></span><span class="mono small" style="color:${h.snr != null ? snrCol(h.snr) : 'var(--muted)'}">${h.snr != null ? nf(h.snr, 1) : ''}</span></div>`).join('') : '<p class="empty">Brak nowych węzłów spoza kontaktów.</p>'}</div>`;
  },
  rpt(el) {
    const l = myList(), busyPk = refreshingNow();
    const right = `<button class="wref" data-wref="all">${isRefreshing() ? 'odczytuję…' : 'odczytaj'} ${REF}</button>`;
    el.innerHTML = `<div class="wcard">${head('MOJE REPEATERY', right)}${l.length ? l.map((pk) => {
      const s = sess(pk), st = s.status, low = st && st.mv < 3600;
      const when = busyPk === pk ? `<span style="color:var(--accent)">odczyt w toku${s.tryNo === 2 ? ' (powtórka)' : ''}…</span>`
        : s.fail && (!s.statusAt || s.failAt > s.statusAt) ? `<span style="color:var(--bad)">brak odpowiedzi ${dateTime(s.failAt)}</span>${st ? ` · dane z ${dateTime(s.statusAt)}` : ''}`
        : st ? `odczyt ${dateTime(s.statusAt)}` : 'brak odczytu';
      const sub = st ? `działa ${uptime(st.uptime)}${low ? ' · <span style="color:var(--mid)">niska bateria</span>' : ''}<br>${when}` : when;
      return `<div class="wrow click" data-rp="${pk}"><span class="code">${nodeCode(pk)}</span><span><b>${esc(rname(pk))}</b><small>${sub}</small></span><span class="mono small" style="color:${s.fail ? 'var(--bad)' : low ? 'var(--mid)' : 'var(--good)'}">${st ? `${battPct(st.mv)}% · ${nf(st.mv / 1000, 2)} V` : '—'}</span></div>`;
    }).join('') : '<p class="empty">Dodaj repeatery w Narzędzia → Moje repeatery.</p>'}</div>`;
  },
  alarmy(el) {
    const al = [];
    for (const pk of myList()) {
      const s = sess(pk), st = s.status;
      if (s.fail && (!s.statusAt || s.failAt > s.statusAt)) al.push(['bad', `${esc(rname(pk))} nie odpowiada (${dateTime(s.failAt)}, 2 próby)`]);
      if (st && st.mv < 3600) al.push(['mid', `${esc(rname(pk))}: bateria ${battPct(st.mv)}% · ${nf(st.mv / 1000, 2)} V`]);
      if (st && s.prevUptime != null && st.uptime < s.prevUptime) al.push(['mid', `${esc(rname(pk))} uruchomił się ponownie (działa ${uptime(st.uptime)})`]);
      if (st && st.errors > 50) al.push(['mid', `${esc(rname(pk))}: ${st.errors} błędów`]);
    }
    el.innerHTML = `<div class="wcard${al.length ? ' alarm' : ''}">${head('ALARMY REPEATERÓW')}${al.length ? al.map(([c, t]) => `<span class="small" style="color:var(--${c === 'bad' ? 'bad' : 'mid'})">${t}</span>`).join('') : '<p class="empty" style="margin:0">Brak alarmów.</p>'}</div>`;
  },
  kanal(el) {
    const now = Date.now(), bins = Array(20).fill(0);
    for (const p of R.rxLog) { const k = Math.floor((now - p.ts) / 90000); if (k < 20) bins[19 - k]++; }
    const mx = Math.max(1, ...bins), air = airtimePct();
    el.innerHTML = `<div class="wcard">${head('KANAŁ')}<span class="mono" style="font-size:18px">${R.noise != null ? String(R.noise).replace('-', '−') : '—'} <span class="small" style="color:var(--muted)">dBm</span></span>
      <div style="height:40px;display:flex;align-items:flex-end;gap:2px">${bins.map((b, i) => `<span style="flex:1;height:${Math.max(2, (b / mx) * 40)}px;border-radius:2px;background:${i === 19 ? 'var(--accent)' : '#3A4A42'}"></span>`).join('')}</div>
      <span class="small" style="color:var(--muted)">${packetsPerMin()} pak/min${air != null ? ` · eter ${nf(air, 0)}%` : ''}</span></div>`;
    el.onclick = () => go('widmo');
  },
  sasiedzi(el) { const pk = optRpt('sasiedzi'); renderRptDetail(el, 'sasiedzi', pk, 'SĄSIEDZI', (s) => (s.neighbours ? nbSorted(s.neighbours.list).slice(0, 5).map((n) => `<div class="rxrow" style="grid-template-columns:48px 1fr 52px"><span>${n.code}</span><span class="p">${esc(n.name || '—')}</span><span class="s" style="color:${snrCol(n.snr)}">${nf(n.snr, 2)}</span></div>`).join('') : null), (x) => x.neighbours && x.neighbours.at); },
  telemetria(el) { const pk = optRpt('telemetria'); renderRptDetail(el, 'telemetria', pk, 'TELEMETRIA', (s) => (s.telemetry ? s.telemetry.map((x) => `<div class="whead"><span class="small">${esc(x.name)}</span><span class="mono small">${esc(typeof x.value === 'number' ? nf(x.value, x.value % 1 ? 2 : 0) : x.value)} ${esc(x.unit)}</span></div>`).join('') : null), (x) => x.telemetryAt); },
  discovery(el) {
    const r = D.last;
    el.innerHTML = `<div class="wcard">${head('OSTATNIE DISCOVERY', `<button class="wref" data-disc>${D.running ? 'czekam…' : r ? hhmm(r.at) : 'Wyślij'} ${REF}</button>`)}${r ? (r.hits.length ? r.hits.slice(0, 5).map((h) => `<div class="rxrow" style="grid-template-columns:48px 1fr 52px"><span>${h.code}</span><span class="p">${esc(h.name || '—')}</span><span class="s" style="color:${snrCol(h.snr)}">${nf(h.snr, 1)}</span></div>`).join('') : '<p class="empty" style="margin:0">Nikt nie odpowiedział.</p>') : '<p class="empty" style="margin:0">Jeszcze nie wysłano.</p>'}</div>`;
  },
  log(el) {
    const list = R.rxLog.slice(-5).reverse();
    el.innerHTML = `<div class="wcard">${head('LOG ODBIORU', '<button class="link" data-go="widmo">Widmo</button>')}${list.length ? list.map((p) => `<div class="rxrow"><span class="t">${new Date(p.ts).toLocaleTimeString('pl-PL')}</span><span style="color:${(PT[p.type] || ['', '#A9B8B0'])[1]}">${(PT[p.type] || ['?' + p.type])[0]}</span><span class="p">${p.hops ? p.path.map((x) => x.toUpperCase()).join('→') : 'bezp.'}</span><span class="s" style="color:${snrCol(p.snr)}">${nf(p.snr, 1)}</span></div>`).join('') : '<p class="empty" style="margin:0">Czekam na pakiety…</p>'}</div>`;
  },
};
const nbSorted = (l) => { const by = store.get('nbSort', 'snr'); return l.slice().sort(by === 'time' ? (a, b) => a.ago - b.ago : by === 'name' ? (a, b) => (a.name || a.code).localeCompare(b.name || b.code, 'pl') : (a, b) => b.snr - a.snr); };
function renderRptDetail(el, wid, pk, title, body, at) {
  if (!pk) { el.innerHTML = `<div class="wcard">${head(title)}<p class="empty" style="margin:0">Dodaj repeater w Moich repeaterach.</p></div>`; return; }
  const s = sess(pk), l = myList(), html = body(s);
  el.innerHTML = `<div class="wcard">${head(title, `<button class="wref" data-wref="${wid}">${s._busy ? 'odczytuję…' : 'odczytaj'} ${REF}</button>`)}
    ${l.length > 1 ? `<select class="mp-sel" style="height:36px;max-width:100%" data-wsel="${wid}" aria-label="Repeater">${l.map((k) => `<option value="${k}" ${k === pk ? 'selected' : ''}>${esc(rname(k))}</option>`).join('')}</select>` : `<span class="small"><b>${esc(rname(pk))}</b></span>`}
    <span class="small" style="color:var(--muted)">${at(s) ? 'odczyt ' + dateTime(at(s)) : 'brak odczytu'}</span>
    ${html || '<p class="empty" style="margin:0">Dotknij „odczytaj”.</p>'}</div>`;
}

let wT = 0;
export function renderWidgets() {
  if (current() !== 'pulpit') return;
  for (const x of layout()) if (R_[x.id]) { try { R_[x.id](section(x.id)); } catch (e) { console.error(e); } }
}
const soon = () => { clearTimeout(wT); wT = setTimeout(renderWidgets, 300); };
for (const [em, ev] of [[radio, 'change'], [chat, 'convs'], [rpt, 'change'], [tools, 'discovery']]) em.on(ev, soon);
ble.on('state', soon);

$('dash').addEventListener('click', async (e) => {
  const r = e.target.closest('[data-wref]');
  if (r) {
    const w = r.dataset.wref;
    if (!R.connected) return toast('Najpierw połącz radio');
    if (w === 'all') { refreshAll(); return; }
    const pk = optRpt(w), s = sess(pk); s._busy = true; renderWidgets();
    await refreshOne(pk, { nb: w === 'sasiedzi', tel: w === 'telemetria' });
    s._busy = false; renderWidgets();
    return;
  }
  if (e.target.closest('[data-disc]')) { try { await discover(); } catch (err) { toast(err.message); } }
});
$('dash').addEventListener('change', (e) => {
  const s = e.target.closest('[data-wsel]');
  if (s) { const o = store.get('dashOpt', {}); o[s.dataset.wsel] = s.value; store.set('dashOpt', o); renderWidgets(); }
});

/* automatyczny odczyt repeaterów raz na dobę (po połączeniu radia) */
radio.on('ready', () => {
  if (!dailyDue()) return;
  const ids = layout().map((x) => x.id);
  setTimeout(() => refreshAll({ nb: ids.includes('sasiedzi') ? [optRpt('sasiedzi')] : [], tel: ids.includes('telemetria') ? [optRpt('telemetria')] : [] }), 8000);
});

/* ---------- tryb Dostosuj ---------- */
export function renderEdit() {
  const l = layout(), eff = effectiveSizes(l);
  $('dashEdit').innerHTML = l.map((x, i) => `<div class="erow" data-i="${i}">
    <span class="grip" aria-label="Przeciągnij, żeby przenieść" role="button" tabindex="-1"><svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="4" r="1.6"/><circle cx="11" cy="4" r="1.6"/><circle cx="5" cy="10" r="1.6"/><circle cx="11" cy="10" r="1.6"/><circle cx="5" cy="16" r="1.6"/><circle cx="11" cy="16" r="1.6"/></svg></span>
    <span class="nm">${esc(meta(x.id).name)}</span>
    ${meta(x.id).fullOnly ? '<span class="szs"><button disabled>½</button><button class="on" disabled>cały</button></span>' : `<span class="szs" role="group" aria-label="Szerokość"><button data-sz="half" class="${x.size === 'half' ? 'on' : ''}">½</button><button data-sz="full" class="${x.size === 'half' ? '' : 'on'}">cały</button></span>`}
    <button class="rm" data-rm aria-label="Usuń">−</button></div>`).join('') || '<p class="empty">Pulpit jest pusty — dodaj widżet.</p>';
}
$('dashEdit').addEventListener('click', (e) => {
  const row = e.target.closest('.erow'); if (!row) return;
  const l = layout(), i = +row.dataset.i;
  const sz = e.target.closest('[data-sz]');
  if (sz) { if (l[i].size !== sz.dataset.sz) { l[i].size = sz.dataset.sz; saveLayout(l); } }
  if (e.target.closest('[data-rm]')) { l.splice(i, 1); saveLayout(l); }
});
/* przeciąganie za uchwyt: wiersz jedzie za palcem, pozostałe się rozsuwają, po puszczeniu nowa kolejność */
$('dashEdit').addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('.grip'); if (!grip) return;
  e.preventDefault();
  const row = grip.closest('.erow'), rows = [...$('dashEdit').querySelectorAll('.erow')], from = rows.indexOf(row);
  const rects = rows.map((r) => r.getBoundingClientRect()), h = rects[from].height + 8, y0 = e.clientY;
  let to = from;
  row.classList.add('drag');
  try { grip.setPointerCapture(e.pointerId); } catch { /* nic */ }
  const move = (ev) => {
    const dy = ev.clientY - y0, mid = rects[from].top + rects[from].height / 2 + dy;
    const c = (r) => r.top + r.height / 2;
    to = dy < 0 ? Math.max(0, rects.findIndex((r) => mid < c(r))) : rects.reduce((k, r, j) => (mid > c(r) ? j : k), from);
    if (to < 0) to = from;
    row.style.transform = `translateY(${dy}px)`;
    rows.forEach((r, j) => { if (r !== row) r.style.transform = from < to && j > from && j <= to ? `translateY(${-h}px)` : from > to && j >= to && j < from ? `translateY(${h}px)` : ''; });
  };
  const up = () => {
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
    rows.forEach((r) => { r.style.transform = ''; }); row.classList.remove('drag');
    if (to !== from) { const l = layout(); const [x] = l.splice(from, 1); l.splice(to, 0, x); saveLayout(l); }
  };
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
});
$('dashReset').addEventListener('click', () => { if (confirm('Przywrócić pulpit startowy?')) saveLayout(DEFAULT.map((x) => ({ ...x }))); });
function renderCat() {
  const on = new Set(layout().map((x) => x.id));
  const group = (g, t) => `<span class="label" style="display:block;margin-top:8px">${t}</span>` + WIDGETS.filter((w) => w.g === g).map((w) => `<div class="catrow"><span><b>${esc(w.name)}</b><small>${esc(w.desc)}</small></span>${on.has(w.id) ? '<span class="small" style="flex:none;color:var(--good)">na pulpicie</span>' : `<button class="n-act" data-addw="${w.id}">Dodaj</button>`}</div>`).join('');
  $('widgetCat').innerHTML = group('all', 'DLA KAŻDEGO') + group('rpt', 'REPEATERY');
}
$('dashAdd').addEventListener('click', () => { renderCat(); $('sheetBg').hidden = false; $('sheetWidgets').hidden = false; });
$('widgetCat').addEventListener('click', (e) => {
  const b = e.target.closest('[data-addw]'); if (!b) return;
  const l = layout(); l.push({ id: b.dataset.addw, size: 'full' }); saveLayout(l); renderCat();
});
