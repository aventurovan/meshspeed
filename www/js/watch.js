/* MeshSpeed — stan Mappera poza aplikacją: karta na ekranie blokady iPhone'a (a stamtąd Apple Watch) i osobne
 * powiadomienie Mappera na Androidzie (przenoszone na Wear OS). Karta pojawia się po wejściu w zakładkę Mapper
 * („gotowy” + Start), podczas mapowania pokazuje liczby i Stop, po zatrzymaniu wraca do „gotowy” z podsumowaniem
 * sesji, a znika dopiero po rozłączeniu radia. */
import { R } from './radio.js';
import { ble } from './ble.js';
import { mapper, M, start, stop, repName } from './mapper.js';
import { Emitter, nf } from './util.js';

export const watchState = new Emitter();
let shown = false, wasRunning = false, runStart = 0, lastSession = null;
const hhmm = (ts) => new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
const plural = (n, a, b, c) => (n === 1 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c);
const repCount = () => new Set(M.points.flatMap((p) => (p.hits || []).map((h) => h.id))).size;
const emit = () => watchState.emit('change');

/** wywoływane po wejściu w zakładkę Mapper */
export function mapperSeen() { if (!shown && R.connected) { shown = true; emit(); } }

ble.on('state', (s) => { if (s === 'off' && (shown || lastSession)) { shown = false; lastSession = null; emit(); } });
mapper.on('change', () => {
  if (M.running && !wasRunning) { runStart = Date.now(); shown = true; }
  if (!M.running && wasRunning) lastSession = { at: Date.now(), pings: M.stats.sent, ok: M.stats.hit, reps: repCount() };
  wasRunning = M.running;
  emit();
});
mapper.on('ping', emit);

/** stan dla karty / powiadomienia; null = nic nie pokazujemy */
export function mapperLive() {
  if (!R.connected || !shown) return null;
  if (M.running) {
    const l = M.last, best = l && l.hits && l.hits[0];
    return {
      state: 'run', pings: M.stats.sent, ok: M.stats.hit, reps: repCount(), since: runStart, paused: !!M.paused,
      lastName: l ? (best ? repName(best.id) : 'brak odpowiedzi') : '',
      lastSnr: best ? (best.dn > 0 ? '+' : '') + nf(best.dn, 1) : '',
    };
  }
  const s = lastSession;
  return {
    state: 'ready',
    summary: s ? `Ostatnia sesja ${hhmm(s.at)} · ${s.pings} ${plural(s.pings, 'ping', 'pingi', 'pingów')}, ${s.ok} z odpowiedzią · ${s.reps} ${plural(s.reps, 'repeater', 'repeatery', 'repeaterów')}` : '',
  };
}

/** Start / Stop z karty, zegarka albo powiadomienia */
export async function mapperAction(a) {
  if (a === 'start' && !M.running) { shown = true; await start(); }
  if (a === 'stop' && M.running) stop('zatrzymano z karty / zegarka');
}
