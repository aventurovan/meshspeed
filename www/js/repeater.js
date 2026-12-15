/* MeshSpeed — Moje repeatery: logowanie, status, telemetria, sąsiedzi, CLI.
 * Ramki wg firmware: companion_radio/MyMesh.cpp i simple_repeater/MyMesh.cpp (meshcore-dev/MeshCore).
 *  - logowanie   [26][klucz 32][hasło]            → SENT, potem 0x85 [uprawnienia][prefiks 6] albo 0x86
 *  - status      [27][klucz 32]                   → SENT, potem 0x87 [0][prefiks 6][RepeaterStats]
 *  - telemetria  [39][0][0][0][klucz 32]          → SENT, potem 0x8B [0][prefiks 6][Cayenne LPP]
 *  - sąsiedzi    [50][klucz 32][6][0][ile][od 2][kolejność][dł. prefiksu][losowe 4] → SENT [tag], potem 0x8C [0][tag 4][razem 2][ile 2][wpisy]
 *  - CLI         [2][1][próba][czas 4][prefiks 6][polecenie] → odpowiedź przychodzi jak wiadomość typu 1 */
import { ble } from './ble.js';
import { R, radio, ask, waitFrame, savePath } from './radio.js';
import { RESP } from './protocol.js';
import { chat, syncMessages } from './chat.js';
import { Emitter, hex, s8, store } from './util.js';
import { getSecret, setSecret, removeSecret } from './secrets.js';

export const rpt = new Emitter(); // zdarzenia: change, cli
const enc = new TextEncoder();
const keyBytes = (pk) => pk.match(/../g).map((x) => parseInt(x, 16));
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return [...b]; };
const dvOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/* stan sesji z repeaterami (w pamięci) */
export const S = new Map(); // klucz → {loggedIn, admin, status, statusAt, telemetry, neighbours, cli: []}
const CACHE = store.get('rptCache', {}); // ostatnie odczyty zapamiętane na telefonie (widżety po restarcie aplikacji)
export const sess = (pk) => S.get(pk) || S.set(pk, { cli: [], ...(CACHE[pk] || {}) }).get(pk);
function persist(pk) {
  const s = sess(pk);
  CACHE[pk] = { status: s.status, statusAt: s.statusAt, prevUptime: s.prevUptime, fail: s.fail, failAt: s.failAt, telemetry: s.telemetry, telemetryAt: s.telemetryAt, telemetryAuto: s.telemetryAuto, neighbours: s.neighbours };
  store.set('rptCache', CACHE);
}

/* lista „Moje repeatery” (klucze), hasła w bezpiecznym magazynie */
export const myList = () => store.get('myRpt', []);
export function addMine(pk) { const l = myList(); if (!l.includes(pk)) { l.push(pk); store.set('myRpt', l); rpt.emit('change', pk); } }
export async function removeMine(pk) { store.set('myRpt', myList().filter((x) => x !== pk)); await removeSecret('pw.' + pk); rpt.emit('change', pk); }
export const savedPassword = (pk) => getSecret('pw.' + pk);

/* keyAt — od którego bajtu polecenia zaczyna się klucz repeatera (telemetria: 4, reszta: 1) — do ustawienia stałej trasy */
async function request(bytes, pushCode, matchPrefix, ms = 30000, keyAt = 1) {
  if (!R.connected) throw new Error('radio rozłączone');
  if (bytes.length >= keyAt + 32) await pinPath(hex(bytes.subarray(keyAt, keyAt + 32)));
  const r = await ask(bytes, [RESP.SENT, RESP.ERR], 5000);
  if (r[0] !== RESP.SENT) throw new Error(r[1] === 2 ? 'radio nie zna tego węzła (brak w kontaktach)' : 'radio odrzuciło polecenie');
  const est = dvOf(r).getUint32(6, true), tag = hex(r.subarray(2, 6));
  const wait = Math.max(10000, Math.min(ms, est * 2 + 4000));
  try { return await waitFrame((b) => b[0] === pushCode && matchPrefix(b, tag), wait); }
  catch { throw new Error('repeater nie odpowiedział'); }
}
const byPrefix = (pk) => (b) => hex(b.subarray(2, 8)) === pk.slice(0, 12);

