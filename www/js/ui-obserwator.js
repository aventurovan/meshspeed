/* MeshSpeed — Obserwator: pakiety usłyszane przez połączone radio, na żywo na mapie.
 * Mapa pokazuje wszystkie znane repeatery z pozycją (kontakty radia + lista z serwera mapy), a pakiety jako animację:
 * punkt biegnie po trasie od nadawcy do mojego radia i ślad gaśnie. Stałą linię widać tylko dla pakietu wybranego z listy.
 * Trasa pakietu flood to kody repeaterów w kolejności, w jakiej go powtarzały (ostatni = ten, którego słyszę).
 * Kod (1–3 bajty) dopasowujemy do kontaktów z pozycją; przy kilku pasujących bierzemy najbliższy następnemu punktowi
 * trasy (liczymy od mojego radia wstecz) i oznaczamy trasę jako przybliżoną. Hop bez pozycji jest pomijany. */
import { radio, R } from './radio.js';
import { ADV_TYPE } from './protocol.js';
import { myPos, M, loadConfig } from './mapper.js';
import { addLocate } from './maploc.js';
import { $, esc, nf, plural, distBearing, darkTiles } from './util.js';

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
  let name = '';
  if (p.type === 4 && p.payload && p.payload.length >= 32) { // advert: klucz nadawcy jest jawny
    const pk = Array.from(p.payload.subarray(0, 32), (x) => x.toString(16).padStart(2, '0')).join(''), c = R.contacts.get(pk);
    name = c ? c.name || '' : '';
  }
  O.list.push({ id: ++O.seq, ts: Date.now(), type: p.type, flood: p.route === 0 || p.route === 1, path: (p.path || []).slice(), snr: p.snr, rssi: p.rssi, len: p.payload ? p.payload.length : 0, name });
  if (O.list.length > MAX) O.list.splice(0, O.list.length - MAX);
  const pkt = O.list[O.list.length - 1];
  if (current() === 'obserwator' && O.sel == null && pkt.flood && pkt.path.length && (O.filter === 'all' || groupOf(pkt.type) === O.filter)) animate(pkt);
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

let map = null, layer = null, nodeLayer = null, animLayer = null, fitted = false, timer = 0, tick = 0, anims = 0, nodesSig = '';
function ensureMap() {
  if (map) return;
  map = L.map($('obMap'), { zoomControl: false, preferCanvas: true });
  darkTiles(L).addTo(map);
  addLocate(L, map, toast);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(map);
  nodeLayer = L.layerGroup().addTo(map); layer = L.layerGroup().addTo(map); animLayer = L.layerGroup().addTo(map);
  map.setView([49.75, 19.05], 9);
  map.on('zoomend', () => { nodesSig = ''; drawNodes(); });
}
const shown = () => O.list.filter((p) => O.filter === 'all' || groupOf(p.type) === O.filter);

