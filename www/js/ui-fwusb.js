/* MeshSpeed — „Wgraj firmware (USB)” (funkcja testowa, tylko Android): firmware SF6 repeatera kablem OTG z telefonu,
 * tak jak flasher na meshcoresouth.pl. Krok 1: wybór płytki i pobranie pliku na telefon (potem działa bez internetu).
 * Krok 2: nRF52 — serial DFU bootloadera Adafruit (nrf-dfu.js), ESP32 — esptool-js; opcjonalne kasowanie pamięci.
 * Płytki bez wgrywania przez port (RP2040, STM32, nRF52 bez paczki .zip): plik do zapisania i instrukcja.
 * Testy: window.__MS_MOCK_USB (atrapa wtyczki), window.__MS_MOCK_ESP (zamiast esptool-js). */
import { FLASHER, loadManifest, keepAwake } from './dfu.js';
import { usbAvailable, usbList, usbWait, UsbPort } from './usbserial.js';
import { $, esc, nf, logHtml, logAfter } from './util.js';
import { saveFile } from './savefile.js';

let go = () => {}, toast = alert, current = () => '';
const PLAT = { esp32: 'ESP32', nrf52: 'nRF52', rp2040: 'RP2040', stm32: 'STM32' };
const ESP_APP = 0x10000, ESP_OTADATA = 0xe000, ESP_OTADATA_SIZE = 0x2000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = (p) => String(p || '').split('/').pop();
const sha256 = async (buf) => { if (!crypto.subtle) throw new Error('nie da się sprawdzić sumy SHA-256 pliku'); return sha256raw(buf); };
const sha256raw = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join('');
const binStr = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; };

