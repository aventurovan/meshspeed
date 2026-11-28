/* MeshSpeed — sesja z radiem: powitanie, odczyty stanu, kontakty, nasłuch logu odbioru.
 * Wszystko, co pokazuje Pulpit, trzymamy w R (stan) i ogłaszamy zdarzeniem 'change'. */
import { ble, send } from './ble.js';
import {
  cmd, RESP, PUSH, STATS, parseSelfInfo, parseDeviceInfo, parseBattery, parseStats, parseCustomVars,
  parseContact, parseRxLog, parseAdvert, PAYLOAD, nodeCode,
} from './protocol.js';
import { Emitter, store, sleep } from './util.js';

export const radio = new Emitter(); // zdarzenia: change, log
export const nearMin = () => store.get('nearMin', 30); // „w zasięgu teraz” = słyszany bezpośrednio w ostatnich X min (10/30/60)

export const R = {
  connected: false,
  self: null, // SELF_INFO
  dev: null, // DEVICE_INFO
  battMv: null, battAt: 0,
  uptime: null, noise: null, queue: null,
  gpsVar: undefined, // '1' | '0' | undefined (radio bez GPS)
  contacts: new Map(), // klucz → kontakt
  contactsCount: null,
  contactsOk: false,
  heard: new Map(), // kod sąsiada → {ts, snr}
  lastAdvert: store.get('lastAdvert', null),
  heardAdv: new Map(store.get('heardAdv', [])), // usłyszane adverty węzłów, których nie ma w kontaktach radia
  autoadd: null, // {manual, config, maxHops}
  rxLog: [], // ostatnie odebrane pakiety (Widmo, Narzędzia)
  radioStats: [], // próbki: {ts, noise, rssi, snr, txAir, rxAir}
};

const log = (m) => radio.emit('log', m);
let changeT = 0;
const changed = () => { cancelAnimationFrame(changeT); changeT = requestAnimationFrame(() => radio.emit('change', R)); };

/* ---------- oczekiwanie na odpowiedź ---------- */
const waiters = [];
export function waitFrame(pred, ms = 3000) {
  let w;
  const p = new Promise((res, rej) => {
    w = { pred, res, t: setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); rej(new Error('brak odpowiedzi radia')); }, ms) };
    waiters.push(w);
  });
  p.catch(() => {});
  p.cancel = () => { clearTimeout(w.t); const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); };
  return p;
}
/* Pytania do radia idą po kolei (jedno naraz): odpowiedzi OK/ERR nie mają numeru pytania, więc dwa równoległe
 * pytania mogłyby zamienić się odpowiedziami. */
let askChain = Promise.resolve();
export function ask(bytes, codes, ms, extra) {
  const run = async () => {
    const w = waitFrame((b) => codes.includes(b[0]) && (!extra || extra(b)), ms);
    try { await send(bytes); } catch (e) { w.cancel(); throw e; }
    return w;
  };
  const p = askChain.then(run, run);
  askChain = p.catch(() => {});
  return p;
}

/* Druga aplikacja na tym samym radiu (np. jedna przez Bluetooth, druga przez WiFi): radio wysyła odpowiedzi na wszystkie
 * połączenia, więc trafiają do nas odpowiedzi, o które nie pytaliśmy. Liczymy takie „bezpańskie” odpowiedzi i ostrzegamy. */
