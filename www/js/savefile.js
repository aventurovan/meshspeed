/* MeshSpeed — zapis pliku na telefonie. W aplikacji: plik w pamięci podręcznej + systemowe „Udostępnij”
 * (iPhone: „Zachowaj w Plikach”, Android: Dysk, Pobrane, komunikator). W przeglądarce: udostępnianie albo pobranie. */
const Cap = window.Capacitor;
const NATIVE = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
const FS = NATIVE && Cap.registerPlugin ? Cap.registerPlugin('Filesystem') : null;
const SH = NATIVE && Cap.registerPlugin ? Cap.registerPlugin('Share') : null;
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const cancelled = (e) => e && (e.name === 'AbortError' || /cancel/i.test(e.message || e.errorMessage || ''));

/* Pliki z pamięci podręcznej (kopie z kluczami kanałów, klucze repeaterów) kasujemy 10 minut po udostępnieniu
 * i przy starcie aplikacji — systemowe „Udostępnij” wraca, zanim druga aplikacja skończy czytać, więc nie od razu. */
const KEEP_MS = 10 * 60000, LS = 'ms.expFiles';
const pending = () => { try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch { return []; } };
async function sweep(all) {
  if (!FS) return;
  const left = [];
  for (const f of pending()) {
    if (all || Date.now() - f.at >= KEEP_MS) { try { await FS.deleteFile({ path: f.name, directory: 'CACHE' }); } catch { /* już go nie ma */ } }
    else left.push(f);
  }
  try { localStorage.setItem(LS, JSON.stringify(left)); } catch { /* brak miejsca */ }
}
function track(name) {
  const l = pending().filter((f) => f.name !== name); l.push({ name, at: Date.now() });
  try { localStorage.setItem(LS, JSON.stringify(l)); } catch { /* brak miejsca */ }
  setTimeout(() => sweep(false), KEEP_MS + 1000);
}
sweep(true); // start aplikacji: nic z poprzedniej sesji nie zostaje

/* data: tekst albo Uint8Array/ArrayBuffer. Wynik: 'shared' | 'downloaded' | 'cancel' */
export async function saveFile(name, data, mime = 'application/octet-stream', title = name) {
  const bin = typeof data !== 'string', u8 = bin ? (data instanceof Uint8Array ? data : new Uint8Array(data)) : null;
  if (FS && SH) {
    const w = await FS.writeFile(bin ? { path: name, data: b64(u8), directory: 'CACHE' } : { path: name, data, directory: 'CACHE', encoding: 'utf8' });
    track(name);
    try { await SH.share({ title, dialogTitle: title, files: [w.uri] }); return 'shared'; }
    catch (e) { if (cancelled(e)) return 'cancel'; throw e; }
  }
  const file = new File([bin ? u8 : data], name, { type: mime });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title }); return 'shared'; } }
  catch (e) { if (cancelled(e)) return 'cancel'; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'downloaded';
}
