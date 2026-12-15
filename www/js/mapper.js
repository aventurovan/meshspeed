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
export const INTERVALS = [20, 30, 40, 50, 60, 90, 120];
/* jak w Mapperze SF6: przy ustawieniu „co 20 s” interwał skraca się z prędkością —
   do 50 km/h co 20 s, 51–70 km/h co 15 s, powyżej 70 km/h co 10 s; pozostałe ustawienia są stałe */
export function effInterval() {
  if (M.interval !== 20) return M.interval;
  const v = M.speed || 0;
  return v > 70 ? 10 : v > 50 ? 15 : 20;
}
const STILL_N = 4; // tyle pingów w jednym miejscu, potem pauza do ruchu
/* ustawienia mapowania — te same nazwy i wartości domyślne co w Mapperze SF6 */
const CFG_DEF = { autoPause: true, moveM: 25, maxAcc: 50, hitBeep: false, ant: 0, mnt: 0, carRpt: [], keepScreen: null };
export const mapCfg = () => {
  const c = { ...CFG_DEF, ...store.get('mapCfg', {}) };
  c.moveM = Math.max(10, Math.min(200, +c.moveM || 25)); c.maxAcc = Math.max(5, Math.min(500, +c.maxAcc || 50));
  c.ant = [0, 1, 2].includes(+c.ant) ? +c.ant : 0; c.mnt = [0, 1, 2, 3].includes(+c.mnt) ? +c.mnt : 0;
  c.carRpt = Array.isArray(c.carRpt) ? c.carRpt : [];
  return c;
};
export function setMapCfg(patch) { store.set('mapCfg', { ...mapCfg(), ...patch }); changed(); }
export const ANT = ['nie podaję', 'wbudowana', 'zewnętrzna'], MNT = ['nie podaję', 'pieszo', 'w aucie', 'na dachu auta'];
/* CAR RPT — repeatery w samochodach: ich odpowiedzi nie trafiają do pomiarów (lista własna + lista z serwera) */
const carNorm = (k) => String(k || '').toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 16);
export const carList = () => [...new Set([...mapCfg().carRpt, ...(M.carSrv || [])].map(carNorm).filter((k) => k.length >= 4))];
export const isCar = (id) => !!id && carList().some((k) => id.startsWith(k) || k.startsWith(id));
export function carAdd(k) { k = carNorm(k); if (k.length < 4) throw new Error('podaj co najmniej 4 znaki klucza (0–9, a–f)'); const c = mapCfg(); if (!c.carRpt.map(carNorm).includes(k)) setMapCfg({ carRpt: [...c.carRpt, k] }); return k; }
export function carRemove(k) { setMapCfg({ carRpt: mapCfg().carRpt.filter((x) => carNorm(x) !== carNorm(k)) }); }
/* dziennik sesji (jak w Mapperze): kind = '' | 'disc' | 'srv' | 'sys' | 'err' */
export function mlog(msg, kind = '') {
  M.log.push({ ts: Date.now(), msg, kind }); if (M.log.length > 600) M.log.splice(0, M.log.length - 600);
  mapper.emit('log');
}

