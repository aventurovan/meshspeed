/* MeshSpeed — etap 1 cz. 2: opcje wiadomości, szybkie wiadomości, trasa na mapie, logowanie do roomu. */
import { addLocate } from './maploc.js';
import { C, sortedConvs, sendText, openDm, react, isBlocked, setBlocked, roomLogin, roomPassword, resend } from './chat.js';
import { R, radio, addHeard, setFavourite } from './radio.js';
import { notifyInfo } from './car.js';
import { myPos, phoneFix } from './mapper.js';
import { ADV_TYPE } from './protocol.js';
import { currentConv, currentMsgs as msgsCache, findMsg, rerenderMsgs, insertText, setOnOpen, openConversation, initChatSheets, setNodeApi } from './ui-chat.js';
import { initNodeSheets, routeTo } from './ui-nodes.js';
import { initSetupSheets } from './ui-setup.js';
import { initKanalySheets } from './ui-kanaly.js';
import { $, esc, nf, plural, store, distBearing, fmtDist, ago, irow, QDEF } from './util.js';
import { darkTiles } from './util.js';

let go = () => {}, toast = (m) => alert(m);
export function initExtraUi(navigate, toastFn) { go = navigate; toast = toastFn; }

/* ---------- arkusze ---------- */
const SHEETS = ['sheetRegion', 'sheetConv', 'sheetRoute', 'sheetSetup', 'sheetQr', 'sheetShareCfg', 'sheetChannel', 'sheetNewChat', 'sheetContact', 'sheetMapLayers', 'sheetPair', 'sheetWifi', 'sheetDmFind', 'sheetMsg', 'sheetQuick', 'sheetPick', 'sheetWidgets', 'sheetDump', 'sheetSf8', 'sheetRsEdit', 'sheetBkPt', 'sheetNb', 'sheetBkKey', 'sheetRptBatt'];
export function openSheet(id) { SHEETS.forEach((s) => { $(s).hidden = s !== id; }); $('sheetBg').hidden = false; }
export function closeSheets() { SHEETS.forEach((s) => { $(s).hidden = true; }); $('sheetBg').hidden = true; $('sheetAdvert').hidden = true; }
initChatSheets({ open: openSheet, close: closeSheets });
setNodeApi({ route: routeTo, fav: (pk, on) => setFavourite(pk, on) });
initNodeSheets({ open: openSheet, close: closeSheets, trace: (path, name) => showTrace({ path, from: name, mine: false }, { kind: 'ch' }) });
initSetupSheets({ open: openSheet, close: closeSheets });
initKanalySheets({ open: openSheet, close: closeSheets });
$('sheetBg').addEventListener('click', closeSheets);
document.addEventListener('click', (e) => { if (e.target.closest('[data-close-sheet]')) closeSheets(); });

/* ---------- opcje wiadomości ---------- */
const REACTS = ['👍', '❤️', '😂', '😮', '🙏', '✅'];
let sel = null;
const tm = (ts) => new Date(ts).toLocaleTimeString('pl-PL');
const contactByName = (name) => [...R.contacts.values()].find((c) => c.name === name);

$('msgList').addEventListener('click', (e) => {
  const link = e.target.closest('a.link');
  if (link) { // adres w wiadomości → przeglądarka systemowa (w aplikacji przez wtyczkę, w przeglądarce zwykły link)
    e.stopPropagation();
    const Cap = window.Capacitor;
    if (Cap && Cap.isNativePlatform && Cap.isNativePlatform()) {
      e.preventDefault();
      const P = Cap.registerPlugin(Cap.getPlatform() === 'ios' ? 'MeshLive' : 'MeshCar');
      P.openUrl({ url: link.href }).catch(() => { window.open(link.href, '_blank'); });
    }
    return;
  }
});

/* iPhone potrafi zaznaczyć tekst pod przytrzymanym palcem mimo stylów — każde zaznaczenie poza polami do pisania,
   konsolami i dziennikami jest od razu zdejmowane, więc systemowe „Kopiuj / Sprawdź / Tłumacz” się nie pokazuje */
const SELECTABLE = 'input, textarea, [contenteditable], .cli, pre, .qr-link, .selectable';
document.addEventListener('selectionchange', () => {
  try {
    const s = window.getSelection(); if (!s || s.isCollapsed || !s.rangeCount) return;
    const ae = document.activeElement; if (ae && ae.matches && ae.matches('input, textarea, [contenteditable]')) return;
    const n = s.anchorNode, el = n && (n.nodeType === 1 ? n : n.parentElement);
    if (el && el.closest && el.closest(SELECTABLE)) return;
    s.removeAllRanges();
  } catch { /* nic */ }
});

