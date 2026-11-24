/* MeshSpeed — ekran Mapper SF6: mapa pomiarów (kratki, warstwy, legenda, karty kratki i repeatera), okno LIVE, pasek mapowania. */
import { R } from './radio.js';
import { mapper, M, mapCfg, INTERVALS, effInterval, presetIssue, start, stopTap, setInterval_, loadConfig, ensureAccount, repName, repPos, pending, isCar, myPos, gpsSource, setGpsSource, previewGps, keepScreen } from './mapper.js';
import { addLocate } from './maploc.js';
import { renderLogView } from './ui-mapcfg.js';
import { losPreset } from './ui-los.js';
import { zasiegPreset } from './ui-lostools.js';
import { P, D, mapData, viewCfg, setViewCfg, setLayer, LAYER_DEFS, PROFS, PERIODS, STOPS, MISS_COLOR, h2rgb, colorAt, colorFor, metric, hexSize, hexKey, hexCenter, hexRing, filtered, pointsFor, sessionRows, userNick, heardIds, convexHull, areaKm2, distM, covHeatCells, loadPoints, SF8, loadSf8 } from './mapdata.js';
import { $, esc, nf, fmtDist, distBearing, store } from './util.js';
import { darkTiles } from './util.js';

let toast = alert, current = () => '', go = () => {};
export function initMapperUi(o) { ({ toast, current } = o); if (o.go) go = o.go; }

$('mpInt').innerHTML = INTERVALS.map((s) => `<option value="${s}">co ${s} s</option>`).join('');
$('mpInt').addEventListener('change', () => setInterval_(+$('mpInt').value));
$('mpGps').addEventListener('change', () => setGpsSource($('mpGps').value));
export function leaveMapper() { previewGps(false); }

let map = null, me = null, lines = null, configured = false, follow = true, tiles = null, canvas = null, rptSvg = null, meSvg = null;
let hexLayer = null, rptLayer = null, linkLayer = null, covLayer = null, heatLayer = null, sf8Layer = null;
const snrColor = (v) => colorFor(v, 'snr'); // okno LIVE i linie pingu: zawsze SNR odbioru
const CELLS = new Map();
let sess = null; // podgląd na mapie: „Twoje pomiary” albo jedna sesja ({ pts, label, track })
let statHooks = { render: () => {}, openRstat: () => {} };
export function setStatHooks(h) { statHooks = h; }
const sel = { cell: null, rep: null, linksOn: true }; // otwarta karta: kratka („q:r@rozmiar”) albo repeater (id)
const ll = (r) => (r && r.lat != null && (Math.abs(r.lat) > 1e-4 || Math.abs(r.lon) > 1e-4) ? [r.lat, r.lon] : null);
const rpos = (id) => ll(repPos(id));
const short = (id) => `${id.slice(0, 4)} ${id.slice(4, 8)}`.toUpperCase();
const sgnU = (v, m) => `${v > 0 ? '+' : ''}${nf(v, m === 'rssi' ? 0 : 1)}`.replace('-', '−');
const plPing = (n) => (n === 1 ? 'ping' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'pingi' : 'pingów');
const ago = (ts) => { const s = Date.now() / 1000 - ts; return s < 90 ? 'przed chwilą' : s < 3600 ? `${Math.round(s / 60)} min temu` : s < 86400 ? `${Math.round(s / 3600)} godz. temu` : new Date(ts * 1000).toLocaleDateString('pl-PL'); };
const linkColor = () => (viewCfg().basemap === 'dark' ? '#38bdf8' : '#0284c7');

