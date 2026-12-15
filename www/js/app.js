/* MeshSpeed — ekrany i nawigacja (etap 0: Parowanie, Pulpit, Ustawienia). */
import './maplabels.js';
import { ble, startScan, stopScan, connect, disconnect } from './ble.js';
import { radio, R, nearCount, sendAdvert, nearMin } from './radio.js';
import { ADV_TYPE } from './protocol.js';
import { $, esc, nf, ago, uptime, distBearing, fmtDist, store, plural, logHtml, logAfter } from './util.js';
import { chat } from './chat.js';
import { initChatUi, renderCzaty, renderUstCzaty, renderPulpitChats, leaveConversation } from './ui-chat.js';
import { initNodesUi, renderWezly, renderUstWezly, aaSummary, showNodesMap } from './ui-nodes.js';
import { initExtraUi, closeSheets, openSheet as openAnySheet } from './ui-extra.js';
import { initToolsUi, renderNarzedzia, renderDiscovery, renderTrace, renderWidmo, renderUstNarz } from './ui-tools.js';
import { initRepeaterUi, renderRepeatery, renderRepeater } from './ui-repeater.js';
import { initRptFw, renderRptFw, testFeatures } from './ui-rptfw.js';
import { initRptSet, renderRptSet } from './ui-rptset.js';
import { initMapperUi, renderMapper, leaveMapper } from './ui-mapper.js';
import { mapperTab } from './watch.js';
import { initMapStat } from './ui-mapstat.js';
import { initLosUi, renderLos } from './ui-los.js';
import { initLosTools, renderZasieg, renderCotu, renderNowy } from './ui-lostools.js';
import { initFwUsb, renderFwUsb } from './ui-fwusb.js';
import { initFwRadio, enterFwRadio } from './ui-fwradio.js';
import { initOtafix, renderOtafix } from './ui-otafix.js';
import { initDash, applyLayout, renderWidgets, renderEdit } from './dash.js';
import { initTrackerUi, renderZrzut, checkOnMapper } from './ui-tracker.js';
import { initRadioUi, renderRadio } from './ui-radio.js';
import { initRadioExt, renderUstLok, renderUstPol, renderUstInfo, locShort } from './ui-radioext.js';
import { initUpdate, check as checkUpdate, U, ANDROID, hasUpdate } from './update.js';
import { renderNotifSetting } from './car.js';
import { initKanalyUi, renderKanaly } from './ui-kanaly.js';
import { initWidgets } from './widgets.js';
import { initPairUi, pairErrorHelp } from './ui-pair.js';
import { initSetupUi, shareContact } from './ui-setup.js';
import { openConversation } from './ui-chat.js';
import { initObserwator, renderObserwator } from './ui-obserwator.js';
import { initSignal, renderSignal } from './signal.js';
import { initORadiu, openORadiu } from './ui-oradiu.js';
import { initRadioMore, openKonsola, openKopia, regionShort, loadRegion } from './ui-radiomore.js';
import { initMapCfg, renderUstMapper } from './ui-mapcfg.js';
import { initWyglad, renderWyglad, wallName } from './ui-wyglad.js';
import { myBattPct, curveName } from './battcal.js';
import { initBattCal, kalbatEnter } from './ui-battcal.js';
import { initWifiUi, renderPairWifi, renderUstWifi, wifiShort } from './ui-wifi.js';

export const VERSION = '0.58.0';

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
/* tryb aplikacji: trzy zakładki można wyłączyć (Pulpit, Narzędzia, Mapper). Bez Pulpitu jego rolę przejmują Węzły pod nazwą „Kontakty”
 * (karta radia + Advert), a Ustawienia stają się zakładką. Prosty = wszystkie trzy wyłączone, Zaawansowany = wszystkie włączone. */
