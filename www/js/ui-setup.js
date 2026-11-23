/* MeshSpeed — konfiguracja z linku / kodu QR i udostępnianie.
 *  - konfiguracja sieci: plik na stronie (meshcoresouth.pl/meshspeed/setup/<id>.json, kopia w aplikacji), link …/setup/?id=sf6
 *  - „Udostępnij moją konfigurację”: kanały (+ opcjonalnie parametry radia) zaszyte w linku …/setup/#d=<dane>
 *  - linki oficjalnej aplikacji: meshcore://channel/add?name=&secret=  oraz  meshcore://contact/add?name=&public_key=&type=
 * Przed zapisem zawsze ekran potwierdzenia; aplikacja tylko dodaje brakujące kanały, nie rusza nazwy węzła ani PIN-u. */
import { radio, R, applyRadio, addContactManual } from './radio.js';
import { chat, C, addChannels, hashtagSecret, channelKind, PUBLIC_SECRET, openDm } from './chat.js';
import { $, esc, nf, store } from './util.js';

const SITE = 'https://meshcoresouth.pl/meshspeed/setup/';
let toast = (m) => alert(m), sheets = { open: () => {}, close: () => {} }, openConv = () => {};
export function initSetupUi(o) { ({ toast, openConv } = o); }
export function initSetupSheets(o) { sheets = o; }

/* ---------- kodowanie ---------- */
const b64u = {
  enc: (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (t) => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))),
};
const HEX32 = /^[0-9a-f]{32}$/i, HEX64 = /^[0-9a-f]{64}$/i;
const isHashtag = (n) => /^#[^\s#]{1,31}$/.test(n);

/* pełna konfiguracja → zwarta postać do linku i z powrotem */
function pack(cfg) {
  const o = { v: 1, n: cfg.name || '', c: cfg.channels.map((c) => (c.secret && !isHashtag(c.name) && c.secret !== PUBLIC_SECRET ? [c.name, c.secret] : [c.name])) };
  if (cfg.radio) o.r = [cfg.radio.freqKhz, cfg.radio.bwHz, cfg.radio.sf, cfg.radio.cr, cfg.radio.pathBytes || 0];
  return b64u.enc(JSON.stringify(o));
}
function unpack(d) {
  let o;
  try { o = JSON.parse(b64u.dec(d)); } catch { throw new Error('uszkodzony link konfiguracji'); }
  return normalize({ name: o.n, channels: (o.c || []).map((c) => ({ name: c[0], secret: c[1] })), radio: Array.isArray(o.r) ? { freqKhz: o.r[0], bwHz: o.r[1], sf: o.r[2], cr: o.r[3], pathBytes: o.r[4] || undefined } : null });
}
/* sprawdzenie i uporządkowanie konfiguracji z pliku albo linku */
function normalize(cfg) {
  if (!cfg || typeof cfg !== 'object') throw new Error('nieprawidłowa konfiguracja');
  const out = { name: String(cfg.name || 'Konfiguracja').slice(0, 60), info: cfg.info ? String(cfg.info).slice(0, 200) : '', channels: [], radio: null };
  for (const c of Array.isArray(cfg.channels) ? cfg.channels.slice(0, 40) : []) {
    const name = String((c && c.name) || '').trim().slice(0, 31), secret = c && c.secret ? String(c.secret).toLowerCase() : '';
    if (!name) continue;
    if (secret && !HEX32.test(secret)) throw new Error(`kanał ${name}: zły klucz`);
    if (!secret && name !== 'Public' && !isHashtag(name)) throw new Error(`kanał ${name}: brak klucza`);
    out.channels.push({ name, secret });
  }
  const r = cfg.radio;
  if (r) {
    const f = +r.freqKhz, bw = +r.bwHz, sf = +r.sf, cr = +r.cr, pb = r.pathBytes ? +r.pathBytes : undefined;
    if (!(f >= 150000 && f <= 2500000) || !(bw >= 7000 && bw <= 500000) || !(sf >= 5 && sf <= 12) || !(cr >= 5 && cr <= 8) || (pb && !(pb >= 1 && pb <= 3))) throw new Error('nieprawidłowe parametry radia');
    out.radio = { freqKhz: Math.round(f), bwHz: Math.round(bw), sf, cr, pathBytes: pb };
  }
  if (!out.channels.length && !out.radio) throw new Error('konfiguracja jest pusta');
  return out;
}
async function withSecrets(cfg) {
  for (const c of cfg.channels) if (!c.secret) c.secret = c.name === 'Public' ? PUBLIC_SECRET : await hashtagSecret(c.name.toLowerCase());
  return cfg;
}
/* konfiguracja sieci z pliku: najpierw strona (aktualna), potem kopia dołączona do aplikacji */
export async function loadPreset(id) {
  if (!/^[a-z0-9_-]{1,32}$/.test(id)) throw new Error('nieprawidłowy identyfikator konfiguracji');
  for (const url of [`${SITE}${id}.json`, `./setup/${id}.json`]) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (r.ok) return normalize(await r.json());
    } catch { /* bez sieci — kopia z aplikacji */ }
  }
  throw new Error('nie udało się pobrać konfiguracji');
}

