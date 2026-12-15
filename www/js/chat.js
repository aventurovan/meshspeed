/* MeshSpeed — czat: kanały, wiadomości prywatne i z roomów, wysyłka z potwierdzeniem, informacje o trasie.
 *
 * Skąd biorą się „hopy / trasa / ×odebrano / SNR” pod wiadomością:
 *  - radio podaje przy wiadomości tylko liczbę hopów i SNR ostatniego skoku,
 *  - trasę i liczbę kopii bierzemy z logu odbioru (0x88): ten sam zaszyfrowany pakiet przychodzi kilka razy
 *    (różnymi drogami) — pierwszą kopię łączymy z wiadomością, kolejne zwiększają licznik „×N”.
 *  - przy własnej wiadomości na kanale „×N” to liczba usłyszanych powtórzeń przez repeatery. */
import { ble } from './ble.js';
import { radio, R, ask, linkProblem } from './radio.js';
import { RESP, PUSH, PAYLOAD } from './protocol.js';
import { Emitter, hex, s8, cstr, store } from './util.js';
import { waitFrame } from './radio.js';
import { getSecret, setSecret } from './secrets.js';
import * as db from './db.js';

export const chat = new Emitter(); // zdarzenia: convs, msg (wiadomość dodana/zmieniona)
export const C = { channels: new Map(), convs: new Map() };

const enc = new TextEncoder();
export const MAX_TEXT = 160; // bajtów tekstu w jednym pakiecie (firmware: 10 bloków × 16 B)
export const textLimit = (conv) => (conv && conv.kind === 'ch' && R.self ? MAX_TEXT - enc.encode(R.self.name + ': ').length : MAX_TEXT);
export const byteLen = (s) => enc.encode(s).length;

/* ---------- rozmowy ---------- */
async function loadConvs() {
  for (const c of await db.getConvs()) C.convs.set(c.key, c);
  chat.emit('convs');
  pruneOld().catch(() => {});
}
loadConvs();

/* ---------- automatyczne kasowanie starych wiadomości kanału (conv.keepDays; 0 / brak = trzymaj zawsze) ---------- */
export const KEEP_DAYS = [0, 7, 30, 90];
export async function pruneOld() {
  let total = 0;
  for (const c of C.convs.values()) {
    if (c.kind !== 'ch' || !(c.keepDays > 0)) continue;
    const n = await db.pruneMsgs(c.key, Date.now() - c.keepDays * 86400e3);
    if (!n) continue;
    total += n;
    const left = await db.getMsgs(c.key, 1);
    if (!left.length) { c.lastText = ''; c.lastFrom = ''; c.unread = 0; await db.putConv(c); }
  }
  if (total) { chat.emit('convs'); chat.emit('pruned', total); }
  return total;
}
export async function setKeepDays(key, days) {
  const c = C.convs.get(key);
  if (!c) return 0;
  c.keepDays = KEEP_DAYS.includes(+days) ? +days : 0;
  await db.putConv(c);
  return pruneOld();
}
setInterval(() => { pruneOld().catch(() => {}); }, 6 * 3600e3);

function convFor(key, init) {
  let c = C.convs.get(key);
  if (!c) { c = { key, unread: 0, lastTs: 0, ...init }; C.convs.set(key, c); }
  else Object.assign(c, Object.fromEntries(Object.entries(init).filter(([, v]) => v != null)));
  return c;
}
export const isBlocked = (name) => store.get('blocked', []).includes(name);
export function setBlocked(name, on) {
  const b = new Set(store.get('blocked', []));
  if (on) b.add(name); else b.delete(name);
  store.set('blocked', [...b]);
}
async function touchConv(c, m) {
  if (!m.mine && isBlocked(m.from)) return;
  if (m.ts >= (c.lastTs || 0)) { c.lastTs = m.ts; c.lastText = m.text; c.lastFrom = m.mine ? 'Ty' : m.from; }
  if (!m.mine && openConv !== c.key) c.unread = (c.unread || 0) + 1;
  await db.putConv(c);
  chat.emit('convs');
}
let openConv = null;
export async function markRead(key) {
  openConv = key;
  const c = C.convs.get(key);
  if (c && c.unread) { c.unread = 0; await db.putConv(c); chat.emit('convs'); }
}
export const closeConv = () => { openConv = null; };
export const openConvKey = () => openConv;
export const sortedConvs = () => [...C.convs.values()].filter((c) => !c.gone).sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0));
export const getMessages = (key) => db.getMsgs(key);

