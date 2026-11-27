/* MeshSpeed — ekran „Aktualizacja firmware” repeatera (nRF52 z bootloaderem OTAFIX, przez Bluetooth).
 * Przebieg: sprawdzenie (ver, board, bootloader.ver, bateria, plik w manifeście flashera) → kopia ustawień →
 * pobranie pliku → „start ota” przez sieć → szukanie repeatera przez Bluetooth → wysyłanie (Nordic DFU) →
 * restart, ponowne logowanie i sprawdzenie wersji. Bez OTAFIX aktualizacja jest zablokowana (decyzja: tylko USB). */
import { R } from './radio.js';
import { sess, cliAsk, cli, login, status, savedPassword } from './repeater.js';
import { nodeCode } from './protocol.js';
import { $, esc, nf, logHtml, logAfter, store, plural } from './util.js';
import { FLASHER, boardInfo, dfuAvailable, loadManifest, fetchFirmware, scanDfu, startDfu, abortDfu, endDfu, keepAwake, platform, PRN_NAMES, prnIdx, prnNow, setPrnIdx, speedHtml, stallGuard, afterStall, bondError, bondHelp } from './dfu.js';
import { otafixPreset } from './ui-otafix.js';

let go = () => {}, toast = alert, current = () => '';
export function initRptFw(o) { ({ go, toast, current } = o); }

export const testFeatures = () => store.get('testFeatures', false);

const MIN_MV = 3600, LOW_MV = 3800;
const STEPS = [
  ['backup', 'Kopia ustawień repeatera'],
  ['get', 'Pobranie firmware'],
  ['ota', 'Repeater w tryb aktualizacji'],
  ['scan', 'Szukanie repeatera przez Bluetooth'],
  ['send', 'Wysyłanie firmware'],
  ['verify', 'Restart i sprawdzenie wersji'],
];
const BACKUP_KEYS = ['name', 'radio', 'tx', 'af', 'repeat', 'flood.max', 'lat', 'lon', 'advert.interval', 'flood.advert.interval'];

let F = null; // stan ekranu
const reset = (pk) => ({ pk, phase: 'check', info: {}, checks: [], man: null, ids: [], devId: '', role: 'repeater', fw: null,
  steps: STEPS.map(([k, l]) => ({ k, l, st: 'todo', note: '' })), pct: 0, speed: 0, err: '', found: null, ok1: false, ok2: false,
  target: null, pkg: null, mac: '', log: [] });

export async function openRptFw(pk) {
  F = reset(pk);
  go('rptfw');
  render();
  await check();
}

const step = (k) => F.steps.find((s) => s.k === k);
function setStep(k, st, note = '') { const s = step(k); s.st = st; if (note !== undefined) s.note = note; render(); }
const log = (m) => { F.log.push(`${new Date().toLocaleTimeString('pl-PL')} ${m}`); if (F.log.length > 80) F.log.shift(); };
const clean = (t) => String(t || '').replace(/^\s*>\s*/, '').trim();