export const PRESET = { name: 'SF6', freqKhz: 869618, bwHz: 62500, sf: 6, pathBytes: 2, freqTol: 1, bwTol: 100 };
export const M = {
  running: false, paused: false, interval: INTERVALS.includes(store.get('mapInterval', 20)) ? store.get('mapInterval', 20) : 20, nextAt: 0, speed: null,
  sid: null, pos: null, stats: { sent: 0, hit: 0, miss: 0, saved: 0 }, last: null, points: [],
  queue: store.get('mapQueue', []), srv: { state: '', msg: '' }, token: null, nick: null, role: null, acctErr: null,
  reps: new Map(), stopArmed: 0, history: [], log: [], note: '', carSrv: [], lastPingAt: 0,
};
const save = () => { if (M.queue.length > 3000) M.queue.splice(0, M.queue.length - 3000); store.set('mapQueue', M.queue); };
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
    if (j.preset) Object.assign(PRESET, { name: j.preset.name, freqKhz: j.preset.freq_khz, bwHz: j.preset.bw_hz, sf: j.preset.sf, pathBytes: j.preset.path_bytes ?? 2, freqTol: j.preset.freq_tol_khz ?? 1, bwTol: j.preset.bw_tol_hz ?? 100 });
    if (Array.isArray(j.car)) M.carSrv = j.car;
  } catch { /* zostaje domyślny SF6 */ }
  try {
    const j = await api('repeaters');
    // identyfikator z serwera musi być czystym hex — trafia potem do atrybutów HTML
    M.reps = new Map((j.repeaters || []).filter((r) => r && typeof r.id === 'string' && /^[0-9a-f]{4,64}$/i.test(r.id)).map((r) => [r.id, r]));
  } catch { /* nazwy z kontaktów radia */ }
  changed();
}
export const repName = (id) => { const r = M.reps.get(id); if (r && r.name) return r.name; const c = [...R.contacts.values()].find((x) => x.pubKey.startsWith(id.slice(0, 8))); return c ? c.name : id.slice(0, 4).toUpperCase(); };
export const repPos = (id) => { const r = M.reps.get(id); if (r && r.lat != null) return r; const c = [...R.contacts.values()].find((x) => x.pubKey.startsWith(id.slice(0, 8))); return c && (c.lat || c.lon) ? c : null; };

/* ---------- konto: podpis wyzwania kluczem radia ---------- */
const tokens = () => store.get('mapTokens', {});
function forgetToken() { const t = tokens(); if (R.self) delete t[R.self.pubKey]; store.set('mapTokens', t); }

export async function sign(data) {
  // przez wspólną kolejkę poleceń (ask) — odpowiedzi OK/ERR nie pomylą się z okresowymi odczytami statusu i wiadomości
  let r = await ask(Uint8Array.of(33), [RESP.SIGN_START, RESP.ERR], 4000);
  if (r[0] === RESP.ERR) throw new Error('radio odrzuciło podpisywanie');
  for (let i = 0; i < data.length; i += 100) {
    r = await ask(Uint8Array.of(34, ...data.subarray(i, i + 100)), [RESP.OK, RESP.ERR], 4000);
    if (r[0] !== RESP.OK) throw new Error('radio odrzuciło dane do podpisu');
  }
  r = await ask(Uint8Array.of(35), [RESP.SIGNATURE, RESP.ERR], 6000);
  if (r[0] !== RESP.SIGNATURE || r.length < 65) throw new Error('radio nie zwróciło podpisu');
  return hex(r.subarray(1, 65));
}

/* konto dowolnego klucza (np. trackera z firmware SF6 Mapper): podpis wyzwania przez aktualne połączenie BLE */
/* identyfikatory moich kont na serwerze (to radio + trackery zrzucane z tego telefonu) — do „Twoich pomiarów” */
export const myUids = () => new Set([M.uid, ...Object.values(tokens()).map((t) => t && t.uid)].filter((x) => x != null));
export async function accountFor(key, nick) {
  const t = tokens()[key];
  if (t && t.exp * 1000 > Date.now() + 3600e3 && t.nick === nick) return t.token;
  const ch = await api('challenge');
  const sig = await sign(new TextEncoder().encode(ch.challenge));
  const j = await api('login', { key, challenge: ch.challenge, sig, nick });
  const all = tokens(); all[key] = { token: j.token, exp: j.exp, role: j.role, nick, uid: j.uid ?? null }; store.set('mapTokens', all);
  return j.token;
}

let loggingIn = null;
export async function ensureAccount(force = false) {
  if (!R.self || !R.connected) return false;
  const key = R.self.pubKey, nick = (R.self.name || '').trim().slice(0, 24);
  if (nick.length < 2) { M.acctErr = 'nazwa radia jest za krótka na nick (min. 2 znaki)'; changed(); return false; }
  const t = tokens()[key];
  if (!force && t && t.exp * 1000 > Date.now() + 3600e3 && t.nick === nick) { Object.assign(M, { token: t.token, nick, role: t.role, uid: t.uid ?? null, acctErr: null }); changed(); return true; }
  if (loggingIn) return loggingIn;
  loggingIn = (async () => {
    try {
      const ch = await api('challenge');
      let sig = '';
      try { sig = await sign(new TextEncoder().encode(ch.challenge)); } catch { /* serwer może przyjąć bez podpisu */ }
      const j = await api('login', { key, challenge: ch.challenge, sig, nick });
      const all = tokens(); all[key] = { token: j.token, exp: j.exp, role: j.role, nick, uid: j.uid ?? null }; store.set('mapTokens', all);
      Object.assign(M, { token: j.token, nick: j.nick, role: j.role, uid: j.uid ?? null, acctErr: null });
      return true;
    } catch (e) { M.token = null; M.acctErr = e.message; return false; }
    finally { loggingIn = null; changed(); }
  })();
  return loggingIn;
}

