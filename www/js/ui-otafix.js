/* MeshSpeed — „Bootloader OTAFIX (Bluetooth)” (funkcja testowa): wgranie bootloadera OTAFIX (SoftDevice + bootloader)
 * do płytki nRF52, która JUŻ jest w trybie aktualizacji (polecenie „start ota” albo przyciski). Osobne narzędzie —
 * zarządzanie repeaterem tylko je otwiera z wybraną płytką (odczytaną zdalnie poleceniem „board”).
 * Paczka bootloadera jest inna dla każdej płytki; zła = płytka do programatora SWD. Dlatego: ręczny, świadomy wybór
 * płytki, trzy potwierdzenia, lista urządzeń do wskazania i końcowe pytanie. Po wymianie bootloadera firmware znika —
 * narzędzie proponuje od razu wgranie firmware SF6 (Bluetooth albo, na Androidzie, USB). */
import { loadManifest, loadOtafix, fetchBootloader, fetchFirmware, scanDfu, startDfu, abortDfu, endDfu, keepAwake, dfuAvailable, platform, PRN_NAMES, prnIdx, prnNow, setPrnIdx, speedHtml, linkStart, linkEvent, linkHtml, stallGuard, afterStall, bondError, bondHelp } from './dfu.js';
import { usbAvailable } from './usbserial.js';
import { fwusbPreset } from './ui-fwusb.js';
import { $, esc, nf, logHtml, logAfter } from './util.js';

let go = () => {}, toast = alert, current = () => '';
let O = null, preset = null;
const fresh = () => ({ otx: null, man: null, err: '', id: '', locked: false, ok: [false, false, false], phase: 'prep', mode: 'bl', found: [], pct: 0, speed: 0, note: '', msg: '', slowed: false, blDone: false, fwDone: false, log: [] });
let presetOta = null;
/** id płytki; ota = { mac, name } gdy repeater został właśnie wprowadzony w tryb aktualizacji poleceniem „start ota” */
export function otafixPreset(id, ota = null) { preset = id || ''; presetOta = ota; }
const log = (m) => { O.log.push(`${new Date().toLocaleTimeString('pl-PL')} ${m}`); if (O.log.length > 120) O.log.shift(); };
const boardKey = () => O.otx && O.otx.devices && O.otx.devices[O.id];
const board = () => { const k = boardKey(); return k ? O.otx.boards[k] : null; };
const dev = () => (O.man && (O.man.devices || []).find((d) => String(d.id).toLowerCase() === O.id)) || null;
const devName = (id) => { const d = O.man && (O.man.devices || []).find((x) => String(x.id).toLowerCase() === id); return d ? d.name : id; };
const fwOf = () => { const d = dev(); return d && d.firmware && d.firmware.repeater && d.firmware.repeater.zip ? d.firmware.repeater : null; };
const sdFamily = (v) => (String(v || '').startsWith('7') ? 'v7' : 'v6');

