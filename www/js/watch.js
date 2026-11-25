/* MeshSpeed — stan Mappera poza aplikacją: karta na ekranie blokady iPhone'a (a stamtąd Apple Watch) i osobne
 * powiadomienie Mappera na Androidzie (przenoszone na Wear OS). Karta Mappera jest tylko wtedy, gdy jesteś w zakładce
 * Mapper („gotowy” + Start, po zatrzymaniu z podsumowaniem sesji) albo trwa mapowanie (liczby i Stop). Poza tym
 * zostaje zwykła karta radia i rozmów. */
import { R } from './radio.js';
import { ble } from './ble.js';
import { mapper, M, start, stop, repName } from './mapper.js';
import { Emitter, nf } from './util.js';

export const watchState = new Emitter();
let onTab = false, wasRunning = false, runStart = 0, lastSession = null;
const hhmm = (ts) => new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
const plural = (n, a, b, c) => (n === 1 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c);
const repCount = () => new Set(M.points.flatMap((p) => (p.hits || []).map((h) => h.id))).size;
const emit = () => watchState.emit('change');

/** wywoływane przy każdej zmianie ekranu: true = zakładka Mapper (z jej podekranami) */
export function mapperTab(on) { if (on !== onTab) { onTab = on; emit(); } }

ble.on('state', (s) => { if (s === 'off') { lastSession = null; emit(); } });
mapper.on('change', () => {
  if (M.running && !wasRunning) runStart = Date.now();
  if (!M.running && wasRunning) lastSession = { at: Date.now(), pings: M.stats.sent, ok: M.stats.hit, reps: repCount() };
  wasRunning = M.running;
  emit();
});
mapper.on('ping', emit);

/** stan dla karty / powiadomienia; null = nic nie pokazujemy */
export function mapperLive() {
  if (!R.connected || (!M.running && !onTab)) return null;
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
  if (a === 'start' && !M.running) await start();
  if (a === 'stop' && M.running) stop('zatrzymano z karty / zegarka');
}
