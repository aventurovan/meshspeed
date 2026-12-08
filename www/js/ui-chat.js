/* MeshSpeed — ekrany czatu i węzłów (etap 1). */
import { deleteConversation, setMuted, setArchived, clearChannelHistory, sendOpts, cancelSend, resend } from './chat.js';
import { chat, C, sortedConvs, getMessages, markRead, closeConv, sendText, textLimit, byteLen, openDm, isBlocked } from './chat.js';
import { R } from './radio.js';
import { ADV_TYPE, nodeCode } from './protocol.js';
import { $, esc, nf, ago, plural, store, irow } from './util.js';

let go = () => {}; // nawigacja z app.js
export function initChatUi(navigate) { go = navigate; }

/* ---------- ustawienia: co pokazywać pod wiadomością ---------- */
const META_DEF = { hops: true, trace: true, rx: true, snr: true };
export const metaCfg = () => ({ ...META_DEF, ...store.get('chatMeta', {}) });

const hhmm = (ts) => new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
function shortTime(ts) {
  if (!ts) return '';
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return hhmm(ts);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'wczoraj';
  return d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
}
const hopsTxt = (h) => (h == null ? null : h === 0 ? 'bezpośrednio' : `${h} ${plural(h, 'hop', 'hopy', 'hopów')}`);

/* trasa pod wiadomością: przy długich (powyżej 5 hopów) pierwsze dwa i ostatnie dwa kody — całość w menu wiadomości */
const traceTxt = (p) => { const c = p.map((x) => esc(String(x).toUpperCase())); return c.length > 5 ? `${c.slice(0, 2).join('→')}→…→${c.slice(-2).join('→')}` : c.join('→'); };
function metaHtml(m, cfg = metaCfg()) {
  const parts = [`<span>${hhmm(m.ts)}</span>`];
  if (!m.mine) {
    if (cfg.hops) { const h = m.direct ? 'trasa stała' : hopsTxt(m.hops); if (h) parts.push(`<span>${h}</span>`); }
    if (cfg.trace && m.path && m.path.length) parts.push(`<span>${traceTxt(m.path)}</span>`);
    if (cfg.rx && m.rx) parts.push(`<span class="acc">×${m.rx}</span>`);
    if (cfg.snr && m.snr != null) parts.push(`<span class="${m.snr >= 5 ? 'ok' : m.snr >= 0 ? 'warn' : 'bad'}">SNR ${nf(m.snr, 1)}</span>`);
  } else {
    const st = {
      sending: ['warn', (m.tries || 1) > 1 && m.attempt ? `Próba ${m.attempt} z ${m.tries}` : 'Wysyłam…'],
      retry: ['warn', `Próba ${m.attempt} z ${m.tries || 3} bez odpowiedzi`],
      cancelled: ['', `Anulowano po ${m.attempt || 1}. próbie`],
      sent: ['', 'Wysłano'],
      heard: ['ok', `Powtórzone ×${m.rx || 1}`],
      delivered: ['ok', m.rtt ? `Doręczono · ${nf(m.rtt / 1000, 1)} s` : 'Doręczono'],
      failed: ['bad', 'Nie doręczono · dotknij, by wysłać ponownie'],
    }[m.status] || ['', ''];
    if (cfg.trace && m.path && m.path.length) parts.push(`<span>${traceTxt(m.path)}</span>`);
    parts.push(`<span class="${st[0]}">${st[1]}</span>`);
    if ((m.status === 'sending' || m.status === 'retry') && (m.tries || 1) > 1 && m.id != null) parts.push(`<button class="mini-btn" data-cancel="${m.id}">Anuluj</button>`);
    if (m.status === 'cancelled' && m.id != null) parts.push(`<button class="mini-btn acc" data-resend="${m.id}">Wyślij ponownie</button>`);
  }
  return parts.join('');
}