export function openDm(contact) {
  const c = convFor('dm:' + contact.pubKey, { kind: contact.type === 3 ? 'room' : 'dm', title: contact.name, pubKey: contact.pubKey });
  db.putConv(c); chat.emit('convs');
  return c;
}

/* ---------- kanały ---------- */
async function sha1st(bytes) { const h = await crypto.subtle.digest('SHA-256', bytes); return new Uint8Array(h)[0]; }

export const PUBLIC_SECRET = '8b3387e9c5cdea6ac9e5edbaa115cd72'; // klucz kanału Public w MeshCore
const hex16 = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
/* kanał hashtag: klucz = pierwsze 16 bajtów SHA-256 z nazwy „#nazwa” (jak w aplikacjach MeshCore) */
export async function hashtagSecret(name) { return hex16(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(name))).subarray(0, 16)); }
export const channelKind = (ch) => (ch.secret === PUBLIC_SECRET ? 'public' : ch.name.startsWith('#') ? 'hashtag' : 'private');

let slotRecheck = 0;
export let emptySlotMsgs = 0; // licznik pominiętych wiadomości z pustych miejsc (diagnostyka)
/* Rozmowa kanału ma klucz z klucza kanału ('ch:<32 hex>'), nie z numeru miejsca w radiu — dwa radia z kanałami
 * w innej kolejności nie mieszają już nazw ani historii. conv.idx = miejsce kanału w aktualnie połączonym radiu. */
export const chKey = (secretHex) => 'ch:' + secretHex;
const OLD_KEY = /^ch:\d+$/;
let chReady = Promise.resolve(), chRun = null, chAgain = false;
/* odczyty kanałów zawsze po kolei: drugi odczyt w trakcie pierwszego czeka i robi jeszcze jeden przebieg na końcu */
export function loadChannels() {
  if (chRun) { chAgain = true; return chRun; }
  let done;
  chReady = new Promise((r) => { done = r; });
  chRun = (async () => {
    try { do { chAgain = false; await loadChannelsInner(); } while (chAgain); }
    finally { chRun = null; done(); }
  })();
  return chRun;
}
/* Odczyt jednego miejsca. CHANNEL_INFO ma numer miejsca w b[1] — przyjmujemy tylko odpowiedź dla tego miejsca.
 * ERR nie mówi, czego dotyczy, więc pytamy do 3 razy; zwraca null, gdy radio konsekwentnie odmawia (koniec listy). */