/* ---------- pomiary jako kratki sześciokątne: kolor = najlepszy sygnał w kratce, szara = same braki odpowiedzi ---------- */
let hexT = 0;
const scheduleHex = () => { clearTimeout(hexT); hexT = setTimeout(drawAll, 120); };
function rowsNow() {
  if (sess) return sess.pts;
  const c = viewCfg(), srv = c.layers.data;
  const own = sessionRows(srv).filter((p) => !c.rep || p[P.RPT] === c.rep);
  return srv ? filtered().concat(own) : own; // warstwa pomiarów wyłączona = zostają tylko pingi bieżącej sesji
}
function drawAll() {
  if (!map || current() !== 'mapper') return;
  const c = viewCfg(), m = metric(), z = map.getZoom(), rows = rowsNow();
  D.zoom = z;
  hexLayer.clearLayers(); covLayer.clearLayers(); CELLS.clear();
  const sz = hexSize(z), view = map.getBounds().pad(0.2);
  const px = sz / (156543 * Math.cos(map.getCenter().lat * Math.PI / 180) / 2 ** z), edge = px >= 3; // obwódka zawsze, gdy kratkę da się rozróżnić (także przy suwaku na „gęste”); cieńsza dla małych kratek
  const ew = px >= 7 ? 0.6 : px >= 4.5 ? 0.5 : 0.35;
  for (const p of rows) {
    if (!view.contains([p[P.LAT], p[P.LON]])) continue;
    const miss = p[P.RPT] === null, hit = !miss && p[m.key] != null;
    if (!hit && !(miss && c.showMiss)) continue;
    const [q, r] = hexKey(p[P.LAT], p[P.LON], sz), k = q + ':' + r;
    let cell = CELLS.get(k); if (!cell) CELLS.set(k, cell = { k, q, r, sz, pts: [], best: null, hits: 0, miss: 0 });
    cell.pts.push(p);
    if (hit) { cell.hits++; if (cell.best === null || p[m.key] > cell.best) cell.best = p[m.key]; } else cell.miss++;
  }
  if (!sel.rep) { // karta repeatera pokazuje tylko jego punkty i linie
    for (const cell of [...CELLS.values()].sort((a, b) => (a.best ?? -1e9) - (b.best ?? -1e9))) { // mocniejsze na wierzchu
      const isSel = sel.cell === cell.k + '@' + sz, dim = sel.cell && !isSel && sel.linksOn;
      const style = cell.best === null
        ? { renderer: canvas, stroke: isSel, color: '#fff', weight: 2.5, fillColor: MISS_COLOR, fillOpacity: dim ? 0.14 : edge ? 0.3 : 0.45 }
        : { renderer: canvas, stroke: isSel || edge, color: '#fff', weight: isSel ? 2.5 : ew, opacity: isSel ? 1 : dim ? 0.25 : 0.7, fillColor: colorFor(cell.best), fillOpacity: dim ? 0.22 : cell.hits > 1 ? 0.8 : 0.6 };
      L.polygon(hexRing(cell.q, cell.r, sz), style).on('click', (e) => { L.DomEvent.stopPropagation(e); openCell(cell); }).addTo(hexLayer);
    }
    if (c.rep && c.layers.links) { const cov = coverageOf(c.rep); if (cov) cov.layer.addTo(covLayer); }
  }
  if (sess && sess.track) drawTrack(sess.pts);
  drawHeat(rows);
  drawLegend(rows.length);
}

/* trasa przejazdu w podglądzie sesji: linia przerywana, przerwana przy lukach > 2 min lub > 3 km */
function drawTrack(rows) {
  const pts = rows.slice().sort((a, b) => a[P.TS] - b[P.TS]), segs = []; let seg = [], prev = null;
  for (const p of pts) {
    if (prev && (p[P.TS] - prev[P.TS] > 120 || distM([prev[P.LAT], prev[P.LON]], [p[P.LAT], p[P.LON]]) > 3000)) { if (seg.length > 1) segs.push(seg); seg = []; }
    if (!prev || p[P.LAT] !== prev[P.LAT] || p[P.LON] !== prev[P.LON]) seg.push([p[P.LAT], p[P.LON]]);
    prev = p;
  }
  if (seg.length > 1) segs.push(seg);
  if (segs.length) L.polyline(segs, { renderer: canvas, color: '#a78bfa', weight: 2.5, opacity: 0.85, dashArray: '2 6', interactive: false }).addTo(hexLayer);
}
/* wejścia ze Statystyk: podgląd pomiarów / sesji, repeater na mapie, najdalszy punkt */
export function showOnMap(pts, label, track) {
  sess = { pts, label, track }; closeCard(); setView('map');
  setTimeout(() => { const b = L.latLngBounds(pts.map((p) => [p[P.LAT], p[P.LON]])); follow = false; if (b.isValid()) fitVisible(b.pad(0.12), 16); scheduleHex(); }, 200);
}
export function focusRep(id, at) {
  setView('map');
  setTimeout(() => {
    follow = false;
    if (at) return map.setView(at, Math.max(map.getZoom(), 15));
    const rp = rpos(id); if (!rp) return toast('Ten repeater nie ma znanej pozycji');
    if (viewCfg().rep && viewCfg().rep !== id) setViewCfg({ rep: '' });
    map.setView(rp, Math.max(map.getZoom(), 10)); setTimeout(() => openRep(id), 300);
  }, 200);
}
export function farthestOnMap(id) { setView('map'); setTimeout(() => { follow = false; if (viewCfg().rep && viewCfg().rep !== id) setViewCfg({ rep: '' }); showFarthest(id); }, 250); }
/* obrys zasięgu repeatera z pomiarów: otoczka wypukła bez 5% najdalszych punktów (odsiewa błędy GPS); za mało punktów → koło */
function coverageOf(id) {
  const rp = rpos(id), pts = pointsFor(id);
  if (!rp || !pts.length) return null;
  const ds = pts.map((q) => distM(rp, [q[P.LAT], q[P.LON]]));
  let keep = pts.map((q, i) => [q, ds[i]]);
  if (keep.length >= 20) { const sorted = ds.slice().sort((x, y) => x - y), lim = sorted[Math.floor(sorted.length * 0.95) - 1]; keep = keep.filter(([, d]) => d <= lim); }
  const uniq = new Map();
  for (const [q] of keep) uniq.set(q[P.LON].toFixed(5) + ',' + q[P.LAT].toFixed(5), [q[P.LON], q[P.LAT]]);
  uniq.set(rp[1].toFixed(5) + ',' + rp[0].toFixed(5), [rp[1], rp[0]]);
  const style = { renderer: canvas, color: '#a78bfa', weight: 3, opacity: 0.95, dashArray: '9 6', fillColor: '#a78bfa', fillOpacity: 0.14, interactive: false };
  const hull = convexHull([...uniq.values()]);
  if (hull.length >= 3) { const pl = hull.map(([lo, la]) => [la, lo]), km2 = areaKm2(pl); if (km2 > 0.001) return { layer: L.polygon(pl, style), km2 }; }
  const r = Math.max(100, ...ds);
  return { layer: L.circle(rp, { ...style, radius: r }), km2: Math.PI * (r / 1000) ** 2 };
}