/* ---------- wysyłka kolejki ---------- */
let flushing = false, flushErr = null;
const plPom = (n) => (n === 1 ? 'pomiar' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'pomiary' : 'pomiarów');
export async function flush() {
  if (flushing || !M.queue.length) return;
  if (!M.token && !(await ensureAccount())) { M.srv = { state: 'err', msg: M.acctErr || 'nie zalogowano' }; changed(); return; }
  flushing = true;
  let relogged = false;
  try {
    while (M.queue.length) {
      const batch = M.queue.slice(0, 100);
      let j;
      try { j = await api('submit', { token: M.token, samples: batch }); }
      catch (e) {
        // token wygasł albo został odrzucony: logujemy się ponownie i powtarzamy tę paczkę jeden raz
        if (!M.token && !relogged && (await ensureAccount(true))) { relogged = true; mlog('Sesja wygasła — zalogowano ponownie', 'srv'); continue; }
        throw e;
      }
      M.queue.splice(0, batch.length); M.stats.saved += batch.length; save();
      mlog(`Zapisano na serwerze: ${batch.length} ${plPom(batch.length)}`, 'srv');
      if (j.still) mlog(`Serwer pominął ${j.still} ${plPom(j.still)} z postoju (to samo miejsce, ten sam wynik).`, 'srv');
      if (j.bad_radio) mlog(`Serwer odrzucił ${j.bad_radio} ${plPom(j.bad_radio)}: radio niezgodne z presetem ${PRESET.name}.`, 'err');
      else if (j.rejected) mlog(`Serwer odrzucił ${j.rejected} ${plPom(j.rejected)} (niepoprawne dane).`, 'err');
      M.srv = { state: 'ok', msg: j.bad_radio ? `serwer odrzucił ${j.bad_radio} (radio poza presetem)` : '' };
    }
    if (flushErr) { flushErr = null; mlog('Połączenie z serwerem przywrócone — kolejka wysłana', 'srv'); }
  } catch (e) {
    M.srv = { state: 'err', msg: e.message };
    if (flushErr !== e.message) { flushErr = e.message; mlog(`Wysyłka do serwera nieudana (${e.message}) — w kolejce: ${M.queue.length}, ponowię`, 'err'); }
  }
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
  M.pos = { lat, lon, acc, ts: now, speed: speedMs != null && speedMs >= 0 ? speedMs : null };
  changed();
  if (M.running) { maybeResume(); tick(); if (M.queue.length && now - lastKick > 30000) { lastKick = now; flush(); } } // „zegar zapasowy”: w tle zwykłe zegary zwalniają, odczyty GPS przychodzą dalej
}
export const gpsSource = () => store.get('mapGps', 'phone'); // 'phone' | 'radio'
export function setGpsSource(s) { store.set('mapGps', s); if (watchId != null || radioT) { stopGps(); startGps(); } changed(); }
let radioT = 0, lastKick = 0;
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
/* Podczas mapowania: Android trzyma procesor w gotowości (blokada uśpienia), ekran może zgasnąć — chyba że włączysz
 * „Nie wygaszaj ekranu”. iPhone mapuje pewnie tylko przy włączonym ekranie, więc tam ekran zostaje zawsze. */
