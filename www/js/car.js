/* MeshSpeed — Android: wtyczka MeshCar (Android Auto, powiadomienia o wiadomościach, praca w tle).
 * Aplikacja co kilka sekund podaje stan do auta; z auta i z powiadomień wracają akcje (Discovery, Mapper, odpowiedź). */
import { radio, R, nearMin } from './radio.js';
import { ble } from './ble.js';
import { nodeCode } from './protocol.js';
import { chat, C, sendText, markRead, openConvKey, getMessages } from './chat.js';
import { openConversation } from './ui-chat.js';
import { mapper, M, start, stop, presetIssue, repName, repPos, myPos, effInterval } from './mapper.js';
import { D, tools, discover } from './tools.js';
import { distBearing, fmtDist, nf, ago, store, quickTexts } from './util.js';
import { myBattPct } from './battcal.js';
import { watchState, mapperLive } from './watch.js';

const Cap = window.Capacitor;
const ANDROID = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && Cap.getPlatform() === 'android');
const Car = ANDROID ? Cap.registerPlugin('MeshCar') : null;
const IOS = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && Cap.getPlatform() === 'ios');
const LN = IOS ? Cap.registerPlugin('LocalNotifications') : null; // iOS: powiadomienia lokalne o wiadomościach
let regQuick = null; // szybkie wiadomości zarejestrowane jako przyciski powiadomienia (iOS)
export const carAvailable = () => !!Car;
export { Car };

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const where = (pos, me) => { if (!pos || !me) return ''; const d = distBearing(me, pos); return `${fmtDist(d.dist)} ${d.dir}`; };
const hhmm = (ts) => new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
const bytes = () => (R.dev && R.dev.pathBytes) || 2;

/* repeater po kodzie z nagłówka trasy albo po 8 bajtach klucza */
function repByCode(code) {
  const c = [...R.contacts.values()].find((x) => nodeCode(x.pubKey, bytes()) === code);
  if (c) return { id: c.pubKey.slice(0, 16), name: c.name, lat: c.lat || c.lon ? c.lat : null, lon: c.lat || c.lon ? c.lon : null };
  const r = [...M.reps.values()].find((x) => x.id.toUpperCase().startsWith(code));
  return r ? { id: r.id, name: r.name || code, lat: r.lat, lon: r.lon } : { id: code.toLowerCase(), name: code, lat: null, lon: null };
}
function heardReps(me) {
  const win = nearMin() * 60000, now = Date.now(), out = [];
  for (const [code, v] of R.heard) {
    if (now - v.ts > win) continue;
    const r = repByCode(code), pos = r.lat != null ? { lat: r.lat, lon: r.lon } : null;
    out.push({ name: r.name, snr: v.snr, ts: v.ts, ...(pos || {}),
      sub: [where(pos, me), ago(v.ts), 'bezpośrednio'].filter(Boolean).join(' · '),
      details: [['SNR u Ciebie', `${nf(v.snr, 1)} dB`], ['Odległość i kierunek', where(pos, me) || 'brak pozycji'], ['Ostatnio usłyszany', `${hhmm(v.ts)} · ${ago(v.ts)}`], ['Kod', code]] });
  }
  return out.sort((a, b) => (b.ts - a.ts) || (b.snr - a.snr));
}
function discoveryState(me) {
  const last = D.last;
  if (!last) return { at: 0, running: D.running, hits: [] };
  const hits = last.hits.map((h) => {
    const pos = repPos(h.key) || (h.contact && (h.contact.lat || h.contact.lon) ? h.contact : null);
    return { name: h.name || repName(h.key) || h.code, snr: h.snr, ...(pos ? { lat: pos.lat, lon: pos.lon } : {}),
      sub: [`u rpt ${nf(h.up, 1)}`, where(pos, me)].filter(Boolean).join(' · '),
      details: [['SNR u Ciebie / u repeatera', `${nf(h.snr, 1)} / ${nf(h.up, 1)} dB`], ['Odległość i kierunek', where(pos, me) || 'brak pozycji'], ['Odpowiedział', hhmm(last.at)], ['Kod', h.code]] };
  });
  const answered = new Set(last.hits.map((h) => h.code));
  const missing = heardReps(me).filter((r) => !answered.has(r.details[3][1])).map((r) => r.name).slice(0, 4).join(', ');
  return { at: last.at, running: D.running, hits, missing };
}
function mapperState() {
  const left = M.running && !M.paused ? Math.max(0, Math.ceil((M.nextAt - Date.now()) / 1000)) : null;
  const st = M.running ? (M.paused ? 'pauza' : 'aktywny') : 'wyłączony';
  const last = M.last;
  const lastShort = last ? (last.hits.length ? last.hits.slice(0, 2).map((h) => `${repName(h.id)} ${nf(h.dn, 1)}`).join(', ') : 'brak odpowiedzi') : '—';
  return { running: M.running, state: st,
    line: M.running ? `${M.stats.sent} pingi · ${M.stats.hit} traf. · ${left != null ? `następny za ${left} s` : 'czekam na ruch'}` : (presetIssue() ? 'niedostępny: ' + presetIssue().split('.')[0] : 'dotknij, żeby włączyć'),
    short: `${M.stats.sent} pingów · ${M.stats.hit} trafionych`, ready: `ping co ${M.interval} s${M.interval === 20 ? ' (szybciej przy prędkości)' : ''} · GPS ${store.get('mapGps', 'phone') === 'radio' ? 'radia' : 'telefonu'}`, lastShort };
}
function pingsState() {
  const out = [];
  for (const p of M.history.slice(0, 6)) {
    const t = new Date(p.at).toLocaleTimeString('pl-PL');
    if (!p.hits.length) out.push({ name: 'brak odpowiedzi', sub: `ping ${p.n || '—'} · ${t}` });
    for (const h of p.hits) { const pos = repPos(h.id); out.push({ name: repName(h.id), snr: h.dn, sub: `ping ${p.n || '—'} · ${t} · u rpt ${nf(h.up, 1)}${pos ? ' · ' + where(pos, p.pos) : ''}` }); }
  }
  return out.slice(0, 6);
}