/* mapa cieplna zasięgu: gładkie pole z median kratek (jądro Gaussa ok. 1,6 kratki), liczone w obniżonej rozdzielczości */
function drawHeat(rows) {
  heatLayer.clearLayers();
  if (!viewCfg().layers.covheat || !map.getSize().x) return;
  const z = map.getZoom(), cellM = z >= 15 ? 100 : z >= 12 ? 200 : 400, b = map.getBounds(), size = map.getSize();
  const cells = covHeatCells(rows, b, cellM, metric());
  if (!cells.length) return;
  const F = 3, W = Math.ceil(size.x / F), H = Math.ceil(size.y / F);
  const sw = new Float32Array(W * H), sv = new Float32Array(W * H), sc = new Float32Array(W * H), sm = new Float32Array(W * H);
  const p0 = map.latLngToContainerPoint([cells[0].la1, cells[0].lo1]), p1 = map.latLngToContainerPoint([cells[0].la2, cells[0].lo2]);
  const cellG = Math.max(0.6, Math.abs(p1.x - p0.x) / F), sig = Math.max(0.9, cellG * 0.75), s2 = 2 * sig * sig, R0 = Math.ceil(sig * 2.2);
  for (const c of cells) {
    const q = map.latLngToContainerPoint([(c.la1 + c.la2) / 2, (c.lo1 + c.lo2) / 2]), cx = q.x / F, cy = q.y / F;
    if (cx < -R0 || cy < -R0 || cx > W + R0 || cy > H + R0) continue;
    for (let y = Math.max(0, Math.floor(cy - R0)); y <= Math.min(H - 1, Math.ceil(cy + R0)); y++) for (let x = Math.max(0, Math.floor(cx - R0)); x <= Math.min(W - 1, Math.ceil(cx + R0)); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, k = Math.exp(-(dx * dx + dy * dy) / s2);
      if (k < 0.03) continue; const i = y * W + x;
      if (c.med == null) sm[i] += k * c.miss / (c.miss + 1); else { sw[i] += k; sv[i] += k * c.med; sc[i] += k * c.conf; }
    }
  }
  try {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), lut = [];
    for (let i = 0; i <= 100; i++) lut.push(h2rgb(colorAt(i / 100)));
    for (let i = 0; i < W * H; i++) {
      const w = sw[i]; if (w < 0.06) continue;
      const cov = Math.min(1, w / 0.9), conf = sc[i] / w, quiet = w / (w + sm[i]), a = cov * (0.3 + 0.55 * conf) * quiet; if (a < 0.04) continue;
      const col = lut[Math.round(sv[i] / w * 100)], o = i * 4;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = Math.round(a * 230);
    }
    ctx.putImageData(img, 0, 0);
    L.imageOverlay(cv.toDataURL(), b, { pane: 'covHeat', interactive: false, className: 'covheat' }).addTo(heatLayer);
  } catch { /* brak płótna — bez mapy cieplnej */ }
}