const ANDROID = NATIVE && Cap.getPlatform() === 'android';
const CarP = ANDROID && Cap.registerPlugin ? Cap.registerPlugin('MeshCar') : null;
export const keepScreen = () => { const v = mapCfg().keepScreen; return v == null ? !ANDROID : !!v; };
async function keepAwake(on) {
  try {
    if (CarP && CarP.cpuLock) CarP.cpuLock({ on }).then((r) => { if (on) mlog(r && r.held ? 'Praca w tle: procesor w gotowości' : 'Praca w tle: blokada uśpienia niedostępna', 'sys'); }).catch(() => { if (on) mlog('Praca w tle: blokada uśpienia niedostępna', 'sys'); });
    if (KA) { await (on && (keepScreen() || !ANDROID) ? KA.keepAwake() : KA.allowSleep()); return; }
    if (on && !keepScreen()) return;
    if (on && navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* przeglądarka nie pozwala */ }
}
document.addEventListener('visibilitychange', () => { if (M.running && document.visibilityState === 'visible' && !KA) keepAwake(true); });

/* ---------- pętla mapowania ---------- */
let pend = null, still = null, lastIv = 0;
const rnd32 = () => (crypto.getRandomValues(new Uint32Array(1))[0] || 1) >>> 0;
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return [...b]; };

/* jednorazowy odczyt pozycji telefonu. W aplikacji przez natywną wtyczkę lokalizacji — zwykłe navigator.geolocation
   w WebView na iPhonie pyta za każdym razem „localhost chce użyć Twojego położenia”. */
export function phoneFix(timeout = 15000) {
  return new Promise((res) => {
    if (M.pos && Date.now() - M.pos.ts < 30000) return res({ lat: M.pos.lat, lon: M.pos.lon, acc: M.pos.acc || 0 });
    if (BG) {
      let id = null, done = false;
      const fin = (v) => {
        if (done) return; done = true; clearTimeout(t);
        if (id != null) BG.removeWatcher({ id }).catch(() => {});
        res(v);
      };
      const t = setTimeout(() => fin(null), timeout);
      BG.addWatcher({ requestPermissions: true, stale: true, distanceFilter: 0 }, (loc, err) => {
        if (loc) fin({ lat: loc.latitude, lon: loc.longitude, acc: loc.accuracy || 0 }); else if (err) fin(null);
      }).then((w) => { id = w; if (done) BG.removeWatcher({ id: w }).catch(() => {}); }).catch(() => fin(null));
      return;
    }
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy || 0 }), () => res(null), { enableHighAccuracy: true, timeout, maximumAge: 30000 });
  });
}