/* ---------- logowanie ---------- */
/* Logowanie: trasą zapamiętaną w radiu (ustaloną wcześniej floodem) albo ustawioną ręcznie — do 3 prób;
   gdy repeater nie odpowie, szukamy trasy floodem (radio samo zapamięta nową). Bez znanej trasy — od razu flood. */
export const LOGIN_TRIES = 3;
async function loginOnce(pk, password, ms) {
  const done = waitFrame((b) => (b[0] === 0x85 || b[0] === 0x86) && hex(b.subarray(2, 8)) === pk.slice(0, 12), ms);
  const r = await ask(Uint8Array.of(26, ...keyBytes(pk), ...enc.encode(password)), [RESP.SENT, RESP.ERR], 5000);
  if (r[0] !== RESP.SENT) { done.cancel && done.cancel(); throw new Error('radio nie zna tego repeatera'); }
  try { return await done; } catch { throw new Error('repeater nie odpowiedział'); }
}
export async function login(pk, password, remember = true) {
  if (!R.connected) throw new Error('radio rozłączone');
  const s = sess(pk), fixed = s.floodNow ? null : fixedPath(pk);
  const routed = !!fixed || radioPath(pk) != null;
  let b;
  for (let i = 1; ; i++) {
    const flood = !routed || i > LOGIN_TRIES;
    s.loginTry = { n: i, of: routed ? LOGIN_TRIES : 0, flood }; rpt.emit('change', pk);
    if (flood) { await resetPath(pk); if (fixed) s.floodNow = true; } else if (fixed) await pinPath(pk);
    const hops = flood ? 0 : (fixed || radioPath(pk) || []).length;
    try { b = await loginOnce(pk, password, flood ? 30000 : 10000 + hops * 4000); break; }
    catch (e) { if (flood || e.message !== 'repeater nie odpowiedział') { s.loginTry = null; if (flood && fixed) s.floodNow = false; rpt.emit('change', pk); throw e; } }
  }
  s.loginTry = null;
  if (fixed && s.floodNow) s.pathFail = true; // stała trasa nie odpowiedziała — w tej sesji flood
  if (b[0] !== 0x85) { rpt.emit('change', pk); throw new Error('nieprawidłowe hasło'); }
  s.loggedIn = Date.now(); s.admin = (b[1] & 1) === 1;
  // rola z uprawnień ACL (nowsze firmware: bajt 12): 1 = tylko do odczytu (hasło „ro.password” z 1.19), 2 = odczyt i zapis
  s.role = s.admin ? 'admin' : b.length > 12 ? ['guest', 'ro', 'rw', 'admin'][b[12] & 3] : 'guest';
  if (remember) { await setSecret('pw.' + pk, password); addMine(pk); }
  rpt.emit('change', pk);
  return s;
}

/* ---------- status ---------- */
export async function status(pk) {
  const b = await request(Uint8Array.of(27, ...keyBytes(pk)), 0x87, byPrefix(pk));
  const d = dvOf(b), o = 8;
  if (b.length < o + 44) throw new Error('niepełna odpowiedź statusu');
  const st = {
    mv: d.getUint16(o, true), queue: d.getUint16(o + 2, true), noise: d.getInt16(o + 4, true), rssi: d.getInt16(o + 6, true),
    recv: d.getUint32(o + 8, true), sent: d.getUint32(o + 12, true), air: d.getUint32(o + 16, true), uptime: d.getUint32(o + 20, true),
    sentFlood: d.getUint32(o + 24, true), sentDirect: d.getUint32(o + 28, true), recvFlood: d.getUint32(o + 32, true), recvDirect: d.getUint32(o + 36, true),
    errors: d.getUint16(o + 40, true), snr: d.getInt16(o + 42, true) / 4,
    dupDirect: b.length >= o + 48 ? d.getUint16(o + 44, true) : null, dupFlood: b.length >= o + 48 ? d.getUint16(o + 46, true) : null,
    rxAir: b.length >= o + 52 ? d.getUint32(o + 48, true) : null,
  };
  const s = sess(pk); s.prevUptime = s.status ? s.status.uptime : null; s.status = st; s.statusAt = Date.now(); s.fail = false; persist(pk);
  rpt.emit('change', pk);
  return st;
}

