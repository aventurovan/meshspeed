/* MeshSpeed — „Firmware radia”: aktualizacja połączonego companiona nRF52 przez Bluetooth (funkcja testowa).
 * Companion MeshCore ma w aplikacji usługę DFU (BLEDfu, tylko na sparowanym połączeniu) — biblioteka Nordic DFU sama
 * przełącza go w bootloader i wysyła paczkę; parowanie przechodzi do bootloadera, więc bez „start ota” i bez kabla.
 * Przebieg: kopia (nazwa, radio, kanały z kluczami, kontakty, klucz prywatny) → pobranie companion SF6 z flashera →
 * rozłączenie → DFU → ponowne połączenie → porównanie z kopią i uzupełnienie tylko tego, czego brakuje. */
import { R, applyRadio, addContactManual, setFavourite, exportKey, importKey, rebootRadio, radio } from './radio.js';
import { ble, connect, disconnect } from './ble.js';
import { addChannels, loadChannels, C } from './chat.js';
import { $, esc, nf, plural, store, logHtml, logAfter } from './util.js';
import { getSecret, setSecret, removeSecret } from './secrets.js';
import { boardInfo, dfuAvailable, loadManifest, fetchFirmware, startDfu, abortDfu, endDfu, keepAwake, PRN_NAMES, prnIdx, prnNow, setPrnIdx, speedHtml, stallGuard, bondError, bondHelp } from './dfu.js';
import { buildBackup, exportBackup } from './ui-radiomore.js';

let go = () => {}, toast = alert, current = () => '';
export function initFwRadio(o) { ({ go, toast, current } = o); }

const STEPS = [
  ['backup', 'Kopia radia'],
  ['get', 'Pobranie firmware'],
  ['send', 'Wysyłanie firmware'],
  ['back', 'Restart i połączenie z radiem'],
  ['fill', 'Porównanie z kopią i uzupełnienie'],
];
const W = (ms) => new Promise((r) => setTimeout(r, window.__MS_MOCK_DFU ? Math.min(ms, 60) : ms));
let F = null;
const reset = () => ({ phase: 'check', checks: [], man: null, fw: null, target: '', devId: '', ids: [], pkg: null, bk: null, res: null,
  steps: STEPS.map(([k, l]) => ({ k, l, st: 'todo', note: '' })), pct: 0, speed: 0, err: '', log: [] });
const step = (k) => F.steps.find((s) => s.k === k);
const setStep = (k, st, note = '') => { const s = step(k); s.st = st; s.note = note; render(); };
const log = (m) => { F.log.push(`${new Date().toLocaleTimeString('pl-PL')} ${m}`); if (F.log.length > 300) F.log.shift(); };
const verTxt = () => { const d = R.dev || {}; return [d.version, d.build].filter(Boolean).join(' · ') || '…'; };

export function enterFwRadio() {
  if (F && ['running', 'error'].includes(F.phase)) return render();
  F = reset(); render(); check();
}

/* ---------- sprawdzenie ---------- */
async function check() {
  const c = [], add = (ok, label, note = '') => c.push({ ok, label, note });
  F.dev = ble.device ? { id: ble.device.id, name: ble.device.name } : null;
  if (!R.connected || !F.dev) { add(false, 'Radio połączone', 'połącz radio'); return done(c); }
  if (ble.device.tcp) { add(false, 'Połączenie przez Bluetooth', 'przez WiFi nie da się aktualizować — połącz radio przez Bluetooth'); return done(c); }
  const model = (R.dev && R.dev.model) || '', bi = boardInfo(model);
  F.model = model;
  if (!bi) { add(false, 'Płytka nRF52', `„${model || '?'}” — przez Bluetooth aktualizujemy płytki nRF52; ESP32 przez flasher na meshcoresouth.pl`); return done(c); }
  add(true, 'Płytka nRF52', model);
  try { F.man = await loadManifest(); } catch (e) { add(false, 'Lista firmware z meshcoresouth.pl', e.message); return done(c); }
  F.ids = bi.ids.filter((id) => F.man.devices.some((d) => d.id === id && d.platform === 'nrf52' && d.firmware.companion_ble && d.firmware.companion_ble.zip));
  if (!F.ids.includes(F.devId)) F.devId = F.ids[0] || '';
  pickFw();
  add(!!F.fw, 'Firmware companion SF6 dla tej płytki', F.fw ? F.target : 'brak pliku we flasherze');
  add(dfuAvailable(), 'Moduł aktualizacji w aplikacji', dfuAvailable() ? '' : 'tylko w aplikacji na Androida i iPhone');
  done(c);
}
function pickFw() {
  const d = F.man && F.man.devices.find((x) => x.id === F.devId);
  F.fw = d && d.firmware.companion_ble && d.firmware.companion_ble.zip ? d.firmware.companion_ble : null;
  F.target = F.fw && F.man.roles && F.man.roles.companion_ble ? F.man.roles.companion_ble.version : '';
}
function done(c) { F.checks = c; F.phase = c.every((x) => x.ok) ? 'ready' : 'blocked'; render(); }