/* ---------- linie punkt ↔ repeater ---------- */
function clearLinks() { linkLayer.clearLayers(); }
function showLinks(from, ids) {
  linkLayer.clearLayers();
  const light = viewCfg().basemap !== 'dark';
  for (const id of ids) {
    const rp = rpos(id); if (!rp) continue;
    if (light) L.polyline([from, rp], { renderer: canvas, color: '#fff', weight: 7, opacity: 0.85, interactive: false }).addTo(linkLayer);
    L.polyline([from, rp], { renderer: canvas, color: linkColor(), weight: 4, opacity: 1, dashArray: '10 7', interactive: false })
      .bindTooltip(fmtDist(distM(from, rp)), { permanent: true, direction: 'center', className: 'map-label' }).addTo(linkLayer);
  }
}
const pointPopup = (p) => `<b>${esc(repName(p[P.RPT]))}</b><br>SNR odbioru: ${sgnU(p[P.SNR])} dB<br>SNR u repeatera: ${p[P.USNR] == null ? '—' : sgnU(p[P.USNR])} dB<br>RSSI: ${p[P.RSSI] == null ? '—' : sgnU(p[P.RSSI], 'rssi')} dBm<br>${new Date(p[P.TS] * 1000).toLocaleString('pl-PL')}<br>${esc(userNick(p[P.USER]))}`;
/* przerywane linie od repeatera do miejsc, gdzie był słyszany (w kolorze sygnału) + kropki na końcach */
function showHeard(id) {
  clearLinks();
  const rp = rpos(id), pts = pointsFor(id);
  if (!rp || !pts.length) return;
  const light = viewCfg().basemap !== 'dark', ds = pts.map((q) => distM(rp, [q[P.LAT], q[P.LON]]));
  let far = 0; ds.forEach((d, i) => { if (d > ds[far]) far = i; });
  const byCol = new Map(), step = Math.ceil(pts.length / 1500);
  pts.forEach((q, i) => { if (i % step) return; const c = snrColor(q[P.SNR]); if (!byCol.has(c)) byCol.set(c, []); byCol.get(c).push([rp, [q[P.LAT], q[P.LON]]]); });
  if (light) L.polyline([...byCol.values()].flat(), { renderer: canvas, color: '#fff', weight: 5.2, opacity: 0.7, interactive: false }).addTo(linkLayer);
  for (const [c, ss] of byCol) L.polyline(ss, { renderer: canvas, color: c, weight: 2.8, opacity: 0.95, dashArray: '6 5', interactive: false }).addTo(linkLayer);
  const step2 = Math.ceil(pts.length / 2500);
  pts.forEach((q, i) => {
    if (i % step2) return;
    L.circleMarker([q[P.LAT], q[P.LON]], { renderer: canvas, radius: 3.5, weight: 1, color: light ? '#0f2a3a' : '#fff', opacity: 0.8, fillColor: snrColor(q[P.SNR]), fillOpacity: 1, bubblingMouseEvents: false }).bindPopup(() => pointPopup(q)).addTo(linkLayer);
  });
  L.polyline([rp, [pts[far][P.LAT], pts[far][P.LON]]], { renderer: canvas, color: linkColor(), weight: 2.8, opacity: 0.95, dashArray: '8 7', interactive: false })
    .bindTooltip(`najdalej ${fmtDist(ds[far])}`, { permanent: true, direction: 'center', className: 'map-label' }).addTo(linkLayer);
}
function fitVisible(b, maxZoom) {
  if (!b.isValid()) return;
  const lv = $('mpLive'), card = $('mpCard'), bar = $('mpBarB');
  const top = lv && !lv.hidden ? lv.offsetTop + lv.offsetHeight : 0, bottom = !card.hidden ? card.offsetHeight + 12 : bar ? bar.offsetHeight + 12 : 0;
  map.fitBounds(b, { paddingTopLeft: [24, top + 24], paddingBottomRight: [64, bottom + 24], maxZoom });
}

/* ---------- repeatery: baza MeshCore Południe + kontakty radia; CAR RPT nie są pokazywane ---------- */
function repList() {
  const out = new Map();
  for (const r of M.reps.values()) if (ll(r)) out.set(r.id.slice(0, 8), { id: r.id, name: r.name || r.id.slice(0, 4).toUpperCase(), pos: ll(r) });
  for (const c of R.contacts.values()) if (c.type === 2 && ll(c) && !out.has(c.pubKey.slice(0, 8))) out.set(c.pubKey.slice(0, 8), { id: c.pubKey.slice(0, 16), name: c.name, pos: ll(c) });
  return [...out.values()].filter((r) => !isCar(r.id));
}
function drawRpt() {
  if (!map || !rptLayer) return;
  rptLayer.clearLayers();
  const c = viewCfg(), labels = c.layers.names && map.getZoom() >= 11;
  for (const r of repList()) {
    if (c.rep && !r.id.startsWith(c.rep.slice(0, 8))) continue; // filtr „Repeater”: tylko wybrany
    const on = sel.rep && r.id.startsWith(sel.rep.slice(0, 8));
    const mk = L.circleMarker(r.pos, { renderer: rptSvg, radius: on ? 8 : 6, color: on ? '#F0F3F1' : '#0E1512', weight: 2, fillColor: on ? '#FF9F43' : '#F0F3F1', fillOpacity: 1 }).addTo(rptLayer);
    if (labels || on) mk.bindTooltip(esc(r.name), { permanent: true, direction: 'right', offset: [6, 0], className: 'map-label' });
    const open = (e) => { L.DomEvent.stop(e); openRep(r.id); };
    mk.on('click', open);
    L.circleMarker(r.pos, { renderer: rptSvg, radius: 18, stroke: false, fillOpacity: 0, fillColor: '#000' }).on('click', open).addTo(rptLayer); // większe pole dotyku
  }
}
function drawSf8() {
  sf8Layer.clearLayers();
  for (const n of SF8.nodes) {
    const std = Math.abs((n.f || 0) - 869.618) < 0.01 && Math.abs((n.bw || 0) - 62.5) < 0.1;
    L.circleMarker([n.lat, n.lon], { renderer: canvas, radius: 5, weight: 2, color: '#a78bfa', fillColor: std ? '#c4b5fd' : '#fff', fillOpacity: 0.95, bubblingMouseEvents: false })
      .bindPopup(`<b>${esc(n.name || 'repeater')}</b><br>sieć SF8 · MeshCore Polska<br>${n.f ? nf(n.f, 3) + ' MHz' : '—'} · BW ${n.bw != null ? nf(n.bw, n.bw % 1 ? 1 : 0) : '—'} · SF8<br>klucz ${esc(String(n.id || '').slice(0, 8).toUpperCase())}${n.la > 0 ? ` · ostatni advert ${new Date(n.la * 1000).toLocaleDateString('pl-PL')}` : ''}`).addTo(sf8Layer);
  }
}