/* Opcje wiadomości — po przytrzymaniu palcem (także na linku); zwykłe dotknięcie nic nie otwiera, link otwiera stronę. */
const HOLD_MS = 450, HOLD_MOVE = 10;
let hold = null, holdFired = 0;
const holdCancel = () => { if (hold) { clearTimeout(hold.t); hold = null; } };
function msgMenuFor(el) {
  const m = el && findMsg(el.dataset.mid);
  if (!m) return;
  holdFired = Date.now();
  haptic();
  try { const sel = window.getSelection && window.getSelection(); if (sel) sel.removeAllRanges(); } catch { /* nic */ }
  openMsgSheet(m);
  // palec jeszcze leży na ekranie: okno nie reaguje, dopóki go nie puścisz (bez zaznaczania tekstu i przypadkowych dotknięć)
  const sh = $('sheetMsg');
  sh.classList.add('held');
  const free = () => { setTimeout(() => sh.classList.remove('held'), 250); for (const ev of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) window.removeEventListener(ev, free, true); clearTimeout(ft); };
  for (const ev of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) window.addEventListener(ev, free, true);
  const ft = setTimeout(free, 1500);
}
/* krótki „klik” pod palcem: w aplikacji przez wtyczkę (iPhone: Taptic Engine, Android: wibracja systemowa), w przeglądarce navigator.vibrate */
function haptic() {
  try {
    const Cap = window.Capacitor;
    if (Cap && Cap.isNativePlatform && Cap.isNativePlatform()) { Cap.registerPlugin(Cap.getPlatform() === 'ios' ? 'MeshLive' : 'MeshCar').haptic().catch(() => {}); return; }
    if (navigator.vibrate) navigator.vibrate(12);
  } catch { /* brak wibracji */ }
}
$('msgList').addEventListener('pointerdown', (e) => {
  holdCancel();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const el = e.target.closest('.msg[data-mid]');
  if (!el) return;
  hold = { x: e.clientX, y: e.clientY, t: setTimeout(() => { hold = null; msgMenuFor(el); }, HOLD_MS) };
});
$('msgList').addEventListener('pointermove', (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_MOVE) holdCancel(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('msgList').addEventListener(ev, holdCancel);
/* przesunięcie cudzej wiadomości w prawo (jak w WhatsAppie) → wzmianka „@[nadawca] ” w polu wiadomości */
const SWIPE_AT = 60, SWIPE_MAX = 84;
let sw = null;
$('msgList').addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const el = e.target.closest('.msg[data-mid]:not(.mine):not(.blocked)');
  sw = el ? { el, x: e.clientX, y: e.clientY, dx: 0, on: false, hit: false } : null;
});
$('msgList').addEventListener('pointermove', (e) => {
  if (!sw) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (!sw.on) {
    if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; } // przewijanie listy
    if (dx < 12 || dx < Math.abs(dy) * 1.5) return;
    sw.on = true; holdCancel(); sw.el.classList.add('swiping');
  }
  sw.dx = Math.max(0, Math.min(SWIPE_MAX, dx * 0.75));
  sw.el.style.transform = `translateX(${sw.dx}px)`;
  sw.el.style.setProperty('--sw', Math.min(1, sw.dx / SWIPE_AT));
  const hit = sw.dx >= SWIPE_AT;
  if (hit && !sw.hit) haptic();
  sw.hit = hit;
});
const swipeEnd = () => {
  if (!sw) return;
  const { el, on, hit } = sw; sw = null;
  if (!on) return;
  el.classList.remove('swiping'); el.style.transform = ''; el.style.removeProperty('--sw');
  holdFired = Date.now(); // puszczenie palca nie otwiera linku ani menu
  if (!hit) return;
  const m = findMsg(el.dataset.mid);
  if (m && m.from) { insertText(`@[${m.from}] `); $('msgInput').focus(); }
};
for (const ev of ['pointerup', 'pointercancel']) $('msgList').addEventListener(ev, swipeEnd);
$('msgList').addEventListener('scroll', holdCancel, { passive: true });
// systemowe menu po przytrzymaniu (Android na linku, prawy przycisk myszy) → nasze opcje wiadomości
$('msgList').addEventListener('contextmenu', (e) => {
  const el = e.target.closest('.msg[data-mid]');
  if (!el) return;
  e.preventDefault();
  holdCancel();
  if (Date.now() - holdFired > 800) msgMenuFor(el);
});
// po przytrzymaniu puszczenie palca nie może otworzyć linku ani zamknąć okna opcji
document.addEventListener('click', (e) => { if (Date.now() - holdFired < 700) { e.preventDefault(); e.stopPropagation(); } }, true);