/* ---------- przebieg ---------- */
async function run() {
  if (F.phase !== 'ready') return;
  F.phase = 'running'; F.err = ''; keepAwake(true); render();
  try {
    setStep('backup', 'run');
    const bk = await buildBackup();
    bk.pubKey = R.self ? R.self.pubKey : '';
    try { bk.key = await exportKey(); } catch { bk.key = null; }
    bk.ver = verTxt();
    F.bk = bk; store.set('fwRadioBackup', { ...bk, key: null, hasKey: !!bk.key }); // klucz prywatny tylko w bezpiecznym magazynie telefonu
    if (bk.key) await setSecret('fwRadioKey', bk.key); else await removeSecret('fwRadioKey');
    setStep('backup', 'ok', `${bk.channels.length} ${plural(bk.channels.length, 'kanał', 'kanały', 'kanałów')} · ${bk.contacts.length} ${plural(bk.contacts.length, 'kontakt', 'kontakty', 'kontaktów')} · ${bk.key ? 'klucz' : 'klucz: eksport wyłączony w firmware'}`);
    log(`kopia: ${bk.name}, ${bk.channels.length} kanałów, ${bk.contacts.length} kontaktów, klucz: ${bk.key ? 'tak' : 'nie'}`);

    setStep('get', 'run');
    F.pkg = await fetchFirmware(F.fw);
    setStep('get', 'ok', `${F.target} · ${nf(F.pkg.size / 1024, 0)} KB${F.pkg.sha ? ' · suma OK' : ''}`);
    await send();
  } catch (e) { fail(e); }
}

async function send() {
  const dev = F.dev;
  try {
    setStep('send', 'run', 'rozłączam aplikację od radia…');
    await disconnect();
    await W(1500);
    const prn = prnNow(); F.sending = true; F.bondSeen = false;
    log(`DFU → ${dev.name || ''} ${dev.id} · prędkość: ${PRN_NAMES[prnIdx()]} (PRN ${prn})`);
    await new Promise((resolve, reject) => {
      const guard = stallGuard(() => reject(new Error('radio nie potwierdziło końca wysyłania — sprawdź, czy się uruchomiło, i połącz je ponownie')));
      startDfu({ deviceId: dev.id, name: dev.name, b64: F.pkg.b64, prn, keepBond: true }, (ev) => {
        if (ev.state === 'log') { log(ev.message); if (bondError(ev.message)) F.bondSeen = true; return; }
        if (ev.state === 'completed' || ev.state === 'aborted' || ev.state === 'error') guard.clear();
        if (ev.state === 'uploading' && ev.percent != null) {
          guard.tick(ev.percent);
          F.pct = ev.percent; F.speed = ev.speed || 0;
          const left = F.speed > 0 ? Math.round((F.pkg.size * (100 - F.pct) / 100) / F.speed) : null;
          step('send').note = `${F.pct}%${F.speed ? ` · ${nf(F.speed / 1024, 1)} KB/s` : ''}${left != null ? ` · jeszcze ok. ${left < 60 ? left + ' s' : Math.ceil(left / 60) + ' min'}` : ''}`;
          render(); return;
        }
        const names = { connecting: 'łączenie…', starting: 'start…', enabling: 'radio przechodzi w tryb aktualizacji…', validating: 'sprawdzanie…', disconnecting: 'kończenie…' };
        if (names[ev.state]) { step('send').note = names[ev.state]; log(ev.state); render(); }
        if (ev.state === 'completed') resolve();
        if (ev.state === 'aborted') reject(new Error('przerwano wysyłanie'));
        if (ev.state === 'error') reject(new Error(ev.message || 'błąd wysyłania'));
      }).catch(reject);
    });
    await endDfu();
    F.sending = false; F.pct = 100;
    setStep('send', 'ok', `${nf(F.pkg.size / 1024, 0)} KB${F.speed ? ` · ${nf(F.speed / 1024, 1)} KB/s` : ''}`);
    await back();
    await fill();
  } catch (e) { await endDfu(); fail(e); }
}