/* ---------- warstwy, podkład, legenda ---------- */
function applyView() {
  if (!map) return;
  const c = viewCfg(), L0 = c.layers, set = (lg, on) => { if (on && !map.hasLayer(lg)) lg.addTo(map); else if (!on && map.hasLayer(lg)) map.removeLayer(lg); };
  set(rptLayer, L0.rep); set(linkLayer, L0.links); set(lines, L0.links); set(covLayer, L0.links); set(heatLayer, L0.covheat); set(sf8Layer, L0.sf8);
  if (L0.sf8 && !SF8.loaded && !SF8.loading) loadSf8();
  const el = map.getContainer();
  for (const b of ['dark', 'light', 'std']) el.classList.toggle('base-' + b, c.basemap === b);
  const btn = $('mpLayBtn'); if (btn) btn.classList.toggle('on', !$('mpLayers').hidden);
  drawRpt(); drawLayers(); scheduleHex();
}
function drawLayers() {
  const box = $('mpLayers'); if (!box || box.hidden) return;
  const c = viewCfg();
  box.innerHTML = '<b>Warstwy</b>' + LAYER_DEFS.map(([k, name]) => `<div class="ly-r"><span>${name}${k === 'sf8' ? `<small>${esc(c.layers.sf8 && SF8.status ? SF8.status : 'MeshCore Polska')}</small>` : ''}</span><button class="switch" role="switch" aria-label="${name}" aria-checked="${!!c.layers[k]}" data-ly="${k}"${k === 'names' && !c.layers.rep ? ' disabled' : ''}></button></div>`).join('');
}
function drawLegend(n) {
  const el = $('mpLegend'); if (!el) return;
  const c = viewCfg(), m = metric(), f = [];
  if (c.rep) f.push(repName(c.rep)); if (c.prof) f.push((PROFS.find((x) => x[0] === c.prof) || [])[1]); if (+c.days) f.push((PERIODS.find((x) => x[0] === +c.days) || [])[1]);
  el.hidden = !$('mpCard').hidden || !(n || f.length || sess);
  el.innerHTML = (sess ? `<button class="lg-f" id="mpSessX" aria-label="Zamknij podgląd: ${esc(sess.label)}"><span>${esc(sess.label)}</span><i>✕</i></button>` : f.length ? `<button class="lg-f" id="mpFiltX" aria-label="Wyłącz filtry: ${esc(f.join(', '))}"><span>${esc(f.join(' · '))}</span><i>✕</i></button>` : '')
    + `<div class="lg-b" style="background:linear-gradient(90deg,${STOPS.join(',')})"></div><div class="lg-t"><span>${sgnU(m.min, 'rssi')} ${m.unit} słabo</span><span>${sgnU(m.max, 'rssi')} ${m.unit} mocno</span></div>`;
}

