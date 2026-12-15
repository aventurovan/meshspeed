/* MeshSpeed — aktualizacja firmware repeaterów nRF52 przez Bluetooth.
 * Natywnie: wtyczka MeshDfu (plugins/meshspeed-dfu, biblioteki Nordic DFU, legacy DFU bootloadera Adafruit/OTAFIX).
 * Szukanie repeatera w trybie aktualizacji: @capacitor-community/bluetooth-le.
 * Testy: atrapa window.__MS_MOCK_DFU = { scan(cb), start(opts, emit), abort() }. */

const C = window.Capacitor;
const NATIVE = !!(C && C.isNativePlatform && C.isNativePlatform());
const PLATFORM = NATIVE ? C.getPlatform() : 'web';
const Ble = window.capacitorCommunityBluetoothLe && window.capacitorCommunityBluetoothLe.BleClient;
const Native = NATIVE && C.registerPlugin ? C.registerPlugin('MeshDfu') : null;
const MOCK = () => window.__MS_MOCK_DFU;

export const FLASHER = 'https://meshcoresouth.pl/flasher/';
export const dfuAvailable = () => !!(MOCK() || (Native && Ble));
export const platform = PLATFORM;

/* nazwa płytki z komendy „board” → id urządzenia we flasherze (małe litery, jak w manifeście) + nazwa w trybie OTA */
export const BOARDS = {
  'RAK 4631': { ids: ['rak_4631'], ota: 'RAK4631_OTA' },
  'RAK 3401': { ids: ['rak_3401'], ota: 'RAK3401_OTA' },
  'RAK WisMesh Tag': { ids: ['rak_wismesh_tag'], ota: 'WISMESHTAG_OTA' },
  'Seeed Xiao-nrf52': { ids: ['xiao_nrf52'], ota: 'XIAO_NRF52_OTA' },
  'Seeed Tracker T1000-E': { ids: ['t1000e'] },
  'Seeed Wio Tracker L1': { ids: ['wiotrackerl1', 'wiotrackerl1-1w'] },
  'Seeed SenseCap Solar': { ids: ['sensecap_solar'] },
  'Heltec T114': { ids: ['heltec_t114', 'heltec_t114_without_display'] },
  'LilyGo T-Echo': { ids: ['lilygo_t-echo'] },
  'Elecrow ThinkNode-M1': { ids: ['thinknode_m1'] },
  'Elecrow ThinkNode M3': { ids: ['thinknode_m3'] },
  'Elecrow ThinkNode M6': { ids: ['thinknode_m6'] },
  'ProMicro DIY': { ids: ['promicro'] },
};
export const boardInfo = (name) => BOARDS[String(name || '').trim()] || null;

/* ---------- pliki ---------- */
export async function loadManifest() {
  const r = await fetch(FLASHER + 'manifest.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('lista firmware niedostępna (HTTP ' + r.status + ')');
  return r.json();
}

async function sha256Hex(buf) {
  if (!crypto.subtle) throw new Error('nie da się sprawdzić sumy SHA-256 pliku (strona musi działać przez https)'); // bez sprawdzenia nie wgrywamy
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

/* nazwy plików w .zip (katalog centralny) */
function zipNames(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = [];
  let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) return out;
  let p = dv.getUint32(e + 16, true);
  for (let n = dv.getUint16(e + 10, true); n > 0 && p + 46 <= u8.length && dv.getUint32(p, true) === 0x02014b50; n--) {
    const nl = dv.getUint16(p + 28, true);
    out.push(new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)));
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return out;
}