/* ponowne połączenie z radiem po restarcie i czekanie na pełną listę kontaktów */
async function reconnect(note) {
  const dev = F.dev;
  let ready = false;
  const un = radio.on('ready', () => { ready = true; });
  try {
  for (let i = 1; i <= 8; i++) {
    step('back').note = `${note} (${i}/8)…`; render();
    try { await connect({ id: dev.id, name: dev.name }); break; }
    catch (e) { log('połączenie: ' + e.message); if (i === 8) throw new Error('radio nie łączy się po aktualizacji — włącz je ponownie i połącz z ekranu Połącz'); await W(5000); }
  }
  for (let t = 0; t < 180 && !ready; t++) await new Promise((r) => setTimeout(r, 500));
  } finally { un(); }
  if (!ready) throw new Error('radio połączone, ale nie odesłało kontaktów — połącz je ponownie');
  step('back').note = verTxt();
}
async function back() {
  setStep('back', 'run', 'radio się uruchamia…');
  await W(8000);
  await reconnect('łączenie');
  setStep('back', 'ok', verTxt());
  log('po aktualizacji: ' + verTxt());
}

async function fill() {
  const bk = F.bk, res = [];
  setStep('fill', 'run', 'porównuję…');
  // nazwa i parametry radia
  const s = R.self || {}, r = bk.radio;
  const radioDiff = r && (s.freqKhz !== r.freqKhz || s.bwHz !== r.bwHz || s.sf !== r.sf || s.cr !== r.cr || s.txPower !== r.txPower || ((R.dev && R.dev.pathBytes) || 0) !== (r.pathBytes || 0));
  const nameDiff = bk.name && s.name !== bk.name;
  log(`po aktualizacji: ${s.name}, ${R.contacts.size} kontaktów`);
  if (radioDiff || nameDiff) { await applyRadio({ ...(r || {}), name: bk.name }); res.push(['Nazwa i radio', 'przywrócono']); }
  else res.push(['Nazwa i radio', 'bez zmian']);
  // kanały — tylko brakujące (po kluczu)
  await loadChannels();
  const have = new Set([...C.channels.values()].map((c) => c.secret));
  const missCh = bk.channels.filter((c) => !have.has(c.secret));
  if (missCh.length) {
    const rr = await addChannels(missCh);
    const n = rr.slots.length;
    res.push(['Kanały', n ? `uzupełniono ${n}: ${missCh.slice(0, n).map((c) => c.name).join(', ')}` : 'nie udało się uzupełnić', rr.errors.join('; ')]);
  } else res.push(['Kanały', 'bez zmian']);
  // kontakty — tylko brakujące
  const missCt = bk.contacts.filter((c) => !R.contacts.has(c.pubKey));
  let n = 0;
  for (const c of missCt) {
    step('fill').note = `dodaję kontakty… ${++n}/${missCt.length}`; render();
    try { await addContactManual(c.pubKey, c.name, c.type); if (c.fav) await setFavourite(c.pubKey, true).catch(() => {}); } catch (e) { log(`kontakt ${c.name}: ${e.message}`); }
  }
  res.push(['Kontakty', missCt.length ? `uzupełniono ${missCt.length}` : 'bez zmian']);
  // klucz prywatny — tylko gdy tożsamość się zmieniła
  if (bk.pubKey && R.self && R.self.pubKey !== bk.pubKey) {
    if (!bk.key && bk.hasKey) bk.key = await getSecret('fwRadioKey');
    if (bk.key) {
      await importKey(bk.key);
      log('przywrócono klucz prywatny — restart radia');
      try { await rebootRadio(); } catch { /* restart rozłącza */ }
      await disconnect().catch(() => {});
      await W(6000);
      await reconnect('restart po przywróceniu klucza');
      res.push(['Klucz prywatny', R.self && R.self.pubKey === bk.pubKey ? 'przywrócono' : 'nie udało się przywrócić']);
    } else res.push(['Klucz prywatny', 'zmienił się, a kopia nie ma klucza']);
  } else res.push(['Klucz prywatny', 'bez zmian']);
  F.res = res;
  store.set('fwRadioBackup', { ...bk, key: null, hasKey: false }); await removeSecret('fwRadioKey'); // klucz prywatny nie zostaje w telefonie po udanym przywróceniu
  setStep('fill', 'ok', res.filter((x) => x[1] !== 'bez zmian').map((x) => `${x[0]}: ${x[1]}`).join(' · ') || 'wszystko bez zmian');
  keepAwake(false);
  F.phase = 'done'; render();
  toast('Radio zaktualizowane');
}