const mentionsOnly = (t) => esc(t).replace(/@\[([^\]]+)\]|@([\p{L}\p{N}_\-.]+)/gu, (s) => `<span class="mention">${s}</span>`);
/* tekst wiadomości: adresy http(s):// i www. jako linki otwierane w przeglądarce, reszta ze wzmiankami */
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
export function linkUrl(raw) { // adres bez końcowej interpunkcji; null, gdy to nie jest poprawny adres http(s)
  let u = raw.replace(/[.,;:!?'"»”]+$/, '');
  while (/[)\]]$/.test(u) && (u.match(/[(\[]/g) || []).length < (u.match(/[)\]]/g) || []).length) u = u.slice(0, -1);
  try { const x = new URL(/^www\./i.test(u) ? 'https://' + u : u); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? { text: u, href: x.href } : null; } catch { return null; }
}
const mentions = (t) => {
  let out = '', last = 0;
  for (const m of String(t).matchAll(URL_RE)) {
    const l = linkUrl(m[0]);
    if (!l) continue;
    out += mentionsOnly(t.slice(last, m.index)) + `<a class="link" href="${esc(l.href)}" target="_blank" rel="noopener noreferrer">${esc(l.text)}</a>`;
    last = m.index + l.text.length;
  }
  return out + mentionsOnly(t.slice(last));
};

/* ---------- lista rozmów ---------- */
const FILTERS = [['all', 'Wszystkie'], ['unread', 'Nieprzeczytane'], ['fav', 'Ulubione'], ['ch', 'Kanały'], ['dm', 'Prywatne'], ['room', 'Roomy']];
/* ustawienia listy i rozmowy: podgląd ostatniej wiadomości na liście, otwieranie rozmowy na najstarszej nieprzeczytanej */
const OPT_DEF = { preview: true, oldest: true };
export const chatOpts = () => ({ ...OPT_DEF, ...store.get('chatOpts', {}) });
const isFav = (c) => { const k = c.pubKey && R.contacts.get(c.pubKey); return !!(k && (k.flags & 1)); };
const inFilter = (c) => (filter === 'arch' ? !!c.archived : !c.archived) && (filter === 'all' || filter === 'arch' || (filter === 'unread' ? c.unread > 0 : filter === 'fav' ? isFav(c) : c.kind === filter));
let filter = 'all';
$('chatChips').innerHTML = FILTERS.map(([k, l]) => `<button data-f="${k}">${l}</button>`).join('');
$('chatChips').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderCzaty(); } });

