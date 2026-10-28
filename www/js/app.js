/* MeshSpeed — ekrany i nawigacja (etap 0: Parowanie, Pulpit, Ustawienia). */
import { ble, startScan, stopScan, connect, disconnect } from './ble.js';
import { radio, R, nearCount, sendAdvert, nearMin } from './radio.js';
import { ADV_TYPE } from './protocol.js';
import { $, esc, nf, ago, uptime, battPct, distBearing, fmtDist, store, plural } from './util.js';
import { chat } from './chat.js';
import { initChatUi, renderCzaty, renderUstCzaty, renderPulpitChats, leaveConversation } from './ui-chat.js';
import { initNodesUi, renderWezly, renderUstWezly, aaSummary, showNodesMap } from './ui-nodes.js';
import { initExtraUi, closeSheets } from './ui-extra.js';
import { initToolsUi, renderNarzedzia, renderDiscovery, renderTrace, renderWidmo, renderUstNarz } from './ui-tools.js';
import { initRepeaterUi, renderRepeatery, renderRepeater } from './ui-repeater.js';
import { initMapperUi, renderMapper, leaveMapper } from './ui-mapper.js';
import { initLosUi, renderLos, renderZasieg } from './ui-los.js';
import { initDash, applyLayout, renderWidgets, renderEdit } from './dash.js';
import { initTrackerUi, renderZrzut, checkOnMapper } from './ui-tracker.js';
import { initRadioUi, renderRadio } from './ui-radio.js';
import { initRadioExt, renderUstLok, renderUstPol, renderUstInfo, locShort } from './ui-radioext.js';

export const VERSION = '0.13.0';

/* ---------- ikony (jedna ścieżka SVG każda) ---------- */
const I = {
  pulpit: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  czaty: 'M4 5h16v11H9l-5 4z',
  wezly: 'M12 5a2 2 0 1 0 .01 0M5 19a2 2 0 1 0 .01 0M19 19a2 2 0 1 0 .01 0M11 7l-5 10M13 7l5 10M7 19h10',
  narzedzia: 'M3 12h3l3-7 4 14 3-7h5',
  mapper: 'M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11zM12 8a2 2 0 1 0 .01 0',
  discovery: 'M5 12a7 7 0 0 1 14 0M8 12a4 4 0 0 1 8 0M12 12v8',
  advert: 'M4 10v4h3l6 4V6L7 10zM17 9a4 4 0 0 1 0 6',
  trace: 'M5 6a2 2 0 1 0 .01 0M19 18a2 2 0 1 0 .01 0M7 6h6a3 3 0 0 1 0 6h-2a3 3 0 0 0 0 6h6',
  widmo: 'M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2',
  szybkie: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  mapa: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  repeatery: 'M12 4v16M8 7a5 5 0 0 0 0 8M16 7a5 5 0 0 1 0 8',
};
const icon = (d, w = 22) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

/* ---------- ekrany jeszcze w budowie ---------- */
const SOON = {
  szybkie: ['Szybkie wiadomości', 'Szablony otwierasz w rozmowie przyciskiem obok pola wiadomości. Tam też wstawisz swoją pozycję.'],
};

/* ---------- nawigacja ---------- */
const TABS = [['pulpit', 'Pulpit'], ['czaty', 'Czaty'], ['wezly', 'Węzły'], ['narzedzia', 'Narzędzia'], ['mapper', 'Mapper']];
let current = null;
const history = [];
function show(name, push = true) {
  let scr = name;
  if (SOON[name]) { scr = 'wkrotce'; $('soonTitle').textContent = SOON[name][0]; $('soonText').textContent = SOON[name][1]; }
  if (push && current && current !== name) history.push(current);
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== 'scr-' + scr;
  current = name;
  const tabbed = TABS.some(([t]) => t === name);
  $('tabs').hidden = ['parowanie', 'rozmowa', 'trasa'].includes(name);
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.go === (tabbed ? name : ''));
  if (name === 'parowanie') enterPairing(); else stopScan();
  if (name !== 'rozmowa' && name !== 'trasa') leaveConversation();
  closeSheets();
  if (name === 'pulpit') renderPulpit();
  if (name === 'ustawienia') renderSettings();
  if (name === 'czaty') renderCzaty();
  if (name === 'wezly') renderWezly();
  if (name === 'ustczaty') renderUstCzaty();
  if (name === 'ustwezly') renderUstWezly();
  if (name === 'ustnarz') renderUstNarz();
  if (name === 'narzedzia') renderNarzedzia();
  if (name === 'discovery') renderDiscovery();
  if (name === 'trace') renderTrace();
  if (name === 'widmo') renderWidmo();
  if (name === 'repeatery') renderRepeatery();
  if (name === 'repeater') renderRepeater();
  if (name === 'mapper') { renderMapper(); setTimeout(checkOnMapper, 600); } else leaveMapper();
  if (name === 'los') renderLos();
  if (name === 'dostosuj') renderEdit();
  if (name === 'zrzut') renderZrzut();
  if (name === 'radio') renderRadio();
  if (name === 'ustlok') renderUstLok();
  if (name === 'ustpol') renderUstPol();
  if (name === 'ustinfo') renderUstInfo();
  if (name === 'zasieg') renderZasieg();
}
initChatUi(show);
initExtraUi(show, (m) => toast(m));
initToolsUi({ go: show, toast: (m) => toast(m), openAdvert: () => openSheet(), current: () => current });
initRepeaterUi({ go: show, toast: (m) => toast(m), current: () => current });
initMapperUi({ toast: (m) => toast(m), current: () => current });
initNodesUi({ toast: (m) => toast(m), current: () => current });
initLosUi({ toast: (m) => toast(m), current: () => current });
initDash({ go: show, toast: (m) => toast(m), current: () => current });
initTrackerUi({ toast: (m) => toast(m), current: () => current, go: show });
initRadioUi({ toast: (m) => toast(m) });
initRadioExt({ toast: (m) => toast(m) });
chat.on('convs', () => { if (current === 'czaty') renderCzaty(); if (current === 'pulpit') renderPulpitChats(); });
function back() { show(history.pop() || 'pulpit', false); }

