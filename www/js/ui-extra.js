/* MeshSpeed — etap 1 cz. 2: opcje wiadomości, szybkie wiadomości, trasa na mapie, logowanie do roomu. */
import { C, sortedConvs, sendText, openDm, react, isBlocked, setBlocked, roomLogin, roomPassword, resend } from './chat.js';
import { R } from './radio.js';
import { myPos } from './mapper.js';
import { ADV_TYPE } from './protocol.js';
import { currentConv, findMsg, rerenderMsgs, insertText, setOnOpen, openConversation } from './ui-chat.js';
import { $, esc, nf, plural, store, distBearing, fmtDist } from './util.js';
import { darkTiles } from './util.js';

let go = () => {}, toast = (m) => alert(m);
export function initExtraUi(navigate, toastFn) { go = navigate; toast = toastFn; }

/* ---------- arkusze ---------- */
const SHEETS = ['sheetMsg', 'sheetQuick', 'sheetPick', 'sheetWidgets', 'sheetDump', 'sheetSf8'];
function openSheet(id) { SHEETS.forEach((s) => { $(s).hidden = s !== id; }); $('sheetBg').hidden = false; }
export function closeSheets() { SHEETS.forEach((s) => { $(s).hidden = true; }); $('sheetBg').hidden = true; $('sheetAdvert').hidden = true; }
$('sheetBg').addEventListener('click', closeSheets);

/* ---------- opcje wiadomości ---------- */
const REACTS = ['👍', '❤️', '😂', '😮', '🙏', '✅'];
let sel = null;
const tm = (ts) => new Date(ts).toLocaleTimeString('pl-PL');
const contactByName = (name) => [...R.contacts.values()].find((c) => c.name === name);

$('msgList').addEventListener('click', (e) => {
  const el = e.target.closest('.msg[data-mid]');
  if (!el || e.target.closest('a')) return;
  const m = findMsg(el.dataset.mid);
  if (m) openMsgSheet(m);
});

function openMsgSheet(m) {
  sel = m;
  const conv = currentConv(), blk = !m.mine && isBlocked(m.from);
  $('smFrom').textContent = m.mine ? 'Ty' : m.from;
  $('smText').textContent = blk ? 'Wiadomość od zablokowanego nadawcy' : m.text;
  $('smTime').textContent = new Date(m.ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  $('smReacts').innerHTML = m.mine ? '' : REACTS.map((r) => `<button data-react="${r}" aria-label="Reakcja ${r}">${r}</button>`).join('');
  const hops = m.direct ? 'trasa stała' : m.hops == null ? '—' : m.hops === 0 ? 'bezp.' : String(m.hops);
  const det = m.mine
    ? [['Wysłano', tm(m.ts)], ['Stan', { sending: 'wysyłam', retry: 'ponawiam', sent: 'wysłano', heard: 'powtórzone', delivered: 'doręczono', failed: 'nie doręczono' }[m.status] || '—'],
      [conv.kind === 'ch' ? 'Powtórzenia' : 'Próby', conv.kind === 'ch' ? '×' + (m.rx || 0) : String(m.attempt || 1)]]
    : [['Przeskoki', hops], ['SNR', m.snr != null ? nf(m.snr, 1) + ' dB' : '—'], ['Hash ścieżki', m.hs ? `${m.hs} ${plural(m.hs, 'bajt', 'bajty', 'bajtów')}` : '—'],
      ['Odebrano', '×' + (m.rx || 1)], ['Wysłano', m.sentTs ? tm(m.sentTs * 1000) : '—'], ['Dotarło', tm(m.ts)]];
  $('smDetails').innerHTML = det.map(([k, v]) => `<div class="det"><span>${k}</span><b>${esc(v)}</b></div>`).join('');
  $('smTrace').hidden = !(m.path && m.path.length);
  const acts = [];
  if (!m.mine) {
    acts.push(['mention', `Wspomnij (@${m.from})`]);
    const c = conv.kind === 'dm' ? null : contactByName(m.from);
    if (c && c.type === 1) acts.push(['dm', 'Wyślij DM']);
  }
  if (m.mine && (m.status === 'failed' || (m.status === 'sent' && !m.rx && Date.now() - m.ts > 15000))) acts.push(['resend', 'Wyślij ponownie']);
  acts.push(['copy', 'Kopiuj'], ['forward', 'Przekaż dalej']);
  if (!m.mine) acts.push(['block', blk ? 'Odblokuj nadawcę' : 'Zablokuj nadawcę']);
  $('smActions').innerHTML = acts.map(([k, l]) => `<button class="row-btn${k === 'block' && !blk ? ' warn' : ''}"${k === 'resend' ? ' style="color:var(--accent);font-weight:600"' : ''} data-act="${k}">${esc(l)}</button>`).join('');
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
  if (act === 'mention') insertText(`@[${m.from}] `);
  if (act === 'dm') { const c = contactByName(m.from); if (c) openConversation(openDm(c).key); }
  if (act === 'resend') { try { await resend(currentConv(), m); rerenderMsgs(); } catch (err) { toast('Nie wysłano: ' + err.message); } }
  if (act === 'copy') { try { await navigator.clipboard.writeText(m.text); toast('Skopiowano'); } catch { toast('Nie udało się skopiować'); } }
  if (act === 'forward') openPicker(m);
  if (act === 'block') { const on = !isBlocked(m.from); setBlocked(m.from, on); rerenderMsgs(); toast(on ? `Zablokowano: ${m.from}` : `Odblokowano: ${m.from}`); }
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
const QDEF = ['Jestem na szczycie', 'Słyszę Cię', 'Wracam', 'QRT', 'Sprawdź zasięg', 'OK, odebrałem'];
const templates = () => store.get('quick', QDEF);
let qEdit = false;
function renderQuick() {
  $('qList').innerHTML = templates().map((q, i) => `<button data-q="${i}">${esc(q)}${qEdit ? '<span class="x" aria-label="Usuń">×</span>' : ''}</button>`).join('');
  $('qAdd').hidden = !qEdit;
  $('qEdit').textContent = qEdit ? 'Gotowe' : 'Edytuj';
}
$('quickBtn').addEventListener('click', () => { qEdit = false; renderQuick(); openSheet('sheetQuick'); });
$('qEdit').addEventListener('click', () => { qEdit = !qEdit; renderQuick(); });
$('qList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-q]');
  if (!b) return;
  const list = templates(), i = +b.dataset.q;
  if (qEdit) { list.splice(i, 1); store.set('quick', list); renderQuick(); return; }
  closeSheets(); insertText(list[i]);
});
$('qAddBtn').addEventListener('click', () => {
  const v = $('qNew').value.trim();
  if (!v) return;
  store.set('quick', [...templates(), v.slice(0, 120)]); $('qNew').value = ''; renderQuick();
});
$('qPos').addEventListener('click', () => {
  closeSheets();
  const put = (lat, lon) => insertText(`${lat.toFixed(5)}, ${lon.toFixed(5)}`);
  if (R.self && R.self.hasPos) return put(R.self.lat, R.self.lon);
  if (!navigator.geolocation) return toast('Brak pozycji: radio nie ma GPS, a telefon nie udostępnia lokalizacji');
  navigator.geolocation.getCurrentPosition((p) => put(p.coords.latitude, p.coords.longitude), () => toast('Nie udało się odczytać pozycji telefonu'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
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

function showTrace(m, conv) {
  go('trasa');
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