/* ---------- karta kratki ---------- */
const stat3 = (a) => `<div class="mc-st">${a.map(([k, v, col]) => `<div><span>${k}</span><b${col ? ` style="color:${col}"` : ''}>${v}</b></div>`).join('')}</div>`;
function showCard(html) { $('mpCardIn').innerHTML = html; $('mpCard').hidden = false; $('mpBarB').hidden = true; $('mpLegend').hidden = true; }
function closeCard(keepLines) {
  if ($('mpCard').hidden && !sel.cell && !sel.rep) { if (!keepLines) clearLinks(); return; }
  sel.cell = null; sel.rep = null; $('mpCard').hidden = true; $('mpBarB').hidden = false;
  if (!keepLines) clearLinks();
  drawRpt(); scheduleHex();
}
function cellReps(c) {
  const reps = new Map();
  for (const p of c.pts) { if (p[P.RPT] === null) continue; const id = p[P.RPT], e = reps.get(id) || { id, n: 0, best: null }; e.n++; if (e.best === null || p[P.SNR] > e.best) e.best = p[P.SNR]; reps.set(id, e); }
  return [...reps.values()].sort((x, y) => y.best - x.best);
}
function openCell(c) {
  const m = metric(), mk = viewCfg().metric, ctr = hexCenter(c.q, c.r, c.sz), list = cellReps(c);
  sel.rep = null; sel.cell = c.k + '@' + c.sz; sel.cur = c; sel.linksOn = true;
  const last = Math.max(...c.pts.map((p) => p[P.TS])), users = [...new Set(c.pts.map((p) => userNick(p[P.USER])))];
  showCard(`<div class="mc-h"><span><b>Kratka pomiarów</b><small>ok. ${fmtDist(c.sz)} · ${ctr[0].toFixed(4)} N ${ctr[1].toFixed(4)} E</small></span><button class="mc-x" data-mc-x aria-label="Zamknij kartę">✕</button></div>`
    + stat3([[`Najlepszy ${m.unit === 'dBm' ? 'RSSI' : 'SNR'}`, c.best === null ? '—' : sgnU(c.best, mk), c.best === null ? '' : colorFor(c.best)], ['Pingi', c.pts.length], ['Bez odpowiedzi', c.miss]])
    + (list.length ? `<span class="label">REPEATERY W TEJ KRATCE</span><div class="mc-list">${list.map((e) => { const col = snrColor(e.best), rp = rpos(e.id); return `<button class="mc-r" data-mc-rep="${e.id}"><i style="background:${col}"></i><span class="lv-n"><b>${esc(repName(e.id))}</b><small>${e.n} ${plPing(e.n)}${rp ? ' · ' + fmtDist(distM(ctr, rp)) : ''}</small></span><span class="lv-snr" style="background:${col};color:${ink(col)}">${sgnU(e.best)}</span></button>`; }).join('')}</div>` : '<p class="muted small" style="margin:0">W tej kratce nie odpowiedział żaden repeater.</p>')
    + `<p class="mc-note">ostatni pomiar: ${ago(last)} · ${esc(users.slice(0, 3).join(', '))}${users.length > 3 ? ` i ${users.length - 3} innych` : ''}</p>`
    + `<div class="mc-btns"><button class="btn" data-mc-lines aria-pressed="true"${list.some((e) => rpos(e.id)) ? '' : ' disabled'}>Linie do repeaterów</button><button class="btn" data-mc-prof${list.some((e) => rpos(e.id)) ? '' : ' disabled'}>Profil terenu</button></div>`);
  if (viewCfg().layers.links) showLinks(ctr, list.map((e) => e.id)); else clearLinks();
  drawRpt(); scheduleHex();
}

