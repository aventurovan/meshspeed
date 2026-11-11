/* MeshSpeed — Mapper SF6: pingi discovery z pozycją GPS, zapis do bazy Mappera SF6 (meshcoresouth.pl/mapper/api.php).
 * Zasady jak w Mapperze SF6:
 *  - tylko przy presecie SF6 (częstotliwość, szerokość pasma, SF, hash ścieżki 2 B; CR nie jest sprawdzane),
 *  - konto = klucz publiczny radia, logowanie podpisem wyzwania (CMD 33/34/35), nick = nazwa radia,
 *  - ping co 20–60 s, auto-pauza po 4 pingach bez ruchu (wznowienie po > 25 m),
 *  - brak odpowiedzi zapisywany zawsze, kolejka offline wysyłana co 15 s i po powrocie sieci. */
import { ble, send } from './ble.js';
import { R, ask, waitFrame, refreshSelf, heardFromDiscovery } from './radio.js';
import { RESP } from './protocol.js';
import { Emitter, hex, s8, store, distBearing } from './util.js';

export const mapper = new Emitter(); // zdarzenia: change, ping (wynik pingu)
const ONSITE = /(^|\.)meshcoresouth\.pl$/.test(location.hostname);
export const API = ONSITE ? '/mapper/api.php' : 'https://meshcoresouth.pl/mapper/api.php';
export const INTERVALS = [0, 20, 30, 40, 50, 60]; // 0 = automatycznie wg prędkości
/* interwał automatyczny: szybciej jedziesz — częściej ping (gęstość punktów na trasie), nigdy częściej niż co 20 s */
export const SPEED_STEPS = [[60, 20], [30, 30], [10, 40], [0, 60]]; // [od km/h, co ile s]
export function effInterval() {
  if (M.interval) return M.interval;
  const v = M.speed || 0;
  for (const [kmh, s] of SPEED_STEPS) if (v >= kmh) return s;
  return 60;
}
const STILL_M = 25, STILL_N = 4;

export const PRESET = { name: 'SF6', freqKhz: 869618, bwHz: 62500, sf: 6, pathBytes: 2, freqTol: 5, bwTol: 100 };
export const M = {
  running: false, paused: false, interval: store.get('mapIntervalV2', null) ?? 0, nextAt: 0, speed: null,
  sid: null, pos: null, stats: { sent: 0, hit: 0, miss: 0, saved: 0 }, last: null, points: [],
  queue: store.get('mapQueue', []), srv: { state: '', msg: '' }, token: null, nick: null, role: null, acctErr: null,
  reps: new Map(), stopArmed: 0, history: [],
};
const save = () => store.set('mapQueue', M.queue.slice(-5000));
const changed = () => mapper.emit('change', M);

/* ---------- preset ---------- */
export function presetIssue() {
  const s = R.self, pb = R.dev && R.dev.pathBytes;
  if (!s) return 'Połącz radio, żeby sprawdzić preset.';
  const bad = [];
  if (Math.abs(s.freqKhz - PRESET.freqKhz) > PRESET.freqTol) bad.push('częstotliwość');
  if (Math.abs(s.bwHz - PRESET.bwHz) > PRESET.bwTol) bad.push('szerokość pasma');
  if (s.sf !== PRESET.sf) bad.push('SF');
  if (pb != null && pb !== PRESET.pathBytes) bad.push('hash ścieżki');
  return bad.length ? `Mapper działa tylko przy presecie ${PRESET.name} (869,618 MHz · 62,5 kHz · SF6 · hash 2 B). W radiu nie pasuje: ${bad.join(', ')}.` : null;
}

