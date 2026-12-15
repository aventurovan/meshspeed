/* MeshSpeed — połączenie Bluetooth z radiem MeshCore (usługa Nordic UART).
 * W aplikacji (Android/iOS): wtyczka @capacitor-community/bluetooth-le — z listą znalezionych radiów i ponownym łączeniem.
 * W przeglądarce (Chrome): Web Bluetooth — tylko systemowe okno wyboru urządzenia.
 * Logika połączenia jak w Mapperze SF6: kontrola MTU, ponowienie powiadomień przy timeoucie, kolejka zapisów.
 * WiFi (tylko aplikacja): połączenie TCP z radiem (firmware MeshCore 1.18+, port 5000) przez wtyczkę MeshTcp —
 * te same ramki co przez Bluetooth, w kopercie: „<” + długość (2 B LE) do radia, „>” + długość z radia. */
import { NUS, NUS_RX, NUS_TX } from './protocol.js';
import { Emitter, sleep } from './util.js';

const C = window.Capacitor;
const NATIVE = !!(C && C.isNativePlatform && C.isNativePlatform());
const Ble = window.capacitorCommunityBluetoothLe && window.capacitorCommunityBluetoothLe.BleClient;
const PLATFORM = NATIVE ? C.getPlatform() : 'web';

export const ble = new Emitter(); // zdarzenia: frame, state, log, scan
ble.native = NATIVE && !!Ble;
ble.platform = PLATFORM;
ble.state = 'off'; // off | connecting | on | reconnecting
ble.device = null; // {id, name}
ble.mode = 'radio'; // 'radio' — companion, 'tracker' — chwilowe połączenie z trackerem SF6 Mapper (zrzut danych)

let wq = Promise.resolve();
let webChars = null; // Web Bluetooth: {rx, tx, dev}
let userClosed = false;
let bleReady = null;

/* WiFi/TCP: wtyczka natywna MeshTcp; w testach atrapa window.__MS_MOCK_TCP */
const TcpNative = NATIVE && C.registerPlugin ? C.registerPlugin('MeshTcp') : null;
const Tcp = () => window.__MS_MOCK_TCP || TcpNative;
ble.tcpAvailable = () => !!Tcp();

const log = (m) => ble.emit('log', m);
const setState = (s) => { ble.state = s; ble.emit('state', s); };
const toU8 = (v) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();

/* testy: atrapa radia podstawiana przez Playwright (window.__MS_MOCK_BLE) */
const MOCK = () => window.__MS_MOCK_BLE;

async function init() {
  if (!ble.native) return;
  if (!bleReady) bleReady = Ble.initialize({ androidNeverForLocation: false }).catch((e) => { bleReady = null; throw e; });
  await bleReady;
}

async function ensureLocationOn() {
  if (PLATFORM !== 'android') return;
  try {
    if (await Ble.isLocationEnabled()) return;
    alert('Włącz lokalizację w telefonie — bez niej Android nie pokazuje urządzeń Bluetooth. Za chwilę otworzą się ustawienia.');
    await Ble.openLocationSettings();
  } catch { /* starszy Android */ }
}

/* ---------- skanowanie (tylko aplikacja) ---------- */
let scanning = false;
let scanT = null;
export async function startScan(showAll = false) {
  if (MOCK()) { MOCK().scan((d) => ble.emit('scan', d)); return; }
  if (!ble.native) return;
  await init();
  await ensureLocationOn();
  if (scanning) await stopScan();
  scanning = true;
  const opts = showAll ? { optionalServices: [NUS] } : { namePrefix: 'MeshCore', optionalServices: [NUS] };
  await Ble.requestLEScan(opts, (r) => {
    const name = r.localName || (r.device && r.device.name) || '';
    ble.emit('scan', { id: r.device.deviceId, name: name || r.device.deviceId, rssi: r.rssi });
  });
  clearTimeout(scanT); scanT = setTimeout(() => { if (scanning) stopScan(); }, 12000);
}
export async function stopScan() {
  if (!scanning || !ble.native) return;
  scanning = false;
  try { await Ble.stopLEScan(); } catch { /* już zatrzymane */ }
  ble.emit('scanEnd');
}