const REPLY_ONLY = new Set([0, 1, 2, 4, 6, 9, 24, 28, 29]);
let stray = [];
function noteStray() {
  const now = Date.now();
  stray.push(now); stray = stray.filter((t) => now - t < 60000);
  if (stray.length >= 5 && (!R.otherApp || now - R.otherApp > 600000)) { R.otherApp = now; radio.emit('otherapp'); changed(); }
}
/* ---------- ramki z radia ---------- */
ble.on('frame', (b) => {
  let matched = false;
  for (const w of waiters.slice()) if (w.pred(b)) { matched = true; clearTimeout(w.t); waiters.splice(waiters.indexOf(w), 1); w.res(b); }
  if (!matched && REPLY_ONLY.has(b[0]) && R.connected) noteStray();
  switch (b[0]) {
    case RESP.SELF_INFO: {
      const s = parseSelfInfo(b);
      if (s) { R.self = s; store.set('self', s); changed(); }
      break;
    }
    case RESP.DEVICE_INFO: R.dev = parseDeviceInfo(b); store.set('dev', R.dev); changed(); break;
    case RESP.BATT_AND_STORAGE: { const x = parseBattery(b); if (x) { R.battMv = x.mv; R.battAt = Date.now(); R.storage = x; changed(); } break; }
    case RESP.STATS: {
      const x = parseStats(b);
      if (x.type === STATS.CORE) { R.uptime = x.uptime; R.queue = x.queue; if (x.mv) { R.battMv = x.mv; R.battAt = Date.now(); } }
      if (x.type === STATS.PACKETS) R.pkts = { recv: x.recv, sent: x.sent };
      if (x.type === STATS.RADIO) {
        R.noise = x.noise;
        R.radioStats.push({ ts: Date.now(), noise: x.noise, rssi: x.lastRssi, snr: x.lastSnr, txAir: x.txAir, rxAir: x.rxAir });
        if (R.radioStats.length > 3000) R.radioStats.splice(0, R.radioStats.length - 3000);
      }
      changed();
      break;
    }
    case RESP.CUSTOM_VARS: R.gpsVar = parseCustomVars(b).gps; changed(); break;
    case RESP.CONTACTS_START: R.contactsCount = new DataView(b.buffer, b.byteOffset).getUint32(1, true); changed(); break;
    case RESP.CONTACT: {
      const c = parseContact(b);
      if (c) { c.raw = b.slice(); R.contacts.set(c.pubKey, c); if (R.contacts.size > (R.contactsCount || 0)) R.contactsCount = R.contacts.size; for (const k of [...R.heardAdv.keys()]) if (c.pubKey.startsWith(k)) R.heardAdv.delete(k); changed(); }
      break;
    }
    case PUSH.NEW_ADVERT: { // advert węzła spoza kontaktów (radio go nie zapisało — dodawanie ręczne)
      const c = parseContact(b);
      if (c) { c.raw = b.slice(); rememberHeard(c.pubKey, { name: c.name, type: c.type, lat: c.lat, lon: c.lon, raw: [...b] }); }
      break;
    }
    case 25: R.autoadd = { ...(R.autoadd || {}), config: b[1], maxHops: b[2] ?? 0 }; changed(); break; // RESP_CODE_AUTOADD_CONFIG
    case PUSH.CONTACT_DELETED: break; // licznik odświeży się przy następnej synchronizacji
    case PUSH.LOG_RX_DATA: onRx(b); break;
    case RESP.ERR: break;
  }
});

/* log odbioru: kto jest w zasięgu bezpośrednio + ostatni usłyszany advert */
function onRx(b) {
  const p = parseRxLog(b);
  if (!p) return;
  const now = Date.now();
  R.rxLog.push({ ts: now, type: p.type, route: p.route, hops: p.hops, path: p.path, snr: p.snr, rssi: p.rssi, len: p.payload.length });
  if (R.rxLog.length > 2000) R.rxLog.splice(0, R.rxLog.length - 2000);
  radio.emit('rx', p);
  if (p.flood && p.hops > 0) {
    // ostatni hop ścieżki to repeater, którego słyszymy bezpośrednio
    const code = p.path[p.path.length - 1].toUpperCase();
    R.heard.set(code, { ts: now, snr: p.snr });
  }
  if (p.type === PAYLOAD.ADVERT) {
    const a = parseAdvert(p.payload);
    if (a && (!R.self || a.pubKey !== R.self.pubKey)) {
      const bytes = (R.dev && R.dev.pathBytes) || 2;
      if (p.hops === 0) R.heard.set(nodeCode(a.pubKey, bytes), { ts: now, snr: p.snr });
      const known = R.contacts.get(a.pubKey);
      if (!known) rememberHeard(a.pubKey, { name: a.name, type: a.type, lat: a.lat, lon: a.lon, hops: p.hops, snr: p.snr });
      else { if (a.lat || a.lon) { known.lat = a.lat; known.lon = a.lon; } known.heardAt = now; known.heardSnr = p.snr; known.heardHops = p.hops; }
      R.lastAdvert = {
        pubKey: a.pubKey, code: nodeCode(a.pubKey, bytes), name: a.name || (known && known.name) || null, type: a.type,
        lat: a.lat, lon: a.lon, hops: p.hops, path: p.path, snr: p.snr, ts: now,
      };
      store.set('lastAdvert', R.lastAdvert);
    }
  }
  changed();
}

function rememberHeard(pk, o) {
  if (R.contacts.has(pk) || [...R.contacts.keys()].some((k) => k.startsWith(pk))) return;
  if (pk.length === 64) for (const k of [...R.heardAdv.keys()]) if (k.length < 64 && pk.startsWith(k)) R.heardAdv.delete(k); // wpis z discovery zastąpiony pełnym advertem
  const prev = R.heardAdv.get(pk) || {};
  R.heardAdv.set(pk, { ...prev, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)), pubKey: pk, ts: Date.now() });
  if (R.heardAdv.size > 600) { const old = [...R.heardAdv.values()].sort((a, b) => a.ts - b.ts)[0]; R.heardAdv.delete(old.pubKey); }
  clearTimeout(heardT); heardT = setTimeout(() => store.set('heardAdv', [...R.heardAdv.entries()].map(([k, v]) => [k, { ...v }])), 2000);
  changed();
}
let heardT = 0;
/* węzeł z odpowiedzi Discovery (radio zna tylko 8 bajtów klucza) — trafia do „Usłyszane”, jeśli nie ma go w kontaktach */
export function heardFromDiscovery(id16, type, snr) {
  R.heard.set(nodeCode(id16, (R.dev && R.dev.pathBytes) || 2), { ts: Date.now(), snr, src: 'discovery' }); // odpowiedź na discovery = zasięg bezpośredni
  changed();
  if ([...R.heardAdv.keys()].some((k) => k.length === 64 && k.startsWith(id16))) { const h = [...R.heardAdv.values()].find((x) => x.pubKey.startsWith(id16)); h.ts = Date.now(); h.snr = snr; h.hops = 0; changed(); return; }
  rememberHeard(id16, { type, snr, hops: 0, src: 'discovery' });
}

