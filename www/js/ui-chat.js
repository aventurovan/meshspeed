/* MeshSpeed — ekrany czatu i węzłów (etap 1). */
import { chat, C, sortedConvs, getMessages, markRead, closeConv, sendText, textLimit, byteLen, openDm, isBlocked } from './chat.js';
import { R } from './radio.js';
import { ADV_TYPE, nodeCode } from './protocol.js';
import { $, esc, nf, ago, plural, store } from './util.js';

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

function metaHtml(m, cfg = metaCfg()) {
  const parts = [`<span>${hhmm(m.ts)}</span>`];
  if (!m.mine) {
    if (cfg.hops) { const h = m.direct ? 'trasa stała' : hopsTxt(m.hops); if (h) parts.push(`<span>${h}</span>`); }
    if (cfg.trace && m.path && m.path.length) parts.push(`<span>${m.path.map((x) => esc(x.toUpperCase())).join('→')}</span>`);
    if (cfg.rx && m.rx) parts.push(`<span class="acc">×${m.rx}</span>`);
    if (cfg.snr && m.snr != null) parts.push(`<span class="${m.snr >= 5 ? 'ok' : m.snr >= 0 ? 'warn' : 'bad'}">SNR ${nf(m.snr, 1)}</span>`);
  } else {
    const st = {
      sending: ['warn', m.attempt > 1 ? `Wysyłam (próba ${m.attempt}/3)` : 'Wysyłam…'],
      retry: ['warn', `Ponawiam ${m.attempt}/3`],
      sent: ['', 'Wysłano'],
      heard: ['ok', `Powtórzone ×${m.rx || 1}`],
      delivered: ['ok', m.rtt ? `Doręczono · ${nf(m.rtt / 1000, 1)} s` : 'Doręczono'],
      failed: ['bad', 'Nie doręczono'],
    }[m.status] || ['', ''];
    if (cfg.trace && m.path && m.path.length) parts.push(`<span>${m.path.map((x) => esc(x.toUpperCase())).join('→')}</span>`);
    parts.push(`<span class="${st[0]}">${st[1]}</span>`);
  }
  return parts.join('');
}

const mentions = (t) => esc(t).replace(/@\[([^\]]+)\]|@([\p{L}\p{N}_\-.]+)/gu, (s) => `<span class="mention">${s}</span>`);

/* ---------- lista rozmów ---------- */
const FILTERS = [['all', 'Wszystkie'], ['ch', 'Kanały'], ['dm', 'Prywatne'], ['room', 'Roomy']];
let filter = 'all';
$('chatChips').innerHTML = FILTERS.map(([k, l]) => `<button data-f="${k}">${l}</button>`).join('');
$('chatChips').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderCzaty(); } });

function avatar(c) {
  if (c.kind === 'ch') return `<span class="avatar">#</span>`;
  const ini = (c.title || '?').replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  return `<span class="avatar ${c.kind === 'room' ? 'room' : 'dm'}">${esc(ini)}</span>`;
}
function convRow(c) {
  const showFrom = c.lastFrom && (c.kind !== 'dm' || c.lastFrom === 'Ty');
  const last = c.lastText ? `${showFrom ? esc(c.lastFrom) + ': ' : ''}${esc(c.lastText)}` : '<i>brak wiadomości</i>';
  return `<button class="conv" data-conv="${esc(c.key)}">${avatar(c)}<span class="c-mid">
    <span class="c-top"><span class="c-name">${esc(c.title || c.key)}</span><span class="c-time">${shortTime(c.lastTs)}</span></span>
    <span class="c-bot"><span class="c-last">${last}</span>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</span></span></button>`;
}
export function renderCzaty() {
  for (const b of $('chatChips').children) b.classList.toggle('on', b.dataset.f === filter);
  const list = sortedConvs().filter((c) => filter === 'all' || c.kind === filter);
  $('convList').innerHTML = list.length ? list.map(convRow).join('') : `<p class="empty pad">${R.connected ? 'Brak rozmów w tej grupie.' : 'Połącz radio, żeby pobrać kanały i wiadomości.'}</p>`;
}
export function renderPulpitChats() {
  const list = sortedConvs().filter((c) => c.lastTs).slice(0, 3);
  $('chatList').innerHTML = list.length ? list.map(convRow).join('') : `<p class="empty">${R.connected ? 'Jeszcze żadnych wiadomości.' : 'Połącz radio, żeby zobaczyć rozmowy.'}</p>`;
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-conv]'); if (b) openConversation(b.dataset.conv); });

/* ---------- rozmowa ---------- */
let conv = null, msgs = [];
export async function openConversation(key) {
  conv = C.convs.get(key);
  if (!conv) return;
  go('rozmowa');
  $('convTitle').textContent = conv.title || key;
  const ch = conv.kind === 'ch' ? C.channels.get(conv.idx) : null;
  $('convSub').textContent = conv.kind === 'ch' ? ((ch && ch.name.startsWith('#')) || (conv.title || '').startsWith('#') ? 'kanał hashtag' : conv.idx === 0 ? 'kanał publiczny' : 'kanał prywatny')
    : conv.kind === 'room' ? 'room' : 'wiadomość prywatna';
  $('msgInput').placeholder = conv.kind === 'ch' ? `Wiadomość do ${conv.title}` : 'Wiadomość';
  $('msgInput').value = ''; $('msgInput').style.height = 'auto';
  await markRead(key);
  msgs = await getMessages(key);
  renderMsgs(true);
  updateCount();
  onOpenHook(conv);
}
export function leaveConversation() { closeConv(); conv = null; }
export const currentConv = () => conv;
export const findMsg = (id) => msgs.find((m) => String(m.id) === String(id));
export const rerenderMsgs = () => conv && renderMsgs(false);
export function insertText(s) {
  const t = $('msgInput'); t.value = (t.value ? t.value.replace(/\s*$/, ' ') : '') + s; t.focus(); updateCount();
}
let onOpenHook = () => {};
export const setOnOpen = (fn) => { onOpenHook = fn; };