function avatar(c) {
  if (c.kind === 'ch') return `<span class="avatar ch">#</span>`;
  const ini = (c.title || '?').replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  return `<span class="avatar ${c.kind === 'room' ? 'room' : 'dm'}">${esc(ini)}</span>`;
}
function convRow(c) {
  const showFrom = c.lastFrom && (c.kind !== 'dm' || c.lastFrom === 'Ty');
  const last = !c.lastText ? '<i>brak wiadomości</i>' : !chatOpts().preview ? (c.unread ? 'nowa wiadomość' : '')
    : `${showFrom ? esc(c.lastFrom) + ': ' : ''}${esc(c.lastText)}`;
  return `<button class="conv" data-conv="${esc(c.key)}">${avatar(c)}<span class="c-mid">
    <span class="c-top"><span class="c-name">${esc(c.title || c.key)}${c.muted ? ' <span class="muted-ic" title="wyciszona" aria-label="wyciszona">🔕</span>' : ''}</span><span class="c-time">${shortTime(c.lastTs)}</span></span>
    <span class="c-bot"><span class="c-last">${last}</span>${c.unread ? `<span class="badge${c.muted ? ' dim' : ''}">${c.unread}</span>` : ''}</span></span></button>`;
}
export function renderCzaty() {
  for (const b of $('chatChips').children) b.classList.toggle('on', b.dataset.f === filter);
  const all = sortedConvs(), nUn = all.filter((c) => c.unread > 0 && !c.archived).length;
  const arch = all.filter((c) => c.archived), archNew = arch.filter((c) => c.unread > 0).length;
  if (filter === 'arch' && !arch.length) filter = 'all';
  $('chatChips').hidden = filter === 'arch';
  const ARCH_IC = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16v4H4zM6 11v8h12v-8M10 15h4"/></svg>';
  const top = filter === 'arch'
    ? `<button class="arch-row" data-arch="back"><span aria-hidden="true">‹</span><span class="grow"><b>Archiwum</b> <small>${arch.length} ${plural(arch.length, 'rozmowa', 'rozmowy', 'rozmów')}</small></span><small>wróć do czatów</small></button>`
    : arch.length ? `<button class="arch-row" data-arch="open">${ARCH_IC}<span class="grow">Archiwum <small>${arch.length} ${plural(arch.length, 'rozmowa', 'rozmowy', 'rozmów')}</small></span>${archNew ? `<b class="arch-new">${archNew} ${plural(archNew, 'nowa', 'nowe', 'nowych')}</b>` : ''}<span aria-hidden="true">›</span></button>` : '';
  const foot = filter === 'arch' ? '<p class="muted small pad">Rozmowy z archiwum nie pokazują się w Czatach i nie wysyłają powiadomień. Wiadomości dalej się zapisują. Przytrzymaj rozmowę, żeby ją przywrócić.</p>' : '';
  for (const b of $('chatChips').children) if (b.dataset.f === 'unread') b.textContent = nUn ? `Nieprzeczytane ${nUn}` : 'Nieprzeczytane';
  const list = all.filter(inFilter);
  $('convList').innerHTML = top + (list.length ? `<div class="conv-card">${list.map(convRow).join('')}</div>` + foot : `<p class="empty pad">${filter === 'unread' ? 'Wszystko przeczytane.' : filter === 'fav' ? 'Brak rozmów z ulubionymi kontaktami. Ulubione oznaczasz gwiazdką w Węzłach.' : R.connected ? 'Brak rozmów w tej grupie.' : 'Połącz radio, żeby pobrać kanały i wiadomości.'}</p>`);
}
export function renderPulpitChats() {
  const list = sortedConvs().filter((c) => c.lastTs && !c.archived).slice(0, 3);
  $('chatList').innerHTML = list.length ? list.map(convRow).join('') : `<p class="empty">${R.connected ? 'Jeszcze żadnych wiadomości.' : 'Połącz radio, żeby zobaczyć rozmowy.'}</p>`;
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-conv]'); if (b) openConversation(b.dataset.conv); });
$('convList').addEventListener('click', (e) => { const b = e.target.closest('[data-arch]'); if (b) { filter = b.dataset.arch === 'open' ? 'arch' : 'all'; renderCzaty(); } });