$('tabs').innerHTML = TABS.map(([k, l]) => `<button data-go="${k}">${icon(I[k])}${l}</button>`).join('');
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]');
  if (!b) return;
  const go = b.dataset.go;
  if (go === 'back') return back();
  if (TABS.some(([t]) => t === go)) history.length = 0;
  show(go);
});

/* ---------- komunikaty ---------- */
let toastT = 0;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500);
}
ble.on('log', (m) => console.log('[BT]', m));
radio.on('log', (m) => console.log('[radio]', m));

/* ---------- Parowanie ---------- */
const found = new Map();
function enterPairing() {
  found.clear(); renderDevices();
  if (ble.native || window.__MS_MOCK_BLE) {
    $('pairHint').textContent = 'Przy pierwszym połączeniu telefon może poprosić o kod PIN radia (domyślnie 123456).';
    $('btnScan').textContent = 'Szukaj ponownie';
    scan();
  } else {
    $('scanState').textContent = '';
    $('pairHint').textContent = 'W przeglądarce radio wybierasz w oknie systemowym. Przy pierwszym połączeniu może być potrzebny kod PIN radia.';
    $('btnScan').textContent = 'Wybierz radio';
    $('devList').innerHTML = '';
  }
}
async function scan() {
  $('scanState').textContent = 'szukam…';
  try { await startScan($('showAll').checked); } catch (e) { $('scanState').textContent = ''; toast('Nie udało się włączyć Bluetooth: ' + e.message); }
}
ble.on('scan', (d) => { found.set(d.id, d); renderDevices(); });
ble.on('scanEnd', () => { $('scanState').textContent = found.size ? '' : 'nic nie znaleziono'; });
function renderDevices() {
  const list = [...found.values()].sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
  $('devList').innerHTML = list.map((d) => {
    const col = d.rssi > -70 ? 'var(--good)' : d.rssi > -85 ? 'var(--mid)' : 'var(--bad)';
    return `<button class="dev" data-dev="${esc(d.id)}"><span class="n"><b>${esc(d.name)}</b><span>${esc(d.id)}</span></span><span class="rssi" style="color:${col}">${d.rssi ?? '—'} dBm</span></button>`;
  }).join('');
}
$('devList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-dev]');
  if (!b) return;
  const d = found.get(b.dataset.dev);
  b.classList.add('busy');
  await doConnect({ id: d.id, name: d.name });
  b.classList.remove('busy');
});
$('btnScan').addEventListener('click', () => (ble.native || window.__MS_MOCK_BLE ? scan() : doConnect(null)));
$('showAll').addEventListener('change', () => { if (ble.native) scan(); });

async function doConnect(dev) {
  try {
    await connect(dev);
    show('pulpit');
  } catch (e) {
    if (e && e.name === 'NotFoundError') return; // anulowano wybór
    const msg = (e && e.message) || String(e);
    toast('Nie udało się połączyć: ' + (/not found|nie widzę/i.test(msg) ? 'radio nie odpowiada — włącz je, odłącz od innych aplikacji i spróbuj ponownie' : msg));
    renderPulpit();
  }
}