/* ---------- sprawdzenie ---------- */
async function check() {
  const pk = F.pk, s = sess(pk), c = [];
  F.phase = 'check'; render();
  const add = (ok, label, note = '', warn = false) => c.push({ ok, label, note, warn });
  if (!s.loggedIn || !s.admin) { add(false, 'Zalogowano jako administrator', 'zaloguj się hasłem admina na ekranie repeatera'); return done(c); }
  add(true, 'Zalogowano jako administrator');
  try {
    F.info.ver = clean(await cliAsk(pk, 'ver'));
    F.info.board = clean(await cliAsk(pk, 'board'));
    F.info.bl = clean(await cliAsk(pk, 'get bootloader.ver'));
  } catch (e) { add(false, 'Odczyt danych repeatera', e.message); return done(c); }
  log(`ver: ${F.info.ver} · board: ${F.info.board} · bootloader: ${F.info.bl}`);
  const bi = boardInfo(F.info.board);
  if (/unsupported|error/i.test(F.info.bl) || !bi) {
    add(false, 'Płytka nRF52 obsługiwana przez aktualizację Bluetooth', bi ? 'płytka bez bootloadera nRF52' : `„${F.info.board || '?'}” — przez Bluetooth aktualizujemy tylko płytki nRF52 z listy; ESP32 przez WiFi albo kabel`);
    return done(c);
  }
  F.otaName = bi.ota || '';
  add(true, 'Płytka nRF52 obsługiwana', F.info.board);
  const otafix = /OTAFIX/i.test(F.info.bl);
  add(otafix, 'Bootloader OTAFIX', otafix ? F.info.bl : `${F.info.bl || 'nieznany'} — wgraj OTAFIX przez kabel (flasher na meshcoresouth.pl, sekcja „Bootloader OTAFIX”)`);
  try { F.man = await loadManifest(); } catch (e) { add(false, 'Lista firmware z meshcoresouth.pl', e.message); return done(c); }
  F.ids = bi.ids.filter((id) => F.man.devices.some((d) => d.id === id && d.platform === 'nrf52'));
  if (!F.devId || !F.ids.includes(F.devId)) F.devId = F.ids[0] || '';
  pickFw();
  add(!!F.fw, 'Firmware SF6 dla tej płytki', F.fw ? `${F.target || ''}` : 'brak pliku w manifeście flashera');
  if (!s.status || Date.now() - (s.statusAt || 0) > 5 * 60e3) { try { await status(pk); } catch { /* bez statusu */ } }
  const mv = s.status && s.status.mv;
  if (!mv) add(false, 'Bateria repeatera', 'nie udało się odczytać napięcia — odśwież status');
  else add(mv >= MIN_MV, 'Bateria repeatera', `${nf(mv / 1000, 2)} V${mv < MIN_MV ? ' — za mało (min. 3,60 V)' : mv < LOW_MV ? ' — niska, lepiej poczekać na słońce' : ''}`, mv >= MIN_MV && mv < LOW_MV);
  add(dfuAvailable(), 'Moduł aktualizacji w aplikacji', dfuAvailable() ? ({ ios: 'iPhone', android: 'Android' }[platform] || 'tryb testowy') : 'ta wersja aplikacji go nie ma (tylko Android/iPhone)');
  done(c);
}
function done(c) {
  F.checks = c;
  F.phase = c.every((x) => x.ok) ? 'ready' : 'blocked';
  render();
}
function pickFw() {
  const d = F.man && F.man.devices.find((x) => x.id === F.devId);
  const roles = d ? Object.keys(d.firmware).filter((r) => /^repeater/.test(r) && d.firmware[r].zip) : [];
  if (!roles.includes(F.role)) F.role = roles.includes('repeater') ? 'repeater' : roles[0] || 'repeater';
  F.roles = roles;
  F.fw = d && d.firmware[F.role] && d.firmware[F.role].zip ? d.firmware[F.role] : null;
  F.target = F.fw && F.man.roles && F.man.roles[F.role] ? F.man.roles[F.role].version : null;
}

/* ---------- przebieg ---------- */
async function run() {
  if (F.phase !== 'ready' || !F.ok1 || !F.ok2) return;
  F.phase = 'running'; F.err = ''; keepAwake(true); render();
  const pk = F.pk;
  try {
    setStep('backup', 'run');
    const items = {};
    for (const k of BACKUP_KEYS) {
      try { const v = clean(await cliAsk(pk, 'get ' + k, 12000)); if (v && !/^(\?\?|err|error|unknown)/i.test(v)) items[k] = v; } catch { /* starszy firmware */ }
    }
    const all = store.get('rptBackup', {}); all[pk] = { at: Date.now(), ver: F.info.ver, items }; store.set('rptBackup', all);
    setStep('backup', 'ok', (() => { const n = Object.keys(items).length; return `${n} ${plural(n, 'ustawienie zapisane', 'ustawienia zapisane', 'ustawień zapisanych')} w telefonie`; })());

    setStep('get', 'run');
    F.pkg = await fetchFirmware(F.fw);
    setStep('get', 'ok', `${F.target || ''} · ${nf(F.pkg.size / 1024, 0)} KB${F.pkg.sha ? ' · suma OK' : ''}`);

    setStep('ota', 'run');
    const r = clean(await cliAsk(pk, 'start ota', 25000));
    if (!/^OK/i.test(r)) throw new Error('repeater nie wszedł w tryb aktualizacji: ' + (r || 'brak odpowiedzi'));
    F.mac = (/mac:\s*([0-9A-F:]{17})/i.exec(r) || [])[1] || '';
    setStep('ota', 'ok', F.mac ? `adres ${F.mac}` : 'OK');
    await sendTo(null);
  } catch (e) { fail(e); }
}