/* opcje rozmowy po przytrzymaniu wiersza na liście: archiwum, wyciszenie, usunięcie */
let cvKey = null, cvHold = null, cvFired = 0;
function openConvSheet(key, menu = false) {
  const c = C.convs.get(key); if (!c) return;
  cvKey = key; if (!menu) cvFired = Date.now();
  $('cvName').textContent = c.title || key;
  $('cvSub').textContent = c.kind === 'ch' ? 'kanał' : c.kind === 'room' ? 'room' : 'rozmowa prywatna';
  const pk = c.kind !== 'ch' ? (c.pubKey || c.key.slice(3)) : '', ct = pk && R.contacts.get(pk);
  $('cvActs').innerHTML = irow('data-cv="arch"', c.archived ? 'unarch' : 'arch', c.archived ? 'Przywróć z archiwum' : 'Przenieś do archiwum')
    + (ct ? irow('data-cv="fav"', 'star', ct.flags & 1 ? 'Usuń z ulubionych' : 'Dodaj do ulubionych') : '')
    + irow('data-cv="mute"', c.muted ? 'bell' : 'mute', c.muted ? 'Włącz powiadomienia' : 'Wycisz powiadomienia')
    + (ct ? irow('data-cv="route"', 'route', 'Znajdź trasę') : '')
    + irow('data-cv="del"', 'trash', 'Usuń rozmowę', '', 'danger');
  sheetApi.open('sheetConv');
}
const cvCancel = () => { if (cvHold) { clearTimeout(cvHold.t); cvHold = null; } };
for (const id of ['convList', 'chatList']) {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-conv]'); cvCancel(); if (b) cvHold = { x: e.clientX, y: e.clientY, t: setTimeout(() => { cvHold = null; openConvSheet(b.dataset.conv); }, 500) }; });
  el.addEventListener('pointermove', (e) => { if (cvHold && Math.hypot(e.clientX - cvHold.x, e.clientY - cvHold.y) > 10) cvCancel(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, cvCancel);
  el.addEventListener('contextmenu', (e) => { const b = e.target.closest('[data-conv]'); if (!b) return; e.preventDefault(); cvCancel(); if (Date.now() - cvFired > 800) openConvSheet(b.dataset.conv); });
}
document.addEventListener('click', (e) => { if (Date.now() - cvFired < 700) { e.preventDefault(); e.stopPropagation(); } }, true);
$('cvActs').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cv]'), c = C.convs.get(cvKey); if (!b || !c) return;
  sheetApi.close();
  if (b.dataset.cv === 'arch') await setArchived(cvKey, !c.archived);
  else if (b.dataset.cv === 'mute') await setMuted(cvKey, !c.muted);
  else if (b.dataset.cv === 'del') { if (await askDelete(cvKey) && conv && conv.key === cvKey) { conv = null; go('czaty'); return; } }
  else if (b.dataset.cv === 'fav' || b.dataset.cv === 'route') {
    const pk = c.pubKey || cvKey.slice(3);
    if (!R.connected) return toast('Najpierw połącz radio');
    if (b.dataset.cv === 'route') return nodeApi.route(pk);
    try { const ct = R.contacts.get(pk); await nodeApi.fav(pk, !(ct.flags & 1)); toast(ct.flags & 1 ? 'Dodano do ulubionych' : 'Usunięto z ulubionych'); } catch (err) { toast(err.message); }
  }
  renderCzaty();
});

/* ---------- rozmowa ---------- */
let conv = null, msgs = [], unreadFrom = null, unreadN = 0; // id pierwszej nieprzeczytanej wiadomości przy otwarciu rozmowy
/* Wiadomości, które przyjdą w trakcie wczytywania historii (np. pobieranie zaległych z radia zaraz po powrocie do aplikacji),
   czekają tu i są dokładane do wczytanej listy — odczyt z bazy mógł zacząć się przed ich zapisem. */