/* ---------- Pulpit ---------- */
const SHORTCUTS = [['discovery', 'Discovery'], ['advert', 'Advert'], ['trace', 'Trace'], ['widmo', 'Widmo'], ['mapa', 'Mapa'], ['repeatery', 'Repeatery']];
$('shortcuts').innerHTML = SHORTCUTS.map(([k, l]) => `<button class="tile" data-sc="${k}">${icon(I[k])}${l}</button>`).join('');
$('shortcuts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sc]');
  if (!b) return;
  if (b.dataset.sc === 'advert') return openSheet();
  if (b.dataset.sc === 'mapa') { showNodesMap(); show('wezly'); return; }
  show(b.dataset.sc);
});

function ring(el, { label, val, sub, pct, color }) {
  const C = 251.3, p = Math.max(0, Math.min(1, pct || 0));
  el.innerHTML = `<div class="dial"><svg width="80" height="80" viewBox="0 0 96 96" role="img" aria-label="${esc(label)} ${esc(val)}">
    <circle cx="48" cy="48" r="40" fill="none" stroke="#22302A" stroke-width="9"/>
    <circle cx="48" cy="48" r="40" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(C * p).toFixed(1)} ${C}" transform="rotate(-90 48 48)"/>
  </svg><span>${esc(val)}</span></div><span class="t">${esc(label)}</span><span class="s">${esc(sub)}</span>`;
}

function gpsState() {
  const s = R.self;
  if (!R.connected && !s) return null;
  if (R.gpsVar === '1') return s && s.hasPos ? ['GPS fix', ''] : ['GPS: brak fix', 'warn'];
  if (R.gpsVar === '0') return ['GPS wył.', 'off'];
  if (R.gpsVar === undefined && R.connected) return s && s.hasPos ? ['pozycja stała', 'off'] : ['bez GPS', 'off'];
  return null;
}

function renderPulpit() {
  if (current !== 'pulpit') return;
  const s = R.self, dev = R.dev, conn = R.connected;
  $('nodeName').textContent = (s && s.name) || (ble.device && ble.device.name) || 'Radio niepołączone';
  $('radioSum').textContent = s && s.freqKhz ? `${nf(s.freqKhz / 1000, 3)} · SF${s.sf} · ${nf(s.bwHz / 1000, s.bwHz % 1000 ? 1 : 0)}` : '';
  const g = gpsState(), pill = $('gpsPill');
  pill.hidden = !g;
  if (g) { pill.textContent = '● ' + g[0]; pill.className = 'pill ' + g[1]; }

  const bn = $('connBanner');
  const st = ble.state;
  bn.hidden = st === 'on';
  if (st === 'connecting') bn.innerHTML = `Łączę z <b>${esc((ble.device && ble.device.name) || 'radiem')}</b>…`;
  else if (st === 'reconnecting') bn.innerHTML = 'Utracono połączenie z radiem — <b>łączę ponownie…</b>';
  else bn.innerHTML = 'Radio rozłączone. <b>Połącz</b>';

  const pct = battPct(R.battMv);
  ring($('ringBatt'), { label: 'Bateria', val: pct == null ? '—' : pct + '%', sub: R.battMv ? nf(R.battMv / 1000, 2) + ' V' : '—', pct: (pct || 0) / 100, color: pct != null && pct < 20 ? '#FF7A66' : '#6FD3A4' });
  const n = R.contactsCount, max = dev && dev.maxContacts;
  ring($('ringContacts'), { label: 'Kontakty', val: n == null ? '—' : String(n), sub: max ? `z ${max} miejsc` : '—', pct: n && max ? n / max : 0, color: '#FF9F43' });
  const near = conn ? nearCount() : null;
  ring($('ringNear'), { label: 'Węzły', val: near == null ? '—' : String(near), sub: `w zasięgu · ${nearMin()} min`, pct: near ? Math.min(1, near / 8) : 0, color: '#6CB6FF' });

  renderAdvert();
  renderPulpitChats();
  renderWidgets();
}

function renderAdvert() {
  const a = R.lastAdvert, el = $('lastAdvert');
  if (!a) { el.innerHTML = '<div class="card"><p class="empty">Jeszcze nic nie usłyszano. Advert innego węzła pojawi się tutaj.</p></div>'; return; }
  const type = ADV_TYPE[a.type] || 'węzeł';
  const how = a.hops === 0 ? 'bezpośrednio' : `${a.hops} ${plural(a.hops, 'hop', 'hopy', 'hopów')}`;
  let dist = '';
  if (R.self && R.self.hasPos && (a.lat || a.lon)) {
    const d = distBearing({ lat: R.self.lat, lon: R.self.lon }, { lat: a.lat, lon: a.lon });
    dist = ` · ${fmtDist(d.dist).replace(" ", "&nbsp;")}&nbsp;${d.dir}`;
  }
  const snrCol = a.snr >= 5 ? 'var(--good)' : a.snr >= 0 ? 'var(--mid)' : 'var(--bad)';
  const when = ago(a.ts) === 'przed chwilą' ? 'teraz' : ago(a.ts).replace(' temu', '');
  el.innerHTML = `<div class="card advert">
    <span class="code">${esc(a.code)}</span>
    <span class="mid"><span class="name">${esc(a.name || 'bez nazwy')}</span>
    <span class="meta">${esc(type)} · ${how} · SNR <span style="color:${snrCol}">${nf(a.snr, 1)}&nbsp;dB</span>${dist} · ${esc(when)}</span></span></div>`;
}