/* ---------- telemetria (Cayenne LPP) ---------- */
const LPP = {
  0: ['Wejście cyfrowe', 1, (d, i) => d.getUint8(i), ''], 1: ['Wyjście cyfrowe', 1, (d, i) => d.getUint8(i), ''],
  2: ['Wejście analogowe', 2, (d, i) => d.getInt16(i) / 100, ''], 3: ['Wyjście analogowe', 2, (d, i) => d.getInt16(i) / 100, ''],
  101: ['Natężenie światła', 2, (d, i) => d.getUint16(i), 'lx'], 102: ['Obecność', 1, (d, i) => d.getUint8(i), ''],
  103: ['Temperatura', 2, (d, i) => d.getInt16(i) / 10, '°C'], 104: ['Wilgotność', 1, (d, i) => d.getUint8(i) / 2, '%'],
  115: ['Ciśnienie', 2, (d, i) => d.getUint16(i) / 10, 'hPa'], 116: ['Napięcie', 2, (d, i) => d.getUint16(i) / 100, 'V'],
  117: ['Prąd', 2, (d, i) => d.getUint16(i) / 1000, 'A'], 120: ['Procent', 1, (d, i) => d.getUint8(i), '%'],
  121: ['Wysokość', 2, (d, i) => d.getInt16(i), 'm'], 128: ['Moc', 2, (d, i) => d.getUint16(i), 'W'],
  132: ['Kierunek', 2, (d, i) => d.getUint16(i), '°'], 142: ['Przełącznik', 1, (d, i) => d.getUint8(i), ''],
  136: ['GPS', 9, (d, i) => { const g = (k) => { const v = (d.getUint8(k) << 16) | (d.getUint8(k + 1) << 8) | d.getUint8(k + 2); return v & 0x800000 ? v - 0x1000000 : v; }; return `${(g(i) / 1e4).toFixed(4)}, ${(g(i + 3) / 1e4).toFixed(4)}`; }, ''],
};
export function parseLpp(b) {
  const d = dvOf(b), out = []; // LPP: wartości big-endian
  for (let i = 0; i + 2 <= b.length;) {
    const ch = b[i], type = b[i + 1], t = LPP[type];
    if (!t || i + 2 + t[1] > b.length) break;
    out.push({ ch, name: t[0], value: t[2](d, i + 2), unit: t[3] });
    i += 2 + t[1];
  }
  return out;
}
/* telemetria samoczynna: ramka 0x8B, o którą nikt nie pytał (kontakt wysyła odczyty sam albo zapytała inna aplikacja) */
let telWaiting = 0;
ble.on('frame', (b) => {
  if (b[0] !== 0x8b || b.length < 9 || telWaiting > 0) return;
  const pre = hex(b.subarray(2, 8)), pk = [...R.contacts.keys()].find((k) => k.startsWith(pre));
  if (!pk) return;
  const s = sess(pk); s.telemetry = parseLpp(b.subarray(8)); s.telemetryAt = Date.now(); s.telemetryAuto = true; persist(pk);
  rpt.emit('change', pk); rpt.emit('autotel', pk);
});
export async function telemetry(pk) {
  telWaiting++;
  try { return await telemetryAsk(pk); } finally { setTimeout(() => { telWaiting--; }, 300); }
}
async function telemetryAsk(pk) {
  const b = await request(Uint8Array.of(39, 0, 0, 0, ...keyBytes(pk)), 0x8b, byPrefix(pk), 30000, 4);
  const s = sess(pk); s.telemetry = parseLpp(b.subarray(8)); s.telemetryAt = Date.now(); s.telemetryAuto = false; persist(pk);
  rpt.emit('change', pk);
  return s.telemetry;
}