export function nearCount(now = Date.now()) {
  let n = 0;
  const win = nearMin() * 60000;
  for (const [k, v] of R.heard) { if (now - v.ts <= win) n++; else if (now - v.ts > 3600e3) R.heard.delete(k); }
  return n;
}

/* ---------- powitanie i odczyty ---------- */
async function quiet(fn) { try { await fn(); } catch { /* radio nie zna komendy albo nie odpowiedziało */ } }

/* Pobranie kontaktów. Pytanie idzie kolejką (ERR innego pytania nie kończy pobierania), po CONTACTS_START czekamy już tylko
 * na END_OF_CONTACTS — czas rośnie z liczbą kontaktów. R.contactsOk = lista w aplikacji jest pełna (warunek automatycznego usuwania). */
async function syncContacts() {
  R.contacts.clear(); R.contactsOk = false;
  const end = waitFrame((b) => b[0] === RESP.END_OF_CONTACTS, 600000);
  let r;
  try { r = await ask(cmd.contacts(), [RESP.CONTACTS_START, RESP.ERR], 5000); } catch (e) { end.cancel(); throw e; }
  if (r[0] !== RESP.CONTACTS_START) { end.cancel(); throw new Error('radio odrzuciło pobieranie kontaktów'); }
  const total = new DataView(r.buffer, r.byteOffset).getUint32(1, true);
  let t;
  await Promise.race([end, new Promise((res) => { t = setTimeout(res, 20000 + total * 150); })]);
  clearTimeout(t); end.cancel();
  R.contactsOk = R.contacts.size >= total;
  R.contactsCount = Math.max(R.contacts.size, total);
  if (!R.contactsOk) log(`Pobrano ${R.contacts.size} z ${total} kontaktów`);
  changed();
}

async function refreshStatus() {
  if (!R.connected) return;
  await quiet(() => ask(cmd.battery(), [RESP.BATT_AND_STORAGE, RESP.ERR], 3000));
  await quiet(() => ask(cmd.stats(STATS.CORE), [RESP.STATS, RESP.ERR], 3000));
  await quiet(() => ask(cmd.stats(STATS.RADIO), [RESP.STATS, RESP.ERR], 3000));
}

async function refreshGps() {
  if (!R.connected) return;
  await quiet(() => ask(cmd.customVars(), [RESP.CUSTOM_VARS, RESP.ERR, RESP.DISABLED], 3000));
  // pozycję radia odświeża SELF_INFO (APP_START) — nie w trakcie pobierania kontaktów
  if (!syncing) await quiet(() => ask(cmd.appStart(), [RESP.SELF_INFO], 3000));
}

let syncing = false, timers = [];
/* Kontrola połączenia: radio połączone, ale nie odpowiada albo odpowiada tylko częściowo — typowe po wgraniu firmware,
 * gdy telefon ma stare parowanie Bluetooth. kind: 'cisza' (brak odpowiedzi na powitanie), 'sync' (radio nie oddaje wiadomości). */
export function linkProblem(kind) {
  if (!R.connected || R.link) return;
  R.link = { kind, at: Date.now() };
  log('Radio odpowiada tylko częściowo (' + kind + ')');
  radio.emit('link', kind);
}
async function tryAsk(fn) { try { await fn(); return true; } catch { return false; } }
async function handshake() {
  R.link = null;
  const okQ = await tryAsk(() => ask(cmd.deviceQuery(), [RESP.DEVICE_INFO], 3000));
  await sleep(100);
  let okA = await tryAsk(() => ask(cmd.appStart(), [RESP.SELF_INFO], 4000));
  if (!okQ && !okA && R.connected) { // jeszcze jedna próba, zanim uznamy, że radio milczy
    await sleep(800);
    okA = await tryAsk(() => ask(cmd.appStart(), [RESP.SELF_INFO], 4000));
  }
  if (!R.connected) return;
  if (!okQ && !okA) { linkProblem('cisza'); return; } // bez powitania reszta nie ma sensu — nie udajemy, że radio działa
  await quiet(() => ask(cmd.setTime(), [RESP.OK, RESP.ERR], 3000)); // radio bez GPS dostaje czas z telefonu
  radio.emit('greeted'); // w tle: wiadomości najpierw, zanim system znów uśpi aplikację (pełna lista kontaktów potrwa)
  await refreshStatus();
  await quiet(() => ask(cmd.customVars(), [RESP.CUSTOM_VARS, RESP.ERR, RESP.DISABLED], 3000));
  syncing = true;
  try { await syncContacts(); } catch (e) { log('Nie udało się pobrać kontaktów: ' + e.message); } finally { syncing = false; }
  await quiet(() => ask(Uint8Array.of(59), [25, RESP.ERR], 2500)); // ustawienia automatycznego dodawania
  if (R.self) R.autoadd = { ...(R.autoadd || {}), manual: R.self.manualAdd };
  autoPrune();
  radio.emit('ready');
}