const OPT_TABS = [['pulpit', 'Pulpit', 'widżety, skróty, stan radia'], ['narzedzia', 'Narzędzia', 'discovery, trace, widmo, LOS, moje repeatery'], ['mapper', 'Mapper', 'mapowanie zasięgu i statystyki']];
const tabsOn = () => ({ pulpit: true, narzedzia: true, mapper: true, ...(store.get('tabsOn', null) || {}) });
const modeOf = (t = tabsOn()) => (OPT_TABS.every(([k]) => !t[k]) ? 'prosty' : OPT_TABS.every(([k]) => t[k]) ? 'zaaw' : '');
const setMode = (m) => store.set('tabsOn', { pulpit: m === 'zaaw', narzedzia: m === 'zaaw', mapper: m === 'zaaw' });
const home = () => (tabsOn().pulpit ? 'pulpit' : 'wezly');
const wzName = () => (tabsOn().pulpit ? 'Węzły' : 'Kontakty');
I.kontakty = 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M17 11a3 3 0 1 0-1-5.8M21 20a6 6 0 0 0-4-5.6';
I.ustawienia = 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5a2 2 0 1 0 .01 0M10 15a2 2 0 1 0 .01 0';
let TABS = [];
function buildTabs() {
  const t = tabsOn();
  TABS = t.pulpit ? [['pulpit', 'Pulpit'], ['czaty', 'Czaty'], ['wezly', 'Węzły']] : [['wezly', 'Kontakty'], ['czaty', 'Czaty']];
  if (t.narzedzia) TABS.push(['narzedzia', 'Narzędzia']);
  if (t.mapper) TABS.push(['mapper', 'Mapper']);
  if (!t.pulpit) TABS.push(['ustawienia', 'Ustawienia']);
  $('tabs').innerHTML = TABS.map(([k, l]) => `<button data-go="${k}">${icon(I[k === 'wezly' && !t.pulpit ? 'kontakty' : k])}${l}</button>`).join('');
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.go === current);
  $('wzTitle').textContent = wzName();
  $('stWzName').textContent = $('uwTitle').textContent = wzName() + ' i auto-dodawanie';
  $('scr-ustawienia').classList.toggle('as-tab', !t.pulpit);
  for (const [go, k] of [['ustnarz', 'narzedzia'], ['repeatery', 'narzedzia'], ['dostosuj', 'pulpit']]) document.querySelector(`#scr-ustawienia .srow[data-go="${go}"]`).hidden = !t[k];
  $('stTryb').textContent = { prosty: 'Prosty', zaaw: 'Zaawansowany' }[modeOf(t)] || 'Własny';
  renderWzRadio();
}
/* karta radia na ekranie Kontakty (gdy Pulpit jest wyłączony) */
function renderWzRadio() {
  const el = $('wzRadio');
  if (!el) return;
  el.hidden = tabsOn().pulpit;
  if (el.hidden) return;
  const st = ble.state, s = R.self, dev = ble.device || store.get('device', null);
  const stTxt = st === 'on' ? 'połączono' : st === 'off' ? 'rozłączono — dotknij, aby połączyć' : 'łączenie…';
  el.innerHTML = `<button class="wr-m" id="wrMain"><span class="wr-d" style="background:${st === 'on' ? 'var(--good)' : st === 'off' ? 'var(--bad)' : 'var(--mid)'}"></span><span class="wr-t"><b>${esc((s && s.name) || (dev && dev.name) || 'Brak radia')}</b><small>${stTxt}${st === 'on' && s ? ' · ' + presetName(s) : ''}</small></span>${st === 'on' && R.battMv ? `<span class="wr-b">${myBattPct(R.battMv)}%</span>` : ''}</button><button class="btn" id="wrAdvert">Advert</button>`;
}
function renderTryb() {
  const t = tabsOn(), m = modeOf(t);
  for (const b of $('tbSeg').children) b.classList.toggle('on', b.dataset.mode === m);
  $('tbRows').innerHTML = OPT_TABS.map(([k, l, d]) => `<div class="r"><span class="k">${l}<small>${d}</small></span><button class="switch" role="switch" aria-label="${l}" data-tab-on="${k}" aria-checked="${!!t[k]}"></button></div>`).join('');
}
let mode0 = 'prosty';
document.addEventListener('click', (e) => {
  const m = e.target.closest('[data-mode]'), sw = e.target.closest('[data-tab-on]'), m0 = e.target.closest('[data-mode0]');
  if (m) { setMode(m.dataset.mode); buildTabs(); renderTryb(); }
  if (sw) { store.set('tabsOn', { ...tabsOn(), [sw.dataset.tabOn]: sw.getAttribute('aria-checked') !== 'true' }); buildTabs(); renderTryb(); }
  if (m0) { mode0 = m0.dataset.mode0; for (const b of document.querySelectorAll('[data-mode0]')) b.setAttribute('aria-pressed', String(b === m0)); }
  if (e.target.id === 'mode0Go') { setMode(mode0); store.set('modeAsked', true); buildTabs(); history.length = 0; show(home(), false); }
  if (e.target.closest('#wrAdvert')) openSheet();
  if (e.target.closest('#wrMain')) {
    const sv = store.get('device', null);
    if (ble.state !== 'off') show('polaczenia');
    else if ((ble.native || window.__MS_MOCK_BLE || sv && sv.tcp && ble.tcpAvailable()) && sv) doConnect(sv);
    else if (ble.native || window.__MS_MOCK_BLE) show('parowanie');
    else doConnect(null);
  }
});
let current = null;
const history = [];
function show(name, push = true) {
  /* nowy użytkownik: przed pierwszym wejściem na ekran główny pytanie o tryb (w testach z atrapą radia tylko na życzenie) */
  if (name === 'pulpit' && !store.get('modeAsked', false) && (!window.__MS_MOCK_BLE || window.__MS_ASK_MODE)) { name = 'tryb0'; push = false; }
  if (name === 'pulpit' && !tabsOn().pulpit) name = 'wezly';
  let scr = name;
  if (SOON[name]) { scr = 'wkrotce'; $('soonTitle').textContent = SOON[name][0]; $('soonText').textContent = SOON[name][1]; }
  if (push && current && current !== name) history.push(current);
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== 'scr-' + scr;
  current = name;
  const tabbed = TABS.some(([t]) => t === name);
  $('tabs').hidden = ['parowanie', 'rozmowa', 'trasa', 'tryb0'].includes(name);
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.go === (tabbed ? name : ''));
  if (name === 'parowanie') enterPairing(); else stopScan();
  if (name !== 'rozmowa' && name !== 'trasa') leaveConversation();
  closeSheets();
  if (name === 'pulpit') renderPulpit();
  if (name === 'ustawienia') renderSettings();
  if (name === 'tryb') renderTryb();
  if (name === 'wezly') renderWzRadio();
  if (name === 'polaczenia') renderPolaczenia();
  if (name === 'bateria') renderBateria();
  if (name === 'kalbat') kalbatEnter();
  if (name === 'czaty') renderCzaty();
  if (name === 'wezly') renderWezly();
  if (name === 'ustczaty') { renderUstCzaty(); renderNotifSetting(); renderSignal(); }
  if (name === 'kanaly') renderKanaly();
  if (name === 'wyglad') renderWyglad();
  if (name === 'oradiu') openORadiu();
  if (name === 'ustmapper') renderUstMapper();
  if (name === 'konsola') openKonsola();
  if (name === 'kopia') openKopia();
  if (name === 'ustwezly') renderUstWezly();
  if (name === 'ustnarz') renderUstNarz();
  if (name === 'narzedzia') renderNarzedzia();
  if (name === 'discovery') renderDiscovery();
  if (name === 'trace') renderTrace();
  if (name === 'widmo') renderWidmo();
  if (name === 'repeatery') renderRepeatery();
  if (name === 'repeater') renderRepeater();
  if (name === 'rptfw') renderRptFw();
  if (name === 'rptset') renderRptSet();
  if (name === 'fwradio') enterFwRadio();
  if (name === 'mapper') { renderMapper(); setTimeout(checkOnMapper, 600); } else leaveMapper();
  mapperTab(['mapper', 'ustmapper', 'rstat'].includes(name));
  if (name === 'los') renderLos();
  if (name === 'obserwator') renderObserwator();
  if (name === 'dostosuj') renderEdit();
  if (name === 'zrzut') renderZrzut();
  if (name === 'radio') renderRadio();
  if (name === 'ustlok') renderUstLok();
  if (name === 'ustpol') renderUstPol();
  if (name === 'ustwifi') renderUstWifi();
  if (name === 'ustinfo') renderUstInfo();
  if (name === 'zasieg') renderZasieg();
  if (name === 'cotu') renderCotu();
  if (name === 'fwusb') renderFwUsb();
  if (name === 'otafix') renderOtafix();
  if (name === 'nowyrpt') renderNowy();
}
initChatUi(show);
initExtraUi(show, (m) => toast(m));
initToolsUi({ go: show, toast: (m) => toast(m), openAdvert: () => openSheet(), current: () => current });
initRepeaterUi({ go: show, toast: (m) => toast(m), current: () => current, open: openAnySheet, close: closeSheets });
initRptFw({ go: show, toast: (m) => toast(m), current: () => current });
initFwRadio({ go: show, toast: (m) => toast(m), current: () => current });
initFwUsb({ go: show, toast: (m) => toast(m), current: () => current });
initOtafix({ go: show, toast: (m) => toast(m), current: () => current });
document.addEventListener('click', (e) => {
  if (e.target.id !== 'stTest') return;
  const on = !testFeatures();
  store.set('testFeatures', on); e.target.setAttribute('aria-checked', String(on));
  toast(on ? 'Funkcje testowe włączone — „Aktualizuj firmware” w zarządzaniu repeaterem' : 'Funkcje testowe wyłączone');
});
initWyglad({ toast: (m) => toast(m) });
initSignal();
initMapCfg({ toast: (m) => toast(m), open: openAnySheet, close: closeSheets, current: () => current });
initBattCal({ toast: (m) => toast(m), current: () => current, open: openAnySheet, close: closeSheets });
initRptSet({ go: show, toast: (m) => toast(m), current: () => current, open: openAnySheet, close: closeSheets });
initRadioMore({ go: show, toast: (m) => toast(m), current: () => current, open: openAnySheet, close: closeSheets });
radio.on('otherapp', () => toast('Z tym radiem rozmawia też inna aplikacja — odpowiedzi mogą się mieszać'));
initORadiu({ go: show, toast: (m) => toast(m), current: () => current, advert: () => openSheet(), preset: (x) => presetName(x), loc: () => locShort(), region: () => regionShort(), loadRegion: () => loadRegion() });
initWidgets({ go: show, toast: (m) => toast(m) });
initPairUi({ toast: (m) => toast(m), openSheet: (id) => { $('sheetBg').hidden = false; $(id).hidden = false; }, closeSheets: () => { closeSheets(); $('sheetBg').hidden = true; $('sheetPair').hidden = true; } });
initSetupUi({ toast: (m) => toast(m), openConv: (k) => openConversation(k) });
document.addEventListener('click', (e) => { if (e.target.id === 'uiShareMe') { if (R.self) shareContact({ name: R.self.name, pubKey: R.self.pubKey, type: 1 }, true); else toast('Najpierw połącz radio'); } });
initWifiUi({ go: show, toast: (m) => toast(m), openSheet: (id) => { $('sheetBg').hidden = false; $(id).hidden = false; }, closeSheets: () => { closeSheets(); $('sheetBg').hidden = true; $('sheetWifi').hidden = true; } });
initMapperUi({ toast: (m) => toast(m), current: () => current, go: show });
initMapStat({ toast: (m) => toast(m), current: () => current, go: show });
initNodesUi({ toast: (m) => toast(m), current: () => current });
initObserwator({ toast: (m) => toast(m), current: () => current });
initLosUi({ toast: (m) => toast(m), current: () => current });
initLosTools({ toast: (m) => toast(m), current: () => current, go: show });
initDash({ go: show, toast: (m) => toast(m), current: () => current });
initTrackerUi({ toast: (m) => toast(m), current: () => current, go: show });
initRadioUi({ toast: (m) => toast(m) });
initRadioExt({ toast: (m) => toast(m) });
initKanalyUi({ toast: (m) => toast(m), current: () => current });
chat.on('convs', () => { if (current === 'czaty') renderCzaty(); if (current === 'pulpit') renderPulpitChats(); });
function back() { show(history.pop() || home(), false); }

