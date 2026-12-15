/* MeshSpeed — protokół companiona MeshCore (ramki BLE).
 * Kody i układ ramek według firmware: examples/companion_radio/MyMesh.cpp (meshcore-dev/MeshCore).
 * Liczby są little-endian. */
import { hex, s8, cstr } from './util.js';

export const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // telefon → radio
export const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // radio → telefon
export const APP_PROTO_VER = 3; // wersja protokołu, którą rozumie aplikacja (CMD_DEVICE_QUERY)

export const CMD = {
  APP_START: 1, SEND_TXT_MSG: 2, SEND_CHANNEL_TXT_MSG: 3, GET_CONTACTS: 4, GET_DEVICE_TIME: 5, SET_DEVICE_TIME: 6,
  SEND_SELF_ADVERT: 7, SET_ADVERT_NAME: 8, SYNC_NEXT_MESSAGE: 10, REBOOT: 19, GET_BATT_AND_STORAGE: 20,
  DEVICE_QUERY: 22, SEND_LOGIN: 26, SEND_STATUS_REQ: 27, GET_CHANNEL: 31, SIGN_START: 33, SIGN_DATA: 34, SIGN_FINISH: 35,
  SEND_TRACE_PATH: 36, GET_CUSTOM_VARS: 40, SEND_CONTROL_DATA: 55, GET_STATS: 56,
};
export const RESP = {
  OK: 0, ERR: 1, CONTACTS_START: 2, CONTACT: 3, END_OF_CONTACTS: 4, SELF_INFO: 5, SENT: 6, CURR_TIME: 9,
  NO_MORE_MESSAGES: 10, BATT_AND_STORAGE: 12, DEVICE_INFO: 13, DISABLED: 15, CONTACT_MSG_V3: 16, CHANNEL_MSG_V3: 17,
  CHANNEL_INFO: 18, SIGN_START: 19, SIGNATURE: 20, CUSTOM_VARS: 21, STATS: 24,
};
export const PUSH = {
  ADVERT: 0x80, PATH_UPDATED: 0x81, SEND_CONFIRMED: 0x82, MSG_WAITING: 0x83, LOGIN_SUCCESS: 0x85, LOGIN_FAIL: 0x86,
  STATUS_RESPONSE: 0x87, LOG_RX_DATA: 0x88, TRACE_DATA: 0x89, NEW_ADVERT: 0x8a, CONTROL_DATA: 0x8e,
  CONTACT_DELETED: 0x8f, CONTACTS_FULL: 0x90,
};
export const STATS = { CORE: 0, RADIO: 1, PACKETS: 2 };
export const ADV_TYPE = { 1: 'companion', 2: 'repeater', 3: 'room', 4: 'czujnik' };
export const PAYLOAD = { REQ: 0, RESPONSE: 1, TXT_MSG: 2, ACK: 3, ADVERT: 4, GRP_TXT: 5, GRP_DATA: 6, ANON_REQ: 7, PATH: 8, TRACE: 9, CONTROL: 11 };

const enc = new TextEncoder();
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return b; };
const cat = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0), o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };

/* ---------- komendy ---------- */
export const cmd = {
  deviceQuery: () => Uint8Array.of(CMD.DEVICE_QUERY, APP_PROTO_VER),
  appStart: (name = 'MeshSpeed') => cat(Uint8Array.of(CMD.APP_START, APP_PROTO_VER, 0, 0, 0, 0, 0, 0), enc.encode(name)),
  setTime: (sec = Math.floor(Date.now() / 1000)) => cat(Uint8Array.of(CMD.SET_DEVICE_TIME), u32(sec)),
  battery: () => Uint8Array.of(CMD.GET_BATT_AND_STORAGE),
  contacts: (since = 0) => (since ? cat(Uint8Array.of(CMD.GET_CONTACTS), u32(since)) : Uint8Array.of(CMD.GET_CONTACTS)),
  customVars: () => Uint8Array.of(CMD.GET_CUSTOM_VARS),
  stats: (type) => Uint8Array.of(CMD.GET_STATS, type),
  advert: (flood) => Uint8Array.of(CMD.SEND_SELF_ADVERT, flood ? 1 : 0),
};

/* ---------- odpowiedzi ---------- */
const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export function parseSelfInfo(b) {
  if (b.length < 58) return null;
  const d = dv(b);
  const lat = d.getInt32(36, true) / 1e6, lon = d.getInt32(40, true) / 1e6;
  return {
    advType: b[1], txPower: s8(b[2]), txMax: s8(b[3]), pubKey: hex(b.subarray(4, 36)),
    lat, lon, hasPos: !!(lat || lon),
    multiAcks: b[44], advertLocPolicy: b[45], telemetryModes: b[46], manualAdd: b[47],
    freqKhz: d.getUint32(48, true), bwHz: d.getUint32(52, true), sf: b[56], cr: b[57],
    name: cstr(b.subarray(58)),
  };
}