/* ---------- linki ---------- */
const qs = (t) => new URLSearchParams(t.replace(/^[?#]/, ''));
/** rozpoznaje link; zwraca {kind:'setup', cfg} | {kind:'contact', pk, name, type} | null */
export async function parseLink(text) {
  const t = String(text || '').trim();
  let m = t.match(/^meshcore:\/\/channel\/add\/?\?(.+)$/i);
  if (m) {
    const p = qs(m[1]), name = (p.get('name') || '').trim(), secret = (p.get('secret') || '').toLowerCase();
    if (!name || !HEX32.test(secret)) throw new Error('link kanału jest niepełny');
    return { kind: 'setup', cfg: normalize({ name: 'Kanał z linku', channels: [{ name, secret }] }), single: true };
  }
  m = t.match(/^meshcore:\/\/contact\/add\/?\?(.+)$/i);
  if (m) {
    const p = qs(m[1]), pk = (p.get('public_key') || '').toLowerCase();
    if (!HEX64.test(pk)) throw new Error('link kontaktu jest niepełny');
    return { kind: 'contact', pk, name: (p.get('name') || '').trim().slice(0, 31) || 'bez nazwy', type: +(p.get('type') || 1) };
  }
  // meshspeed://setup?id=… | ?d=…   albo   https://…/setup/?id=…#d=…   albo sam #setup=… / #d=…
  let id = null, d = null;
  m = t.match(/^meshspeed:\/\/setup\/?\??([^#]*)(?:#(.*))?$/i) || t.match(/^https?:\/\/[^/]+\/(?:.*\/)?setup\/?(?:index\.html)?\??([^#]*)(?:#(.*))?$/i);
  if (m) { const a = qs(m[1] || ''), h = qs(m[2] || ''); id = a.get('id') || h.get('id') || h.get('setup'); d = a.get('d') || h.get('d'); }
  else if (/^#/.test(t)) { const h = qs(t); id = h.get('setup'); d = h.get('d'); }
  if (d) return { kind: 'setup', cfg: unpack(d) };
  if (id) return { kind: 'setup', cfg: await loadPreset(id), preset: id };
  return null;
}
/** obsługa linku z aparatu, wklejenia albo startu aplikacji; true = rozpoznany */
export async function handleLink(text, quiet = false) {
  let r;
  try { r = await parseLink(text); } catch (e) { toast(e.message); return true; }
  if (!r) { if (!quiet) toast('Nie rozpoznano linku'); return false; }
  if (r.kind === 'contact') { await confirmContact(r); return true; }
  openSetup(await withSecrets(r.cfg), r.single);
  return true;
}

/* ---------- ekran potwierdzenia konfiguracji ---------- */
let pending = null, single = false, wantRadio = true;
const radioTxt = (r) => `${nf(r.freqKhz / 1000, 3)} MHz · ${nf(r.bwHz / 1000, r.bwHz % 1000 ? 1 : 0)} kHz · SF${r.sf} · CR 4/${r.cr}${r.pathBytes ? ` · hash ${r.pathBytes} B` : ''}`;
function radioDiffers(r) {
  const s = R.self, d = R.dev;
  if (!r || !s) return false;
  return Math.abs(s.freqKhz - r.freqKhz) > 5 || s.bwHz !== r.bwHz || s.sf !== r.sf || s.cr !== r.cr || !!(r.pathBytes && d && d.pathBytes && d.pathBytes !== r.pathBytes);
}
function plan(cfg) {
  const have = new Set([...C.channels.values()].map((c) => c.secret));
  const max = (R.dev && R.dev.maxChannels) || 8;
  let free = Math.max(0, max - C.channels.size);
  const rows = cfg.channels.map((c) => {
    if (have.has(c.secret)) return { ...c, state: 'have' };
    if (free > 0) { free--; return { ...c, state: 'add' }; }
    return { ...c, state: 'full' };
  });
  return { rows, toAdd: rows.filter((r) => r.state === 'add'), radio: cfg.radio, radioDiff: radioDiffers(cfg.radio) };
}
export const applyConfig = (cfg) => openSetup(cfg);
function openSetup(cfg, one = false) {
  pending = cfg; single = one; wantRadio = true;
  store.set('setupPending', null);
  renderSetup();
  sheets.open('sheetSetup');
}
function renderSetup() {
  const cfg = pending;
  if (!cfg) return;
  $('suTitle').textContent = single ? 'Dodać kanał?' : `Zastosować konfigurację?`;
  $('suName').textContent = single ? '' : cfg.name + (cfg.info ? ` — ${cfg.info}` : '');
  $('suName').hidden = single;
  if (!R.connected) {
    $('suList').innerHTML = cfg.channels.map((c) => `<div class="r"><span class="k">${esc(c.name)}</span><span class="v">po połączeniu</span></div>`).join('')
      + (cfg.radio ? `<div class="r"><span class="k">Radio<small>${esc(radioTxt(cfg.radio))}</small></span><span class="v">po połączeniu</span></div>` : '');
    $('suNote').textContent = 'Radio nie jest połączone. Połącz radio — aplikacja wróci do tego okna i pokaże, co dokładnie zmieni.';
    $('suApply').textContent = 'Zapamiętaj i połącz radio'; $('suApply').disabled = false;
    return;
  }
  const p = plan(cfg), ST = { have: ['już jest', ''], add: ['dodam', 'var(--good)'], full: ['brak miejsca', 'var(--bad)'] };
  let html = p.rows.map((c) => `<div class="r"><span class="k">${esc(c.name)}<small>${c.name === 'Public' ? 'kanał publiczny' : isHashtag(c.name) ? 'kanał hashtag' : 'kanał prywatny (klucz w linku)'}</small></span><span class="v" style="color:${ST[c.state][1]}">${ST[c.state][0]}</span></div>`).join('');
  if (p.radio) {
    html += p.radioDiff
      ? `<div class="r"><span class="k">Parametry radia<small>teraz: ${esc(radioTxt({ ...R.self, pathBytes: R.dev && R.dev.pathBytes }))}<br>będzie: ${esc(radioTxt(p.radio))}</small></span><button class="switch" role="switch" aria-label="Zmień parametry radia" aria-checked="${wantRadio}" id="suRadio"><i></i></button></div>`
      : `<div class="r"><span class="k">Parametry radia<small>${esc(radioTxt(p.radio))}</small></span><span class="v">bez zmian</span></div>`;
  }
  $('suList').innerHTML = html;
  const nAdd = p.toAdd.length, doRadio = p.radioDiff && wantRadio, full = p.rows.filter((r) => r.state === 'full').length;
  $('suNote').textContent = (!nAdd && !doRadio ? 'Radio ma już tę konfigurację — nie ma nic do zmiany. ' : 'Aplikacja tylko dodaje brakujące kanały. Nie usuwa Twoich kanałów i nie zmienia nazwy węzła ani PIN-u. ')
    + (doRadio ? 'Po zmianie parametrów radio będzie rozmawiać tylko z siecią o tych samych ustawieniach. ' : '')
    + (full ? `Na ${full} ${full === 1 ? 'kanał' : 'kanały'} nie ma już miejsca w radiu. ` : '');
  $('suApply').textContent = !nAdd && !doRadio ? 'Zamknij' : 'Zastosuj';
  $('suApply').disabled = false;
}
async function applySetup() {
  const cfg = pending;
  if (!cfg) return sheets.close();
  if (!R.connected) { store.set('setupPending', pack(cfg)); sheets.close(); toast('Zapamiętano — połącz radio, a wrócę do konfiguracji'); return; }
  const p = plan(cfg), doRadio = p.radioDiff && wantRadio;
  if (!p.toAdd.length && !doRadio) { pending = null; return sheets.close(); }
  $('suApply').disabled = true; $('suApply').textContent = 'Zapisuję…';
  let added = 0;
  try {
    if (p.toAdd.length) {
      const r = await addChannels(p.toAdd.map((c) => ({ name: c.name, secret: c.secret })));
      added = r.slots.length;
      if (r.errors.length) throw new Error(r.errors.join('; '));
    }
    if (doRadio) await applyRadio({ name: R.self.name, txPower: R.self.txPower, freqKhz: cfg.radio.freqKhz, bwHz: cfg.radio.bwHz, sf: cfg.radio.sf, cr: cfg.radio.cr, pathBytes: cfg.radio.pathBytes });
    pending = null; sheets.close();
    toast(`Gotowe${added ? `: dodano ${added} ${added === 1 ? 'kanał' : added < 5 ? 'kanały' : 'kanałów'}` : ''}${doRadio ? `${added ? ' i' : ':'} ustawiono parametry radia` : ''}`);
  } catch (e) {
    toast(`Nie wszystko się udało (${e.message}). Dodano kanałów: ${added}.`);
    renderSetup();
  }
}
$('suApply').addEventListener('click', applySetup);
$('suCancel').addEventListener('click', () => { pending = null; store.set('setupPending', null); sheets.close(); });
$('suList').addEventListener('click', (e) => { if (e.target.closest('#suRadio')) { wantRadio = !wantRadio; renderSetup(); } });
chat.on('channels', () => { if (pending && !$('sheetSetup').hidden) renderSetup(); });
/* konfiguracja zapamiętana przed połączeniem radia → po połączeniu i odczycie kanałów wracamy do potwierdzenia */
radio.on('ready', () => setTimeout(async () => {
  const d = store.get('setupPending', null);
  if (!d || !R.connected) return;
  try { openSetup(await withSecrets(unpack(d))); } catch { store.set('setupPending', null); }
}, 2500));

/* ---------- kontakt z linku ---------- */
async function confirmContact(r) {
  const TYPE = { 1: 'companion', 2: 'repeater', 3: 'room', 4: 'czujnik' };
  if (R.contacts.has(r.pk)) { toast(`${r.name} jest już w kontaktach radia`); return; }
  if (!R.connected) { toast('Najpierw połącz radio, potem otwórz link ponownie'); return; }
  if (!confirm(`Dodać kontakt do radia?\n\n${r.name} (${TYPE[r.type] || 'węzeł'})\nklucz ${r.pk.slice(0, 8)}…${r.pk.slice(-8)}`)) return;
  try {
    const c = await addContactManual(r.pk, r.name, r.type);
    toast(`Dodano kontakt: ${c.name}`);
    if (c.type === 1 || c.type === 3) openConv(openDm(c).key);
  } catch (e) { toast(e.message); }
}

/* ---------- okno z kodem QR ---------- */
function qrSvg(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text, 'Byte'); qr.make();
  const n = qr.getModuleCount(), q = 4;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + q} ${y + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * q} ${n + 2 * q}" shape-rendering="crispEdges" role="img" aria-label="Kod QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
let qrLink = '', qrTitle = '';
export function showQr(title, link, note = '') {
  qrLink = link; qrTitle = title;
  $('qrTitle').textContent = title;
  $('qrNote').textContent = note; $('qrNote').hidden = !note;
  try { $('qrBox').innerHTML = qrSvg(link); $('qrBox').hidden = false; }
  catch { $('qrBox').innerHTML = ''; $('qrBox').hidden = true; $('qrNote').hidden = false; $('qrNote').textContent = (note ? note + ' ' : '') + 'Link jest za długi na kod QR — wyślij go jako tekst.'; }
  $('qrLink').textContent = link;
  $('qrShare').hidden = !navigator.share;
  sheets.open('sheetQr');
}
$('qrCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(qrLink); toast('Skopiowano link'); } catch { toast(qrLink); } });
$('qrShare').addEventListener('click', () => { navigator.share({ title: qrTitle, text: qrLink }).catch(() => {}); });

export const channelLink = (ch) => `meshcore://channel/add?name=${encodeURIComponent(ch.name)}&secret=${ch.secret}`;
export const contactLink = (c) => `meshcore://contact/add?name=${encodeURIComponent(c.name || '').replace(/%20/g, '+')}&public_key=${c.pubKey}&type=${c.type || 1}`;
export function shareChannel(ch) {
  showQr(`Kanał ${ch.name}`, channelLink(ch), channelKind(ch) === 'private' ? 'Uwaga: ten kod zawiera klucz kanału prywatnego. Każdy, kto go zobaczy, może czytać i pisać na tym kanale.' : 'Kod działa w MeshSpeed i w oficjalnej aplikacji MeshCore.');
}
export function shareContact(c, mine = false) {
  showQr(mine ? 'Mój kontakt' : `Kontakt ${c.name}`, contactLink(c), 'Kod działa w MeshSpeed i w oficjalnej aplikacji MeshCore.');
}

/* ---------- Udostępnij moją konfigurację ---------- */
let shSel = new Set(), shRadio = false;
export function openShareConfig() {
  if (!R.connected || !C.channels.size) return toast('Połącz radio, żeby udostępnić konfigurację');
  shSel = new Set([...C.channels.values()].filter((c) => c.dupOf == null && channelKind(c) !== 'private').map((c) => c.idx));
  shRadio = false;
  renderShare();
  sheets.open('sheetShareCfg');
}
function renderShare() {
  const list = [...C.channels.values()].filter((c) => c.dupOf == null).sort((a, b) => a.idx - b.idx);
  const KIND = { public: 'publiczny', hashtag: 'hashtag', private: 'prywatny — kod będzie zawierał klucz' };
  $('shList').innerHTML = list.map((c) => `<div class="r"><span class="k">${esc(c.name)}<small${channelKind(c) === 'private' ? ' style="color:var(--accent)"' : ''}>${KIND[channelKind(c)]}</small></span><button class="switch" role="switch" aria-label="${esc(c.name)}" aria-checked="${shSel.has(c.idx)}" data-sh="${c.idx}"><i></i></button></div>`).join('')
    + (R.self ? `<div class="r"><span class="k">Parametry radia<small>${esc(radioTxt({ ...R.self, pathBytes: R.dev && R.dev.pathBytes }))}</small></span><button class="switch" role="switch" aria-label="Parametry radia" aria-checked="${shRadio}" data-sh="radio"><i></i></button></div>` : '');
  const priv = list.some((c) => shSel.has(c.idx) && channelKind(c) === 'private');
  $('shWarn').hidden = !priv;
  $('shGo').disabled = !shSel.size && !shRadio;
}
$('shList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sh]');
  if (!b) return;
  if (b.dataset.sh === 'radio') shRadio = !shRadio;
  else { const i = +b.dataset.sh; if (shSel.has(i)) shSel.delete(i); else shSel.add(i); }
  renderShare();
});
$('shGo').addEventListener('click', () => {
  const chs = [...C.channels.values()].filter((c) => shSel.has(c.idx)).sort((a, b) => a.idx - b.idx).map((c) => ({ name: c.name, secret: c.secret }));
  const cfg = { name: `Konfiguracja od ${(R.self && R.self.name) || 'MeshSpeed'}`, channels: chs, radio: shRadio && R.self ? { freqKhz: R.self.freqKhz, bwHz: R.self.bwHz, sf: R.self.sf, cr: R.self.cr, pathBytes: (R.dev && R.dev.pathBytes) || undefined } : null };
  const priv = chs.some((c) => !isHashtag(c.name) && c.secret !== PUBLIC_SECRET);
  showQr('Moja konfiguracja', `${SITE}#d=${pack(cfg)}`, priv ? 'Uwaga: kod zawiera klucze kanałów prywatnych. Pokazuj go tylko osobom, które mają do nich należeć.' : 'Druga osoba skanuje kod aparatem telefonu i potwierdza zmiany w MeshSpeed.');
});

/* ---------- wejścia z ekranu „Kanały w radiu” ---------- */
document.addEventListener('click', async (e) => {
  const id = e.target.id;
  if (id === 'cfgNet') { try { openSetup(await withSecrets(await loadPreset('sf6'))); } catch (err) { toast(err.message); } }
  if (id === 'cfgShare') openShareConfig();
  if (id === 'cfgPaste') {
    let t = '';
    try { t = (await navigator.clipboard.readText()) || ''; } catch { /* brak dostępu do schowka — pole poniżej */ }
    if (!/^(meshcore|meshspeed|https?):/i.test(t.trim())) t = '';
    t = prompt('Wklej link: konfiguracji, kanału albo kontaktu (meshcore://…)', t) || '';
    if (t.trim()) handleLink(t);
  }
});

/* ---------- start: link z aparatu / innej aplikacji / adresu strony ---------- */
const Cap = window.Capacitor;
if (Cap && Cap.isNativePlatform && Cap.isNativePlatform()) {
  const AppP = Cap.registerPlugin('App');
  const isOurs = (u) => /^(meshcore:\/\/|meshspeed:\/\/setup)/i.test(u || '');
  AppP.addListener('appUrlOpen', (e) => { if (isOurs(e.url)) handleLink(e.url, true); });
  AppP.getLaunchUrl().then((r) => { if (r && isOurs(r.url)) setTimeout(() => handleLink(r.url, true), 800); }).catch(() => {});
} else if (/[#&](setup|d)=/.test(location.hash)) {
  const h = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  setTimeout(() => handleLink(h, true), 600);
}