buildTabs();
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
/* dziennik połączenia Bluetooth (Połączenia → Dziennik) — do diagnozy ponownego łączenia na telefonie */
const BTLOG = (() => { try { return JSON.parse(localStorage.getItem('ms.btlog') || '[]'); } catch { return []; } })();
ble.on('log', (m) => {
  console.log('[BT]', m);
  const d = new Date();
  BTLOG.push(`${d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pl-PL')}${document.hidden ? ' (w tle)' : ''} ${m}`);
  if (BTLOG.length > 120) BTLOG.splice(0, BTLOG.length - 120);
  try { localStorage.setItem('ms.btlog', JSON.stringify(BTLOG)); } catch { /* bez zapisu */ }
  if (current === 'polaczenia') renderPolaczenia();
});
ble.on('state', (st) => { if (st === 'on' || st === 'off' || st === 'reconnecting') ble.emit('log', { on: 'połączono', off: 'rozłączono', reconnecting: 'połączenie zerwane' }[st]); });
radio.on('log', (m) => console.log('[radio]', m));

/* ---------- Parowanie ---------- */
const found = new Map();
function enterPairing() {
  found.clear(); renderDevices(); renderPairWifi();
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
/* Lista z „Pokaż wszystkie” potrafi dostać setki ogłoszeń na sekundę: rysujemy najwyżej co 400 ms, wiersze aktualizujemy
   w miejscu (bez podmiany całej listy pod palcem), a kolejność zmieniamy tylko, gdy nikt listy nie dotyka ani nie przewija. */
let devT = null, devTouch = 0;
const DEV_MAX = 80;
ble.on('scan', (d) => {
  const old = found.get(d.id);
  if (!old && found.size >= DEV_MAX && !/^meshcore/i.test(d.name || '')) return;
  found.set(d.id, old ? { ...old, rssi: d.rssi, name: d.name && d.name !== d.id ? d.name : old.name } : d);
  if (!devT) devT = setTimeout(() => { devT = null; renderDevices(); }, 400);
});
ble.on('scanEnd', () => { $('scanState').textContent = found.size ? '' : 'nic nie znaleziono'; });
for (const ev of ['touchstart', 'touchmove', 'pointerdown', 'scroll', 'wheel']) $('devList').addEventListener(ev, () => { devTouch = Date.now(); }, { passive: true });
const devRank = (d) => (/^meshcore/i.test(d.name || '') ? 0 : d.name && d.name !== d.id ? 1 : 2);
function devRow(d) {
  const col = d.rssi > -70 ? 'var(--good)' : d.rssi > -85 ? 'var(--mid)' : 'var(--bad)';
  return `<span class="n"><b>${esc(d.name)}</b><span>${esc(d.id)}</span></span><span class="rssi" style="color:${col}">${d.rssi ?? '—'} dBm</span>`;
}
function renderDevices() {
  const box = $('devList');
  if (!found.size) { box.innerHTML = ''; return; }
  const have = new Map([...box.children].map((el) => [el.dataset.dev, el]));
  for (const d of found.values()) {
    let el = have.get(d.id);
    const html = devRow(d);
    if (!el) { el = document.createElement('button'); el.className = 'dev'; el.dataset.dev = d.id; el.innerHTML = html; box.appendChild(el); }
    else if (el._h !== html) el.innerHTML = html;
    el._h = html;
  }
  if (Date.now() - devTouch < 2000) return; // nie przestawiamy wierszy pod palcem
  const want = [...found.values()].sort((a, b) => devRank(a) - devRank(b) || (b.rssi ?? -999) - (a.rssi ?? -999)).map((d) => d.id);
  const cur = [...box.children].map((el) => el.dataset.dev);
  if (want.join() !== cur.join()) { const m = new Map([...box.children].map((el) => [el.dataset.dev, el])); for (const id of want) box.appendChild(m.get(id)); }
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
    if (pairErrorHelp(e)) { renderPulpit(); return; }
    toast('Nie udało się połączyć: ' + (/not found|nie widzę/i.test(msg) ? 'radio nie odpowiada — włącz je, odłącz od innych aplikacji i spróbuj ponownie' : msg));
    renderPulpit();
  }
}