/* pobiera paczkę DFU (.zip) i sprawdza: sumę SHA-256 (gdy jest w manifeście) i że to aplikacja, nie bootloader */
export async function fetchFirmware(fw) {
  const r = await fetch(FLASHER + fw.zip, { cache: 'no-store' });
  if (!r.ok) throw new Error('nie udało się pobrać firmware (HTTP ' + r.status + ')');
  const buf = await r.arrayBuffer();
  if (fw.zip_sha256 && (await sha256Hex(buf)) !== fw.zip_sha256) throw new Error('pobrany plik jest uszkodzony (zła suma SHA-256)');
  const u8 = new Uint8Array(buf), names = zipNames(u8);
  if (!names.length) throw new Error('to nie jest paczka .zip');
  if (!names.includes('manifest.json') || !names.some((n) => n.endsWith('.dat'))) throw new Error('to nie jest paczka DFU nRF52');
  if (names.some((n) => /sd_bl|softdevice|bootloader/i.test(n))) throw new Error('paczka zawiera bootloader — przez Bluetooth wgrywamy tylko firmware');
  return { size: u8.length, b64: toB64(u8), sha: fw.zip_sha256 ? 'OK' : '' };
}

/* ---------- szukanie urządzenia w trybie aktualizacji ----------
   Android: identyfikator = adres MAC (z odpowiedzi „start ota”). iPhone nie zna adresów — szukamy po nazwie. */
export async function scanDfu({ mac, otaName, ms = 20000, onSeen = () => {} } = {}) {
  if (MOCK()) return MOCK().scan({ mac, otaName, ms, onSeen });
  if (!Ble) throw new Error('Bluetooth niedostępny');
  await Ble.initialize({ androidNeverForLocation: false }).catch(() => {});
  const seen = new Map();
  const want = (d) => {
    if (mac && PLATFORM === 'android' && d.id.toUpperCase() === mac.toUpperCase()) return 3;
    if (otaName && d.name === otaName) return 2;
    if (/_OTA$|DFU/i.test(d.name || '')) return 1;
    return 0;
  };
  return new Promise((resolve, reject) => {
    let done = false;
    const fin = (v, err) => {
      if (done) return; done = true; clearTimeout(t);
      Ble.stopLEScan().catch(() => {});
      err ? reject(err) : resolve(v);
    };
    const t = setTimeout(() => {
      const list = [...seen.values()].filter((d) => d.score > 0).sort((a, b) => b.score - a.score || b.rssi - a.rssi);
      fin(list);
    }, ms);
    Ble.requestLEScan({ allowDuplicates: false }, (r) => {
      const d = { id: r.device.deviceId, name: r.localName || r.device.name || '', rssi: r.rssi };
      d.score = want(d);
      if (!d.score) return;
      seen.set(d.id, d);
      onSeen([...seen.values()]);
      if (d.score === 3) fin([d]); // Android: dokładnie ten repeater
    }).catch((e) => fin(null, e));
  });
}

