/* MeshSpeed — zrzut danych z trackera / companiona z firmware SF6 Mapper (aventurovan/meshcore-sf6-mapper-firmware).
 * Protokół (PROTOCOL.md, wersja 4): HELLO 0xA0, GET 0xA1 [od u32][ile u8] → RECORD 0xA1 … END 0xA2, ACK 0xA3 [do u32],
 * SET_RUN 0xA4, SET_INTERVAL 0xA5; logowanie do Mappera podpisem klucza trackera (33/34/35), nick = nazwa trackera.
 * Punkty usuwa tracker dopiero po ACK, a ACK wysyłamy dopiero po zapisie na serwerze — nic nie ginie. */
import { ble, send } from './ble.js';
import { waitFrame } from './radio.js';
import { api, accountFor, PRESET } from './mapper.js';
import { Emitter, hex, s8, plural } from './util.js';

export const trk = new Emitter(); // zdarzenia: change
export const T = { info: null, busy: '', progress: '', sent: 0, error: '' };
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return [...b]; };
const changed = () => trk.emit('change', T);

function parseHello(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 1;
  const o = { proto: b[i++], flags: b[i++] };
  o.pubKey = hex(b.subarray(i, i + 32)); i += 32;
  o.pending = d.getUint32(i, true); i += 4; o.acked = d.getUint32(i, true); i += 4; o.last = d.getUint32(i, true); i += 4; o.total = d.getUint32(i, true); i += 4;
  o.mv = d.getUint16(i, true); i += 2; o.sats = b[i++];
  o.lat = d.getInt32(i, true) / 1e6; o.lon = d.getInt32(i + 4, true) / 1e6; i += 8;
  o.logBytes = d.getUint32(i, true); o.logCap = d.getUint32(i + 4, true); i += 8;
  o.interval = b[i++];
  const fl = b[i++]; o.fw = new TextDecoder().decode(b.subarray(i, i + fl)); i += fl;
  const nl = b[i++]; o.name = new TextDecoder().decode(b.subarray(i, i + nl)); i += nl;
  if (i + 4 <= b.length) { o.lastSync = d.getUint32(i, true); i += 4; }
  if (i < b.length) o.session = b[i++];
  if (i < b.length) o.memPct = b[i++];
  o.run = !!(o.flags & 1); o.fix = !!(o.flags & 2); o.paused = !!(o.flags & 4); o.full = !!(o.flags & 8); o.gpsOff = !!(o.flags & 16); o.lowBatt = !!(o.flags & 32); o.usb = !!(o.flags & 64);
  return o;
}

async function req(bytes, codes, ms = 4000) {
  const w = waitFrame((b) => codes.includes(b[0]), ms);
  await send(bytes);
  return w;
}

/* czy połączone urządzenie to tracker SF6 Mapper? (zwykły companion odpowie błędem 0x01) */
export async function hello() {
  try {
    const b = await req(Uint8Array.of(0xa0), [0xa0, 0x01], 4000);
    T.info = b[0] === 0xa0 ? parseHello(b) : null;
  } catch { T.info = null; }
  changed();
  return T.info;
}

export async function setRun(on) { const b = await req(Uint8Array.of(0xa4, on ? 1 : 0), [0xa4, 0x01]); if (b[0] === 0xa4 && T.info) T.info.run = !!b[1]; changed(); }
export async function setInterval(s) { const b = await req(Uint8Array.of(0xa5, s), [0xa5, 0x01]); if (b[0] === 0xa5 && T.info) T.info.interval = b[1]; changed(); }

