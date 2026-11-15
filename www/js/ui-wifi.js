/* MeshSpeed — WiFi: ustawienia WiFi radia (przez Bluetooth, polecenia tekstowe firmware 1.18+) i łączenie z radiem
 * przez WiFi (TCP, adres IP + port 5000). Zapamiętane radia WiFi: store „wifiRadios”. Tylko aplikacja na telefon. */
import { ble, connect } from './ble.js';
import { R, radio, wifiInfo, wifiSave, wifiClear, wifiPwd, rebootRadio } from './radio.js';
import { $, esc, store } from './util.js';

let toast = alert, go = () => {}, openSheet = () => {}, closeSheets = () => {};
export function initWifiUi(o) { ({ toast, go, openSheet, closeSheets } = o); }

/* ---------- zapamiętane radia WiFi ---------- */
const radios = () => store.get('wifiRadios', []);
function remember(host, port, name) {
  const l = radios().filter((r) => !(r.host === host && r.port === port));
  l.unshift({ host, port, name: name || host, ts: Date.now() });
  store.set('wifiRadios', l.slice(0, 8));
}
const WIFI_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"/></svg>';

/* ---------- ekran „Połącz radio”: sekcja WiFi ---------- */
export function renderPairWifi() {
  const ok = ble.tcpAvailable();
  $('pairWifi').hidden = !ok;
  if (!ok) return;
  $('wifiList').innerHTML = radios().map((r, i) => `<div class="dev" data-wf="${i}" role="button" tabindex="0"><span class="wf">${WIFI_ICON}</span><span class="n"><b>${esc(r.name)}</b><span>${esc(r.host)}:${r.port}</span></span><button class="del" data-wfdel="${i}" aria-label="Usuń z listy">×</button></div>`).join('');
}
async function connectWifi(host, port, name) {
  closeSheets();
  toast(`Łączę z ${host}:${port}…`);
  try {
    await connect({ id: `tcp:${host}:${port}`, name: name || host, tcp: { host, port } });
    remember(host, port, name);
    go('pulpit');
  } catch (e) {
    toast('Nie udało się połączyć przez WiFi: ' + ((e && e.message) || e) + '. Sprawdź adres i czy telefon jest w tej samej sieci.');
  }
}
$('wifiList').addEventListener('click', (e) => {
  const d = e.target.closest('[data-wfdel]');
  if (d) { const l = radios(); l.splice(+d.dataset.wfdel, 1); store.set('wifiRadios', l); renderPairWifi(); return; }
  const b = e.target.closest('[data-wf]');
  if (!b) return;
  const r = radios()[+b.dataset.wf];
  if (r) connectWifi(r.host, r.port, r.name);
});
$('btnWifi').addEventListener('click', () => {
  const last = radios()[0];
  $('wfHost').value = last ? last.host : ''; $('wfPort').value = last ? last.port : 5000; $('wfName').value = last ? last.name : '';
  openSheet('sheetWifi');
});
$('wfGo').addEventListener('click', () => {
  const host = $('wfHost').value.trim().replace(',', '.'), port = +$('wfPort').value || 5000, name = $('wfName').value.trim();
  if (!/^[a-z0-9.-]{3,}$/i.test(host)) return toast('Podaj adres IP radia, np. 192.168.1.47');
  if (!(port > 0 && port < 65536)) return toast('Nieprawidłowy port');
  connectWifi(host, port, name);
});