function fail(e) {
  keepAwake(false);
  const s = F.steps.find((x) => x.st === 'run');
  F.bond = F.bondSeen || bondError(e && e.message);
  F.slowed = false; if (!F.bond && s && s.k === 'send' && F.sending && prnIdx() > 0) { setPrnIdx(prnIdx() - 1); F.slowed = true; }
  F.sending = false;
  if (s) { s.st = 'err'; s.note = e.message || String(e); }
  F.err = e.message || String(e);
  log('BŁĄD: ' + F.err);
  F.phase = 'error'; render();
}

/* ---------- widok ---------- */
const ICON = { todo: '○', run: '◌', ok: '✓', err: '✕' };
const COL = { todo: 'var(--muted)', run: 'var(--accent)', ok: 'var(--good)', err: 'var(--bad)' };
function render() {
  if (!F || current() !== 'fwradio') return;
  $('frSub').textContent = [F.model || (R.dev && R.dev.model), 'companion'].filter(Boolean).join(' · ');
  const h = [], bk = F.bk || null;
  h.push(`<div class="card rows">
    <div class="r"><span class="k">Płytka</span><span class="v">${esc(F.model || (R.dev && R.dev.model) || '…')}</span></div>
    <div class="r"><span class="k">Wersja</span><span class="v mono">${esc(verTxt())}</span></div>
    ${F.target ? `<div class="r"><span class="k">Nowa wersja</span><span class="v mono" style="color:var(--accent)">${esc(F.target)}</span></div>` : ''}</div>`);
  if (F.ids.length > 1 && F.phase === 'ready') h.push(`<span class="label">WARIANT</span><div class="card rows"><div class="r"><span class="k">Płytka</span><select id="frDev">${F.ids.map((id) => `<option value="${esc(id)}"${id === F.devId ? ' selected' : ''}>${esc(F.man.devices.find((d) => d.id === id).name)}</option>`).join('')}</select></div></div>`);
  if (F.phase === 'check') h.push('<p class="muted small">Sprawdzam radio…</p>');
  if (F.phase === 'blocked') {
    h.push(`<span class="label">SPRAWDZENIE</span><div class="card rows">${F.checks.map((x) => `<div class="r"><span class="k">${esc(x.label)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><span class="v" style="color:${x.ok ? 'var(--good)' : 'var(--bad)'};font-weight:700">${x.ok ? '✓' : '✕'}</span></div>`).join('')}</div>
      <button class="btn" id="frRecheck">Sprawdź ponownie</button>`);
  }
  if (F.phase === 'ready') {
    const s = R.self || {};
    h.push(`<span class="label">KOPIA PRZED AKTUALIZACJĄ</span><div class="card rows">
      <div class="r"><span class="k">Nazwa i radio</span><span class="v">${esc(s.name || '')}</span></div>
      <div class="r"><span class="k">Kanały</span><span class="v mono">${[...C.channels.values()].filter((c) => c.dupOf == null).length}</span></div>
      <div class="r"><span class="k">Kontakty</span><span class="v mono">${R.contacts.size}</span></div>
      <div class="r"><span class="k">Klucz prywatny</span><span class="v mono" style="color:var(--good)">tak</span></div></div>
      ${speedHtml()}
      <button class="btn primary" id="frStart">Aktualizuj</button>
      <button class="btn" id="frSave">Zapisz kopię do pliku</button>`);
  }
  if (F.phase === 'done' && F.res) {
    h.push(`<span class="label">ZAKTUALIZOWANO DO ${esc(F.target)}</span><div class="card rows">${F.res.map(([k, v, note]) => `<div class="r"><span class="k">${esc(k)}${note ? `<small>${esc(note)}</small>` : ''}</span><span class="v mono" style="color:${v === 'bez zmian' ? 'inherit' : /nie /.test(v) ? 'var(--bad)' : 'var(--accent)'}">${esc(v)}</span></div>`).join('')}</div>`);
  }
  if (['running', 'error', 'done'].includes(F.phase)) {
    h.push(`<span class="label">PRZEBIEG</span><div class="card rows">${F.steps.map((s) => `<div class="r"><span class="k"><b style="color:${COL[s.st]};display:inline-block;width:18px">${ICON[s.st]}</b>${esc(s.l)}${s.note ? `<small>${esc(s.note)}</small>` : ''}</span></div>`).join('')}</div>`);
    if (step('send').st === 'run' && F.pct) h.push(`<div class="fw-bar" aria-hidden="true"><div style="width:${F.pct}%"></div></div>`);
  }
  if (F.phase === 'running' && step('send').st === 'run' && F.pct) h.push('<button class="btn" id="frAbort">Przerwij</button>');
  if (F.phase === 'error') {
    const sent = step('send').st !== 'todo';
    h.push(`<p class="banner"><b>Nie udało się:</b> ${esc(F.err)}${F.bond ? `<br>${esc(bondHelp(F.dev && F.dev.name))}` : ''}${F.slowed ? `<br>Zmniejszyłem prędkość wysyłania na „${PRN_NAMES[prnIdx()]}” — następna próba pójdzie wolniej.` : ''}</p>
      ${sent ? speedHtml() + '<button class="btn primary" id="frRetry">Spróbuj ponownie</button><button class="btn" id="frReconnect">Połącz z radiem</button>' : '<button class="btn" id="frRecheck">Sprawdź ponownie</button>'}`);
  }
  if (F.phase === 'done') h.push('<button class="btn primary" data-go="back">Gotowe</button>');
  if (F.log.length) h.push(logHtml('fr', F.log));
  $('frBody').innerHTML = h.join('');
  logAfter($('frBody'));
}

document.addEventListener('change', (e) => {
  if (!F || current() !== 'fwradio') return;
  if (e.target.id === 'fwSpeed') { setPrnIdx(+e.target.value); F.slowed = false; render(); }
  if (e.target.id === 'frDev') { F.devId = e.target.value; pickFw(); F.pkg = null; render(); }
});
document.addEventListener('click', async (e) => {
  if (!F || current() !== 'fwradio') return;
  const id = e.target.id;
  if (id === 'frStart') run();
  if (id === 'frSave') exportBackup();
  if (id === 'frRecheck') { const d = F.devId; F = reset(); F.devId = d; render(); check(); }
  if (id === 'frAbort' && confirm('Przerwać wysyłanie? Radio może zostać w trybie aktualizacji — wtedy „Spróbuj ponownie”.')) abortDfu();
  if (id === 'frRetry') {
    F.phase = 'running'; F.err = ''; keepAwake(true);
    for (const k of ['send', 'back', 'fill']) Object.assign(step(k), { st: 'todo', note: '' });
    render();
    try { if (!F.pkg) F.pkg = await fetchFirmware(F.fw); await send(); } catch (err) { fail(err); }
  }
  if (id === 'frReconnect') {
    F.phase = 'running'; F.err = ''; render();
    try { Object.assign(step('back'), { st: 'todo', note: '' }); await back(); await fill(); } catch (err) { fail(err); }
  }
});
radio.on('change', () => { if (F && current() === 'fwradio' && F.phase !== 'running') render(); });

/* starsze wersje trzymały klucz prywatny w zwykłej pamięci aplikacji — przenosimy go do bezpiecznego magazynu */
(async () => { const b = store.get('fwRadioBackup', null); if (b && b.key) { try { await setSecret('fwRadioKey', b.key); store.set('fwRadioBackup', { ...b, key: null, hasKey: true }); } catch { /* następnym razem */ } } })();
