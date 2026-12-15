/* MeshSpeed — narzędzia LOS z Mappera SF6 w Narzędziach: „Co tu słychać?”, „Nowy repeater” (z punktami pośrednimi)
   i „Zasięg LOS” (łączny zasięg 1–10 anten albo „Wspólny LOS”). Działają jak w Mapperze; obliczenia w los2.js. */
import { makeMap, repeaters, setPanel, panelHook, losPreset } from './ui-los.js';
import { myPos, repName, isCar, loadConfig } from './mapper.js';
import { P, D, PTS, filtered, periodRows, periodCut, colorFor, distM, loadPoints } from './mapdata.js';
import { profileSvg, parseCoords, geoDist } from './los.js';
import { WHO_LOS_KM, WHO_FAR_KM, whoSuggest, whoSites, planRun, relayRun, cmpRelay, foxRun, profilesAt, verdictName, tier, heightOf, heightSet, setHeight, gridBounds, FOX_MAX, FOX_EXCL_MAX, FOX_COLORS, FOX_EXCL_COLOR } from './los2.js';
import { $, esc, nf, fmtDist, plural, store } from './util.js';

let toast = () => {}, go = () => {}, current = () => '';
const VC = { ok: '#6FD3A4', warn: '#F2C27A', bad: '#FF7A66' };
const LST = { ok: { color: '#34d399', weight: 3.5, opacity: 0.95, dashArray: null }, warn: { color: '#F2C27A', weight: 2.8, opacity: 0.9, dashArray: '9 6' }, bad: { color: '#FF7A66', weight: 1.6, opacity: 0.6, dashArray: '2 6' } };
const sgn = (v) => `${v > 0 ? '+' : ''}${nf(v, 1)}`.replace('-', '−');
const reps = () => repeaters().filter((r) => !isCar(r.id));
const repBy = (id) => reps().find((r) => r.id.slice(0, 8) === String(id).slice(0, 8));
const pin = (txt, cls = '') => L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="lt-pin ${cls}"><i>${txt}</i></div>` });
const row = (v, name, sub, val, attr = '') => `<button class="lt-row" ${attr}><i style="background:${VC[v] || v}"></i><span><b>${name}</b><small>${sub}</small></span>${val ? `<em>${val}</em>` : ''}</button>`;
const verdict = (v, t) => `<div class="lt-verdict ${v}">${t}</div>`;
const profBlock = (p, title, left, right) => `${verdict(p.verdict, `${title}: ${verdictName(p.verdict)}`)}${profileSvg(p, left, right)}<p class="muted small" style="margin:0">Odległość ${fmtDist(p.D)} · tłumienie w wolnej przestrzeni <b>${nf(p.fspl, 1)} dB</b>${p.diffLoss > 0.5 ? `, z przeszkodą ok. <b>${nf(p.fspl + p.diffLoss, 1)} dB</b>` : ''}.</p>`;
function drawReps(m, colorOf, onPick) {
  m.rl.clearLayers();
  const names = store.get('losNames', true) && m.map.getZoom() >= 10, pts = store.get('losPts', true);
  for (const r of reps()) {
    const c = colorOf ? colorOf(r) : null;
    if (!pts && !c) continue;
    const mk = L.circleMarker([r.lat, r.lon], { radius: c ? 8 : 6, color: c ? '#F0F3F1' : '#0E1512', weight: 2, fillColor: c || '#F0F3F1', fillOpacity: 1, bubblingMouseEvents: !onPick }).addTo(m.rl);
    if (names || c) mk.bindTooltip(esc(r.name), { permanent: true, direction: 'right', offset: [6, 0], className: 'map-label' });
    if (onPick) { mk.on('click', () => onPick(r)); L.circleMarker([r.lat, r.lon], { radius: 20, stroke: false, fillOpacity: 0, fillColor: '#000', bubblingMouseEvents: false }).on('click', () => onPick(r)).addTo(m.rl); }
  }
}
const fit = (m, pts, maxZoom = 13) => { const b = L.latLngBounds(pts); if (b.isValid()) m.map.fitBounds(b.pad(0.12), { maxZoom, paddingBottomRight: [0, 10] }); };
async function ensurePoints() { if (!D.loadedOnce) { try { await loadPoints(true); } catch { /* bez sieci: pomiary z pamięci */ } } else loadPoints(); }
const herePos = () => { const p = myPos(); if (!p) toast('Nie znam Twojej pozycji — włącz lokalizację w telefonie'); return p; };
function openUrl(url) { const Cap = window.Capacitor; if (Cap && Cap.isNativePlatform && Cap.isNativePlatform()) Cap.registerPlugin(Cap.getPlatform() === 'ios' ? 'MeshLive' : 'MeshCar').openUrl({ url }).catch(() => window.open(url, '_blank')); else window.open(url, '_blank', 'noopener'); }

/* ================= Sprawdź zasięg (dawniej „Co tu słychać?”) ================= */
let C = null, ctTok = 0, ctPt = null, ctPend = null;
export function cotuPreset(pt) { ctPend = pt; }
export function renderCotu() {
  loadConfig(); ensurePoints();
  if (!C) { C = makeMap('ctMap', (lat, lon) => whoHere({ lat, lon })); C.sites = L.layerGroup().addTo(C.map); C.map.on('zoomend', () => drawReps(C, null, null)); }
  setPanel('ctPanel', store.get('ctPanelOpen', true));
  setTimeout(() => { C.map.invalidateSize(); drawReps(C, null, null); if (ctPend) { const p = ctPend; ctPend = null; C.map.setView([p.lat, p.lon], 13); whoHere(p); } }, 60);
}
function whoRadius(lat) { const mpp = 156543.03392 * Math.cos(lat * Math.PI / 180) / 2 ** C.map.getZoom(); return Math.max(1000, Math.min(3000, Math.round(mpp * 28 / 100) * 100)); }
/* „Sprawdź zasięg”: companion zawsze z anteną 2 m. Najpierw szacunek z rzeźby terenu — najbliższe możliwe repeatery
   (do 8 w promieniu 25 km, dalej do 150 km tylko z LOS) — potem, jeśli są, pomiary Mappera z okolicy. */
const CT_HR = 2;
async function whoHere(pt) {
  const tok = ++ctTok, alive = () => tok === ctTok && current() === 'cotu';
  ctPt = pt; C.work.clearLayers(); C.sites.clearLayers(); $('ctSites').innerHTML = ''; $('ctStatus').textContent = '';
  L.marker([pt.lat, pt.lon], { icon: pin('?'), interactive: false, keyboard: false }).addTo(C.work);
  const lines = L.layerGroup().addTo(C.work);
  $('ctOut').innerHTML = '<p class="muted small" style="margin:0">Liczę zasięg z anteny 2 m…</p>';
  let est = '', meas = '';
  const show = () => { if (alive()) $('ctOut').innerHTML = est + meas; };
  const draw = (S) => {
    lines.clearLayers();
    const near = S.near.slice(0, 8), okN = near.filter((r) => r.prof.verdict === 'ok').length;
    let x = '';
    if (near.length) {
      const best = near[0];
      x += okN ? verdict('ok', `<b>${okN} ${plural(okN, 'repeater', 'repeatery', 'repeaterów')} z czystą LOS</b> · najbliższy ${esc(near.filter((r) => r.prof.verdict === 'ok').sort((a2, b2) => a2.D - b2.D)[0].name)}, ${fmtDist(near.filter((r) => r.prof.verdict === 'ok').sort((a2, b2) => a2.D - b2.D)[0].D)}`)
        : verdict(tier(best.prof.verdict) === 1 ? 'warn' : 'bad', tier(best.prof.verdict) === 1 ? `<b>Bez czystej LOS</b> — najlepiej: ${esc(best.name)}, ${fmtDist(best.D)} (strefa Fresnela przesłonięta)` : `<b>Żaden repeater do ${WHO_LOS_KM} km nie ma LOS</b> z anteny 2 m. Najbliższy: ${esc(near.slice().sort((a2, b2) => a2.D - b2.D)[0].name)}, ${fmtDist(Math.min(...near.map((r) => r.D)))}.`);
      x += `<span class="label">NAJBLIŻSZE MOŻLIWE REPEATERY · DO ${WHO_LOS_KM} KM</span><div class="card lt-list">${near.map((r) => row(r.prof.verdict, esc(r.name), `${fmtDist(r.D)} · ${verdictName(r.prof.verdict)}`, r.prof.verdict === 'bad' ? '' : `≈ ${nf(r.loss, 0)} dB`, `data-ct-los="${esc(r.id)}"`)).join('')}</div>`;
    } else x += verdict('bad', S.hasAny ? (S.nearCount ? 'Nie udało się policzyć LOS dla pobliskich repeaterów.' : `Brak znanych repeaterów w promieniu ${WHO_LOS_KM} km.`) : `Brak znanych repeaterów w promieniu ${WHO_FAR_KM} km.`);
    if (S.far.length) x += `<span class="label">DALEJ, Z LOS (DO ${WHO_FAR_KM} KM)</span><div class="card lt-list">${S.far.map((r) => row(r.verdict, esc(r.name), `${fmtDist(r.D)} · ${verdictName(r.verdict)}`, '', `data-ct-los="${esc(r.id)}"`)).join('')}</div>`;
    est = x;
    for (const r of [...near, ...S.far]) {
      const v = r.prof ? r.prof.verdict : r.verdict;
      L.polyline([[pt.lat, pt.lon], [r.lat, r.lon]], { interactive: false, ...LST[v] }).bindTooltip(fmtDist(r.D), { permanent: true, direction: 'center', className: 'map-label' }).addTo(lines);
    }
    show();
  };
  // pomiary Mappera z okolicy (promień 1–3 km, zależnie od zbliżenia) — osobna sekcja pod szacunkiem
  const measure = async () => {
    if (!D.loadedOnce) { await ensurePoints(); if (!alive()) return; }
    const R0 = whoRadius(pt.lat), agg = new Map(); let miss = 0, total = 0;
    for (const p of filtered()) {
      if (distM([pt.lat, pt.lon], [p[P.LAT], p[P.LON]]) > R0) continue;
      total++;
      if (p[P.RPT] === null) { miss++; continue; }
      let a = agg.get(p[P.RPT]); if (!a) agg.set(p[P.RPT], a = { n: 0, best: -1e9, sum: 0 });
      a.n++; a.sum += p[P.SNR]; a.best = Math.max(a.best, p[P.SNR]);
    }
    if (!total) return;
    const list = [...agg].sort((a, b) => b[1].best - a[1].best), rTxt = R0 % 1000 === 0 ? R0 / 1000 + ' km' : nf(R0 / 1000, 1) + ' km';
    meas = `<span class="label">Z POMIARÓW MAPPERA · PROMIEŃ ${rTxt.toUpperCase()} · ${total} ${plural(total, 'POMIAR', 'POMIARY', 'POMIARÓW')}</span>`
      + (list.length ? `<div class="card lt-list">${list.slice(0, 8).map(([id, a]) => { const r = repBy(id); return row(colorFor(a.best, 'snr'), esc(repName(id)), `${a.n} ${plural(a.n, 'pomiar', 'pomiary', 'pomiarów')} · śr. ${sgn(a.sum / a.n)} dB${r ? ' · ' + fmtDist(geoDist(pt.lat, pt.lon, r.lat, r.lon)) : ''}`, `${sgn(a.best)} dB`, r ? `data-ct-los="${esc(id)}"` : 'disabled'); }).join('')}</div>`
        : `<p class="muted small" style="margin:0">${miss} ${plural(miss, 'pomiar', 'pomiary', 'pomiarów')} bez odpowiedzi — nic tu nie słychać.</p>`);
    show();
  };
  measure();
  try {
    const S = await whoSuggest(pt, reps(), CT_HR, alive, (part) => { draw(part); $('ctStatus').textContent = `Sprawdzam repeatery dalej (do ${WHO_FAR_KM} km)…`; });
    if (!S || !alive()) return;
    draw(S); $('ctStatus').textContent = '';
    const pts = [[pt.lat, pt.lon], ...S.near.slice(0, 8).map((r) => [r.lat, r.lon]), ...S.far.map((r) => [r.lat, r.lon])];
    if (pts.length > 1) fit(C, pts);
    if (!S.near.some((r) => r.prof.verdict === 'ok')) sites(pt, CT_HR, tok, alive);
  } catch (e) { if (alive()) { $('ctStatus').textContent = 'Nie udało się sprawdzić repeaterów: ' + e.message; } }
}
async function sites(pt, hr, tok, alive) {
  const H = Math.max(2, +store.get('nrCfg', {}).h || 10), box = $('ctSites'), HEAD = '<span class="label">GDZIE POSTAWIĆ REPEATER</span>';
  const msg = (t) => { if (alive()) box.innerHTML = HEAD + `<p class="muted small" style="margin:0">${t}</p>`; };
  try {
    const S = await whoSites(pt, reps(), H, hr, alive, msg); if (!S || !alive()) return;
    if (S.none) return msg(S.none);
    const st = (v) => (v === 'ok' ? { weight: 3, opacity: 0.9, dashArray: null } : { weight: 2.6, opacity: 0.85, dashArray: '9 6' }), vt = (v) => (v === 'ok' ? 'LOS czysta' : 'strefa Fresnela przesłonięta');
    const mark = (p, lbl) => L.marker([p.lat, p.lon], { icon: pin(lbl, 'site'), keyboard: false, interactive: false }).addTo(C.sites);
    const btn = (p) => `<button class="btn" data-ct-plan="${p.lat.toFixed(6)},${p.lon.toFixed(6)}">Sprawdź w „Nowy repeater”</button>`;
    let h = HEAD; const all = [[pt.lat, pt.lon]];
    if (S.items.length) {
      S.items.forEach((it, i) => {
        L.polyline([[pt.lat, pt.lon], [it.lat, it.lon]], { interactive: false, color: '#F2C27A', ...st(it.p1.verdict) }).addTo(C.sites);
        L.polyline([[it.lat, it.lon], [it.rep.lat, it.rep.lon]], { interactive: false, color: '#a78bfa', ...st(it.p2.verdict) }).addTo(C.sites);
        mark(it, i + 1); all.push([it.lat, it.lon], [it.rep.lat, it.rep.lon]);
        h += `<div class="card lt-site"><b>Miejsce ${i + 1} · ${Math.round(it.e)} m n.p.m.</b><small>${fmtDist(it.D1)} od tego miejsca (${vt(it.p1.verdict)}) → ${esc(it.rep.name)} ${fmtDist(it.D2)} (${vt(it.p2.verdict)})</small>${btn(it)}</div>`;
      });
      h += `<p class="muted small" style="margin:0">Jeden nowy repeater w takim miejscu da tu zasięg i połączy się z siecią. Maszt ${H} m (jak w „Nowy repeater”), odbiornik ${nf(hr, 1)} m. Szacunek bez zabudowy i lasu — obejrzyj miejsce w terenie.</p>`;
    } else if (S.pairs.length) {
      S.pairs.forEach((p, i) => {
        L.polyline([[pt.lat, pt.lon], [p.A.lat, p.A.lon]], { interactive: false, color: '#F2C27A', ...st(p.A.p1.verdict) }).addTo(C.sites);
        L.polyline([[p.A.lat, p.A.lon], [p.B.lat, p.B.lon]], { interactive: false, color: '#F2C27A', ...st(p.pab.verdict) }).addTo(C.sites);
        L.polyline([[p.B.lat, p.B.lon], [p.rep.lat, p.rep.lon]], { interactive: false, color: '#a78bfa', ...st(p.p2.verdict) }).addTo(C.sites);
        mark(p.A, `${i + 1}A`); mark(p.B, `${i + 1}B`); all.push([p.A.lat, p.A.lon], [p.B.lat, p.B.lon], [p.rep.lat, p.rep.lon]);
        h += `<div class="card lt-site"><b>Para ${i + 1}: dwa repeatery</b><small>A · ${Math.round(p.A.e)} m n.p.m., ${fmtDist(p.A.D1)} od tego miejsca (${vt(p.A.p1.verdict)})<br>B · ${Math.round(p.B.e)} m n.p.m., ${fmtDist(p.DAB)} od A (${vt(p.pab.verdict)}) → ${esc(p.rep.name)} ${fmtDist(p.D2)} (${vt(p.p2.verdict)})</small>${btn(p.A)}</div>`;
      });
      h += '<p class="muted small" style="margin:0">Pojedynczy repeater nie wystarczy: punkt A daje zasięg temu miejscu, punkt B przekazuje sygnał do istniejącej sieci.</p>';
    } else h += `<p class="muted small" style="margin:0">Z ${S.vis} punktów widać to miejsce, ale żaden (ani para) nie łączy się z istniejącym repeaterem w zasięgu 40 km. Spróbuj wyższego masztu w „Nowy repeater”.</p>`;
    box.innerHTML = h; if (all.length > 1) fit(C, all);
  } catch (e) { msg('Nie udało się wyznaczyć miejsc: ' + esc(e.message)); }
}

/* ================= Nowy repeater ================= */
let Nw = null, nrTok = 0, nrPl = null, nrRes = null, nrRelay = null, nrRelayMsg = '', nrShowBad = false, nrPend = null, nrMk = null, nrT = 0, rlTok = 0;
const nrCfg = () => ({ h: 10, hr: 2, r: 50, near: 40, relayKm: 15, hopKm: 100, ...store.get('nrCfg', {}) });
export function nowyPreset(pt) { nrPend = pt; }
export function renderNowy() {
  loadConfig(); ensurePoints();
  if (!Nw) {
    Nw = makeMap('nrMap', (lat, lon) => planAt({ lat, lon })); Nw.vis = L.layerGroup().addTo(Nw.map); Nw.lines = L.layerGroup().addTo(Nw.map); Nw.relay = L.layerGroup().addTo(Nw.map); Nw.hl = L.layerGroup().addTo(Nw.map);
    Nw.map.on('zoomend', () => drawReps(Nw, null, null));
    const c = nrCfg(); $('nrH').value = c.h; $('nrHr').value = c.hr; $('nrR').value = c.r; $('nrNear').value = c.near;
  }
  setPanel('nrPanel', store.get('nrPanelOpen', true));
  setTimeout(() => { Nw.map.invalidateSize(); drawReps(Nw, null, null); if (nrPend) { const p = nrPend; nrPend = null; Nw.map.setView([p.lat, p.lon], 12); planAt(p); } }, 60);
}
function planAt(pt) {
  nrPl = { lat: pt.lat, lon: pt.lon };
  if (!nrMk) { nrMk = L.marker([pt.lat, pt.lon], { icon: pin('N', 'new'), draggable: true, keyboard: false, zIndexOffset: 800 }).addTo(Nw.map); nrMk.on('dragend', () => { const q = nrMk.getLatLng(); planAt({ lat: q.lat, lon: q.lng }); }); }
  else nrMk.setLatLng([pt.lat, pt.lon]);
  $('nrSub').textContent = `${pt.lat.toFixed(5)}, ${pt.lon.toFixed(5)} · punkt można przeciągać`;
  clearTimeout(nrT); nrT = setTimeout(planGo, 150);
}
async function planGo() {
  const pl = nrPl; if (!pl) return;
  const tok = ++nrTok, alive = () => tok === nrTok && nrPl === pl;
  const c = { ...nrCfg(), h: Math.max(1, +$('nrH').value || 10), hr: Math.max(0, +$('nrHr').value || 0), r: +$('nrR').value, near: +$('nrNear').value }; store.set('nrCfg', c);
  nrRes = null; nrRelay = null; nrRelayMsg = ''; rlTok++; Nw.vis.clearLayers(); Nw.lines.clearLayers(); Nw.relay.clearLayers(); Nw.hl.clearLayers(); $('nrDetail').innerHTML = ''; $('nrRelay').innerHTML = '';
  const st = (t) => { if (alive()) $('nrStatus').textContent = t; };
  st('Pobieram teren…');
  try {
    const measured = periodRows().map((p) => [p[P.LAT], p[P.LON], p[P.RPT] === null]);
    const R0 = await planRun(pl, reps(), measured, c.h, c.hr, c.r, c.near, alive, (k, n) => st(`Pobieram teren: ${k}/${n} kafelków…`), st);
    if (!R0 || !alive()) return;
    nrRes = R0;
    for (const p of R0.grid.patches) L.polygon(p.rings, { interactive: false, color: '#a78bfa', weight: 1.4, opacity: 0.85, fillColor: '#a78bfa', fillOpacity: 0.24 }).addTo(Nw.vis);
    st(`Antena nowego repeatera ${c.h} m, odbiornik ${nf(c.hr, 1)} m · grunt ${Math.round(R0.e0)} m n.p.m. (kulminacja w promieniu 75 m)`);
    renderPlan();
    const good = R0.links.filter((l) => l.prof.verdict !== 'bad');
    fit(Nw, good.length ? [[pl.lat, pl.lon], ...good.map((l) => [l.lat, l.lon])] : gridBounds(R0.grid, [[pl.lat, pl.lon]]));
    if (!good.length) relayGo();
  } catch (e) { if (alive()) { $('nrStatus').textContent = ''; $('nrOut').innerHTML = verdict('bad', 'Nie udało się: ' + esc(e.message)); } }
}
function renderPlan() {
  const R0 = nrRes, pl = nrPl; if (!R0 || !pl) return;
  Nw.lines.clearLayers(); Nw.hl.clearLayers();
  const ok = R0.links.filter((l) => l.prof.verdict === 'ok'), warn = R0.links.filter((l) => l.prof.verdict === 'warn'), bad = R0.links.filter((l) => l.prof.verdict === 'bad');
  const shown = R0.links.filter((l) => nrShowBad || l.prof.verdict !== 'bad');
  for (const l of shown) L.polyline([[pl.lat, pl.lon], [l.lat, l.lon]], { interactive: false, ...LST[l.prof.verdict] }).addTo(Nw.lines);
  const best = [...ok, ...warn].sort((a, b) => (a.prof.verdict === b.prof.verdict ? a.loss - b.loss : a.prof.verdict === 'ok' ? -1 : 1)).slice(0, 3), n = R0.links.length;
  $('nrOut').innerHTML = verdict(ok.length ? 'ok' : warn.length ? 'warn' : 'bad', `W promieniu ${R0.nearKm} km: ${n} ${plural(n, 'repeater', 'repeatery', 'repeaterów')} — LOS czysta: ${ok.length}, strefa Fresnela przesłonięta: ${warn.length}, brak LOS: ${bad.length}`)
    + `<p class="small" style="margin:0">${best.length ? 'Najlepsze łącza: ' + best.map((l) => `<b>${esc(l.name)}</b> (${fmtDist(l.D)}, ≈ ${nf(l.loss, 0)} dB)`).join(' · ') : 'Żaden istniejący repeater nie jest w zasięgu widoczności w tym promieniu — nowy węzeł byłby odizolowany.'}</p>`
    + `<p class="small" style="margin:0">Widoczne z punktu: <b>${nf(R0.share, 0)}%</b> obszaru w promieniu ${R0.radiusKm} km (${nf(R0.area, R0.area < 10 ? 1 : 0)} km²); najdalszy widoczny punkt: ${fmtDist(R0.far.reach)} (${Math.round(R0.far.az)}°).</p>`
    + (R0.measured ? `<p class="small" style="margin:0">Zmierzone miejsca w tym promieniu: ${R0.measured}. Z nowego punktu widać: <b>${R0.seenHit}</b> z odpowiedzią repeaterów i <b>${R0.seenMiss}</b> bez odpowiedzi${R0.totalMiss ? ` (z ${R0.totalMiss} takich miejsc)` : ''}.</p>` : '')
    + `<span class="label">REPEATERY W ZASIĘGU WIDOCZNOŚCI (DO ${R0.nearKm} KM)</span>`
    + (shown.length ? `<div class="card lt-list">${shown.slice(0, 40).map((l) => row(l.prof.verdict, esc(l.name), `${fmtDist(l.D)} · ${verdictName(l.prof.verdict)} · min. ${nf(100 * l.prof.minRatio, 0)}% Fresnela`, `≈ ${nf(l.loss, 0)} dB`, `data-nr-link="${esc(l.id)}"`)).join('')}</div>` : '<p class="muted small" style="margin:0">Brak.</p>')
    + (bad.length ? `<button class="row-btn" id="nrBad">${nrShowBad ? 'Ukryj' : 'Pokaż też'} bez LOS (${bad.length})</button>` : '');
  renderRelay();
}
function renderRelay() {
  const R0 = nrRes; if (!R0) return;
  const c = nrCfg(), RR = nrRelay, linked = R0.links.some((l) => l.prof.verdict !== 'bad'), opt = (list, v) => list.map((k) => `<option value="${k}"${k === +v ? ' selected' : ''}>${k} km</option>`).join('');
  let h = (linked ? '<span class="label">PUNKTY POŚREDNIE (KOLEJNY REPEATER)</span>' : verdict('bad', `Brak LOS do żadnego istniejącego repeatera w promieniu ${R0.nearKm} km.`) + '<span class="label">PUNKTY POŚREDNIE — WIDAĆ Z NICH NOWY PUNKT I ISTNIEJĄCY REPEATER</span>')
    + `<div class="tp-grid"><label>Szukaj w promieniu<select id="rlKm">${opt([10, 15, 20, 30, 50], c.relayKm)}</select></label><label>Repeatery do<select id="rlHop">${opt([40, 70, 100], c.hopKm)}</select></label></div><button class="btn" id="rlGo">${RR ? 'Szukaj ponownie' : 'Szukaj punktów pośrednich'}</button><p class="muted small" id="rlStatus" style="margin:0">${esc(nrRelayMsg)}</p>`;
  if (RR && RR.items) {
    const ord = relayOrder(), maxE = Math.max(...RR.items.map((i) => i.e)), vt = (v) => (v === 'ok' ? 'LOS czysta' : 'strefa Fresnela przesłonięta');
    h += `<div class="seg" role="group" aria-label="Sortowanie"><button data-rl-sort="link" class="${RR.sort !== 'elev' ? 'on' : ''}">Najlepsze łącze</button><button data-rl-sort="elev" class="${RR.sort === 'elev' ? 'on' : ''}">Najwyżej</button></div><div class="card lt-list">`
      + ord.slice(0, 10).map((it) => row(it.p1.verdict === 'ok' && it.p2.verdict === 'ok' ? 'ok' : 'warn', `Punkt ${it.n} · ${Math.round(it.e)} m n.p.m.${it.e === maxE ? ' · najwyższy' : ''}`, `${it.prom > 20 ? `ok. ${Math.round(it.prom)} m ponad otoczeniem · ` : ''}${fmtDist(it.D1)} od nowego (${vt(it.p1.verdict)}) → ${esc(it.rep.name)} ${fmtDist(it.D2)} (${vt(it.p2.verdict)})`, `≈ ${nf(it.maxLoss, 0)} dB`, `data-rl="${it.n}"`)).join('')
      + `</div><p class="muted small" style="margin:0">Najpierw czysta LOS na obu odcinkach, potem najmniejsze tłumienie (dB dotyczy słabszego odcinka). Przebadano ${RR.peaks} wysokich punktów, z ${RR.visible} widać nowe miejsce. Model nie widzi zabudowy ani lasu — sprawdź w terenie.</p>`;
  }
  $('nrRelay').innerHTML = h;
}
const relayOrder = () => (nrRelay && nrRelay.items ? [...nrRelay.items].sort(nrRelay.sort === 'elev' ? (a, b) => b.e - a.e : cmpRelay) : []);
function drawRelay() {
  Nw.relay.clearLayers(); const g = nrRes && nrRes.gP; if (!g) return;
  const st = (v) => (v === 'ok' ? { weight: 3, opacity: 0.9, dashArray: null } : { weight: 2.6, opacity: 0.85, dashArray: '9 6' });
  for (const it of relayOrder().slice(0, 10)) {
    L.polyline([[g.lat, g.lon], [it.lat, it.lon]], { interactive: false, color: '#F2C27A', ...st(it.p1.verdict) }).addTo(Nw.relay);
    L.polyline([[it.lat, it.lon], [it.rep.lat, it.rep.lon]], { interactive: false, color: '#a78bfa', ...st(it.p2.verdict) }).addTo(Nw.relay);
    L.marker([it.lat, it.lon], { icon: pin(it.n, 'site'), keyboard: false, zIndexOffset: 700 }).on('click', () => relayDetail(it.n)).addTo(Nw.relay);
  }
}
async function relayGo() {
  const R0 = nrRes, pl = nrPl; if (!R0) return;
  const tok = ++rlTok, alive = () => tok === rlTok && nrPl === pl && nrRes === R0, c = nrCfg();
  const km = +($('rlKm') && $('rlKm').value) || c.relayKm, hop = +($('rlHop') && $('rlHop').value) || c.hopKm; store.set('nrCfg', { ...c, relayKm: km, hopKm: hop });
  nrRelay = null; Nw.relay.clearLayers();
  const msg = (t) => { nrRelayMsg = t; const el = $('rlStatus'); if (el) el.textContent = t; };
  renderRelay(); msg('Pobieram teren wokół punktu…');
  try {
    const RR = await relayRun(R0, reps(), km, hop, alive, msg); if (!RR || !alive()) return;
    if (RR.msg) { nrRelayMsg = RR.msg; nrRelay = null; return renderRelay(); }
    nrRelay = RR; nrRelayMsg = ''; drawRelay(); renderRelay();
  } catch (e) { if (alive()) { nrRelayMsg = 'Nie udało się: ' + e.message; renderRelay(); } }
}
function linkDetail(id) {
  const R0 = nrRes, pl = nrPl, l = R0 && R0.links.find((x) => x.id === id); if (!l) return;
  Nw.hl.clearLayers(); L.polyline([[pl.lat, pl.lon], [l.lat, l.lon]], { color: '#F0F3F1', weight: 6, opacity: 0.6, interactive: false }).addTo(Nw.hl);
  $('nrDetail').innerHTML = profBlock(l.prof, esc(l.name), 'nowy', 'repeater') + `<p class="muted small" style="margin:0">Antena nowego ${R0.h} m, ${esc(l.name)} ${l.hR} m${heightSet(l.id) ? '' : ' (wartość domyślna — prawdziwą wpiszesz w „Zasięg LOS”)'}.</p>`;
  fit(Nw, [[pl.lat, pl.lon], [l.lat, l.lon]]); $('nrDetail').scrollIntoView({ block: 'nearest' });
}
function relayDetail(n) {
  const it = nrRelay && nrRelay.items.find((x) => x.n === n), g = nrRes && nrRes.gP; if (!it || !g) return;
  Nw.hl.clearLayers();
  L.polyline([[g.lat, g.lon], [it.lat, it.lon], [it.rep.lat, it.rep.lon]], { color: '#F0F3F1', weight: 6, opacity: 0.6, interactive: false }).addTo(Nw.hl);
  $('nrDetail').innerHTML = verdict('ok', `Punkt ${n}: ${Math.round(it.e)} m n.p.m. (kulminacja w promieniu 75 m)`) + profBlock(it.p1, `Nowy repeater → punkt ${n}`, 'nowy', 'punkt') + profBlock(it.p2, `Punkt ${n} → ${esc(it.rep.name)}`, 'punkt', 'repeater')
    + `<div class="mc-btns"><button class="btn" data-rl-set="${n}">Ustaw tu nowy repeater</button><button class="btn" data-rl-osm="${it.lat.toFixed(6)},${it.lon.toFixed(6)}">Otwórz w OpenStreetMap</button></div><p class="muted small" style="margin:0">Współrzędne: ${it.lat.toFixed(6)}, ${it.lon.toFixed(6)}</p>`;
  $('nrDetail').scrollIntoView({ block: 'nearest' });
}

/* ================= Zasięg LOS (1–10 anten / Wspólny LOS) ================= */
const COV = { fill: '#dc2626', line: '#f87171', multi: '#7f1d1d' }, FOXC = { fill: '#e11d74', line: '#f472b6' };
let Zm = null, zsTok = 0, prTok = 0, zsPend = null;
const Z = { ids: [], excl: [], pts: new Map(), target: 'inc', common: false, n: null, radiusKm: 30, hr: 2, singles: true, showPts: false, box: null, res: null, stale: false, busy: false, addPt: false, boxPick: null, name: '' };
export function zasiegPreset(rptId) { zsPend = rptId; }
const ant = (id) => { if (Z.pts.has(id)) { const p = Z.pts.get(id); return { ...p, h: heightOf(id), snap: 25 }; } const r = repBy(id); return r ? { id: r.id, name: r.name, lat: r.lat, lon: r.lon, h: heightOf(r.id), snap: 75 } : null; };
const colorOfId = (id) => { const i = Z.ids.indexOf(id); return i >= 0 ? FOX_COLORS[i % FOX_COLORS.length] : Z.excl.includes(id) ? FOX_EXCL_COLOR : null; };
const zStatus = (t) => { $('zsStatus').textContent = t; };
export function renderZasieg() {
  loadConfig(); ensurePoints();
  if (!Zm) {
    Zm = makeMap('zsMap', zsMapTap);
    for (const k of ['fans', 'res', 'pts', 'box', 'prof', 'mk']) Zm[k] = L.layerGroup().addTo(Zm.map);
    Zm.map.on('zoomend', drawZ);
    const s = store.get('zsCfg', {}); Z.radiusKm = [10, 20, 30, 50, 100].includes(s.r) ? s.r : 30; Z.hr = s.hr ?? 2;
  }
  setPanel('zsPanel', store.get('zsPanelOpen', true));
  setTimeout(() => {
    Zm.map.invalidateSize();
    if (zsPend) { const r = repBy(zsPend); zsPend = null; if (r) { Z.ids = [r.id]; Z.excl = []; Z.common = false; Z.res = null; clearRes(); Zm.map.setView([r.lat, r.lon], 10); } else toast('Ten repeater nie ma znanej pozycji'); }
    drawZ(); renderCtl(); renderOut();
  }, 60);
}
function drawZ() {
  drawReps(Zm, (r) => colorOfId(r.id), toggleRep);
  Zm.mk.clearLayers();
  for (const [id, p] of Z.pts) { const c = colorOfId(id); if (c) L.circleMarker([p.lat, p.lon], { radius: 8, color: '#F0F3F1', weight: 2, fillColor: c, fillOpacity: 1, interactive: false }).bindTooltip(esc(p.name), { permanent: true, direction: 'right', offset: [6, 0], className: 'map-label' }).addTo(Zm.mk); }
}
function clearRes() { Zm.fans.clearLayers(); Zm.res.clearLayers(); Zm.prof.clearLayers(); $('zsDetail').innerHTML = ''; }
function changed() { if (Z.n != null && Z.n >= Z.ids.length) Z.n = null; if (Z.res) Z.stale = true; drawZ(); drawPts(); renderCtl(); renderOut(); }
function toggleRep(r) { toggleId(r.id, r.name); }
function toggleId(id, name) {
  if (Z.ids.includes(id)) Z.ids = Z.ids.filter((x) => x !== id);
  else if (Z.excl.includes(id)) Z.excl = Z.excl.filter((x) => x !== id);
  else if (Z.common && Z.target === 'exc') { if (Z.excl.length >= FOX_EXCL_MAX) return toast(`Najwyżej ${FOX_EXCL_MAX} wykluczone`); Z.excl.push(id); }
  else { if (Z.ids.length >= FOX_MAX) return toast(`Najwyżej ${FOX_MAX} anten`); Z.ids.push(id); }
  changed();
}
function addPoint(lat, lon) {
  if (Z.ids.length >= FOX_MAX) return toast(`Najwyżej ${FOX_MAX} anten`);
  let n = 1; while ([...Z.pts.values()].some((p) => p.name === `Punkt ${n}`)) n++;
  const id = `pt:${lat.toFixed(5)},${lon.toFixed(5)}`; Z.pts.set(id, { id, name: `Punkt ${n}`, lat, lon });
  Z.ids.push(id); changed();
}
function zsMapTap(lat, lon) {
  if (Z.boxPick) {
    if (!Z.boxPick.a) { Z.boxPick.a = [lat, lon]; Zm.box.clearLayers(); L.circleMarker([lat, lon], { radius: 4, color: '#F0F3F1', fillOpacity: 1, interactive: false }).addTo(Zm.box); zStatus('Dotknij drugi róg ramki.'); return renderCtl(); }
    const a = Z.boxPick.a; Z.boxPick = null;
    const box = [Math.min(a[0], lat), Math.min(a[1], lon), Math.max(a[0], lat), Math.max(a[1], lon)];
    if (geoDist(box[0], box[1], box[2], box[3]) < 300) { Zm.box.clearLayers(); zStatus('Ramka za mała — zaznacz co najmniej ok. 300 m.'); return renderCtl(); }
    Z.box = box; drawBox(); zStatus(''); renderCtl(); if (Z.ids.length) run(); return;
  }
  if (Z.addPt) { Z.addPt = false; return addPoint(lat, lon); }
  if (Z.res && !Z.res.empty) return profiles({ lat, lon });
  toast('Dotknij repeater, żeby go wybrać. Dowolne miejsce dodasz przyciskiem „Punkt z mapy” albo ze współrzędnych.');
}
function drawBox() { Zm.box.clearLayers(); const b = Z.box; if (b) L.rectangle([[b[0], b[1]], [b[2], b[3]]], { interactive: false, color: '#F0F3F1', weight: 1.5, dashArray: '6 5', fill: false }).addTo(Zm.box); }
function drawPts() {
  Zm.pts.clearLayers(); if (!Z.showPts) return;
  const set = new Set(Z.ids), cut = periodCut(), rows = PTS.filter((p) => p[P.RPT] && set.has(p[P.RPT]) && p[P.TS] >= cut), step = Math.ceil(rows.length / 3000);
  rows.forEach((p, i) => { if (i % step === 0) L.circleMarker([p[P.LAT], p[P.LON]], { radius: 4, color: '#0E1512', weight: 1, fillColor: colorFor(p[P.SNR], 'snr'), fillOpacity: 0.95, interactive: false }).addTo(Zm.pts); });
}
const sets = () => store.get('foxSets', {});
function renderCtl() {
  const M = Z.ids.length, rowA = (id, i, kind) => { const a = ant(id); if (!a) return ''; return `<div class="zs-ant"><i style="background:${kind === 'inc' ? FOX_COLORS[i % FOX_COLORS.length] : FOX_EXCL_COLOR}"></i><b>${esc(a.name)}</b>${heightSet(id) ? '' : '<span class="zs-def" title="Wysokość domyślna — wpisz prawdziwą, jeśli ją znasz">⚠ domyślna</span>'}<label><input type="number" inputmode="decimal" min="1" max="200" step="1" value="${a.h}" data-zs-h="${esc(id)}" aria-label="Wysokość anteny ${esc(a.name)} w metrach"> m</label><button class="zs-x" data-zs-rm="${esc(id)}" aria-label="Usuń ${esc(a.name)}">✕</button></div>`; };
  const names = Object.keys(sets()).sort();
  $('zsCtl').innerHTML = `<p class="muted small" style="margin:0">${Z.common ? `Wybierz 2–${FOX_MAX} anten — policzę część wspólną ich zasięgu.` : `Wybierz 1–${FOX_MAX} anten (repeatery albo dowolne punkty) — łączny zasięg i wkład każdej.`}</p>`
    + `<label class="zs-chk"><input type="checkbox" id="zsCommon"${Z.common ? ' checked' : ''}> Wspólny LOS (tylko część wspólna)</label>`
    + (Z.common ? `<div class="seg" role="group" aria-label="Dotknięcie repeatera dodaje do listy"><button data-zs-target="inc" class="${Z.target === 'inc' ? 'on' : ''}">Wybrane</button><button data-zs-target="exc" class="${Z.target === 'exc' ? 'on' : ''}">Wykluczone</button></div>` : '')
    + `<span class="label">WYBRANE (${M}/${FOX_MAX})</span><div class="card zs-list" id="zsList">${M ? Z.ids.map((id, i) => rowA(id, i, 'inc')).join('') : '<p class="muted small" style="margin:0;padding:10px 12px">Brak — dotknij repeater na mapie, wyszukaj go albo dodaj punkt.</p>'}</div>`
    + (Z.common && Z.excl.length ? `<span class="label">WYKLUCZONE (${Z.excl.length}/${FOX_EXCL_MAX})</span><div class="card zs-list">${Z.excl.map((id, i) => rowA(id, i, 'exc')).join('')}</div><p class="muted small" style="margin:0">Strefa tych repeaterów jest odejmowana od wyniku.</p>` : '')
    + `<div class="tp-grid three"><label>Odbiornik (m)<input id="zsHr" type="number" inputmode="decimal" min="0" max="50" step="0.5" value="${Z.hr}"></label><label>Promień<select id="zsR">${[10, 20, 30, 50, 100].map((k) => `<option value="${k}"${k === Z.radiusKm ? ' selected' : ''}>${k} km</option>`).join('')}</select></label>`
    + (Z.common && M >= 3 ? `<label>Tryb<select id="zsN"><option value="all"${Z.n == null ? ' selected' : ''}>wszystkie (${M})</option>${Array.from({ length: M - 2 }, (_, k) => M - 1 - k).map((n) => `<option value="${n}"${Z.n === n ? ' selected' : ''}>min. ${n} z ${M}</option>`).join('')}</select></label>` : '<span></span>') + '</div>'
    + `<button class="btn primary" id="zsGo"${M < 1 || (Z.common && M < 2) || Z.busy ? ' disabled' : ''}>${Z.busy ? 'Liczę…' : 'Przelicz'}</button>`
    + `<div class="zs-btns"><button class="btn${Z.addPt ? ' on' : ''}" id="zsAddPt" aria-pressed="${Z.addPt}">${Z.addPt ? 'Dotknij mapę…' : 'Punkt z mapy'}</button><button class="btn${Z.boxPick ? ' on' : ''}" id="zsBox">${Z.boxPick ? (Z.boxPick.a ? '2. róg ramki…' : '1. róg ramki…') : Z.box ? 'Nowa ramka' : 'Zawęź w ramce'}</button>${Z.box ? '<button class="btn" id="zsBoxClr">Usuń ramkę</button>' : ''}</div>`
    + `<div class="zs-btns"><label class="zs-chk"><input type="checkbox" id="zsSingles"${Z.singles ? ' checked' : ''}> pojedyncze strefy</label><label class="zs-chk"><input type="checkbox" id="zsPts"${Z.showPts ? ' checked' : ''}> zmierzone punkty wybranych</label></div>`
    + `<details class="zs-sets"><summary>Zapis zestawu${names.length ? ` (${names.length})` : ''}</summary><div class="tp-row"><input class="search" id="zsName" value="${esc(Z.name)}" placeholder="Nazwa, np. Zestaw 1" aria-label="Nazwa zestawu"><button class="btn" id="zsSave">Zapisz</button></div>${names.length ? `<div class="tp-row"><select id="zsSetSel" aria-label="Zapisane zestawy">${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select><button class="btn" id="zsLoad">Wczytaj</button><button class="btn" id="zsDel">Usuń</button></div>` : ''}</details>`;
}
async function run() {
  const M = Z.ids.length; if (M < 1) return zStatus('Wybierz co najmniej jedną antenę.');
  const tok = ++zsTok, alive = () => tok === zsTok && current() === 'zasieg';
  Z.hr = Math.min(50, Math.max(0, +($('zsHr') ? $('zsHr').value : Z.hr) || 0)); store.set('zsCfg', { r: Z.radiusKm, hr: Z.hr });
  Z.busy = true; Z.stale = false; clearRes(); renderCtl();
  try {
    const R0 = await foxRun(Z.ids.map(ant).filter(Boolean), (Z.common ? Z.excl : []).map(ant).filter(Boolean), { common: Z.common, n: Z.n, radiusKm: Z.radiusKm, hr: Z.hr, box: Z.box }, alive, zStatus);
    if (!alive()) return; if (!R0) { Z.busy = false; return renderCtl(); }
    Z.res = R0; Z.busy = false; zStatus(''); drawRes(); renderCtl(); renderOut();
    if (R0.bounds) Zm.map.fitBounds(L.latLngBounds(R0.bounds).pad(0.2), { maxZoom: 14 });
  } catch (e) { Z.busy = false; renderCtl(); zStatus('Nie udało się: ' + e.message); }
}
function drawRes() {
  const R0 = Z.res; Zm.fans.clearLayers(); Zm.res.clearLayers(); if (!R0 || R0.empty) return;
  if (Z.singles) for (const r of R0.reps) if (r.fan.length) L.polygon(r.fan.map((q) => [q]), { interactive: false, weight: 0.4, color: r.color, opacity: 0.35, fillColor: r.color, fillOpacity: r.kind === 'inc' ? 0.12 : 0.08, dashArray: r.kind === 'exc' ? '3 4' : null }).addTo(Zm.fans);
  for (const p of R0.patches) L.polygon(p.rings, R0.cov ? { color: COV.line, weight: 1.4, opacity: 0.9, fillColor: COV.fill, fillOpacity: 0.26, interactive: false } : { color: FOXC.line, weight: 2.5, opacity: 0.95, fillColor: FOXC.fill, fillOpacity: 0.42, interactive: false }).addTo(Zm.res);
  if (R0.cov) for (const rings of R0.multiRings || []) L.polygon(rings, { interactive: false, stroke: false, fillColor: COV.multi, fillOpacity: 0.38 }).addTo(Zm.res);
}
const km2 = (a) => nf(a, a < 10 ? 1 : 0);
function repTable(R0) { const ca = R0.cell * R0.cell / 1e6; return `<div class="zs-tab">${R0.reps.map((r, i) => `<div><i style="background:${r.color}"></i><span>${esc(r.name)}${r.kind === 'exc' ? ' (wykluczony)' : ''}: widzi ${km2(r.cells * ca)} km²${R0.cov && R0.M > 1 && r.kind === 'inc' ? ` · tylko on: <b>${km2(R0.uniq[i])} km²</b>` : ''} · antena ${r.h} m${heightSet(r.id) ? '' : ' <span class="zs-def">⚠ domyślna</span>'}</span></div>`).join('')}</div>`; }
function renderOut() {
  const R0 = Z.res, o = $('zsOut'); if (!R0) { o.innerHTML = ''; return; }
  const stale = Z.stale ? verdict('warn', 'Zmieniono ustawienia — naciśnij „Przelicz”, żeby odświeżyć wynik.') : '';
  if (R0.cov) {
    if (R0.empty) { o.innerHTML = stale + verdict('bad', R0.reason === 'far' ? 'Ramka leży poza zasięgiem analizy — usuń ją albo zwiększ promień.' : 'Żadna z wybranych anten nie widzi terenu w tym promieniu.'); return; }
    o.innerHTML = stale + verdict('ok', `Łączny zasięg LOS: ${nf(R0.area, R0.area < 10 ? 2 : 0)} km²`)
      + (R0.M > 1 ? `<p class="small" style="margin:0">Co najmniej 2 anteny (zapas, ciemniejszy kolor): <b>${nf(R0.multi, R0.multi < 10 ? 2 : 0)} km²</b> (${Math.round(100 * R0.multi / R0.area)}%)</p>` : '')
      + repTable(R0)
      + `<p class="muted small" style="margin:0">Siatka ${nf(R0.cell, 0)} m${R0.boxed ? ' (w ramce)' : ''}, promień ${R0.radiusKm} km, odbiornik ${nf(R0.hr, 1)} m.${R0.M > 1 ? ' „Tylko on” = teren, którego nie widzi żadna inna z wybranych — tyle traci sieć bez tej anteny.' : ''} Dotknij mapę, żeby zobaczyć profile LOS do tego miejsca. Model: sama rzeźba terenu (K = 4/3), bez zabudowy, lasu i dyfrakcji.</p>`;
    return;
  }
  const mode = R0.N === R0.M ? `wszystkie ${R0.M}` : `co najmniej ${R0.N} z ${R0.M}`;
  if (R0.empty) {
    let h = stale + verdict('bad', `Brak wspólnego obszaru (${mode}).`);
    if (R0.reason === 'far') h += `<p class="small" style="margin:0">Zasięgi analizy (${Z.radiusKm} km) nawet się nie przecinają${Z.box ? ' w zaznaczonej ramce' : ''}. Zwiększ promień${Z.box ? ' albo usuń ramkę' : ''}.</p>`;
    else if (R0.removed > 0) h += `<p class="small" style="margin:0">Bez wykluczenia byłoby ${km2(R0.removed)} km² — całość zdjęła strefa repeaterów wykluczonych.</p>`;
    else {
      const inc = R0.reps.filter((r) => r.kind === 'inc'); let best = -1; R0.loo.forEach((a, i) => { if (best < 0 || a > R0.loo[best]) best = i; });
      if (R0.N < R0.M) h += `<p class="small" style="margin:0">${R0.N > 2 ? `Spróbuj trybu „min. ${R0.N - 1} z ${R0.M}” albo ` : 'Spróbuj '}podnieść anteny oznaczone ⚠ (wartości domyślne) lub zwiększyć promień.</p>`;
      else if (best >= 0 && R0.loo[best] > 0) h += `<p class="small" style="margin:0">Najbardziej zawęża <b>${esc(inc[best].name)}</b>: bez niej wspólny obszar miałby ok. ${km2(R0.loo[best])} km². Spróbuj podnieść jej antenę (teraz ${inc[best].h} m)${R0.M >= 3 ? ` albo użyj trybu „min. ${R0.M - 1} z ${R0.M}”` : ''}.</p>`;
      else h += '<p class="small" style="margin:0">Nawet bez jednej anteny nie ma części wspólnej. Sprawdź wysokości anten albo zwiększ promień.</p>';
    }
    o.innerHTML = h + (R0.reps ? repTable(R0) : ''); return;
  }
  const big = R0.patches.filter((p) => p.area >= 0.1).length, c = R0.centroid;
  o.innerHTML = stale + verdict('ok', `Obszar wspólny (${mode}): ${nf(R0.area, R0.area < 10 ? 2 : 1)} km²`)
    + `<p class="small" style="margin:0">Środek ciężkości: <b>${c[0].toFixed(5)}, ${c[1].toFixed(5)}</b> · rozpiętość ${nf(R0.size[0], 1)} × ${nf(R0.size[1], 1)} km · płatów: <b>${R0.patches.length}</b>${R0.patches.length > big ? ` (większych niż 0,1 km²: ${big})` : ''}${R0.removed > 0 ? ` · wykluczenie zdjęło ${km2(R0.removed)} km²` : ''}</p>`
    + `<button class="row-btn" data-zs-copy="${c[0].toFixed(6)}, ${c[1].toFixed(6)}">Kopiuj środek ciężkości</button>`
    + `<div class="card lt-list">${R0.patches.slice(0, 8).map((p) => row(FOXC.fill, `Płat ${p.n}`, `środek ${p.centroid[0].toFixed(5)}, ${p.centroid[1].toFixed(5)}`, `${nf(p.area, p.area < 10 ? 2 : 1)} km²`, `data-zs-patch="${p.n}"`)).join('')}</div>${R0.patches.length > 8 ? `<p class="muted small" style="margin:0">…i ${R0.patches.length - 8} mniejszych</p>` : ''}`
    + repTable(R0) + `<p class="muted small" style="margin:0">Siatka ${nf(R0.cell, 0)} m${R0.boxed ? ' (w ramce)' : ''}. Dotknij płat (na liście albo na mapie), żeby zobaczyć profile LOS z każdej anteny do tego miejsca.</p>`;
}
async function profiles(pt, patchN) {
  const tok = ++prTok, alive = () => tok === prTok && current() === 'zasieg';
  Zm.prof.clearLayers(); L.circleMarker([pt.lat, pt.lon], { radius: 6, color: '#fff', weight: 2, fillColor: FOXC.fill, fillOpacity: 1, interactive: false }).addTo(Zm.prof);
  const head = `Profile LOS do <b>${pt.lat.toFixed(5)}, ${pt.lon.toFixed(5)}</b>${patchN ? ` (płat ${patchN})` : ''}`;
  $('zsDetail').innerHTML = `<p class="muted small" style="margin:0">${head}: pobieram teren…</p>`;
  try {
    const list = [...Z.ids.map((id) => ({ ...ant(id), kind: 'inc' })), ...Z.excl.map((id) => ({ ...ant(id), kind: 'exc' }))].filter((a) => a.id);
    const items = await profilesAt(list, pt, Z.hr, alive); if (!items || !alive()) return;
    let h = `<p class="small" style="margin:0">${head}, odbiornik ${nf(Z.hr, 1)} m</p>`;
    for (const it of items) {
      if (!it.prof) { h += `<p class="small" style="margin:0">${esc(it.name)}: brak danych terenu</p>`; continue; }
      L.polyline([[it.g.lat, it.g.lon], [pt.lat, pt.lon]], { interactive: false, ...LST[it.prof.verdict] }).addTo(Zm.prof);
      h += verdict(it.prof.verdict, `${esc(it.name)}${it.kind === 'exc' ? ' (wykluczony)' : ''} — ${fmtDist(it.prof.D)}: ${verdictName(it.prof.verdict)}`) + profileSvg(it.prof, 'antena', 'miejsce');
    }
    $('zsDetail').innerHTML = h; $('zsDetail').scrollIntoView({ block: 'nearest' });
  } catch (e) { if (alive()) $('zsDetail').innerHTML = `<p class="muted small" style="margin:0">Nie udało się: ${esc(e.message)}</p>`; }
}

export function initLosTools(o) {
  ({ toast, go, current } = o);
  for (const [id, m] of [['ctPanel', () => C], ['nrPanel', () => Nw], ['zsPanel', () => Zm]]) panelHook(id, { sum: () => (id === 'ctPanel' ? (ctPt ? `${ctPt.lat.toFixed(5)}, ${ctPt.lon.toFixed(5)}` : 'Dotknij mapę, żeby sprawdzić miejsce') : id === 'nrPanel' ? (nrPl ? `Nowy repeater: ${nrPl.lat.toFixed(5)}, ${nrPl.lon.toFixed(5)}` : 'Dotknij mapę, żeby postawić punkt') : `${Z.ids.length} ${plural(Z.ids.length, 'antena', 'anteny', 'anten')}${Z.res && !Z.res.empty ? ` · ${nf(Z.res.area, Z.res.area < 10 ? 1 : 0)} km²` : ''}`), resize: () => { const x = m(); if (x) x.map.invalidateSize(); } });
  // Co tu słychać?
  $('ctSet').addEventListener('click', () => { const c = parseCoords($('ctCoord').value); if (!c) return toast('Wpisz współrzędne, np. 49.8652, 18.9959'); C.map.setView([c.lat, c.lon], Math.max(C.map.getZoom(), 13), { animate: false }); whoHere(c); });
  $('ctMe').addEventListener('click', () => { const p = herePos(); if (p) { C.map.setView([p.lat, p.lon], Math.max(C.map.getZoom(), 13), { animate: false }); whoHere({ lat: p.lat, lon: p.lon }); } });
  $('ctPanel').addEventListener('click', (e) => {
    let b = e.target.closest('[data-ct-los]'); if (b && ctPt) { losPreset(b.dataset.ctLos, ctPt); return go('los'); }
    b = e.target.closest('[data-ct-plan]'); if (b) { const [la, lo] = b.dataset.ctPlan.split(',').map(Number); nowyPreset({ lat: la, lon: lo }); go('nowyrpt'); }
  });
  // Nowy repeater
  $('nrSet').addEventListener('click', () => { const c = parseCoords($('nrCoord').value); if (!c) return toast('Wpisz współrzędne, np. 49.8652, 18.9959'); Nw.map.setView([c.lat, c.lon], Math.max(Nw.map.getZoom(), 12), { animate: false }); planAt(c); });
  $('nrMe').addEventListener('click', () => { const p = herePos(); if (p) { Nw.map.setView([p.lat, p.lon], Math.max(Nw.map.getZoom(), 12), { animate: false }); planAt({ lat: p.lat, lon: p.lon }); } });
  for (const id of ['nrH', 'nrHr', 'nrR', 'nrNear']) $(id).addEventListener('change', () => { if (nrPl) planGo(); else store.set('nrCfg', { ...nrCfg(), h: +$('nrH').value || 10, hr: +$('nrHr').value || 0, r: +$('nrR').value, near: +$('nrNear').value }); });
  $('nrPanel').addEventListener('click', (e) => {
    const t = e.target; let b;
    if (t.closest('#nrBad')) { nrShowBad = !nrShowBad; return renderPlan(); }
    if (t.closest('#rlGo')) return relayGo();
    if ((b = t.closest('[data-nr-link]'))) return linkDetail(b.dataset.nrLink);
    if ((b = t.closest('[data-rl-sort]')) && nrRelay) { nrRelay.sort = b.dataset.rlSort; drawRelay(); return renderRelay(); }
    if ((b = t.closest('[data-rl-set]'))) { const it = nrRelay && nrRelay.items.find((x) => x.n === +b.dataset.rlSet); if (it) { Nw.map.setView([it.lat, it.lon], Math.max(Nw.map.getZoom(), 12)); planAt({ lat: it.lat, lon: it.lon }); } return; }
    if ((b = t.closest('[data-rl-osm]'))) { const [la, lo] = b.dataset.rlOsm.split(','); return openUrl(`https://www.openstreetmap.org/?mlat=${la}&mlon=${lo}#map=16/${la}/${lo}`); }
    if ((b = t.closest('[data-rl]'))) return relayDetail(+b.dataset.rl);
  });
  // Zasięg LOS
  $('zsSet').addEventListener('click', () => { const c = parseCoords($('zsCoord').value); if (!c) return toast('Wpisz współrzędne, np. 49.8652, 18.9959'); addPoint(c.lat, c.lon); Zm.map.setView([c.lat, c.lon], Math.max(Zm.map.getZoom(), 10)); $('zsCoord').value = ''; });
  $('zsFind').addEventListener('input', () => { const q = $('zsFind').value.trim().toLowerCase(); $('zsFound').innerHTML = !q ? '' : reps().filter((r) => r.name.toLowerCase().includes(q) || r.id.startsWith(q)).slice(0, 6).map((r) => `<div class="node click" data-zs-add="${r.id}"><span class="code">${esc(r.code)}</span><span class="n-mid"><span class="n-name">${esc(r.name)}</span></span></div>`).join('') || '<p class="empty">Brak repeatera z pozycją o takiej nazwie</p>'; });
  $('zsPanel').addEventListener('click', async (e) => {
    const t = e.target; let b;
    if ((b = t.closest('[data-zs-add]'))) { const r = repBy(b.dataset.zsAdd); $('zsFind').value = ''; $('zsFound').innerHTML = ''; if (r && !Z.ids.includes(r.id) && !Z.excl.includes(r.id)) { toggleRep(r); Zm.map.setView([r.lat, r.lon], Math.max(Zm.map.getZoom(), 10)); } return; }
    if ((b = t.closest('[data-zs-rm]'))) { const id = b.dataset.zsRm; Z.ids = Z.ids.filter((x) => x !== id); Z.excl = Z.excl.filter((x) => x !== id); Z.pts.delete(id); return changed(); }
    if ((b = t.closest('[data-zs-target]'))) { Z.target = b.dataset.zsTarget; return renderCtl(); }
    if (t.closest('#zsGo')) return run();
    if (t.closest('#zsAddPt')) { Z.addPt = !Z.addPt; Z.boxPick = null; return renderCtl(); }
    if (t.closest('#zsBox')) { Z.boxPick = Z.boxPick ? null : {}; Z.addPt = false; zStatus(Z.boxPick ? 'Dotknij pierwszy róg ramki na mapie.' : ''); return renderCtl(); }
    if (t.closest('#zsBoxClr')) { Z.box = null; drawBox(); return changed(); }
    if (t.closest('#zsSave')) { const name = ($('zsName').value || '').trim(); if (!name) return zStatus('Wpisz nazwę zestawu.'); const s = sets(), hs = {}; for (const id of [...Z.ids, ...Z.excl]) hs[id] = heightOf(id); s[name] = { ids: Z.ids, excl: Z.excl, pts: [...Z.pts.values()], hr: Z.hr, radiusKm: Z.radiusKm, n: Z.n, common: Z.common, heights: hs }; store.set('foxSets', s); Z.name = name; renderCtl(); return zStatus(`Zapisano „${name}”.`); }
    if (t.closest('#zsLoad')) { const name = $('zsSetSel').value, s = sets()[name]; if (!s) return; Z.pts = new Map((s.pts || []).map((p) => [p.id, p])); Z.ids = s.ids.filter((id) => ant(id)).slice(0, FOX_MAX); Z.excl = (s.excl || []).filter((id) => ant(id)).slice(0, FOX_EXCL_MAX); Z.hr = s.hr ?? 2; Z.radiusKm = s.radiusKm || 30; Z.n = s.n ?? null; Z.common = !!s.common; Z.name = name; for (const [id, h] of Object.entries(s.heights || {})) setHeight(id, h); Z.res = null; Z.stale = false; clearRes(); changed(); const lost = s.ids.length + (s.excl || []).length - Z.ids.length - Z.excl.length; return zStatus(`Wczytano „${name}”${lost ? ` (${lost} bez współrzędnych pominięto)` : ''}. Naciśnij „Przelicz”.`); }
    if (t.closest('#zsDel')) { const s = sets(); delete s[$('zsSetSel').value]; store.set('foxSets', s); return renderCtl(); }
    if ((b = t.closest('[data-zs-copy]'))) { try { await navigator.clipboard.writeText(b.dataset.zsCopy); toast('Skopiowano współrzędne'); } catch { toast('Nie udało się skopiować'); } return; }
    if ((b = t.closest('[data-zs-patch]')) && Z.res) { const p = Z.res.patches.find((x) => x.n === +b.dataset.zsPatch); if (p) { Zm.map.fitBounds(L.latLngBounds(p.rings.flat()).pad(0.4), { maxZoom: 15 }); profiles({ lat: p.centroid[0], lon: p.centroid[1] }, p.n); } }
  });
  $('zsPanel').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.zsH) { setHeight(t.dataset.zsH, t.value); return changed(); }
    if (t.id === 'zsCommon') { Z.common = t.checked; if (!Z.common) Z.target = 'inc'; Z.res = null; clearRes(); return changed(); }
    if (t.id === 'zsR') { Z.radiusKm = +t.value; return changed(); }
    if (t.id === 'zsHr') { Z.hr = Math.min(50, Math.max(0, +t.value || 0)); return changed(); }
    if (t.id === 'zsN') { Z.n = t.value === 'all' ? null : +t.value; return changed(); }
    if (t.id === 'zsSingles') { Z.singles = t.checked; return drawRes(); }
    if (t.id === 'zsPts') { Z.showPts = t.checked; return drawPts(); }
  });
  window.__losDbg = { tap: (k, lat, lon) => ({ ct: C, nr: Nw, zs: Zm }[k]).map.fire('click', { latlng: L.latLng(lat, lon) }), z: Z, map: (k) => ({ ct: C, nr: Nw, zs: Zm }[k]), layers: (k, l) => { const m = { ct: C, nr: Nw, zs: Zm }[k]; return m && m[l] ? m[l].getLayers().length : -1; } }; // podgląd dla testów
}
