/* MeshSpeed — Mapper: dane mapy (pomiary z serwera, pamięć w telefonie, filtry, siatka kratek, skala kolorów).
   Przeniesione z Mappera SF6 — te same reguły i te same liczby. */
import { API, M, isCar, mapper } from './mapper.js';
import { store, Emitter } from './util.js';

export const P = { ID: 0, TS: 1, LAT: 2, LON: 3, RPT: 4, SNR: 5, USNR: 6, RSSI: 7, USER: 8, ACC: 9, NF: 10, PROF: 11 };
export const PTS = [], USERS = new Map();
export const mapData = new Emitter(); // zdarzenia: points (nowe dane), view (zmiana ustawień mapy), sf8
export const D = { lastId: 0, rev: null, loading: false, loadedAt: 0, loadedOnce: false, chunks: 0, err: '' };

/* ---------- ustawienia mapy ---------- */
const LAYERS0 = { rep: true, names: true, data: true, links: true, covheat: false, sf8: false };
const VIEW0 = { hexStep: 0, metric: 'snr', showMiss: true, rep: '', prof: '', days: 0, basemap: 'dark', follow: true };
export const viewCfg = () => { const v = store.get('mapView', {}); return { ...VIEW0, ...v, layers: { ...LAYERS0, ...(v.layers || {}) } }; };
export function setViewCfg(patch) { store.set('mapView', { ...viewCfg(), ...patch }); mapData.emit('view', Object.keys(patch)); }
export function setLayer(k, on) { const c = viewCfg(); c.layers[k] = !!on; store.set('mapView', c); mapData.emit('view', ['layers', k]); }
export const LAYER_DEFS = [['rep', 'Repeatery'], ['names', 'Nazwy repeaterów'], ['data', 'Pomiary (kratki)'], ['links', 'Linie i obrysy zasięgu'], ['covheat', 'Mapa cieplna zasięgu'], ['sf8', 'Repeatery SF8']];
export const PROFS = [['', 'Wszystkie'], ['a1', 'Antena wbudowana'], ['a2', 'Antena zewnętrzna'], ['m1', 'Pieszo'], ['m2', 'W aucie'], ['m3', 'Na dachu auta']];
export const PERIODS = [[0, 'Cały okres'], [1, '24 godziny'], [7, '7 dni'], [30, '30 dni']];

/* ---------- skala kolorów ---------- */
export const RAMP = {
  snr: { min: -8, max: 12, unit: 'dB', key: P.SNR, label: 'SNR odbioru' },
  usnr: { min: -8, max: 12, unit: 'dB', key: P.USNR, label: 'SNR u repeatera' },
  rssi: { min: -125, max: -70, unit: 'dBm', key: P.RSSI, label: 'RSSI' },
};
export const STOPS = ['#b2182b', '#ef8a3c', '#f2d15c', '#5fb49c', '#1b6ca8'];
export const MISS_COLOR = '#8a99a3';
export const h2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function colorAt(t) {
  t = Math.max(0, Math.min(1, t));
  const x = t * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(x)), f = x - i, a = h2rgb(STOPS[i]), b = h2rgb(STOPS[i + 1]);
  return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, '0')).join('');
}
export const metric = () => RAMP[viewCfg().metric] || RAMP.snr;
export function colorFor(v, m) { const r = RAMP[m || viewCfg().metric] || RAMP.snr; return colorAt((v - r.min) / (r.max - r.min)); }

