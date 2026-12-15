/* MeshSpeed — strona „O radiu”: stan na żywo, szybkie akcje i wszystkie dane połączonego radia w jednym miejscu. */
import { ble } from './ble.js';
import { radio, R, nearCount, packetsPerMin, airtimePct, pollRadioFull, getRadioTime, syncTime, rebootRadio, powerOff, getTz } from './radio.js';
import { C } from './chat.js';
import { $, esc, nf, uptime, store } from './util.js';
import { myBattPct } from './battcal.js';
import { testFeatures } from './ui-rptfw.js';

let o = { go: () => {}, toast: () => {}, current: () => '', advert: () => {}, preset: () => '', loc: () => '', region: () => '', loadRegion: async () => null };
let clock = null, tz = null, since = 0, tick = 0;
radio.on('ready', () => { since = Date.now(); clock = null; tz = null; });
const minus = (v) => String(v).replace('-', '−');
const row = (k, v, sub = '', cls = '') => `<div class="r"><span class="k">${k}${sub ? `<small>${sub}</small>` : ''}</span><span class="v ${cls}">${esc(v)}</span></div>`;
const link = (g, k, v) => `<button class="srow" data-go="${g}"><span class="sn">${k}</span><span class="sv">${esc(v || '')}</span><span class="chev" aria-hidden="true">›</span></button>`;
const clockTxt = () => {
  if (!clock) return ['—', ''];
  const t = new Date((clock.sec + (Date.now() - clock.at) / 1000) * 1000).toLocaleTimeString('pl-PL');
  const d = Math.abs(clock.diff);
  return [t, d <= 5 ? 'zgodny z telefonem' : `${clock.diff > 0 ? 'spieszy' : 'spóźnia'} się o ${d < 120 ? d + ' s' : Math.round(d / 60) + ' min'}`];
};

