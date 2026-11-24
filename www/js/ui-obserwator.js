/* MeshSpeed — Obserwator: pakiety usłyszane przez połączone radio, na żywo na mapie.
 * Mapa pokazuje wszystkie znane repeatery z pozycją (kontakty radia + lista z serwera mapy), a pakiety jako animację:
 * punkt biegnie po trasie od nadawcy do mojego radia i ślad gaśnie. Stałą linię widać tylko dla pakietu wybranego z listy.
 * Trasa pakietu flood to kody repeaterów w kolejności, w jakiej go powtarzały (ostatni = ten, którego słyszę).
 * Kod (1–3 bajty) dopasowujemy do kontaktów z pozycją; przy kilku pasujących bierzemy najbliższy następnemu punktowi
 * trasy (liczymy od mojego radia wstecz) i oznaczamy trasę jako przybliżoną. Hop bez pozycji jest pomijany. */
import { radio, R } from './radio.js';
import { ADV_TYPE, parseAdvert } from './protocol.js';
import { setPanel, panelHook } from './ui-los.js';
import { myPos, M, loadConfig } from './mapper.js';
import { addLocate } from './maploc.js';
import { $, esc, nf, plural, distBearing, darkTiles, store } from './util.js';

let toast = () => {}, current = () => '';
const GROUPS = { adv: ['Adverty', '#6CB6FF', 'Advert'], ch: ['Kanały', '#FF9F43', 'Kanał'], dm: ['Prywatne', '#6FD3A4', 'Prywatna'], other: ['Inne', '#B4BBC4', 'Inne'] };
const TYPE_NAME = { 0: 'Zapytanie', 1: 'Odpowiedź', 3: 'Potwierdzenie', 7: 'Zapytanie anonimowe', 8: 'Trasa', 9: 'Trace', 11: 'Sterowanie' };
const groupOf = (t) => (t === 4 ? 'adv' : t === 5 || t === 6 ? 'ch' : t === 2 ? 'dm' : 'other');
const KEEP_MS = 90000, MAX = 300;
const O = { list: [], filter: 'all', paused: false, sel: null, seq: 0 };
const hasPos = (c) => c && (c.lat || c.lon);
const tms = (ts) => new Date(ts).toLocaleTimeString('pl-PL');
const hopsTxt = (p) => (!p.flood ? 'trasa stała' : p.path.length ? `${p.path.length} ${plural(p.path.length, 'hop', 'hopy', 'hopów')}` : 'bezpośrednio');

radio.on('rx', (p) => {
  if (O.paused) return;
  let name = '', from = null;
  if (p.type === 4 && p.payload && p.payload.length >= 32) { // advert: klucz nadawcy jest jawny, często też pozycja
    const pk = Array.from(p.payload.subarray(0, 32), (x) => x.toString(16).padStart(2, '0')).join(''), c = R.contacts.get(pk);
    let adv = null; try { adv = parseAdvert(p.payload); } catch { /* niepełny advert */ }
    name = c ? c.name || '' : (adv && adv.name) || '';
    if (hasPos(c)) from = { lat: c.lat, lon: c.lon }; else if (adv && (adv.lat || adv.lon) && Math.abs(adv.lat) <= 90) from = { lat: adv.lat, lon: adv.lon };
    if (!from) { const n = nodes().find((x) => x.pubKey.startsWith(pk.slice(0, 16))); if (n) from = { lat: n.lat, lon: n.lon }; }
  }
  O.list.push({ id: ++O.seq, ts: Date.now(), type: p.type, flood: p.route === 0 || p.route === 1, path: (p.path || []).slice(), snr: p.snr, rssi: p.rssi, len: p.payload ? p.payload.length : 0, name, from });
  if (O.list.length > MAX) O.list.splice(0, O.list.length - MAX);
  const pkt = O.list[O.list.length - 1];
  if (current() === 'obserwator' && O.sel == null && (O.filter === 'all' || groupOf(pkt.type) === O.filter)) animate(pkt);
  schedule();
});