/* ---------- Ustawienia → WiFi radia ---------- */
let info = null, on = false, busy = false;
const row = (k, v, sub = '', col = '') => `<div class="r"><span class="k">${k}${sub ? `<small>${sub}</small>` : ''}</span><span class="v"${col ? ` style="color:${col}"` : ''}>${v}</span></div>`;
function msg(t) { $('uwBody').hidden = true; $('uwMsg').hidden = false; $('uwMsg').textContent = t; }
function draw() {
  $('uwMsg').hidden = true; $('uwBody').hidden = false;
  $('uwOn').setAttribute('aria-checked', String(on));
  $('uwState').innerHTML = row('Połączenie z siecią', info.connected ? '● połączono' : info.enabled && info.ssid ? '○ brak połączenia' : '○ wyłączone', '', info.connected ? 'var(--good)' : '')
    + row('Adres IP radia', info.ip ? `<span class="mono">${esc(info.ip)}</span>` : '—', info.ip ? 'zapisany do „Połącz przez WiFi”' : 'pojawi się, gdy radio połączy się z siecią')
    + row('Port', '<span class="mono">5000</span>');
}
export async function renderUstWifi() {
  $('uwSub').textContent = R.self ? `${R.self.name} · przez ${ble.device && ble.device.tcp ? 'WiFi' : 'Bluetooth'}` : '';
  if (!R.connected) return msg('Połącz radio, żeby ustawić WiFi.');
  if (busy) return;
  busy = true;
  msg('Czytam ustawienia WiFi z radia…');
  try {
    info = await wifiInfo();
    if (!info) return msg('To radio nie ma WiFi w firmware. Potrzebny jest MeshCore 1.18 lub nowszy na płytce z WiFi (np. Heltec V3/V4, RAK3112, Xiao S3).');
    on = info.enabled;
    $('uwSsid').value = info.ssid; $('uwPwd').value = ''; $('uwPwd').type = 'password'; $('uwShow').textContent = 'Pokaż';
    if (info.ip) remember(info.ip, 5000, R.self ? R.self.name : info.ip);
    store.set('wifiLast', { ssid: info.ssid, ip: info.ip, connected: info.connected });
    draw();
  } catch (e) { msg(e.message); } finally { busy = false; }
}
export const wifiShort = () => { const w = store.get('wifiLast', null); return w && w.ip ? w.ip : ''; };
$('uwOn').addEventListener('click', () => { on = !on; $('uwOn').setAttribute('aria-checked', String(on)); });
$('uwShow').addEventListener('click', async () => {
  const p = $('uwPwd');
  if (p.type === 'text') { p.type = 'password'; $('uwShow').textContent = 'Pokaż'; return; }
  if (!p.value) { try { p.value = await wifiPwd(); } catch (e) { return toast(e.message); } }
  p.type = 'text'; $('uwShow').textContent = 'Ukryj';
});
$('uwSave').addEventListener('click', async () => {
  if (!R.connected || !info) return toast('Najpierw połącz radio');
  const ssid = $('uwSsid').value.trim(), pwd = $('uwPwd').value;
  if (on && !ssid) return toast('Podaj nazwę sieci WiFi');
  if (new TextEncoder().encode(ssid).length > 32) return toast('Nazwa sieci jest za długa (maks. 32 znaki)');
  if (pwd && new TextEncoder().encode(pwd).length > 63) return toast('Hasło jest za długie (maks. 63 znaki)');
  if (on && ssid !== info.ssid && !pwd && !confirm('Zmieniasz sieć, a hasło zostaje puste (bez zmian). Zapisać mimo to?')) return;
  if (ble.device && ble.device.tcp && !confirm('Jesteś połączony przez WiFi. Po zmianie sieci radio może być nieosiągalne — wtedy połącz się przez Bluetooth. Kontynuować?')) return;
  $('uwSave').disabled = true;
  try {
    await wifiSave({ ssid: ssid !== info.ssid ? ssid : null, pwd: pwd ? pwd : null, enabled: on });
    toast('Zapisano — radio uruchamia się ponownie');
    await rebootRadio();
  } catch (e) { toast('Nie zapisano: ' + e.message); }
  $('uwSave').disabled = false;
});
$('uwClear').addEventListener('click', async () => {
  if (!R.connected || !info) return toast('Najpierw połącz radio');
  if (!confirm('Usunąć z radia nazwę i hasło sieci WiFi? Radio uruchomi się ponownie.')) return;
  try { await wifiClear(); store.del('wifiLast'); toast('Wyczyszczono — radio uruchamia się ponownie'); await rebootRadio(); } catch (e) { toast('Nie wyczyszczono: ' + e.message); }
});
radio.on('ready', () => { if (!$('scr-ustwifi').hidden) renderUstWifi(); });
