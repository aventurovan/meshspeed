/* MeshSpeed — etap 3: region (zasięg floodu), konsola poleceń radia, kopia konfiguracji (zapis i odczyt). */
import { radio, R, cli, getRegion, setRegion, getTz, addContactManual, setFavourite, setTz, exportKey, importKey, applyRadio, rebootRadio } from './radio.js';
import { C } from './chat.js';
import { applyConfig } from './ui-setup.js';
import { $, esc, store, plural } from './util.js';
import { saveFile } from './savefile.js';

let o = { go: () => {}, toast: () => {}, current: () => '', open: () => {}, close: () => {} };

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
    app: 'MeshSpeed', v: 1, created: new Date().toISOString(), name: (s && s.name) || '', pubKey: (s && s.pubKey) || null,
    radio: s ? { freqKhz: s.freqKhz, bwHz: s.bwHz, sf: s.sf, cr: s.cr, pathBytes: (d && d.pathBytes) || 0, txPower: s.txPower } : null,
    region: reg ? reg.name : null, tz,
    channels: [...C.channels.values()].filter((c) => c.dupOf == null).map((c) => ({ name: c.name, secret: c.secret })),
    contacts: [...R.contacts.values()].map((c) => ({ pubKey: c.pubKey, name: c.name || '', type: c.type || 1, fav: (c.flags & 1) === 1 })),
    settings,
  };
}
export async function exportBackup() {
  if (!R.connected) return o.toast('Najpierw połącz radio');
  const withKey = $('bkKeyOut').checked && !$('bkKeyOut').disabled;
  if (!confirm('Kopia zawiera klucze kanałów prywatnych. Każdy, kto dostanie ten plik, przeczyta te kanały. Zapisać kopię?')) return;
  if (withKey && !confirm('Kopia będzie zawierać klucz prywatny radia. Kto dostanie ten plik, może podszyć się pod to radio. Dołączyć klucz?')) return;
  const data = await buildBackup();
  if (withKey) { const k = await exportKey().catch(() => null); if (!k) { keyOk.set(R.self && R.self.pubKey, false); renderKeyOut(); return o.toast('To radio nie wydaje klucza — kopia nie została zapisana'); } data.key = k; }
  const text = JSON.stringify(data, null, 1);
  const fname = `meshspeed-${(data.name || 'radio').replace(/[^\p{L}\p{N}_-]+/gu, '_')}-${data.created.slice(0, 10)}${withKey ? '-z-kluczem' : ''}.json`;
  $('bkText').value = text;
  try {
    const r = await saveFile(fname, text, 'application/json', 'Kopia konfiguracji MeshSpeed');
    if (r === 'shared') o.toast('Wybierz, gdzie zapisać kopię (np. „Zachowaj w Plikach” albo Dysk)');
    if (r === 'downloaded') o.toast(`Zapisano plik ${fname}`);
  } catch (e) {
    if (withKey) return o.toast('Nie udało się zapisać pliku — kopia z kluczem jest w polu poniżej (nie kopiuję jej do schowka)');
    try { await navigator.clipboard.writeText(text); o.toast('Nie udało się zapisać pliku — kopia jest w schowku i w polu poniżej'); }
    catch { o.toast('Kopia jest w polu poniżej — zaznacz i skopiuj'); }
  }
}
/* czy radio wydaje klucz prywatny — pytamy raz na radio, przy wejściu na ekran kopii (odpowiedzi nie przechowujemy) */
const keyOk = new Map();
function renderKeyOut() {
  const pk = R.connected && R.self ? R.self.pubKey : null, st = pk ? keyOk.get(pk) : undefined;
  $('bkKeyOut').disabled = st !== true;
  if (st !== true) $('bkKeyOut').checked = false;
  $('bkKeyOutSub').textContent = !pk ? 'połącz radio' : st === false ? 'to radio nie wydaje klucza' : st === undefined ? 'sprawdzam…' : 'tożsamość radia — do przeniesienia na inne radio';
}
export async function openKopia() {
  renderKeyOut();
  const pk = R.connected && R.self ? R.self.pubKey : null;
  if (!pk || keyOk.has(pk)) return;
  let ok = false; try { ok = !!(await exportKey()); } catch { ok = false; }
  keyOk.set(pk, ok); renderKeyOut();
}
const short8 = (pk) => String(pk || '').slice(0, 8).toUpperCase();
let incoming = null;
function readBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('to nie jest plik kopii MeshSpeed'); }
  if (!d || d.app !== 'MeshSpeed' || !Array.isArray(d.channels)) throw new Error('to nie jest plik kopii MeshSpeed');
  d.channels = d.channels.filter((c) => c && typeof c.name === 'string' && /^[0-9a-f]{32}$/i.test(c.secret || '')).map((c) => ({ name: c.name.slice(0, 31), secret: c.secret.toLowerCase() }));
  d.key = typeof d.key === 'string' && /^[0-9a-f]{128}$/i.test(d.key) && /^[0-9a-f]{64}$/i.test(d.pubKey || '') ? d.key.toLowerCase() : null;
  d.pubKey = /^[0-9a-f]{64}$/i.test(d.pubKey || '') ? d.pubKey.toLowerCase() : null;
  d.name = String(d.name || '').slice(0, 31);
  d.contacts = (Array.isArray(d.contacts) ? d.contacts : []).filter((c) => c && /^[0-9a-f]{64}$/i.test(c.pubKey || '')).map((c) => ({ pubKey: c.pubKey.toLowerCase(), name: String(c.name || '').slice(0, 31), type: [1, 2, 3, 4].includes(c.type) ? c.type : 1, fav: !!c.fav }));
  return d;
}
function showIncoming(d) {
  incoming = d;
  const miss = d.contacts.filter((c) => !R.contacts.has(c.pubKey)).length;
  const sameName = !!(R.self && R.self.name === d.name), sameKey = !!(R.self && d.pubKey && R.self.pubKey === d.pubKey);
  $('bkIn').hidden = false;
  $('bkInInfo').innerHTML = `<div class="r"><span class="k">Kopia</span><span class="v">${esc(d.name || '—')} · ${esc((d.created || '').slice(0, 10))}</span></div>`
    + `<label class="r"><span class="k">Kanały i parametry radia<small>${d.channels.length} ${plural(d.channels.length, 'kanał', 'kanały', 'kanałów')}${d.radio ? ` · ${(d.radio.freqKhz / 1000).toFixed(3)} MHz SF${d.radio.sf}` : ''} — zobaczysz listę zmian przed zapisem</small></span><input type="checkbox" id="bkCh" checked></label>`
    + `<label class="r"><span class="k">Kontakty<small>${d.contacts.length} w kopii, ${miss} brakuje w radiu (bez pozycji i tras — wrócą z advertami)</small></span><input type="checkbox" id="bkCt" ${miss ? 'checked' : 'disabled'}></label>`
    + `<label class="r"><span class="k">Nazwa radia<small>${!d.name ? 'brak w kopii' : sameName ? `${esc(d.name)} — bez zmian` : esc(d.name)}</small></span><input type="checkbox" id="bkNm" ${d.name && !sameName ? '' : 'disabled'}></label>`
    + `<label class="r"><span class="k">Klucz prywatny (tożsamość)<small>${!d.key ? 'brak w kopii' : sameKey ? 'to samo radio — bez zmian' : `radio przejmie adres ${short8(d.pubKey)} · restart radia`}</small></span><input type="checkbox" id="bkKy" ${d.key && !sameKey ? '' : 'disabled'}></label>`
    + `<label class="r"><span class="k">Region<small>${d.region ? esc(d.region) : 'brak w kopii'}</small></span><input type="checkbox" id="bkRg" ${d.region ? 'checked' : 'disabled'}></label>`
    + `<label class="r"><span class="k">Ustawienia aplikacji<small>wysyłka, czaty, dźwięk, wygląd</small></span><input type="checkbox" id="bkSt" ${d.settings && Object.keys(d.settings).length ? 'checked' : 'disabled'}></label>`;
}
const W = (ms) => new Promise((r) => setTimeout(r, ms));
function askKey() {
  const d = incoming; if (!d) return;
  if (!R.connected) return o.toast('Najpierw połącz radio');
  if (!$('bkKy').checked) return applyIncoming(false);
  $('bkKyNow').textContent = `${(R.self && R.self.name) || '—'} · ${short8(R.self && R.self.pubKey)}`;
  $('bkKyNew').textContent = `${$('bkNm').checked ? d.name : (R.self && R.self.name) || '—'} · ${short8(d.pubKey)}`;
  o.open('sheetBkKey');
}
/* klucz na końcu: po kanałach (arkusz zmian) i reszcie, bo po nim radio się restartuje */
async function moveKey(d) {
  for (let t = 0; t < 1200 && !$('sheetSetup').hidden; t++) await W(500);
  if (!R.connected) return o.toast('Klucz nieprzeniesiony — radio rozłączone');
  try {
    await importKey(d.key);
    try { await rebootRadio(); } catch { /* restart rozłącza */ }
    keyOk.clear();
    o.toast(`Klucz przeniesiony — radio restartuje się jako ${short8(d.pubKey)}. Stare radio wyłącz albo nadaj mu nowy klucz.`);
  } catch (e) { o.toast('Klucz nieprzeniesiony: ' + (/odrzuci/.test(e.message) ? 'radio nie przyjmuje klucza' : e.message)); }
}
async function applyIncoming(withKey) {
  const d = incoming; if (!d) return;
  if (!R.connected) return o.toast('Najpierw połącz radio');
  const done = [];
  try {
    if ($('bkSt').checked && d.settings) { for (const [k, v] of Object.entries(d.settings)) if (APP_KEYS.includes(k) || k === 'wall') store.set(k, v); done.push('ustawienia aplikacji'); }
    if ($('bkRg').checked && d.region) { await setRegion(d.region); region = { name: d.region }; done.push('region'); }
    if ($('bkRg').checked && typeof d.tz === 'number') { try { await setTz(d.tz); done.push('strefa czasowa'); } catch { /* radio bez strefy czasowej */ } }
    if ($('bkCt').checked) {
      let n = 0;
      for (const c of d.contacts) { if (R.contacts.has(c.pubKey)) continue; $('bkGo').textContent = `Dodaję kontakty… ${++n}`; await addContactManual(c.pubKey, c.name, c.type); if (c.fav) await setFavourite(c.pubKey, true).catch(() => {}); }
      if (n) done.push(`${n} ${plural(n, 'kontakt', 'kontakty', 'kontaktów')}`);
    }
    if ($('bkNm').checked && d.name && R.self) { await applyRadio({ ...R.self, name: d.name }); done.push('nazwa radia'); }
  } catch (e) { o.toast('Przerwano: ' + e.message); withKey = false; }
  $('bkGo').textContent = 'Przywróć zaznaczone';
  if (done.length) o.toast('Przywrócono: ' + done.join(', '));
  if ($('bkCh').checked && (d.channels.length || (d.radio && d.radio.freqKhz))) applyConfig({ v: 1, name: `Kopia ${d.name || ''}`.trim(), info: (d.created || '').slice(0, 10), radio: d.radio && d.radio.freqKhz ? { freqKhz: d.radio.freqKhz, bwHz: d.radio.bwHz, sf: d.radio.sf, cr: d.radio.cr, pathBytes: d.radio.pathBytes || undefined } : undefined, channels: d.channels });
  if (withKey && d.key) moveKey(d);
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
  $('bkGo').addEventListener('click', () => askKey());
  $('bkKyNo').addEventListener('click', () => o.close());
  $('bkKyYes').addEventListener('click', () => { o.close(); applyIncoming(true); });
  radio.on('change', () => { if (o.current() === 'kopia') renderKeyOut(); });
}
