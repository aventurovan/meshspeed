/* MeshSpeed — ekran Mapper SF6 (etap 4). */
import { R } from './radio.js';
import { mapper, M, mapCfg, INTERVALS, effInterval, presetIssue, start, stopTap, setInterval_, loadConfig, ensureAccount, repName, repPos, pending, API, gpsSource, setGpsSource, previewGps } from './mapper.js';
import { $, esc, nf, fmtDist, distBearing, store } from './util.js';
import { darkTiles } from './util.js';

let toast = alert, current = () => '';
export function initMapperUi(o) { ({ toast, current } = o); }

$('mpInt').innerHTML = INTERVALS.map((s) => `<option value="${s}">co ${s} s</option>`).join('');
$('mpInt').addEventListener('change', () => setInterval_(+$('mpInt').value));
$('mpGps').addEventListener('change', () => setGpsSource($('mpGps').value));
export function leaveMapper() { previewGps(false); }

let rptLayer = null;
let map = null, layer = null, me = null, lines = null, configured = false, follow = true, tiles = null, canvas = null, hexLayer = null, base = 'dark';

/* ---------- pomiary z bazy Mappera SF6 jako kratki sześciokątne (jak w Mapperze SF6) ---------- */
const P = { ID: 0, TS: 1, LAT: 2, LON: 3, RPT: 4, SNR: 5, USNR: 6, RSSI: 7, USER: 8 };
const PTS = [], USERS = new Map(); let lastId = 0, loading = false, loadedAt = 0;
const STOPS = ['#b2182b', '#ef8a3c', '#f2d15c', '#5fb49c', '#1b6ca8'];
const h2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function colorAt(x) {
  x = Math.max(0, Math.min(1, x)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(x)), f = x - i, a = h2rgb(STOPS[i]), b = h2rgb(STOPS[i + 1]);
  return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, '0')).join('');
}
const snrColor = (v) => colorAt((v + 8) / 20); // skala SNR −8…12 dB jak w Mapperze SF6
const HEX0 = { lat: 50, lon: 19 }, HEX_KX = 111320 * Math.cos(50 * Math.PI / 180), HEX_KY = 110574, SQ3 = Math.sqrt(3);
const hexSize = (z) => (z >= 17 ? 18 : z >= 16 ? 28 : z >= 15 ? 45 : z >= 14 ? 75 : z >= 13 ? 130 : z >= 12 ? 230 : z >= 11 ? 420 : z >= 10 ? 750 : 1400);
function hexKey(lat, lon, sz) {
  const x = (lon - HEX0.lon) * HEX_KX, y = (lat - HEX0.lat) * HEX_KY;
  const q = (SQ3 / 3 * x - y / 3) / sz, r = (2 / 3 * y) / sz, s3 = -q - r;
  let rq = Math.round(q), rr = Math.round(r); const rs = Math.round(s3);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s3);
  if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
  return [rq, rr];
}
function hexCenter(q, r, sz) { const x = sz * SQ3 * (q + r / 2), y = sz * 1.5 * r; return [HEX0.lat + y / HEX_KY, HEX0.lon + x / HEX_KX]; }
function hexRing(q, r, sz) {
  const [la, lo] = hexCenter(q, r, sz), out = [];
  for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); out.push([la + sz * Math.sin(a) / HEX_KY, lo + sz * Math.cos(a) / HEX_KX]); }
  return out;
}
async function loadPoints() {
  if (loading || Date.now() - loadedAt < 60000) return;
  loading = true;
  try {
    for (let n = 0; n < 50; n++) {
      const j = await (await fetch(`${API}?action=points&since=${lastId}&limit=20000`)).json();
      if (!j.ok) break;
      for (const [id, nick] of Object.entries(j.users || {})) USERS.set(Number(id), nick);
      for (const p of j.points) PTS.push(p);
      if (j.last > lastId) lastId = j.last;
      if (!j.more) break;
    }
    loadedAt = Date.now();
  } catch { /* bez sieci — tylko pomiary z tej sesji */ }
  loading = false;
  scheduleHex();
}
let hexT = 0;
const scheduleHex = () => { clearTimeout(hexT); hexT = setTimeout(drawHex, 120); };
function drawHex() {
  if (!map || current() !== 'mapper') return;
  hexLayer.clearLayers();
  const sz = hexSize(map.getZoom()), view = map.getBounds().pad(0.2), cells = new Map();
  const add = (lat, lon, rpt, snr, ts, who) => {
    if (!view.contains([lat, lon])) return;
    const [q, r] = hexKey(lat, lon, sz), k = q + ':' + r;
    let c = cells.get(k); if (!c) cells.set(k, c = { q, r, n: 0, hits: 0, miss: 0, best: null, reps: new Map(), last: 0, who: new Set() });
    c.n++; c.last = Math.max(c.last, ts); if (who) c.who.add(who);
    if (rpt) { c.hits++; if (c.best === null || snr > c.best) c.best = snr; const e = c.reps.get(rpt); if (!e || snr > e) c.reps.set(rpt, snr); } else c.miss++;
  };
  // kratki z bieżącej sesji zawsze; przełącznik kratek dokłada wszystkie z bazy (start mapowania go wyłącza, stop włącza — można zmienić w trakcie)
  if (store.get('mapHex', true)) for (const p of PTS) add(p[P.LAT], p[P.LON], p[P.RPT], p[P.SNR], p[P.TS], USERS.get(p[P.USER]));
  for (const p of M.points) { if (p.hits.length) p.hits.forEach((h) => add(p.lat, p.lon, h.id, h.dn, Date.now() / 1000, M.nick)); else add(p.lat, p.lon, null, null, Date.now() / 1000, M.nick); }
  for (const c of [...cells.values()].sort((a, b) => (a.best ?? -1e9) - (b.best ?? -1e9))) {
    const style = c.best === null ? { renderer: canvas, stroke: false, fillColor: '#8a99a3', fillOpacity: 0.3 }
      : { renderer: canvas, color: '#fff', weight: 0.6, opacity: 0.7, fillColor: snrColor(c.best), fillOpacity: c.hits > 1 ? 0.8 : 0.6 };
    const reps = [...c.reps.entries()].sort((a, b) => b[1] - a[1]);
    L.polygon(hexRing(c.q, c.r, sz), style).bindPopup(
      (c.best === null ? '<b>Brak odpowiedzi w tej kratce</b>' : `<b style="color:${snrColor(c.best)}">Najlepszy sygnał: ${nf(c.best, 1)} dB</b>`)
      + `<br>${c.n} ${c.n === 1 ? 'ping' : 'pingów'} · ${c.hits} z odpowiedzią · ${c.miss} bez`
      + reps.slice(0, 8).map(([id, s]) => `<br>${esc(repName(id))}: ${nf(s, 1)} dB`).join('')
      + `<br><small>ostatni: ${new Date(c.last * 1000).toLocaleString('pl-PL')}${c.who.size ? ' · ' + esc([...c.who].slice(0, 3).join(', ')) : ''}</small>`).addTo(hexLayer);
  }
}
const col = (snr) => snrColor(snr);