/* wszystkie repeatery z pozycją: kontakty radia + lista z serwera mapy (bez powtórzeń) */
function allNodes() {
  const out = [], seen = new Set();
  for (const c of R.contacts.values()) if (hasPos(c) && (c.type === 2 || c.type === 3)) { out.push({ pubKey: c.pubKey, name: c.name || '', lat: c.lat, lon: c.lon, type: c.type }); seen.add(c.pubKey.slice(0, 16)); }
  for (const r of M.reps.values()) if (r && r.lat != null && r.id && !seen.has(String(r.id).toLowerCase().slice(0, 16))) out.push({ pubKey: String(r.id).toLowerCase(), name: r.name || '', lat: +r.lat, lon: +r.lon, type: 2 });
  return out;
}
let nodesCache = null, nodesAt = 0;
const nodes = () => { if (!nodesCache || Date.now() - nodesAt > 15000) { nodesCache = allNodes(); nodesAt = Date.now(); } return nodesCache; };
/* trasa → punkty na mapie (od nadawcy do mnie) */
function locate(p, me) {
  let next = me, approx = false, missing = 0;
  const pts = [];
  for (let i = p.path.length - 1; i >= 0; i--) {
    const code = p.path[i].toLowerCase();
    const cand = nodes().filter((c) => c.pubKey.startsWith(code));
    if (!cand.length) { missing++; continue; }
    let pick = cand[0];
    if (cand.length > 1) { approx = true; if (next) pick = cand.slice().sort((a, b) => distBearing(next, a).dist - distBearing(next, b).dist)[0]; }
    pts.unshift({ code, c: pick }); next = pick;
  }
  return { pts, approx, missing };
}

let map = null, layer = null, nodeLayer = null, animLayer = null, axisLayer = null, fitted = false, timer = 0, tick = 0, nodesSig = '';
function ensureMap() {
  if (map) return;
  map = L.map($('obMap'), { zoomControl: false, preferCanvas: true });
  darkTiles(L).addTo(map);
  addLocate(L, map, toast);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(map);
  for (const [n, z] of [['obAxes', 350], ['obLinks', 360], ['obTraces', 450]]) { map.createPane(n).style.zIndex = z; map.getPane(n).style.pointerEvents = 'none'; }
  axisLayer = L.layerGroup().addTo(map); nodeLayer = L.layerGroup().addTo(map); layer = L.layerGroup().addTo(map); animLayer = L.layerGroup().addTo(map);
  map.setView([49.75, 19.05], 9);
  map.on('zoomend', () => { nodesSig = ''; drawNodes(); });
}
const shown = () => O.list.filter((p) => O.filter === 'all' || groupOf(p.type) === O.filter);

/* repeatery jako punkty; nazwy od zbliżenia 11 */
function drawNodes() {
  if (!map) return;
  const list = nodes(), me = myPos(), z = map.getZoom(), sig = list.length + '|' + z + '|' + (me ? me.lat.toFixed(4) + me.lon.toFixed(4) : '');
  if (sig === nodesSig) return;
  nodesSig = sig; nodeLayer.clearLayers();
  const rr = z >= 11 ? 5 : z >= 10 ? 4.2 : z >= 9 ? 3.6 : z >= 8 ? 3 : 2.5; // przy oddaleniu mniejsze punkty — nie zlewają się w plamę
  for (const c of list) {
    const m = L.circleMarker([c.lat, c.lon], { radius: rr, color: '#0D0F12', weight: rr < 4 ? 1 : 1.5, fillColor: '#F0F3F1', fillOpacity: 0.95 }).addTo(nodeLayer);
    m.bindTooltip(`${c.pubKey.slice(0, 4).toUpperCase()} ${esc(c.name)}`, { permanent: z >= 11, direction: 'right', offset: [6, 0], className: 'ob-node' });
  }
  if (me) L.circleMarker([me.lat, me.lon], { radius: Math.max(5, rr + 2), color: '#fff', weight: 2, fillColor: '#6CB6FF', fillOpacity: 1, interactive: false }).addTo(nodeLayer);
  if (!fitted) {
    const b = list.map((c) => [c.lat, c.lon]); if (me) b.push([me.lat, me.lon]);
    if (b.length > 1) { map.fitBounds(b, { padding: [30, 30], maxZoom: 12 }); fitted = true; } else if (me) { map.setView([me.lat, me.lon], 11); fitted = true; }
  }
}
/* ---------- animacja pakietów — tak jak na mapie live MeshCore Południe (live-mesh-map-pl, animations.js) ----------
   kometa: świecący punkt ze śladem biegnie trasą pakietu skok po skoku (przyspiesza i zwalnia, krótki postój na każdym
   repeaterze); każdy przebyty skok na chwilę się rozświetla, repeater błyska przy dotarciu pakietu, a przy moim radiu
   rozchodzi się fala. Skoki używane co najmniej 2 razy w ciągu 10 minut są podkreślone szeroką poświatą („osie ruchu”). */