/* ---------- Pulpit ---------- */
const SHORTCUTS = [['discovery', 'Discovery'], ['advert', 'Advert'], ['trace', 'Trace'], ['widmo', 'Widmo'], ['mapa', 'Mapa'], ['repeatery', 'Repeatery']];
$('shortcuts').innerHTML = SHORTCUTS.map(([k, l]) => `<button class="tile sc-tile sc-${k}" data-sc="${k}">${icon(I[k])}<span>${l}</span></button>`).join('');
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
  const ANT = '<span class="sic"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 3l18 18M12 10v10M8.5 6.5a5 5 0 0 0 0 7M15.5 6.5a5 5 0 0 1 0 7"/></svg></span>';
  if (st === 'connecting') bn.innerHTML = `<div class="bh">${ANT}Łączę z radiem…</div><p>${esc((ble.device && ble.device.name) || '')}</p>`;
  else if (st === 'reconnecting') bn.innerHTML = `<div class="bh">${ANT}Utracono połączenie</div><p>Łączę ponownie z ${esc((ble.device && ble.device.name) || 'radiem')}…</p>`;
  else bn.innerHTML = `<div class="bh">${ANT}Brak połączonego radia</div><p>Połącz radio, aby zobaczyć baterię, radio i sieć.</p><button data-conn>Połącz urządzenie</button>`;

  const pct = myBattPct(R.battMv);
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