/* warstwa repeaterów: baza MeshCore Południe + kontakty radia z pozycją; nazwy od przybliżenia 11 */
function drawRpt() {
  if (!map || !rptLayer) return;
  rptLayer.clearLayers();
  const labels = map.getZoom() >= 11, seen = new Set();
  const add = (id, name, lat, lon) => {
    if (seen.has(id) || lat == null) return; seen.add(id);
    const m = L.circleMarker([lat, lon], { pane: 'rpt', radius: 6, color: '#0E1512', weight: 2, fillColor: '#F0F3F1', fillOpacity: 1 }).bindPopup(`<b>${esc(name)}</b><br>${id.slice(0, 4).toUpperCase()} · repeater`).addTo(rptLayer);
    if (labels) m.bindTooltip(esc(name), { permanent: true, direction: 'right', offset: [6, 0], className: 'map-label' });
  };
  for (const r of M.reps.values()) add(r.id.slice(0, 8), r.name || r.id.slice(0, 4).toUpperCase(), r.lat, r.lon);
  for (const c of R.contacts.values()) if (c.type === 2 && (c.lat || c.lon)) add(c.pubKey.slice(0, 8), c.name, c.lat, c.lon);
}
mapper.on('change', () => { if (rptLayer && !rptLayer.getLayers().length && M.reps.size) drawRpt(); });
function ensureMap() {
  if (map || !window.L) return;
  map = L.map('mapMap', { zoomControl: false, preferCanvas: true });
  tiles = darkTiles(L).addTo(map);
  canvas = L.canvas({ padding: 0.3 });
  hexLayer = L.layerGroup().addTo(map); layer = L.layerGroup(); lines = L.layerGroup().addTo(map);
  map.setView(M.pos ? [M.pos.lat, M.pos.lon] : [49.8, 19.0], M.pos ? 14 : 9); // środek z GPS telefonu (radio tylko jako źródło wybrane ręcznie)
  // mapa zawsze śledzi pozycję; po przesunięciu palcem wraca do śledzenia po 15 s
  let ft = 0;
  map.on('dragstart', () => { follow = false; clearTimeout(ft); ft = setTimeout(() => { follow = true; if (M.pos) map.panTo([M.pos.lat, M.pos.lon]); }, 15000); });
  map.on('moveend zoomend', () => scheduleHex());
  map.createPane('me').style.zIndex = 650; // kropka GPS zawsze nad kratkami
  map.createPane('rpt').style.zIndex = 640; // repeatery nad kratkami, pod kropką GPS
  // przyciski warstw jako ikony (jak w Mapperze SF6): kratki pomiarów i repeatery
  const iconBtn = (title, svg, key, layer) => L.Control.extend({ options: { position: 'topright' }, onAdd: () => {
    const b = L.DomUtil.create('button', 'map-ico'); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.innerHTML = svg;
    const upd = () => { const on = store.get(key, true); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); if (!layer) { scheduleHex(); return; } if (on) map.addLayer(layer); else map.removeLayer(layer); };
    L.DomEvent.on(b, 'click', (e) => { L.DomEvent.stop(e); store.set(key, !store.get(key, true)); upd(); });
    setTimeout(upd); return b; } });
  rptLayer = L.layerGroup();
  map.addControl(new (iconBtn('Kratki pomiarów', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5l4 2.3v4.6l-4 2.3-4-2.3V5.8zM17 9.3l4 2.3v4.6l-4 2.3-4-2.3v-4.6zM7 13.5l4 2.3v4.6l-4 2.3-4-2.3v-4.6z"/></svg>', 'mapHex', null))()); // wyłączone = tylko kratki z pingów bieżącej sesji
  map.addControl(new (iconBtn('Repeatery', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 9v12M8.5 21h7M8 6.5a5 5 0 0 0 0 7M16 6.5a5 5 0 0 1 0 7M5 4a9 9 0 0 0 0 12M19 4a9 9 0 0 1 0 12"/><circle cx="12" cy="10" r="1.5"/></svg>', 'mapRpt', rptLayer))());
  map.on('zoomend', () => drawRpt());
}

export function renderMapper() {
  ensureMap();
  if (!configured) { configured = true; loadConfig(); }
  if (R.connected && !M.token && !M.acctErr) ensureAccount();
  setTimeout(() => { if (map) { map.invalidateSize(); scheduleHex(); } }, 50);
  loadPoints();
  drawRpt();
  previewGps(true);
  draw();
}

/* panel „Ostatnie pingi” nad mapą (zawsze; zwijany): stan i odliczanie, a pod spodem ostatnie pingi z repeaterami */
const km = (a, b) => (b ? fmtDist(distBearing(a, b).dist) : '—');
function pingRows(pg, pendingHits) {
  const hits = pendingHits || pg.hits;
  if (!hits.length) return `<div class="lp-miss">${pendingHits ? 'czekam na odpowiedzi…' : 'brak odpowiedzi'}</div>`;
  return hits.map((h) => `<div class="lp-row"><i style="background:${snrColor(h.dn)}"></i><span class="lp-n"><b>${esc(repName(h.id))}</b><small>${h.id.slice(0, 4).toUpperCase()} ${h.id.slice(4, 8).toUpperCase()}</small></span>
    <span class="lp-snr" style="background:${snrColor(h.dn)}">${h.dn > 0 ? '+' : ''}${nf(h.dn, 1)}</span><span class="lp-d"><b>${km(pg.pos, repPos(h.id))}</b><small>u rpt ${h.up > 0 ? '+' : ''}${nf(h.up, 1)}</small></span></div>`).join('');
}
/* środek mapy z uwzględnieniem panelu „Ostatnie pingi” — pozycja w środku widocznej części mapy */
function centerOn(ll, animate = false) {
  if (!map) return;
  const bar = $('mpBar'), h = bar ? bar.offsetTop + bar.offsetHeight : 0;
  const target = map.unproject(map.project(ll).subtract([0, h / 2]));
  map.panTo(target, { animate });
}
function drawBar() {
  const el = $('mpBar'); if (!el) return;
  const open = store.get('lpOpen', true), live = pending();
  const left = M.running && !M.paused ? Math.max(0, Math.ceil((M.nextAt - Date.now()) / 1000)) : null;
  const dot = !M.running ? '#8A9399' : M.paused ? '#F2C27A' : '#6FD3A4';
  const spd = M.speed != null && M.running ? ` · ${Math.round(M.speed)} km/h` : '';
  const state = (!M.running ? 'mapowanie wyłączone' : M.paused ? 'pauza — czekam na ruch' : live ? 'ping w toku…' : `następny za ${left} s`) + spd;
  const hdr = `<button class="lp-h" id="lpToggle" aria-expanded="${open}"><i style="background:${dot}"></i><b>Ostatnie pingi</b><span>${state}</span><span class="lp-ch">${open ? '▴' : '▾'}</span></button>`;
  const tm = (ts) => new Date(ts).toLocaleTimeString('pl-PL');
  const items = [];
  if (live) items.push({ at: Date.now(), n: M.stats.sent, pos: M.pos, hits: live, pend: true });
  for (const h of M.history) items.push(h);
  const list = open ? items.slice(0, 6).map((pg) => `<div class="lp-g"><span>${tm(pg.at)} · ping ${pg.n || '—'} · ${pg.hits.length} RPT</span></div>${pingRows(pg, pg.pend ? pg.hits : null)}`).join('')
    : (items[0] ? `<div class="lp-one">${items[0].hits.length ? items[0].hits.slice(0, 3).map((h) => `<div class="lp-mini"><i style="background:${snrColor(h.dn)}"></i><span>${esc(repName(h.id))}</span><b style="color:${snrColor(h.dn)}">${h.dn > 0 ? '+' : ''}${nf(h.dn, 1)}</b><small>${km(items[0].pos, repPos(h.id))}</small></div>`).join('') + (items[0].hits.length > 3 ? `<div class="lp-more">+ ${items[0].hits.length - 3} więcej</div>` : '') : '<span style="color:#F09A7A">ostatni ping: brak odpowiedzi</span>'}</div>` : '');
  el.innerHTML = hdr + (open ? `<div class="lp-list">${list || '<div class="lp-miss">Jeszcze nie było pingów w tej sesji.</div>'}</div>` : list);
}
document.addEventListener('click', (e) => { if (e.target.closest('#lpToggle')) { store.set('lpOpen', !store.get('lpOpen', true)); drawBar(); if (follow && M.pos) setTimeout(() => centerOn([M.pos.lat, M.pos.lon], true), 30); } });

function draw() {
  drawBar();
  const issue = R.connected ? presetIssue() : 'Połącz radio, żeby mapować.';
  $('mpWarn').hidden = !(issue || M.gpsErr);
  $('mpWarn').textContent = M.gpsErr ? 'GPS: ' + M.gpsErr : issue || '';
  $('mpState').innerHTML = M.running ? (M.paused ? '<span style="color:var(--mid)">● pauza — czekam na ruch</span>' : '<span style="color:var(--good)">● aktywny</span>') : '<span style="color:var(--muted)">○ zatrzymany</span>';
  const next = M.running && !M.paused ? Math.max(0, Math.ceil((M.nextAt - Date.now()) / 1000)) + ' s' : '—';
  const st = [['Pingi', M.stats.sent], ['Trafione', M.stats.hit], ['Brak', M.stats.miss], ['Następny', next]];
  $('mpStats').innerHTML = st.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  const live = pending();
  const hits = live || (M.last ? M.last.hits : null);
  $('mpLast').hidden = true; // wynik pingu jest na belce nad mapą
  const srv = M.srv.state === 'err' ? `<span style="color:var(--bad)">serwer: ${esc(M.srv.msg)}</span>` : M.srv.msg ? esc(M.srv.msg) : 'serwer OK';
  const acct = M.token ? `konto: ${esc(M.nick)}${M.role === 'admin' ? ' (admin)' : ''}` : M.acctErr ? `<span style="color:var(--bad)">konto: ${esc(M.acctErr)}</span>` : 'konto: logowanie…';
  $('mpLine').innerHTML = `${M.running && M.note ? `<b style="color:var(--mid)">${esc(M.note)}</b> · ` : ''}${acct} · ${M.queue.length ? `w kolejce ${M.queue.length} · ` : ''}${srv} · interwał ${M.interval === 20 ? `20 s wg prędkości (teraz ${effInterval()} s${M.speed != null ? ` przy ${Math.round(M.speed)} km/h` : ''})` : M.interval + ' s'}${mapCfg().autoPause ? ' · pauza po 4 pingach bez ruchu' : ''}`;
  $('mpInt').value = String(M.interval);
  $('mpGps').value = gpsSource();
  const btn = $('mpStart');
  btn.disabled = !M.running && (!!issue || !R.connected);
  btn.classList.toggle('armed', !!M.stopArmed);
  btn.textContent = !M.running ? 'Start' : M.stopArmed ? 'Dotknij ponownie, by zatrzymać' : 'Zatrzymaj';
  // moja pozycja
  if (map && M.pos) {
    const ll = [M.pos.lat, M.pos.lon];
    if (!me) { me = L.circleMarker(ll, { pane: 'me', radius: 8, color: '#F0F3F1', weight: 3, fillColor: '#6CB6FF', fillOpacity: 1, interactive: false }).addTo(map); map.setView(ll, Math.max(map.getZoom(), 14)); }
    else me.setLatLng(ll);
    if (follow) centerOn(ll);
  }
}

let drawn = 0;
function drawPoints() { scheduleHex(); }
mapper.on('ping', (last) => {
  if (!map) return;
  lines.clearLayers();
  for (const h of last.hits) {
    const r = repPos(h.id);
    if (r) L.polyline([[last.pos.lat, last.pos.lon], [r.lat, r.lon]], { color: '#E6EEF0', weight: 1.8, opacity: 0.85, dashArray: '6 6' }).bindTooltip(`${repName(h.id)} · ${fmtDist(distBearing(last.pos, r).dist)}`).addTo(lines);
  }
  drawPoints();
});
let wasRunning = false;
mapper.on('change', () => {
  if (M.running !== wasRunning) { wasRunning = M.running; store.set('mapHex', !M.running); syncHexBtn(); scheduleHex(); }
  if (current() === 'mapper') draw();
});
function syncHexBtn() { const b = document.querySelector('#mapMap .map-ico'); if (b) { const on = store.get('mapHex', true); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } }
setInterval(() => { if (current() === 'mapper' && M.running) draw(); }, 1000);

$('mpStart').addEventListener('click', async () => {
  if (M.running) { stopTap(); draw(); return; }
  try { follow = true; await start(); toast('Mapowanie włączone — ekran nie zgaśnie'); }
  catch (e) { toast(e.message); }
  draw();
});