let pushT = 0, lastPush = 0;
function push() {
  if (!Car) return;
  const wait = Math.max(0, 2000 - (Date.now() - lastPush));
  clearTimeout(pushT);
  pushT = setTimeout(() => {
    lastPush = Date.now();
    const me = myPos();
    Car.update({ connected: !!R.connected, me: me || {}, mapper: mapperState(), reps: heardReps(me).slice(0, 8), discovery: discoveryState(me), pings: pingsState() }).catch(() => {});
  }, wait);
}

/* ---------- powiadomienia o wiadomościach (telefon + Android Auto) ---------- */
const convId = (key) => { let h = 0; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) % 2000000000 + 1; };
function wantNotify(m) {
  if (m.mine) return null;
  const mode = store.get('notifMode', 'all');
  const conv = C.convs.get(m.conv);
  if (!conv || mode === 'off' || conv.muted || conv.archived) return null; // wyciszona rozmowa — bez powiadomień
  const mention = R.self && m.text.includes('@[' + R.self.name + ']');
  if (mode === 'dm' && conv.kind === 'ch' && !mention) return null;
  if (!document.hidden && openConvKey() === m.conv) return null; // rozmowa jest otwarta na ekranie
  return conv;
}
async function notifyFor(m) {
  const conv = wantNotify(m);
  if (!conv) return;
  if (LN) { // iOS: jedno powiadomienie na rozmowę (nowsze zastępuje starsze)
    regActions();
    const body = conv.kind === 'ch' ? `${m.from}: ${m.text}` : m.text;
    LN.schedule({ notifications: [{ id: convId(m.conv), title: conv.title || 'MeshSpeed', body, threadIdentifier: m.conv, sound: 'default', actionTypeId: 'MSG', extra: { conv: m.conv } }] }).catch(() => {});
    return;
  }
  if (!Car) return;
  let msgs = [];
  try { msgs = (await getMessages(m.conv)).slice(-5); } catch { msgs = [m]; }
  Car.notifyConversation({ conv: m.conv, title: conv.title || 'MeshSpeed', group: conv.kind === 'ch', choices: quickTexts().slice(0, 10),
    messages: msgs.map((x) => ({ sender: x.mine ? 'Ty' : x.from || '?', text: x.text, ts: x.ts, mine: !!x.mine })) }).catch(() => {});
}
/** zwykłe powiadomienie aplikacji (np. „X jest już w kontaktach”); dotknięcie otwiera rozmowę `conv` */
export function notifyInfo(conv, title, text) {
  if (LN) { LN.schedule({ notifications: [{ id: convId(conv), title, body: text, threadIdentifier: conv, extra: { conv } }] }).catch(() => {}); return; }
  if (Car) Car.notifyConversation({ conv, title, group: false, messages: [{ sender: 'MeshSpeed', text, ts: Date.now(), mine: false }] }).catch(() => {});
}
if (LN) {
  const seenI = new Set();
  chat.on('msg', (m) => {
    const id = m.conv + '|' + m.ts + '|' + m.from;
    if (m.mine || seenI.has(id) || Date.now() - m.ts > 60000) return;
    seenI.add(id); if (seenI.size > 300) seenI.clear();
    notifyFor(m);
  });
  chat.on('convs', () => { const k = openConvKey(); if (k) LN.removeDeliveredNotifications({ notifications: [{ id: convId(k), title: '', body: '' }] }).catch(() => {}); });
  // przyciski w powiadomieniu: „Odpowiedz” (pole tekstowe) i „Przeczytane” — bez otwierania aplikacji
  regActions();
  LN.addListener('localNotificationActionPerformed', async (e) => {
    const k = e && e.notification && e.notification.extra && e.notification.extra.conv; if (!k) return;
    const conv = C.convs.get(k);
    if ((e.actionId === 'reply' || /^q\d$/.test(e.actionId)) && conv) {
      const text = String(e.actionId === 'reply' ? e.inputValue || '' : regQuick[+e.actionId.slice(1)] || '').trim();
      if (text) { try { await sendText(conv, text); await markRead(k); } catch (err) { notifyInfo(k, 'Nie wysłano odpowiedzi', (err && err.message) || 'radio rozłączone'); } }
      return;
    }
    if (e.actionId === 'read') { await markRead(k); return; }
    openConversation(k);
  });
  ble.on('state', (s) => { if (s === 'on' && !store.get('lnAsked', false)) { store.set('lnAsked', true); LN.requestPermissions().catch(() => {}); } });
}
/* iOS: przyciski powiadomienia — Odpowiedz (pole tekstowe), trzy pierwsze szybkie wiadomości (wysyłane jednym
   dotknięciem, także z Apple Watch) i Przeczytane; rejestrowane od nowa, gdy zmieni się lista szybkich */