async function sendTo(dev) {
  try {
    if (!dev) {
      setStep('scan', 'run', 'stań blisko repeatera');
      const list = await scanDfu({ mac: F.mac, otaName: F.otaName, ms: 25000, onSeen: (l) => { step('scan').note = `widzę ${l.length}…`; render(); } });
      if (!list || !list.length) throw new Error('nie widzę repeatera przez Bluetooth — podejdź bliżej i użyj „Wznów”');
      dev = list[0];
    }
    setStep('scan', 'ok', `${dev.name || dev.id}${dev.rssi ? ` · ${dev.rssi} dBm` : ''}`);
    setStep('send', 'run', 'łączenie…');
    const prn = prnNow(); F.sending = true; F.bondSeen = '';
    log(`DFU → ${dev.name || ''} ${dev.id} · prędkość: ${PRN_NAMES[prnIdx()]} (PRN ${prn})`);
    let stuck = false;
    await new Promise((resolve, reject) => {
      const guard = stallGuard(() => { stuck = true; reject(new Error('stuck')); });
      startDfu({ deviceId: dev.id, name: dev.name, b64: F.pkg.b64, prn }, (ev) => {
        if (ev.state === 'log') { log(ev.message); if (bondError(ev.message)) F.bondSeen = dev.name || ' '; return; }
        if (ev.state === 'completed' || ev.state === 'aborted' || ev.state === 'error') guard.clear();
        if (ev.state === 'uploading' && ev.percent != null) {
          guard.tick(ev.percent);
          F.pct = ev.percent; F.speed = ev.speed || 0;
          const left = F.speed > 0 ? Math.round((F.pkg.size * (100 - F.pct) / 100) / F.speed) : null;
          step('send').note = `${F.pct}%${F.speed ? ` · ${nf(F.speed / 1024, 1)} KB/s` : ''}${left != null ? ` · zostało ok. ${left < 60 ? left + ' s' : Math.ceil(left / 60) + ' min'}` : ''}`;
          render(); return;
        }
        const names = { connecting: 'łączenie…', starting: 'start…', enabling: 'przełączanie w bootloader…', validating: 'sprawdzanie…', disconnecting: 'kończenie…' };
        if (names[ev.state]) { step('send').note = names[ev.state]; log(ev.state); render(); }
        if (ev.state === 'completed') resolve();
        if (ev.state === 'aborted') reject(new Error('przerwano wysyłanie'));
        if (ev.state === 'error') reject(new Error(ev.message || 'błąd wysyłania'));
      }).catch(reject);
    }).catch(async (e) => {
      if (!stuck) throw e;
      /* 100% wysłane, brak potwierdzenia końca: jeśli repeater nadal czeka w trybie aktualizacji — „Wznów”,
         a jeśli z niego wyszedł — idziemy dalej, sprawdzenie wersji po restarcie powie, czy się udało */
      log('100% wysłane, brak potwierdzenia końca — przerywam sesję i sprawdzam repeater');
      step('send').note = 'brak potwierdzenia końca — sprawdzam repeater…'; render();
      const list = await afterStall();
      if (list.some((x) => x.id === dev.id || (x.name && x.name === dev.name))) throw new Error('repeater nie potwierdził końca i nadal czeka w trybie aktualizacji — użyj „Wznów”');
      log('repeater wyszedł z trybu aktualizacji — sprawdzam wersję');
    });
    await endDfu();
    F.pct = 100;
    setStep('send', 'ok', `100%${F.speed ? ` · ${nf(F.speed / 1024, 1)} KB/s` : ''}`);
    await verify();
  } catch (e) { await endDfu(); fail(e); }
}

async function verify() {
  const pk = F.pk;
  setStep('verify', 'run', 'repeater się uruchamia…');
  await new Promise((r) => setTimeout(r, window.__MS_MOCK_DFU ? 50 : 15000));
  const pw = (await savedPassword(pk)) || '';
  let ver = '';
  for (let i = 0; i < 4 && !ver; i++) {
    try {
      step('verify').note = `logowanie (${i + 1}/4)…`; render();
      await login(pk, pw, true);
      ver = clean(await cliAsk(pk, 'ver'));
    } catch { await new Promise((r) => setTimeout(r, window.__MS_MOCK_DFU ? 50 : 15000)); }
  }
  keepAwake(false);
  if (!ver) { setStep('verify', 'err', 'repeater jeszcze nie odpowiada przez sieć — sprawdź za kilka minut'); F.phase = 'done'; render(); return; }
  const base = (F.target || '').replace(/-sf6$/, '');
  const ok = !base || ver.includes(base);
  F.info.ver = ver;
  sess(pk).ver = ver;
  setStep('verify', ok ? 'ok' : 'err', ver + (ok ? '' : ` — oczekiwano ${F.target}`));
  F.phase = 'done'; render();
  toast(ok ? 'Repeater zaktualizowany' : 'Repeater działa, ale wersja się nie zgadza');
}