export async function api(action, body, ms = 25000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(`${API}?action=${action}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal } : { signal: ac.signal });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { M.token = null; forgetToken(); }
    if (!r.ok || !j.ok) throw new Error(j.error || 'HTTP ' + r.status);
    return j;
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'serwer nie odpowiedział' : e.message === 'Failed to fetch' || e.message === 'Load failed' ? 'brak sieci' : e.message);
  } finally { clearTimeout(t); }
}

export async function loadConfig() {
  try {
    const j = await api('config');
    if (j.preset) Object.assign(PRESET, { name: j.preset.name, freqKhz: j.preset.freq_khz, bwHz: j.preset.bw_hz, sf: j.preset.sf, pathBytes: j.preset.path_bytes ?? 2, freqTol: j.preset.freq_tol_khz ?? 5, bwTol: j.preset.bw_tol_hz ?? 100 });
  } catch { /* zostaje domyślny SF6 */ }
  try {
    const j = await api('repeaters');
    M.reps = new Map((j.repeaters || []).map((r) => [r.id, r]));
  } catch { /* nazwy z kontaktów radia */ }
  changed();
}
export const repName = (id) => { const r = M.reps.get(id); if (r && r.name) return r.name; const c = [...R.contacts.values()].find((x) => x.pubKey.startsWith(id.slice(0, 8))); return c ? c.name : id.slice(0, 4).toUpperCase(); };
export const repPos = (id) => { const r = M.reps.get(id); if (r && r.lat != null) return r; const c = [...R.contacts.values()].find((x) => x.pubKey.startsWith(id.slice(0, 8))); return c && (c.lat || c.lon) ? c : null; };

/* ---------- konto: podpis wyzwania kluczem radia ---------- */
const tokens = () => store.get('mapTokens', {});
function forgetToken() { const t = tokens(); if (R.self) delete t[R.self.pubKey]; store.set('mapTokens', t); }

export async function sign(data) {
  const exp = (codes, ms) => waitFrame((b) => codes.includes(b[0]), ms);
  let w = exp([RESP.SIGN_START, RESP.ERR], 4000); await send(Uint8Array.of(33)); let r = await w;
  if (r[0] === RESP.ERR) throw new Error('radio odrzuciło podpisywanie');
  for (let i = 0; i < data.length; i += 100) {
    w = exp([RESP.OK, RESP.ERR], 4000); await send(Uint8Array.of(34, ...data.subarray(i, i + 100))); r = await w;
    if (r[0] !== RESP.OK) throw new Error('radio odrzuciło dane do podpisu');
  }
  w = exp([RESP.SIGNATURE, RESP.ERR], 6000); await send(Uint8Array.of(35)); r = await w;
  if (r[0] !== RESP.SIGNATURE || r.length < 65) throw new Error('radio nie zwróciło podpisu');
  return hex(r.subarray(1, 65));
}

/* konto dowolnego klucza (np. trackera z firmware SF6 Mapper): podpis wyzwania przez aktualne połączenie BLE */
export async function accountFor(key, nick) {
  const t = tokens()[key];
  if (t && t.exp * 1000 > Date.now() + 3600e3 && t.nick === nick) return t.token;
  const ch = await api('challenge');
  const sig = await sign(new TextEncoder().encode(ch.challenge));
  const j = await api('login', { key, challenge: ch.challenge, sig, nick });
  const all = tokens(); all[key] = { token: j.token, exp: j.exp, role: j.role, nick }; store.set('mapTokens', all);
  return j.token;
}

let loggingIn = null;
export async function ensureAccount(force = false) {
  if (!R.self || !R.connected) return false;
  const key = R.self.pubKey, nick = (R.self.name || '').trim().slice(0, 24);
  if (nick.length < 2) { M.acctErr = 'nazwa radia jest za krótka na nick (min. 2 znaki)'; changed(); return false; }
  const t = tokens()[key];
  if (!force && t && t.exp * 1000 > Date.now() + 3600e3 && t.nick === nick) { Object.assign(M, { token: t.token, nick, role: t.role, acctErr: null }); changed(); return true; }
  if (loggingIn) return loggingIn;
  loggingIn = (async () => {
    try {
      const ch = await api('challenge');
      let sig = '';
      try { sig = await sign(new TextEncoder().encode(ch.challenge)); } catch { /* serwer może przyjąć bez podpisu */ }
      const j = await api('login', { key, challenge: ch.challenge, sig, nick });
      const all = tokens(); all[key] = { token: j.token, exp: j.exp, role: j.role, nick }; store.set('mapTokens', all);
      Object.assign(M, { token: j.token, nick: j.nick, role: j.role, acctErr: null });
      return true;
    } catch (e) { M.token = null; M.acctErr = e.message; return false; }
    finally { loggingIn = null; changed(); }
  })();
  return loggingIn;
}

/* ---------- wysyłka kolejki ---------- */
let flushing = false;
export async function flush() {
  if (flushing || !M.queue.length) return;
  if (!M.token && !(await ensureAccount())) { M.srv = { state: 'err', msg: M.acctErr || 'nie zalogowano' }; changed(); return; }
  flushing = true;
  try {
    while (M.queue.length) {
      const batch = M.queue.slice(0, 100);
      const j = await api('submit', { token: M.token, samples: batch });
      M.queue.splice(0, batch.length); M.stats.saved += batch.length; save();
      M.srv = { state: 'ok', msg: j.bad_radio ? `serwer odrzucił ${j.bad_radio} (radio poza presetem)` : '' };
    }
  } catch (e) { M.srv = { state: 'err', msg: e.message }; }
  flushing = false; changed();
}
setInterval(() => { if (M.queue.length) flush(); }, 15000);
window.addEventListener('online', () => flush());

/* ---------- GPS ---------- */
const Cap = window.Capacitor;
const NATIVE = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
const BG = NATIVE && Cap.registerPlugin ? Cap.registerPlugin('BackgroundGeolocation') : null;
const KA = NATIVE && Cap.registerPlugin ? Cap.registerPlugin('KeepAwake') : null;
let watchId = null, wakeLock = null;

let prevPos = null;
function onPos(lat, lon, acc, speedMs) {
  const now = Date.now();
  // prędkość: z GPS (m/s), a gdy jej brak — z odległości między kolejnymi odczytami (wygładzona)
  let v = speedMs != null && speedMs >= 0 ? speedMs * 3.6 : null;
  if (v == null && prevPos && now - prevPos.ts > 1500) {
    const R0 = 6371e3, rad = Math.PI / 180, dLat = (lat - prevPos.lat) * rad, dLon = (lon - prevPos.lon) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat * rad) * Math.cos(prevPos.lat * rad) * Math.sin(dLon / 2) ** 2;
    v = (2 * R0 * Math.asin(Math.sqrt(a))) / ((now - prevPos.ts) / 1000) * 3.6;
  }
  if (v != null && v < 250) M.speed = M.speed == null ? v : M.speed * 0.6 + v * 0.4;
  if (!prevPos || now - prevPos.ts > 1500) prevPos = { lat, lon, ts: now };
  M.pos = { lat, lon, acc, ts: now };
  changed();
  if (M.running) tick(); // „zegar zapasowy”: w tle zwykłe zegary zwalniają, odczyty GPS przychodzą dalej
}
export const gpsSource = () => store.get('mapGps', 'phone'); // 'phone' | 'radio'
export function setGpsSource(s) { store.set('mapGps', s); if (watchId != null || radioT) { stopGps(); startGps(); } changed(); }
let radioT = 0;
async function startGps() {
  if (gpsSource() === 'radio') {
    const poll = async () => {
      const s = await refreshSelf();
      if (s && s.hasPos) { M.gpsErr = null; onPos(s.lat, s.lon, 0); }
      else if (R.connected) { M.gpsErr = 'radio nie ma pozycji GPS (brak fix albo wyłączony GPS)'; changed(); }
    };
    poll(); radioT = setInterval(poll, 5000);
    return;
  }
  if (BG) {
    watchId = await BG.addWatcher({ backgroundTitle: 'MeshSpeed mapuje zasięg SF6', backgroundMessage: 'Pingi discovery i zapis pozycji trwają w tle.', requestPermissions: true, stale: false, distanceFilter: 0 },
      (loc, err) => { if (err) { M.gpsErr = err.code === 'NOT_AUTHORIZED' ? 'brak zgody na lokalizację' : err.message; changed(); return; } if (loc) { M.gpsErr = null; onPos(loc.latitude, loc.longitude, loc.accuracy || 0, loc.speed); } });
  } else if (navigator.geolocation) {
    watchId = navigator.geolocation.watchPosition((p) => { M.gpsErr = null; onPos(p.coords.latitude, p.coords.longitude, p.coords.accuracy || 0, p.coords.speed); },
      (e) => { M.gpsErr = e.code === 1 ? 'brak zgody na lokalizację' : 'GPS niedostępny'; changed(); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  } else M.gpsErr = 'telefon nie udostępnia lokalizacji';
}
function stopGps() {
  if (radioT) { clearInterval(radioT); radioT = 0; }
  if (watchId == null) return;
  if (BG) BG.removeWatcher({ id: watchId }).catch(() => {}); else navigator.geolocation.clearWatch(watchId);
  watchId = null;
}
async function keepAwake(on) {
  try {
    if (KA) { await (on ? KA.keepAwake() : KA.allowSleep()); return; }
    if (on && navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* przeglądarka nie pozwala */ }
}
document.addEventListener('visibilitychange', () => { if (M.running && document.visibilityState === 'visible' && !KA) keepAwake(true); });

/* ---------- pętla mapowania ---------- */
let pend = null, stillAnchor = null, stillN = 0;
const rnd32 = () => (crypto.getRandomValues(new Uint32Array(1))[0] || 1) >>> 0;
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return [...b]; };

/* „Ty” na mapach: pozycja z GPS telefonu (świeża), a dopiero gdy jej brak — pozycja radia */
let lastAsk = 0;
export function myPos() {
  const fresh = M.pos && Date.now() - M.pos.ts < 120000;
  if (!fresh && Date.now() - lastAsk > 60000 && navigator.geolocation) {
    lastAsk = Date.now();
    navigator.geolocation.getCurrentPosition((p) => { if (!M.pos || Date.now() - M.pos.ts > 5000) { M.pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy || 0, ts: Date.now() }; changed(); } }, () => {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }
  if (fresh) return { lat: M.pos.lat, lon: M.pos.lon, src: 'phone' };
  return R.self && R.self.hasPos ? { lat: R.self.lat, lon: R.self.lon, src: 'radio' } : null;
}

/* podgląd pozycji na mapie Mappera, zanim włączysz mapowanie */
let preview = false;
export async function previewGps(on) {
  if (on && !preview && !M.running) { preview = true; await startGps(); }
  if (!on && preview && !M.running) { preview = false; stopGps(); }
}

export async function start() {
  const issue = presetIssue();
  if (issue) throw new Error(issue);
  if (!R.connected) throw new Error('radio rozłączone');
  Object.assign(M, { running: true, paused: false, sid: hex(crypto.getRandomValues(new Uint8Array(6))), stats: { sent: 0, hit: 0, miss: 0, saved: 0 }, points: [], last: null, history: [], stopArmed: 0, nextAt: Date.now() + 1500 });
  stillAnchor = null; stillN = 0;
  await keepAwake(true);
  if (preview) { preview = false; stopGps(); }
  await startGps();
  ensureAccount();
  changed();
}
export function stop(reason) {
  if (!M.running) return;
  M.running = false; M.paused = false; M.stopReason = reason || 'zatrzymano'; M.stopArmed = 0;
  stopGps(); keepAwake(false);
  if (pend) finish(pend);
  flush(); changed();
}
/* STOP wymaga potwierdzenia: drugie dotknięcie w ciągu 10 s */
export function stopTap() {
  if (M.stopArmed && Date.now() - M.stopArmed < 10000) { stop('zatrzymano'); return true; }
  M.stopArmed = Date.now(); changed();
  setTimeout(() => { if (M.stopArmed && Date.now() - M.stopArmed >= 10000) { M.stopArmed = 0; changed(); } }, 10100);
  return false;
}
export function setInterval_(s) { M.interval = INTERVALS.includes(s) ? s : 0; store.set('mapIntervalV2', M.interval); changed(); }

function tick() {
  if (!M.running) return;
  if (pend && Date.now() - pend.at > 7000) finish(pend);
  if (pend || Date.now() < M.nextAt) return;
  const p = M.pos;
  if (!p || Date.now() - p.ts > 120000) return; // brak świeżej pozycji (stara przyjmowana do 2 min na postoju)
  // auto-pauza: 4 pingi w jednym miejscu → czekamy, aż ruszysz o > 25 m
  if (stillAnchor && distBearing(stillAnchor, p).dist <= STILL_M) {
    if (stillN >= STILL_N) { if (!M.paused) { M.paused = true; changed(); } return; }
  } else { stillAnchor = { lat: p.lat, lon: p.lon }; stillN = 0; if (M.paused) { M.paused = false; changed(); } }
  ping(p);
}
setInterval(tick, 1000);
ble.on('state', (s) => { if (s === 'off' && M.running) stop('radio rozłączone'); });

async function ping(p) {
  if (!R.connected) return;
  if (presetIssue()) { stop('radio poza presetem SF6'); return; }
  const tag = rnd32();
  pend = { tag, at: Date.now(), ts: Math.floor(Date.now() / 1000), pos: { ...p }, hits: new Map(), n: M.stats.sent + 1 };
  M.nextAt = Date.now() + Math.max(20, effInterval()) * 1000;
  stillN++;
  try { await ask(Uint8Array.of(55, 0x80 | 1, 1 << 2, ...u32(tag)), [RESP.OK, RESP.ERR], 3000); }
  catch { /* brak potwierdzenia nie przerywa — odpowiedzi i tak mogą przyjść */ }
  M.stats.sent++; changed();
  setTimeout(() => { if (pend && pend.tag === tag) finish(pend); }, 6500);
}

function sample(pd, h) {
  const s = R.self || {};
  return {
    uid: `${pd.ts}-${pd.tag.toString(16)}-${h ? h.id.slice(0, 6) : 'x'}`, ts: pd.ts,
    lat: +pd.pos.lat.toFixed(6), lon: +pd.pos.lon.toFixed(6), acc: +(pd.pos.acc || 0).toFixed(1),
    rpt: h ? h.id : null, snr: h ? h.dn : null, usnr: h ? h.up : null, rssi: h ? h.rssi : null,
    freq: s.freqKhz ?? null, bw: s.bwHz ?? null, sf: s.sf ?? null, cr: s.cr ?? null, tx: s.txPower ?? null,
    pb: (R.dev && R.dev.pathBytes) ?? null, sid: M.sid, prof: 0,
  };
}
function finish(pd) {
  if (pd.done) return;
  pd.done = true;
  if (pend === pd) pend = null;
  const hits = [...pd.hits.values()].sort((a, b) => b.dn - a.dn);
  if (hits.length) M.stats.hit++; else M.stats.miss++;
  const rows = hits.length ? hits.map((h) => sample(pd, h)) : [sample(pd, null)]; // brak odpowiedzi zapisywany zawsze
  M.queue.push(...rows); save();
  M.last = { at: pd.at, pos: pd.pos, hits, n: pd.n };
  M.history.unshift(M.last); if (M.history.length > 30) M.history.length = 30;
  M.points.push({ lat: pd.pos.lat, lon: pd.pos.lon, hit: hits.length > 0, best: hits[0] || null, hits });
  if (M.points.length > 2000) M.points.shift();
  mapper.emit('ping', M.last);
  changed();
  flush();
}

/* odpowiedzi repeaterów: [0x8E][snr×4][rssi][dł.][0x90|typ][snr×4 u rpt][tag 4][klucz 8] */
ble.on('frame', (b) => {
  if (b[0] !== 0x8e || !pend || b.length < 18) return;
  const p = b.subarray(4);
  if ((p[0] & 0xf0) !== 0x90 || (p[0] & 0x0f) !== 2) return;
  if (new DataView(b.buffer, b.byteOffset).getUint32(6, true) !== pend.tag) return;
  const id = hex(p.subarray(6, 14));
  pend.hits.set(id, { id, dn: s8(b[1]) / 4, rssi: s8(b[2]), up: s8(p[1]) / 4 });
  heardFromDiscovery(id, 2, s8(b[1]) / 4);
  changed();
});
export const pending = () => (pend ? [...pend.hits.values()] : null);