/* paczka bootloadera OTAFIX (SoftDevice + bootloader) z /flasher/otafix.json: suma SHA-256 i zawartość */
export async function loadOtafix() {
  const r = await fetch(FLASHER + 'otafix.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('lista bootloaderów OTAFIX niedostępna (HTTP ' + r.status + ')');
  return r.json();
}
export async function fetchBootloader(b) {
  if (!b || !b.zip) throw new Error('brak paczki bootloadera dla tej płytki');
  const r = await fetch(FLASHER + b.zip, { cache: 'no-store' });
  if (!r.ok) throw new Error('nie udało się pobrać bootloadera (HTTP ' + r.status + ')');
  const buf = await r.arrayBuffer();
  if (!b.zip_sha256) throw new Error('lista OTAFIX nie podaje sumy kontrolnej — przerwano');
  if ((await sha256Hex(buf)) !== b.zip_sha256) throw new Error('plik bootloadera jest uszkodzony (zła suma SHA-256)');
  const u8 = new Uint8Array(buf), names = zipNames(u8);
  if (!names.includes('manifest.json') || !names.some((n) => n.endsWith('.dat'))) throw new Error('to nie jest paczka DFU nRF52');
  return { size: u8.length, b64: toB64(u8), buf };
}

/* ---------- prędkość wysyłania ----------
   Nordic DFU nie ma ustawienia „KB/s”: tempo wyznacza PRN — po ilu pakietach (20 B) telefon czeka na potwierdzenie
   bootloadera. Mniej = wolniej, ale pewniej (bootloader nadąża z zapisem do flash); ważne zwłaszcza na iPhonie. */
const PRN_STEPS = [1, 2, 4, 8, 12, 20, 30];
export const PRN_NAMES = ['najwolniej', 'bardzo ostrożnie', 'ostrożnie', 'spokojnie', 'standardowo', 'szybko', 'najszybciej'];
const prnDefault = () => PRN_STEPS.indexOf(PLATFORM === 'ios' ? 12 : 8);
const lsGet = () => { try { return JSON.parse(localStorage.getItem('ms.dfuSpeed')); } catch { return null; } };
export const prnIdx = () => { const v = lsGet(); return Number.isInteger(v) && v >= 0 && v < PRN_STEPS.length ? v : prnDefault(); };
export const prnNow = () => PRN_STEPS[prnIdx()];
export const setPrnIdx = (i) => { try { localStorage.setItem('ms.dfuSpeed', JSON.stringify(Math.max(0, Math.min(PRN_STEPS.length - 1, i | 0)))); } catch { /* */ } };
const pl = (n) => (n === 1 ? 'pakiet' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'pakiety' : 'pakietów');
export const speedHtml = (id = 'fwSpeed') => { const i = prnIdx(); return `<div class="card fw-speed"><div class="fw-sp-h"><span>Prędkość wysyłania</span><b id="${id}V">${PRN_NAMES[i]}${i === prnDefault() ? ' (domyślnie)' : ''}</b></div><div class="um-rng"><small>wolno, pewnie</small><input class="range" type="range" id="${id}" min="0" max="${PRN_STEPS.length - 1}" step="1" value="${i}" aria-label="Prędkość wysyłania"><small>szybko</small></div><small class="muted" id="${id}N">potwierdzenie co ${PRN_STEPS[i]} ${pl(PRN_STEPS[i])} · zwolnij, gdy wysyłanie się zrywa</small></div>`; };

/* ---------- wgrywanie ---------- */
let sub = null;
/* wgrywanie w toku (i minutę po nim) — w tym czasie Bluetooth jest zajęty, więc nie straszymy „radio nie odpowiada” */
let dfuOn = false, dfuUntil = 0;
/* iOS/Android pamięta parowanie z tą płytką, a bootloader go nie ma („Error 14: Peer removed pairing information”) —
   zmiana prędkości nic nie da, trzeba zapomnieć urządzenie w ustawieniach Bluetooth telefonu */
export const bondError = (m) => /peer removed pairing|pairing information|error 14\b|insufficient (authentication|encryption)|bond/i.test(String(m || ''));
export function bondHelp(name) {
  const n = name ? `„${name.replace(/_OTA$/, '')}”` : 'tej płytki';
  return PLATFORM === 'android'
    ? `Telefon pamięta stare parowanie z ${n}, którego płytka już nie ma. Ustawienia → Bluetooth → sparowane urządzenia → ${n} (albo jego poprzednia nazwa) → Rozłącz parowanie / Zapomnij. Potem „Wznów”.`
    : `iPhone pamięta stare parowanie z ${n}, którego płytka już nie ma. Ustawienia → Bluetooth → ⓘ przy ${n} (albo jego poprzedniej nazwie) → „Zapomnij to urządzenie”. Potem „Wznów”.`;
}
export const dfuBusy = () => dfuOn || Date.now() < dfuUntil;
export async function startDfu({ deviceId, name, b64, prn, kind = 'application', keepBond = false }, onEvent) {
  dfuOn = true;
  if (MOCK()) return MOCK().start({ deviceId, name, b64, prn, kind, keepBond }, onEvent);
  if (!Native) throw new Error('ta wersja aplikacji nie ma modułu aktualizacji');
  if (sub) { try { await sub.remove(); } catch { /* */ } }
  sub = await Native.addListener('dfu', onEvent);
  await Native.start({ deviceId, name, zip: b64, kind, keepBond, prn: prn || (PLATFORM === 'android' ? 8 : 12) });
}
export async function abortDfu() {
  if (MOCK()) return MOCK().abort && MOCK().abort();
  if (Native) try { await Native.abort(); } catch { /* */ }
}
export async function endDfu() { if (dfuOn) { dfuOn = false; dfuUntil = Date.now() + 60000; } if (sub) { try { await sub.remove(); } catch { /* */ } sub = null; } }

/* strażnik końca: po 100% płytka musi potwierdzić zakończenie. Gdy milczy (zgubiona ostatnia odpowiedź, zawieszona
   sesja) — po czasie przerywamy sesję i sprawdzamy przez Bluetooth, czy płytka nadal czeka w trybie aktualizacji */
export function stallGuard(onStall, ms) {
  let t = 0;
  const wait = window.__MS_DFU_STALL || ms || 45000;
  return { tick(pct) { if (pct >= 100 && !t) t = setTimeout(onStall, wait); }, clear() { clearTimeout(t); t = 0; } };
}
export async function afterStall(ms = 10000) {
  await abortDfu(); await endDfu();
  try { return (await scanDfu({ ms: window.__MS_MOCK_DFU ? 300 : ms })) || []; } catch { return []; }
}

/* ekran nie gaśnie w trakcie aktualizacji */
const KA = NATIVE && C.registerPlugin ? C.registerPlugin('KeepAwake') : null;
export const keepAwake = (on) => { if (KA) (on ? KA.keepAwake() : KA.allowSleep()).catch(() => {}); };

/* wskaźnik połączenia Bluetooth z płytką podczas wgrywania (DFU). Stan z biblioteki Nordic DFU; siła sygnału
   to odczyt z wyszukiwania (w trakcie wysyłania systemy nie podają RSSI), a „brak danych” liczony od ostatniego postępu */
const LINK_ST = { connecting: ['Łączenie…', 'mid'], starting: ['Połączono', 'good'], enabling: ['Połączono · tryb aktualizacji', 'good'],
  up: ['Połączono', 'good'], validating: ['Połączono · sprawdzanie', 'good'], disconnecting: ['Rozłączanie (koniec)', 'muted'],
  done: ['Rozłączono — zakończone', 'muted'], lost: ['Połączenie zerwane', 'bad'] };
export function linkStart(rssi) { return { st: 'connecting', rssi: rssi == null ? null : +rssi, t: Date.now(), speed: 0 }; }
export function linkEvent(L, ev) {
  if (!L || !ev) return;
  if (ev.state === 'uploading') { L.st = 'up'; L.t = Date.now(); if (ev.speed) L.speed = ev.speed; return; }
  if (ev.state === 'error' || ev.state === 'aborted') { L.st = 'lost'; return; }
  if (ev.state === 'completed') { L.st = 'done'; return; }
  if (LINK_ST[ev.state]) { L.st = ev.state; L.t = Date.now(); }
}
export function linkHtml(L) {
  if (!L) return '';
  const stall = L.st === 'up' ? Math.floor((Date.now() - L.t) / 1000) : 0;
  let [txt, col] = LINK_ST[L.st] || ['…', 'muted'];
  if (stall >= 5) { txt = `Brak danych od ${stall} s`; col = stall >= 15 ? 'bad' : 'mid'; }
  else if (L.st === 'up' && L.speed) txt += ` · ${(L.speed / 1024).toFixed(1).replace('.', ',')} KB/s`;
  const r = L.rssi, bars = r == null ? 0 : r > -60 ? 4 : r > -70 ? 3 : r > -80 ? 2 : 1;
  const bc = bars >= 3 ? 'var(--good)' : bars === 2 ? 'var(--mid)' : 'var(--bad)';
  const sig = `<span class="bt-bars" aria-hidden="true">${[1, 2, 3, 4].map((i) => `<i style="height:${4 + i * 3}px;background:${i <= bars ? bc : 'rgba(255,255,255,.18)'}"></i>`).join('')}</span>`;
  return `<div class="card bt-link" role="status"><span class="bt-dot ${col}${L.st === 'connecting' || (L.st === 'up' && stall < 5) ? ' pulse' : ''}"></span><span class="bt-t"><b>${txt}</b><small>Bluetooth · ${r == null ? 'sygnał nieznany' : `sygnał przy wyszukiwaniu ${String(r).replace('-', '−')} dBm`}</small></span>${sig}</div>`;
}