ble.on('state', async (s) => {
  timers.forEach(clearInterval); timers = [];
  R.connected = s === 'on' && ble.mode !== 'tracker';
  changed();
  if (s !== 'on' || ble.mode === 'tracker') return; // tracker: bez powitania companiona i bez zapamiętywania urządzenia
  store.set('device', ble.device.tcp ? { id: ble.device.id, name: ble.device.name, tcp: ble.device.tcp } : { id: ble.device.id, name: ble.device.name });
  await handshake();
  timers.push(setInterval(() => { if (document.visibilityState === 'visible') refreshStatus(); }, 60000));
  timers.push(setInterval(() => { if (document.visibilityState === 'visible') refreshGps(); }, 90000));
  timers.push(setInterval(changed, 30000)); // „x min temu”, wygasanie „w zasięgu”
});

/* ---------- akcje ---------- */
/* ---------- kontakty: ulubione, dodawanie, usuwanie, automatyczne dodawanie ---------- */
const keyB = (pk) => pk.match(/../g).map((x) => parseInt(x, 16));
export async function setFavourite(pk, on) {
  const c = R.contacts.get(pk);
  if (!c || !c.raw) throw new Error('brak kontaktu w radiu');
  const f = c.raw.slice(); f[0] = 9; f[34] = on ? (f[34] | 1) : (f[34] & 0xfe);
  const r = await ask(f, [RESP.OK, RESP.ERR], 4000);
  if (r[0] !== RESP.OK) throw new Error('radio odrzuciło zmianę');
  c.flags = f[34]; c.raw[34] = f[34]; changed();
}
/* Trasa, którą przyszedł ostatni advert kontaktu (radio pamięta kilkanaście ostatnich): {ts, codes[]} albo null. */
export async function getAdvertPath(pk) {
  const b = await ask(Uint8Array.of(42, 0, ...keyB(pk)), [22, RESP.ERR], 3000);
  if (b[0] !== 22 || b.length < 6) return null;
  const ts = new DataView(b.buffer, b.byteOffset).getUint32(1, true), pl = b[5];
  if (pl === 0xff) return { ts, codes: [] };
  const hs = (pl >> 6) + 1, hops = pl & 63, codes = [];
  for (let i = 0; i < hops && 6 + (i + 1) * hs <= b.length; i++) codes.push(Array.from(b.subarray(6 + i * hs, 6 + (i + 1) * hs), (x) => x.toString(16).padStart(2, '0')).join(''));
  return { ts, codes };
}
/* „Znajdź trasę”: zapytanie floodem do kontaktu (CMD 52); odpowiedź 0x8D niesie trasę do kontaktu i trasę powrotną */
const readPath = (b, at) => {
  const pl = b[at]; if (pl === undefined || pl === 0xff) return { pl: 0xff, codes: [], bytes: new Uint8Array(0), next: at + 1 };
  const hs = (pl >> 6) + 1, hops = pl & 63, codes = [];
  for (let i = 0; i < hops && at + 1 + (i + 1) * hs <= b.length; i++) codes.push(Array.from(b.subarray(at + 1 + i * hs, at + 1 + (i + 1) * hs), (x) => x.toString(16).padStart(2, '0')).join(''));
  return { pl, codes, bytes: b.slice(at + 1, at + 1 + hops * hs), next: at + 1 + hops * hs };
};
export async function discoverPath(pk) {
  if (!R.connected) throw new Error('radio rozłączone');
  const t0 = Date.now();
  const r = await ask(Uint8Array.of(52, 0, ...keyB(pk)), [RESP.SENT, RESP.ERR], 5000);
  if (r[0] !== RESP.SENT) throw new Error(r[1] === 2 ? 'radio nie zna tego kontaktu' : 'radio odrzuciło polecenie');
  const est = new DataView(r.buffer, r.byteOffset).getUint32(6, true);
  let b;
  try { b = await waitFrame((x) => x[0] === 0x8d && Array.from(x.subarray(2, 8), (v) => v.toString(16).padStart(2, '0')).join('') === pk.slice(0, 12), Math.max(10000, Math.min(30000, est * 2 + 4000))); }
  catch { throw new Error('kontakt nie odpowiedział — jest poza zasięgiem albo wyłączony'); }
  const out = readPath(b, 8), back = readPath(b, out.next);
  return { ms: Date.now() - t0, out, back };
}
/* zapisanie znalezionej trasy w kontakcie radia (CMD 9 z tą samą ramką kontaktu i nową trasą) */
export async function savePath(pk, path) {
  const c = R.contacts.get(pk);
  if (!c || !c.raw || c.raw.length < 136) throw new Error('brak kontaktu w radiu');
  if (path.bytes.length > 64) throw new Error('trasa jest za długa');
  const f = c.raw.slice(); f[0] = 9; f[35] = path.pl; f.fill(0, 36, 100); f.set(path.bytes, 36);
  const r = await ask(f, [RESP.OK, RESP.ERR], 4000);
  if (r[0] !== RESP.OK) throw new Error('radio nie zapisało trasy');
  c.raw = Uint8Array.of(3, ...f.subarray(1)); c.outPathLen = path.pl === 0xff ? -1 : path.pl; changed();
}
/* Dodanie kontaktu z linku / kodu QR (klucz publiczny, nazwa, typ) — trasa flood, bez pozycji. */
export async function addContactManual(pk, name, type = 1) {
  pk = String(pk || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(pk)) throw new Error('klucz publiczny musi mieć 64 znaki szesnastkowe');
  if (R.contacts.has(pk)) return R.contacts.get(pk);
  if (R.self && R.self.pubKey === pk) throw new Error('to jest Twój własny kontakt');
  const f = new Uint8Array(1 + 32 + 3 + 64 + 32 + 12);
  f[0] = 9; f.set(keyB(pk), 1); f[33] = type >= 1 && type <= 4 ? type : 1; f[34] = 0; f[35] = 0xff;
  f.set(new TextEncoder().encode(name || '').subarray(0, 31), 100);
  const r = await ask(f, [RESP.OK, RESP.ERR], 4000);
  if (r[0] !== RESP.OK) throw new Error(r[1] === 3 ? 'pamięć kontaktów radia jest pełna' : 'radio odrzuciło dodanie');
  const c = parseContact(Uint8Array.of(3, ...f.subarray(1)));
  c.raw = Uint8Array.of(3, ...f.subarray(1)); R.contacts.set(pk, c); R.heardAdv.delete(pk); R.contactsCount = R.contacts.size; changed();
  return c;
}
/* Zapomnij ostatni advert: zeruje w radiu czas ostatniego advertu kontaktu. Radio odrzuca adverty „starsze” od zapamiętanego,
 * więc po resecie zegara u tej osoby jej nowe adverty (pozycja, nazwa, trasa) nie są przyjmowane, dopóki tego nie wyzerujemy. */