/* ---------- sąsiedzi ---------- */
export async function neighbours(pk) {
  // repeater odsyła najwyżej ~14 wpisów naraz (bufor 130 B) — pobieramy kolejne strony aż do kompletu
  const list = []; let total = 0;
  for (let offset = 0, page = 0; page < 12; page++) {
    const rnd = [...crypto.getRandomValues(new Uint8Array(4))];
    const req = Uint8Array.of(50, ...keyBytes(pk), 6, 0, 255, offset & 255, offset >> 8, 2, 4, ...rnd); // od najsilniejszych, prefiks 4 B
    const b = await request(req, 0x8c, (f, tag) => hex(f.subarray(2, 6)) === tag);
    const d = dvOf(b);
    total = d.getUint16(6, true);
    const n = d.getUint16(8, true);
    for (let i = 0, o = 10; i < n && o + 9 <= b.length; i++, o += 9) {
      const prefix = hex(b.subarray(o, o + 4));
      const c = [...R.contacts.values()].find((x) => x.pubKey.startsWith(prefix));
      list.push({ prefix, code: prefix.slice(0, 4).toUpperCase(), name: c ? c.name : null, ago: d.getUint32(o + 4, true), snr: s8(b[o + 8]) / 4 });
    }
    offset += n;
    const s = sess(pk); s.neighbours = { total, list: list.slice(), at: Date.now(), loading: n > 0 && offset < total };
    rpt.emit('change', pk);
    if (!n || offset >= total) break;
  }
  persist(pk);
  return sess(pk).neighbours;
}

/* ---------- CLI ---------- */
export async function cli(pk, command) {
  const s = sess(pk);
  s.cli.push({ dir: 'out', text: command, ts: Date.now() });
  rpt.emit('cli', pk);
  const ts = Math.floor(Date.now() / 1000);
  await pinPath(pk);
  const r = await ask(Uint8Array.of(2, 1, 0, ...u32(ts), ...keyBytes(pk.slice(0, 12)), ...enc.encode(command)), [RESP.SENT, RESP.ERR], 5000);
  if (r[0] !== RESP.SENT) { s.cli.push({ dir: 'err', text: 'radio odrzuciło polecenie', ts: Date.now() }); rpt.emit('cli', pk); return; }
  // odpowiedź repeatera trafia do kolejki radia; zaglądamy tam sami (3, 8, 15 s), gdyby radio nie dało znać
  for (const ms of [3000, 8000, 15000]) setTimeout(() => { if (R.connected) syncMessages(); }, ms);
}
const waiters = new Map(); // klucz → kolejka oczekujących na odpowiedź CLI (cliAsk)
chat.on('cli', ({ prefix, text }) => {
  const pk = [...R.contacts.keys()].find((k) => k.startsWith(prefix));
  if (!pk) return;
  const s = sess(pk);
  s.cli.push({ dir: 'in', text, ts: Date.now() });
  if (s.cli.length > 200) s.cli.splice(0, s.cli.length - 200);
  rpt.emit('cli', pk);
  const q = waiters.get(pk), l = late.get(pk);
  if (q && q.length) q.shift()(text);
  else if (l && l.n > 0) l.n--; // spóźniona odpowiedź na pytanie, które już się przeterminowało — nie przypisujemy jej następnemu
});

/** polecenie CLI z czekaniem na odpowiedź (kolejne odpowiedzi trafiają do kolejnych oczekujących) */
/* Repeater nie powtarza polecenia w odpowiedzi, więc pytania do jednego repeatera idą po kolei, jedno naraz.
   Po przeterminowaniu czekamy chwilę na spóźnioną odpowiedź, zanim wyślemy kolejne pytanie — inaczej trafiłaby do niego. */
