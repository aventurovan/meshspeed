/* MeshSpeed — sesja z radiem: powitanie, odczyty stanu, kontakty, nasłuch logu odbioru.
 * Wszystko, co pokazuje Pulpit, trzymamy w R (stan) i ogłaszamy zdarzeniem 'change'. */
import { ble, send } from './ble.js';
import {
  cmd, RESP, PUSH, STATS, parseSelfInfo, parseDeviceInfo, parseBattery, parseStats, parseCustomVars,
  parseContact, parseRxLog, parseAdvert, PAYLOAD, nodeCode,
} from './protocol.js';
import { Emitter, store, sleep } from './util.js';

export const radio = new Emitter(); // zdarzenia: change, log
const NEAR_MS = 30 * 60 * 1000; // „w zasięgu teraz” = słyszany bezpośrednio w ostatnich 30 min

export const R = {
  connected: false,
  self: null, // SELF_INFO
  dev: null, // DEVICE_INFO
  battMv: null, battAt: 0,
  uptime: null, noise: null, queue: null,
  gpsVar: undefined, // '1' | '0' | undefined (radio bez GPS)
  contacts: new Map(), // klucz → kontakt
  contactsCount: null,
  heard: new Map(), // kod sąsiada → {ts, snr}
  lastAdvert: store.get('lastAdvert', null),
  rxLog: [], // ostatnie odebrane pakiety (Widmo, Narzędzia)
  radioStats: [], // próbki: {ts, noise, rssi, snr, txAir, rxAir}
};

const log = (m) => radio.emit('log', m);
let changeT = 0;
const changed = () => { cancelAnimationFrame(changeT); changeT = requestAnimationFrame(() => radio.emit('change', R)); };

/* ---------- oczekiwanie na odpowiedź ---------- */
const waiters = [];
export function waitFrame(pred, ms = 3000) {
  const p = new Promise((res, rej) => {
    const w = { pred, res, t: setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); rej(new Error('brak odpowiedzi radia')); }, ms) };
    waiters.push(w);
  });
  p.catch(() => {});
  return p;
}
export async function ask(bytes, codes, ms) {
  const w = waitFrame((b) => codes.includes(b[0]), ms);
  await send(bytes);
  return w;
}

/* ---------- ramki z radia ---------- */
ble.on('frame', (b) => {
  for (const w of waiters.slice()) if (w.pred(b)) { clearTimeout(w.t); waiters.splice(waiters.indexOf(w), 1); w.res(b); }
  switch (b[0]) {
    case RESP.SELF_INFO: {
      const s = parseSelfInfo(b);
      if (s) { R.self = s; store.set('self', s); changed(); }
      break;
    }
    case RESP.DEVICE_INFO: R.dev = parseDeviceInfo(b); store.set('dev', R.dev); changed(); break;
    case RESP.BATT_AND_STORAGE: { const x = parseBattery(b); if (x) { R.battMv = x.mv; R.battAt = Date.now(); changed(); } break; }
    case RESP.STATS: {
      const x = parseStats(b);
      if (x.type === STATS.CORE) { R.uptime = x.uptime; R.queue = x.queue; if (x.mv) { R.battMv = x.mv; R.battAt = Date.now(); } }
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
    case RESP.CONTACT:
    case PUSH.NEW_ADVERT: {
      const c = parseContact(b);
      if (c) { R.contacts.set(c.pubKey, c); if (b[0] === PUSH.NEW_ADVERT) R.contactsCount = R.contacts.size; changed(); }
      break;
    }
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
      R.lastAdvert = {
        pubKey: a.pubKey, code: nodeCode(a.pubKey, bytes), name: a.name || (known && known.name) || null, type: a.type,
        lat: a.lat, lon: a.lon, hops: p.hops, path: p.path, snr: p.snr, ts: now,
      };
      store.set('lastAdvert', R.lastAdvert);
    }
  }
  changed();
}

export function nearCount(now = Date.now()) {
  let n = 0;
  for (const [k, v] of R.heard) { if (now - v.ts <= NEAR_MS) n++; else R.heard.delete(k); }
  return n;
}

/* ---------- powitanie i odczyty ---------- */
async function quiet(fn) { try { await fn(); } catch { /* radio nie zna komendy albo nie odpowiedziało */ } }

async function syncContacts() {
  R.contacts.clear();
  const done = waitFrame((b) => b[0] === RESP.END_OF_CONTACTS || b[0] === RESP.ERR, 20000);
  await send(cmd.contacts());
  await done;
  R.contactsCount = R.contacts.size;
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
async function handshake() {
  await quiet(() => ask(cmd.deviceQuery(), [RESP.DEVICE_INFO], 3000));
  await sleep(100);
  await quiet(() => ask(cmd.appStart(), [RESP.SELF_INFO], 4000));
  await quiet(() => ask(cmd.setTime(), [RESP.OK, RESP.ERR], 3000)); // radio bez GPS dostaje czas z telefonu
  await refreshStatus();
  await quiet(() => ask(cmd.customVars(), [RESP.CUSTOM_VARS, RESP.ERR, RESP.DISABLED], 3000));
  syncing = true;
  try { await syncContacts(); } catch (e) { log('Nie udało się pobrać kontaktów: ' + e.message); } finally { syncing = false; }
  radio.emit('ready');
}

ble.on('state', async (s) => {
  timers.forEach(clearInterval); timers = [];
  R.connected = s === 'on';
  changed();
  if (s !== 'on') return;
  store.set('device', { id: ble.device.id, name: ble.device.name });
  await handshake();
  timers.push(setInterval(() => { if (document.visibilityState === 'visible') refreshStatus(); }, 60000));
  timers.push(setInterval(() => { if (document.visibilityState === 'visible') refreshGps(); }, 90000));
  timers.push(setInterval(changed, 30000)); // „x min temu”, wygasanie „w zasięgu”
});

/* ---------- akcje ---------- */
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
}

/* dane z poprzedniej sesji — Pulpit nie jest pusty przed połączeniem */
R.self = store.get('self', null);
R.dev = store.get('dev', null);