function regActions() {
  const q = quickTexts().slice(0, 3);
  if (regQuick && JSON.stringify(q) === JSON.stringify(regQuick)) return;
  regQuick = q;
  LN.registerActionTypes({ types: [{ id: 'MSG', actions: [{ id: 'reply', title: 'Odpowiedz', input: true, inputButtonTitle: 'Wyślij', inputPlaceholder: 'Wiadomość' },
    ...q.map((t, i) => ({ id: 'q' + i, title: t })), { id: 'read', title: 'Przeczytane' }] }] }).catch(() => {});
}
const seen = new Set();
if (Car) {
  /* osobne powiadomienie Mappera (gotowy / mapowanie, Start / Stop) — przenoszone na zegarek Wear OS */
  let mT = 0, mLast = '';
  watchState.on('change', () => {
    clearTimeout(mT);
    mT = setTimeout(() => {
      const s = mapperLive();
      const j = JSON.stringify(s);
      if (j === mLast) return;
      mLast = j;
      if (!s) { Car.mapperClear().catch(() => {}); return; }
      const run = s.state === 'run';
      Car.mapperNotify(run
        ? { run: true, since: s.since, title: s.paused ? 'Mapowanie · pauza' : 'Mapowanie',
          text: `${s.pings} pingów · ${s.ok} z odpowiedzią · ${s.reps} RPT`, last: s.lastName ? `Ostatni: ${s.lastName}${s.lastSnr ? ' ' + s.lastSnr + ' dB' : ''}` : '' }
        : { run: false, title: 'Mapper gotowy', text: s.summary || 'Dotknij Start, żeby mapować', last: '' }).catch(() => {});
    }, 1500);
  });
  chat.on('msg', (m) => {
    const id = m.conv + '|' + m.ts + '|' + m.from;
    if (m.mine || seen.has(id) || Date.now() - m.ts > 60000) return;
    seen.add(id); if (seen.size > 300) seen.delete(seen.values().next().value); // wyrzucamy najstarszy wpis, nie wszystkie — inaczej to samo powiadomienie mogło przyjść drugi raz
    notifyFor(m);
  });
  chat.on('convs', () => { const k = openConvKey(); if (k) Car.clearConversation({ conv: k }).catch(() => {}); });

  /* akcje z auta i z powiadomień */
  Car.addListener('action', async (e) => {
    const d = e.data || {};
    try {
      if (e.type === 'discovery') { if (!D.running) await discover(); }
      else if (e.type === 'mapperStart') { if (!M.running) await start(); }
      else if (e.type === 'mapperStop') { if (M.running) stop('zatrzymane w Android Auto'); }
      else if (e.type === 'reply') { const conv = C.convs.get(d.conv); if (conv && d.text) { await sendText(conv, d.text); await markRead(d.conv); Car.clearConversation({ conv: d.conv }).catch(() => {}); } }
      else if (e.type === 'read') await markRead(d.conv);
    } catch { /* błąd pokaże stan w aucie */ }
    push();
  });

  /* praca w tle: stałe powiadomienie, gdy radio jest połączone */
  let keep = false;
  const keepText = () => `${(R.self && R.self.name) || (ble.device && ble.device.name) || 'radio'}${R.battMv ? ` · bateria ${myBattPct(R.battMv)}%` : ''}${M.running ? ` · mapowanie: ${M.stats.sent} pingów` : ''}`;
  ble.on('state', async (s) => {
    if (s === 'on' && !keep) { keep = true; await Car.requestNotifications().catch(() => {}); Car.startKeepAlive({ text: keepText() }).catch(() => {}); }
    if (s === 'off' && keep) { keep = false; Car.stopKeepAlive().catch(() => {}); }
  });
  setInterval(() => { if (keep) Car.startKeepAlive({ text: keepText() }).catch(() => {}); }, 60000);

  for (const [em, ev] of [[radio, 'change'], [mapper, 'change'], [mapper, 'ping'], [tools, 'discovery'], [ble, 'state']]) em.on(ev, push);
  setInterval(push, 5000);
  push();
}