let loading = null, openGen = 0;
const sameMsg = (a, b) => a === b || (a.id != null && a.id === b.id);
function mergeMsgs(base, extra) {
  for (const m of extra) { const i = base.findIndex((x) => sameMsg(x, m)); if (i >= 0) base[i] = m; else base.push(m); }
  return base.sort((a, b) => a.ts - b.ts || (a.id || 0) - (b.id || 0));
}
export async function openConversation(key) {
  conv = C.convs.get(key);
  if (!conv) return;
  const my = ++openGen, pend = [];
  loading = { key, pend };
  go('rozmowa');
  $('convTitle').textContent = conv.title || key;
  renderMuteBtn();
  const ch = conv.kind === 'ch' ? C.channels.get(conv.idx) : null;
  $('convSub').textContent = conv.kind === 'ch' ? ((ch && ch.name.startsWith('#')) || (conv.title || '').startsWith('#') ? 'kanał hashtag' : conv.idx === 0 ? 'kanał publiczny' : 'kanał prywatny')
    : conv.kind === 'room' ? 'room' : 'wiadomość prywatna';
  $('msgInput').placeholder = conv.kind === 'ch' ? `Wiadomość do ${conv.title}` : 'Wiadomość';
  $('msgInput').value = ''; $('msgInput').style.height = 'auto';
  const unread = conv.unread || 0;
  let got = [];
  try { await markRead(key); got = await getMessages(key); }
  catch (e) { console.warn('rozmowa: odczyt historii', e); }
  finally { if (my === openGen) loading = null; } // nigdy nie zostawiamy blokady — inaczej rozmowa przestaje dostawać nowe wiadomości
  if (my !== openGen) return; // w międzyczasie otwarto inną rozmowę
  msgs = mergeMsgs(got, pend);
  // najstarsza nieprzeczytana: licząc od końca, unread-ta wiadomość od innych
  unreadFrom = null; unreadN = unread;
  if (unread > 0) {
    let n = 0;
    for (let i = msgs.length - 1; i >= 0; i--) if (!msgs[i].mine && ++n === unread) { unreadFrom = msgs[i].id; break; }
    if (unreadFrom == null) { const first = msgs.find((m) => !m.mine); if (first) unreadFrom = first.id; } // więcej nieprzeczytanych niż w historii
  }
  renderMsgs(true, chatOpts().oldest ? unread : 0);
  renderBackBadge();
  updateCount();
  onOpenHook(conv);
}
export function leaveConversation() { closeConv(); conv = null; loading = null; openGen++; }
/* po pobraniu zaległych wiadomości z radia i po powrocie do aplikacji: dociągamy z bazy to, czego otwarta rozmowa mogła nie dostać */
async function refreshOpen() {
  if (!conv || loading) return;
  const key = conv.key, my = openGen, got = await getMessages(key);
  if (my !== openGen || !conv || conv.key !== key) return;
  const add = got.filter((g) => !msgs.some((x) => sameMsg(x, g)));
  if (!add.length) return;
  mergeMsgs(msgs, add);
  renderMsgs(false);
}
chat.on('synced', refreshOpen);
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(refreshOpen, 300); });
/* licznik przy „wstecz”: w ilu innych (niewyciszonych) rozmowach czekają nieprzeczytane wiadomości */
function renderBackBadge() {
  const el = $('convBackN');
  const n = conv ? sortedConvs().filter((c) => c.key !== conv.key && c.unread > 0 && !c.muted && !c.archived).length : 0;
  el.hidden = !n; el.textContent = n > 99 ? '99+' : String(n);
  el.parentElement.setAttribute('aria-label', n ? `Wróć, nieprzeczytane rozmowy: ${n}` : 'Wróć');
}
chat.on('convs', renderBackBadge);
export const currentConv = () => conv;
export const findMsg = (id) => msgs.find((m) => String(m.id) === String(id));
export const currentMsgs = () => msgs;
export const rerenderMsgs = () => conv && renderMsgs(false);
export function insertText(s) {
  const t = $('msgInput'); t.value = (t.value ? t.value.replace(/\s*$/, ' ') : '') + s; t.focus(); updateCount();
}
let onOpenHook = () => {};
export const setOnOpen = (fn) => { onOpenHook = fn; };

function renderMsgs(scroll, unread = 0) {
  const el = $('msgList'), cfg = metaCfg();
  let day = '', html = '';
  for (const m of msgs) {
    const d = new Date(m.ts).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
    if (d !== day) { day = d; html += `<div class="day">${d === new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' }) ? 'dziś' : esc(d)}</div>`; }
    if (unreadFrom != null && m.id === unreadFrom) html += `<div class="unread-sep" id="unreadSep"><span>Nowe wiadomości${unreadN ? ` (${unreadN})` : ''}</span></div>`;
    const blk = !m.mine && isBlocked(m.from);
    const reacts = m.reacts && m.reacts.length ? `<div class="chips-r">${m.reacts.map((r) => `<span>${esc(r)}</span>`).join('')}</div>` : '';
    html += `<div class="msg${m.mine ? ' mine' : ''}${blk ? ' blocked' : ''}" data-mid="${m.id}">${!m.mine && conv.kind !== 'dm' ? `<span class="who">${esc(m.from)}</span>` : ''}<div class="bubble">${blk ? 'Wiadomość od zablokowanego nadawcy' : mentions(m.text)}</div>${reacts}<div class="meta">${metaHtml(m, cfg)}</div></div>`;
  }
  if (!msgs.length) html = `<p class="empty" style="align-self:center">Brak wiadomości. Napisz pierwszą.</p>`;
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  el.innerHTML = html;
  const sep = scroll && unread ? document.getElementById('unreadSep') : null;
  if (sep) el.scrollTop += sep.getBoundingClientRect().top - el.getBoundingClientRect().top - 8; // od najstarszej nieprzeczytanej
  else if (scroll || atBottom) el.scrollTop = el.scrollHeight;
}

