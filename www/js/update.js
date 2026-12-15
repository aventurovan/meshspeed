/* MeshSpeed — sprawdzanie nowej wersji APK (Android). Lista wersji: meshspeed/apk/index.php?json=1 na hostingu.
 * Sprawdzamy przy starcie i co 6 h; nowa wersja → pasek „Dostępna nowa wersja X · Pobierz”. iOS aktualizuje się przez Signulous. */
import { $, store, esc } from './util.js';

const Cap = window.Capacitor;
export const ANDROID = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && Cap.getPlatform() === 'android');
export const APK_PAGE = 'https://meshcoresouth.pl/meshspeed/apk/';
const verNum = (v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0);
export const newer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

export const U = { latest: null, file: null, checked: 0, error: '' };
let current = '0', onChange = () => {};
export function initUpdate(version, cb) {
  current = version; onChange = cb || onChange;
  if (!ANDROID) return;
  setTimeout(() => check(false), 4000);
  setInterval(() => check(false), 6 * 3600e3);
}
export async function check(manual) {
  try {
    const r = await fetch(APK_PAGE + 'index.php?json=1', { cache: 'no-store' });
    const j = await r.json();
    // odpowiedź serwera traktujemy jak dane niezaufane: wersja to tylko cyfry i kropki, plik to tylko meshspeed-X.Y.Z.apk
    const lat = String(j.latest || ''), file = String((j.files && j.files[0] && j.files[0].file) || '');
    U.latest = /^\d+\.\d+\.\d+$/.test(lat) ? lat : null; U.file = /^meshspeed-\d+\.\d+\.\d+\.apk$/.test(file) ? file : null; U.checked = Date.now(); U.error = '';
    if (U.latest && newer(U.latest, current) && (manual || store.get('updSeen', '') !== U.latest)) showBanner();
  } catch { U.error = 'brak połączenia z serwerem'; }
  onChange();
  return U;
}
export const hasUpdate = () => !!(U.latest && newer(U.latest, current));
export const downloadUrl = () => (U.file ? APK_PAGE + U.file : APK_PAGE);
const openExternal = (url) => { if (!url.startsWith(APK_PAGE)) return; location.href = url; }; // adres spoza aplikacji otwiera przeglądarka telefonu, która pobierze APK

function showBanner() {
  const b = $('updBanner');
  b.innerHTML = `<span>Dostępna nowa wersja <b>${esc(U.latest)}</b> (masz ${esc(current)})</span><button data-upd-get>Pobierz</button><button data-upd-x aria-label="Zamknij">✕</button>`;
  b.hidden = false;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-upd-get]')) openExternal(downloadUrl());
  if (e.target.closest('[data-upd-x]')) { store.set('updSeen', U.latest); $('updBanner').hidden = true; }
  if (e.target.closest('[data-upd-page]')) openExternal(APK_PAGE);
});