const chain = new Map(), late = new Map(); // klucz → ostatnie pytanie w kolejce; klucz → {n, until}
const LATE_MS = 12000;
export function cliAsk(pk, command, ms = 20000) {
  const p = (chain.get(pk) || Promise.resolve()).then(() => askNow(pk, command, ms));
  chain.set(pk, p.catch(() => {}));
  return p;
}
async function askNow(pk, command, ms) {
  const l = late.get(pk);
  if (l) { while (l.n > 0 && Date.now() < l.until) await new Promise((r) => setTimeout(r, 250)); late.delete(pk); }
  return new Promise((resolve, reject) => {
    const q = waiters.get(pk) || waiters.set(pk, []).get(pk);
    let done = false;
    const fn = (text) => { if (!done) { done = true; clearTimeout(t); resolve(text); } };
    const t = setTimeout(() => {
      done = true; const i = q.indexOf(fn); if (i >= 0) q.splice(i, 1);
      const l = late.get(pk) || { n: 0 }; late.set(pk, { n: l.n + 1, until: Date.now() + LATE_MS });
      reject(new Error('repeater nie odpowiedział'));
    }, ms);
    q.push(fn);
    cli(pk, command).catch((e) => { done = true; clearTimeout(t); const i = q.indexOf(fn); if (i >= 0) q.splice(i, 1); reject(e); });
  });
}

/* ---------- odświeżanie: raz na dobę automatycznie albo ręcznie z widżetu ---------- */
/* ścieżka do repeatera: przed odczytem kasujemy zapisaną trasę (CMD_RESET_PATH 13) — zapytanie idzie floodem,
   a odpowiedź sama ustali aktualną trasę */
export async function floodPath(pk) {
  await pinPath(pk); // stała trasa; przy floodzie zostaje trasa zapamiętana przez radio (kasujemy ją dopiero, gdy nie działa)
}
export async function resetPath(pk) {
  try { await ask(Uint8Array.of(13, ...keyBytes(pk)), [RESP.OK, RESP.ERR], 3000); } catch { /* starsze radio */ }
  const c = R.contacts.get(pk); if (c) c.outPathLen = -1;
}
async function readOnce(pk, nb, tel) {
  const s = sess(pk);
  await floodPath(pk);
  if (!s.loggedIn) { const pw = await savedPassword(pk); if (pw != null) await login(pk, pw, false); }
  await status(pk);
  if (nb) await neighbours(pk).catch(() => {});
  if (tel) await telemetry(pk).catch(() => {});
}
/* odczyt jednego repeatera: flood, najwyżej jedna powtórka */
export async function refreshOne(pk, { nb = false, tel = false } = {}) {
  const s = sess(pk);
  for (let attempt = 1; attempt <= 2; attempt++) {
    try { s.tryNo = attempt; rpt.emit('change', pk); if (attempt === 2 && !fixedPath(pk)) await resetPath(pk); await readOnce(pk, nb, tel); s.tryNo = 0; return true; }
    catch (e) { s.failMsg = e.message; s.loggedIn = attempt === 1 ? null : s.loggedIn; }
  }
  s.tryNo = 0; s.fail = true; s.failAt = Date.now(); persist(pk); rpt.emit('change', pk);
  return false;
}
let refreshing = false, refreshingPk = null;
export const refreshingNow = () => refreshingPk;
export async function refreshAll(opts = {}) {
  if (refreshing || !R.connected) return;
  refreshing = true; rpt.emit('change');
  for (const pk of myList()) { refreshingPk = pk; await refreshOne(pk, { nb: (opts.nb || []).includes(pk), tel: (opts.tel || []).includes(pk) }); } // po kolei, nigdy równolegle
  refreshingPk = null;
  refreshing = false; store.set('rptDaily', Date.now()); rpt.emit('change');
}
export const isRefreshing = () => refreshing;
export const dailyDue = () => myList().length > 0 && Date.now() - store.get('rptDaily', 0) > 24 * 3600e3;

