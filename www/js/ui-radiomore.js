/* MeshSpeed — etap 3: region (zasięg floodu), konsola poleceń radia, kopia konfiguracji (zapis i odczyt). */
import { radio, R, cli, getRegion, setRegion, getTz, addContactManual, setFavourite } from './radio.js';
import { C } from './chat.js';
import { applyConfig } from './ui-setup.js';
import { $, esc, store, plural } from './util.js';

let o = { go: () => {}, toast: () => {}, current: () => '', open: () => {}, close: () => {} };
const Cap = window.Capacitor;
const NATIVE = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());

/* ---------- region ---------- */
let region; // undefined = nie sprawdzono, null = brak, {name}
export const regionShort = () => (region === undefined ? '' : region ? region.name : 'brak');
export async function loadRegion() { try { region = await getRegion(); } catch { region = undefined; throw new Error('to radio nie obsługuje regionów'); } return region; }
radio.on('ready', () => { region = undefined; });
async function openRegion() {
  $('rgNow').textContent = 'sprawdzam…'; $('rgName').value = '';
  o.open('sheetRegion');
  try { await loadRegion(); $('rgNow').textContent = region ? region.name : 'brak — wiadomości idą bez regionu'; $('rgName').value = region ? region.name : ''; }
  catch (e) { $('rgNow').textContent = e.message; }
}
async function saveRegion(name) {
  try { region = await setRegion(name); o.toast(region ? `Region zapisany: ${region.name}` : 'Region wyczyszczony'); o.close(); radio.emit('change'); }
  catch (e) { o.toast(e.message); }
}

/* ---------- konsola radia ---------- */
const QUICK = ['ver', 'get name', 'get radio', 'get tx', 'clock', 'get tz.offset', 'get wifi.status', 'get wifi.ip'];
const log = [];
function renderKonsola() {
  $('ksOut').innerHTML = log.length ? log.map((l) => `<span class="${l.dir}">${l.dir === 'out' ? '&gt; ' : ''}${esc(l.text)}</span>`).join('') : `<span class="e" style="color:var(--muted)">${R.connected ? 'Wpisz polecenie albo wybierz z listy poniżej.' : 'Połącz radio, żeby wysyłać polecenia.'}</span>`;
  $('ksOut').scrollTop = $('ksOut').scrollHeight;
  $('ksBtn').disabled = !R.connected;
}
async function runCmd(cmd) {
  cmd = String(cmd || '').trim(); if (!cmd) return;
  if (/^(erase|factory|poweroff|reboot)/i.test(cmd) && !confirm(`Wysłać do radia polecenie „${cmd}”?`)) return;
  log.push({ dir: 'out', text: cmd }); renderKonsola();
  try { const r = await cli(cmd); log.push({ dir: 'in', text: r || '(pusta odpowiedź)' }); } catch (e) { log.push({ dir: 'err', text: e.message }); }
  if (log.length > 200) log.splice(0, log.length - 200);
  renderKonsola();
}
export function openKonsola() { renderKonsola(); }