export async function forgetLastAdvert(pk) {
  const c = R.contacts.get(pk);
  if (!c || !c.raw || c.raw.length < 136) throw new Error('brak kontaktu w radiu');
  const f = c.raw.slice(); f[0] = 9; f.fill(0, 132, 136);
  const r = await ask(f, [RESP.OK, RESP.ERR], 4000);
  if (r[0] !== RESP.OK) throw new Error('radio odrzuciło zmianę');
  c.raw.fill(0, 132, 136); c.lastAdvert = 0; changed();
}
export async function addHeard(pk) {
  const h = R.heardAdv.get(pk);
  if (!h) throw new Error('nie ma takiego węzła');
  let f;
  if (h.raw && h.raw.length >= 148) { f = Uint8Array.from(h.raw); f[0] = 9; }
  else {
    f = new Uint8Array(1 + 32 + 3 + 64 + 32 + 12);
    const dv = new DataView(f.buffer);
    f[0] = 9; f.set(keyB(pk), 1); f[33] = h.type || 1; f[34] = 0; f[35] = 0xff;
    f.set(new TextEncoder().encode(h.name || '').subarray(0, 31), 100);
    dv.setUint32(132, Math.floor((h.ts || Date.now()) / 1000), true);
    dv.setInt32(136, Math.round((h.lat || 0) * 1e6), true); dv.setInt32(140, Math.round((h.lon || 0) * 1e6), true);
  }
  const r = await ask(f, [RESP.OK, RESP.ERR], 4000);
  if (r[0] !== RESP.OK) throw new Error(r[1] === 3 ? 'pamięć kontaktów radia jest pełna' : 'radio odrzuciło dodanie');
  const c = parseContact(Uint8Array.of(3, ...f.subarray(1)));
  c.raw = Uint8Array.of(3, ...f.subarray(1)); R.contacts.set(pk, c); R.heardAdv.delete(pk); R.contactsCount = R.contacts.size;
  store.set('heardAdv', [...R.heardAdv.entries()]); changed();
}
export async function removeContact(pk) {
  const r = await ask(Uint8Array.of(15, ...keyB(pk)), [RESP.OK, RESP.ERR], 4000);
  if (r[0] !== RESP.OK) throw new Error('radio odrzuciło usunięcie');
  R.contacts.delete(pk); R.contactsCount = R.contacts.size; changed();
}
export async function removeMany(filter) {
  let n = 0;
  for (const c of [...R.contacts.values()].filter(filter)) { try { await removeContact(c.pubKey); n++; } catch { /* dalej */ } }
  return n;
}
/* tryb: 'all' — wszystkie automatycznie, 'types' — tylko wybrane typy, 'manual' — ręcznie */
export async function setAutoAdd({ mode, types = [], overwrite = false, maxHops = 0 }) {
  const manual = mode === 'all' ? 0 : 1;
  let r = await ask(Uint8Array.of(38, manual), [RESP.OK, RESP.ERR], 3000);
  if (r[0] !== RESP.OK) throw new Error('radio odrzuciło tryb dodawania');
  const bits = (overwrite ? 1 : 0) | (mode === 'types' ? types.reduce((a, t) => a | (1 << t), 0) : 0);
  r = await ask(Uint8Array.of(58, bits, maxHops), [RESP.OK, RESP.ERR], 3000);
  if (r[0] !== RESP.OK) throw new Error('radio odrzuciło ustawienia');
  R.autoadd = { manual, config: bits, maxHops }; if (R.self) R.self.manualAdd = manual; changed();
}
/* automatyczne usuwanie: kontakty bez advertu od X dni (oprócz ulubionych). Czas advertu pochodzi z zegara nadawcy
 * (repeater po restarcie bez ustawionej godziny wysyła datę sprzed lat), więc rozstrzyga lastmod — czas radia, kiedy węzeł
 * ostatnio się odezwał. Bez lastmod, z niewiarygodną datą albo przy niepełnej liście nic nie usuwamy. */