/* repeatery jako punkty; nazwy od zbliżenia 11 */
function drawNodes() {
  if (!map) return;
  const list = nodes(), me = myPos(), z = map.getZoom(), sig = list.length + '|' + (z >= 11) + '|' + (me ? me.lat.toFixed(4) + me.lon.toFixed(4) : '');
  if (sig === nodesSig) return;
  nodesSig = sig; nodeLayer.clearLayers();
  for (const c of list) {
    const m = L.circleMarker([c.lat, c.lon], { radius: 5, color: '#0D0F12', weight: 1.5, fillColor: '#6FD3A4', fillOpacity: 0.95 }).addTo(nodeLayer);
    m.bindTooltip(`${c.pubKey.slice(0, 4).toUpperCase()} ${esc(c.name)}`, { permanent: z >= 11, direction: 'right', offset: [6, 0], className: 'ob-node' });
  }
  if (me) L.circleMarker([me.lat, me.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#6CB6FF', fillOpacity: 1, interactive: false }).addTo(nodeLayer);
  if (!fitted) {
    const b = list.map((c) => [c.lat, c.lon]); if (me) b.push([me.lat, me.lon]);
    if (b.length > 1) { map.fitBounds(b, { padding: [30, 30], maxZoom: 12 }); fitted = true; } else if (me) { map.setView([me.lat, me.lon], 11); fitted = true; }
  }
}
/* animacja pakietu: punkt biegnie po trasie, ślad rośnie za nim i gaśnie; na końcu krótki błysk przy moim radiu */
function animate(p) {
  if (!map || anims >= 14 || document.hidden) return;
  const me = myPos(), { pts, approx } = locate(p, me);
  const line = pts.map((x) => [x.c.lat, x.c.lon]); if (me) line.push([me.lat, me.lon]);
  if (line.length < 2) return;
  const col = GROUPS[groupOf(p.type)][1], segs = line.length - 1, dur = Math.max(700, segs * 520), t0 = performance.now();
  const trail = L.polyline([line[0]], { color: col, weight: 3, opacity: 0.75, dashArray: approx ? '6 8' : null, interactive: false }).addTo(animLayer);
  const dot = L.circleMarker(line[0], { radius: 6, color: '#fff', weight: 1.5, fillColor: col, fillOpacity: 1, interactive: false }).addTo(animLayer);
  anims++; window.__obAnims = (window.__obAnims || 0) + 1;
  const step = (now) => {
    const k = Math.max(0, Math.min(1, (now - t0) / dur)), f = k * segs, i = Math.max(0, Math.min(segs - 1, Math.floor(f))), u = f - i;
    const pos = [line[i][0] + (line[i + 1][0] - line[i][0]) * u, line[i][1] + (line[i + 1][1] - line[i][1]) * u];
    dot.setLatLng(pos); trail.setLatLngs([...line.slice(0, i + 1), pos]);
    if (k < 1) return requestAnimationFrame(step);
    const t1 = performance.now(), fade = (n2) => {
      const q = Math.max(0, Math.min(1, (n2 - t1) / 1400));
      trail.setStyle({ opacity: 0.75 * (1 - q) }); dot.setStyle({ radius: 6 + 10 * q, fillOpacity: 1 - q, opacity: 1 - q });
      if (q < 1) return requestAnimationFrame(fade);
      animLayer.removeLayer(trail); animLayer.removeLayer(dot); anims--;
    };
    requestAnimationFrame(fade);
  };
  requestAnimationFrame(step);
}
/* stała trasa tylko dla pakietu wybranego z listy */
function draw() {
  if (!map) return;
  drawNodes();
  layer.clearLayers();
  const sel = O.sel != null ? O.list.find((p) => p.id === O.sel) : null;
  if (sel) { if (map.hasLayer(nodeLayer)) map.removeLayer(nodeLayer); } else if (!map.hasLayer(nodeLayer)) nodeLayer.addTo(map);
  if (!sel || !sel.flood || !sel.path.length) return;
  const me = myPos(), { pts, approx } = locate(sel, me);
  const line = pts.map((x) => [x.c.lat, x.c.lon]); if (me) line.push([me.lat, me.lon]);
  if (line.length < 2) return;
  L.polyline(line, { color: GROUPS[groupOf(sel.type)][1], weight: 5, opacity: 1, dashArray: approx ? '6 8' : null, interactive: false }).addTo(layer);
  for (const { code, c } of pts) L.circleMarker([c.lat, c.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#6FD3A4', fillOpacity: 1 }).addTo(layer)
    .bindTooltip(`${code.toUpperCase()} ${esc(c.name || '')}`, { permanent: true, direction: 'right', offset: [8, 0], className: 'ob-tip' });
  map.fitBounds(line, { padding: [40, 40], maxZoom: 13 });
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
  draw();
}
function schedule() { if (current() !== 'obserwator' || O.sel != null) return; clearTimeout(timer); timer = setTimeout(render, 300); }

export function renderObserwator() {
  ensureMap();
  loadConfig().then(() => { nodesCache = null; nodesSig = ''; if (current() === 'obserwator') drawNodes(); }).catch(() => {});
  setTimeout(() => { map.invalidateSize(); render(); }, 60);
  clearInterval(tick);
  tick = setInterval(() => { if (current() !== 'obserwator') { clearInterval(tick); return; } if (O.sel == null) render(); }, 5000);
}
export function initObserwator(o) {
  ({ toast, current } = o);
  $('obChips').innerHTML = [['all', 'Wszystkie'], ...Object.entries(GROUPS).map(([k, v]) => [k, v[0]])].map(([k, l]) => `<button data-of="${k}">${l}</button>`).join('');
  $('obChips').addEventListener('click', (e) => { const b = e.target.closest('[data-of]'); if (b) { O.filter = b.dataset.of; O.sel = null; render(); } });
  $('obPause').addEventListener('click', () => { O.paused = !O.paused; O.sel = null; render(); });
  $('obList').addEventListener('click', (e) => {
    if (e.target.closest('#obBack')) { O.sel = null; O.paused = false; fitted = false; nodesSig = ''; return render(); }
    const b = e.target.closest('[data-ob]'); if (!b) return;
    O.sel = O.sel === +b.dataset.ob ? null : +b.dataset.ob; O.paused = O.sel != null; $('obList').scrollTop = 0; render();
  });
}