function fail(e) {
  keepAwake(false);
  const s = F.steps.find((x) => x.st === 'run');
  // zerwane wysyłanie → następna próba o stopień wolniej (bootloader mógł nie nadążyć z zapisem)
  F.bond = F.bondSeen || (bondError(e && e.message) ? F.otaName || ' ' : '');
  F.slowed = false; if (!F.bond && s && s.k === 'send' && F.sending && prnIdx() > 0) { setPrnIdx(prnIdx() - 1); F.slowed = true; }
  F.sending = false;
  if (s) { s.st = 'err'; s.note = e.message || String(e); }
  F.err = e.message || String(e);
  log('BŁĄD: ' + F.err);
  F.phase = 'error'; render();
}

/* „Wznów”: repeater czeka w trybie aktualizacji (OTAFIX wraca do niego sam po nieudanej próbie) — szukamy i wysyłamy */
async function resume() {
  F.phase = 'running'; F.err = ''; keepAwake(true);
  for (const k of ['scan', 'send', 'verify']) Object.assign(step(k), { st: 'todo', note: '' });
  render();
  try {
    if (!F.pkg) { setStep('get', 'run'); F.pkg = await fetchFirmware(F.fw); setStep('get', 'ok', `${nf(F.pkg.size / 1024, 0)} KB`); }
    setStep('scan', 'run', 'szukam urządzeń w trybie aktualizacji…');
    F.found = await scanDfu({ mac: F.mac, otaName: F.otaName, ms: 15000, onSeen: (l) => { step('scan').note = `widzę ${l.length}…`; render(); } });
    if (!F.found || !F.found.length) throw new Error('nie widzę żadnego urządzenia w trybie aktualizacji — podejdź bliżej');
    if (F.found.length === 1) return sendTo(F.found[0]);
    setStep('scan', 'run', 'wybierz urządzenie z listy'); F.phase = 'pick'; keepAwake(false); render();
  } catch (e) { fail(e); }
}