$('connBanner').addEventListener('click', () => {
  if (ble.state !== 'off') return;
  const saved = store.get('device', null);
  if ((ble.native || window.__MS_MOCK_BLE) && saved) doConnect(saved);
  else if (ble.native || window.__MS_MOCK_BLE) show('parowanie');
  else doConnect(null);
});

radio.on('change', () => { renderPulpit(); if (current === 'ustawienia') renderSettings(); if (current === 'wezly') renderWezlySoon(); });
let wzT = 0;
function renderWezlySoon() { clearTimeout(wzT); wzT = setTimeout(renderWezly, 500); }
ble.on('state', () => { renderPulpit(); if (current === 'ustawienia') renderSettings(); });

/* ---------- arkusz: advert ---------- */
function openSheet() { $('sheetBg').hidden = false; $('sheetAdvert').hidden = false; }
function closeSheet() { $('sheetBg').hidden = true; $('sheetAdvert').hidden = true; }
$('sheetBg').addEventListener('click', closeSheet);
async function advert(flood) {
  closeSheet();
  if (!R.connected) return toast('Najpierw połącz radio');
  try { await sendAdvert(flood); toast(flood ? 'Wysłano advert flood' : 'Wysłano advert zero-hop'); }
  catch (e) { toast('Advert nieudany: ' + e.message); }
}
$('advZero').addEventListener('click', () => advert(false));
$('advFlood').addEventListener('click', () => advert(true));

/* ---------- Ustawienia ---------- */
function renderSettings() {
  const s = R.self, d = R.dev;
  const rows = [
    ['Nazwa węzła', (s && s.name) || '—'],
    ['Urządzenie', (d && d.model) || '—'],
    ['Firmware', d ? `${d.version || '?'}${d.build ? ' · ' + d.build : ''}` : '—'],
    ['Częstotliwość', s ? `${nf(s.freqKhz / 1000, 3)} MHz` : '—'],
    ['Modulacja', s ? `SF${s.sf} · ${nf(s.bwHz / 1000, 1)} kHz · CR 4/${s.cr}` : '—'],
    ['Moc nadawania', s ? `${s.txPower} dBm` : '—'],
    ['Hash ścieżki', d ? `${d.pathBytes} ${plural(d.pathBytes, 'bajt', 'bajty', 'bajtów')}` : '—'],
    ['Czas pracy', R.connected ? uptime(R.uptime) : '—'],
    ['Szum', R.noise != null ? `${String(R.noise).replace('-', '−')} dBm` : '—'],
    ['Połączenie', ble.state === 'on' ? 'Bluetooth' : ble.state === 'off' ? 'rozłączone' : 'łączenie…'],
  ];
  $('radioRows').innerHTML = rows.map(([k, v]) => `<div class="r"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join('');
  $('aboutRows').innerHTML = `<div class="r"><span class="k">Wersja</span><span class="v">${VERSION}</span></div>`;
  $('btnDisconnect').textContent = ble.state === 'off' ? 'Połącz ponownie' : 'Rozłącz';
  $('aaShort').textContent = aaSummary();
  $('ulShort').textContent = locShort();
}
$('btnDisconnect').addEventListener('click', () => {
  if (ble.state === 'off') { const saved = store.get('device', null); return saved && (ble.native || window.__MS_MOCK_BLE) ? doConnect(saved) : show('parowanie'); }
  disconnect();
});
$('btnForget').addEventListener('click', async () => {
  if (!confirm('Zapomnieć to radio? Przy następnym uruchomieniu wybierzesz je ponownie.')) return;
  await disconnect();
  for (const k of ['device', 'self', 'dev', 'lastAdvert']) store.del(k);
  R.self = R.dev = R.lastAdvert = null; R.contactsCount = null; R.battMv = null; R.contacts.clear(); R.heard.clear();
  show('parowanie');
});

/* ---------- start ---------- */
applyLayout();
const saved = store.get('device', null);
if (saved) {
  show('pulpit');
  if (ble.native || window.__MS_MOCK_BLE) doConnect(saved); // aplikacja łączy się sama z ostatnim radiem
} else show('parowanie');
setInterval(() => { if (current === 'pulpit') renderAdvert(); }, 30000);