function renderMsgs(scroll) {
  const el = $('msgList'), cfg = metaCfg();
  let day = '', html = '';
  for (const m of msgs) {
    const d = new Date(m.ts).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
    if (d !== day) { day = d; html += `<div class="day">${d === new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' }) ? 'dziś' : esc(d)}</div>`; }
    const blk = !m.mine && isBlocked(m.from);
    const reacts = m.reacts && m.reacts.length ? `<div class="chips-r">${m.reacts.map((r) => `<span>${esc(r)}</span>`).join('')}</div>` : '';
    html += `<div class="msg${m.mine ? ' mine' : ''}${blk ? ' blocked' : ''}" data-mid="${m.id}">${!m.mine && conv.kind !== 'dm' ? `<span class="who">${esc(m.from)}</span>` : ''}<div class="bubble">${blk ? 'Wiadomość od zablokowanego nadawcy' : mentions(m.text)}</div>${reacts}<div class="meta">${metaHtml(m, cfg)}</div></div>`;
  }
  if (!msgs.length) html = `<p class="empty" style="align-self:center">Brak wiadomości. Napisz pierwszą.</p>`;
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  el.innerHTML = html;
  if (scroll || atBottom) el.scrollTop = el.scrollHeight;
}

chat.on('msg', (m) => {
  if (!conv || m.conv !== conv.key) return;
  const i = msgs.findIndex((x) => x === m || (x.id != null && x.id === m.id));
  if (i >= 0) msgs[i] = m; else msgs.push(m);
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

/* ---------- węzły ---------- */
const NFILTERS = [['2', 'Repeatery'], ['1', 'Kontakty'], ['3', 'Roomy'], ['all', 'Wszystkie']];
let nfilter = 'all';
$('nodeChips').innerHTML = NFILTERS.map(([k, l]) => `<button data-nf="${k}">${l}</button>`).join('');
$('nodeChips').addEventListener('click', (e) => { const b = e.target.closest('[data-nf]'); if (b) { nfilter = b.dataset.nf; renderWezly(); } });
$('nodeSearch').addEventListener('input', () => renderWezly());

export function renderWezly() {
  for (const b of $('nodeChips').children) b.classList.toggle('on', b.dataset.nf === nfilter);
  const q = $('nodeSearch').value.trim().toLowerCase(), bytes = (R.dev && R.dev.pathBytes) || 2;
  const list = [...R.contacts.values()]
    .filter((c) => nfilter === 'all' || String(c.type) === nfilter)
    .filter((c) => !q || c.name.toLowerCase().includes(q) || c.pubKey.startsWith(q))
    .sort((a, b) => (b.lastAdvert || 0) - (a.lastAdvert || 0));
  if (!list.length) { $('nodeList').innerHTML = `<p class="empty">${R.contacts.size ? 'Brak węzłów pasujących do wyszukiwania.' : 'Połącz radio, żeby pobrać kontakty.'}</p>`; return; }
  $('nodeList').innerHTML = list.slice(0, 300).map((c) => {
    const heard = R.heard.get(nodeCode(c.pubKey, bytes));
    const path = c.outPathLen < 0 ? 'trasa: flood' : c.outPathLen === 0 ? 'trasa: bezpośrednio' : `trasa: ${c.outPathLen & 63} ${plural(c.outPathLen & 63, 'hop', 'hopy', 'hopów')}`;
    const act = c.type === 1 || c.type === 3 ? `<button class="n-act" data-dm="${c.pubKey}">Napisz</button>` : c.type === 2 ? `<button class="n-act" data-tr="${nodeCode(c.pubKey, bytes)}">Trace</button>` : '';
    return `<div class="node${c.type === 2 || c.type === 3 ? ' click' : ''}"${c.type === 2 || c.type === 3 ? ` data-rp="${c.pubKey}"` : ''}><span class="code">${nodeCode(c.pubKey, bytes)}</span><span class="n-mid">
      <span class="n-name">${esc(c.name || 'bez nazwy')}</span>
      <span class="n-sub">${esc(ADV_TYPE[c.type] || 'węzeł')} · advert ${c.lastAdvert ? ago(c.lastAdvert * 1000) : '—'} · ${path}${heard ? ` · <span style="color:var(--good)">w zasięgu, SNR ${nf(heard.snr, 1)}</span>` : ''}</span></span>${act}</div>`;
  }).join('') + (list.length > 300 ? `<p class="empty">… i ${list.length - 300} więcej — zawęź wyszukiwanie.</p>` : '');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-dm]');
  if (!b) return;
  const c = R.contacts.get(b.dataset.dm);
  if (c) openConversation(openDm(c).key);
});

/* ---------- Ustawienia → Czaty ---------- */
const META_ROWS = [['hops', 'Liczba hopów', 'np. 3 hopy albo „bezpośrednio”'], ['trace', 'Trasa (trace)', 'kody repeaterów, którymi przyszła'], ['rx', 'Ile razy odebrano', 'kopie tej samej wiadomości'], ['snr', 'SNR', 'jakość sygnału ostatniego hopu']];
export function renderUstCzaty() {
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