async function readSlot(i) {
  for (let a = 0; a < 3; a++) {
    const b = await ask(Uint8Array.of(31, i), [RESP.CHANNEL_INFO, RESP.ERR], 2500, (f) => f[0] === RESP.ERR || f[1] === i);
    if (b[0] === RESP.CHANNEL_INFO) return b;
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}
const slotInfo = (b) => { const name = cstr(b.subarray(2, 34)), secret = b.subarray(34, 50); return { name, secret, empty: !name && secret.every((x) => x === 0), sx: hex16(secret) }; };
let chRetry = 0, chRetryT = 0, chComplete = false; // chComplete: lista kanałów z tego radia odczytana w całości
async function loadChannelsInner() {
  const known = R.dev && R.dev.maxChannels, max = known || 8;
  // najpierw cały odczyt, potem podmiana — nieudany odczyt nie zostawia połowy listy
  const list = [];
  let complete = true;
  for (let i = 0; i < max; i++) {
    let b;
    try { b = await readSlot(i); } catch { complete = false; break; }
    if (!b) { if (known) complete = false; break; } // radio odmawia miejsca, które powinno istnieć → odczyt niepełny
    const s = slotInfo(b);
    if (!s.empty) list.push({ i, ...s });
  }
  clearTimeout(chRetryT);
  if (!complete) { // zostaje poprzedni stan; ponowna próba za chwilę (najwyżej 3)
    if (R.connected && chRetry++ < 3) chRetryT = setTimeout(() => loadChannels().catch(() => {}), 4000);
    chat.emit('channels');
    return;
  }
  chRetry = 0; chComplete = true;
  C.channels.clear(); // stan z radia od nowa — bez kanałów z innego radia albo już usuniętych
  const seen = new Map(), keys = new Set();
  for (const { i, name, secret, sx } of list) {
    const key = chKey(sx);
    const ch = { idx: i, name: name || `Kanał ${i}`, hash: await sha1st(secret), secret: sx, key, dupOf: seen.has(sx) ? seen.get(sx) : null };
    if (!seen.has(sx)) seen.set(sx, i);
    C.channels.set(i, ch);
    if (ch.dupOf != null) continue; // duplikat — ta sama rozmowa co pierwsze miejsce z tym kluczem
    keys.add(key);
    // migracja: stara rozmowa „ch:<nr>” przechodzi do kanału, który jest pod tym numerem w pierwszym połączonym radiu
    const old = C.convs.get('ch:' + i);
    if (!C.convs.has(key) && old && OLD_KEY.test(old.key)) {
      const moved = { ...old, key, title: ch.name, idx: i, gone: false };
      C.convs.delete(old.key); C.convs.set(key, moved);
      await db.renameConv(old.key, moved);
    }
    const c = convFor(key, { kind: 'ch', title: ch.name, idx: i });
    c.gone = false;
    await db.putConv(c);
  }
  // rozmowy kanałów, których w tym radiu nie ma (usunięte, inne radio) — ukryte z listy, historia zostaje
  for (const c of C.convs.values()) if (c.kind === 'ch' && !keys.has(c.key) && !c.gone) { c.gone = true; await db.putConv(c); }
  chat.emit('convs');
  chat.emit('channels');
}
export const reloadChannels = () => loadChannels();

/* usunięcie z telefonu historii wszystkich kanałów (kanały w radiu zostają, rozmowy zaczynają się od nowa) */
export async function clearChannelHistory() {
  for (const c of [...C.convs.values()]) if (c.kind === 'ch') { await db.delConv(c.key, true); C.convs.delete(c.key); }
  for (const ch of C.channels.values()) if (ch.dupOf == null) { const c = convFor(ch.key, { kind: 'ch', title: ch.name, idx: ch.idx }); await db.putConv(c); }
  chat.emit('convs');
}

/* Dodanie kanału w pierwszym wolnym miejscu radia. Przed zapisem miejsce jest czytane prosto z radia —
 * nigdy nie nadpisujemy zajętego miejsca na podstawie listy z pamięci aplikacji. */
export async function addChannel(name, secretHex) {
  const r = await addChannels([{ name, secret: secretHex }]);
  if (r.errors.length) throw new Error(r.errors[0]);
  return r.slots[0];
}
/* Dodanie kilku kanałów naraz (konfiguracja z kodu QR): jeden odczyt listy przed, sprawdzenie każdego miejsca w radiu, jeden odczyt po.
 * Zwraca {slots: [nr miejsca…], errors: [opis…]} — błąd jednego kanału nie przerywa pozostałych. */
export async function addChannels(list) {
  if (!R.connected) throw new Error('radio rozłączone');
  await loadChannels();
  const max = (R.dev && R.dev.maxChannels) || 8;
  const used = new Set(C.channels.keys()), have = new Map([...C.channels.values()].map((c) => [c.secret, c.name]));
  const slots = [], errors = [];
  for (const it of list) {
    const name = String(it.name || '').trim(), secretHex = String(it.secret || '').toLowerCase();
    try {
      if (!name) throw new Error('podaj nazwę kanału');
      if (!/^[0-9a-f]{32}$/.test(secretHex)) throw new Error('klucz musi mieć 32 znaki szesnastkowe');
      if (have.has(secretHex)) throw new Error(`ten kanał już jest w radiu (${have.get(secretHex)})`);
      let idx = -1;
      for (let i = 0; i < max; i++) {
        if (used.has(i)) continue;
        const b = await readSlot(i);
        if (!b) break;
        if (slotInfo(b).empty) { idx = i; break; }
        used.add(i); // zajęte przez kanał, którego nie było na liście — omijamy
      }
      if (idx < 0) throw new Error(`brak wolnego miejsca w radiu (maks. ${max} kanałów)`);
      const f = new Uint8Array(2 + 32 + 16);
      f[0] = 32; f[1] = idx; f.set(enc.encode(name).subarray(0, 31), 2);
      f.set(secretHex.match(/../g).map((x) => parseInt(x, 16)), 34);
      const r = await ask(f, [RESP.OK, RESP.ERR], 4000);
      if (r[0] !== RESP.OK) throw new Error('radio odrzuciło kanał');
      used.add(idx); have.set(secretHex, name); slots.push(idx);
    } catch (e) { errors.push(`${name || 'kanał'}: ${e.message}`); if (list.length === 1) errors[0] = e.message; }
  }
  if (slots.length) await loadChannels();
  return { slots, errors };
}
/* Usunięcie kanału z radia (pusty slot). Przed usunięciem sprawdzamy w radiu, że w tym miejscu jest właśnie ten kanał. */
export async function removeChannel(idx, wipe = true) {
  if (!R.connected) throw new Error('radio rozłączone');
  const ch = C.channels.get(idx);
  if (!ch) throw new Error('nie ma takiego kanału');
  const b = await readSlot(idx);
  if (!b || slotInfo(b).sx !== ch.secret) { await loadChannels(); throw new Error('lista kanałów była nieaktualna — odświeżono, spróbuj ponownie'); }
  const f = new Uint8Array(2 + 32 + 16); f[0] = 32; f[1] = idx;
  const r = await ask(f, [RESP.OK, RESP.ERR], 4000);
  if (r[0] !== RESP.OK) throw new Error('radio odrzuciło usunięcie');
  const shared = [...C.channels.values()].some((x) => x.idx !== idx && x.key === ch.key); // duplikat — historia zostaje przy drugim miejscu
  if (wipe && !shared) { await db.delConv(ch.key, true); C.convs.delete(ch.key); }
  await loadChannels();
}

/* ---------- log odbioru: kopie pakietów ---------- */
const rxSeen = new Map(); // zawartość pakietu (hex) → wpis
const RX_KEEP = 3 * 60 * 1000;
radio.on('rx', (p) => {
  if (p.type !== PAYLOAD.GRP_TXT && p.type !== PAYLOAD.TXT_MSG) return;
  const now = Date.now(), k = hex(p.payload);
  for (const [kk, e] of rxSeen) if (now - e.ts > RX_KEEP) rxSeen.delete(kk);
  const e = rxSeen.get(k);
  if (e) {
    e.count++;
    addPath(e, p, now);
    if (e.msg) { e.msg.rx = e.count; if (e.type === PAYLOAD.GRP_TXT) e.msg.paths = e.paths.slice(); if (e.msg.mine && e.msg.status === 'sent') e.msg.status = 'heard'; saveSoon(e.msg); }
    return;
  }
  const entry = { ts: now, count: 1, type: p.type, hops: p.hops, path: p.path, hs: p.hs, snr: p.snr, flood: p.flood, first: p.payload[0], src: p.payload[1], msg: null, paths: [] };
  addPath(entry, p, now);
  rxSeen.set(k, entry);
  // czy to echo naszej świeżo wysłanej wiadomości na kanale?
  if (p.type === PAYLOAD.GRP_TXT && p.hops > 0) {
    const mine = pendingEcho.find((x) => x.hash === p.payload[0] && now - x.at < 15000);
    if (mine) { pendingEcho.splice(pendingEcho.indexOf(mine), 1); entry.msg = mine.msg; mine.msg.rx = 1; mine.msg.status = 'heard'; mine.msg.path = p.path; mine.msg.hs = p.hs; mine.msg.paths = entry.paths.slice(); saveSoon(mine.msg); }
  }
});
const pendingEcho = [];
setInterval(() => { const now = Date.now(); for (let i = pendingEcho.length - 1; i >= 0; i--) if (now - pendingEcho[i].at > 60000) pendingEcho.splice(i, 1); }, 60000); // wiadomości bez echa nie zostają w pamięci
/* kanały: każda kopia wiadomości (do 8) z własną trasą — „Wszystkie trasy” w menu wiadomości */
const PATHS_MAX = 8;
function addPath(e, p, now) {
  if (e.type !== PAYLOAD.GRP_TXT || e.paths.length >= PATHS_MAX) return;
  const codes = (p.path || []).map(String);
  if (e.paths.some((x) => x.path.join() === codes.join())) return; // ta sama trasa drugi raz — bez dublowania
  e.paths.push({ path: codes, snr: p.snr, ts: now });
}

function claimRx(match) {
  const now = Date.now();
  let best = null;
  for (const e of rxSeen.values()) if (!e.msg && now - e.ts < 30000 && match(e) && (!best || e.ts < best.ts)) best = e; // najstarszy nieprzypisany: radio oddaje wiadomości w kolejności odbioru
  return best;
}

const saveT = new Map();
function saveSoon(m) {
  chat.emit('msg', m);
  clearTimeout(saveT.get(m.id));
  saveT.set(m.id, setTimeout(() => { saveT.delete(m.id); if (m.id != null) db.putMsg(m); }, 800));
}

/* ---------- odbiór wiadomości ---------- */
async function onChannelMsg(b) {
  // [17][snr×4][0][0][kanał][dł. ścieżki][typ][czas 4][tekst „Nadawca: treść”]
  const idx = b[4], pathLen = b[5], ts = new DataView(b.buffer, b.byteOffset).getUint32(7, true);
  const raw = new TextDecoder().decode(b.subarray(11));
  const cut = raw.indexOf(': ');
  const from = cut > 0 ? raw.slice(0, cut) : '?', text = cut > 0 ? raw.slice(cut + 2) : raw;
  try { await chReady; } catch { /* */ }
  let ch = C.channels.get(idx);
  if (ch && ch.dupOf != null) ch = C.channels.get(ch.dupOf) || ch;
  // firmware 1.17 i starszy: puste miejsce „łapie” obce wiadomości (bez klucza) — nie tworzymy z nich rozmowy „Kanał N”
  if (!ch && chComplete) {
    if (Date.now() - slotRecheck > 600e3) { // może kanał dodała właśnie inna aplikacja — jeden ponowny odczyt na 10 minut
      slotRecheck = Date.now();
      try { await loadChannels(); } catch { /* zostaje stara lista */ }
      ch = C.channels.get(idx);
      if (ch && ch.dupOf != null) ch = C.channels.get(ch.dupOf) || ch;
    }
    if (!ch) { emptySlotMsgs++; return; }
  }
  const hops = pathLen === 0xff ? null : pathLen & 63;
  const m = { conv: ch ? ch.key : 'ch:?' + idx, ts: heardTs(ts), sentTs: ts, from, text, mine: false, snr: s8(b[1]) / 4, hops, rx: 1 };
  if (ch) {
    const e = claimRx((x) => x.type === PAYLOAD.GRP_TXT && x.first === ch.hash && (hops == null || x.hops === hops));
    if (e) { e.msg = m; m.path = e.path; m.hs = e.hs; m.rx = e.count; m.paths = e.paths.slice(); }
  }
  await db.addMsg(m);
  await touchConv(convFor(m.conv, { kind: 'ch', title: ch ? ch.name : `Kanał ${idx}`, idx: ch ? ch.idx : idx }), m);
  chat.emit('msg', m);
}

async function onContactMsg(b) {
  // [16][snr×4][0][0][prefiks klucza 6][dł. ścieżki][typ][czas 4][dodatek?][tekst]
  const prefix = hex(b.subarray(4, 10)), pathLen = b[10], type = b[11], ts = new DataView(b.buffer, b.byteOffset).getUint32(12, true);
  let i = 16, author = null;
  if (type === 2) { author = hex(b.subarray(16, 20)); i = 20; } // wiadomość z roomu: 4 B prefiksu autora
  const text = new TextDecoder().decode(b.subarray(i));
  const contact = [...R.contacts.values()].find((c) => c.pubKey.startsWith(prefix));
  const key = contact ? contact.pubKey : prefix;
  let from = contact ? contact.name : prefix.toUpperCase();
  if (author) { const a = [...R.contacts.values()].find((c) => c.pubKey.startsWith(author)); from = a ? a.name : author.toUpperCase(); }
  const hops = pathLen === 0xff ? null : pathLen & 63;
  const m = { conv: 'dm:' + key, ts: heardTs(ts), sentTs: ts, from, text, mine: false, snr: s8(b[1]) / 4, hops, rx: 1, direct: pathLen === 0xff };
  const e = claimRx((x) => x.type === PAYLOAD.TXT_MSG && x.src === parseInt(prefix.slice(0, 2), 16) && (hops == null || x.hops === hops));
  if (e) { e.msg = m; m.path = e.path; m.hs = e.hs; m.rx = e.count; }
  if (type === 1) { chat.emit('cli', { prefix, text }); return; } // odpowiedź CLI repeatera
  await db.addMsg(m);
  const kind = contact && contact.type === 3 ? 'room' : 'dm';
  await touchConv(convFor(m.conv, { kind, title: contact ? contact.name : prefix.toUpperCase(), pubKey: key }), m);
  chat.emit('msg', m);
}

let syncingMsgs = false, again = false, syncFails = 0, syncStarted = 0;
/* pobranie wiadomości zapamiętanych w radiu (także odebranych, gdy aplikacja nie była połączona) — aż do „brak więcej” */
/* Wiadomości, które czekały w radiu, gdy aplikacja była rozłączona, dostają godzinę z nagłówka pakietu
 * (zegar nadawcy — firmware nie zapisuje chwili odbioru). Nowe wiadomości przy połączeniu — godzinę odbioru w telefonie. */
let backlog = true; // do pierwszego udanego pobrania po (ponownym) połączeniu
radio.on('change', () => { if (!R.connected) backlog = true; });
export function heardTs(sentTs, now = Date.now()) {
  const t = sentTs * 1000;
  if (!backlog || !(t > now - 30 * 864e5)) return now; // zegar nadawcy nieustawiony albo bardzo stary — godzina pobrania
  return Math.min(t, now);
}
async function syncMessages() {
  // zabezpieczenie: pobieranie, które „wisi” ponad 30 s, uznajemy za zablokowane i zaczynamy od nowa
  if (syncingMsgs && Date.now() - syncStarted < 30000) { again = true; return; }
  syncingMsgs = true; syncStarted = Date.now();
  let ok = false, got = 0;
  try {
    for (let n = 0; n < 2000 && R.connected; n++) {
      const b = await ask(Uint8Array.of(10), [RESP.CONTACT_MSG_V3, RESP.CHANNEL_MSG_V3, RESP.NO_MORE_MESSAGES, RESP.ERR, 7, 8, 27], 6000);
      // zapis jednej wiadomości nie może zatrzymać całego pobierania (najwyżej 8 s, potem następna)
      const handle = (f) => { let t; return Promise.race([f(b).catch((e) => ble.emit('log', 'wiadomości: błąd zapisu — ' + (e && e.message))), new Promise((r) => { t = setTimeout(() => { ble.emit('log', 'wiadomości: zapis trwa za długo, pobieram dalej'); r(); }, 8000); })]).finally(() => clearTimeout(t)); };
      if (b[0] === RESP.CHANNEL_MSG_V3) { await handle(onChannelMsg); got++; }
      else if (b[0] === RESP.CONTACT_MSG_V3) { await handle(onContactMsg); got++; }
      else if (b[0] === 27) continue; // dane binarne z kanału (nie wiadomość tekstowa) — pomijamy
      else if (b[0] === 7 || b[0] === 8) { ble.emit('log', 'wiadomości: radio oddało wiadomość w starym formacie — pomijam'); continue; }
      else if (b[0] === RESP.ERR) throw new Error('radio zgłosiło błąd przy oddawaniu wiadomości'); // to nie koniec kolejki — ponawiamy
      else { ok = true; backlog = false; break; } // NO_MORE_MESSAGES
    }
    syncFails = 0;
    if (got) ble.emit('log', `pobrano z radia ${got} ${got === 1 ? 'wiadomość' : got < 5 ? 'wiadomości' : 'wiadomości'}`);
    if (ok) chat.emit('synced');
  } catch (e) { syncFails++; ble.emit('log', `pobieranie wiadomości: ${(e && e.message) || 'brak odpowiedzi radia'} (próba ${syncFails})`); if (syncFails >= 3) linkProblem('sync'); } // radio nie oddaje wiadomości mimo połączenia
  syncingMsgs = false;
  if (again) { again = false; syncMessages(); return; }
  // radio zajęte albo nie odpowiedziało — ponawiamy (5 s, 15 s, 45 s), zamiast czekać na następną nową wiadomość
  if (!ok && syncFails && syncFails <= 3 && R.connected) setTimeout(syncMessages, 5000 * 3 ** (syncFails - 1));
}
// zapas: co 2 min sprawdzamy, czy w radiu nie czekają wiadomości (jedno krótkie zapytanie)
setInterval(() => { if (R.connected && !syncingMsgs) syncMessages(); }, 120000);

/* wyciszenie rozmowy: bez powiadomień na telefonie (i w Android Auto); wiadomości i licznik nieprzeczytanych bez zmian */
export async function setMuted(key, on) {
  const c = C.convs.get(key);
  if (!c) return;
  c.muted = !!on; await db.putConv(c); chat.emit('convs');
}

/* usunięcie rozmowy: kanał — z radia i z telefonu; prywatna / room — historia z telefonu */
/* archiwum: rozmowa znika z listy Czaty i nie wysyła powiadomień; wiadomości dalej się zapisują, kanał zostaje w radiu */
export async function setArchived(key, on) {
  const c = C.convs.get(key);
  if (!c) return;
  c.archived = !!on; await db.putConv(c); chat.emit('convs');
}
export async function deleteConversation(key) {
  const c = C.convs.get(key);
  if (!c) return;
  const ch = c.kind === 'ch' ? C.channels.get(c.idx) : null;
  if (ch && ch.key === c.key) { await removeChannel(c.idx, true); return; }
  await db.delConv(key, true);
  C.convs.delete(key);
  chat.emit('convs');
}

/* ---------- wysyłka ---------- */
const acks = new Map(); // kod ACK → {msg, res}
ble.on('frame', (b) => {
  if (b[0] === PUSH.MSG_WAITING) syncMessages();
  if (b[0] === PUSH.SEND_CONFIRMED && b.length >= 9) {
    const ack = hex(b.subarray(1, 5)), w = acks.get(ack);
    if (w) { acks.delete(ack); w.res(new DataView(b.buffer, b.byteOffset).getUint32(5, true)); }
  }
});

export async function sendText(conv, text) {
  text = text.trim();
  if (!text) return;
  if (!R.connected) throw new Error('radio rozłączone');
  if (byteLen(text) > textLimit(conv)) throw new Error('wiadomość jest za długa');
  const ts = Math.floor(Date.now() / 1000);
  const m = { conv: conv.key, ts: Date.now(), sentTs: ts, from: R.self ? R.self.name : 'Ty', text, mine: true, status: 'sending', rx: 0 };
  await db.addMsg(m);
  await touchConv(conv, m);
  chat.emit('msg', m);
  return deliver(conv, m);
}

/* ustawienia wysyłki: liczba prób wiadomości prywatnej (1–5), ostatnia próba floodem, jedno ponowienie na kanale bez powtórzenia */
export const sendOpts = () => { const o = { tries: 3, lastFlood: true, chRetry: false, ...store.get('sendOpts', {}) }; o.tries = Math.max(1, Math.min(5, o.tries | 0 || 3)); return o; };
const waiting = new Map(); // id wiadomości → kod ACK, na który czeka trwająca próba
/* „Anuluj”: przerywa czekanie i kolejne próby; próby już nadanej przez radio nie da się cofnąć */
export function cancelSend(m) {
  if (!m || (m.status !== 'sending' && m.status !== 'retry')) return false;
  m.cancel = true;
  const w = acks.get(waiting.get(m.id));
  if (w) { acks.delete(waiting.get(m.id)); w.res(null); }
  return true;
}
/* wysyłka (także ponowna) istniejącej wiadomości */
async function deliver(conv, m) {
  const text = m.text, ts = m.sentTs;
  const tsb = new Uint8Array(4); new DataView(tsb.buffer).setUint32(0, ts, true);

  if (conv.kind === 'ch') {
    const ch = C.channels.get(conv.idx);
    if (!ch || ch.key !== conv.key) { m.status = 'failed'; saveSoon(m); throw new Error('tego kanału nie ma w połączonym radiu'); }
    try {
      const r = await ask(Uint8Array.of(3, 0, conv.idx, ...tsb, ...enc.encode(text)), [RESP.OK, RESP.ERR], 4000);
      m.status = r[0] === RESP.OK ? 'sent' : 'failed';
      if (ch && m.status === 'sent') {
        pendingEcho.push({ hash: ch.hash, at: Date.now(), msg: m });
        // nikt nie powtórzył przez 10 s → jedna powtórka tej samej ramki (repeatery, które ją już słyszały, pominą duplikat)
        if (sendOpts().chRetry && !m.retried) setTimeout(async () => {
          if (m.status !== 'sent' || m.rx || !R.connected || C.channels.get(conv.idx) !== ch) return;
          m.retried = true;
          try { const r2 = await ask(Uint8Array.of(3, 0, conv.idx, ...tsb, ...enc.encode(text)), [RESP.OK, RESP.ERR], 4000); if (r2[0] === RESP.OK) pendingEcho.push({ hash: ch.hash, at: Date.now(), msg: m }); } catch { /* zostaje „wysłano” */ }
          saveSoon(m);
        }, 10000);
      }
    } catch { m.status = 'failed'; }
    saveSoon(m);
    return m;
  }

  // wiadomość prywatna: kilka prób (ustawienie), każda czeka na potwierdzenie odbiorcy
  const prefix = conv.pubKey.slice(0, 12).match(/../g).map((x) => parseInt(x, 16));
  const o = sendOpts(), N = o.tries;
  m.tries = N; m.cancel = false;
  for (let attempt = 0; attempt < N; attempt++) {
    if (m.cancel) break;
    m.attempt = attempt + 1; m.status = 'sending'; saveSoon(m);
    // ostatnia próba floodem: kasujemy zapisaną trasę, radio wyśle do wszystkich repeaterów i samo ustali nową
    if (o.lastFlood && N > 1 && attempt === N - 1 && m.flood === false) {
      try { await ask(Uint8Array.of(13, ...conv.pubKey.match(/../g).map((x) => parseInt(x, 16))), [RESP.OK, RESP.ERR], 3000); const c = R.contacts.get(conv.pubKey); if (c) c.outPathLen = -1; } catch { /* starsze radio */ }
      if (m.cancel) break;
    }
    let r;
    try { r = await ask(Uint8Array.of(2, 0, Math.min(attempt, 3), ...tsb, ...prefix, ...enc.encode(text)), [RESP.SENT, RESP.ERR], 5000); }
    catch { continue; }
    if (r[0] !== RESP.SENT) { m.status = 'failed'; break; }
    const ack = hex(r.subarray(2, 6)), wait = Math.max(8000, Math.min(40000, new DataView(r.buffer, r.byteOffset).getUint32(6, true) * 1.3));
    m.flood = r[1] === 1;
    waiting.set(m.id, ack);
    const got = await new Promise((res) => { const w = { res }; acks.set(ack, w); setTimeout(() => { if (acks.get(ack) === w) { acks.delete(ack); res(null); } }, wait); });
    waiting.delete(m.id);
    if (got != null) { m.status = 'delivered'; m.rtt = got; break; }
    if (m.cancel) break;
    m.status = attempt < N - 1 ? 'retry' : 'failed';
  }
  if (m.cancel && m.status !== 'delivered') m.status = 'cancelled';
  m.cancel = false;
  saveSoon(m);
  return m;
}

/* „Wyślij ponownie” dla wiadomości, która nie doszła: nowy czas wysłania, nowe próby, ta sama pozycja w rozmowie */
export async function resend(conv, m) {
  if (!R.connected) throw new Error('radio rozłączone');
  m.sentTs = Math.floor(Date.now() / 1000); m.ts = Date.now(); m.status = 'sending'; m.rx = 0; m.attempt = 0; m.path = null;
  saveSoon(m);
  return deliver(conv, m);
}

/* ---------- start po połączeniu ---------- */
radio.on('ready', async () => {
  C.channels.clear(); chRetry = 0; chComplete = false; // nowe połączenie (może inne radio) — lista kanałów tylko z tego radia
  try { await loadChannels(); } catch { /* starsze radio */ }
  syncFails = 0;
  syncMessages();
  setTimeout(syncMessages, 8000); // drugi przebieg — gdy radio było zajęte zaraz po połączeniu
});
ble.on('state', (s) => { if (s !== 'on') for (const [k, w] of acks) { acks.delete(k); w.res(null); } });
/* w tle (ponowne połączenie przy uśpionej aplikacji): wiadomości od razu po powitaniu — kanały z poprzedniego połączenia z tym radiem */
radio.on('greeted', () => { if (document.hidden && C.channels.size) syncMessages(); });
/* powrót do aplikacji: dociągnij to, co mogło umknąć, gdy system wstrzymał aplikację */
document.addEventListener('visibilitychange', () => { if (!document.hidden && R.connected && R.contactsOk) syncMessages(); });
export { syncMessages };

/* ---------- reakcje (wysyłane jako zwykła wiadomość „@[nadawca] emoji”, przypięte lokalnie do wiadomości) ---------- */
export async function react(conv, m, emoji) {
  m.reacts = [...(m.reacts || []), emoji];
  saveSoon(m);
  return sendText(conv, `@[${m.from}] ${emoji}`);
}

/* ---------- logowanie do roomu: [26][klucz 32][hasło] → SENT, potem 0x85 (OK) albo 0x86 (odmowa) ---------- */
export async function roomLogin(conv, password) {
  if (!R.connected) throw new Error('radio rozłączone');
  const key = conv.pubKey.match(/../g).map((x) => parseInt(x, 16));
  const prefix = conv.pubKey.slice(0, 12);
  const done = waitFrame((b) => (b[0] === PUSH.LOGIN_SUCCESS || b[0] === PUSH.LOGIN_FAIL) && hex(b.subarray(2, 8)) === prefix, 30000);
  const r = await ask(Uint8Array.of(26, ...key, ...enc.encode(password)), [RESP.SENT, RESP.ERR], 5000);
  if (r[0] !== RESP.SENT) throw new Error('radio nie zna tego roomu');
  let b;
  try { b = await done; } catch { throw new Error('room nie odpowiedział'); }
  if (b[0] !== PUSH.LOGIN_SUCCESS) throw new Error('nieprawidłowe hasło');
  await setSecret('pw.' + conv.pubKey, password);
  conv.loggedIn = Date.now(); await db.putConv(conv); chat.emit('convs');
  setTimeout(syncMessages, 1500);
  return true;
}
export async function roomPassword(conv) {
  const old = store.get('roomPw', null); // przeniesienie haseł z wersji 0.3.0 do bezpiecznego magazynu
  if (old) { for (const [k, v] of Object.entries(old)) await setSecret('pw.' + k, v); store.del('roomPw'); }
  return (await getSecret('pw.' + conv.pubKey)) || '';
}
