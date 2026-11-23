/* MeshSpeed — strona „O radiu”: stan na żywo, szybkie akcje i wszystkie dane połączonego radia w jednym miejscu. */
import { ble } from './ble.js';
import { radio, R, nearCount, packetsPerMin, airtimePct, pollRadioFull, getRadioTime, syncTime, rebootRadio, powerOff, getTz } from './radio.js';
import { C } from './chat.js';
import { $, esc, nf, uptime, battPct, store } from './util.js';

let o = { go: () => {}, toast: () => {}, current: () => '', advert: () => {}, preset: () => '', loc: () => '' };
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

function ring(el, { label, val, sub, pct, color }) {
  const c = 2 * Math.PI * 32;
  el.innerHTML = `<div class="dial"><svg width="80" height="80" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="32" fill="none" stroke="rgba(255,255,255,.13)" stroke-width="7"/><circle cx="40" cy="40" r="32" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(c * Math.max(0, Math.min(1, pct))).toFixed(0)} ${c.toFixed(0)}" transform="rotate(-90 40 40)"/></svg><span>${val}</span></div><span class="t">${label}</span><span class="s">${sub}</span>`;
}

export function renderORadiu() {
  const s = R.self, d = R.dev, on = !!R.connected, dev = ble.device || store.get('device', {}) || {};
  $('orName').textContent = (s && s.name) || dev.name || 'Radio';
  $('orSub').textContent = `${(d && d.model) || 'MeshCore'} · ${on ? 'połączono przez ' + (dev.tcp ? 'WiFi' : 'Bluetooth') : 'rozłączono'}`;
  $('orSub').style.color = on ? 'var(--good)' : '';
  const pct = battPct(R.battMv), max = (d && d.maxContacts) || 0, n = R.contacts.size;
  ring($('orRingBatt'), { label: 'Bateria', val: pct == null ? '—' : pct + '%', sub: R.battMv ? nf(R.battMv / 1000, 2) + ' V' : '', pct: (pct || 0) / 100, color: 'var(--good)' });
  ring($('orRingContacts'), { label: 'Kontakty', val: String(n), sub: max ? `z ${max} miejsc` : '', pct: max ? n / max : 0, color: 'var(--accent)' });
  ring($('orRingNear'), { label: 'W zasięgu', val: on ? String(nearCount()) : '—', sub: 'słyszane bezpośrednio', pct: on ? Math.min(1, nearCount() / 10) : 0, color: 'var(--blue)' });
  const air = airtimePct(), p = R.pkts;
  const live = [['Szum', R.noise != null ? minus(R.noise) + ' dBm' : '—'], ['Pakiety/min', on ? String(packetsPerMin()) : '—'], ['Eter', air == null ? '—' : nf(air, 0) + '%'],
    ['Działa', R.uptime ? uptime(R.uptime) : '—'], ['Odebrane', p ? p.recv.toLocaleString('pl-PL') : '—'], ['Wysłane', p ? p.sent.toLocaleString('pl-PL') : '—']];
  $('orLive').innerHTML = live.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('');
  for (const b of $('orQuick').children) b.disabled = !on && b.dataset.oq !== 'edit';
  $('orRadio').innerHTML = s ? row('Preset', o.preset(s) === 'SF6' ? 'SF6 — MeshCore Płd.' : o.preset(s)) + row('Częstotliwość', nf(s.freqKhz / 1000, 3) + ' MHz') + row('Pasmo · SF · CR', `${nf(s.bwHz / 1000, 1)} kHz · ${s.sf} · 4/${s.cr}`)
    + row('Moc nadawania', `${s.txPower} dBm`, s.txMax ? `maks. ${s.txMax} dBm` : '') + row('Hash ścieżki', d && d.pathBytes ? `${d.pathBytes} ${d.pathBytes === 1 ? 'bajt' : 'bajty'}` : '—') : '<p class="empty">Połącz radio, żeby zobaczyć parametry.</p>';
  const chs = [...C.channels.values()].filter((c) => c.dupOf == null).length;
  $('orDev').innerHTML = row('Model', (d && d.model) || '—') + row('Firmware', (d && d.version) || '—', (d && d.build) || '')
    + row('Klucz publiczny', s && s.pubKey ? `${s.pubKey.slice(0, 8)}…${s.pubKey.slice(-8)}` : '—') + row('Kontakty', max ? `${n} z ${max}` : String(n)) + row('Kanały', d && d.maxChannels ? `${chs} z ${d.maxChannels}` : String(chs));
  const w = store.get('wifiLast', null);
  $('orConn').innerHTML = row('Rodzaj', on ? (dev.tcp ? 'WiFi' : 'Bluetooth') : 'brak połączenia') + (dev.tcp && dev.host ? row('Adres', `${dev.host}:${dev.port || 5000}`) : '')
    + (w && w.ip ? row('WiFi radia', `${w.ssid ? w.ssid + ' · ' : ''}${w.ip}`) : '') + (on && since ? row('Połączono', new Date(since).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })) : '');
  const [ct, cs] = clockTxt(), bad = clock && Math.abs(clock.diff) > 5;
  $('orTime').innerHTML = row('Pozycja', s && s.hasPos ? `${nf(Math.abs(s.lat), 4)} ${s.lat >= 0 ? 'N' : 'S'} · ${nf(Math.abs(s.lon), 4)} ${s.lon >= 0 ? 'E' : 'W'}` : 'brak', o.loc())
    + `<div class="r"><span class="k">Zegar radia<small id="orClockS" style="${bad ? 'color:var(--bad)' : clock ? 'color:var(--good)' : ''}">${cs || (on ? 'sprawdzam…' : '')}</small></span><span class="v" id="orClockV">${ct}</span>${bad ? '<button class="mini-btn acc" id="orClockFix">Ustaw</button>' : ''}</div>`
    + (tz != null ? row('Strefa czasowa', `UTC${tz >= 0 ? '+' : '−'}${Math.abs(tz)}`) : '');
  $('orLinks').innerHTML = link('radio', 'Nazwa i radio', s ? o.preset(s) : '') + link('ustlok', 'Lokalizacja i udostępnianie', o.loc()) + link('ustpol', 'Połączenie i bezpieczeństwo', dev.tcp ? 'WiFi' : 'Bluetooth') + link('ustwifi', 'WiFi radia', w && w.ip ? w.ip : '');
}

async function load() {
  if (!R.connected) return;
  await pollRadioFull().catch(() => {});
  try { const c = await getRadioTime(); clock = { ...c, at: Date.now() }; } catch { /* starsze radio */ }
  if (tz == null) { try { tz = await getTz(); } catch { tz = null; } }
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