function openMsgSheet(m) {
  sel = m;
  const conv = currentConv(), blk = !m.mine && isBlocked(m.from);
  $('smFrom').textContent = m.mine ? 'Ty' : m.from;
  $('smText').textContent = blk ? 'Wiadomość od zablokowanego nadawcy' : m.text;
  $('smTime').textContent = new Date(m.ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  $('smReacts').innerHTML = m.mine ? '' : REACTS.map((r) => `<button data-react="${r}" aria-label="Reakcja ${r}">${r}</button>`).join('');
  const hops = m.direct ? 'trasa stała' : m.hops == null ? '—' : m.hops === 0 ? 'bezp.' : String(m.hops);
  const det = m.mine
    ? [['Wysłano', tm(m.ts)], ['Stan', { sending: 'wysyłam', retry: 'ponawiam', cancelled: 'anulowano', sent: 'wysłano', heard: 'powtórzone', delivered: 'doręczono', failed: 'nie doręczono' }[m.status] || '—'],
      [conv.kind === 'ch' ? 'Powtórzenia' : 'Próby', conv.kind === 'ch' ? '×' + (m.rx || 0) : String(m.attempt || 1)]]
    : [['Przeskoki', hops], ['SNR', m.snr != null ? nf(m.snr, 1) + ' dB' : '—'], ['Hash ścieżki', m.hs ? `${m.hs} ${plural(m.hs, 'bajt', 'bajty', 'bajtów')}` : '—'],
      ['Odebrano', '×' + (m.rx || 1)], ['Wysłano', m.sentTs ? tm(m.sentTs * 1000) : '—'], ['Dotarło', tm(m.ts)]];
  $('smDetails').innerHTML = det.map(([k, v]) => `<div class="det"><span>${k}</span><b>${esc(v)}</b></div>`).join('');
  $('smTrace').hidden = !(m.path && m.path.length);
  const acts = [];
  if (conv.kind === 'ch' && m.paths && m.paths.length > 1) acts.push(['routes', 'route', `Wszystkie trasy (${m.paths.length})`]);
  if (!m.mine) {
    acts.push(['mention', 'at', `Wspomnij (@${m.from})`]);
    if (conv.kind !== 'dm') acts.push(['dm', 'dm', 'Napisz prywatnie']);
  }
  if (m.mine && (m.status === 'failed' || m.status === 'cancelled' || (m.status === 'sent' && !m.rx && Date.now() - m.ts > 15000))) acts.push(['resend', 'refresh', 'Wyślij ponownie']);
  acts.push(['copy', 'copy', 'Kopiuj'], ['forward', 'fwd', 'Przekaż dalej']);
  if (m.path && m.path.length) acts.push(['revpath', 'rev', 'Kopiuj trasę odwrotną']);
  if (!m.mine) acts.push(['block', 'block', blk ? 'Odblokuj nadawcę' : 'Zablokuj nadawcę']);
  $('smActions').innerHTML = acts.map(([k, i, l]) => irow(`data-act="${k}"${k === 'resend' ? ' style="color:var(--accent);font-weight:600"' : ''}`, i, esc(l), '', k === 'block' && !blk ? 'warn' : '')).join('');
  openSheet('sheetMsg');
}

$('smReacts').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-react]');
  if (!b || !sel) return;
  closeSheets();
  try { await react(currentConv(), sel, b.dataset.react); rerenderMsgs(); } catch (err) { toast('Nie wysłano reakcji: ' + err.message); }
});
$('smTrace').addEventListener('click', () => { closeSheets(); showTrace(sel, currentConv()); });
$('smActions').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || !sel) return;
  const m = sel, act = b.dataset.act;
  closeSheets();
  if (act === 'routes') { allSel = null; showAllTraces(m, currentConv()); }
  if (act === 'mention') insertText(`@[${m.from}] `);
  if (act === 'dm') writePrivately(m.from);
  if (act === 'resend') { try { await resend(currentConv(), m); rerenderMsgs(); } catch (err) { toast('Nie wysłano: ' + err.message); } }
  if (act === 'copy') { try { await navigator.clipboard.writeText(m.text); toast('Skopiowano'); } catch { toast('Nie udało się skopiować'); } }
  if (act === 'forward') openPicker(m);
  if (act === 'revpath') { const t = [...m.path].reverse().map((x) => x.toLowerCase()).join(','); try { await navigator.clipboard.writeText(t); toast('Skopiowano: ' + t); } catch { toast(t); } }
  if (act === 'block') { const on = !isBlocked(m.from); setBlocked(m.from, on); rerenderMsgs(); toast(on ? `Zablokowano: ${m.from}` : `Odblokowano: ${m.from}`); }
});

/* ---------- Napisz prywatnie: kontakt z kanału ----------
 * Wiadomość na kanale ma tylko nick, bez klucza publicznego — klucz daje dopiero advert tej osoby.
 * Kolejno: kontakt w radiu → usłyszany advert (dodanie do kontaktów) → prośba o advert i czekanie na niego. */
const isChat = (x) => !x.type || x.type === 1;
const WAIT_MS = 24 * 3600e3;
const waits = () => store.get('dmWait', []).filter((w) => Date.now() - w.ts < WAIT_MS);
let dmfName = '';
const openDmWith = (c) => openConversation(openDm(c).key);

