/* MeshSpeed — narzędzia LOS do repeatera (z każdego zaznaczonego punktu) i Zasięg LOS (z repeatera albo dowolnego punktu). */
import { addLocate } from './maploc.js';
import { R } from './radio.js';
import { nodeCode } from './protocol.js';
import { M, loadConfig, myPos } from './mapper.js';
import { losProfile, profileSvg, parseCoords } from './los.js';
import { $, esc, nf, fmtDist, store, darkTiles } from './util.js';

let toast = alert, current = () => '';
export function initLosUi(o) { ({ toast, current } = o); }

const VCOL = { ok: '#6FD3A4', warn: '#F2C27A', bad: '#FF7A66' };
const VTXT = { ok: 'LOS czysta', warn: 'LOS, strefa Fresnela przesłonięta', bad: 'brak LOS' };
const H = () => store.get('losH', { h: 10, hr: 1.5 });

/* repeatery z pozycją: kontakty radia + baza MeshCore Południe (te same dane co nodes.json) */
export function repeaters() {
  const out = new Map(), bytes = (R.dev && R.dev.pathBytes) || 2;
  for (const r of M.reps.values()) if (r.lat != null) out.set(r.id.slice(0, 8), { id: r.id, name: r.name || r.id.slice(0, 4).toUpperCase(), lat: r.lat, lon: r.lon, code: r.id.slice(0, 4).toUpperCase() });
  for (const c of R.contacts.values()) if (c.type === 2 && (c.lat || c.lon)) out.set(c.pubKey.slice(0, 8), { id: c.pubKey.slice(0, 16), name: c.name, lat: c.lat, lon: c.lon, code: nodeCode(c.pubKey, bytes) });
  return [...out.values()];
}