chat.on('msg', (m) => {
  if (loading) { if (m.conv === loading.key) loading.pend.push(m); return; }
  if (!conv || m.conv !== conv.key) return;
  const i = msgs.findIndex((x) => x === m || (x.id != null && x.id === m.id));
  if (i >= 0) msgs[i] = m;
  else { msgs.push(m); if (msgs.length > 1 && msgs[msgs.length - 2].ts > m.ts) msgs.sort((a, b) => a.ts - b.ts); } // zaległa wiadomość z radia — na swoje miejsce
  if (m.mine) unreadFrom = null; // po wysłaniu własnej wiadomości znacznik nie jest już potrzebny
  renderMsgs(m.mine);
});

function updateCount() {
  if (!conv) return;
  const lim = textLimit(conv), n = byteLen($('msgInput').value);
  $('msgCount').textContent = `${n}/${lim}`;
  $('msgCount').classList.toggle('over', n > lim);
  $('msgSend').disabled = !n || n > lim;
}
$('msgInput').addEventListener('input', () => {
  const t = $('msgInput'); t.style.height = 'auto'; t.style.height = Math.min(120, t.scrollHeight) + 'px';
  updateCount();
});
async function doSend() {
  const t = $('msgInput'), text = t.value;
  if (!conv || !text.trim()) return;
  t.value = ''; t.style.height = 'auto'; updateCount();
  try { await sendText(conv, text); }
  catch (e) { t.value = text; updateCount(); alert('Nie wysłano: ' + e.message); }
}
$('msgSend').addEventListener('click', doSend);
$('msgInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); } });

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-dm]');
  if (!b) return;
  const c = R.contacts.get(b.dataset.dm);
  if (c) openConversation(openDm(c).key);
});