const SANE = 1735689600; // 2025-01-01
export function pruneable(c, limit) {
  if (c.flags & 1) return false;
  if (!c.lastMod || c.lastMod < SANE) return false;
  return c.lastMod < limit && (!c.lastAdvert || c.lastAdvert < limit);
}
export async function autoPrune() {
  const cfg = store.get('prune', { on: false, days: 30 });
  if (!cfg.on || !R.connected || !R.contactsOk) return 0;
  const limit = Date.now() / 1000 - cfg.days * 86400;
  return removeMany((c) => pruneable(c, limit));
}

/* pozycja z GPS radia: świeży SELF_INFO (bez przerywania pobierania kontaktów) */
export async function refreshSelf() {
  if (!R.connected || syncing) return null;
  try { await ask(cmd.appStart(), [RESP.SELF_INFO], 3000); } catch { /* radio nie odpowiedziało */ }
  return R.self;
}

/* ---------- zmiana ustawień radia ---------- */
const u32le = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return [...b]; };
async function okOrThrow(bytes, what) {
  const r = await ask(bytes, [RESP.OK, RESP.ERR], 4000);
  if (r[0] !== RESP.OK) throw new Error('radio odrzuciło: ' + what);
}
/* klucz prywatny radia (tożsamość): eksport zwraca 64 bajty hex albo null, gdy firmware go nie wydaje (RESP_CODE_DISABLED) */
export async function exportKey() {
  const b = await ask(Uint8Array.of(23), [14, RESP.DISABLED, RESP.ERR], 4000);
  return b[0] === 14 && b.length >= 65 ? [...b.subarray(1, 65)].map((x) => x.toString(16).padStart(2, '0')).join('') : null;
}
export async function importKey(hex64) {
  const k = hex64.match(/../g).map((x) => parseInt(x, 16));
  await okOrThrow(Uint8Array.of(24, ...k), 'klucz prywatny');
}
export async function getTuning() {
  try { const b = await ask(Uint8Array.of(43), [23, RESP.ERR], 3000); if (b[0] !== 23) return null; const d = new DataView(b.buffer, b.byteOffset); return { rx: d.getUint32(1, true) / 1000, af: d.getUint32(5, true) / 1000 }; } catch { return null; }
}
export async function applyRadio(c) {
  const s = R.self || {};
  if (c.name != null && c.name !== s.name) await okOrThrow(Uint8Array.of(8, ...new TextEncoder().encode(c.name).subarray(0, 31)), 'nazwę');
  if (c.freqKhz !== s.freqKhz || c.bwHz !== s.bwHz || c.sf !== s.sf || c.cr !== s.cr) await okOrThrow(Uint8Array.of(11, ...u32le(c.freqKhz), ...u32le(c.bwHz), c.sf, c.cr), 'parametry radia');
  if (c.txPower !== s.txPower) await okOrThrow(Uint8Array.of(12, c.txPower & 255), 'moc nadawania');
  if (c.pathBytes && R.dev && c.pathBytes !== R.dev.pathBytes) await okOrThrow(Uint8Array.of(61, 0, c.pathBytes - 1), 'rozmiar hasha ścieżki');
  if (c.tuning) await okOrThrow(Uint8Array.of(21, ...u32le(Math.round(c.tuning.rx * 1000)), ...u32le(Math.round(c.tuning.af * 1000))), 'strojenie');
  await quiet(() => ask(cmd.appStart(), [RESP.SELF_INFO], 3000));
  await quiet(() => ask(cmd.deviceQuery(), [RESP.DEVICE_INFO], 3000));
  changed();
}