const PHONE = (() => { try { return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900; } catch { return false; } })();
const A = { run: 0, max: PHONE ? 6 : 30, axes: new Map(), axT: 0 };
const hopMs = (km) => Math.min(1100, 320 + km * 22);
const km = (a, b) => distBearing({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] }).dist / 1000;
function fadeOut(layerObj, ms, from, onStep) {
  const t0 = performance.now(), st = (t) => {
    const q = Math.max(0, Math.min(1, (t - t0) / ms));
    try { onStep ? onStep(q) : layerObj.setStyle({ opacity: from * (1 - q) }); } catch { /* warstwa już zdjęta */ }
    if (q < 1) requestAnimationFrame(st); else animLayer.removeLayer(layerObj);
  };
  requestAnimationFrame(st);
}
function litLink(a, b, col, est) { // przebyty skok: krótka poświata wzdłuż linii
  const l = L.polyline([a, b], { pane: 'obLinks', color: col, weight: est ? 5 : 8, opacity: est ? 0.35 : 0.55, lineCap: 'round', interactive: false }).addTo(animLayer);
  setTimeout(() => fadeOut(l, 700, est ? 0.35 : 0.55), 900);
}
function flash(at, col) { // błysk repeatera, do którego dotarł pakiet
  const r = L.circleMarker(at, { pane: 'obTraces', radius: 6, color: col, weight: 3, fill: false, opacity: 0.95, interactive: false }).addTo(animLayer);
  fadeOut(r, 650, 1, (q) => r.setStyle({ opacity: 0.95 * (1 - q) }) && r.setRadius(6 + 11 * q));
}
function wave(at, col) { // fala przy moim radiu (koniec trasy)
  const r = L.circleMarker(at, { pane: 'obTraces', radius: 5, color: col, weight: 2.5, fill: false, opacity: 0.9, interactive: false }).addTo(animLayer);
  fadeOut(r, 1500, 1, (q) => r.setStyle({ opacity: 0.9 * (1 - q) }) && r.setRadius(5 + 26 * q));
}
const axKey = (a, b) => { const x = a[0].toFixed(4) + ',' + a[1].toFixed(4), y = b[0].toFixed(4) + ',' + b[1].toFixed(4); return x < y ? x + '|' + y : y + '|' + x; };
function noteAxis(a, b) {
  const k = axKey(a, b), x = A.axes.get(k) || { a, b, t: [] };
  x.t.push(Date.now()); A.axes.set(k, x);
  if (!A.axT) A.axT = setTimeout(() => { A.axT = 0; drawAxes(); }, 2500);
}
function drawAxes() {
  if (!map) return;
  axisLayer.clearLayers();
  const lim = Date.now() - 600000;
  for (const [k, x] of A.axes) { x.t = x.t.filter((t) => t >= lim); if (!x.t.length) A.axes.delete(k); }
  if (O.sel != null) return;
  for (const x of A.axes.values()) {
    const n = x.t.length; if (n < 2) continue;
    L.polyline([x.a, x.b], { pane: 'obAxes', color: '#fde68a', weight: Math.min(4 + Math.log2(n) * 3, 18), opacity: Math.min(0.12 + n * 0.02, 0.35), lineCap: 'round', interactive: false }).addTo(axisLayer);
  }
}
setInterval(() => { if (map && current() === 'obserwator') drawAxes(); }, 20000);
/* trasa pakietu na mapie: nadawca (gdy znany z advertu) → rozpoznane repeatery → moje radio */
function route(p) {
  const me = myPos(), { pts, approx, missing } = locate(p, me);
  const line = pts.map((x) => [x.c.lat, x.c.lon]);
  if (p.from && (!line.length || km([p.from.lat, p.from.lon], line[0]) > 0.02)) line.unshift([p.from.lat, p.from.lon]);
  if (me) line.push([me.lat, me.lon]);
  return { line, est: approx || missing > 0 || (!p.from && p.path.length === 0), me: !!me, pts };
}
function animate(p) {
  if (!map || A.run >= A.max || document.hidden) return false;
  const { line, est, me } = route(p);
  if (line.length < 2) return false;
  const col = GROUPS[groupOf(p.type)][1];
  A.run++; window.__obAnims = (window.__obAnims || 0) + 1; window.__obMapH = () => map.getSize().y;
  const trail = L.polyline([line[0]], { pane: 'obTraces', color: col, weight: 3, opacity: 0.95, dashArray: est ? '4 7' : null, interactive: false }).addTo(animLayer);
  const head = L.circleMarker(line[0], { pane: 'obTraces', radius: 5, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1, interactive: false }).addTo(animLayer);
  flash(line[0], col);
  const segs = []; for (let i = 0; i + 1 < line.length; i++) segs.push({ a: line[i], b: line[i + 1], ms: hopMs(km(line[i], line[i + 1])) });
  let i = 0, t0 = performance.now(); const done = [line[0]];
  const end = () => { animLayer.removeLayer(head); fadeOut(trail, 1200, 0.95); A.run--; if (me) wave(line[line.length - 1], col); };
  const step = (t) => {
    const s = segs[i], f = Math.max(0, Math.min(1, (t - t0) / s.ms)), e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2; // przyspiesza, potem zwalnia
    const pos = [s.a[0] + (s.b[0] - s.a[0]) * e, s.a[1] + (s.b[1] - s.a[1]) * e];
    head.setLatLng(pos); trail.setLatLngs([...done, pos]);
    if (f < 1) return requestAnimationFrame(step);
    done.push(s.b); litLink(s.a, s.b, col, est); noteAxis(s.a, s.b);
    i++;
    if (i >= segs.length) return end();
    flash(s.b, col);
    setTimeout(() => { t0 = performance.now(); requestAnimationFrame(step); }, 140);
  };
  requestAnimationFrame(step);
  return true;
}
/* stała trasa tylko dla pakietu wybranego z listy */
function draw() {
  if (!map) return;
  drawNodes();
  layer.clearLayers();
  const sel = O.sel != null ? O.list.find((p) => p.id === O.sel) : null;
  if (sel) { if (map.hasLayer(nodeLayer)) map.removeLayer(nodeLayer); } else if (!map.hasLayer(nodeLayer)) nodeLayer.addTo(map);
  axisLayer.clearLayers();
  if (!sel) return drawAxes();
  const { line, est, pts } = route(sel);
  if (line.length < 2) return;
  L.polyline(line, { color: GROUPS[groupOf(sel.type)][1], weight: 5, opacity: 1, dashArray: est ? '6 8' : null, interactive: false }).addTo(layer);
  if (sel.from) L.circleMarker([sel.from.lat, sel.from.lon], { radius: 7, color: '#fff', weight: 2, fillColor: GROUPS[groupOf(sel.type)][1], fillOpacity: 1 }).addTo(layer).bindTooltip(`nadawca${sel.name ? ' · ' + esc(sel.name) : ''}`, { permanent: true, direction: 'right', offset: [8, 0], className: 'ob-tip' });
  for (const { code, c } of pts) L.circleMarker([c.lat, c.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#6FD3A4', fillOpacity: 1 }).addTo(layer)
    .bindTooltip(`${code.toUpperCase()} ${esc(c.name || '')}`, { permanent: true, direction: 'right', offset: [8, 0], className: 'ob-tip' });
  map.fitBounds(line, { padding: [40, 40], maxZoom: 13 });
}

/* zwinięty panel = pasek pakietów jak na mapie live: kolor typu, godzina, typ, nadawca, skoki, SNR i trasa */
function tickerHtml() {
  const list = shown().slice(-3).reverse();
  if (!list.length) return `<span class="ob-tk-e">${R.connected ? 'Czekam na pakiety…' : 'Połącz radio, żeby zobaczyć ruch w sieci.'}</span>`;
  return list.map((p, i) => {
    const g = GROUPS[groupOf(p.type)], typ = groupOf(p.type) === 'other' ? (TYPE_NAME[p.type] || 'Inne') : g[2];
    const hops = !p.flood ? 'trasa stała' : p.path.length ? `${p.path.length} ${plural(p.path.length, 'skok', 'skoki', 'skoków')}` : 'bezpośrednio';
    const path = p.flood && p.path.length ? p.path.map((x) => x.toUpperCase()).join(' → ') + ' → ja' : '';
    return `<div class="ob-tk${i === 0 && Date.now() - p.ts < 1500 ? ' new' : ''}${i ? ' old' : ''}"><i style="background:${g[1]}"></i><span class="tk-t">${tms(p.ts)}</span><span class="tk-m"><b>${typ}</b>${p.name ? ` <span class="tk-who">${esc(p.name)}</span>` : ''} <span class="tk-i">· ${hops} · SNR ${nf(p.snr, 1)} · RSSI ${String(p.rssi).replace('-', '−')}</span>${path ? `<small>${esc(path)}</small>` : ''}</span></div>`;
  }).join('');
}
function rowHtml(p) {
  const g = GROUPS[groupOf(p.type)];
  const title = p.type === 4 ? `Advert${p.name ? ' ' + esc(p.name) : ''}` : groupOf(p.type) === 'other' ? (TYPE_NAME[p.type] || 'Inne') : g[2];
  const path = !p.flood ? 'trasa stała — bez listy repeaterów' : p.path.length ? p.path.map((x) => x.toUpperCase()).join(' → ') + ' → ja' : 'ja';
  return `<button class="ob-row${O.sel === p.id ? ' on' : ''}" data-ob="${p.id}"><span class="t">${tms(p.ts)}</span><i style="background:${g[1]}"></i><span class="m"><b>${title} · ${hopsTxt(p)}</b><small>${esc(path)}</small></span><span class="s">${nf(p.snr, 1)} dB</span></button>`;
}
function detail(p) {
  const me = myPos(), { pts, approx, missing } = locate(p, me), last = p.path.length ? p.path[p.path.length - 1] : null;
  const lastC = last && pts.length && pts[pts.length - 1].code === last.toLowerCase() ? pts[pts.length - 1].c : null;
  const rows = [['Trasa', !p.flood ? 'stała (pakiet nie niesie listy repeaterów)' : p.path.length ? p.path.map((x) => x.toUpperCase()).join(' → ') + ' → ja' : 'bezpośrednio do mnie'],
    ['Ostatni hop', last ? (lastC ? `${lastC.name || last.toUpperCase()} · ${ADV_TYPE[lastC.type] || 'węzeł'}` : `${last.toUpperCase()} · brak w kontaktach z pozycją`) : 'nadawca słyszany bezpośrednio'],
    ['Sygnał', `SNR ${nf(p.snr, 1)} dB · RSSI ${String(p.rssi).replace('-', '−')} dBm`], ['Rozmiar', `${p.len} ${plural(p.len, 'bajt', 'bajty', 'bajtów')}`]];
  const notes = [];
  if (!me) notes.push('Brak mojej pozycji — linia kończy się na ostatnim repeaterze.');
  if (missing) notes.push(`${missing} ${plural(missing, 'repeater', 'repeatery', 'repeaterów')} z trasy bez znanej pozycji — pominięto na mapie.`);
  if (approx) notes.push('Kod pasuje do kilku repeaterów — wybrano najbliższy; trasa na mapie jest przybliżona (linia przerywana).');
  return `<div class="card rows">${rows.map(([k, v]) => `<div class="r"><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`).join('')}</div>${notes.map((n) => `<p class="muted small">${n}</p>`).join('')}`;
}

function render() {
  const live = R.connected && !O.paused, perMin = O.list.filter((p) => Date.now() - p.ts < 60000).length;
  $('obSub').textContent = O.sel != null ? 'wstrzymano · wybrany pakiet' : !R.connected ? 'radio rozłączone' : O.paused ? 'wstrzymano' : `● na żywo · ${perMin} ${plural(perMin, 'pakiet', 'pakiety', 'pakietów')}/min · z mojego radia`;
  $('obSub').style.color = live && O.sel == null ? 'var(--good)' : '';
  $('obPause').setAttribute('aria-pressed', String(O.paused)); $('obPause').setAttribute('aria-label', O.paused ? 'Wznów' : 'Wstrzymaj');
  $('obPause').innerHTML = O.paused ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>' : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>';
  for (const b of $('obChips').children) b.classList.toggle('on', b.dataset.of === O.filter);
  const sel = O.sel != null ? O.list.find((p) => p.id === O.sel) : null;
  const list = shown().slice(-40).reverse();
  $('obList').innerHTML = sel ? rowHtml(sel) + detail(sel) + '<button class="btn" id="obBack">Wróć do widoku na żywo</button>'
    : list.length ? list.map(rowHtml).join('') : `<p class="empty">${R.connected ? 'Czekam na pakiety…' : 'Połącz radio, żeby zobaczyć ruch w sieci.'}</p>`;
  const sm = $('obPanel').querySelector('.tp-sum'); if (sm) sm.innerHTML = tickerHtml();
  draw();
}
function schedule() {
  if (current() !== 'obserwator' || O.sel != null) return;
  const sm = $('obPanel').querySelector('.tp-sum'); if (sm) sm.innerHTML = tickerHtml(); // pasek od razu, lista z krótkim opóźnieniem
  clearTimeout(timer); timer = setTimeout(render, 300);
}

export function renderObserwator() {
  ensureMap();
  loadConfig().then(() => { nodesCache = null; nodesSig = ''; if (current() === 'obserwator') drawNodes(); }).catch(() => {});
  setPanel('obPanel', store.get('obPanelOpen', true));
  setTimeout(() => { map.invalidateSize(); render(); }, 60);
  clearInterval(tick);
  tick = setInterval(() => { if (current() !== 'obserwator') { clearInterval(tick); return; } if (O.sel == null) render(); }, 5000);
}
export function initObserwator(o) {
  ({ toast, current } = o);
  panelHook('obPanel', { html: true, sum: tickerHtml, resize: () => { if (map) map.invalidateSize(); } });
  $('obChips').innerHTML = [['all', 'Wszystkie'], ...Object.entries(GROUPS).map(([k, v]) => [k, v[0]])].map(([k, l]) => `<button data-of="${k}">${l}</button>`).join('');
  $('obChips').addEventListener('click', (e) => { const b = e.target.closest('[data-of]'); if (b) { O.filter = b.dataset.of; O.sel = null; render(); } });
  $('obPause').addEventListener('click', () => { O.paused = !O.paused; O.sel = null; render(); });
  $('obList').addEventListener('click', (e) => {
    if (e.target.closest('#obBack')) { O.sel = null; O.paused = false; fitted = false; nodesSig = ''; return render(); }
    const b = e.target.closest('[data-ob]'); if (!b) return;
    O.sel = O.sel === +b.dataset.ob ? null : +b.dataset.ob; O.paused = O.sel != null; $('obList').scrollTop = 0; render();
  });
}