export async function writePrivately(name) {
  const cs = [...R.contacts.values()].filter((c) => c.name === name && isChat(c));
  if (cs.length === 1) return openDmWith(cs[0]);
  const hs = [...R.heardAdv.values()].filter((h) => h.name === name && isChat(h) && h.pubKey && h.pubKey.length === 64).sort((a, b) => b.ts - a.ts);
  dmfName = name;
  $('dmfTitle').textContent = `Napisz prywatnie: ${name}`;
  if (cs.length + hs.length > 0) {
    $('dmfText').textContent = cs.length + hs.length > 1 ? `Ten nick ma kilka węzłów. Wybierz właściwy (czas i sygnał ostatniego advertu).` : `„${name}” nie jest jeszcze w kontaktach radia, ale radio słyszało advert tego węzła. Dodać do kontaktów i otworzyć rozmowę?`;
    const row = (k, x, inRadio) => `<button class="row-btn dmf-row" data-dmf="${esc(k)}"><span><b>${esc(x.name)}</b><br><small>${esc(x.pubKey.slice(0, 8).toUpperCase())}${inRadio ? ' · w kontaktach' : ''}</small></span><small>${x.ts || x.heardAt ? ago(x.heardAt || x.ts) : ''}${x.snr != null ? ' · ' + nf(x.snr, 1) + ' dB' : ''}${x.hops != null ? ' · ' + (x.hops ? x.hops + ' hop' : 'bezp.') : ''}</small></button>`;
    $('dmfList').innerHTML = cs.map((c) => row('c:' + c.pubKey, c, true)).join('') + hs.map((h) => row('h:' + h.pubKey, h, false)).join('');
    $('dmfBtns').hidden = true;
  } else {
    const ch = currentConv();
    const waiting = waits().some((w) => w.name === name);
    $('dmfText').textContent = `Radio nie słyszało jeszcze advertu węzła „${name}”, a bez niego MeshCore nie zna klucza tej osoby i nie da się napisać prywatnie. `
      + (waiting ? 'Już czekam na ten advert — dam znać, gdy przyjdzie.' : 'Poproś o advert albo poczekaj — gdy przyjdzie, dodam kontakt i dam znać.');
    $('dmfList').innerHTML = '';
    $('dmfBtns').hidden = false;
    $('dmfAsk').hidden = !ch || ch.kind === 'dm' || !R.connected;
    $('dmfWait').textContent = waiting ? 'OK' : 'Tylko czekaj na advert';
  }
  openSheet('sheetDmFind');
}
$('dmfList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-dmf]');
  if (!b) return;
  closeSheets();
  const [k, pk] = [b.dataset.dmf.slice(0, 1), b.dataset.dmf.slice(2)];
  if (k === 'c') { const c = R.contacts.get(pk); if (c) openDmWith(c); return; }
  try { await addHeard(pk); const c = R.contacts.get(pk); toast(`Dodano do kontaktów: ${c ? c.name : ''}`); if (c) openDmWith(c); }
  catch (err) { toast('Nie dodano: ' + err.message); }
});
function addWait(name) {
  store.set('dmWait', [...waits().filter((w) => w.name !== name), { name, ts: Date.now() }]);
}
$('dmfAsk').addEventListener('click', async () => {
  const name = dmfName, ch = currentConv();
  closeSheets();
  addWait(name);
  try { await sendText(ch, `@[${name}] wyślij advert, chcę napisać prywatnie`); toast(`Wysłano prośbę o advert do „${name}” — dam znać, gdy przyjdzie`); }
  catch (err) { toast('Nie wysłano prośby: ' + err.message); }
});
$('dmfWait').addEventListener('click', () => { const name = dmfName; closeSheets(); if (!waits().some((w) => w.name === name)) { addWait(name); toast(`Czekam na advert węzła „${name}”`); } });

/* czekanie na advert: gdy przyjdzie, dodaj do kontaktów i powiadom */
let wBusy = false;
radio.on('change', async () => {
  const ws = waits();
  if (!ws.length || wBusy || !R.connected) return;
  wBusy = true;
  try {
    for (const w of ws) {
      let c = [...R.contacts.values()].find((x) => x.name === w.name && isChat(x));
      if (!c) {
        const h = [...R.heardAdv.values()].filter((x) => x.name === w.name && isChat(x) && x.pubKey && x.pubKey.length === 64).sort((a, b) => b.ts - a.ts)[0];
        if (!h) continue;
        try { await addHeard(h.pubKey); c = R.contacts.get(h.pubKey); }
        catch (err) { store.set('dmWait', waits().filter((x) => x.name !== w.name)); toast(`Przyszedł advert węzła „${w.name}”, ale nie dodano: ${err.message}`); continue; }
      }
      store.set('dmWait', waits().filter((x) => x.name !== w.name));
      if (!c) continue;
      const key = openDm(c).key;
      toast(`${c.name} jest już w kontaktach — możesz napisać prywatnie`);
      notifyInfo(key, c.name, `${c.name} jest już w kontaktach — napisz prywatnie`);
    }
  } finally { wBusy = false; }
});