ble.on('state', (st) => { if (st !== 'on') for (const s of S.values()) { s.loggedIn = null; s.floodNow = false; } });

/* ---------- stała trasa do repeatera (ustawiana ręcznie, jak w Trace) ----------
   zapisana na stałe w telefonie; dopóki jest włączona, przed każdym zapytaniem (logowanie, status, CLI, odczyty)
   aplikacja wpisuje ją do kontaktu w radiu zamiast kasować trasę na flood */
export const PATH_MAX = 8;
export const pathCfg = (pk) => ({ on: false, direct: false, codes: [], ...((store.get('rptPath', {}) || {})[pk] || {}) });
/* stała trasa: lista kodów, [] = bezpośrednio (0 hop), null = flood */
export const fixedPath = (pk) => { const p = pathCfg(pk); return p.direct ? [] : p.on && p.codes.length ? p.codes : null; };
/* trasa zapisana teraz w kontakcie radia: null = flood, [] = bezpośrednio, inaczej kody hopów */
export function radioPath(pk) {
  const c = R.contacts.get(pk);
  if (!c) return undefined;
  const pl = c.raw && c.raw.length > 36 ? c.raw[35] : (c.outPathLen < 0 ? 0xff : c.outPathLen);
  if (pl === 0xff || pl == null) return null;
  const n = pl & 63, hs = (pl >> 6) + 1;
  if (!c.raw || c.raw.length < 36 + n * hs) return Array(n).fill('?');
  return Array.from({ length: n }, (_, i) => Array.from(c.raw.subarray(36 + i * hs, 36 + (i + 1) * hs), (v) => v.toString(16).padStart(2, '0')).join('').toUpperCase());
}
export function setPathCfg(pk, cfg) {
  const all = store.get('rptPath', {}) || {};
  all[pk] = { on: !!cfg.on, direct: !!cfg.direct, codes: (cfg.codes || []).slice(0, PATH_MAX) };
  store.set('rptPath', all);
  sess(pk).pathFail = false; sess(pk).floodNow = false;
  rpt.emit('change', pk);
}
async function pinPath(pk) {
  const codes = sess(pk).floodNow ? null : fixedPath(pk);
  if (!codes || !R.contacts.has(pk)) return false;
  const hs = (R.dev && R.dev.pathBytes) || 2;
  const bytes = Uint8Array.from(codes.flatMap((c) => c.toLowerCase().padStart(hs * 2, '0').slice(-hs * 2).match(/../g).map((x) => parseInt(x, 16))));
  try { await savePath(pk, { pl: ((hs - 1) << 6) | codes.length, bytes }); } catch (e) { throw new Error('nie udało się ustawić stałej trasy w radiu: ' + e.message); }
  return true;
}

/* ---------- subskrypcja telemetrii (MeshCore 1.19+) ----------
 * [50][klucz 32][8][znacznik 4][czas s 2][0][dł. progów][progi LPP: kanał, typ, wartość] → SENT [tag], potem 0x8C [0][tag 4][czas s 2][0 0][nazwa regionu]
 * Repeater co 60 s czyta czujniki; gdy wartość zmieni się bardziej niż próg, sam wysyła 0x8C [0][znacznik 4][czas 4][Cayenne LPP].
 * Wymaga logowania hasłem tylko do odczytu albo administratora; subskrypcja trwa najwyżej 1 h — aplikacja ją odnawia.
 * Repeater wysyła odczyty w regionie z zapytania albo w swoim domyślnym — bez regionu odmawia (czas 0). */