/* „Ty” na mapach: pozycja z GPS telefonu (świeża), a dopiero gdy jej brak — pozycja radia */
let lastAsk = 0;
export function myPos() {
  const fresh = M.pos && Date.now() - M.pos.ts < 120000;
  if (!fresh && Date.now() - lastAsk > 60000 && (BG || navigator.geolocation)) {
    lastAsk = Date.now();
    phoneFix().then((p) => { if (p && (!M.pos || Date.now() - M.pos.ts > 5000)) { M.pos = { lat: p.lat, lon: p.lon, acc: p.acc, ts: Date.now() }; changed(); } });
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
  if (R.connected) await refreshSelf().catch(() => {}); // świeży odczyt ustawień radia przed startem
  const issue = presetIssue();
  if (issue) throw new Error(issue);
  if (!R.connected) throw new Error('radio rozłączone');
  Object.assign(M, { running: true, paused: false, sid: hex(crypto.getRandomValues(new Uint8Array(6))), stats: { sent: 0, hit: 0, miss: 0, saved: 0 }, points: [], last: null, history: [], stopArmed: 0, nextAt: Math.max(Date.now() + 1500, M.lastPingAt + effInterval() * 1000), note: '', runStart: Date.now() });
  still = null; lastIv = 0;
  mlog(`Mapowanie uruchomione · ping co ${effInterval()} s${mapCfg().autoPause ? ' · pauza na postoju' : ''}`, 'sys');
  await keepAwake(true);
  if (preview) { preview = false; stopGps(); }
  await startGps();
  ensureAccount();
  changed();
}
export function stop(reason) {
  if (!M.running) return;
  M.running = false; M.paused = false; M.stopReason = reason || 'zatrzymano'; M.stopArmed = 0; M.note = '';
  mlog(`Mapowanie zatrzymane (${M.stopReason}) · ${M.stats.sent} pingów, ${M.stats.hit} z odpowiedzią`, 'sys');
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
export function setInterval_(s) { M.interval = INTERVALS.includes(s) ? s : 20; store.set('mapInterval', M.interval); changed(); }

function skip(why) {
  M.note = 'Pominięto: ' + why; mlog('Pominięto ping: ' + why);
  M.nextAt = Date.now() + effInterval() * 1000; changed(); // następna próba za pełny odstęp (jak w Mapperze)
}
const moveThreshold = (p) => Math.max(mapCfg().moveM, 1.5 * (p.acc || 0));
/* przy każdym odczycie GPS w trakcie pauzy: ruch ponad próg → pingi wracają od razu (odstęp i tak jest pilnowany) */
function maybeResume() {
  const p = M.pos;
  if (!M.running || !M.paused || !still || !p || p.acc > mapCfg().maxAcc) return;
  if (distBearing(still, p).dist > moveThreshold(p)) {
    M.paused = false; M.note = ''; mlog('Ruch wykryty — wznawiam pingi');
    M.nextAt = Math.max(Date.now(), M.lastPingAt + effInterval() * 1000); changed();
  }
}
function tick() {
  if (!M.running) return;
  if (pend && Date.now() - pend.at > 9000) finish(pend); // zegar strony w tle bywa wstrzymany — domykamy ping z odczytu GPS
  const ivS = effInterval();
  if (ivS !== lastIv) { if (lastIv) mlog(`Ping co ${ivS} s${ivS < 20 ? ` (prędkość ${Math.round(M.speed || 0)} km/h)` : ''}`); lastIv = ivS; }
  if (pend) return;
  // nigdy częściej niż ustawiony odstęp — także po restarcie i po pauzie
  const due = Math.max(M.nextAt, M.lastPingAt + ivS * 1000);
  if (Date.now() < due) return;
  ping();
}
setInterval(tick, 1000);
ble.on('state', (s) => { if (s === 'off' && M.running) stop('radio rozłączone'); });

async function ping() {
  const c = mapCfg();
  if (loggingIn) return skip('trwa logowanie kluczem radia');
  if (!R.connected) return skip('brak połączenia z radiem');
  if (presetIssue()) return skip('radio niezgodne z presetem ' + PRESET.name);
  const p = M.pos;
  if (!p) return skip('brak pierwszego odczytu GPS');
  if (c.autoPause && M.paused) { M.note = 'Pauza — czekam na ruch'; return; } // postój: po cichu czekamy na ruch
  const age = Date.now() - p.ts;
  // stojący telefon (zwłaszcza iPhone) nie podaje nowych pozycji; ostatni dokładny odczyt bez ruchu przyjmujemy do 2 min
  const stillFix = age <= 120000 && p.acc <= c.maxAcc && (p.speed == null || p.speed < 0.7);
  if (age > 15000 && !stillFix) return skip(`GPS nie odświeża się od ${Math.round(age / 1000)} s`);
  if (p.acc > c.maxAcc) return skip(`GPS ±${Math.round(p.acc)} m (limit ${c.maxAcc} m)`);
  if (c.autoPause) { // po 4 pingach w miejscu — pauza do ruchu
    const thr = moveThreshold(p);
    if (!still || distBearing(still, p).dist > thr) {
      if (M.paused) mlog('Ruch wykryty — wznawiam pingi');
      still = { lat: p.lat, lon: p.lon, n: 0 }; M.paused = false;
    }
    if (still.n >= STILL_N) {
      if (!M.paused) { M.paused = true; mlog(`Postój wykryty — pingi wstrzymane do ruchu (ponad ${Math.round(thr)} m)`); }
      M.note = 'Pauza — czekam na ruch'; changed();
      return;
    }
  } else M.paused = false;

  const tag = rnd32();
  pend = { tag, at: Date.now(), ts: Math.floor(Date.now() / 1000), pos: { lat: p.lat, lon: p.lon, acc: p.acc }, hits: new Map(), n: M.stats.sent + 1 };
  M.lastPingAt = Date.now(); M.nextAt = M.lastPingAt + effInterval() * 1000;
  try { await ask(Uint8Array.of(55, 0x80 | 1, 1 << 2, ...u32(tag)), [RESP.OK, RESP.ERR], 3000); }
  catch { /* brak potwierdzenia nie przerywa — odpowiedzi i tak mogą przyjść */ }
  M.stats.sent++; M.note = ''; if (c.autoPause && still) still.n++;
  mlog(`Discovery wysłany (#${M.stats.sent}) · pozycja GPS ±${Math.round(p.acc || 0)} m`, 'disc');
  changed();
  const pd = pend;
  setTimeout(() => { if (pd && !pd.done) finish(pd); }, Math.min(6500, Math.max(2000, M.interval * 1000 - 1000)));
}

/* piknięcie przy odpowiedzi repeatera: Android — dźwięk natywny (gra też przy zgaszonym ekranie), reszta — z przeglądarki */
let beepCtx = null;
window.addEventListener('pointerdown', () => { try { beepCtx = beepCtx || new (window.AudioContext || window.webkitAudioContext)(); if (beepCtx.state === 'suspended') beepCtx.resume(); } catch { beepCtx = null; } }, { passive: true });
export function hitBeep(force) {
  if (!mapCfg().hitBeep && !force) return;
  window.__mapBeeps = (window.__mapBeeps || 0) + 1;
  if (CarP && CarP.beep) { CarP.beep().catch(() => {}); return; }
  try {
    if (!beepCtx) return;
    const t = beepCtx.currentTime, o = beepCtx.createOscillator(), g = beepCtx.createGain();
    o.type = 'sine'; o.frequency.value = 1760;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g); g.connect(beepCtx.destination); o.start(t); o.stop(t + 0.14);
  } catch { /* brak dźwięku */ }
}

function sample(pd, h) {
  const s = R.self || {};
  return {
    uid: `${pd.ts}-${pd.tag.toString(16)}-${h ? h.id.slice(0, 6) : 'x'}`, ts: pd.ts,
    lat: +pd.pos.lat.toFixed(6), lon: +pd.pos.lon.toFixed(6), acc: +(pd.pos.acc || 0).toFixed(1),
    rpt: h ? h.id : null, snr: h ? h.dn : null, usnr: h ? h.up : null, rssi: h ? h.rssi : null,
    freq: s.freqKhz ?? null, bw: s.bwHz ?? null, sf: s.sf ?? null, cr: s.cr ?? null, tx: s.txPower ?? null,
    pb: (R.dev && R.dev.pathBytes) ?? null, sid: M.sid, prof: mapCfg().ant * 10 + mapCfg().mnt,
  };
}
function finish(pd) {
  if (pd.done) return;
  pd.done = true;
  if (pend === pd) pend = null;
  const hits = [...pd.hits.values()].sort((a, b) => b.dn - a.dn);
  if (hits.length) { M.stats.hit++; hitBeep(); } else { M.stats.miss++; mlog('Discovery: brak odpowiedzi repeaterów', 'disc'); }
  const rows = hits.length ? hits.map((h) => sample(pd, h)) : [sample(pd, null)]; // brak odpowiedzi zapisywany zawsze
  M.queue.push(...rows); save();
  M.last = { at: pd.at, pos: pd.pos, hits, n: pd.n };
  M.history.unshift(M.last); if (M.history.length > 30) M.history.length = 30;
  M.points.push({ ts: Date.now(), lat: pd.pos.lat, lon: pd.pos.lon, hit: hits.length > 0, best: hits[0] || null, hits });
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
  if (isCar(id)) { mlog(`Pominięto CAR RPT ${repName(id)} (wykluczony w ustawieniach)`, 'disc'); return; } // nie liczy się jako odpowiedź
  pend.hits.set(id, { id, dn: s8(b[1]) / 4, rssi: s8(b[2]), up: s8(p[1]) / 4 });
  { const h = pend.hits.get(id), rp = repPos(id); mlog(`${repName(id)} · SNR ${h.dn.toFixed(1).replace('.', ',')} dB · RSSI ${h.rssi} dBm${rp ? ` · ${(distBearing(pend.pos, rp).dist / 1000).toFixed(1).replace('.', ',')} km` : ''}`, 'disc'); }
  heardFromDiscovery(id, 2, s8(b[1]) / 4);
  changed();
});
export const pending = () => (pend ? [...pend.hits.values()] : null);
