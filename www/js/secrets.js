/* MeshSpeed — hasła (repeaterów, roomów) w bezpiecznym magazynie systemu:
 * iOS — pęk kluczy (Keychain), Android — Keystore (wtyczka capacitor-secure-storage-plugin).
 * W przeglądarce (wersja WWW) — pamięć strony (localStorage), bo przeglądarka nie ma takiego magazynu. */
const C = window.Capacitor;
const NATIVE = !!(C && C.isNativePlatform && C.isNativePlatform());
const Sec = NATIVE && C.registerPlugin ? C.registerPlugin('SecureStoragePlugin') : null;
const K = (key) => 'ms.sec.' + key;

export const secureNative = !!Sec;

export async function getSecret(key) {
  if (Sec) { try { return (await Sec.get({ key: K(key) })).value; } catch { return null; } }
  try { return localStorage.getItem(K(key)); } catch { return null; }
}
export async function setSecret(key, value) {
  if (Sec) { await Sec.set({ key: K(key), value }); return; }
  localStorage.setItem(K(key), value);
}
export async function removeSecret(key) {
  if (Sec) { try { await Sec.remove({ key: K(key) }); } catch { /* nie było */ } return; }
  localStorage.removeItem(K(key));
}