/* przekazanie dalej */
function openPicker(m) {
  const cur = currentConv();
  $('pickList').innerHTML = sortedConvs().filter((c) => c.key !== cur.key && (c.kind !== 'room' || c.loggedIn))
    .map((c) => `<button class="row-btn" data-pick="${esc(c.key)}">${c.kind === 'ch' ? '# ' : ''}${esc(c.title || c.key)}</button>`).join('') || '<p class="empty">Brak innych rozmów.</p>';
  $('pickList').dataset.text = m.mine ? m.text : `${m.from}: ${m.text}`;
  openSheet('sheetPick');
}
$('pickList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-pick]');
  if (!b) return;
  closeSheets();
  const c = C.convs.get(b.dataset.pick);
  try { await sendText(c, $('pickList').dataset.text.slice(0, 150)); toast('Przekazano do ' + (c.title || c.key)); }
  catch (err) { toast('Nie przekazano: ' + err.message); }
});

/* ---------- szybkie wiadomości ---------- */
const templates = () => store.get('quick', QDEF);
let qEdit = false, qIdx = -1; // qIdx: edytowany szablon (-1 = nowy)
function renderQuick() {
  $('qList').innerHTML = templates().map((q, i) => `<button data-q="${i}" class="${qEdit && i === qIdx ? 'editing' : ''}">${qEdit && i > 0 ? '<span class="mv" data-mv="-1" aria-label="Wcześniej">‹</span>' : ''}${esc(q)}${qEdit ? '<span class="x" aria-label="Usuń">×</span>' : ''}</button>`).join('');
  $('qAdd').hidden = !qEdit; $('qHint').hidden = !qEdit;
  $('qEdit').textContent = qEdit ? 'Gotowe' : 'Edytuj';
  $('qAddBtn').textContent = qIdx >= 0 ? 'Zapisz' : 'Dodaj';
  $('qCancel').hidden = qIdx < 0;
  $('qNew').placeholder = qIdx >= 0 ? 'Treść szablonu' : 'Nowy szablon';
}
const qReset = () => { qIdx = -1; $('qNew').value = ''; };
$('quickBtn').addEventListener('click', () => { qEdit = false; qReset(); renderQuick(); openSheet('sheetQuick'); });
$('qEdit').addEventListener('click', () => { qEdit = !qEdit; qReset(); renderQuick(); });
$('qList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-q]');
  if (!b) return;
  const list = templates(), i = +b.dataset.q;
  if (qEdit) {
    if (e.target.closest('.x')) { list.splice(i, 1); store.set('quick', list); qReset(); renderQuick(); return; }
    if (e.target.closest('[data-mv]') && i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; store.set('quick', list); qReset(); renderQuick(); return; }
    qIdx = i; $('qNew').value = list[i]; renderQuick(); $('qNew').focus(); return;
  }
  closeSheets(); insertText(list[i]);
});
function qSave() {
  const v = $('qNew').value.trim().slice(0, 120);
  if (!v) return;
  const list = templates();
  if (qIdx >= 0 && qIdx < list.length) list[qIdx] = v; else list.push(v);
  store.set('quick', list); qReset(); renderQuick();
}
$('qAddBtn').addEventListener('click', qSave);
$('qNew').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); qSave(); } });
$('qCancel').addEventListener('click', () => { qReset(); renderQuick(); });

/* ---------- podpowiedzi @nick ----------
 * Po wpisaniu „@” i pierwszych liter: nadawcy z tej rozmowy, kontakty radia i węzły usłyszane z advertów (companiony).
 * Wybór wstawia „@[nick] ” — tak oznacza wzmianki MeshCore. */