export async function renderOtafix() {
  if (!O || preset !== null) { const p = preset; preset = null; O = fresh(); if (p) { O.id = String(p).toLowerCase(); O.locked = true; } if (presetOta) { O.ota = presetOta; O.ok[1] = true; presetOta = null; } }
  render();
  if (!O.otx) {
    try { [O.otx, O.man] = await Promise.all([loadOtafix(), loadManifest().catch(() => null)]); O.err = ''; if (O.id && !boardKey()) { O.msg = `Dla płytki „${O.id}” nie ma bootloadera OTAFIX.`; O.id = ''; O.locked = false; } }
    catch (e) { O.err = e.message; }
    render();
  }
}
function fail(e) {
  clearInterval(O.tick); if (O.link) O.link.st = 'lost';
  keepAwake(false); endDfu();
  O.bond = O.bondSeen || bondError(e && e.message); O.bondSeen = false;
  O.slowed = false; if (!O.bond && O.sending && prnIdx() > 0) { setPrnIdx(prnIdx() - 1); O.slowed = true; } // zwalniamy tylko po zerwanym wysyłaniu
  O.sending = false;
  O.msg = e.message || String(e); log('BŁĄD: ' + O.msg); O.phase = 'error'; render();
}
/* firmware SF6 tej płytki musi być pod ten sam SoftDevice co bootloader (v6: aplikacja od 0x26000, v7: od 0x27000) */
async function checkSd(b) {
  const fw = fwOf(); if (!fw) return;
  const lib = await import('./nrf-dfu.js'), r = await fetchFirmware(fw);
  const bin = Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0)), app = await lib.readDfuZip(bin.buffer);
  const n = app.dat[8] | (app.dat[9] << 8), sds = []; for (let i = 0; i < n; i++) sds.push(app.dat[10 + 2 * i] | (app.dat[11 + 2 * i] << 8));
  const fam = sds.some((x) => x >= 0xca && x !== 0xfffe) ? 'v7' : 'v6';
  if (fam !== sdFamily(b.sd)) throw new Error(`firmware SF6 tej płytki jest pod SoftDevice ${fam}, a OTAFIX ma ${b.sd} — przerwano, nic nie zostało wgrane`);
  O.fwPkg = r; log(`SoftDevice zgodny (${fam})`);
}
async function scan(mode) {
  O.mode = mode; O.phase = 'scan'; O.found = []; O.msg = ''; O.note = 'szukam urządzeń w trybie aktualizacji…'; render();
  try {
    const list = await scanDfu({ ms: 10000, onSeen: (l) => { O.note = `widzę ${l.length}…`; render(); } });
    if (!list || !list.length) throw new Error(mode === 'bl' ? 'nie widzę żadnej płytki w trybie aktualizacji — wprowadź ją w ten tryb (polecenie „start ota” albo przyciski) i podejdź bliżej' : 'nie widzę płytki w trybie aktualizacji — po wymianie bootloadera powinna zgłosić się sama; kliknij RESET i spróbuj ponownie');
    const mac = O.ota && O.ota.mac ? O.ota.mac.toUpperCase() : '';
    if (mac) list.sort((a, b) => (String(b.id).toUpperCase() === mac) - (String(a.id).toUpperCase() === mac));
    O.found = list; O.phase = 'pick'; render();
  } catch (e) { O.phase = mode === 'bl' && !O.blDone ? 'prep' : 'error'; O.msg = e.message || String(e); if (O.phase === 'prep') toast(O.msg); render(); }
}
async function send(d) {
  const b = board(), bl = O.mode === 'bl';
  if (bl && !confirm(`Wgrać bootloader OTAFIX dla płytki:\n\n${devName(O.id)}\n\ndo urządzenia „${d.name || d.id}”?\n\nBootloader od innej płytki może ją trwale unieruchomić. Firmware zostanie usunięte.`)) return;
  O.phase = 'send'; O.pct = 0; O.msg = ''; O.note = 'pobieram…'; O.link = null; O.unsure = false; keepAwake(true); render();
  clearInterval(O.tick); O.tick = setInterval(() => { if (O.phase === 'send' && O.link) render(); else clearInterval(O.tick); }, 1000);
  try {
    let pkg;
    if (bl) { pkg = await fetchBootloader(b); log(`Bootloader ${O.otx.version} · SoftDevice ${b.sd} · ${nf(pkg.size / 1024, 0)} KB · suma SHA-256 zgodna`); O.note = 'sprawdzam zgodność SoftDevice…'; render(); await checkSd(b); }
    else { const fw = fwOf(); if (!fw) throw new Error('brak firmware SF6 dla tej płytki we flasherze'); pkg = O.fwPkg || await fetchFirmware(fw); }
    const prn = prnNow(); log(`DFU → ${d.name || ''} ${d.id} · ${bl ? 'SoftDevice + bootloader' : 'firmware'} · prędkość: ${PRN_NAMES[prnIdx()]} (PRN ${prn})`);
    O.note = 'łączenie…'; O.sending = true; O.link = linkStart(d.rssi); render();
    let stuck = false;
    await new Promise((resolve, reject) => {
      const guard = stallGuard(() => { stuck = true; reject(new Error('stuck')); }, bl ? 60000 : 0);
      startDfu({ deviceId: d.id, name: d.name, b64: pkg.b64, prn, kind: bl ? 'bootloader' : 'application' }, (ev) => {
        if (ev.state === 'log') { if (bondError(ev.message)) O.bondSeen = true; return log(ev.message); }
        linkEvent(O.link, ev);
        if (ev.state === 'completed' || ev.state === 'aborted' || ev.state === 'error') guard.clear();
        if (ev.state === 'uploading' && ev.percent != null) { guard.tick(ev.percent); O.pct = ev.percent; O.note = `${ev.percent}%${ev.speed ? ` · ${nf(ev.speed / 1024, 1)} KB/s` : ''}`; return render(); }
        if (ev.state === 'completed') return resolve();
        if (ev.state === 'aborted') return reject(new Error('przerwano'));
        if (ev.state === 'error') return reject(new Error(ev.message || 'błąd DFU'));
        O.note = { connecting: 'łączenie…', starting: 'start…', enabling: 'tryb aktualizacji…', validating: 'sprawdzanie…', disconnecting: 'rozłączanie…' }[ev.state] || O.note; render();
      }).catch(reject);
    }).catch(async (e) => {
      if (!stuck) throw e;
      /* 100% wysłane, ale płytka nie potwierdziła końca — sprawdzamy, czy nadal czeka w trybie aktualizacji */
      log('100% wysłane, brak potwierdzenia końca — przerywam sesję i sprawdzam płytkę');
      O.note = 'płytka nie potwierdziła końca — sprawdzam ją przez Bluetooth…'; render();
      const list = await afterStall();
      if (bl) {
        const nowe = list.find((x) => /_OTA\b|OTAFIX/i.test(x.name || '')); // bootloader OTAFIX ogłasza się jako „<płytka>_OTA” (zwykły: „AdaDFU”)
        if (!nowe) throw new Error(list.length ? 'płytka nie potwierdziła końca i nadal widać stary bootloader — wyślij ponownie (to bezpieczne)' : 'płytka nie potwierdziła końca i nie widać jej w trybie aktualizacji — wyłącz i włącz zasilanie płytki, potem „Spróbuj ponownie”');
        log(`nowy bootloader widoczny: ${nowe.name}`);
      } else {
        if (list.some((x) => x.id === d.id || (x.name && x.name === d.name))) throw new Error('płytka nie potwierdziła końca i nadal czeka w trybie aktualizacji — wyślij firmware ponownie');
        O.unsure = true; log('płytka wyszła z trybu aktualizacji — firmware najpewniej wgrane');
      }
    });
    await endDfu(); keepAwake(false); O.sending = false;
    if (bl) { O.blDone = true; log('Bootloader OTAFIX wgrany'); } else { O.fwDone = true; log('Firmware wgrane'); }
    O.phase = 'done'; O.pct = 100; render();
  } catch (e) { fail(e); }
}