/* ---------- łączenie ---------- */
let quietDrop = false; // rozłączenie zamierzone (ponowne łączenie po zbyt małym pakiecie) — bez uruchamiania drugiej pętli łączenia
function onDrop() {
  if (ble.state === 'off' || quietDrop) return;
  webChars = null;
  if (userClosed) { setState('off'); return; }
  log(ble.device && ble.device.tcp ? 'Utracono połączenie WiFi — łączę ponownie' : 'Utracono połączenie Bluetooth — łączę ponownie');
  setState('reconnecting');
  reconnect(0);
}

/* Ponowne łączenie.
   iOS w tle: połączenie oczekujące bez limitu czasu — system sam je kończy, gdy radio wróci w zasięg, i budzi
   aplikację (bluetooth-central). Timery JS w uśpionej aplikacji stoją, więc w tle żadnych przerw na setTimeout.
   Na ekranie (aplikacja otwarta): zwykłe próby co kilka sekund — oczekujące połączenie bywa, że iOS nie kończy
   (aplikacja wisiała na „Łączę…” do wyłączenia radia), więc po powrocie do aplikacji je anulujemy i łączymy od nowa. */
let gen = 0, pending = false, backoff = null;
const PENDING_MS = 6 * 3600e3;
const iosBg = (dev) => PLATFORM === 'ios' && ble.native && !MOCK() && !(dev && dev.tcp) && document.hidden;
async function reconnect(n, g = gen) {
  if (g !== gen || userClosed || ble.state === 'on') return;
  clearTimeout(backoff); backoff = null;
  const dev = ble.device;
  const long = iosBg(dev);
  const t0 = Date.now();
  try {
    pending = long;
    log(long ? 'Radio poza zasięgiem — czekam, aż wróci (system połączy sam)' : `Ponowne łączenie z radiem (${n + 1})…`);
    await open(dev, long ? PENDING_MS : 0);
    pending = false;
    if (g !== gen) return;
    log('Połączenie z radiem przywrócone');
  } catch (e) {
    pending = false;
    if (g !== gen || userClosed || ble.state === 'on') return;
    log('Łączenie nieudane: ' + ((e && e.message) || e));
    if (iosBg(dev)) { if (Date.now() - t0 < 5000) await sleep(3000); reconnect(n + 1, g); return; } // w tle: od razu dalej (szybki błąd — krótka przerwa)
    backoff = setTimeout(() => reconnect(n + 1, g), Math.min(8000, 1000 * 2 ** n));
  }
}
async function cancelPending() {
  const dev = ble.device;
  if (!pending || !dev || !ble.native) return;
  gen++; pending = false;
  try { await Ble.disconnect(dev.id); } catch { /* nic do anulowania */ }
}
document.addEventListener('visibilitychange', async () => {
  if (ble.state !== 'reconnecting' || userClosed) return;
  if (!document.hidden) { await cancelPending(); gen++; reconnect(0, gen); return; } // na ekranie: łączymy od razu, aktywnie
  if (backoff) { gen++; reconnect(0, gen); } // schowana w trakcie odliczania: od razu połączenie oczekujące (timer by stanął)
});

/* iOS łączy się tylko z urządzeniem znanym w tej sesji: najpierw pytamy system o zapamiętane radio (getDevices),
   a gdy go nie zna — krótko skanujemy, aż radio się pokaże */
async function makeKnown(dev, quiet = false) {
  try { const l = await Ble.getDevices([dev.id]); if (l && l.length) return; } catch { /* starsza wtyczka / Android */ }
  if (PLATFORM !== 'ios' || quiet) return; // w tle skan bez filtra usług nic nie zwraca, a jego limit czasu by stanął
  await new Promise((res, rej) => {
    let done = false;
    const fin = (ok) => { if (done) return; done = true; Ble.stopLEScan().catch(() => {}); ok ? res() : rej(new Error('nie widzę radia — włącz je i podejdź bliżej')); };
    Ble.requestLEScan({ optionalServices: [NUS] }, (r) => { if (r.device && r.device.deviceId === dev.id) fin(true); }).catch(() => fin(false));
    setTimeout(() => fin(false), 10000);
  });
}