/* rekord: [0xA1][seq u32][ts u32][lat i32][lon i32][alt i16][sats u8][flags u8][n u8][n × (prefiks 8, snr_rx, snr_tx, rssi)] */
function parseRecord(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const r = { seq: d.getUint32(1, true), ts: d.getUint32(5, true), lat: d.getInt32(9, true) / 1e6, lon: d.getInt32(13, true) / 1e6, alt: d.getInt16(17, true), sats: b[19], flags: b[20], hits: [] };
  const n = b[21];
  for (let k = 0, o = 22; k < n && o + 11 <= b.length; k++, o += 11) r.hits.push({ id: hex(b.subarray(o, o + 8)), dn: s8(b[o + 8]) / 4, up: s8(b[o + 9]) / 4, rssi: s8(b[o + 10]) });
  return r;
}
function toSamples(r, key) {
  // pola jak w api.php Mappera SF6: src 't' = tracker (dane z pamięci, limit wieku 365 dni), ivl = interwał pingów,
  // sats = satelity, lim = pudło przy możliwym limicie repeatera (bit 3 flag)
  const ivl = (r.flags & 7) * 10;
  const base = { ts: r.ts, lat: +r.lat.toFixed(6), lon: +r.lon.toFixed(6), acc: 0, freq: PRESET.freqKhz, bw: PRESET.bwHz, sf: PRESET.sf, cr: null, tx: null, pb: PRESET.pathBytes,
    sid: ('t' + key.slice(0, 8) + ((r.flags >> 4) & 15).toString(16)).slice(0, 24), prof: 0, src: 't', ivl: ivl >= 20 ? ivl : null, sats: r.sats };
  const uid = (x) => `t${key.slice(0, 8)}-${r.seq}-${x}`; // stały identyfikator — ponowny zrzut tego samego punktu serwer odrzuci jako duplikat
  if (!r.hits.length) return [{ ...base, uid: uid('x'), rpt: null, snr: null, usnr: null, rssi: null, lim: (r.flags & 8) ? 1 : 0 }];
  return r.hits.map((h) => ({ ...base, uid: uid(h.id.slice(0, 6)), rpt: h.id, snr: h.dn, usnr: h.up, rssi: h.rssi }));
}

/* pełny zrzut: logowanie kluczem trackera → paczki po 200 punktów → zapis na serwerze → ACK */
export async function dump() {
  if (T.busy) return;
  T.busy = 'dump'; T.sent = 0; T.error = ''; changed();
  try {
    const info = T.info || (await hello());
    if (!info) throw new Error('to urządzenie nie jest trackerem SF6 Mapper');
    if (!info.name || info.name.length < 2) throw new Error('tracker nie ma nazwy (nick konta) — ustaw ją w menu trackera');
    T.progress = 'Logowanie do Mappera kluczem trackera…'; changed();
    const token = await accountFor(info.pubKey, info.name);
    let from = info.acked + 1;
    for (let round = 0; round < 500; round++) {
      T.progress = `Pobieram punkty od nr ${from}…`; changed();
      const recs = [];
      const end = new Promise((res, rej) => {
        let t = setTimeout(() => { off(); rej(new Error('tracker przestał wysyłać dane')); }, 15000);
        const off = ble.on('frame', (b) => {
          if (b[0] === 0xa1 && b.length >= 22) { recs.push(parseRecord(b)); clearTimeout(t); t = setTimeout(() => { off(); rej(new Error('tracker przestał wysyłać dane')); }, 15000); }
          else if (b[0] === 0xa2) { clearTimeout(t); off(); const d = new DataView(b.buffer, b.byteOffset); res({ count: d.getUint16(1, true), last: d.getUint32(3, true), more: b[7] === 1 }); }
          else if (b[0] === 0x01) { clearTimeout(t); off(); rej(new Error('tracker odrzucił pobieranie (kod ' + b[1] + ')')); }
        });
      });
      await send(Uint8Array.of(0xa1, ...u32(from), 200));
      const e = await end;
      if (recs.length) {
        const samples = recs.flatMap((r) => toSamples(r, info.pubKey));
        T.progress = `Wysyłam ${recs.length} ${plural(recs.length, 'punkt', 'punkty', 'punktów')} na serwer…`; changed();
        for (let i = 0; i < samples.length; i += 100) await api('submit', { token, samples: samples.slice(i, i + 100) });
        T.sent += recs.length;
      }
      if (e.last >= from) {
        const a = await req(Uint8Array.of(0xa3, ...u32(e.last)), [0xa3, 0x01], 8000); // potwierdzenie dopiero po zapisie na serwerze
        if (a[0] !== 0xa3) throw new Error('tracker nie przyjął potwierdzenia');
        from = e.last + 1;
      }
      if (!e.more) break;
    }
    T.progress = T.sent ? `Gotowe: wysłano ${T.sent} ${plural(T.sent, 'punkt', 'punkty', 'punktów')}, urządzenie je usunęło.` : 'Brak nowych punktów w trackerze.';
    await hello();
  } catch (err) { T.error = err.message; T.progress = ''; }
  T.busy = ''; changed();
}