/* ---------- pliki firmware w telefonie (IndexedDB) ---------- */
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('meshspeed-fw', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const fwGet = async (key) => { try { const d = await idb(); return await new Promise((res) => { const q = d.transaction('files').objectStore('files').get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch { return null; } };
const fwPut = async (key, val) => { try { const d = await idb(); await new Promise((res) => { const tx = d.transaction('files', 'readwrite'); tx.objectStore('files').put(val, key); tx.oncomplete = tx.onerror = tx.onabort = res; }); } catch { /* bez pamięci: plik zostaje tylko do zamknięcia ekranu */ } };

/* co da się zrobić z płytką: 'nrf' (serial DFU), 'esp' (esptool) albo 'file' (plik do skopiowania) */
function plan(d) {
  const fw = d && d.firmware && d.firmware.repeater; if (!fw) return null;
  if (d.platform === 'esp32' && (fw.update || fw.full)) return { mode: 'esp', fw, files: [fw.update, fw.full].filter(Boolean) };
  if (d.platform === 'nrf52' && fw.zip) return { mode: 'nrf', fw, files: [fw.zip] };
  const f = fw.uf2 || fw.bin || fw.hex; return f ? { mode: 'file', fw, files: [f] } : null;
}

let F = null, preset = null;
const fresh = () => ({ step: 1, man: null, err: '', q: '', dev: null, plan: null, dl: 'none', dlNote: '', blobs: {}, erase: false, inDfu: false, usb: [], phase: 'idle', steps: [], pct: 0, t0: 0, msg: '', log: [], ver: '' });
export function fwusbPreset(id) { preset = id; }
const log = (m) => { F.log.push(`${new Date().toLocaleTimeString('pl-PL')} ${m}`); if (F.log.length > 120) F.log.shift(); };
const STEPS = { nrf: [['dfu', 'Tryb DFU'], ['erase', 'Kasowanie pamięci'], ['send', 'Wysyłanie firmware'], ['verify', 'Restart i sprawdzenie wersji']], esp: [['conn', 'Połączenie z płytką'], ['send', 'Wysyłanie firmware'], ['verify', 'Restart']] };
const step = (k) => F.steps.find((s) => s.k === k);
const setStep = (k, st, note) => { const s = step(k); if (!s) return; s.st = st; if (note !== undefined) s.note = note; render(); };

export async function renderFwUsb() {
  if (!F || preset) { const p = preset; preset = null; F = fresh(); F.want = p; }
  render();
  if (!F.man) {
    try { F.man = await loadManifest(); F.err = ''; } catch (e) { F.err = e.message; }
    if (F.want && F.man) { const d = (F.man.devices || []).find((x) => String(x.id).toLowerCase() === String(F.want).toLowerCase()); if (d) await pick(d); }
    render();
  }
}
async function pick(d) {
  F.dev = d; F.plan = plan(d); F.dl = 'none'; F.dlNote = ''; F.blobs = {}; F.erase = false;
  if (!F.plan) return;
  let all = true; for (const f of F.plan.files) { const c = await fwGet(f); if (c && c.buf) F.blobs[f] = c; else all = false; }
  if (all) { F.dl = 'ok'; F.dlNote = dlNote(true); }
}
const dlNote = (cached) => { const size = Object.values(F.blobs).reduce((t, b) => t + b.buf.byteLength, 0), v = F.dev.firmware.repeater.version || (F.man.roles && F.man.roles.repeater && F.man.roles.repeater.version) || F.man.version || ''; return `${v ? v + ' · ' : ''}${nf(size / 1024, 0)} KB${Object.values(F.blobs).some((b) => b.sha) ? ' · suma SHA-256 zgodna' : ''}${cached ? ' · zapisane w telefonie' : ''}`; };
async function download() {
  F.dl = 'busy'; F.dlNote = 'pobieram…'; render();
  try {
    for (const f of F.plan.files) {
      const r = await fetch(FLASHER + f, { cache: 'no-store' });
      if (!r.ok) throw new Error(`nie udało się pobrać ${base(f)} (HTTP ${r.status})`);
      // suma z manifestu dla każdego pliku: nRF52 .zip, ESP32 .bin (update/full), RP2040 .uf2 — gdy manifest ją podaje
      const key = Object.keys(F.plan.fw).find((k) => F.plan.fw[k] === f && !k.endsWith('_sha256'));
      const buf = await r.arrayBuffer(), want = (key && F.plan.fw[key + '_sha256']) || '';
      if (want && (await sha256(buf)) !== want) throw new Error('pobrany plik jest uszkodzony (zła suma SHA-256)');
      const rec = { buf, sha: !!want, at: Date.now(), name: base(f) };
      F.blobs[f] = rec; await fwPut(f, rec);
    }
    F.dl = 'ok'; F.dlNote = dlNote(false); log(`Pobrano: ${F.plan.files.map(base).join(', ')}`);
  } catch (e) { F.dl = 'err'; F.dlNote = e.message; }
  render();
}
async function saveFw() {
  const f = F.plan.files[0], rec = F.blobs[f]; if (!rec) return;
  try { const r = await saveFile(base(f), rec.buf, 'application/octet-stream'); if (r === 'shared') toast('Wybierz, gdzie zapisać plik'); if (r === 'downloaded') toast('Plik zapisany w pobranych'); }
  catch (e) { toast('Nie udało się zapisać pliku: ' + (e.message || e)); }
}

/* ---------- wgrywanie ---------- */
async function refreshUsb() { try { F.usb = await usbList(); } catch { F.usb = []; } }
function fail(e) {
  keepAwake(false);
  const s = F.steps.find((x) => x.st === 'run'); if (s) { s.st = 'err'; s.note = e.message || String(e); }
  F.msg = e.message || String(e); log('BŁĄD: ' + F.msg); F.phase = 'error'; render();
}
const progress = (f) => { const p = Math.max(0, Math.min(100, Math.round(f * 100))); if (p === F.pct) return; F.pct = p; const el = (Date.now() - F.t0) / 1000, left = p > 3 ? Math.round(el * (100 - p) / p) : 0; step('send').note = `${p}%${left ? ` · zostało ok. ${left} s` : ''}`; render(); };
async function start() {
  await refreshUsb();
  if (!F.usb.length) return toast('Nie widzę płytki — podłącz ją kablem OTG (z transmisją danych)');
  if (F.erase && !confirm('Skasować całą pamięć płytki?\n\nZnikną ustawienia i klucz repeatera — po wgraniu będzie jak nowa.')) return;
  F.phase = 'running'; F.pct = 0; F.msg = ''; F.ver = ''; F.steps = STEPS[F.plan.mode].map(([k, l]) => ({ k, l, st: 'todo', note: '' }));
  keepAwake(true); render();
  try { await (F.plan.mode === 'nrf' ? flashNrf() : flashEsp()); F.phase = 'done'; log('Zakończono.'); } catch (e) { return fail(e); }
  keepAwake(false); render();
}
async function flashNrf() {
  const lib = await import('./nrf-dfu.js'), rec = F.blobs[F.plan.fw.zip];
  const pkg = await lib.readDfuZip(rec.buf.slice(0));
  log(`Firmware: ${nf(pkg.bin.length / 1024, 0)} KB`);
  let dev = F.usb[0];
  setStep('dfu', 'run', F.inDfu ? 'płytka już w trybie DFU' : 'restart do bootloadera…');
  if (!F.inDfu) {
    log(`Przełączam ${F.dev.name} w tryb DFU (1200 bps) · USB ${hex(dev.vid)}:${hex(dev.pid)}`);
    const before = dev.id; await lib.touch1200(new UsbPort(dev)); await sleep(2500);
    const again = await usbWait((d) => d.id !== before, 12000) || await usbWait(() => true, 3000);
    if (!again) throw new Error('płytka nie wróciła po restarcie — kliknij dwa razy RESET i zaznacz „już w trybie DFU”');
    dev = again;
  }
  setStep('dfu', 'ok', `bootloader · USB ${hex(dev.vid)}:${hex(dev.pid)}`);
  if (F.erase) {
    setStep('erase', 'run', 'wgrywam program kasujący…');
    const n = pkg.dat[8] | (pkg.dat[9] << 8), sds = []; for (let i = 0; i < n; i++) sds.push(pkg.dat[10 + 2 * i] | (pkg.dat[11 + 2 * i] << 8));
    const v7 = sds.some((x) => x >= 0xca && x !== 0xfffe); // S140 v7.x: aplikacja od 0x27000, v6.x: od 0x26000
    const r = await fetch(`vendor/nrf52-erase/nrf52-erase-s140${v7 ? 'v7' : 'v6'}.bin`); if (!r.ok) throw new Error('brak programu kasującego w aplikacji');
    const bin = new Uint8Array(await r.arrayBuffer()), crc = lib.crc16(bin), dat = new Uint8Array([...pkg.dat.slice(0, 10 + 2 * n), crc & 0xff, crc >> 8]);
    const before = dev.id; await lib.flashNrfDfu(new UsbPort(dev), { bin, dat }, { log });
    setStep('erase', 'run', 'kasowanie całej pamięci… (ok. 30 s, nie odłączaj)');
    // program kasujący nie zgłasza się na USB: płytka znika i wraca w trybie DFU jako nowe urządzenie
    let gone = false; for (let t = 0; t < 30 && !gone; t++) { await sleep(500); gone = !(await usbList()).some((d) => d.id === before); }
    let back = null; if (gone) back = await usbWait(() => true, 120000); else { await sleep(40000); back = (await usbList())[0] || null; }
    if (!back) throw new Error('płytka nie wróciła po kasowaniu — kliknij dwa razy RESET i wgraj ponownie z „już w trybie DFU”');
    await sleep(1500); dev = (await usbList())[0] || back; F.erase = false; // pamięć już czysta — ponowienie tylko wgrywa
    setStep('erase', 'ok', 'pamięć skasowana'); log('Pamięć skasowana, płytka w trybie DFU');
  } else setStep('erase', 'ok', 'pominięte');
  setStep('send', 'run', '0%'); F.t0 = Date.now();
  await lib.flashNrfDfu(new UsbPort(dev), pkg, { onProgress: progress, log });
  F.pct = 100; setStep('send', 'ok', `${nf(pkg.bin.length / 1024, 0)} KB`);
  setStep('verify', 'run', 'czekam na restart…');
  F.ver = await readVersion(dev.id);
  setStep('verify', 'ok', F.ver || 'płytka zrestartowana (wersji nie udało się odczytać przez USB)');
}
const hex = (n) => (n | 0).toString(16).toUpperCase().padStart(4, '0');
/* po restarcie: polecenie „ver” w konsoli szeregowej repeatera */
async function readVersion(oldId) {
  try {
    await sleep(2500);
    const dev = await usbWait((d) => d.id !== oldId, 12000) || (await usbList())[0]; if (!dev) return '';
    const port = new UsbPort(dev); await port.open({ baudRate: 115200 });
    const rd = port.readable.getReader(), wr = port.writable.getWriter(); let txt = '';
    const loop = (async () => { try { for (;;) { const { value, done } = await rd.read(); if (done) break; txt += new TextDecoder().decode(value); } } catch { /* */ } })();
    await sleep(600); await wr.write(new TextEncoder().encode('ver\r'));
    await sleep(1500);
    try { await rd.cancel(); } catch { /* */ } try { rd.releaseLock(); wr.releaseLock(); } catch { /* */ } await loop; await port.close();
    const m = txt.match(/v\d+\.\d+[^\r\n]*/); log('ver → ' + (m ? m[0] : '(brak odpowiedzi)'));
    return m ? m[0].trim() : '';
  } catch (e) { log('Odczyt wersji: ' + (e.message || e)); return ''; }
}
async function flashEsp() {
  const fw = F.plan.fw, full = F.erase && !!fw.full, rec = F.blobs[full ? fw.full : fw.update];
  if (!rec) throw new Error('brak pobranego pliku — wróć do kroku 1');
  const files = [{ data: binStr(new Uint8Array(rec.buf)), address: full ? 0 : ESP_APP }];
  // po aktualizacji przez WiFi aplikacja może działać z drugiej partycji — czyścimy otadata, żeby ruszyła wgrana wersja
  if (!full && fw.reset_ota) files.unshift({ data: String.fromCharCode(0xff).repeat(ESP_OTADATA_SIZE), address: ESP_OTADATA });
  setStep('conn', 'run', 'łączenie…'); F.t0 = Date.now();
  const onProg = (w, t) => { if (step('send').st !== 'run') { setStep('conn', 'ok'); setStep('send', 'run', '0%'); F.t0 = Date.now(); } progress(w / t); };
  if (window.__MS_MOCK_ESP) await window.__MS_MOCK_ESP({ files, full }, onProg, log);
  else {
    const { ESPLoader, Transport } = await import('../vendor/esptool-js/bundle.js');
    const port = new UsbPort(F.usb[0]); let transport;
    try {
      transport = new Transport(port, true);
      const loader = new ESPLoader({ transport, baudrate: 460800, romBaudrate: 115200, terminal: { clean() {}, writeLine: (l) => log(l), write: (l) => log(l) } });
      const chip = await loader.main(); log('Wykryto: ' + chip); setStep('conn', 'ok', chip); setStep('send', 'run', full ? 'kasowanie…' : '0%'); F.t0 = Date.now();
      await loader.writeFlash({ fileArray: files, flashSize: 'keep', flashMode: 'keep', flashFreq: 'keep', eraseAll: full, compress: true, reportProgress: (_i, w, t) => onProg(w, t) });
      await loader.after();
    } finally { try { if (transport) await transport.disconnect(); else await port.close(); } catch { /* */ } }
  }
  F.pct = 100; setStep('conn', 'ok'); setStep('send', 'ok', `${nf(rec.buf.byteLength / 1024, 0)} KB${full ? ' · pamięć skasowana' : ''}`); setStep('verify', 'ok', 'płytka zrestartowana');
}

/* ---------- widok ---------- */
const ICON = { todo: '○', run: '◌', ok: '✓', err: '✕' }, COL = { todo: 'var(--muted)', run: 'var(--accent)', ok: 'var(--good)', err: 'var(--bad)' };
const stepsHtml = () => `<div class="card rows">${F.steps.map((s) => `<div class="r"><span class="k"><b style="color:${COL[s.st]};display:inline-block;width:18px">${ICON[s.st]}</b>${esc(s.l)}${s.note ? `<small>${esc(s.note)}</small>` : ''}</span></div>`).join('')}</div>`;
function render() {
  if (!F || current() !== 'fwusb') return;
  const h = [], d = F.dev, p = F.plan;
  $('fuSub').textContent = F.step === 1 ? 'krok 1 z 2 · wybierz płytkę i pobierz' : `krok 2 z 2 · ${d.name}`;
  if (!usbAvailable()) h.push('<p class="banner">Wgrywanie przez USB działa tylko w aplikacji na Androidzie (telefon z gniazdem USB-C i kablem OTG). Pobranie pliku na telefon działa wszędzie.</p>');
  if (F.step === 1) {
    if (F.err) h.push(`<p class="banner"><b>Lista firmware niedostępna:</b> ${esc(F.err)}</p><button class="btn" id="fuReload">Spróbuj ponownie</button>`);
    else if (!F.man) h.push('<p class="muted small">Wczytuję listę płytek…</p>');
    else {
      const q = F.q.trim().toLowerCase(), list = (F.man.devices || []).filter((x) => plan(x) && (!q || String(x.name).toLowerCase().includes(q) || String(x.id).includes(q)));
      h.push(`<input class="search" type="search" id="fuQ" placeholder="Szukaj płytki" value="${esc(F.q)}" autocomplete="off" aria-label="Szukaj płytki">`);
      h.push(`<div class="card fu-list" id="fuList">${list.map((x) => `<button class="fu-b${d && d.id === x.id ? ' on' : ''}" data-fu-dev="${esc(x.id)}"><span>${esc(x.name)}</span><em>${PLAT[x.platform] || esc(x.platform || '')}</em></button>`).join('') || '<p class="empty">Brak płytki o takiej nazwie</p>'}</div>`);
      if (d && p) {
        const v = p.fw.version || (F.man.roles && F.man.roles.repeater && F.man.roles.repeater.version) || F.man.version || '—';
        h.push(`<span class="label">FIRMWARE</span><div class="card rows"><div class="r"><span class="k">Płytka</span><span class="v">${esc(d.name)}</span></div><div class="r"><span class="k">Rola</span><span class="v">Repeater</span></div><div class="r"><span class="k">Wersja</span><span class="v mono">${esc(v)}</span></div><div class="r"><span class="k">Plik</span><span class="v mono">${esc(p.files.map(base).join(', '))}</span></div></div>`);
        if (F.dl === 'ok') h.push(`<div class="card rows"><div class="r"><span class="k"><b style="color:var(--good);display:inline-block;width:18px">✓</b>Pobrane na telefon<small>${esc(F.dlNote)}</small></span></div></div>`);
        else if (F.dl === 'err') h.push(`<p class="banner"><b>Nie udało się pobrać:</b> ${esc(F.dlNote)}</p>`);
        h.push(`<button class="btn${F.dl === 'ok' ? '' : ' primary'}" id="fuDl"${F.dl === 'busy' ? ' disabled' : ''}>${F.dl === 'busy' ? 'Pobieram…' : F.dl === 'ok' ? 'Pobierz ponownie' : 'Pobierz na telefon'}</button>`);
        if (F.dl === 'ok') h.push(p.mode === 'file' ? '<button class="btn primary" id="fuNext">Dalej — zapisz plik</button>' : `<button class="btn primary" id="fuNext"${usbAvailable() ? '' : ' disabled'}>Dalej — podłącz płytkę</button>`);
        h.push('<p class="muted small" style="margin:0">Po pobraniu internet nie jest potrzebny — plik zostaje w telefonie do wgrania w terenie.</p>');
      } else h.push('<p class="muted small" style="margin:0">Lista wszystkich płytek z flashera meshcoresouth.pl, dla których jest firmware repeatera SF6.</p>');
    }
  } else if (p.mode === 'file') {
    const f = base(p.files[0]), rp = d.platform === 'rp2040';
    h.push(`<p class="banner">Tej płytki nie wgrywa się przez port szeregowy — firmware kopiuje się jako plik <b>${esc(f.split('.').pop())}</b>${/\.uf2$/.test(f) ? ' na dysk bootloadera' : ''}.</p>`);
    h.push(`<div class="card rows"><div class="r"><span class="k"><b style="color:var(--good);display:inline-block;width:18px">✓</b>Plik w telefonie<small>${esc(f)}</small></span></div></div><button class="btn primary" id="fuSave">Zapisz plik w telefonie</button>`);
    if (/\.uf2$/.test(f)) h.push(`<span class="label">CO DALEJ</span><div class="card rows"><div class="r"><span class="k">1. ${rp ? 'Przytrzymaj BOOTSEL i podłącz płytkę do telefonu' : 'Podłącz płytkę i kliknij szybko dwa razy RESET'}</span></div><div class="r"><span class="k">2. W aplikacji Pliki pojawi się dysk ${rp ? 'RPI-RP2' : 'bootloadera (np. RAK4631, T114BOOT)'}</span></div><div class="r"><span class="k">3. Skopiuj na niego zapisany plik .uf2<small>płytka sama się zrestartuje</small></span></div></div>`);
    else h.push('<p class="muted small" style="margin:0">Ten plik wgrywa się programatorem albo narzędziem producenta płytki.</p>');
    h.push('<button class="btn" id="fuBack">Wróć do wyboru płytki</button>');
  } else {
    const u = F.usb[0], busy = F.phase === 'running';
    h.push(`<div class="card rows"><div class="r"><span class="k"><b style="color:${u ? 'var(--good)' : 'var(--bad)'};display:inline-block;width:18px">${u ? '✓' : '✕'}</b>${u ? 'Płytka podłączona' : 'Nie widzę płytki'}<small>${u ? `${esc(u.name || 'urządzenie USB')} · USB ${hex(u.vid)}:${hex(u.pid)}${F.usb.length > 1 ? ` · i ${F.usb.length - 1} więcej — zostaw podłączoną tylko jedną` : ''}` : 'podłącz ją kablem OTG z transmisją danych'}</small></span>${busy ? '' : '<button class="btn" id="fuScan" style="flex:none">Odśwież</button>'}</div></div>`);
    if (!busy && F.phase !== 'done') {
      const canErase = p.mode === 'nrf' || !!p.fw.full;
      h.push(`<div class="card fu-opts"><label class="check"><input type="checkbox" id="fuErase"${F.erase ? ' checked' : ''}${canErase ? '' : ' disabled'}> Skasuj całą pamięć przed wgraniem<small>${canErase ? 'usuwa ustawienia i klucz repeatera — jak nowa płytka' : 'dla tej płytki brak pełnego obrazu — kasowanie niedostępne'}</small></label>${p.mode === 'nrf' ? `<label class="check"><input type="checkbox" id="fuInDfu"${F.inDfu ? ' checked' : ''}> Płytka jest już w trybie DFU<small>po szybkim dwukrotnym kliknięciu RESET</small></label>` : ''}</div>`);
      h.push(`<button class="btn primary" id="fuStart"${u ? '' : ' disabled'}>${F.phase === 'error' ? 'Spróbuj ponownie' : 'Wgraj przez USB'}</button>`);
    }
    if (F.steps.length) { h.push('<span class="label">PRZEBIEG</span>' + stepsHtml()); if (busy || F.pct) h.push(`<div class="fw-bar" aria-hidden="true"><div style="width:${F.pct}%"></div></div>`); }
    if (F.phase === 'error') h.push(`<p class="banner"><b>Nie udało się:</b> ${esc(F.msg)}<br>${p.mode === 'nrf' ? 'Kliknij szybko dwa razy RESET na płytce, zaznacz „już w trybie DFU” i spróbuj ponownie.' : 'Przytrzymaj BOOT, naciśnij i puść RESET, puść BOOT — i spróbuj ponownie. Sprawdź też kabel.'}</p>`);
    if (F.phase === 'done') h.push(`<p class="banner ok"><b>Gotowe — firmware wgrane.</b>${F.ver ? ` Płytka zgłasza: ${esc(F.ver)}.` : ''} Możesz odłączyć kabel.</p><button class="btn" id="fuAgain">Wgraj na kolejną płytkę</button>`);
    if (busy) h.push('<p class="banner">Nie odłączaj kabla i nie zamykaj aplikacji do końca.</p>');
    else h.push('<button class="btn" id="fuBack">Wróć do wyboru płytki</button>');
    if (p.mode === 'esp') h.push('<p class="muted small" style="margin:0">ESP32: gdy połączenie się nie uda — przytrzymaj BOOT, naciśnij RESET, puść BOOT. Bez kasowania ustawienia repeatera zostają.</p>');
    else h.push('<p class="muted small" style="margin:0">Telefon zapyta o zgodę na dostęp do urządzenia USB — dwa razy, bo po restarcie w tryb DFU płytka zgłasza się jako nowe urządzenie. Bez kasowania ustawienia i klucz repeatera zostają.</p>');
  }
  if (F.log.length) h.push(logHtml('fu', F.log));
  const q = document.activeElement && document.activeElement.id === 'fuQ', pos = q ? document.activeElement.selectionStart : 0, sc = $('fuList') ? $('fuList').scrollTop : 0;
  $('fuBody').innerHTML = h.join('');
  logAfter($('fuBody'));
  if ($('fuList')) $('fuList').scrollTop = sc;
  if (q && $('fuQ')) { $('fuQ').focus(); try { $('fuQ').setSelectionRange(pos, pos); } catch { /* */ } }
}

export function initFwUsb(o) {
  ({ go, toast, current } = o);
  const body = $('fuBody');
  body.addEventListener('input', (e) => { if (e.target.id === 'fuQ') { F.q = e.target.value; render(); } });
  body.addEventListener('change', (e) => { if (e.target.id === 'fuErase') F.erase = e.target.checked; if (e.target.id === 'fuInDfu') F.inDfu = e.target.checked; });
  body.addEventListener('click', async (e) => {
    const t = e.target, b = t.closest('[data-fu-dev]');
    if (b) { const d = F.man.devices.find((x) => String(x.id) === b.dataset.fuDev); if (d) { await pick(d); render(); } return; }
    const id = t.closest('button') && t.closest('button').id;
    if (id === 'fuReload') { F.man = null; F.err = ''; return renderFwUsb(); }
    if (id === 'fuDl') return download();
    if (id === 'fuNext') { F.step = 2; F.phase = 'idle'; F.steps = []; F.pct = 0; await refreshUsb(); return render(); }
    if (id === 'fuBack') { F.step = 1; return render(); }
    if (id === 'fuSave') return saveFw();
    if (id === 'fuScan') { await refreshUsb(); return render(); }
    if (id === 'fuStart') return start();
    if (id === 'fuAgain') { F.phase = 'idle'; F.steps = []; F.pct = 0; await refreshUsb(); return render(); }
  });
}