/* iPhone: po schowaniu klawiatury WebView potrafi zostać przewinięty i cała aplikacja „podjeżdża” do góry
   (pasek zakładek wyżej, treść pod paskiem stanu) — wracamy na miejsce, gdy nic nie jest w trakcie wpisywania */
const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };
const unshift = () => { if (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop) { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; } };
document.addEventListener('focusout', () => setTimeout(() => { if (!typing()) unshift(); }, 120));
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => setTimeout(() => { if (!typing()) unshift(); }, 120));
window.addEventListener('scroll', () => { if (!typing()) unshift(); });
$('connBanner').addEventListener('click', (e) => {
  if (ble.state !== 'off' || !e.target.closest('[data-conn]')) return;
  const saved = store.get('device', null);
  if ((ble.native || window.__MS_MOCK_BLE || saved && saved.tcp && ble.tcpAvailable()) && saved) doConnect(saved);
  else if (ble.native || window.__MS_MOCK_BLE) show('parowanie');
  else doConnect(null);
});

radio.on('change', () => { renderPulpit(); if (current === 'wezly') renderWzRadio(); if (current === 'ustawienia') renderSettings(); if (current === 'polaczenia') renderPolaczenia(); if (current === 'bateria') renderBateria(); if (current === 'wezly') renderWezlySoon(); });
let wzT = 0;
function renderWezlySoon() { clearTimeout(wzT); wzT = setTimeout(renderWezly, 500); }
ble.on('state', () => { renderPulpit(); renderWzRadio(); if (current === 'ustawienia') renderSettings(); if (current === 'polaczenia') renderPolaczenia(); });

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
const presetName = (s) => (s ? (Math.abs(s.freqKhz - 869618) <= 5 && s.bwHz === 62500 && s.sf === 6 && R.dev && R.dev.pathBytes === 2 ? 'SF6' : 'Niestandardowy') : '—');
function renderSettings() {
  const s = R.self, d = R.dev, st = ble.state;
  const stTxt = st === 'on' ? 'połączono' : st === 'off' ? 'rozłączono' : 'łączenie…';
  $('stConn').textContent = `${(s && s.name) || (ble.device && ble.device.name) || store.get('device', {}).name || 'brak radia'} · ${stTxt} · ${(ble.device || store.get('device', {})).tcp ? 'WiFi' : 'Bluetooth'}`;
  $('stRadio').textContent = s ? presetName(s) : '';
  $('stWall').textContent = wallName();
  $('stWifi').textContent = wifiShort();
  $('stKalBat').textContent = curveName();
  $('stBatt').textContent = R.battMv ? `${myBattPct(R.battMv)}%` : '';
  $('stFw').textContent = (d && d.version) || '';
  $('stRpt').textContent = String((store.get('myRpt', []) || []).length || '');
  $('aboutRows').innerHTML = `<div class="r"><span class="k">Wersja MeshSpeed</span><span class="v">${VERSION}</span></div>`
    + `<div class="r"><span class="k">Funkcje testowe<small>aktualizacja firmware repeatera przez Bluetooth, wgrywanie przez USB (Android), bootloader OTAFIX przez Bluetooth</small></span><button class="switch" role="switch" aria-label="Funkcje testowe" id="stTest" aria-checked="${testFeatures()}"></button></div>`
    + (ANDROID ? `<div class="r"><span class="k">Najnowsza na serwerze<small>${U.checked ? 'sprawdzono ' + new Date(U.checked).toLocaleString('pl-PL') : esc(U.error) || 'jeszcze nie sprawdzano'}</small></span><span class="v" style="color:${hasUpdate() ? 'var(--good)' : 'var(--muted)'}">${esc(U.latest) || '—'}</span></div>
      ${hasUpdate() ? '<button class="row-btn" data-upd-get style="color:var(--accent);font-weight:600">Pobierz nową wersję ' + esc(U.latest) + '</button>' : ''}
      <button class="row-btn" id="updCheck">Sprawdź aktualizację</button><button class="row-btn" data-upd-page>Strona z wersjami APK</button>`
      : '');
  $('aaShort').textContent = aaSummary();
  $('ulShort').textContent = locShort();
}
function renderPolaczenia() {
  { const el = $('pcLog'); if (el) { el.innerHTML = BTLOG.length ? logHtml('bt', BTLOG) : ''; logAfter(el); } }
  const st = ble.state, dev = ble.device || store.get('device', null), s = R.self;
  $('pcLabel').textContent = st === 'on' ? 'POŁĄCZONE' : 'ZAPISANE RADIO';
  $('pcCard').innerHTML = dev ? `<div class="whead"><span><b style="font-size:17px">${esc((s && s.name) || dev.name)}</b><br><span class="small" style="color:var(--muted)">${st === 'on' ? 'połączono' : st === 'off' ? 'rozłączono' : 'łączenie…'} · ${dev.tcp ? 'WiFi ' + esc(dev.tcp.host || '') : 'Bluetooth'}${R.dev && R.dev.model ? ' · ' + esc(R.dev.model) : ''}</span></span></div>
    <div class="tp-row" style="margin-top:10px"><button class="btn" data-go="ustinfo" style="flex:1">Informacje o urządzeniu</button><button class="btn" id="pcToggle" style="flex:1;color:${st === 'off' ? 'var(--accent)' : 'var(--bad)'}">${st === 'off' ? 'Połącz' : 'Rozłącz'}</button></div>`
    : '<p class="empty">Brak zapisanego radia — dodaj je plusem u góry.</p>';
  $('pcAuto').setAttribute('aria-checked', String(store.get('autoConnect', true)));
}
function renderBateria() {
  $('btCurve').textContent = curveName();
  const pct = myBattPct(R.battMv);
  $('btCard').innerHTML = R.battMv ? `<div class="whead"><span style="font-size:34px;font-weight:700">${pct}%</span><span class="mono">${nf(R.battMv / 1000, 2)} V</span></div><div style="height:8px;border-radius:4px;background:var(--chip);margin-top:8px"><div style="width:${pct}%;height:8px;border-radius:4px;background:${pct < 20 ? 'var(--bad)' : 'var(--good)'}"></div></div>` : '<p class="empty">Brak odczytu — połącz radio.</p>';
  $('btRows').innerHTML = [['Napięcie', R.battMv ? nf(R.battMv / 1000, 2) + ' V' : '—'], ['Ostatni odczyt', R.battAt ? new Date(R.battAt).toLocaleTimeString('pl-PL') : '—'], ['Urządzenie', (R.dev && R.dev.model) || '—']]
    .map(([k, v]) => `<div class="r"><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`).join('');
}
document.addEventListener('click', (e) => {
  if (e.target.id === 'pcToggle') {
    if (ble.state === 'off') { const sv = store.get('device', null); if (sv && (ble.native || window.__MS_MOCK_BLE || sv.tcp && ble.tcpAvailable())) doConnect(sv); else if (!ble.native) doConnect(null); else show('parowanie'); }
    else disconnect();
  }
  if (e.target.id === 'pcAuto') { store.set('autoConnect', !store.get('autoConnect', true)); renderPolaczenia(); }
});
$('btnForget').addEventListener('click', async () => {
  if (!confirm('Zapomnieć to radio? Przy następnym uruchomieniu wybierzesz je ponownie.')) return;
  await disconnect();
  for (const k of ['device', 'self', 'dev', 'lastAdvert']) store.del(k);
  R.self = R.dev = R.lastAdvert = null; R.contactsCount = null; R.contactsOk = false; R.battMv = null; R.contacts.clear(); R.heard.clear();
  show('parowanie');
});