/* ---------- kopia konfiguracji ---------- */
const APP_KEYS = ['sendOpts', 'chatOpts', 'chatMeta', 'msgSignal', 'notifMode', 'nearMin', 'logRows', 'rptAutoClock', 'quick'];
export async function buildBackup() {
  const s = R.self, d = R.dev;
  let tz = null, reg = null;
  try { tz = await getTz(); } catch { tz = null; }
  try { reg = await getRegion(); } catch { reg = null; }
  const settings = {}; for (const k of APP_KEYS) { const v = store.get(k, undefined); if (v !== undefined) settings[k] = v; }
  const wall = store.get('wall', null); if (wall) settings.wall = wall.kind === 'photo' ? { ...wall, kind: 'grafit' } : wall;
  return {
    app: 'MeshSpeed', v: 1, created: new Date().toISOString(), name: (s && s.name) || '',
    radio: s ? { freqKhz: s.freqKhz, bwHz: s.bwHz, sf: s.sf, cr: s.cr, pathBytes: (d && d.pathBytes) || 0, txPower: s.txPower } : null,
    region: reg ? reg.name : null, tz,
    channels: [...C.channels.values()].filter((c) => c.dupOf == null).map((c) => ({ name: c.name, secret: c.secret })),
    contacts: [...R.contacts.values()].map((c) => ({ pubKey: c.pubKey, name: c.name || '', type: c.type || 1, fav: (c.flags & 1) === 1 })),
    settings,
  };
}
export async function exportBackup() {
  if (!R.connected) return o.toast('Najpierw połącz radio');
  if (!confirm('Kopia zawiera klucze kanałów prywatnych. Każdy, kto dostanie ten plik, przeczyta te kanały. Zapisać kopię?')) return;
  const data = await buildBackup(), text = JSON.stringify(data, null, 1);
  const fname = `meshspeed-${(data.name || 'radio').replace(/[^\p{L}\p{N}_-]+/gu, '_')}-${data.created.slice(0, 10)}.json`;
  $('bkText').value = text;
  try {
    const file = new File([text], fname, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Kopia konfiguracji MeshSpeed' }); return o.toast('Kopia przekazana'); }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  if (!NATIVE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = fname; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return o.toast(`Zapisano plik ${fname}`);
  }
  try { await navigator.clipboard.writeText(text); o.toast('Ten telefon nie pozwala zapisać pliku z aplikacji — kopia jest w schowku i w polu poniżej'); }
  catch { o.toast('Kopia jest w polu poniżej — zaznacz i skopiuj'); }
}
let incoming = null;
function readBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('to nie jest plik kopii MeshSpeed'); }
  if (!d || d.app !== 'MeshSpeed' || !Array.isArray(d.channels)) throw new Error('to nie jest plik kopii MeshSpeed');
  d.channels = d.channels.filter((c) => c && typeof c.name === 'string' && /^[0-9a-f]{32}$/i.test(c.secret || '')).map((c) => ({ name: c.name.slice(0, 31), secret: c.secret.toLowerCase() }));
  d.contacts = (Array.isArray(d.contacts) ? d.contacts : []).filter((c) => c && /^[0-9a-f]{64}$/i.test(c.pubKey || '')).map((c) => ({ pubKey: c.pubKey.toLowerCase(), name: String(c.name || '').slice(0, 31), type: [1, 2, 3, 4].includes(c.type) ? c.type : 1, fav: !!c.fav }));
  return d;
}
function showIncoming(d) {
  incoming = d;
  const miss = d.contacts.filter((c) => !R.contacts.has(c.pubKey)).length;
  $('bkIn').hidden = false;
  $('bkInInfo').innerHTML = `<div class="r"><span class="k">Kopia</span><span class="v">${esc(d.name || '—')} · ${esc((d.created || '').slice(0, 10))}</span></div>`
    + `<label class="r"><span class="k">Kanały i parametry radia<small>${d.channels.length} ${plural(d.channels.length, 'kanał', 'kanały', 'kanałów')}${d.radio ? ` · ${(d.radio.freqKhz / 1000).toFixed(3)} MHz SF${d.radio.sf}` : ''} — zobaczysz listę zmian przed zapisem</small></span><input type="checkbox" id="bkCh" checked></label>`
    + `<label class="r"><span class="k">Kontakty<small>${d.contacts.length} w kopii, ${miss} brakuje w radiu (bez pozycji i tras — wrócą z advertami)</small></span><input type="checkbox" id="bkCt" ${miss ? 'checked' : 'disabled'}></label>`
    + `<label class="r"><span class="k">Region<small>${d.region ? esc(d.region) : 'brak w kopii'}</small></span><input type="checkbox" id="bkRg" ${d.region ? 'checked' : 'disabled'}></label>`
    + `<label class="r"><span class="k">Ustawienia aplikacji<small>wysyłka, czaty, dźwięk, wygląd</small></span><input type="checkbox" id="bkSt" ${d.settings && Object.keys(d.settings).length ? 'checked' : 'disabled'}></label>`;
}
async function applyIncoming() {
  const d = incoming; if (!d) return;
  if (!R.connected) return o.toast('Najpierw połącz radio');
  const done = [];
  try {
    if ($('bkSt').checked && d.settings) { for (const [k, v] of Object.entries(d.settings)) if (APP_KEYS.includes(k) || k === 'wall') store.set(k, v); done.push('ustawienia aplikacji'); }
    if ($('bkRg').checked && d.region) { await setRegion(d.region); region = { name: d.region }; done.push('region'); }
    if ($('bkCt').checked) {
      let n = 0;
      for (const c of d.contacts) { if (R.contacts.has(c.pubKey)) continue; $('bkGo').textContent = `Dodaję kontakty… ${++n}`; await addContactManual(c.pubKey, c.name, c.type); if (c.fav) await setFavourite(c.pubKey, true).catch(() => {}); }
      if (n) done.push(`${n} ${plural(n, 'kontakt', 'kontakty', 'kontaktów')}`);
    }
  } catch (e) { o.toast('Przerwano: ' + e.message); }
  $('bkGo').textContent = 'Przywróć zaznaczone';
  if (done.length) o.toast('Przywrócono: ' + done.join(', '));
  if ($('bkCh').checked && d.channels.length) applyConfig({ v: 1, name: `Kopia ${d.name || ''}`.trim(), info: (d.created || '').slice(0, 10), radio: d.radio && d.radio.freqKhz ? { freqKhz: d.radio.freqKhz, bwHz: d.radio.bwHz, sf: d.radio.sf, cr: d.radio.cr, pathBytes: d.radio.pathBytes || undefined } : undefined, channels: d.channels });
}

export function initRadioMore(opts) {
  o = { ...o, ...opts };
  document.addEventListener('click', (e) => { if (e.target.closest('[data-region]')) { if (!R.connected) return o.toast('Najpierw połącz radio'); openRegion(); } });
  $('rgSave').addEventListener('click', () => saveRegion($('rgName').value));
  $('rgClear').addEventListener('click', () => saveRegion(''));
  $('ksQuick').innerHTML = QUICK.map((q) => `<button data-q="${q}">${q}</button>`).join('');
  $('ksQuick').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b && R.connected) runCmd(b.dataset.q); });
  const send = () => { const v = $('ksCmd').value; $('ksCmd').value = ''; runCmd(v); };
  $('ksBtn').addEventListener('click', send);
  $('ksCmd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
  radio.on('change', () => { if (o.current() === 'konsola') $('ksBtn').disabled = !R.connected; });
  $('bkExport').addEventListener('click', () => exportBackup().catch((e) => o.toast(e.message)));
  $('bkFileBtn').addEventListener('click', () => $('bkFile').click());
  $('bkFile').addEventListener('change', async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return; try { showIncoming(readBackup(await f.text())); } catch (err) { o.toast(err.message); } });
  $('bkPaste').addEventListener('click', () => { try { showIncoming(readBackup($('bkText').value)); } catch (err) { o.toast(err.message); } });
  $('bkGo').addEventListener('click', () => applyIncoming());
}