const mentionAt = () => {
  const t = $('msgInput'), pos = t.selectionStart ?? t.value.length, before = t.value.slice(0, pos);
  const m = before.match(/(^|\s)@\[?([^\s@\[\]]{0,24})$/);
  return m ? { start: pos - m[2].length - (before.endsWith('@[' + m[2]) ? 2 : 1), pos, q: m[2].toLowerCase() } : null;
};
function mentionCands(q) {
  const out = new Map(), conv = currentConv();
  const add = (name, why) => { if (name && !out.has(name) && name !== (R.self && R.self.name) && (!q || name.toLowerCase().includes(q))) out.set(name, why); };
  if (conv) for (let i = msgsCache().length - 1; i >= 0 && out.size < 30; i--) { const m = msgsCache()[i]; if (!m.mine && m.from) add(m.from, 'w rozmowie'); }
  for (const c of R.contacts.values()) if (!c.type || c.type === 1) add(c.name, 'kontakt');
  for (const h of [...R.heardAdv.values()].sort((a, b) => b.ts - a.ts)) if ((!h.type || h.type === 1) && h.name) add(h.name, 'advert');
  // najpierw nicki zaczynające się od wpisanych liter
  return [...out.entries()].sort((a, b) => (b[0].toLowerCase().startsWith(q) ? 1 : 0) - (a[0].toLowerCase().startsWith(q) ? 1 : 0)).slice(0, 12);
}
function renderMention() {
  const at = mentionAt(), bar = $('mentionBar');
  const list = at ? mentionCands(at.q) : [];
  bar.hidden = !list.length;
  bar.innerHTML = list.map(([n, why]) => `<button data-mn="${esc(n)}"><b>@</b>${esc(n)}<small>${why}</small></button>`).join('');
}
$('msgInput').addEventListener('input', renderMention);
$('msgInput').addEventListener('click', renderMention);
$('msgInput').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('msgInput')) $('mentionBar').hidden = true; }, 200));
$('mentionBar').addEventListener('pointerdown', (e) => e.preventDefault()); // klawiatura zostaje otwarta
$('mentionBar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mn]'), at = mentionAt();
  if (!b || !at) return;
  const t = $('msgInput'), ins = `@[${b.dataset.mn}] `;
  t.value = t.value.slice(0, at.start) + ins + t.value.slice(at.pos).replace(/^\]?\s*/, '');
  const p = at.start + ins.length;
  t.setSelectionRange(p, p); t.focus();
  $('mentionBar').hidden = true;
  t.dispatchEvent(new Event('input'));
  $('mentionBar').hidden = true;
});

$('qPos').addEventListener('click', () => {
  closeSheets();
  const put = (lat, lon) => insertText(`${lat.toFixed(5)}, ${lon.toFixed(5)}`);
  if (R.self && R.self.hasPos) return put(R.self.lat, R.self.lon);
  phoneFix().then((p) => (p ? put(p.lat, p.lon) : toast('Brak pozycji: radio nie ma GPS, a telefon nie udostępnia lokalizacji')));
});

/* ---------- logowanie do roomu ---------- */
setOnOpen((conv) => {
  const need = conv.kind === 'room' && !conv.loggedIn;
  $('roomLogin').hidden = !need;
  if (need) roomPassword(conv).then((pw) => { $('roomPass').value = pw; });
});
$('roomLoginBtn').addEventListener('click', async () => {
  const conv = currentConv();
  if (!conv) return;
  $('roomLoginBtn').disabled = true;
  try { await roomLogin(conv, $('roomPass').value); $('roomLogin').hidden = true; toast('Zalogowano do roomu'); }
  catch (e) { toast('Logowanie nieudane: ' + e.message); }
  $('roomLoginBtn').disabled = false;
});

/* ---------- trasa wiadomości na mapie ---------- */
let map = null, layer = null;
const hasPos = (c) => c && (c.lat || c.lon);
const pin = (color, label, ring) => L.divIcon({ className: '', iconSize: null, html: `<div class="pin"><i style="background:${color}${ring ? ';border-color:#F0F3F1' : ''}"></i><span>${esc(label)}</span></div>` });

