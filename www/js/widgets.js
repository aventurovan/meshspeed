/* MeshSpeed — widżety systemowe.
 * Aplikacja podaje stan (radio, bateria, w zasięgu, nieprzeczytane, ostatnie rozmowy) do:
 *  - Androida: widżety na ekranie głównym, stałe powiadomienie (Live Update na Androidzie 16), kafelki szybkich ustawień;
 *  - iPhone'a: karta „połączony z radiem” na ekranie blokady i w Dynamic Island (Live Activity) oraz widżety.
 * Z widżetów, powiadomienia, kafelków i skrótów wracają akcje: Discovery, advert (flood), czaty, repeatery, rozłącz. */
import { radio, R, nearCount, sendAdvert } from './radio.js';
import { ble, disconnect } from './ble.js';
import { chat, C, sortedConvs } from './chat.js';
import { tools, D, discover } from './tools.js';
import { openConversation } from './ui-chat.js';
import { Car } from './car.js';
import { myBattPct } from './battcal.js';
import { mapperLive, mapperAction, watchState } from './watch.js';

const Cap = window.Capacitor;
const NATIVE = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
const IOS = NATIVE && Cap.getPlatform() === 'ios';
const Live = IOS ? Cap.registerPlugin('MeshLive') : null;
const AppP = NATIVE ? Cap.registerPlugin('App') : null;

const hhmm = (ts) => (ts ? new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) : '');
const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

export function widgetState() {
  const convs = sortedConvs();
  let unread = 0;
  for (const c of convs) if (!c.muted && !c.archived) unread += c.unread || 0;
  const lastIn = convs.find((c) => !c.muted && !c.archived && c.lastText && c.lastFrom !== 'Ty');
  const la = R.lastAdvert;
  const mv = R.battMv;
  return {
    connected: !!R.connected,
    name: (R.self && R.self.name) || (ble.device && ble.device.name) || 'MeshSpeed',
    model: (R.dev && R.dev.model) || '',
    batt: mv ? myBattPct(mv) : -1,
    volt: mv ? (mv / 1000).toFixed(2).replace('.', ',') + ' V' : '',
    near: R.connected ? nearCount() : 0,
    unread,
    noise: R.noise != null ? Math.round(R.noise) : null,
    lastConv: lastIn ? lastIn.title || '' : '',
    lastText: lastIn ? cut((lastIn.kind === 'ch' ? `${lastIn.lastFrom}: ` : '') + lastIn.lastText, 90) : '',
    lastKey: lastIn ? lastIn.key : '',
    adv: la ? `${la.name || la.code}${la.snr != null ? ` · ${String(la.snr.toFixed(1)).replace('.', ',')} dB` : ''}` : '',
    advTs: la ? la.ts : 0,
    discovery: !!D.running,
    mapper: mapperLive(),
    convs: convs.filter((c) => !c.archived).slice(0, 4).map((c) => ({
      key: c.key, title: cut(c.title || '', 28), kind: c.kind,
      text: cut(c.lastText ? (c.kind === 'ch' && c.lastFrom ? `${c.lastFrom}: ` : '') + c.lastText : '', 60),
      time: hhmm(c.lastTs), unread: c.muted ? 0 : c.unread || 0,
    })),
  };
}

/* ---------- wysyłka stanu (z ograniczeniem częstotliwości) ---------- */
let t = 0, lastSent = '', lastAt = 0;
function push(force = false) {
  if (!Car && !Live) return;
  clearTimeout(t);
  const wait = force ? 0 : Math.max(0, 3000 - (Date.now() - lastAt));
  t = setTimeout(() => {
    const s = widgetState();
    const j = JSON.stringify(s);
    if (j === lastSent && Date.now() - lastAt < 120000) return;
    lastSent = j; lastAt = Date.now();
    s.ts = Date.now();
    if (Car) Car.widgets(s).catch(() => {});
    if (Live) { Live.update(s).catch(() => {}); if (Live.badge) Live.badge({ count: s.unread || 0 }).catch(() => {}); }
  }, wait);
}

/* ---------- akcje z widżetów, powiadomienia, kafelków i skrótów ---------- */
let go = () => {}, toast = () => {};
/* Link meshspeed:// może otworzyć dowolna strona WWW. Nawigacja i rzeczy nieszkodliwe (discovery, zatrzymanie mapowania)
   idą od razu; advert z pozycją, start mapowania i rozłączenie z linku wymagają potwierdzenia. Widżety Androida
   idą własnym kanałem (MeshCar) i nie pytają. */
const ASK = { advert: 'Wysłać advert (z Twoją pozycją, jeśli ją udostępniasz)?', mapperStart: 'Uruchomić mapowanie? Aplikacja zacznie wysyłać pozycję na mapę zasięgu.', disconnect: 'Rozłączyć radio?' };
const KNOWN = ['discovery', 'advert', 'mapper', 'mapperStart', 'mapperStop', 'czaty', 'repeatery', 'pulpit', 'disconnect'];
async function act(a, fromLink = false) {
  if (!a) return;
  if (fromLink && !a.startsWith('conv:') && !KNOWN.includes(a)) return;
  if (fromLink && ASK[a] && !confirm(ASK[a])) return;
  if (a.startsWith('conv:')) { const k = a.slice(5); if (C.convs.has(k)) openConversation(k); else go('czaty'); return; }
  try {
    if (a === 'discovery') {
      if (!R.connected) { go('discovery'); return toast('Najpierw połącz radio'); }
      if (!D.running) { go('discovery'); await discover(); }
    } else if (a === 'advert') {
      if (!R.connected) return toast('Najpierw połącz radio');
      await sendAdvert(true); toast('Wysłano advert flood');
    } else if (a === 'mapper') go('mapper');
    else if (a === 'mapperStart' || a === 'mapperStop') {
      if (!R.connected) return toast('Najpierw połącz radio');
      await mapperAction(a === 'mapperStart' ? 'start' : 'stop');
      toast(a === 'mapperStart' ? 'Mapowanie uruchomione' : 'Mapowanie zatrzymane');
    } else if (a === 'czaty') go('czaty');
    else if (a === 'repeatery') go('repeatery');
    else if (a === 'pulpit') go('pulpit');
    else if (a === 'disconnect') { if (R.connected) await disconnect(); }
  } catch (e) { toast(e.message || String(e)); }
  push(true);
}

/* link meshspeed://… otwarty z zewnątrz (przeglądarka, inna aplikacja, przycisk Live Activity) */
export function handleAppUrl(url) {
  try { const u = new URL(url); if (u.protocol !== 'meshspeed:') return; return act(decodeURIComponent((u.host + u.pathname).replace(/\/$/, '').replace(/^conv\//, 'conv:')), true); } catch { /* zły link */ }
}

export function initWidgets(o) {
  ({ go, toast } = o);
  if (Car) Car.addListener('action', (e) => { if (e.type === 'w') act(e.data && e.data.a); });
  if (AppP) AppP.addListener('appUrlOpen', (e) => handleAppUrl(e.url));
  if (Live) Live.addListener('mapper', (e) => act(e && e.action === 'start' ? 'mapperStart' : 'mapperStop'));
  if (!Car && !Live) return;
  watchState.on('change', () => push());
  for (const [em, ev] of [[radio, 'change'], [chat, 'convs'], [chat, 'msg'], [tools, 'discovery'], [ble, 'state']]) em.on(ev, () => push());
  ble.on('state', () => push(true));
  setInterval(() => push(), 60000);
  push(true);
}