function render() {
  if (!O || current() !== 'otafix') return;
  const h = [], b = board(), chk = (i, t) => `<label class="check"><input type="checkbox" data-ox-ok="${i}"${O.ok[i] ? ' checked' : ''}> ${t}</label>`;
  $('oxSub').textContent = O.id && O.otx ? `${devName(O.id)} · ${O.otx.version || ''}` : 'przez Bluetooth · płytka w trybie aktualizacji';
  if (!dfuAvailable()) h.push('<p class="banner">Ta wersja aplikacji nie ma modułu aktualizacji przez Bluetooth (działa w aplikacji na telefonie).</p>');
  if (O.err) h.push(`<p class="banner"><b>Lista bootloaderów niedostępna:</b> ${esc(O.err)}</p><button class="btn" id="oxReload">Spróbuj ponownie</button>`);
  else if (!O.otx) h.push('<p class="muted small">Wczytuję listę bootloaderów…</p>');
  else if (O.phase === 'prep') {
    h.push('<p class="banner bad"><b>Wgranie bootloadera od innej płytki może ją trwale unieruchomić</b> — pomoże wtedy tylko programator SWD. Musisz być pewien, jaka to płytka.</p>');
    if (O.msg) h.push(`<p class="banner">${esc(O.msg)}</p>`);
    if (O.ota) h.push(`<p class="banner ok"><b>${esc(O.ota.name)} jest w trybie aktualizacji</b>${O.ota.mac ? ` · adres ${esc(O.ota.mac)}` : ''}. Teraz przestaje przekazywać pakiety — wgraj bootloader albo zrestartuj repeater.</p>`);
    const ids = Object.keys(O.otx.devices || {}).sort((x, y) => devName(x).localeCompare(devName(y), 'pl'));
    h.push(`<span class="label">PŁYTKA</span><div class="card rows"><div class="r"><span class="k">Płytka${O.locked ? '<small>odczytana zdalnie z repeatera</small>' : ''}</span><select id="oxDev" aria-label="Płytka"><option value="">— wybierz —</option>${ids.map((id) => `<option value="${esc(id)}"${id === O.id ? ' selected' : ''}>${esc(devName(id))}</option>`).join('')}</select></div>`
      + (b ? `<div class="r"><span class="k">Bootloader</span><span class="v mono">${esc(O.otx.version || '')}</span></div><div class="r"><span class="k">SoftDevice</span><span class="v mono">s140 ${esc(b.sd || '')}</span></div>` : '') + '</div>');
    h.push('<p class="muted small" style="margin:0">Nie wiesz, jaka to płytka? Jeśli repeater działa, sprawdź zdalnie: Moje repeatery → repeater → „Aktualizuj firmware” pokazuje wiersz „Płytka” i otwiera to narzędzie z płytką już wybraną.</p>');
    h.push(`<div class="card fu-opts">${chk(0, 'Wiem, jaka to płytka — wybrałem właściwą')}${chk(1, 'Płytka jest w trybie aktualizacji (polecenie <b>start ota</b> albo przyciski) i leży obok telefonu')}${chk(2, 'Mam pod ręką kabel USB na wypadek niepowodzenia')}</div>`);
    h.push(speedHtml('oxSpeed'));
    h.push('<p class="muted small" style="margin:0">Wymiana bootloadera usuwa firmware — zaraz po niej zaproponuję wgranie firmware SF6. Klucz i ustawienia repeatera zostają. Zerwane wysyłanie zostawia stary bootloader: można powtórzyć albo wgrać przez USB.</p>');
    h.push(`<button class="btn primary" id="oxScan"${b && O.ok.every(Boolean) && dfuAvailable() ? '' : ' disabled'}>Szukaj płytki przez Bluetooth</button>`);
  } else {
    if (O.phase === 'scan') h.push(`<div class="card rows"><div class="r"><span class="k"><b style="color:var(--accent);display:inline-block;width:18px">◌</b>Szukanie przez Bluetooth<small>${esc(O.note)}</small></span></div></div>`);
    if (O.phase === 'pick') {
      h.push(`<span class="label">URZĄDZENIA W TRYBIE AKTUALIZACJI</span><div class="card rows">${O.found.map((d, n) => `<button class="row-btn" data-ox-pick="${n}">${esc(d.name || d.id)} <small class="muted">${d.rssi} dBm${O.ota && O.ota.mac && String(d.id).toUpperCase() === O.ota.mac.toUpperCase() ? ` · ${esc(O.ota.name)}` : ''}</small></button>`).join('')}</div>`);
      h.push(`<p class="muted small" style="margin:0">Wskaż urządzenie, do którego wgrać ${O.mode === 'bl' ? `bootloader dla płytki <b>${esc(devName(O.id))}</b>` : 'firmware SF6'}. Najsilniejszy sygnał (liczba najbliższa zeru) to zwykle płytka leżąca obok.</p>`);
      h.push(speedHtml('oxSpeed') + '<button class="btn" id="oxRescan">Szukaj ponownie</button>');
    }
    if (O.phase === 'send') {
      h.push(linkHtml(O.link));
      h.push(`<span class="label">PRZEBIEG</span><div class="card rows"><div class="r"><span class="k"><b style="color:var(--accent);display:inline-block;width:18px">◌</b>${O.mode === 'bl' ? 'Wysyłanie SoftDevice + bootloader' : 'Wysyłanie firmware SF6'}<small>${esc(O.note)}</small></span></div></div><div class="fw-bar" aria-hidden="true"><div style="width:${O.pct}%"></div></div><button class="btn" id="oxAbort">Przerwij</button><p class="banner">Nie zamykaj aplikacji i nie odsuwaj telefonu od płytki do końca.</p>`);
    }
    if (O.phase === 'error') {
      if (O.link) h.push(linkHtml(O.link));
      h.push(`<p class="banner"><b>Nie udało się:</b> ${esc(O.msg)}${O.bond ? `<br>${esc(bondHelp(O.found && O.found[0] && O.found[0].name))}` : ''}${O.slowed ? `<br>Zmniejszyłem prędkość wysyłania na „${PRN_NAMES[prnIdx()]}” — następna próba pójdzie wolniej.` : ''}<br>${O.mode === 'bl' && !O.blDone ? 'Stary bootloader zostaje na miejscu. Wprowadź płytkę ponownie w tryb aktualizacji i spróbuj jeszcze raz albo wgraj przez USB.' : 'Płytka z OTAFIX czeka w trybie aktualizacji — można powtórzyć.'}</p>`);
      h.push(speedHtml('oxSpeed') + `<button class="btn primary" id="${O.mode === 'bl' && !O.blDone ? 'oxRetryBl' : 'oxFw'}">Spróbuj ponownie</button>`);
    }
    if (O.phase === 'done' && !O.fwDone) {
      h.push('<p class="banner ok"><b>Gotowe — bootloader OTAFIX wgrany.</b> Płytka jest teraz bez firmware i czeka w trybie aktualizacji.</p>');
      h.push(fwOf() ? '<button class="btn primary" id="oxFw">Wgraj teraz firmware SF6 przez Bluetooth</button>' : '<p class="banner">We flasherze nie ma paczki firmware SF6 dla tej płytki do wgrania przez Bluetooth.</p>');
      if (usbAvailable() || platform === 'android') h.push('<button class="btn" id="oxUsb">Wgraj firmware przez USB</button>');
    }
    if (O.phase === 'done' && O.fwDone && O.unsure) h.push('<p class="banner">Płytka nie potwierdziła końca wgrywania, ale wyszła z trybu aktualizacji — <b>firmware najpewniej wgrane</b>. Jeśli repeater nie wstanie, zrestartuj go zasilaniem i wgraj firmware jeszcze raz.</p>');
    if (O.phase === 'done' && O.fwDone) h.push('<p class="banner ok"><b>Gotowe — OTAFIX i firmware SF6 wgrane.</b> Repeater uruchomi się sam; klucz i ustawienia zostały. Sprawdź go w „Moje repeatery” (bootloader powinien pokazywać OTAFIX).</p><button class="btn" data-go="back">Zamknij</button>');
    if (O.phase !== 'send' && !O.fwDone) h.push('<button class="btn" id="oxStart">Zacznij od początku</button>');
  }
  if (O.log.length) h.push(logHtml('ox', O.log));
  $('oxBody').innerHTML = h.join('');
  logAfter($('oxBody'));
}