async function openNative(dev, timeout = 0) {
  await init();
  await makeKnown(dev, timeout > 60000);
  for (let attempt = 1; ; attempt++) {
    await Ble.connect(dev.id, onDrop, { timeout: timeout || 15000 });
    let mtu = 0;
    try { mtu = await Ble.getMtu(dev.id); } catch { /* iOS */ }
    if (!mtu || mtu >= 100 || attempt >= 3) {
      if (mtu && mtu < 100) log('Mały rozmiar pakietu Bluetooth — długie ramki mogą nie dochodzić');
      break;
    }
    log('Za mały rozmiar pakietu Bluetooth — łączę ponownie');
    quietDrop = true;
    try { await Ble.disconnect(dev.id); } catch { /* nic */ }
    await sleep(900);
    quietDrop = false;
  }
  try { await Ble.requestConnectionPriority(dev.id, 1); } catch { /* iOS */ }
  const cb = (v) => ble.emit('frame', toU8(v));
  try { await Ble.startNotifications(dev.id, NUS, NUS_TX, cb); }
  catch (e) {
    if (!/timeout/i.test((e && e.message) || '')) throw e;
    log('Parowanie z radiem — ponawiam włączenie powiadomień');
    await sleep(1500);
    try { await Ble.startNotifications(dev.id, NUS, NUS_TX, cb); }
    catch (e2) { quietDrop = true; try { await Ble.disconnect(dev.id); } catch { /* nic */ } quietDrop = false; throw e2; } // nie zostawiamy wiszącego połączenia
  }
}

const webFrame = (e) => ble.emit('frame', toU8(e.target.value));
async function openWeb(dev) {
  const server = await dev.raw.gatt.connect();
  const svc = await server.getPrimaryService(NUS);
  const rx = await svc.getCharacteristic(NUS_RX), tx = await svc.getCharacteristic(NUS_TX);
  tx.removeEventListener('characteristicvaluechanged', webFrame); // ten sam obiekt przy ponownym połączeniu — bez podwójnych ramek
  tx.addEventListener('characteristicvaluechanged', webFrame);
  await tx.startNotifications();
  webChars = { rx, tx };
}

