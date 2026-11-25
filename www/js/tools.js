/* MeshSpeed — narzędzia sieci: Discovery (kto słyszy mnie bezpośrednio) i Trace (SNR na każdym hopie).
 *
 * Discovery: CMD_SEND_CONTROL_DATA (55) [0x80|1 (krótkie odpowiedzi)][maska typów][tag 4] — zero-hop.
 *   Odpowiedź: PUSH 0x8E [snr×4 u nas][rssi][dł. ścieżki][0x90|typ][snr×4 u odpowiadającego][tag 4][klucz 8].
 * Trace: CMD_SEND_TRACE_PATH (36) [tag 4][auth 4][flagi: rozmiar hasha][hashe trasy] → SENT,
 *   wynik: PUSH 0x89 [0][dł. ścieżki][flagi][tag 4][auth 4][hashe][SNR×4 każdego hopu][SNR×4 u nas]. */
import { ble } from './ble.js';
import { R, ask, heardFromDiscovery } from './radio.js';
import { RESP, ADV_TYPE } from './protocol.js';
import { Emitter, hex, s8, store } from './util.js';

export const tools = new Emitter(); // zdarzenia: discovery, trace
const rnd32 = () => (crypto.getRandomValues(new Uint32Array(1))[0] || 1) >>> 0;
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return [...b]; };

export const contactByPrefix = (h) => [...R.contacts.values()].find((c) => c.pubKey.startsWith(h.toLowerCase()));

/* ---------- Discovery ---------- */
export const D = { running: false, last: null, history: [] };
let pend = null;

export async function discover() {
  if (!R.connected) throw new Error('radio rozłączone');
  if (pend) return;
  const tag = rnd32();
  pend = { tag, at: Date.now(), hits: new Map() };
  D.running = true; tools.emit('discovery');
  const types = store.get('discTypes', [2, 3, 4]); // kto ma odpowiadać: repeatery, roomy, czujniki
  const mask = types.reduce((a, x) => a | (1 << x), 0) || (1 << 2);
  try {
    const r = await ask(Uint8Array.of(55, 0x80 | 1, mask, ...u32(tag)), [RESP.OK, RESP.ERR], 3000);
    if (r[0] !== RESP.OK) throw new Error('radio nie obsługuje discovery (potrzebny nowszy firmware)');
  } catch (e) { pend = null; D.running = false; tools.emit('discovery'); throw e; }
  await new Promise((res) => setTimeout(res, 6500));
  const res = { at: pend.at, hits: [...pend.hits.values()].sort((a, b) => b.snr - a.snr) };
  pend = null; D.running = false;
  D.last = res; D.history.unshift(res); D.history.length = Math.min(D.history.length, 10);
  tools.emit('discovery');
  return res;
}

/* ---------- Trace ---------- */
export const T = { running: false, last: null };
let tpend = null;

/* trasa tam i z powrotem: A,B,C → A,B,C,B,A (pakiet musi wrócić do nas) */
export const roundTrip = (codes) => [...codes, ...codes.slice(0, -1).reverse()];

export async function trace(codes) {
  if (!R.connected) throw new Error('radio rozłączone');
  if (!codes.length) throw new Error('wybierz co najmniej jeden repeater');
  const bytes = (R.dev && R.dev.pathBytes) === 1 ? 1 : 2; // flaga rozmiaru: 0 → 1 B, 1 → 2 B
  const route = roundTrip(codes);
  const hashes = route.flatMap((c) => c.toLowerCase().slice(0, bytes * 2).match(/../g).map((x) => parseInt(x, 16)));
  const tag = rnd32();
  T.running = true; T.last = null; tools.emit('trace');
  const started = Date.now();
  try {
    const r = await ask(Uint8Array.of(36, ...u32(tag), ...u32(0), bytes === 1 ? 0 : 1, ...hashes), [RESP.SENT, RESP.ERR], 3000);
    if (r[0] !== RESP.SENT) throw new Error('radio odrzuciło trasę');
    const est = new DataView(r.buffer, r.byteOffset).getUint32(6, true);
    const b = await new Promise((res, rej) => {
      tpend = { tag, res };
      setTimeout(() => { if (tpend && tpend.tag === tag) { tpend = null; rej(new Error('trace nie wrócił — któryś hop nie odpowiedział')); } }, Math.max(8000, Math.min(60000, est * 1.5)));
    });
    const pl = b[2], flags = b[3], sz = 1 << (flags & 3), n = pl / sz;
    if (b.length < 12 + pl + n + 1) throw new Error('odpowiedź radia ucięta — trasa za długa dla tego radia, spróbuj krótszej');
    const hops = [];
    for (let i = 0; i < n; i++) {
      const code = hex(b.subarray(12 + i * sz, 12 + (i + 1) * sz)).toUpperCase();
      const c = contactByPrefix(code);
      hops.push({ code, name: c ? c.name : null, type: c ? ADV_TYPE[c.type] : null, snr: s8(b[12 + pl + i]) / 4 });
    }
    T.last = { at: started, ms: Date.now() - started, hops, finalSnr: s8(b[12 + pl + n]) / 4, route: route.map((c) => c.toUpperCase()) };
    return T.last;
  } catch (e) { T.last = { error: e.message, route: route.map((c) => c.toUpperCase()) }; throw e; }
  finally { tpend = null; T.running = false; tools.emit('trace'); }
}

/* ---------- ramki z radia ---------- */
ble.on('frame', (b) => {
  if (b[0] === 0x8e && pend && b.length >= 4 + 14) {
    const p = b.subarray(4);
    if ((p[0] & 0xf0) !== 0x90) return;
    if (new DataView(b.buffer, b.byteOffset).getUint32(4 + 2, true) !== pend.tag) return; // odpowiedź na czyjś ping
    const key = hex(p.subarray(6, 14)), c = contactByPrefix(key.slice(0, 8));
    heardFromDiscovery(key, p[0] & 0x0f, s8(b[1]) / 4);
    pend.hits.set(key, { key, code: key.slice(0, 4).toUpperCase(), type: p[0] & 0x0f, name: c ? c.name : null, contact: c || null, snr: s8(b[1]) / 4, rssi: s8(b[2]), up: s8(p[1]) / 4 });
    tools.emit('discovery');
  }
  if (b[0] === 0x89 && tpend && b.length >= 13 && new DataView(b.buffer, b.byteOffset).getUint32(4, true) === tpend.tag) tpend.res(b);
});
/* discovery zaraz po połączeniu radia — szybkie sprawdzenie zasięgu (można wyłączyć w Ustawieniach → Narzędzia) */
import { radio } from './radio.js';
radio.on('ready', () => { if (store.get('discOnConnect', true)) setTimeout(() => discover().catch(() => {}), 3000); });

export const discoveryLive = () => (pend ? [...pend.hits.values()].sort((a, b) => b.snr - a.snr) : null);