export const SUB_SECS = 3600;
const SUBS = store.get('rptSubs', {}); // klucz → {tag, until, volt, temp, alarm, region, lastAt}
const saveSubs = () => store.set('rptSubs', SUBS);
export const subOf = (pk) => SUBS[pk] || null;
export function setSub(pk, patch) { if (SUBS[pk]) { Object.assign(SUBS[pk], patch); saveSubs(); } }
const lppDelta = (type, v) => { const x = Math.max(1, Math.round(v)); return [1, type, (x >> 8) & 255, x & 255]; };
export async function subscribe(pk, { volt = 0.1, temp = 2, alarm = null } = {}) {
  const old = SUBS[pk];
  const tag = old && old.tag ? old.tag : hex(crypto.getRandomValues(new Uint8Array(4)));
  const deltas = [...lppDelta(116, volt * 100), ...(temp ? lppDelta(103, temp * 10) : [])];
  const req = Uint8Array.of(50, ...keyBytes(pk), 8, ...tag.match(/../g).map((x) => parseInt(x, 16)), SUB_SECS & 255, SUB_SECS >> 8, 0, deltas.length, ...deltas);
  let b;
  try { b = await request(req, 0x8c, (f, t) => hex(f.subarray(2, 6)) === t); }
  catch (e) { throw new Error(e.message === 'repeater nie odpowiedział' ? 'repeater nie odpowiedział — subskrypcja wymaga firmware 1.19 i logowania hasłem tylko do odczytu albo administratora' : e.message); }
  const d = dvOf(b), secs = b.length >= 8 ? d.getUint16(6, true) : 0;
  if (!secs) throw new Error('repeater odmówił — nie ma domyślnego regionu (administrator: „region default <nazwa>”) albo radio wysyła bez regionu');
  const region = new TextDecoder().decode(b.subarray(10)).replace(/\0.*$/, '');
  SUBS[pk] = { ...(old || {}), tag, until: Date.now() + secs * 1000, volt, temp, alarm, region, on: true };
  saveSubs(); rpt.emit('change', pk);
  return SUBS[pk];
}
export async function unsubscribe(pk) {
  const s = SUBS[pk];
  delete SUBS[pk]; saveSubs(); rpt.emit('change', pk);
  if (!s || !R.connected) return;
  try { await request(Uint8Array.of(50, ...keyBytes(pk), 9), 0x8c, (f, t) => hex(f.subarray(2, 6)) === t, 15000); } catch { /* wygaśnie sama */ }
}
/* odczyt wysłany przez repeater sam z siebie: 0x8C [0][znacznik 4][czas 4][LPP] */
ble.on('frame', (b) => {
  if (b[0] !== 0x8c || b.length < 12) return;
  const tag = hex(b.subarray(2, 6)), pk = Object.keys(SUBS).find((k) => SUBS[k].tag === tag);
  if (!pk) return;
  const tel = parseLpp(b.subarray(10));
  if (!tel.length) return;
  const s = sess(pk); s.telemetry = tel; s.telemetryAt = Date.now(); s.telemetryAuto = 'sub'; persist(pk);
  SUBS[pk].lastAt = Date.now(); saveSubs();
  rpt.emit('change', pk); rpt.emit('subtel', { pk, tel });
});
/* odnawianie co ~55 min (i po ponownym połączeniu radia); gdy repeater zapomniał sesję — logowanie zapamiętanym hasłem */
let renewing = false;
export async function renewSubs(force = false) {
  if (renewing || !R.connected) return;
  renewing = true;
  try {
    for (const pk of Object.keys(SUBS)) {
      const s = SUBS[pk];
      if (!force && s.until - Date.now() > 5 * 60e3) continue;
      try { await subscribe(pk, s); s.err = null; }
      catch (e) {
        try { const pw = await savedPassword(pk); if (!pw) throw e; await login(pk, pw, false); await subscribe(pk, s); s.err = null; }
        catch (e2) { s.err = e2.message; s.errAt = Date.now(); saveSubs(); rpt.emit('change', pk); }
      }
    }
  } finally { renewing = false; }
}
setInterval(() => renewSubs(false), 60e3);
ble.on('state', (st) => { if (st === 'on' && Object.keys(SUBS).length) setTimeout(() => renewSubs(true), 12000); });