export function initOtafix(o) {
  ({ go, toast, current } = o);
  const body = $('oxBody');
  body.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'oxDev') { O.id = t.value; O.locked = false; O.ok = [false, false, false]; O.msg = ''; return render(); }
    if (t.dataset.oxOk) { O.ok[+t.dataset.oxOk] = t.checked; return render(); }
    if (t.id === 'oxSpeed') { setPrnIdx(+t.value); O.slowed = false; return render(); }
  });
  body.addEventListener('click', (e) => {
    const t = e.target, p = t.closest('[data-ox-pick]');
    if (p) return send(O.found[+p.dataset.oxPick]);
    const id = t.closest('button') && t.closest('button').id;
    if (id === 'oxReload') { O.otx = null; O.err = ''; return renderOtafix(); }
    if (id === 'oxScan' || id === 'oxRetryBl') return scan('bl');
    if (id === 'oxRescan') return scan(O.mode);
    if (id === 'oxFw') return scan('fw');
    if (id === 'oxUsb') { fwusbPreset(O.id); return go('fwusb'); }
    if (id === 'oxAbort' && confirm('Przerwać wysyłanie?')) return abortDfu();
    if (id === 'oxStart') { const keep = O.id; O = { ...fresh(), otx: O.otx, man: O.man, id: keep }; return render(); }
  });
}