const IC = {
  batt: 'M3 8h15v8H3zM21 11v2', contacts: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0', ch: 'M4 9h16M4 15h16M9 4l-2 16M17 4l-2 16',
  near: 'M5 12a7 7 0 0 1 14 0M8 12a4 4 0 0 1 8 0M12 12v8', noise: 'M4 12h3l2-6 4 12 2-6h5', pkts: 'M4 18V8M10 18V5M16 18v-7M21 18H3',
  air: 'M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01', up: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
};
const ico = (k, c) => `<span class="tic tic-${c}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[k]}"/></svg></span>`;
const bar = (pct, c) => `<span class="or-bar"><i class="bg-${c}" style="width:${Math.max(0, Math.min(100, pct)).toFixed(0)}%"></i></span>`;
const line = (k, c, label, val, unit, vis) => `<div class="or-line">${ico(k, c)}<span class="or-mid"><span>${label}</span>${vis}</span><b>${esc(val)}${unit ? `<small>${unit}</small>` : ''}</b></div>`;
/* mały wykres ruchu: liczba pakietów w 10 jednominutowych przedziałach */
function spark() {
  const now = Date.now(), bins = new Array(10).fill(0);
  for (const p of R.rxLog) { const k = Math.floor((now - p.ts) / 60000); if (k >= 0 && k < 10) bins[9 - k]++; }
  const max = Math.max(1, ...bins);
  return `<svg class="or-spark" viewBox="0 0 120 26" preserveAspectRatio="none" aria-hidden="true"><path d="${bins.map((v, i) => `${i ? 'L' : 'M'}${(i * 120 / 9).toFixed(1)} ${(23 - (v / max) * 20).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--blue)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

export function renderORadiu() {
  const s = R.self, d = R.dev, on = !!R.connected, dev = ble.device || store.get('device', {}) || {};
  $('orName').textContent = (s && s.name) || dev.name || 'Radio';
  $('orSub').textContent = `${(d && d.model) || 'MeshCore'} · ${on ? 'połączono przez ' + (dev.tcp ? 'WiFi' : 'Bluetooth') : 'rozłączono'}`;
  $('orSub').style.color = on ? 'var(--good)' : '';
  const pct = myBattPct(R.battMv), max = (d && d.maxContacts) || 0, n = R.contacts.size;
  $('orBatt').innerHTML = `<div class="or-batt-top">${ico('batt', 'g')}<span class="or-mid"><small>Bateria</small><b class="or-big">${pct == null ? '—' : pct}<small>%</small></b></span><b class="or-volt">${R.battMv ? nf(R.battMv / 1000, 2) + ' V' : ''}</b></div>${bar(pct || 0, 'g')}`;
  const air = airtimePct(), p = R.pkts, chs = [...C.channels.values()].filter((c) => c.dupOf == null).length, maxCh = (d && d.maxChannels) || 0;
  const noisePct = R.noise != null ? ((R.noise + 130) / 50) * 100 : 0; // −130 … −80 dBm
  $('orLive').innerHTML = line('contacts', 'o', 'Kontakty', String(n), max ? `/ ${max}` : '', bar(max ? (n / max) * 100 : 0, 'o'))
    + line('ch', 'p', 'Kanały', String(chs), maxCh ? `/ ${maxCh}` : '', bar(maxCh ? (chs / maxCh) * 100 : 0, 'p'))
    + line('near', 'b', 'W zasięgu teraz', on ? String(nearCount()) : '—', '', '<small>słyszane bezpośrednio</small>')
    + line('noise', 'g', 'Szum tła', R.noise != null ? minus(R.noise) : '—', R.noise != null ? 'dBm' : '', bar(noisePct, 'g'))
    + line('pkts', 'b', 'Pakiety', on ? String(packetsPerMin()) : '—', '/min', spark())
    + line('air', 'y', 'Zajętość eteru', air == null ? '—' : nf(air, 0), air == null ? '' : '%', bar(air || 0, 'y'))
    + line('up', 'p', 'Czas pracy', R.uptime ? uptime(R.uptime) : '—', '', '<small>od ostatniego restartu</small>');
  const arrow = (d, c) => `<span class="tic tic-${c}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg></span>`;
  $('orTraffic').innerHTML = `${arrow('M12 4v14M6 12l6 6 6-6', 'g')}<span class="or-tv"><small>Odebrane</small><b>${p ? p.recv.toLocaleString('pl-PL') : '—'}</b></span><span class="grow"></span>${arrow('M12 20V6M6 12l6-6 6 6', 'o')}<span class="or-tv"><small>Wysłane</small><b>${p ? p.sent.toLocaleString('pl-PL') : '—'}</b></span>`;
  for (const b of $('orQuick').children) b.disabled = !on && b.dataset.oq !== 'edit';
  $('orRadio').innerHTML = s ? row('Preset', o.preset(s) === 'SF6' ? 'SF6 — MeshCore Płd.' : o.preset(s)) + row('Częstotliwość', nf(s.freqKhz / 1000, 3) + ' MHz') + row('Pasmo · SF · CR', `${nf(s.bwHz / 1000, 1)} kHz · ${s.sf} · 4/${s.cr}`)
    + row('Moc nadawania', `${s.txPower} dBm`, s.txMax ? `maks. ${s.txMax} dBm` : '') + row('Hash ścieżki', d && d.pathBytes ? `${d.pathBytes} ${d.pathBytes === 1 ? 'bajt' : 'bajty'}` : '—')
    + `<button class="srow" data-region><span class="sn">Region</span><span class="sv">${esc(o.region() || (on ? 'sprawdź' : ''))}</span><span class="chev" aria-hidden="true">›</span></button>` : '<p class="empty">Połącz radio, żeby zobaczyć parametry.</p>';
  $('orDev').innerHTML = row('Model', (d && d.model) || '—') + row('Firmware', (d && d.version) || '—', (d && d.build) || '')
    + row('Klucz publiczny', s && s.pubKey ? `${s.pubKey.slice(0, 8)}…${s.pubKey.slice(-8)}` : '—') + row('Kontakty', max ? `${n} z ${max}` : String(n)) + row('Kanały', d && d.maxChannels ? `${chs} z ${d.maxChannels}` : String(chs));
  const w = store.get('wifiLast', null);
  $('orConn').innerHTML = row('Rodzaj', on ? (dev.tcp ? 'WiFi' : 'Bluetooth') : 'brak połączenia') + (dev.tcp && dev.tcp.host ? row('Adres', `${dev.tcp.host}:${dev.tcp.port || 5000}`) : '')
    + (R.otherApp && Date.now() - R.otherApp < 600000 ? '<p class="banner" style="margin:10px 14px"><b>Inna aplikacja też rozmawia z tym radiem.</b> Radio wysyła odpowiedzi do wszystkich połączonych aplikacji, więc dane mogą się mieszać. Zostaw połączoną tylko jedną.</p>' : '')
    + (w && w.ip ? row('WiFi radia', `${w.ssid ? w.ssid + ' · ' : ''}${w.ip}`) : '') + (on && since ? row('Połączono', new Date(since).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })) : '');
  const [ct, cs] = clockTxt(), bad = clock && Math.abs(clock.diff) > 5;
  $('orTime').innerHTML = row('Pozycja', s && s.hasPos ? `${nf(Math.abs(s.lat), 4)} ${s.lat >= 0 ? 'N' : 'S'} · ${nf(Math.abs(s.lon), 4)} ${s.lon >= 0 ? 'E' : 'W'}` : 'brak', o.loc())
    + `<div class="r"><span class="k">Zegar radia<small id="orClockS" style="${bad ? 'color:var(--bad)' : clock ? 'color:var(--good)' : ''}">${cs || (on ? 'sprawdzam…' : '')}</small></span><span class="v" id="orClockV">${ct}</span>${bad ? '<button class="mini-btn acc" id="orClockFix">Ustaw</button>' : ''}</div>`
    + `<button class="srow" data-go="ustpol"><span class="sn">Strefa czasowa (UTC)</span><span class="sv">${tz != null ? `UTC${tz >= 0 ? '+' : '−'}${Math.abs(tz)}` : on ? 'ustaw' : ''}</span><span class="chev" aria-hidden="true">›</span></button>`;
  $('orLinks').innerHTML = link('radio', 'Nazwa i radio', s ? o.preset(s) : '') + link('ustlok', 'Lokalizacja i udostępnianie', o.loc()) + link('ustpol', 'Połączenie i bezpieczeństwo', dev.tcp ? 'WiFi' : 'Bluetooth') + link('ustwifi', 'WiFi radia', w && w.ip ? w.ip : '')
    + (testFeatures() && on && !dev.tcp ? link('fwradio', 'Firmware radia', (d && d.version) || '') : '');
}