export function makeMap(el, onClick) {
  const map = L.map(el, { zoomControl: false, preferCanvas: true });
  addLocate(L, map, toast);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(map);
  const ctx = {};
  // przełączniki warstw: punkty repeaterów i ich nazwy
  const btn = (title, svg, key) => L.Control.extend({ options: { position: 'topright' }, onAdd: () => {
    const b = L.DomUtil.create('button', 'map-ico'); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.innerHTML = svg;
    const upd = () => { const on = store.get(key, true); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); };
    L.DomEvent.on(b, 'click', (e) => { L.DomEvent.stop(e); store.set(key, !store.get(key, true)); upd(); if (ctx.m && ctx.m.last) drawRepeaters(ctx.m, ...ctx.m.last); });
    upd(); return b; } });
  map.addControl(new (btn('Punkty repeaterów', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 9v12M8.5 21h7M8 6.5a5 5 0 0 0 0 7M16 6.5a5 5 0 0 1 0 7"/><circle cx="12" cy="10" r="1.5"/></svg>', 'losPts'))());
  map.addControl(new (btn('Nazwy repeaterów', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7V5h16v2M9 19h6M12 5v14"/></svg>', 'losNames'))());
  darkTiles(L).addTo(map);
  const me = myPos(); map.setView(me ? [me.lat, me.lon] : [49.8, 19.0], 10);
  const rl = L.layerGroup().addTo(map), work = L.layerGroup().addTo(map);
  map.on('click', (e) => onClick(e.latlng.lat, e.latlng.lng));
  ctx.m = { map, rl, work };
  return ctx.m;
}
function drawRepeaters(m, sel, onPick) {
  m.rl.clearLayers();
  m.last = [sel, onPick];
  const showPts = store.get('losPts', true), showNames = store.get('losNames', true);
  const labels = showNames && m.map.getZoom() >= 10;
  for (const r of repeaters()) {
    const on = sel && sel.id === r.id;
    if (!showPts && !on) continue; // punkty wyłączone — zostaje tylko wybrany repeater
    const mk = L.circleMarker([r.lat, r.lon], { radius: on ? 9 : 6, color: on ? '#F0F3F1' : '#0E1512', weight: 2, fillColor: on ? '#FF9F43' : '#6FD3A4', fillOpacity: 1 }).addTo(m.rl);
    if (labels || on) mk.bindTooltip(esc(r.name), { permanent: true, direction: 'right', offset: [6, 0], className: 'map-label' });
    mk.on('click', (e) => { L.DomEvent.stop(e); onPick(r); });
    // większe, niewidoczne pole dotyku wokół punktu (łatwiej trafić palcem)
    L.circleMarker([r.lat, r.lon], { radius: 20, stroke: false, fillOpacity: 0, fillColor: '#000' }).on('click', (e) => { L.DomEvent.stop(e); onPick(r); }).addTo(m.rl);
  }
}

/* ================= LOS do repeatera ================= */
let L1 = null, rpt = null, points = [], openIdx = -1, pendLos = null;
/* wejście z karty kratki / repeatera na mapie Mappera: gotowy repeater (i punkt) */
export function losPreset(rptId, pt) { pendLos = { rptId, pt }; }
const byId = (id) => repeaters().find((r) => r.id.slice(0, 8) === String(id).slice(0, 8));
export function renderLos() {
  loadConfig();
  if (!L1) {
    L1 = makeMap('losMap', addPoint);
    L1.map.on('zoomend', () => drawRepeaters(L1, rpt, pickRpt));
    const h = H(); $('losH').value = h.h; $('losHr').value = h.hr;
  }
  setPanel('losPanel', store.get('losPanelOpen', true));
  setTimeout(() => {
    L1.map.invalidateSize(); drawRepeaters(L1, rpt, pickRpt);
    if (pendLos) {
      const { rptId, pt } = pendLos, r = byId(rptId); pendLos = null;
      if (!r) return toast('Ten repeater nie ma znanej pozycji');
      points = []; openIdx = -1; L1.work.clearLayers(); pickRpt(r);
      if (pt) { addPoint(pt.lat, pt.lon); L1.map.fitBounds(L.latLngBounds([[r.lat, r.lon], [pt.lat, pt.lon]]).pad(0.25), { maxZoom: 14 }); } else L1.map.setView([r.lat, r.lon], 11);
    }
  }, 60);
  renderLosPanel();
}
function pickRpt(r) {
  rpt = r; $('losRpt').value = r.name; $('losRptList').innerHTML = '';
  $('losSub').textContent = `${r.name} · dotykaj mapę, żeby dodać punkty`;
  drawRepeaters(L1, rpt, pickRpt);
  const old = points; points = []; openIdx = -1; L1.work.clearLayers();
  for (const p of old) addPoint(p.lat, p.lon); // przelicz punkty dla nowego repeatera
  renderLosPanel();
}
$('losRpt').addEventListener('input', () => {
  const q = $('losRpt').value.trim().toLowerCase();
  if (!q) { $('losRptList').innerHTML = ''; return; }
  const list = repeaters().filter((r) => r.name.toLowerCase().includes(q) || r.id.startsWith(q)).slice(0, 8);
  $('losRptList').innerHTML = list.map((r) => `<div class="node click" data-losr="${r.id}"><span class="code">${esc(r.code)}</span><span class="n-mid"><span class="n-name">${esc(r.name)}</span></span></div>`).join('') || '<p class="empty">Brak repeatera z pozycją o tej nazwie.</p>';
});
$('losRptList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-losr]'); if (!b) return;
  const r = repeaters().find((x) => x.id === b.dataset.losr); if (!r) return;
  pickRpt(r); L1.map.setView([r.lat, r.lon], 11);
});
for (const id of ['losH', 'losHr']) $(id).addEventListener('change', () => {
  store.set('losH', { h: +$('losH').value || 0, hr: +$('losHr').value || 0 });
  if (rpt) pickRpt(rpt);
});

let queue = Promise.resolve();
function addPoint(lat, lon) {
  if (!rpt) { toast('Najpierw wybierz repeater — wpisz nazwę albo dotknij go na mapie'); return; }
  const p = { lat, lon, prof: null, err: null };
  points.push(p);
  p.mk = L.circleMarker([lat, lon], { radius: 7, color: '#F0F3F1', weight: 2, fillColor: '#A9B8B0', fillOpacity: 1 }).addTo(L1.work);
  p.mk.on('click', (e) => { L.DomEvent.stop(e); openIdx = points.indexOf(p); renderLosPanel(); });
  renderLosPanel();
  const h = +$('losH').value || 0, hr = +$('losHr').value || 0, r = rpt;
  queue = queue.then(async () => {
    try { p.prof = await losProfile(r, p, h, hr, (k, n) => { $('losStatus').textContent = `Pobieram teren: ${k}/${n} kafelków…`; }); }
    catch (e) { p.err = e.message; }
    $('losStatus').textContent = '';
    if (!points.includes(p) || rpt !== r) return;
    const col = p.prof ? VCOL[p.prof.verdict] : '#A9B8B0';
    p.mk.setStyle({ fillColor: col });
    p.line = L.polyline([[r.lat, r.lon], [lat, lon]], { color: col, weight: 2.5, opacity: 0.9, dashArray: '8 6', interactive: false }).addTo(L1.work);
    openIdx = points.indexOf(p);
    renderLosPanel();
  });
}
$('losAdd').addEventListener('click', () => {
  const c = parseCoords($('losCoord').value);
  if (!c) return toast('Wpisz współrzędne, np. 49.8652, 18.9959');
  addPoint(c.lat, c.lon); L1.map.panTo([c.lat, c.lon]); $('losCoord').value = '';
});
$('losClear').addEventListener('click', () => { points = []; openIdx = -1; L1.work.clearLayers(); renderLosPanel(); });
$('losPts').addEventListener('click', (e) => { const b = e.target.closest('[data-lp]'); if (b) { openIdx = +b.dataset.lp; renderLosPanel(); const p = points[openIdx]; L1.map.panTo([p.lat, p.lon]); } });

function renderLosPanel() {
  const p = points[openIdx];
  if (p && p.prof) {
    const f = p.prof, w = f.pts[f.worst];
    const txt = f.verdict === 'bad' ? `Brak LOS: teren przesłania linię o ${nf(-f.minClear, 0)} m, ${fmtDist(w.d)} od repeatera`
      : f.verdict === 'warn' ? `LOS optyczna, ale strefa Fresnela przesłonięta (najciaśniej ${nf(100 * f.minRatio, 0)}%)` : `LOS czysta: wolne co najmniej 60% pierwszej strefy Fresnela (min. ${nf(100 * f.minRatio, 0)}%)`;
    $('losOut').innerHTML = `<div class="verdict ${f.verdict}">${txt}</div>${profileSvg(f, esc(rpt.name), 'punkt ' + (openIdx + 1))}
      <p class="muted small" style="margin:0">Odległość ${fmtDist(f.D)} · tłumienie w wolnej przestrzeni ${nf(f.fspl, 1)} dB${f.diffLoss > 0.5 ? `, z przeszkodą ok. ${nf(f.fspl + f.diffLoss, 1)} dB` : ''} · repeater ${Math.round(f.pts[0].e)} m n.p.m. + ${$('losH').value} m · punkt ${Math.round(f.pts[f.pts.length - 1].e)} m n.p.m. + ${$('losHr').value} m. Model bez zabudowy i lasu.</p>`;
  } else if (p && p.err) $('losOut').innerHTML = `<p class="verdict bad">${esc(p.err)}</p>`;
  else $('losOut').innerHTML = rpt ? (points.length ? '' : '<p class="muted small">Dotknij mapę albo wpisz współrzędne, żeby dodać punkt.</p>') : '';
  $('losPts').innerHTML = points.map((q, i) => `<div class="node click${i === openIdx ? ' sel' : ''}" data-lp="${i}"><span class="code" style="color:${q.prof ? VCOL[q.prof.verdict] : 'var(--muted)'}">${i + 1}</span><span class="n-mid"><span class="n-name">${q.prof ? VTXT[q.prof.verdict] : q.err ? 'błąd' : 'liczę…'}</span><span class="n-sub">${q.lat.toFixed(5)}, ${q.lon.toFixed(5)}${q.prof ? ' · ' + fmtDist(q.prof.D) : ''}</span></span></div>`).join('');
  $('losClear').hidden = !points.length;
}

/* chowanie panelu pod mapą — mapa zajmuje wtedy cały ekran */
const hooks = {};
/* inne ekrany z panelem pod mapą (Obserwator): własny opis zwiniętego panelu i dopasowanie mapy */
export function panelHook(id, h) { hooks[id] = h; }
export function setPanel(id, open) {
  const p = $(id); if (!p) return;
  p.classList.toggle('collapsed', !open);
  const b = p.querySelector('.tp-toggle'); b.setAttribute('aria-expanded', String(open));
  b.querySelector('.tp-lbl').textContent = open ? 'Schowaj panel' : 'Pokaż panel';
  let sum = p.querySelector('.tp-sum');
  if (!open) {
    if (!sum) { sum = document.createElement('div'); sum.className = 'tp-sum'; p.appendChild(sum); }
    if (hooks[id] && hooks[id].html) sum.innerHTML = hooks[id].sum(); else sum.textContent = hooks[id] ? hooks[id].sum() : rpt ? `${rpt.name} · ${points.length} pkt.` : 'Wybierz repeater';
  } else if (sum) sum.remove();
  store.set(id + 'Open', open);
  if (hooks[id]) { setTimeout(() => hooks[id].resize(), 60); return; }
  if (id === 'losPanel' && L1) setTimeout(() => L1.map.invalidateSize(), 60);
}
document.addEventListener('click', (e) => { const b = e.target.closest('.tp-toggle'); if (b) setPanel(b.dataset.tp, $(b.dataset.tp).classList.contains('collapsed')); });