export function parseDeviceInfo(b) {
  const o = { fwCode: b[1] };
  if (b.length >= 4) { o.maxContacts = b[2] * 2; o.maxChannels = b[3]; }
  if (b.length >= 8) o.pin = new DataView(b.buffer, b.byteOffset).getUint32(4, true);
  if (b.length >= 80) { o.build = cstr(b.subarray(8, 20)); o.model = cstr(b.subarray(20, 60)); o.version = cstr(b.subarray(60, 80)); }
  o.pathBytes = b.length > 81 ? (b[81] & 3) + 1 : 1; // path_hash_mode (v10+): 0/1/2 → 1/2/3 B
  return o;
}

export function parseBattery(b) {
  if (b.length < 3) return null;
  const d = dv(b);
  return { mv: d.getUint16(1, true), usedKb: b.length >= 7 ? d.getUint32(3, true) : null, totalKb: b.length >= 11 ? d.getUint32(7, true) : null };
}

export function parseStats(b) {
  const d = dv(b), t = b[1];
  if (t === STATS.CORE && b.length >= 11) return { type: t, mv: d.getUint16(2, true), uptime: d.getUint32(4, true), errFlags: d.getUint16(8, true), queue: b[10] };
  if (t === STATS.RADIO && b.length >= 14) return { type: t, noise: d.getInt16(2, true), lastRssi: s8(b[4]), lastSnr: s8(b[5]) / 4, txAir: d.getUint32(6, true), rxAir: d.getUint32(10, true) };
  if (t === STATS.PACKETS && b.length >= 30) return { type: t, recv: d.getUint32(2, true), sent: d.getUint32(6, true) };
  return { type: t };
}

/* „gps:1,gps_interval:0” → {gps:'1', gps_interval:'0'} */
export function parseCustomVars(b) {
  const txt = new TextDecoder().decode(b.subarray(1)), o = {};
  for (const part of txt.split(',')) { const i = part.indexOf(':'); if (i > 0) o[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return o;
}

/* kontakt: [kod][klucz 32][typ][flagi][dł. ścieżki][ścieżka 64][nazwa 32][ost. advert 4][lat 4][lon 4][lastmod 4] */
export function parseContact(b) {
  if (b.length < 1 + 32 + 3 + 64 + 32 + 4) return null;
  const d = dv(b);
  // bajt trasy: 0xFF = flood; inaczej (rozmiar kodu − 1) << 6 | liczba hopów — przy kodach 3-bajtowych ma ustawiony najstarszy bit, więc nie wolno czytać go ze znakiem
  const pathLen = b[35] === 0xff ? -1 : b[35];
  const o = {
    pubKey: hex(b.subarray(1, 33)), type: b[33], flags: b[34], outPathLen: pathLen,
    name: cstr(b.subarray(100, 132)), lastAdvert: d.getUint32(132, true),
  };
  if (b.length >= 144) { o.lat = d.getInt32(136, true) / 1e6; o.lon = d.getInt32(140, true) / 1e6; }
  if (b.length >= 148) o.lastMod = d.getUint32(144, true);
  return o;
}

/* ---------- surowe pakiety z logu odbioru (PUSH 0x88: [0x88][SNR×4][RSSI][pakiet]) ---------- */
export function parseRxLog(b) {
  if (b.length < 6) return null;
  const pkt = parsePacket(b.subarray(3));
  if (!pkt) return null;
  return { snr: s8(b[1]) / 4, rssi: s8(b[2]), ...pkt };
}

export function parsePacket(raw) {
  if (!raw || raw.length < 3) return null;
  const header = raw[0], route = header & 3, type = (header >> 2) & 15;
  let i = 1;
  if (route === 0 || route === 3) i += 4; // kody transportowe
  if (i >= raw.length) return null;
  const pl = raw[i++], hs = (pl >> 6) + 1, hops = pl & 63, pb = hops * hs;
  if (hs > 3 || i + pb > raw.length) return null;
  const path = [];
  for (let k = 0; k < hops; k++) path.push(hex(raw.subarray(i + k * hs, i + (k + 1) * hs)));
  const payload = raw.subarray(i + pb);
  if (!payload.length) return null;
  return { route, flood: route === 0 || route === 1, type, hs, hops, path, payload };
}

/* advert: [klucz 32][czas 4][podpis 64][flagi][lat 4, lon 4]?[feat1 2]?[feat2 2]?[nazwa]? */
export function parseAdvert(payload) {
  if (payload.length < 32 + 4 + 64 + 1) return null;
  const d = dv(payload);
  const o = { pubKey: hex(payload.subarray(0, 32)), ts: d.getUint32(32, true) };
  const flags = payload[100];
  o.type = flags & 0x0f;
  let i = 101;
  if (flags & 0x10) { if (i + 8 > payload.length) return o; o.lat = d.getInt32(i, true) / 1e6; o.lon = d.getInt32(i + 4, true) / 1e6; i += 8; }
  if (flags & 0x20) i += 2;
  if (flags & 0x40) i += 2;
  if (flags & 0x80 && i < payload.length) o.name = new TextDecoder().decode(payload.subarray(i));
  return o;
}

/* kod węzła tak, jak w ścieżkach: pierwsze N bajtów klucza wielkimi literami */
export const nodeCode = (pubKeyHex, bytes = 2) => String(pubKeyHex || '').slice(0, bytes * 2).toUpperCase();