/* ---------- pozostałe ustawienia radia ---------- */
export async function setOther({ advertLoc, telemetry, multiAcks }) { // telemetry = {base, loc, env}: 0 nikt, 1 kontakty z uprawnieniem, 2 wszyscy
  const s = R.self;
  const tm = (telemetry.base & 3) | ((telemetry.loc & 3) << 2) | ((telemetry.env & 3) << 4);
  await okOrThrow(Uint8Array.of(38, s.manualAdd ?? 1, tm, advertLoc ? 1 : 0, multiAcks & 255), 'ustawienia udostępniania');
  Object.assign(s, { advertLocPolicy: advertLoc ? 1 : 0, telemetryModes: tm, multiAcks }); changed();
}
export async function setGpsEnabled(on) { await okOrThrow(Uint8Array.of(41, ...new TextEncoder().encode('gps:' + (on ? 1 : 0))), 'GPS'); R.gpsVar = on ? '1' : '0'; changed(); }
export async function setLatLon(lat, lon) {
  const b = new Uint8Array(9); const d = new DataView(b.buffer); b[0] = 14; d.setInt32(1, Math.round(lat * 1e6), true); d.setInt32(5, Math.round(lon * 1e6), true);
  await okOrThrow(b, 'pozycję'); await quiet(() => ask(cmd.appStart(), [RESP.SELF_INFO], 3000));
}
export async function setPin(pin) { await okOrThrow(Uint8Array.of(37, ...u32le(pin)), 'PIN'); if (R.dev) R.dev.pin = pin; changed(); }
/* Region = domyślny zasięg floodu (CMD 64 odczyt → 28, CMD 63 zapis: nazwa 31 B + klucz 16 B; klucz regionu
 * publicznego to pierwsze 16 bajtów SHA-256 z nazwy, tak jak w repeaterach). null = bez regionu. */
export async function getRegion() {
  const b = await ask(Uint8Array.of(64), [28, RESP.ERR], 3000);
  if (b[0] !== 28) throw new Error('to radio nie obsługuje regionów (potrzebny nowszy firmware)');
  if (b.length < 1 + 31 + 16) return null;
  const raw = b.subarray(1, 32), end = raw.indexOf(0);
  return { name: new TextDecoder().decode(raw.subarray(0, end < 0 ? 31 : end)) };
}
export async function setRegion(name) {
  name = String(name || '').trim();
  if (!name) { const r = await ask(Uint8Array.of(63), [RESP.OK, RESP.ERR], 3000); if (r[0] !== RESP.OK) throw new Error('radio nie wyczyściło regionu'); return null; }
  if (!name.startsWith('#')) name = '#' + name;
  const nb = new TextEncoder().encode(name);
  if (nb.length > 30 || /\s/.test(name)) throw new Error('nazwa regionu: do 30 znaków, bez spacji');
  const key = new Uint8Array(await crypto.subtle.digest('SHA-256', nb)).subarray(0, 16);
  const f = new Uint8Array(1 + 31 + 16); f[0] = 63; f.set(nb, 1); f.set(key, 32);
  const r = await ask(f, [RESP.OK, RESP.ERR], 3000);
  if (r[0] !== RESP.OK) throw new Error('radio nie zapisało regionu');
  return { name };
}
/* zegar radia (CMD 5 → odpowiedź 9 z czasem epoch); zwraca różnicę względem telefonu w sekundach */
export async function getRadioTime() {
  const t0 = Date.now();
  const b = await ask(Uint8Array.of(5), [RESP.CURR_TIME, RESP.ERR], 3000);
  if (b[0] !== RESP.CURR_TIME || b.length < 5) throw new Error('radio nie podało czasu');
  const sec = new DataView(b.buffer, b.byteOffset).getUint32(1, true), now = (t0 + Date.now()) / 2;
  return { sec, diff: Math.round(sec - now / 1000) };
}
export async function pollRadioFull() {
  if (!R.connected) return;
  await quiet(() => ask(cmd.stats(STATS.CORE), [RESP.STATS, RESP.ERR], 2500));
  await quiet(() => ask(cmd.stats(STATS.RADIO), [RESP.STATS, RESP.ERR], 2500));
  await quiet(() => ask(cmd.stats(STATS.PACKETS), [RESP.STATS, RESP.ERR], 2500));
}
export async function syncTime() { await okOrThrow(cmd.setTime(), 'czas'); }
export async function rebootRadio() { await send(Uint8Array.of(19, ...new TextEncoder().encode('reboot'))); }
export async function factoryReset() { await send(Uint8Array.of(51, ...new TextEncoder().encode('reset'))); }