/* ---------- przycisk Wstecz (Android): okno → poprzedni ekran → Pulpit → drugie naciśnięcie chowa aplikację ---------- */
{
  const Cap = window.Capacitor;
  const AppPlugin = Cap && Cap.isNativePlatform && Cap.isNativePlatform() && Cap.registerPlugin ? Cap.registerPlugin('App') : null;
  let lastBack = 0;
  if (AppPlugin) AppPlugin.addListener('backButton', () => {
    const open = [...document.querySelectorAll('.sheet')].some((s) => !s.hidden) || !$('sheetBg').hidden;
    if (open) { closeSheets(); $('sheetBg').hidden = true; for (const s of document.querySelectorAll('.sheet')) s.hidden = true; return; }
    if (current !== home() && current !== 'parowanie' && current !== 'tryb0') {
      if (history.length) back(); else show(home(), false);
      return;
    }
    if (Date.now() - lastBack < 2000) { AppPlugin.minimizeApp().catch(() => AppPlugin.exitApp()); lastBack = 0; return; }
    lastBack = Date.now();
    toast('Naciśnij ponownie, aby wyjść');
  });
}

/* ---------- start ---------- */
applyLayout();
initUpdate(VERSION, () => { if (current === 'ustawienia') renderSettings(); });
document.addEventListener('click', async (e) => { if (e.target.id === 'updCheck') { await checkUpdate(true); toast(hasUpdate() ? `Dostępna wersja ${U.latest}` : U.error ? 'Nie udało się sprawdzić: ' + U.error : `Masz najnowszą wersję (${VERSION})`); } });
const saved = store.get('device', null);
if (saved && store.get('modeAsked', null) === null && store.get('tabsOn', null) === null) store.set('modeAsked', true); // dotychczasowi użytkownicy zostają w trybie zaawansowanym, bez pytania
if (saved) {
  show('pulpit');
  if ((ble.native || window.__MS_MOCK_BLE) && store.get('autoConnect', true)) doConnect(saved); // łącz przy uruchomieniu
} else show('parowanie');
setInterval(() => { if (current === 'pulpit') renderAdvert(); }, 30000);