/* ---------- Ustawienia → Czaty ---------- */
function renderSendOpts() {
  const o = sendOpts();
  $('sendOpts').innerHTML = `<div class="r"><span class="k">Liczba prób<small>wiadomość prywatna; każda próba czeka na potwierdzenie odbiorcy</small></span><span class="stepper"><button data-so="-" aria-label="Mniej prób"${o.tries <= 1 ? ' disabled' : ''}>−</button><b id="soTries">${o.tries}</b><button data-so="+" aria-label="Więcej prób"${o.tries >= 5 ? ' disabled' : ''}>+</button></span></div>
    <div class="r"><span class="k">Ostatnia próba floodem<small>gdy zapisana trasa nie odpowiada, ostatnia próba idzie przez wszystkie repeatery i szuka nowej trasy</small></span><button class="switch" role="switch" aria-label="Ostatnia próba floodem" aria-checked="${o.lastFlood}" data-so="lastFlood"></button></div>
    <div class="r"><span class="k">Kanały: ponów, gdy nikt nie powtórzył<small>jeśli przez 10 s żaden repeater nie powtórzy wiadomości, wyślij ją jeszcze raz (najwyżej raz)</small></span><button class="switch" role="switch" aria-label="Ponów na kanale" aria-checked="${o.chRetry}" data-so="chRetry"></button></div>`;
}
$('sendOpts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-so]'); if (!b) return;
  const o = sendOpts(), k = b.dataset.so;
  if (k === '+' || k === '-') o.tries = Math.max(1, Math.min(5, o.tries + (k === '+' ? 1 : -1))); else o[k] = !o[k];
  store.set('sendOpts', o); renderSendOpts();
});
$('msgList').addEventListener('click', async (e) => {
  const c = e.target.closest('[data-cancel]'), r = e.target.closest('[data-resend]');
  const m = (c || r) && msgs.find((x) => String(x.id) === (c || r).dataset[c ? 'cancel' : 'resend']);
  if (!m || !conv) return;
  if (c) { cancelSend(m); return; }
  try { await resend(conv, m); } catch (err) { alert('Nie wysłano: ' + err.message); }
  rerenderMsgs();
});
const META_ROWS = [['hops', 'Liczba hopów', 'np. 3 hopy albo „bezpośrednio”'], ['trace', 'Trasa (trace)', 'kody repeaterów, którymi przyszła'], ['rx', 'Ile razy odebrano', 'kopie tej samej wiadomości'], ['snr', 'SNR', 'jakość sygnału ostatniego hopu']];
const OPT_ROWS = [['preview', 'Podgląd wiadomości na liście', 'ostatnia wiadomość pod nazwą rozmowy na liście czatów'], ['oldest', 'Otwieraj na najstarszej nieprzeczytanej', 'wyłączone: rozmowa otwiera się na najnowszej wiadomości']];
$('chatOpts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-opt]');
  if (!b) return;
  const o = chatOpts(); o[b.dataset.opt] = !o[b.dataset.opt]; store.set('chatOpts', o);
  renderUstCzaty();
});
export function renderUstCzaty() {
  renderSendOpts();
  const o = chatOpts();
  $('chatOpts').innerHTML = OPT_ROWS.map(([k, t, d]) => `<div class="r"><span class="k">${t}<small>${d}</small></span><button class="switch" role="switch" aria-label="${t}" aria-checked="${o[k]}" data-opt="${k}"><i></i></button></div>`).join('');
  const cfg = metaCfg();
  $('metaToggles').innerHTML = META_ROWS.map(([k, t, s]) => `<div class="r"><span class="k">${t}<small>${s}</small></span><button class="switch" role="switch" aria-label="${t}" aria-checked="${cfg[k]}" data-meta="${k}"></button></div>`).join('');
  $('metaPreview').innerHTML = metaHtml({ ts: Date.now(), hops: 3, path: ['e40d', 'a3f1', '7c02'], rx: 3, snr: 4.5 }, cfg);
}
$('metaToggles').addEventListener('click', (e) => {
  const b = e.target.closest('[data-meta]');
  if (!b) return;
  const cfg = metaCfg(); cfg[b.dataset.meta] = !cfg[b.dataset.meta]; store.set('chatMeta', cfg);
  renderUstCzaty();
});

document.getElementById('clearChHist').addEventListener('click', async () => {
  if (!confirm('Usunąć z telefonu historię wszystkich kanałów? Kanały w radiu i rozmowy prywatne zostają.')) return;
  await clearChannelHistory();
  alert('Historia kanałów wyczyszczona');
});

/* usuwanie rozmowy: ikona kosza w rozmowie albo przytrzymanie rozmowy na liście */
async function askDelete(key) {
  const c = C.convs.get(key);
  if (!c) return false;
  const msg = c.kind === 'ch'
    ? `Usunąć kanał ${c.title} z radia? Historia tego kanału na telefonie też zostanie usunięta.`
    : `Usunąć rozmowę z ${c.title} z telefonu? Kontakt w radiu zostaje.`;
  if (!confirm(msg)) return false;
  try { await deleteConversation(key); return true; } catch (e) { alert('Nie usunięto: ' + e.message); return false; }
}
document.getElementById('convMore').addEventListener('click', () => { if (conv) openConvSheet(conv.key, true); });
document.getElementById('convDel').addEventListener('click', async () => { if (conv && await askDelete(conv.key)) { conv = null; go('czaty'); } });
let lpT = 0;
document.getElementById('convList').addEventListener('contextmenu', (e) => { const b = e.target.closest('[data-conv]'); if (b) { e.preventDefault(); askDelete(b.dataset.conv); } });
document.getElementById('convList').addEventListener('touchstart', (e) => { const b = e.target.closest('[data-conv]'); if (!b) return; clearTimeout(lpT); lpT = setTimeout(() => { lpT = -1; askDelete(b.dataset.conv); }, 650); }, { passive: true });
for (const ev of ['touchend', 'touchmove', 'touchcancel']) document.getElementById('convList').addEventListener(ev, (e) => { if (lpT === -1 && ev === 'touchend') { e.preventDefault(); } clearTimeout(lpT); if (ev !== 'touchend') lpT = 0; }, { passive: false });