/* ---------- karta repeatera ---------- */
function repStats(id) {
  const rp = rpos(id), pts = pointsFor(id), good = []; let far = null, last = 0;
  for (const p of pts) {
    last = Math.max(last, p[P.TS]);
    if (!rp) continue;
    const d = distM(rp, [p[P.LAT], p[P.LON]]);
    if (!far || d > far.d) far = { d, p };
    if (p[P.SNR] >= -5) good.push(d);
  }
  good.sort((a, b) => a - b);
  return { n: pts.length, far, last, practical: good.length >= 5 ? good[Math.floor(good.length * 0.75)] : null }; // praktyczny: 3/4 odpowiedzi z SNR ≥ −5 dB jest bliżej
}
function openRep(id) {
  const full = [...heardIds()].find((x) => x.startsWith(id.slice(0, 8))) || id; id = full;
  const s = repStats(id), rp = rpos(id), only = viewCfg().rep === id, bytes = (R.dev && R.dev.pathBytes) || 2;
  sel.cell = null; sel.rep = id;
  showCard(`<div class="mc-h"><span><b>${esc(repName(id))}</b><small>${short(id)}${s.last ? ' · słyszany ' + ago(s.last) : ' · brak pomiarów w wybranym okresie'}</small></span><button class="mc-x" data-mc-x aria-label="Zamknij kartę">✕</button></div>`
    + stat3([['Pingi', s.n.toLocaleString('pl-PL')], ['Maks. zasięg', s.far ? fmtDist(s.far.d) : '—'], ['Praktyczny', s.practical ? fmtDist(s.practical) : '—']])
    + `<div class="card rows flat mc-rows"><div class="r"><span class="k">Pokaż tylko ten repeater<small>kratki i obrys zasięgu</small></span><button class="switch" role="switch" aria-label="Pokaż tylko ten repeater" aria-checked="${only}" data-mc-only="${id}"></button></div>`
    + `<button class="r mc-link" data-mc-los="${id}"${rp ? '' : ' disabled'}><span class="k">Profil LOS do repeatera<small>${rp ? 'z mojej pozycji' : 'pozycja repeatera nieznana'}</small></span><span class="v">›</span></button>`
    + `<button class="r mc-link" data-mc-rstat="${id}"${s.n ? '' : ' disabled'}><span class="k">Statystyki RPT<small>${s.n ? 'zasięg, bilans łącza, aktywność, sąsiedzi' : 'brak pomiarów w wybranym okresie'}</small></span><span class="v">›</span></button></div>`
    + `<div class="mc-btns three"><button class="btn" data-mc-far="${id}"${s.far ? '' : ' disabled'}>Pokaż najdalszy punkt</button><button class="btn" data-mc-reach="${id}"${rp ? '' : ' disabled'}>Zasięg LOS</button><button class="btn" data-tr="${id.slice(0, bytes * 2).toUpperCase()}">Trace</button></div>`);
  if (viewCfg().layers.links) showHeard(id); else clearLinks();
  drawRpt(); scheduleHex();
}
function showFarthest(id) {
  const s = repStats(id), rp = rpos(id); if (!s.far || !rp) return;
  const p = s.far.p, at = [p[P.LAT], p[P.LON]];
  if (!viewCfg().layers.links) setLayer('links', true);
  showLinks(at, [id]);
  L.circleMarker(at, { renderer: canvas, radius: 9, weight: 3, color: '#fff', fillColor: snrColor(p[P.SNR]), fillOpacity: 1, bubblingMouseEvents: false }).bindPopup(pointPopup(p)).addTo(linkLayer);
  fitVisible(L.latLngBounds([rp, at]).pad(0.15), 15);
}
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('#mpSessX')) { sess = null; scheduleHex(); return toast('Wracam do wszystkich pomiarów'); }
  if (t.closest('#mpFiltX')) { setViewCfg({ rep: '', prof: '', days: 0 }); return toast('Filtry mapy wyłączone'); }
  const ly = t.closest('[data-ly]'); if (ly) return setLayer(ly.dataset.ly, ly.getAttribute('aria-checked') !== 'true');
  if (!t.closest('#mpCard')) return;
  if (t.closest('[data-mc-x]')) return closeCard(true); // ✕ zostawia linie — znikają po dotknięciu mapy
  const rep = t.closest('[data-mc-rep]'); if (rep) return openRep(rep.dataset.mcRep);
  const c = sel.cur;
  if (t.closest('[data-mc-lines]') && c) {
    sel.linksOn = !sel.linksOn; t.closest('[data-mc-lines]').setAttribute('aria-pressed', sel.linksOn);
    if (sel.linksOn) { if (!viewCfg().layers.links) setLayer('links', true); showLinks(hexCenter(c.q, c.r, c.sz), cellReps(c).map((x) => x.id)); } else clearLinks();
    return scheduleHex();
  }
  if (t.closest('[data-mc-prof]') && c) { const best = cellReps(c).find((x) => rpos(x.id)), ctr = hexCenter(c.q, c.r, c.sz); if (best) { losPreset(best.id, { lat: ctr[0], lon: ctr[1] }); go('los'); } return; }
  const only = t.closest('[data-mc-only]');
  if (only) { const on = only.getAttribute('aria-checked') !== 'true', id = only.dataset.mcOnly; closeCard(); setViewCfg({ rep: on ? id : '' }); if (on && !viewCfg().layers.data) setLayer('data', true); return toast(on ? `Pokazuję tylko: ${repName(id)} — filtr wyłączysz znakiem ✕ nad legendą` : 'Pokazuję wszystkie repeatery'); }
  const los = t.closest('[data-mc-los]');
  if (los) { const p = M.pos || myPos(); if (!p) return toast('Nie znam Twojej pozycji — włącz lokalizację w telefonie'); losPreset(los.dataset.mcLos, { lat: p.lat, lon: p.lon }); return go('los'); }
  const rst = t.closest('[data-mc-rstat]'); if (rst) return statHooks.openRstat(rst.dataset.mcRstat);
  const far = t.closest('[data-mc-far]'); if (far) return showFarthest(far.dataset.mcFar);
  const reach = t.closest('[data-mc-reach]'); if (reach) { zasiegPreset(reach.dataset.mcReach); return go('zasieg'); }
});