async function load() {
  if (!R.connected) return;
  await pollRadioFull().catch(() => {});
  try { const c = await getRadioTime(); clock = { ...c, at: Date.now() }; } catch { /* starsze radio */ }
  if (tz == null) { try { tz = await getTz(); } catch { tz = null; } }
  if (!o.region()) { try { await o.loadRegion(); } catch { /* starsze radio */ } }
  if (o.current() === 'oradiu') renderORadiu();
}
export function openORadiu() {
  renderORadiu(); load();
  clearInterval(tick);
  tick = setInterval(() => {
    if (o.current() !== 'oradiu') { clearInterval(tick); return; }
    const v = $('orClockV'); if (v && clock) v.textContent = clockTxt()[0];
  }, 1000);
}
export function initORadiu(opts) {
  o = { ...o, ...opts };
  radio.on('change', () => { if (o.current() === 'oradiu') renderORadiu(); });
  $('orQuick').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-oq]'); if (!b || b.disabled) return;
    try {
      if (b.dataset.oq === 'advert') return o.advert();
      if (b.dataset.oq === 'edit') return o.go('radio');
      if (b.dataset.oq === 'reboot') { if (!confirm('Uruchomić radio ponownie? Połączenie zostanie na chwilę przerwane.')) return; await rebootRadio(); o.toast('Radio uruchamia się ponownie'); }
      if (b.dataset.oq === 'off') { if (!confirm('Wyłączyć radio? Włączysz je przyciskiem na urządzeniu.')) return; await powerOff(); o.toast('Wysłano polecenie wyłączenia'); }
    } catch (err) { o.toast(err.message || String(err)); }
  });
  $('orTime').addEventListener('click', async (e) => {
    if (!e.target.closest('#orClockFix')) return;
    try { await syncTime(); const c = await getRadioTime(); clock = { ...c, at: Date.now() }; o.toast('Zegar radia ustawiony z telefonu'); renderORadiu(); } catch (err) { o.toast(err.message || String(err)); }
  });
}
