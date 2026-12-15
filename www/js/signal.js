/* MeshSpeed — sygnał nowej wiadomości w aplikacji: krótki dźwięk i wibracja.
 * Działa dla rozmów niewyciszonych i spoza archiwum. Gdy telefon i tak pokaże powiadomienie systemowe z dźwiękiem
 * (aplikacja w tle albo otwarta inna rozmowa), nie dublujemy sygnału — gramy tylko wtedy, gdy powiadomienia nie będzie:
 * w otwartej rozmowie oraz w wersji przeglądarkowej. */
import { chat, C, openConvKey } from './chat.js';
import { R } from './radio.js';
import { $, store } from './util.js';

const Cap = window.Capacitor;
const NATIVE = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
export const signalOpts = () => ({ sound: true, vibe: true, ...store.get('msgSignal', {}) });
let ctx = null;
const unlock = () => { try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch { /* brak dźwięku */ } };
window.addEventListener('pointerdown', unlock, { passive: true });

export function beep() {
  try {
    unlock(); if (!ctx) return;
    const t = ctx.currentTime;
    for (const [f, at] of [[880, 0], [1175, 0.13]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.22, t + at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.16);
      o.connect(g).connect(ctx.destination); o.start(t + at); o.stop(t + at + 0.18);
    }
  } catch { /* brak dźwięku */ }
}
export function buzz() {
  try {
    if (NATIVE) { const p = Cap.registerPlugin(Cap.getPlatform() === 'ios' ? 'MeshLive' : 'MeshCar'); p.haptic().catch(() => {}); setTimeout(() => p.haptic().catch(() => {}), 160); return; }
    if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate([40, 80, 40]);
  } catch { /* brak wibracji */ }
}
const seen = new Set();
chat.on('msg', (m) => {
  if (!m || m.mine || m.id == null) return;
  const id = m.conv + '|' + m.ts + '|' + m.from;
  if (seen.has(id) || Date.now() - m.ts > 60000) return;
  seen.add(id); if (seen.size > 300) seen.delete(seen.values().next().value); // wyrzucamy najstarszy wpis, nie wszystkie — inaczej to samo powiadomienie mogło przyjść drugi raz
  const conv = C.convs.get(m.conv), mode = store.get('notifMode', 'all');
  if (!conv || conv.muted || conv.archived || mode === 'off') return;
  const mention = R.self && (m.text || '').includes('@[' + R.self.name + ']');
  if (mode === 'dm' && conv.kind === 'ch' && !mention) return;
  if (document.hidden) return;                                   // w tle sygnał daje powiadomienie systemowe
  if (NATIVE && openConvKey() !== m.conv) return;                    // inna rozmowa: telefon pokaże powiadomienie z dźwiękiem
  const o = signalOpts();
  window.__signal = (window.__signal || 0) + 1;
  if (o.sound) beep();
  if (o.vibe) buzz();
});

export function renderSignal() {
  const o = signalOpts(), el = $('signalOpts'); if (!el) return;
  el.innerHTML = `<div class="r"><span class="k">Dźwięk wiadomości<small>krótki sygnał przy nowej wiadomości w niewyciszonej rozmowie</small></span><button class="switch" role="switch" aria-label="Dźwięk wiadomości" aria-checked="${o.sound}" data-sg="sound"></button></div>
    <div class="r"><span class="k">Wibracja<small>razem z dźwiękiem albo zamiast niego</small></span><button class="switch" role="switch" aria-label="Wibracja przy wiadomości" aria-checked="${o.vibe}" data-sg="vibe"></button></div>`;
}
export function initSignal() {
  $('signalOpts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sg]'); if (!b) return;
    const s = signalOpts(); s[b.dataset.sg] = !s[b.dataset.sg]; store.set('msgSignal', s); renderSignal();
    if (s[b.dataset.sg]) (b.dataset.sg === 'sound' ? beep : buzz)();
  });
}