/* ---------- widok ---------- */
const ICON = { todo: '○', run: '◌', ok: '✓', err: '✕' };
const COL = { todo: 'var(--muted)', run: 'var(--accent)', ok: 'var(--good)', err: 'var(--bad)' };
function render() {
  if (!F || current() !== 'rptfw') return;
  const c = R.contacts.get(F.pk), name = c ? c.name : nodeCode(F.pk, 2);
  $('fwTitle').textContent = name;
  const i = F.info, h = [];
  h.push(`<span class="label">REPEATER</span><div class="card rows">
    <div class="r"><span class="k">Firmware</span><span class="v mono">${esc(i.ver || '…')}</span></div>
    <div class="r"><span class="k">Płytka</span><span class="v">${esc(i.board || '…')}</span></div>
    <div class="r"><span class="k">Bootloader</span><span class="v mono" style="color:${i.bl ? (/OTAFIX/i.test(i.bl) ? 'var(--good)' : 'var(--bad)') : 'inherit'}">${esc(i.bl || '…')}</span></div>
    ${F.target ? `<div class="r"><span class="k">Nowa wersja</span><span class="v mono">${esc(F.target)}</span></div>` : ''}</div>`);
  if (F.ids.length > 1 || (F.roles && F.roles.length > 1)) {
    h.push(`<span class="label">WARIANT</span><div class="card rows">`
      + (F.ids.length > 1 ? `<div class="r"><span class="k">Płytka</span><select id="fwDev" ${F.phase === 'running' ? 'disabled' : ''}>${F.ids.map((id) => `<option value="${esc(id)}"${id === F.devId ? ' selected' : ''}>${esc(F.man.devices.find((d) => d.id === id).name)}</option>`).join('')}</select></div>` : '')
      + (F.roles && F.roles.length > 1 ? `<div class="r"><span class="k">Firmware</span><select id="fwRole" ${F.phase === 'running' ? 'disabled' : ''}>${F.roles.map((r) => `<option value="${r}"${r === F.role ? ' selected' : ''}>${r === 'repeater_filter' ? 'Repeater + filtr' : 'Repeater'}</option>`).join('')}</select></div>` : '')
      + '</div>');
  }
  if (F.phase === 'check') h.push('<p class="muted small">Sprawdzam repeater…</p>');
  if (F.checks.length && (F.phase === 'check' || F.phase === 'ready' || F.phase === 'blocked')) {
    h.push(`<span class="label">SPRAWDZENIE</span><div class="card rows">${F.checks.map((x) => `<div class="r"><span class="k">${esc(x.label)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><span class="v" style="color:${!x.ok ? 'var(--bad)' : x.warn ? 'var(--mid)' : 'var(--good)'};font-weight:700">${x.ok ? '✓' : '✕'}</span></div>`).join('')}</div>`);
  }
  if (F.phase === 'blocked') {
    const noOtafix = F.checks.some((x) => x.label === 'Bootloader OTAFIX' && !x.ok);
    h.push(`<p class="banner">${noOtafix ? '<b>Bez bootloadera OTAFIX aktualizacja przez Bluetooth jest zablokowana.</b> Nieudana próba na zwykłym bootloaderze kończy się zdjęciem repeatera z masztu. Wgraj OTAFIX raz: przez kabel (flasher na meshcoresouth.pl) albo osobnym narzędziem „Bootloader OTAFIX (Bluetooth)” — z repeaterem na stole.' : '<b>Aktualizacja niemożliwa.</b> Popraw punkty oznaczone ✕ i sprawdź ponownie.'}</p>
      ${noOtafix && boardInfo(F.info.board) ? `<button class="btn primary" id="fwOtaOtafix"${F.otaBusy || !sess(F.pk).admin ? ' disabled' : ''}>${F.otaBusy ? 'Czekam na repeater…' : 'Wyślij „start ota” i przejdź do OTAFIX'}</button>${sess(F.pk).admin ? '' : '<p class="muted small" style="margin:0">„start ota” wymaga zalogowania jako administrator.</p>'}<button class="btn" id="fwOtafix">Otwórz narzędzie OTAFIX z tą płytką</button>` : ''}
      <button class="btn" id="fwRecheck">Sprawdź ponownie</button>`);
  }
  if (F.phase === 'ready') {
    h.push(`<span class="label">PRZED STARTEM</span><div class="card">
      <label class="check"><input type="checkbox" id="fwOk1"${F.ok1 ? ' checked' : ''}> Jestem blisko repeatera — w zasięgu Bluetooth (najlepiej do ok. 30 m, bez ścian)</label>
      <label class="check"><input type="checkbox" id="fwOk2"${F.ok2 ? ' checked' : ''}> Nie zamknę aplikacji i nie zablokuję telefonu do końca (ok. 1–3 min)</label></div>
      ${speedHtml()}
      <p class="muted small">Klucz i ustawienia repeatera zostają. Przed wysłaniem MeshSpeed zapisze kopię ustawień w telefonie.</p>
      <button class="btn primary" id="fwStart" ${F.ok1 && F.ok2 ? '' : 'disabled'}>Aktualizuj przez Bluetooth</button>`);
  }
  if (['running', 'error', 'done', 'pick'].includes(F.phase)) {
    h.push(`<span class="label">PRZEBIEG</span><div class="card rows">${F.steps.map((s) => `<div class="r"><span class="k"><b style="color:${COL[s.st]};display:inline-block;width:18px">${ICON[s.st]}</b>${esc(s.l)}${s.note ? `<small>${esc(s.note)}</small>` : ''}</span></div>`).join('')}</div>`);
    if (step('send').st === 'run' || F.pct) h.push(`<div class="fw-bar" aria-hidden="true"><div style="width:${F.pct}%"></div></div>`);
  }
  if (F.phase === 'pick') {
    h.push(`<span class="label">URZĄDZENIA W TRYBIE AKTUALIZACJI</span><div class="card rows">${F.found.map((d, n) => `<button class="row-btn" data-fwpick="${n}">${esc(d.name || d.id)} <small class="muted">${d.rssi} dBm</small></button>`).join('')}</div>`);
  }
  if (F.phase === 'running' && step('send').st === 'run') h.push('<button class="btn" id="fwAbort">Przerwij</button>');
  if (F.phase === 'error') {
    const afterOta = step('ota').st === 'ok';
    h.push(`<p class="banner"><b>Nie udało się:</b> ${esc(F.err)}${F.bond ? `<br>${esc(bondHelp(F.bond.trim()))}` : ''}${F.slowed ? `<br>Zmniejszyłem prędkość wysyłania na „${PRN_NAMES[prnIdx()]}” — następna próba pójdzie wolniej.` : ''}${afterOta && !F.bond ? '<br>Repeater z OTAFIX czeka w trybie aktualizacji — podejdź bliżej i wznów. Jeśli zrezygnujesz, uruchom go ponownie.' : ''}</p>`
      + (afterOta ? speedHtml() + '<div class="grid2"><button class="btn primary" id="fwResume">Wznów</button><button class="btn warnbtn" id="fwReboot">Restart repeatera</button></div>' : '<button class="btn" id="fwRecheck">Sprawdź ponownie</button>'));
  }
  if (F.phase === 'done') h.push('<button class="btn" data-go="back">Wróć do repeatera</button>');
  if (F.phase !== 'running' && F.fw && /OTAFIX/i.test(F.info.bl || '')) h.push('<button class="row-btn" id="fwFind" style="margin-top:6px">Znajdź urządzenie w trybie aktualizacji</button>');
  if (F.log.length) h.push(logHtml('fw', F.log));
  $('fwBody').innerHTML = h.join('');
  logAfter($('fwBody'));
}

document.addEventListener('change', (e) => {
  if (!F) return;
  if (e.target.id === 'fwSpeed') { setPrnIdx(+e.target.value); F.slowed = false; render(); }
  if (e.target.id === 'fwOk1') { F.ok1 = e.target.checked; render(); }
  if (e.target.id === 'fwOk2') { F.ok2 = e.target.checked; render(); }
  if (e.target.id === 'fwDev') { F.devId = e.target.value; pickFw(); render(); }
  if (e.target.id === 'fwRole') { F.role = e.target.value; pickFw(); F.pkg = null; render(); }
});
document.addEventListener('click', async (e) => {
  if (!F || current() !== 'rptfw') return;
  const id = e.target.id;
  if (id === 'fwStart') run();
  if (id === 'fwRecheck') { F = Object.assign(reset(F.pk), { devId: F.devId, role: F.role }); render(); check(); }
  if (id === 'fwResume' || id === 'fwFind') resume();
  if (id === 'fwOtafix') { const bi = boardInfo(F.info.board); otafixPreset(bi && bi.ids[0]); go('otafix'); }
  if (id === 'fwOtaOtafix' && !F.otaBusy) {
    /* zdalne „start ota” przez sieć: repeater (zwykły bootloader) przechodzi w tryb aktualizacji Bluetooth,
       a narzędzie OTAFIX dostaje płytkę i adres — potem już tylko szukanie i wgranie bootloadera */
    const bi = boardInfo(F.info.board), c = R.contacts.get(F.pk), name = c ? c.name : 'repeater';
    if (!confirm(`Wysłać do „${name}” polecenie „start ota”?\n\nRepeater przejdzie w tryb aktualizacji i przestanie przekazywać pakiety, dopóki nie wgrasz bootloadera OTAFIX albo go nie zrestartujesz (wyłącz i włącz zasilanie).\n\nTelefon musi być w zasięgu Bluetooth repeatera — kilka do kilkunastu metrów.`)) return;
    F.otaBusy = true; render();
    try {
      const r = clean(await cliAsk(F.pk, 'start ota', 25000));
      if (!/^OK/i.test(r)) throw new Error('repeater nie wszedł w tryb aktualizacji: ' + (r || 'brak odpowiedzi'));
      const mac = (/mac:\s*([0-9A-F:]{17})/i.exec(r) || [])[1] || '';
      F.otaBusy = false;
      otafixPreset(bi && bi.ids[0], { mac, name });
      go('otafix');
    } catch (err) { F.otaBusy = false; render(); toast(err.message); }
  }
  if (id === 'fwAbort' && confirm('Przerwać wysyłanie? Repeater z OTAFIX zostanie w trybie aktualizacji — potem „Wznów”.')) abortDfu();
  if (id === 'fwReboot') { try { await cli(F.pk, 'reboot'); toast('Wysłano restart'); } catch (err) { toast(err.message + ' — wyłącz i włącz repeater ręcznie'); } }
  const p = e.target.closest('[data-fwpick]');
  if (p && F.phase === 'pick') { F.phase = 'running'; keepAwake(true); sendTo(F.found[+p.dataset.fwpick]); }
});
export const renderRptFw = () => render();
export { FLASHER };