/* ustawienie powiadomień (Ustawienia → Czaty) — tylko w aplikacji na Androidzie */
export function renderNotifSetting() {
  const el = document.getElementById('notifRows');
  if (!el) return;
  el.hidden = !(Car || LN); document.getElementById('notifLabel').hidden = !(Car || LN);
  document.getElementById('notifMode').value = store.get('notifMode', 'all');
  renderBackground();
}
document.addEventListener('change', (e) => { if (e.target.id === 'notifMode') store.set('notifMode', e.target.value); });

/* Praca w tle (Android): system z włączoną optymalizacją baterii usypia aplikację i powiadomienia o wiadomościach
 * przychodzą dopiero po jej otwarciu. Wiersz w Ustawienia → Czaty pokazuje stan i prosi o zgodę. */
export async function backgroundOk() {
  if (!Car || !Car.backgroundState) return true;
  try { return !!(await Car.backgroundState()).unrestricted; } catch { return true; }
}
async function renderBackground() {
  const row = document.getElementById('bgRow');
  if (!row) return;
  row.hidden = !Car;
  if (!Car) return;
  const ok = await backgroundOk();
  document.getElementById('bgState').textContent = ok ? 'bez ograniczeń — powiadomienia działają przy zgaszonym ekranie' : 'system usypia aplikację w tle — powiadomienia mogą przychodzić dopiero po jej otwarciu';
  document.getElementById('bgState').style.color = ok ? '' : 'var(--accent)';
  document.getElementById('bgFix').hidden = ok;
}
document.addEventListener('click', (e) => { if (e.target.id === 'bgFix' && Car) Car.requestBackground().catch(() => {}); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderBackground(); });
if (Car) { // jednorazowa prośba po pierwszym połączeniu radia, gdy system ogranicza aplikację
  ble.on('state', async (s) => {
    if (s !== 'on' || store.get('bgAsked', false)) return;
    if (await backgroundOk()) return;
    store.set('bgAsked', true);
    if (confirm('Android ogranicza MeshSpeed w tle (optymalizacja baterii). Bez zmiany powiadomienia o wiadomościach mogą przychodzić dopiero po otwarciu aplikacji.\n\nZezwolić na pracę w tle?')) Car.requestBackground().catch(() => {});
  });
}