/* ---------- WiFi (TCP) ---------- */
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); };
const unb64 = (t) => { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
let tcpBuf = new Uint8Array(0), tcpSubs = null, tcpGen = 0;
function tcpFeed(chunk) {
  const n = new Uint8Array(tcpBuf.length + chunk.length); n.set(tcpBuf); n.set(chunk, tcpBuf.length); tcpBuf = n;
  for (;;) {
    let i = 0;
    while (i < tcpBuf.length && tcpBuf[i] !== 0x3e) i++; // szukamy „>” (ramka z radia)
    if (i) tcpBuf = tcpBuf.subarray(i);
    if (tcpBuf.length < 3) return;
    const len = tcpBuf[1] | (tcpBuf[2] << 8);
    if (len === 0 || len > 512) { tcpBuf = tcpBuf.subarray(1); continue; } // to nie nagłówek — szukamy dalej
    if (tcpBuf.length < 3 + len) return;
    const f = tcpBuf.slice(3, 3 + len);
    tcpBuf = tcpBuf.subarray(3 + len);
    ble.emit('frame', f);
  }
}
async function tcpSubscribe() {
  if (tcpSubs) return;
  const T = Tcp();
  tcpSubs = [
    await T.addListener('data', (e) => { if (ble.device && ble.device.tcp && e && e.d) tcpFeed(unb64(e.d)); }),
    await T.addListener('closed', (e) => { if (ble.device && ble.device.tcp && (!e || e.gen == null || e.gen === tcpGen)) onDrop(); }),
  ];
}
async function openTcp(dev) {
  const T = Tcp();
  if (!T) throw new Error('Połączenie przez WiFi działa tylko w aplikacji na telefon.');
  await tcpSubscribe();
  tcpBuf = new Uint8Array(0);
  const r = await T.connect({ host: dev.tcp.host, port: dev.tcp.port, timeout: 8000 });
  tcpGen = r && r.gen != null ? r.gen : 0;
}

async function open(dev, timeout = 0) {
  if (dev && dev.tcp) await openTcp(dev);
  else if (MOCK()) await MOCK().connect(dev, (f) => ble.emit('frame', f), onDrop);
  else if (ble.native) await openNative(dev, timeout);
  else await openWeb(dev);
  wq = Promise.resolve();
  setState('on');
}

/* połącz z radiem z listy (aplikacja) albo z okna wyboru (przeglądarka) */
export async function connect(dev, mode = 'radio') {
  gen++;
  const old = ble.device;
  if (ble.state === 'reconnecting' && old && ble.native && !old.tcp && !MOCK()) { try { await Ble.disconnect(old.id); } catch { /* nic */ } } // anuluj oczekujące łączenie
  userClosed = false;
  ble.mode = mode;
  await stopScan();
  if (dev && dev.tcp) { /* WiFi — bez wyboru urządzenia Bluetooth */ }
  else if (!dev && !ble.native && !MOCK()) {
    if (!navigator.bluetooth) throw new Error('Ta przeglądarka nie obsługuje Bluetooth — użyj aplikacji albo Chrome.');
    const raw = await navigator.bluetooth.requestDevice({ filters: [{ services: [NUS] }, { namePrefix: 'MeshCore' }], optionalServices: [NUS] });
    raw.addEventListener('gattserverdisconnected', onDrop);
    dev = { id: raw.id, name: raw.name || 'Radio MeshCore', raw };
  }
  ble.device = dev;
  setState('connecting');
  try { await open(dev); }
  catch (e) { setState('off'); throw e; }
}

export async function disconnect() {
  gen++;
  userClosed = true;
  const dev = ble.device;
  setState('off');
  if (dev && dev.tcp) { try { await Tcp().disconnect(); } catch { /* już rozłączone */ } return; }
  if (MOCK()) { MOCK().disconnect(); return; }
  try {
    if (ble.native && dev) await Ble.disconnect(dev.id);
    else if (dev && dev.raw && dev.raw.gatt.connected) dev.raw.gatt.disconnect();
  } catch { /* już rozłączone */ }
  webChars = null;
}

/* ---------- parowanie Bluetooth ----------
 * Po wgraniu firmware radio traci klucze parowania, a telefon dalej pamięta stare — połączenie działa wtedy w połowie
 * albo wcale. Android: usuwamy parowanie sami (wtyczka MeshCar) albo otwieramy ustawienia Bluetooth; iOS: tylko instrukcja. */
export const isPairingError = (e) => /peer removed pairing|pairing information|insufficient (auth|encrypt)|authentication|encryption is insufficient|bond/i.test((e && e.message) || String(e || ''));
const CarP = NATIVE && PLATFORM === 'android' && C.registerPlugin ? C.registerPlugin('MeshCar') : null;
/** usuń parowanie i połącz ponownie; zwraca 'ok' (usunięto, łączę), 'settings' (otwarto ustawienia Bluetooth) albo 'manual' */
export async function repair() {
  const dev = ble.device;
  if (!dev || dev.tcp) return 'manual';
  await disconnect();
  if (MOCK()) { window.__repaired = (window.__repaired || 0) + 1; await sleep(100); await connect({ id: dev.id, name: dev.name }); return 'ok'; }
  if (PLATFORM !== 'android' || !ble.native) return 'manual';
  let removed = false;
  try { const r = await CarP.unpair({ address: dev.id }); removed = !!(r && r.removed); } catch { /* starsza wersja / brak zgody */ }
  if (!removed) { try { await Ble.openBluetoothSettings(); } catch { /* nic */ } return 'settings'; }
  await sleep(1200);
  await connect({ id: dev.id, name: dev.name });
  return 'ok';
}
ble.canRepair = () => !!(MOCK() || (ble.native && PLATFORM === 'android'));

/* zapis ramki — kolejka, żeby ramki nie wyprzedzały się nawzajem */
export function send(bytes) {
  const job = wq.then(async () => {
    if (ble.state !== 'on') throw new Error('Radio rozłączone');
    if (ble.device && ble.device.tcp) {
      const f = new Uint8Array(3 + bytes.length); f[0] = 0x3c; f[1] = bytes.length & 255; f[2] = bytes.length >> 8; f.set(bytes, 3);
      return Tcp().write({ d: b64(f) });
    }
    if (MOCK()) return MOCK().write(bytes);
    if (ble.native) return Ble.write(ble.device.id, NUS, NUS_RX, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    return webChars.rx.writeValueWithResponse(bytes);
  });
  wq = job.catch(() => {});
  return job;
}