export async function pollRadioStats() {
  if (R.connected) await quiet(() => ask(cmd.stats(STATS.RADIO), [RESP.STATS, RESP.ERR], 2500));
}
export const packetsPerMin = (now = Date.now()) => R.rxLog.filter((p) => now - p.ts <= 60000).length;
/* zajętość eteru w % z przyrostu czasu nadawania i odbioru (radio podaje sekundy) */
export function airtimePct(windowMs = 10 * 60 * 1000) {
  const s = R.radioStats, now = Date.now();
  if (s.length < 2) return null;
  const last = s[s.length - 1];
  const first = s.find((x) => now - x.ts <= windowMs) || s[0];
  const dt = (last.ts - first.ts) / 1000;
  if (dt < 50) return null;
  return Math.max(0, Math.min(100, (((last.txAir - first.txAir) + (last.rxAir - first.rxAir)) / dt) * 100));
}

export async function sendAdvert(flood) {
  const r = await ask(cmd.advert(flood), [RESP.OK, RESP.ERR], 4000);
  if (r[0] !== RESP.OK) throw new Error('radio odrzuciło advert');
  store.set('advSentAt', Date.now()); radio.emit('change');
}

/* dane z poprzedniej sesji — Pulpit nie jest pusty przed połączeniem */
R.self = store.get('self', null);
R.dev = store.get('dev', null);

/* ---------- polecenia tekstowe radia (firmware 1.18+, protokół v14): ramka 66 + tekst → odpowiedź 29 + tekst ---------- */
const td = new TextDecoder();
export async function cli(command) {
  if (!R.connected) throw new Error('radio rozłączone');
  let b;
  try { b = await ask(Uint8Array.of(66, ...new TextEncoder().encode(command)), [29, RESP.ERR], 4000); }
  catch { throw new Error('radio nie odpowiada na polecenia tekstowe (potrzebny firmware 1.18 lub nowszy)'); }
  if (b[0] !== 29) throw new Error('to radio nie obsługuje poleceń tekstowych (potrzebny firmware 1.18 lub nowszy)');
  return td.decode(b.subarray(1)).replace(/\0+$/, '').trim();
}
const cliVal = (t) => t.replace(/^>\s*/, '');
/* wyłączenie radia (firmware 1.18+): radio gaśnie i nie odpowiada, więc najpierw sprawdzamy, czy zna polecenia tekstowe */
export async function powerOff() {
  await cli('ver');
  await send(Uint8Array.of(66, ...new TextEncoder().encode('poweroff')));
}
/* strefa czasowa zegara na ekranie radia (godziny względem UTC, -12…+14); null — firmware bez tego ustawienia */
export async function getTz() {
  const t = await cli('get tz.offset');
  const v = parseInt(cliVal(t), 10);
  return /unknown command/i.test(t) || Number.isNaN(v) ? null : v;
}
export async function setTz(h) {
  const t = await cli('set tz.offset ' + h);
  if (!/^(> )?ok/i.test(t)) throw new Error(/unknown command/i.test(t) ? 'to radio nie ma tego ustawienia' : t);
}
/* stan WiFi radia; null — to radio (albo firmware) nie ma WiFi */
export async function wifiInfo() {
  const ssid = await cli('get wifi.ssid');
  if (/unknown command/i.test(ssid)) return null;
  const en = cliVal(await cli('get wifi.enabled')), st = cliVal(await cli('get wifi.status')), ip = cliVal(await cli('get wifi.ip'));
  const s = cliVal(ssid);
  return { ssid: s === '(not set)' ? '' : s, enabled: en !== '0', connected: st === 'connected', ip: /^\d+\.\d+\.\d+\.\d+$/.test(ip) && ip !== '0.0.0.0' ? ip : '' };
}
export async function wifiSave({ ssid, pwd, enabled }) {
  if (ssid != null) await cli('set wifi.ssid ' + ssid);
  if (pwd != null) await cli('set wifi.pwd ' + pwd);
  await cli('set wifi.enabled ' + (enabled ? 1 : 0));
}
export const wifiClear = () => cli('set wifi.clear');
export const wifiPwd = async () => cliVal(await cli('get wifi.pwd'));
