/* MeshSpeed — połączenie Bluetooth z radiem MeshCore (usługa Nordic UART).
 * W aplikacji (Android/iOS): wtyczka @capacitor-community/bluetooth-le — z listą znalezionych radiów i ponownym łączeniem.
 * W przeglądarce (Chrome): Web Bluetooth — tylko systemowe okno wyboru urządzenia.
 * Logika połączenia jak w Mapperze SF6: kontrola MTU, ponowienie powiadomień przy timeoucie, kolejka zapisów. */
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
  setTimeout(() => { if (scanning) stopScan(); }, 12000);
}
export async function stopScan() {
  if (!scanning || !ble.native) return;
  scanning = false;
  try { await Ble.stopLEScan(); } catch { /* już zatrzymane */ }
  ble.emit('scanEnd');
}

/* ---------- łączenie ---------- */
function onDrop() {
  if (ble.state === 'off') return;
  webChars = null;
  if (userClosed) { setState('off'); return; }
  log('Utracono połączenie Bluetooth — łączę ponownie');
  setState('reconnecting');
  reconnect(0);
}

async function reconnect(n) {
  if (userClosed || ble.state === 'on') return;
  try { await open(ble.device); log('Połączenie Bluetooth przywrócone'); }
  catch { setTimeout(() => reconnect(n + 1), Math.min(15000, 1000 * 2 ** n)); }
}

/* iOS łączy się tylko z urządzeniem znanym w tej sesji: najpierw pytamy system o zapamiętane radio (getDevices),
   a gdy go nie zna — krótko skanujemy, aż radio się pokaże */
async function makeKnown(dev) {
  try { const l = await Ble.getDevices([dev.id]); if (l && l.length) return; } catch { /* starsza wtyczka / Android */ }
  if (PLATFORM !== 'ios') return;
  await new Promise((res, rej) => {
    let done = false;
    const fin = (ok) => { if (done) return; done = true; Ble.stopLEScan().catch(() => {}); ok ? res() : rej(new Error('nie widzę radia — włącz je i podejdź bliżej')); };
    Ble.requestLEScan({ optionalServices: [NUS] }, (r) => { if (r.device && r.device.deviceId === dev.id) fin(true); }).catch(() => fin(false));
    setTimeout(() => fin(false), 10000);
  });
}

async function openNative(dev) {
  await init();
  await makeKnown(dev);
  for (let attempt = 1; ; attempt++) {
    await Ble.connect(dev.id, onDrop, { timeout: 15000 });
    let mtu = 0;
    try { mtu = await Ble.getMtu(dev.id); } catch { /* iOS */ }
    if (!mtu || mtu >= 100 || attempt >= 3) {
      if (mtu && mtu < 100) log('Mały rozmiar pakietu Bluetooth — długie ramki mogą nie dochodzić');
      break;
    }
    log('Za mały rozmiar pakietu Bluetooth — łączę ponownie');
    try { await Ble.disconnect(dev.id); } catch { /* nic */ }
    await sleep(900);
  }
  try { await Ble.requestConnectionPriority(dev.id, 1); } catch { /* iOS */ }
  const cb = (v) => ble.emit('frame', toU8(v));
  try { await Ble.startNotifications(dev.id, NUS, NUS_TX, cb); }
  catch (e) {
    if (!/timeout/i.test((e && e.message) || '')) throw e;
    log('Parowanie z radiem — ponawiam włączenie powiadomień');
    await sleep(1500);
    await Ble.startNotifications(dev.id, NUS, NUS_TX, cb);
  }
}

async function openWeb(dev) {
  const server = await dev.raw.gatt.connect();
  const svc = await server.getPrimaryService(NUS);
  const rx = await svc.getCharacteristic(NUS_RX), tx = await svc.getCharacteristic(NUS_TX);
  tx.addEventListener('characteristicvaluechanged', (e) => ble.emit('frame', toU8(e.target.value)));
  await tx.startNotifications();
  webChars = { rx, tx };
}

async function open(dev) {
  if (MOCK()) await MOCK().connect(dev, (f) => ble.emit('frame', f), onDrop);
  else if (ble.native) await openNative(dev);
  else await openWeb(dev);
  wq = Promise.resolve();
  setState('on');
}

/* połącz z radiem z listy (aplikacja) albo z okna wyboru (przeglądarka) */
export async function connect(dev, mode = 'radio') {
  userClosed = false;
  ble.mode = mode;
  await stopScan();
  if (!dev && !ble.native && !MOCK()) {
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
  userClosed = true;
  const dev = ble.device;
  setState('off');
  if (MOCK()) { MOCK().disconnect(); return; }
  try {
    if (ble.native && dev) await Ble.disconnect(dev.id);
    else if (dev && dev.raw && dev.raw.gatt.connected) dev.raw.gatt.disconnect();
  } catch { /* już rozłączone */ }
  webChars = null;
}

/* zapis ramki — kolejka, żeby ramki nie wyprzedzały się nawzajem */
export function send(bytes) {
  const job = wq.then(async () => {
    if (ble.state !== 'on') throw new Error('Radio rozłączone');
    if (MOCK()) return MOCK().write(bytes);
    if (ble.native) return Ble.write(ble.device.id, NUS, NUS_RX, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    return webChars.rx.writeValueWithResponse(bytes);
  });
  wq = job.catch(() => {});
  return job;
}