function ensureMap() {
  if (map || !window.L) return;
  map = L.map('mapMap', { zoomControl: false, preferCanvas: true });
  tiles = darkTiles(L).addTo(map);
  canvas = L.canvas({ padding: 0.3 });
  map.createPane('covHeat').style.zIndex = 340; map.getPane('covHeat').style.pointerEvents = 'none';
  map.createPane('me').style.zIndex = 650; // kropka GPS zawsze nad kratkami
  map.getPane('me').style.pointerEvents = 'none';
  map.createPane('rpt').style.zIndex = 640; // repeatery nad kratkami, pod kropką GPS
  rptSvg = L.svg({ pane: 'rpt' }); meSvg = L.svg({ pane: 'me' }); // SVG, nie płótno: płótno na wierzchu zabierałoby dotknięcia kratek
  heatLayer = L.layerGroup(); covLayer = L.layerGroup(); hexLayer = L.layerGroup().addTo(map); linkLayer = L.layerGroup(); lines = L.layerGroup(); rptLayer = L.layerGroup(); sf8Layer = L.layerGroup();
  map.setView(M.pos ? [M.pos.lat, M.pos.lon] : [49.8, 19.0], M.pos ? 14 : 9); // środek z GPS telefonu (radio tylko jako źródło wybrane ręcznie)
  // mapa śledzi pozycję (ustawienie „Podążaj za moją pozycją”); po przesunięciu palcem wraca do śledzenia po 15 s
  let ft = 0;
  map.on('dragstart', () => { follow = false; clearTimeout(ft); ft = setTimeout(() => { follow = true; if (M.pos && viewCfg().follow && $('mpCard').hidden) map.panTo([M.pos.lat, M.pos.lon]); }, 15000); });
  map.on('moveend zoomend', () => scheduleHex());
  map.on('zoomend', () => drawRpt());
  map.on('click', () => { if (!$('mpLayers').hidden) { $('mpLayers').hidden = true; applyView(); } closeCard(); });
  L.control.zoom({ position: 'topright', zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(map);
  const Lay = L.Control.extend({ options: { position: 'topright' }, onAdd: () => {
    const b = L.DomUtil.create('button', 'map-ico'); b.type = 'button'; b.id = 'mpLayBtn'; b.title = 'Warstwy'; b.setAttribute('aria-label', 'Warstwy mapy');
    b.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5"/></svg>';
    L.DomEvent.on(b, 'click', (e) => { L.DomEvent.stop(e); $('mpLayers').hidden = !$('mpLayers').hidden; b.setAttribute('aria-expanded', !$('mpLayers').hidden); applyView(); });
    return b; } });
  map.addControl(new Lay());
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
  for (const id of ['mpLayers', 'mpCard', 'mpLegend']) { L.DomEvent.disableClickPropagation($(id)); L.DomEvent.disableScrollPropagation($(id)); }
  applyView();
}
mapper.on('change', () => { if (rptLayer && M.reps.size && rptLayer.getLayers().length < 2) drawRpt(); });
mapData.on('points', () => scheduleHex());
mapData.on('sf8', () => { if (map) { drawSf8(); drawLayers(); } });
mapData.on('view', () => { if (!map) return; if (sel.rep) { if (viewCfg().layers.links) showHeard(sel.rep); } applyView(); });
setInterval(() => { if (current() === 'mapper' && document.visibilityState === 'visible') loadPoints(); }, 30000);
window.__mapDbg = { edgePx: () => { const z = map.getZoom(), sz = hexSize(z); return sz / (156543 * Math.cos(map.getCenter().lat * Math.PI / 180) / 2 ** z); }, cells: () => [...CELLS.values()].map((c) => ({ k: c.k, n: c.pts.length, best: c.best, miss: c.miss, at: hexCenter(c.q, c.r, c.sz), sz: c.sz })), pt: (lat, lon) => { const p = map.latLngToContainerPoint([lat, lon]), r = map.getContainer().getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }, view: (lat, lon, z) => map.setView([lat, lon], z, { animate: false }), links: () => linkLayer.getLayers().length, cov: () => covLayer.getLayers().length, heat: () => heatLayer.getLayers().length, sf8: () => sf8Layer.getLayers().length, rpt: () => rptLayer.getLayers().length, zoom: () => map.getZoom() }; // podgląd dla testów

export function renderMapper() {
  ensureMap();
  if (!configured) { configured = true; loadConfig(); }
  if (R.connected && !M.token && !M.acctErr) ensureAccount();
  setTimeout(() => { if (map) { map.invalidateSize(); scheduleHex(); } }, 50);
  loadPoints();
  applyView();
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
  if (follow && viewCfg().follow && M.pos) setTimeout(() => centerOn([M.pos.lat, M.pos.lon], true), 40); // mapa wraca na środek widocznej części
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
  const card = $('mpCard');
  const top = lv && !lv.hidden ? lv.offsetTop + lv.offsetHeight : 0, bottom = card && !card.hidden ? card.offsetHeight + 8 : bar ? bar.offsetHeight + 8 : 0;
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
      if (!me) { me = L.circleMarker(ll, { renderer: meSvg, radius: 8, color: '#F0F3F1', weight: 3, fillColor: '#6CB6FF', fillOpacity: 1, interactive: false }).addTo(map); map.setView(ll, Math.max(map.getZoom(), 14)); }
      else me.setLatLng(ll);
      if (follow && viewCfg().follow && $('mpCard').hidden) centerOn(ll);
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
  if (view === 'stat') statHooks.render();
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
    wasRunning = M.running; setLayer('data', !M.running); // start chowa kratki z bazy (zostają pingi tej sesji), stop je przywraca — można zmienić w Warstwach
    if (M.running) { store.set('mapLive', 'min'); if (follow && M.pos) setTimeout(() => centerOn([M.pos.lat, M.pos.lon], true), 60); }  // każdy start otwiera belkę LIVE
  }
  if (current() === 'mapper') draw();
});
setInterval(() => { if (current() === 'mapper' && M.running) draw(); }, 1000);

$('mpStart').addEventListener('click', async () => {
  if ($('mpStart').dataset.act === 'connect') return go('polaczenia');
  if (M.running) { stopTap(); draw(); return; }
  try { follow = true; await start(); toast(keepScreen() ? 'Mapowanie włączone — ekran nie zgaśnie' : 'Mapowanie włączone'); }
  catch (e) { toast(e.message); }
  draw();
});
