/* MeshSpeed — ekran Mapper SF6 (etap 4). */
import { R } from './radio.js';
import { mapper, M, mapCfg, INTERVALS, effInterval, presetIssue, start, stopTap, setInterval_, loadConfig, ensureAccount, repName, repPos, pending, API, gpsSource, setGpsSource, previewGps, keepScreen } from './mapper.js';
import { addLocate } from './maploc.js';
import { renderLogView } from './ui-mapcfg.js';
import { $, esc, nf, fmtDist, distBearing, store } from './util.js';
import { darkTiles } from './util.js';

let toast = alert, current = () => '', go = () => {};
export function initMapperUi(o) { ({ toast, current } = o); if (o.go) go = o.go; }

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
  L.control.zoom({ position: 'topright', zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(map);
  rptLayer = L.layerGroup();
  map.addControl(new (iconBtn('Kratki pomiarów', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5l4 2.3v4.6l-4 2.3-4-2.3V5.8zM17 9.3l4 2.3v4.6l-4 2.3-4-2.3v-4.6zM7 13.5l4 2.3v4.6l-4 2.3-4-2.3v-4.6z"/></svg>', 'mapHex', null))()); // wyłączone = tylko kratki z pingów bieżącej sesji
  map.addControl(new (iconBtn('Repeatery', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 9v12M8.5 21h7M8 6.5a5 5 0 0 0 0 7M16 6.5a5 5 0 0 1 0 7M5 4a9 9 0 0 0 0 12M19 4a9 9 0 0 1 0 12"/><circle cx="12" cy="10" r="1.5"/></svg>', 'mapRpt', rptLayer))());
  const loc = addLocate(L, map, toast); loc.setPosition('topright');
  // licznik sesji: zielony = pingi z odpowiedzią, czerwony = bez
  const Cnt = L.Control.extend({ options: { position: 'topright' }, onAdd: () => { const d = L.DomUtil.create('div', 'mp-cnt'); d.id = 'mpCnt'; d.setAttribute('aria-label', 'Pingi tej sesji: z odpowiedzią i bez'); d.innerHTML = '<b class="g">0</b><b class="r">0</b>'; return d; } });
  map.addControl(new Cnt());
  const Live = L.Control.extend({ options: { position: 'topright' }, onAdd: () => {
    const b = L.DomUtil.create('button', 'map-ico live-btn'); b.type = 'button'; b.id = 'mpLiveBtn'; b.title = 'Okno LIVE'; b.setAttribute('aria-label', 'Okno LIVE');
    b.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h4l2-6 4 12 2-6h6"/></svg>';
    L.DomEvent.on(b, 'click', (e) => { L.DomEvent.stop(e); setLive(liveState() === 'off' ? 'min' : 'off'); });
    return b; } });
  map.addControl(new Live());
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

/* ---------- okno LIVE: 3 stany — open (lista), min (belka), off (zostaje tylko przycisk) ---------- */
const km = (a, b) => (b ? fmtDist(distBearing(a, b).dist) : 'brak pozycji');
const liveState = () => store.get('mapLive', 'min');
const ink = (hex) => { const [r, g, b] = h2rgb(hex); return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#0b1f2b' : '#fff'; };
const sgn = (v) => `${v > 0 ? '+' : ''}${nf(v, 1)}`.replace('-', '−');
const tm = (ts) => new Date(ts).toLocaleTimeString('pl-PL');
function setLive(st) {
  store.set('mapLive', st); draw();
  if (follow && M.pos) setTimeout(() => centerOn([M.pos.lat, M.pos.lon], true), 40); // mapa wraca na środek widocznej części
}
const liveRow = (pg, h, big) => { const c = snrColor(h.dn); return `<div class="lv-row${big ? ' big' : ''}"><i style="background:${c}"></i><span class="lv-n"><b>${esc(repName(h.id))}</b>${big ? `<small>${h.id.slice(0, 4).toUpperCase()} ${h.id.slice(4, 8).toUpperCase()}</small>` : ''}</span><span class="lv-snr" style="background:${c};color:${ink(c)}">${sgn(h.dn)}</span><span class="lv-d"><b>${km(pg.pos, repPos(h.id))}</b>${big ? `<small>u rpt ${sgn(h.up)}</small>` : ''}</span></div>`; };
function drawLive() {
  const el = $('mpLive'), btn = $('mpLiveBtn'); if (!el) return;
  const st = liveState(), live = pending();
  const items = [];
  if (live && live.length) items.push({ at: Date.now(), n: M.stats.sent, pos: M.pos, hits: live.slice().sort((a, b) => b.dn - a.dn) });
  for (const h of M.history) if (h.hits.length) items.push(h);          // tylko pingi z odpowiedzią — puste nie wypychają starszych
  const show = st !== 'off' && (M.running || M.history.length > 0);
  if (btn) btn.classList.toggle('on', st !== 'off');
  el.hidden = !show;
  if (!show) return;
  const last = M.history[0], newest = items[0];
  const missNow = last && !last.hits.length && !(live && live.length);
  const sub = st === 'open' ? 'ostatnie pingi' : missNow ? '<span class="lv-miss">nowy: brak odp.</span>' : newest ? `ping ${newest.n || '—'} · ${tm(newest.at).slice(0, 5)} · ${newest.hits.length} RPT` : M.running ? 'czekam na pierwszy ping' : 'brak pingów';
  const head = `<div class="lv-h"><i class="lv-dot${M.running ? ' on' : ''}"></i><b>LIVE</b><span class="lv-sub">${sub}</span><span class="lv-ch" aria-hidden="true">${st === 'open' ? '⌃' : '⌄'}</span><button class="lv-x" id="mpLiveX" aria-label="Zamknij okno LIVE">✕</button></div>`;
  let body = '';
  if (st === 'min') body = newest ? `<div class="lv-min${missNow ? ' dim' : ''}">${newest.hits.slice(0, 2).map((h) => liveRow(newest, h, false)).join('')}</div>` : '';
  else {
    const keep = el.querySelector('.lv-list'), top = keep ? keep.scrollTop : 0;
    body = `<div class="lv-list">${items.slice(0, 10).map((pg, i) => `<div class="lv-g${i === 0 ? ' new' : ' old'}"><div class="lv-gh"><span>${tm(pg.at)} · ping ${pg.n || '—'} · ${pg.hits.length} RPT</span><i></i></div>${pg.hits.map((h) => liveRow(pg, h, true)).join('')}</div>`).join('') || '<div class="lv-empty">Jeszcze nie było pingów z odpowiedzią.</div>'}</div>`;
    setTimeout(() => { const l = el.querySelector('.lv-list'); if (l) l.scrollTop = top; });   // przewinięta lista nie skacze przy odświeżeniu
  }
  el.innerHTML = head + body;
  el.dataset.state = st;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#mpLiveX')) { e.stopPropagation(); return setLive('off'); }
  if (e.target.closest('#mpLive')) setLive(liveState() === 'open' ? 'min' : 'open');   // dotknięcie okna zwija / rozwija
});

/* środek mapy = środek części widocznej między oknem LIVE a paskiem mapowania */
function centerOn(ll, animate = false) {
  if (!map) return;
  const lv = $('mpLive'), bar = $('mpBarB');
  const top = lv && !lv.hidden ? lv.offsetTop + lv.offsetHeight : 0, bottom = bar ? bar.offsetHeight + 8 : 0;
  const target = map.unproject(map.project(ll).subtract([0, (top - bottom) / 2]));
  map.panTo(target, { animate });
}

/* ---------- pasek mapowania (na dole mapy) ---------- */
function dial(sec, big) {
  const s = big ? 120 : 50, w = big ? 9 : 5, r = s / 2 - w, c = 2 * Math.PI * r;
  const iv = effInterval() * 1000, left = M.running && !M.paused ? Math.max(0, M.nextAt - Date.now()) : 0, k = M.running && !M.paused ? 1 - Math.min(1, left / iv) : 0;
  return `<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" aria-hidden="true"><circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="${w}"/><circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="var(--accent)" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${(c * k).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${s / 2} ${s / 2})"/></svg><span>${sec}${big ? `<small>${M.running && !M.paused ? 'do pingu' : ''}</small>` : ''}</span>`;
}
function dots() {
  const p = M.pos, age = p ? Date.now() - p.ts : 1e12, c = mapCfg();
  const gps = M.gpsErr ? 'bad' : !p ? '' : age > 120000 || p.acc > c.maxAcc ? 'warn' : 'ok';
  const srv = M.srv.state === 'err' ? 'bad' : M.queue.length ? 'warn' : M.token ? 'ok' : '';
  const scr = M.running ? (keepScreen() ? 'ok' : 'warn') : '';
  return [['BT', R.connected ? 'ok' : 'bad', R.connected ? 'radio połączone' : 'radio rozłączone'], ['GPS', gps, M.gpsErr || (p ? `±${Math.round(p.acc || 0)} m` : 'brak odczytu')], ['Ekran', scr, M.running ? (keepScreen() ? 'nie zgaśnie' : 'może zgasnąć (mapowanie działa dalej na Androidzie)') : ''], ['Serwer', srv, M.srv.state === 'err' ? M.srv.msg : M.queue.length ? `w kolejce ${M.queue.length}` : '']]
    .map(([t, k, tip]) => `<span title="${esc(tip)}"><i class="d-${k}"></i>${t}</span>`).join('');
}
let view = 'map';
function setView(v) {
  view = v;
  for (const b of $('mpSeg').children) { b.classList.toggle('on', b.dataset.mv === v); b.setAttribute('aria-selected', String(b.dataset.mv === v)); }
  $('mpvMap').hidden = v !== 'map'; $('mpvLog').hidden = v !== 'log'; $('mpvStat').hidden = v !== 'stat';
  if (v === 'map') setTimeout(() => { if (map) { map.invalidateSize(); scheduleHex(); } }, 40);
  if (v === 'log') renderLogView();
  draw();
}
$('mpSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-mv]'); if (b) setView(b.dataset.mv); });

function draw() {
  const issue = R.connected ? presetIssue() : 'Połącz radio, żeby mapować.';
  const left = M.running && !M.paused ? Math.max(0, Math.ceil((M.nextAt - Date.now()) / 1000)) : null;
  const secTxt = !M.running ? '—' : M.paused ? 'pauza' : String(left);
  const stateTxt = !M.running ? (M.stopReason && M.stats.sent ? `zatrzymany (${esc(M.stopReason)})` : 'mapowanie wyłączone')
    : M.note ? `<b class="warn">${esc(M.note)}</b>` : M.paused ? '<b class="warn">Pauza — czekam na ruch</b>'
      : `<b>ping co ${effInterval()} s${M.interval === 20 ? ' (auto)' : ''}</b>${M.speed != null ? ` · ${Math.round(M.speed)} km/h` : ''}`;
  const sub = M.running ? `${M.stats.hit} z odpowiedzią · ${M.stats.miss} bez${M.queue.length ? ` · w kolejce ${M.queue.length}` : ''}` : (issue || '');
  if (view === 'map') {
    $('mpDots').innerHTML = dots();
    $('mpWarn').hidden = !(M.gpsErr || (issue && R.connected));
    $('mpWarn').textContent = M.gpsErr ? 'GPS: ' + M.gpsErr : issue || '';
    $('mpDial').innerHTML = dial(secTxt, false);
    $('mpState').innerHTML = `${stateTxt}<small>${esc(sub)}</small>`;
    const btn = $('mpStart');
    btn.dataset.act = !R.connected && !M.running ? 'connect' : M.running ? 'stop' : 'start';
    btn.disabled = btn.dataset.act === 'start' && !!issue;
    btn.classList.toggle('armed', !!M.stopArmed); btn.classList.toggle('stop', M.running);
    btn.textContent = btn.dataset.act === 'connect' ? 'Połącz' : !M.running ? 'Start' : M.stopArmed ? 'Na pewno?' : 'STOP';
    // dwa ostatnie odczyty na pasku — tylko gdy okno LIVE jest wyłączone
    const lastHit = M.history.find((h) => h.hits.length);
    $('mpLast').hidden = !(liveState() === 'off' && lastHit);
    if (!$('mpLast').hidden) $('mpLast').innerHTML = lastHit.hits.slice(0, 2).map((h) => liveRow(lastHit, h, false)).join('');
    const cnt = $('mpCnt'); if (cnt) cnt.innerHTML = `<b class="g">${M.stats.hit}</b><b class="r">${M.stats.miss}</b>`;
    drawLive();
    if (map && M.pos) {
      const ll = [M.pos.lat, M.pos.lon];
      if (!me) { me = L.circleMarker(ll, { pane: 'me', radius: 8, color: '#F0F3F1', weight: 3, fillColor: '#6CB6FF', fillOpacity: 1, interactive: false }).addTo(map); map.setView(ll, Math.max(map.getZoom(), 14)); }
      else me.setLatLng(ll);
      if (follow) centerOn(ll);
    }
  }
  if (view === 'log') {
    $('mpDialBig').innerHTML = dial(secTxt, true);
    $('mpStats').innerHTML = [['Wysłane pingi', M.stats.sent], ['Z odpowiedzią', M.stats.hit], ['Zapisane online', M.stats.saved], ['W kolejce', M.queue.length]].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    const live = pending(), lp = live && live.length ? { pos: M.pos, hits: live } : M.history[0];
    $('mpLastBig').innerHTML = !lp ? '<p class="empty">Jeszcze nie było pingów w tej sesji.</p>' : lp.hits.length ? lp.hits.map((h) => liveRow(lp, h, true).replace('</small></span><span class="lv-snr"', ` · RSSI ${String(h.rssi).replace('-', '−')} dBm</small></span><span class="lv-snr"`)).join('') : '<p class="lv-miss" style="margin:0">Brak odpowiedzi w ostatnim pingu.</p>';
    const srv = M.srv.state === 'err' ? `<span style="color:var(--bad)">serwer: ${esc(M.srv.msg)}</span>` : M.srv.msg ? esc(M.srv.msg) : 'serwer OK';
    const acct = M.token ? `konto: ${esc(M.nick)}${M.role === 'admin' ? ' (admin)' : ''}` : M.acctErr ? `<span style="color:var(--bad)">konto: ${esc(M.acctErr)}</span>` : 'konto: logowanie…';
    $('mpLine').innerHTML = `${M.running && M.note ? `<b style="color:var(--mid)">${esc(M.note)}</b> · ` : ''}${stateTxt} · ${acct} · ${srv}${mapCfg().autoPause ? ' · pauza po 4 pingach bez ruchu' : ''}`;
  }
  if (view === 'stat') {
    const dur = M.runStart ? Math.round((Date.now() - M.runStart) / 60000) : 0;
    $('mpSess').innerHTML = [['Ta sesja', M.stats.sent ? `${M.stats.sent} pingów · ${M.stats.hit} z odpowiedzią` : 'brak pingów'], ['Czas mapowania', M.running ? `${dur} min` : '—'], ['Zapisane na serwerze', String(M.stats.saved)]].map(([k, v]) => `<div class="r"><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`).join('');
  }
  $('mpInt').value = String(M.interval); $('mpGps').value = gpsSource();
}

function drawPoints() { scheduleHex(); }
mapper.on('ping', (last) => {
  if (!map) return;
  lines.clearLayers();
  for (const h of last.hits) {
    const r = repPos(h.id);
    if (r) L.polyline([[last.pos.lat, last.pos.lon], [r.lat, r.lon]], { color: snrColor(h.dn), weight: 2.5, opacity: 0.9 }).bindTooltip(`${repName(h.id)} · ${fmtDist(distBearing(last.pos, r).dist)}`).addTo(lines);
  }
  // pierścień rozchodzący się z pozycji pingu
  try { const ring = L.circle([last.pos.lat, last.pos.lon], { radius: 20, color: '#6CB6FF', weight: 2, fill: false, opacity: 0.8, interactive: false }).addTo(lines); let k = 0; const t = setInterval(() => { k++; ring.setRadius(20 + k * 40); ring.setStyle({ opacity: Math.max(0, 0.8 - k * 0.1) }); if (k >= 8) { clearInterval(t); lines.removeLayer(ring); } }, 90); } catch { /* mapa schowana */ }
  drawPoints();
});
let wasRunning = false;
mapper.on('change', () => {
  if (M.running !== wasRunning) {
    wasRunning = M.running; store.set('mapHex', !M.running); syncHexBtn(); scheduleHex();
    if (M.running) { store.set('mapLive', 'min'); if (follow && M.pos) setTimeout(() => centerOn([M.pos.lat, M.pos.lon], true), 60); }  // każdy start otwiera belkę LIVE
  }
  if (current() === 'mapper') draw();
});
function syncHexBtn() { const b = document.querySelector('#mapMap .map-ico'); if (b) { const on = store.get('mapHex', true); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } }
setInterval(() => { if (current() === 'mapper' && M.running) draw(); }, 1000);

$('mpStart').addEventListener('click', async () => {
  if ($('mpStart').dataset.act === 'connect') return go('polaczenia');
  if (M.running) { stopTap(); draw(); return; }
  try { follow = true; await start(); toast(keepScreen() ? 'Mapowanie włączone — ekran nie zgaśnie' : 'Mapowanie włączone'); }
  catch (e) { toast(e.message); }
  draw();
});