/* ---------- siatka sześciokątna: stała, w metrach, przypięta do punktu odniesienia ---------- */
const HEX0 = { lat: 50, lon: 19 }, HEX_KX = 111320 * Math.cos(50 * Math.PI / 180), HEX_KY = 110574, SQ3 = Math.sqrt(3);
export const HEX_M = [4, 7, 11, 18, 28, 45, 75, 130, 230, 420, 750, 1400, 2600, 5000, 9500, 18000, 34000];
export const hexStep = () => Math.max(-3, Math.min(3, Math.round(Number(viewCfg().hexStep) || 0)));
export const hexSize = (z, step = hexStep()) => HEX_M[Math.max(0, Math.min(HEX_M.length - 1, Math.min(14, Math.max(2, 19 - Math.floor(z))) + step))];
export function hexKey(lat, lon, sz) {
  const x = (lon - HEX0.lon) * HEX_KX, y = (lat - HEX0.lat) * HEX_KY;
  const q = (SQ3 / 3 * x - y / 3) / sz, r = (2 / 3 * y) / sz, s3 = -q - r;
  let rq = Math.round(q), rr = Math.round(r); const rs = Math.round(s3);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s3);
  if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
  return [rq, rr];
}
export function hexCenter(q, r, sz) { const x = sz * SQ3 * (q + r / 2), y = sz * 1.5 * r; return [HEX0.lat + y / HEX_KY, HEX0.lon + x / HEX_KX]; }
export function hexRing(q, r, sz) {
  const [la, lo] = hexCenter(q, r, sz), out = [];
  for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); out.push([la + sz * Math.sin(a) / HEX_KY, lo + sz * Math.cos(a) / HEX_KX]); }
  return out;
}

/* ---------- filtry ---------- */
export const periodCut = () => { const d = Number(viewCfg().days) || 0; return d > 0 ? Date.now() / 1000 - d * 86400 : 0; };
function profOK(p, prof) {
  if (!prof) return true;
  const pr = p[P.PROF] || 0, v = Number(prof[1]);
  return prof[0] === 'a' ? Math.floor(pr / 10) === v : pr % 10 === v;
}
export function filtered() {
  const c = viewCfg(), cut = periodCut();
  return PTS.filter((p) => p[P.TS] >= cut && (!c.rep || p[P.RPT] === c.rep) && profOK(p, c.prof) && !isCar(p[P.RPT]));
}
/* pomiary w okresie i profilu, niezależnie od filtra „Repeater” (statystyki, narzędzia LOS) */
export function periodRows() { const c = viewCfg(), cut = periodCut(); return PTS.filter((p) => p[P.TS] >= cut && profOK(p, c.prof) && !isCar(p[P.RPT])); }
export function pointsFor(id) {
  if (isCar(id)) return [];
  const c = viewCfg(), cut = periodCut();
  return PTS.filter((p) => p[P.RPT] === id && p[P.TS] >= cut && profOK(p, c.prof));
}
/* pingi bieżącej sesji w tym samym układzie co wiersze z serwera (USER = −1 → własny nick);
   gdy serwer już je oddał (pobranie po zapisie), nie liczymy ich drugi raz */
export function sessionRows(withServer) {
  const out = [], c = mapCfgProf();
  for (const p of M.points) {
    const ts = (p.ts || Date.now()) / 1000;
    if (withServer && !M.queue.length && D.loadedAt && p.ts && p.ts < D.loadedAt - 5000) continue;
    if (p.hits.length) { for (const h of p.hits) if (!isCar(h.id)) out.push([null, ts, p.lat, p.lon, h.id, h.dn, h.up, h.rssi, -1, null, null, c]); }
    else out.push([null, ts, p.lat, p.lon, null, null, null, null, -1, null, null, c]);
  }
  return out;
}
const mapCfgProf = () => { const c = store.get('mapCfg', {}); return (c.ant || 0) * 10 + (c.mnt || 0); };
export const userNick = (u) => (u === -1 ? (M.nick || 'ja') : USERS.get(u) || '—');
/* repeatery faktycznie słyszane w pomiarach (do listy filtra) */
export function heardIds() { const s = new Set(); for (const p of PTS) if (p[P.RPT] && !isCar(p[P.RPT])) s.add(p[P.RPT]); return s; }

/* ---------- geometria ---------- */
export function convexHull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.slice().reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop();
  return lo.concat(up);
}
export function areaKm2(ll) {
  const lat0 = ll.reduce((t, q) => t + q[0], 0) / ll.length, kx = 111.32 * Math.cos(lat0 * Math.PI / 180), ky = 110.57;
  let a = 0;
  for (let i = 0; i < ll.length; i++) { const [y1, x1] = ll[i], [y2, x2] = ll[(i + 1) % ll.length]; a += x1 * kx * y2 * ky - x2 * kx * y1 * ky; }
  return Math.abs(a) / 2;
}
const rad = (x) => x * Math.PI / 180;
export function distM(a, b) {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]), s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(s));
}

