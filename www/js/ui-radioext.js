/* MeshSpeed — pozostałe ustawienia radia: lokalizacja i telemetria, połączenie i bezpieczeństwo, informacje. */
import { R, setOther, setGpsEnabled, setLatLon, setPin, syncTime, rebootRadio, factoryReset, powerOff, getTz, setTz } from './radio.js';
import { ble, disconnect } from './ble.js';
import { parseCoords } from './los.js';
import { $, esc, nf, uptime } from './util.js';

let toast = alert;
export function initRadioExt(o) { ({ toast } = o); }

const sel = (id, opts, cur, dis = false) => `<select id="${id}" ${dis ? 'disabled' : ''}>${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
const row = (k, sub, ctrl) => `<div class="r"><span class="k">${k}${sub ? `<small>${sub}</small>` : ''}</span>${ctrl}</div>`;
const need = () => { if (!R.connected || !R.self) { toast('Najpierw połącz radio'); return false; } return true; };
const TEL = [[0, 'nikt'], [1, 'kontakty z uprawnieniem'], [2, 'wszyscy']];

/* ---------- lokalizacja i telemetria ---------- */
export function locShort() { const s = R.self; return s ? (s.advertLocPolicy ? 'udostępniam pozycję' : 'nie udostępniam') : ''; }
export function renderUstLok() {
  const s = R.self;
  if (!s) { $('ulPos').innerHTML = '<p class="empty pad">Połącz radio.</p>'; $('ulTel').innerHTML = ''; return; }
  const tm = s.telemetryModes || 0;
  $('ulPos').innerHTML = row('Pozycja w advercie', 'czy inni widzą Twój węzeł na mapie', sel('ulAdv', [[0, 'nie udostępniaj'], [1, 'udostępniaj']], s.advertLocPolicy))
    + (R.gpsVar !== undefined ? row('GPS radia', R.gpsVar === '1' ? (s.hasPos ? 'fix · ' + s.lat.toFixed(5) + ', ' + s.lon.toFixed(5) : 'brak fix') : 'wyłączony', `<button class="switch" role="switch" aria-label="GPS radia" aria-checked="${R.gpsVar === '1'}" id="ulGps"></button>`) : row('GPS radia', 'radio nie ma modułu GPS', ''))
    + row('Pozycja ręczna', s.hasPos ? `teraz: ${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}` : 'brak pozycji', '')
    + `<div class="r" style="gap:8px"><input class="search" id="ulCoord" style="flex:1;min-width:0" placeholder="49.8652, 18.9959"><button class="btn" id="ulSet">Ustaw</button><button class="btn" id="ulPhone">Z telefonu</button></div>`;
  $('ulTel').innerHTML = row('Bateria i podstawowe dane', '', sel('ulTb', TEL, tm & 3)) + row('Pozycja', '', sel('ulTl', TEL, (tm >> 2) & 3)) + row('Czujniki (temperatura itp.)', '', sel('ulTe', TEL, (tm >> 4) & 3));
}
async function saveOther() {
  if (!need()) return;
  try {
    await setOther({ advertLoc: +$('ulAdv').value, telemetry: { base: +$('ulTb').value, loc: +$('ulTl').value, env: +$('ulTe').value }, multiAcks: R.self.multiAcks || 0 });
    toast('Zapisano w radiu');
  } catch (e) { toast(e.message); renderUstLok(); }
}
document.addEventListener('change', (e) => { if (['ulAdv', 'ulTb', 'ulTl', 'ulTe'].includes(e.target.id)) saveOther(); });
document.addEventListener('click', async (e) => {
  const id = e.target.id;
  if (id === 'ulGps') { if (!need()) return; try { await setGpsEnabled(R.gpsVar !== '1'); toast(R.gpsVar === '1' ? 'GPS radia włączony' : 'GPS radia wyłączony'); } catch (err) { toast(err.message); } renderUstLok(); }
  if (id === 'ulSet') { if (!need()) return; const c = parseCoords($('ulCoord').value); if (!c) return toast('Wpisz współrzędne, np. 49.8652, 18.9959'); try { await setLatLon(c.lat, c.lon); toast('Pozycja zapisana w radiu'); } catch (err) { toast(err.message); } renderUstLok(); }
  if (id === 'ulPhone') {
    if (!need()) return;
    if (!navigator.geolocation) return toast('Telefon nie udostępnia lokalizacji');
    navigator.geolocation.getCurrentPosition(async (p) => { try { await setLatLon(p.coords.latitude, p.coords.longitude); toast('Pozycja z telefonu zapisana w radiu'); } catch (err) { toast(err.message); } renderUstLok(); },
      () => toast('Nie udało się odczytać pozycji telefonu'), { enableHighAccuracy: true, timeout: 15000 });
  }
  /* ---------- połączenie i bezpieczeństwo ---------- */
  if (id === 'upPinSet') {
    if (!need()) return;
    const v = $('upPin').value.trim(), pin = v === '' ? 0 : +v;
    if (pin !== 0 && !(pin >= 100000 && pin <= 999999)) return toast('PIN musi mieć 6 cyfr (albo puste = domyślny)');
    if (!confirm('Zmienić PIN Bluetooth? Po restarcie radia telefon trzeba będzie sparować ponownie z nowym PIN-em.')) return;
    try { await setPin(pin); toast('PIN zapisany — zacznie działać po restarcie radia'); } catch (err) { toast(err.message); }
    renderUstPol();
  }
  if (id === 'upTime') { if (!need()) return; try { await syncTime(); toast('Czas radia ustawiony z telefonu'); } catch (err) { toast(err.message); } }
  if (id === 'upReboot') { if (!need()) return; if (!confirm('Uruchomić radio ponownie? Połączenie zostanie na chwilę przerwane.')) return; try { await rebootRadio(); toast('Radio uruchamia się ponownie…'); } catch (err) { toast(err.message); } }
  if (id === 'upOff') {
    if (!need()) return;
    if (!confirm('Wyłączyć radio? Włączysz je potem przyciskiem na urządzeniu.')) return;
    try { await powerOff(); toast('Radio się wyłącza'); setTimeout(() => disconnect(), 1200); } catch (err) { toast(err.message); }
  }
  if (id === 'upTzPhone') { const h = Math.round(-new Date().getTimezoneOffset() / 60); try { await setTz(h); toast(`Strefa radia: UTC${h >= 0 ? '+' : ''}${h}`); renderTz(); } catch (err) { toast(err.message); } }
  if (id === 'upFactory') {
    if (!need()) return;
    if (!confirm('Przywrócić ustawienia fabryczne radia? Usunie to wszystkie kontakty, kanały i ustawienia w radiu.')) return;
    if (prompt('Na pewno? Wpisz RESET, żeby potwierdzić.') !== 'RESET') return toast('Anulowano');
    try { await factoryReset(); toast('Radio przywraca ustawienia fabryczne i uruchamia się ponownie'); setTimeout(() => disconnect(), 1500); } catch (err) { toast(err.message); }
  }
  if (id === 'uiCopyKey') { if (!R.self) return; try { await navigator.clipboard.writeText(R.self.pubKey); toast('Skopiowano klucz publiczny'); } catch { toast(R.self.pubKey); } }
});
document.addEventListener('change', async (e) => {
  if (e.target.id === 'upTzSel' && need()) { try { await setTz(+e.target.value); toast('Strefa czasowa zapisana w radiu'); } catch (err) { toast(err.message); renderTz(); } return; }
  if (e.target.id !== 'upAcks' || !need()) return;
  try { await setOther({ advertLoc: R.self.advertLocPolicy || 0, telemetry: { base: R.self.telemetryModes & 3, loc: (R.self.telemetryModes >> 2) & 3, env: (R.self.telemetryModes >> 4) & 3 }, multiAcks: +e.target.value }); toast('Zapisano w radiu'); }
  catch (err) { toast(err.message); }
});
/* strefa czasowa zegara radia — tylko gdy radio jest połączone i firmware (1.18+) zna to ustawienie */
async function renderTz() {
  const box = $('upTz'), lab = $('upTzLabel');
  let tz = null;
  if (R.connected) { try { tz = await getTz(); } catch { tz = null; } }
  box.hidden = lab.hidden = false;
  if (tz == null) {
    box.innerHTML = row('Strefa czasowa (UTC)', R.connected ? 'to radio nie podało strefy — ustawienie wymaga firmware 1.18 lub nowszego' : 'połącz radio, żeby ustawić', '')
      + (R.connected ? '<button class="row-btn" id="upTzPhone">Spróbuj ustawić strefę z telefonu</button>' : '');
    return;
  }
  const opts = Array.from({ length: 27 }, (_, i) => i - 12).map((h) => [h, `UTC${h >= 0 ? '+' : ''}${h}`]);
  box.innerHTML = row('Strefa czasowa (UTC)', 'godzina pokazywana na ekranie radia', sel('upTzSel', opts, tz))
    + '<button class="row-btn" id="upTzPhone">Ustaw strefę z telefonu</button>';
}
export function renderUstPol() {
  const d = R.dev, s = R.self;
  $('upBle').innerHTML = row('Połączenie', ble.state === 'on' ? `${ble.device && ble.device.tcp ? 'WiFi' : 'Bluetooth'} · ${esc((ble.device && ble.device.name) || '')}` : 'rozłączone', '')
    + row('PIN parowania', d && d.pin ? `obecny: ${d.pin}` : 'domyślny z firmware', '')
    + `<div class="r" style="gap:8px"><input class="search" id="upPin" inputmode="numeric" maxlength="6" style="flex:1;min-width:0" placeholder="nowy PIN (6 cyfr) albo puste = domyślny"><button class="btn" id="upPinSet">Zapisz</button></div>`;
  renderTz();
  $('upMsg').innerHTML = row('Dodatkowe potwierdzenia (ACK)', 'więcej kopii potwierdzenia = pewniejsze „Doręczono”, więcej ruchu', sel('upAcks', [[0, 'brak'], [1, '1'], [2, '2']], s ? s.multiAcks || 0 : 0, !s));
}

/* ---------- informacje ---------- */
export function renderUstInfo() {
  const s = R.self, d = R.dev, st = R.storage;
  const rows = [
    ['Nazwa', s && s.name], ['Urządzenie', d && d.model], ['Firmware', d && `${d.version || '?'}${d.build ? ' · ' + d.build : ''}`],
    ['Klucz publiczny', s && `${s.pubKey.slice(0, 8)}…${s.pubKey.slice(-8)}`],
    ['Pamięć', st && st.totalKb ? `${st.usedKb} kB z ${st.totalKb} kB (${Math.round(100 * st.usedKb / st.totalKb)}%)` : null],
    ['Kontakty (maks.)', d && d.maxContacts ? String(d.maxContacts) : null], ['Kanały (maks.)', d && d.maxChannels ? String(d.maxChannels) : null], ['Moc nadawania (maks.)', s && s.txMax ? `${s.txMax} dBm` : null],
    ['Czas pracy', R.uptime != null ? uptime(R.uptime) : null], ['Bateria', R.battMv ? nf(R.battMv / 1000, 2) + ' V' : null],
  ];
  $('uiRows').innerHTML = rows.map(([k, v]) => `<div class="r"><span class="k">${k}</span><span class="v">${esc(v || '—')}</span></div>`).join('');
}