/* wyciszanie powiadomień rozmowy (dzwonek w nagłówku rozmowy) */
const BELL = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/></svg>';
const BELL_OFF = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2H8M10 20a2 2 0 0 0 4 0M3 3l18 18"/></svg>';
export function renderMuteBtn() {
  const b = document.getElementById('convMute');
  const on = !!(conv && C.convs.get(conv.key) && C.convs.get(conv.key).muted);
  b.innerHTML = on ? BELL_OFF : BELL;
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? 'Włącz powiadomienia' : 'Wycisz powiadomienia');
  b.style.color = on ? 'var(--muted)' : '';
}
document.getElementById('convMute').addEventListener('click', async () => {
  if (!conv) return;
  const on = !(C.convs.get(conv.key) || {}).muted;
  await setMuted(conv.key, on);
  renderMuteBtn();
  const t = document.getElementById('toast');
  if (t) { t.textContent = on ? 'Wyciszono — bez powiadomień z tej rozmowy' : 'Powiadomienia włączone'; t.hidden = false; setTimeout(() => { t.hidden = true; }, 2200); }
});

/* ---------- Nowa rozmowa: kanały z radia i kontakty (companiony, roomy), z wyszukiwaniem ---------- */
let sheetApi = { open: () => {}, close: () => {} };
let nodeApi = { route: () => {}, fav: async () => {} };
export function setNodeApi(o) { nodeApi = o; }
function toast(msg) { const t = document.getElementById('toast'); if (t) { t.textContent = msg; t.hidden = false; setTimeout(() => { t.hidden = true; }, 2200); } }
export function initChatSheets(o) { sheetApi = o; }
function renderNewChat() {
  const q = $('ncSearch').value.trim().toLowerCase();
  const chs = [...C.channels.values()].filter((c) => c.dupOf == null && c.name.toLowerCase().includes(q)).map((c) => [`ch|${c.key}`, c.name, 'kanał']);
  const cts = [...R.contacts.values()].filter((c) => (!c.type || c.type === 1 || c.type === 3) && (c.name || '').toLowerCase().includes(q))
    .sort((a, b) => ((b.flags & 1) - (a.flags & 1)) || (a.name || '').localeCompare(b.name || '', 'pl'))
    .map((c) => [`dm|${c.pubKey}`, `${c.flags & 1 ? '★ ' : ''}${c.name || 'bez nazwy'}`, c.type === 3 ? 'room' : 'kontakt']);
  const list = [...chs, ...cts].slice(0, 200);
  $('ncList').innerHTML = list.length ? list.map(([k, n, t]) => `<button class="row-btn" data-nc="${esc(k)}"><span>${esc(n)}</span><small>${t}</small></button>`).join('')
    : `<p class="empty">${R.contacts.size || C.channels.size ? 'Nic nie pasuje do wyszukiwania.' : 'Połącz radio, żeby pobrać kontakty i kanały.'}</p>`;
}
$('newChatBtn').addEventListener('click', () => { $('ncSearch').value = ''; renderNewChat(); sheetApi.open('sheetNewChat'); });
$('ncSearch').addEventListener('input', renderNewChat);
$('ncList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-nc]');
  if (!b) return;
  const [kind, id] = [b.dataset.nc.slice(0, 2), b.dataset.nc.slice(3)];
  sheetApi.close();
  if (kind === 'ch') { if (C.convs.has(id)) openConversation(id); return; }
  const c = R.contacts.get(id);
  if (c) openConversation(openDm(c).key);
});