/* mapa cieplna: stała siatka w metrach, w każdej kratce MEDIANA sygnału z odpowiedzi; brak odpowiedzi tylko gasi krycie */
export function covHeatCells(rows, bounds, cellM, m) {
  const dLat = cellM / 111195, dLon = cellM / (111195 * Math.cos(rad(50))), pb = bounds.pad(0.1), cells = new Map();
  for (const p of rows) {
    const la = p[P.LAT], lo = p[P.LON];
    if (!pb.contains([la, lo])) continue;
    const k = Math.floor(la / dLat) + ':' + Math.floor(lo / dLon);
    let c = cells.get(k); if (!c) cells.set(k, c = { v: [], miss: 0, i: Math.floor(la / dLat), j: Math.floor(lo / dLon) });
    const raw = p[P.RPT] === null ? null : p[m.key];
    if (raw == null) c.miss++; else c.v.push(Math.min(1, Math.max(0, (raw - m.min) / (m.max - m.min))));
  }
  const out = [];
  for (const c of cells.values()) {
    const n = c.v.length, tot = n + c.miss; let med = null;
    if (n) { c.v.sort((x, y) => x - y); med = n % 2 ? c.v[n >> 1] : (c.v[n / 2 - 1] + c.v[n / 2]) / 2; }
    out.push({ la1: c.i * dLat, la2: (c.i + 1) * dLat, lo1: c.j * dLon, lo2: (c.j + 1) * dLon, med, n, miss: c.miss, conf: n / tot });
  }
  return out;
}

/* ---------- pamięć pomiarów w telefonie (IndexedDB) ----------
   Pobrane pomiary zostają w paczkach; przy następnym otwarciu mapa ma je od razu, a z serwera dociągane są tylko nowsze.
   Zmiana „rev” na serwerze (moderator usunął dane) czyści pamięć i wczytuje wszystko od nowa. */
