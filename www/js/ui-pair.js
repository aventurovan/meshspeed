/* MeshSpeed — podpowiedź „sparuj ponownie”: radio jest połączone przez Bluetooth, ale nie odpowiada albo odpowiada
 * tylko częściowo (stare parowanie w telefonie po wgraniu firmware), albo system zgłosił błąd parowania przy łączeniu. */
import { ble, connect, disconnect, repair, isPairingError } from './ble.js';
import { radio } from './radio.js';
import { $ } from './util.js';
import { dfuBusy } from './dfu.js';

let toast = alert, openSheet = () => {}, closeSheets = () => {};
export function initPairUi(o) { ({ toast, openSheet, closeSheets } = o); }

const TXT = {
  cisza: 'Połączenie Bluetooth jest, ale radio nie odpowiada na powitanie aplikacji.',
  kontakty: 'Radio odpowiada, ale nie udało się pobrać z niego kontaktów.',
  sync: 'Radio jest połączone, ale nie oddaje wiadomości, które w nim czekają.',
  blad: 'Telefon zgłosił błąd parowania przy łączeniu z radiem.',
};
let shownFor = '';
export function showPairHelp(kind) {
  const dev = ble.device;
  if (!dev || dev.tcp) return; // WiFi nie ma parowania
  if (dfuBusy() || ['scr-rptfw', 'scr-otafix', 'scr-fwusb'].some((id) => { const el = document.getElementById(id); return el && !el.hidden; })) return; // w trakcie wgrywania przez Bluetooth radio odpowiada wolniej — to nie problem z parowaniem
  if (shownFor === dev.id + kind) return; // raz na radio i rodzaj problemu w tej sesji
  shownFor = dev.id + kind;
  $('prText').textContent = `${TXT[kind] || TXT.cisza} Najczęstsza przyczyna: po wgraniu nowego firmware (albo resecie radia) telefon pamięta stare parowanie, którego radio już nie ma.`;
  const android = ble.canRepair();
  $('prHow').textContent = android
    ? '„Sparuj ponownie” usuwa stare parowanie i łączy od nowa — telefon zapyta o kod PIN radia (domyślnie 123456). Jeśli system na to nie pozwoli, otworzą się ustawienia Bluetooth: usuń tam radio z listy i połącz ponownie w aplikacji.'
    : ble.platform === 'ios'
      ? 'Na iPhonie: Ustawienia → Bluetooth → ⓘ przy radiu → „Zapomnij to urządzenie”. Potem wróć tutaj i połącz ponownie — telefon zapyta o kod PIN radia (domyślnie 123456).'
      : 'Usuń radio z listy urządzeń Bluetooth w systemie i połącz ponownie — pojawi się pytanie o kod PIN radia (domyślnie 123456).';
  $('prFix').hidden = !android;
  openSheet('sheetPair');
}
radio.on('link', (kind) => showPairHelp(kind));
ble.on('state', (s) => { if (s === 'off') shownFor = ''; });
export function pairErrorHelp(e) { if (isPairingError(e)) { showPairHelp('blad'); return true; } return false; }

$('prClose').addEventListener('click', () => closeSheets());
$('prRetry').addEventListener('click', async () => {
  const dev = ble.device; closeSheets();
  if (!dev) return;
  try { await disconnect(); await connect({ id: dev.id, name: dev.name }); } catch (e) { toast('Nie udało się połączyć: ' + ((e && e.message) || e)); }
});
$('prFix').addEventListener('click', async () => {
  closeSheets();
  toast('Usuwam stare parowanie…');
  try {
    const r = await repair();
    toast(r === 'ok' ? 'Parowanie usunięte — łączę ponownie' : r === 'settings' ? 'Usuń radio z listy Bluetooth i połącz ponownie w aplikacji' : 'Usuń parowanie w ustawieniach Bluetooth telefonu');
  } catch (e) { toast('Nie udało się połączyć po usunięciu parowania: ' + ((e && e.message) || e)); }
});