/* ---------- wszystkie trasy wiadomości z kanału (każda kopia w innym kolorze) ---------- */
const ROUTE_COL = ['#FF9F43', '#6CB6FF', '#6FD3A4', '#C9A2FF', '#F2D16B', '#FF7FB2', '#4FD1C5', '#FF6B5E'];
let allMsg = null, allConv = null, allSel = null;
/** kody trasy → kontakty z pozycją (przy kilku pasujących — najbliższy poprzedniemu punktowi) */
function resolveHops(path, start) {
  let prev = start;
  return (path || []).map((code) => {
    const cand = [...R.contacts.values()].filter((c) => c.pubKey.startsWith(String(code).toLowerCase()) && hasPos(c));
    let pick = cand[0] || null;
    if (cand.length > 1 && prev) pick = cand.slice().sort((a, b) => distBearing(prev, a).dist - distBearing(prev, b).dist)[0];
    if (pick) prev = { lat: pick.lat, lon: pick.lon };
    return { code: String(code).toUpperCase(), pick, alts: cand.filter((c) => c !== pick) };
  });
}
function showAllTraces(m, conv) {
  if ($('scr-trasa').hidden) go('trasa');
  allMsg = m; allConv = conv;
  const me = myPos();
  let sender = null;
  if (!m.mine) { const c = contactByName(m.from); if (hasPos(c)) sender = { lat: c.lat, lon: c.lon, name: m.from }; }
  const routes = (m.paths || []).slice(0, ROUTE_COL.length).map((p, i) => ({ ...p, i, hops: resolveHops(p.path, sender || me) }));
  $('traceTitle').textContent = 'Wszystkie trasy';
  $('traceSub').textContent = `${conv && conv.title ? conv.title + ' · ' : ''}${m.mine ? 'Twoja wiadomość' : m.from} · ${routes.length} ${plural(routes.length, 'kopia', 'kopie', 'kopii')}`;
  const tm = (ts) => new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const rows = ['<span class="label">TRASY</span>'];
  for (const r of routes) {
    const n = r.hops.length, miss = r.hops.filter((h) => !h.pick).map((h) => h.code);
    const snrCol = r.snr == null ? 'var(--muted)' : r.snr >= 5 ? 'var(--good)' : 'var(--mid)';
    const on = allSel === r.i, dim = allSel != null && !on;
    rows.push(`<button class="rt-row${on ? ' on' : ''}${dim ? ' dim' : ''}" data-rt="${r.i}" style="--rc:${ROUTE_COL[r.i]}"><i></i><span class="rt-t"><b>${n ? r.hops.map((h) => h.code).join(' → ') : 'bezpośrednio'}</b><small>${n} ${plural(n, 'hop', 'hopy', 'hopów')}${miss.length ? ` · ${miss.join(', ')} bez pozycji` : ''} · ${tm(r.ts)}</small></span><span class="rt-snr" style="color:${snrCol}">${r.snr != null ? 'SNR ' + nf(r.snr, 1) : ''}</span></button>`);
    if (on) {
      let total = 0, last = sender;
      const det = r.hops.map((h, k) => {
        let note = h.pick ? `${esc(h.pick.name)} · ${ADV_TYPE[h.pick.type] || 'węzeł'}` : 'brak w kontaktach z pozycją';
        if (h.pick && last) { const d = distBearing(last, h.pick).dist; total += d; note += ` · ${fmtDist(d)}`; }
        if (h.pick) last = h.pick;
        return `<div class="hop"><span class="n">${k + 1}</span><span class="c"><b>${h.code}</b><span>${note}</span>${h.alts.length ? `<span class="amb">${h.alts.length + 1} pasujące — wybrano najbliższy na trasie</span>` : ''}</span><span></span></div>`;
      });
      if (last && me) total += distBearing(last, me).dist;
      det.push(`<div class="hop"><span class="n">${n + 1}</span><span class="c"><b>Ty</b><span>odebrano${r.snr != null ? ` · SNR ${nf(r.snr, 1)} dB` : ''}${total ? ` · razem ok. ${fmtDist(total)}` : ''}</span></span><span></span></div>`);
      rows.push(`<div class="rt-det">${det.join('')}</div>`);
    }
  }
  $('traceList').innerHTML = rows.join('');
  if (!window.L) { $('traceMap').innerHTML = '<p class="empty pad">Mapa niedostępna.</p>'; return; }
  if (!map) { map = L.map('traceMap', { zoomControl: false, attributionControl: true }); addLocate(L, map, toast); darkTiles(L).addTo(map); }
  if (layer) layer.remove();
  layer = L.layerGroup().addTo(map);
  const all = [], nodes = new Map();
  if (sender) { nodes.set('s', [sender.lat, sender.lon, '#6CB6FF', m.from]); }
  if (me) nodes.set('me', [me.lat, me.lon, '#FF9F43', 'Ty']);
  // trasy jedna na drugiej: dolne grubsze — wspólne odcinki widać jako kolorowe paski obok siebie
  const order = routes.slice().sort((a, b) => (a.i === allSel) - (b.i === allSel) || b.i - a.i);
  for (const r of order) {
    const pts = []; const gap = [];
    if (sender) pts.push([sender.lat, sender.lon]);
    let skipped = false;
    for (const h of r.hops) {
      if (!h.pick) { skipped = true; continue; }
      if (skipped && pts.length) gap.push(pts.length - 1);
      skipped = false;
      pts.push([h.pick.lat, h.pick.lon]);
      nodes.set(h.pick.pubKey, [h.pick.lat, h.pick.lon, '#F0F3F1', h.code]);
    }
    if (me) { if (skipped && pts.length) gap.push(pts.length - 1); pts.push([me.lat, me.lon]); }
    const on = allSel === r.i, dim = allSel != null && !on;
    const w = allSel != null ? (on ? 5 : 3) : 3 + 2.5 * r.i; // rysowane od ostatniej: niższa warstwa grubsza
    for (let k = 0; k < pts.length - 1; k++) {
      L.polyline([pts[k], pts[k + 1]], { color: ROUTE_COL[r.i], weight: w, opacity: dim ? 0.22 : 1, dashArray: gap.includes(k) ? '6 7' : null, lineCap: 'round' }).addTo(layer);
    }
    all.push(...pts);
  }
  for (const [, [la, lo, col, lab]] of nodes) L.marker([la, lo], { icon: pin(col, lab, lab === 'Ty') }).addTo(layer);
  setTimeout(() => {
    map.invalidateSize();
    if (all.length > 1) map.fitBounds(all, { padding: [40, 40], maxZoom: 13 });
    else if (all.length) map.setView(all[0], 11);
    else map.setView([49.8, 19.0], 9);
  }, 50);
}
$('traceList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rt]');
  if (!b || !allMsg) return;
  const i = +b.dataset.rt;
  allSel = allSel === i ? null : i;
  showAllTraces(allMsg, allConv);
});