const PC = { db: null, ok: typeof indexedDB !== 'undefined' };
function pcOpen() {
  if (!PC.ok) return Promise.resolve(null);
  if (PC.db) return Promise.resolve(PC.db);
  return new Promise((res) => {
    try {
      const r = indexedDB.open('meshspeed-mapper-points', 1);
      r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('chunks')) d.createObjectStore('chunks', { autoIncrement: true }); if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta'); };
      r.onsuccess = () => { PC.db = r.result; res(PC.db); };
      r.onerror = () => { PC.ok = false; res(null); };
    } catch { PC.ok = false; res(null); }
  });
}
const pcReq = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
async function pcLoad() {
  try {
    const d = await pcOpen(); if (!d) return false;
    const tx = d.transaction(['chunks', 'meta'], 'readonly');
    const meta = await pcReq(tx.objectStore('meta').get('m'));
    if (!meta || meta.api !== API) return false;
    const chunks = await pcReq(tx.objectStore('chunks').getAll());
    let n = 0; for (const c of chunks) for (const p of c) { PTS.push(p); n++; }
    for (const [id, nick] of Object.entries(meta.users || {})) USERS.set(Number(id), nick);
    D.lastId = meta.lastId || 0; D.rev = meta.rev ?? null; D.chunks = chunks.length;
    return n > 0;
  } catch { return false; }
}
async function pcSave(fresh, reset) {
  try {
    const d = await pcOpen(); if (!d) return;
    const compact = !reset && D.chunks >= 150; // dużo małych paczek → jedna duża
    const tx = d.transaction(['chunks', 'meta'], 'readwrite'), ch = tx.objectStore('chunks');
    if (reset || compact) { ch.clear(); if (PTS.length) ch.add(PTS.slice()); D.chunks = PTS.length ? 1 : 0; }
    else if (fresh.length) { ch.add(fresh); D.chunks++; }
    tx.objectStore('meta').put({ api: API, lastId: D.lastId, rev: D.rev, users: Object.fromEntries(USERS), at: Date.now() }, 'm');
    await new Promise((r) => { tx.oncomplete = tx.onerror = tx.onabort = r; });
  } catch { /* pamięć niedostępna — mapa działa bez niej */ }
}
export async function clearPointCache() {
  try { const d = await pcOpen(); if (d) { const tx = d.transaction(['chunks', 'meta'], 'readwrite'); tx.objectStore('chunks').clear(); tx.objectStore('meta').clear(); await new Promise((r) => { tx.oncomplete = tx.onerror = tx.onabort = r; }); } } catch { /* nic */ }
  PTS.length = 0; USERS.clear(); Object.assign(D, { lastId: 0, rev: null, loadedAt: 0, loadedOnce: false, chunks: 0 });
  mapData.emit('points');
}
let pcReady = null;
export async function loadPoints(force) {
  if (D.loading || (!force && Date.now() - D.loadedAt < 30000)) return;
  D.loading = true;
  if (!pcReady) pcReady = pcLoad().then((had) => { if (had) mapData.emit('points'); });
  try { await pcReady; } catch { /* bez pamięci */ }
  let added = 0, fresh = [], reset = false;
  try {
    for (let n = 0; n < 200; n++) {
      const j = await (await fetch(`${API}?action=points&since=${D.lastId}&limit=20000`)).json();
      if (!j.ok) break;
      for (const [id, nick] of Object.entries(j.users || {})) USERS.set(Number(id), nick);
      if (j.rev !== undefined && D.rev !== null && j.rev !== D.rev) { D.rev = j.rev; PTS.length = 0; D.lastId = 0; added++; fresh = []; reset = true; continue; }
      if (j.rev !== undefined) D.rev = j.rev;
      if (Array.isArray(j.car) && JSON.stringify(M.carSrv || []) !== JSON.stringify(j.car)) { M.carSrv = j.car; mapper.emit('change', M); added++; }
      if (j.points && j.points.length) { for (const p of j.points) { PTS.push(p); fresh.push(p); } added += j.points.length; }
      if (j.last > D.lastId) D.lastId = j.last;
      if (!j.more) break;
    }
    D.loadedAt = Date.now(); D.err = '';
    if (fresh.length || reset) pcSave(fresh, reset);
  } catch { D.err = 'Nie udało się pobrać pomiarów — pokazuję zapisane w telefonie.'; }
  D.loading = false;
  if (added || !D.loadedOnce) { D.loadedOnce = true; mapData.emit('points'); }
}

/* ---------- repeatery sieci SF8 (MeshCore Polska) — kopia na naszym serwerze ---------- */
export const SF8 = { loaded: false, loading: false, nodes: [], ts: 0, status: '' };
export async function loadSf8() {
  if (SF8.loading) return;
  SF8.loading = true; SF8.status = 'pobieram listę…'; mapData.emit('sf8');
  try {
    let j = {}, r;
    for (let i = 0; i < 20; i++) { // serwer pobiera dane w tle: ponawiamy co 15 s (do 5 min)
      r = await fetch(`${API}?action=sf8&_=${Date.now()}`, { cache: 'no-store' });
      const txt = await r.text();
      try { j = JSON.parse(txt); } catch { j = { error: `serwer zwrócił błędną odpowiedź (HTTP ${r.status})` }; }
      if (j.ok || !j.pending) break;
      SF8.status = `serwer pobiera listę… (${(i + 1) * 15} s)`; mapData.emit('sf8');
      await new Promise((res) => setTimeout(res, 15000));
    }
    if (!j.ok) throw new Error(j.pending ? 'serwer nadal pobiera dane — spróbuj za kilka minut' : (j.error || 'HTTP ' + r.status));
    SF8.nodes = (j.nodes || []).filter((n) => isFinite(n.lat) && isFinite(n.lon)); SF8.ts = j.ts || 0; SF8.loaded = true;
    SF8.status = `${SF8.nodes.length} repeaterów · dane z ${new Date(SF8.ts * 1000).toLocaleString('pl-PL', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })}`;
  } catch (e) {
    SF8.status = 'błąd: ' + (e.message === 'Failed to fetch' || e.message === 'Load failed' ? 'brak połączenia' : e.message);
  }
  SF8.loading = false; mapData.emit('sf8');
}