function showTrace(m, conv) {
  go('trasa');
  $('traceTitle').textContent = 'Trasa wiadomości'; allMsg = null;
  const me = myPos();
  let sender = null;
  if (!m.mine) {
    const c = conv.kind === 'dm' || conv.kind === 'room' ? R.contacts.get(conv.pubKey) : contactByName(m.from);
    if (hasPos(c)) sender = { lat: c.lat, lon: c.lon, name: m.from };
  }
  // dopasowanie kodów ścieżki do kontaktów z pozycją; przy kilku pasujących — najbliższy poprzedniemu punktowi
  let prev = sender || me;
  const hops = (m.path || []).map((code) => {
    const cand = [...R.contacts.values()].filter((c) => c.pubKey.startsWith(code.toLowerCase()) && hasPos(c));
    let pick = cand[0] || null;
    if (cand.length > 1 && prev) pick = cand.slice().sort((a, b) => distBearing(prev, a).dist - distBearing(prev, b).dist)[0];
    if (pick) prev = { lat: pick.lat, lon: pick.lon };
    return { code: code.toUpperCase(), pick, alts: cand.filter((c) => c !== pick) };
  });
  const located = hops.filter((h) => h.pick).length;
  $('traceSub').textContent = `${m.mine ? 'Twoja wiadomość' : m.from} · ${hops.length} ${plural(hops.length, 'hop', 'hopy', 'hopów')}${located < hops.length ? ` · ${hops.length - located} bez pozycji` : ''}`;

  // lista
  let total = 0, last = sender;
  const rows = hops.map((h, i) => {
    let note = h.pick ? `${esc(h.pick.name)} · ${ADV_TYPE[h.pick.type] || 'węzeł'}` : 'brak w kontaktach z pozycją';
    if (h.pick && last) { const d = distBearing(last, h.pick).dist; total += d; note += ` · ${fmtDist(d)}`; }
    if (h.pick) last = h.pick;
    const amb = h.alts.length ? `<span class="amb">${h.alts.length + 1} pasujące — wybrano najbliższy na trasie</span>` : '';
    return `<div class="hop"><span class="n">${i + 1}</span><span class="c"><b>${h.code}</b><span>${note}</span>${amb}</span><span></span></div>`;
  });
  if (last && me) total += distBearing(last, me).dist;
  rows.push(`<div class="hop"><span class="n">${hops.length + 1}</span><span class="c"><b>Ty</b><span>odebrano${m.snr != null ? ` · SNR ${nf(m.snr, 1)} dB` : ''}${total ? ` · razem ok. ${fmtDist(total)}` : ''}</span></span><span></span></div>`);
  $('traceList').innerHTML = rows.join('');

  // mapa
  if (!window.L) { $('traceMap').innerHTML = '<p class="empty pad">Mapa niedostępna.</p>'; return; }
  if (!map) {
    map = L.map('traceMap', { zoomControl: false, attributionControl: true });
  addLocate(L, map, toast);
    darkTiles(L).addTo(map);
  }
  if (layer) layer.remove();
  layer = L.layerGroup().addTo(map);
  const pts = [];
  if (sender) { L.marker([sender.lat, sender.lon], { icon: pin('#6CB6FF', m.from) }).addTo(layer); pts.push([sender.lat, sender.lon]); }
  for (const h of hops) {
    for (const a of h.alts) {
      L.marker([a.lat, a.lon], { icon: pin('#8FA59A', h.code + '?') }).addTo(layer);
      if (pts.length) L.polyline([pts[pts.length - 1], [a.lat, a.lon]], { color: '#FF9F43', weight: 2, dashArray: '4 6', opacity: 0.5 }).addTo(layer);
    }
    if (h.pick) { L.marker([h.pick.lat, h.pick.lon], { icon: pin('#6FD3A4', h.code) }).addTo(layer); pts.push([h.pick.lat, h.pick.lon]); }
  }
  if (me) { L.marker([me.lat, me.lon], { icon: pin('#FF9F43', 'Ty', true) }).addTo(layer); pts.push([me.lat, me.lon]); }
  if (pts.length > 1) L.polyline(pts, { color: '#FF9F43', weight: 3 }).addTo(layer);
  setTimeout(() => {
    map.invalidateSize();
    if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40], maxZoom: 13 });
    else if (pts.length) map.setView(pts[0], 11);
    else map.setView([49.8, 19.0], 9);
  }, 50);
}
