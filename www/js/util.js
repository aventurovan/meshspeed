/* MeshSpeed — drobne narzędzia wspólne dla wszystkich modułów. */

export const $ = (id) => document.getElementById(id);
export const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
export const s8 = (b) => (b > 127 ? b - 256 : b);
export const cstr = (u8) => {
  const i = u8.indexOf(0);
  return new TextDecoder().decode(i < 0 ? u8 : u8.subarray(0, i));
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* liczby po polsku: przecinek dziesiętny, twarda spacja tysięcy */
export const nf = (v, d = 1) => (v == null || Number.isNaN(v) ? '—' : Number(v).toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }));

/* odmiana: plural(5, 'węzeł', 'węzły', 'węzłów') */
export function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10, h = n % 100;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

/* „2 min temu”, „1 h temu”, „wczoraj” */
export function ago(ts, now = Date.now()) {
  if (!ts) return '—';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return 'przed chwilą';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min temu`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h temu`;
  const d = Math.round(h / 24);
  return d === 1 ? 'wczoraj' : `${d} dni temu`;
}

/* czas pracy z sekund: „15 h 28 min” */
export function uptime(sec) {
  if (sec == null) return '—';
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  return `${m} min`;
}

/* odległość i kierunek między dwoma punktami (stopnie) */
export function distBearing(a, b) {
  const R = 6371e3, rad = Math.PI / 180;
  const f1 = a.lat * rad, f2 = b.lat * rad, df = (b.lat - a.lat) * rad, dl = (b.lon - a.lon) * rad;
  const x = Math.sin(df / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
  const dist = 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  const y = Math.sin(dl) * Math.cos(f2), z = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  const brg = (Math.atan2(y, z) / rad + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return { dist, dir: dirs[Math.round(brg / 45) % 8] };
}
export const fmtDist = (m) => (m < 1000 ? `${Math.round(m)} m` : `${nf(m / 1000, m < 10000 ? 1 : 0)} km`);

/* bateria Li-ion/LiPo: przybliżona krzywa napięcia (mV → %) */
const CURVE = [[4190, 100], [4050, 90], [3990, 80], [3890, 70], [3800, 60], [3720, 50], [3630, 40], [3550, 30], [3440, 20], [3300, 10], [3100, 0]];
export function battPct(mv) {
  if (!mv) return null;
  if (mv >= CURVE[0][0]) return 100;
  for (let i = 1; i < CURVE.length; i++) {
    const [v1, p1] = CURVE[i - 1], [v2, p2] = CURVE[i];
    if (mv >= v2) return Math.round(p2 + ((mv - v2) / (v1 - v2)) * (p1 - p2));
  }
  return 0;
}

/* prosty emiter zdarzeń */
export class Emitter {
  constructor() { this.h = new Map(); }
  on(ev, fn) { (this.h.get(ev) || this.h.set(ev, new Set()).get(ev)).add(fn); return () => this.h.get(ev).delete(fn); }
  emit(ev, data) { for (const fn of this.h.get(ev) || []) { try { fn(data); } catch (e) { console.error(e); } } }
}

/* pamięć ustawień na telefonie */
export const store = {
  get(key, def) { try { const v = localStorage.getItem('ms.' + key); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(key, val) { try { localStorage.setItem('ms.' + key, JSON.stringify(val)); } catch { /* pełna pamięć */ } },
  del(key) { try { localStorage.removeItem('ms.' + key); } catch { /* nic */ } },
};

/* ciemny podkład mapy: kafelki OpenStreetMap (bez klucza) przyciemnione filtrem CSS — tak jak w Mapperze SF6 */
export const darkTiles = (L) => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'tiles-dark', attribution: '© OpenStreetMap' });

/* ikony wierszy w oknach opcji (jak w makiecie: ikona z lewej, tekst, opcjonalny dopisek) */
export const IC = {
  arch: 'M4 7h16v4H4zM6 11v8h12v-8M10 15h4', unarch: 'M4 7h16v4H4zM6 11v8h12v-8M12 18v-5M9.5 15.5L12 13l2.5 2.5',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z', mute: 'M4 9h4l5-4v14l-5-4H4zM17 9.5l4 5M21 9.5l-4 5',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20.5a2 2 0 0 0 4 0', route: 'M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', therm: 'M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 10v6',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 20h2M20 14v2', refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
  forget: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5M12 8v4l3 2', map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  at: 'M16 12a4 4 0 1 1-1.2-2.8M16 8v5a2 2 0 0 0 4 0v-1a8 8 0 1 0-3 6.2', dm: 'M4 5h16v11H9l-5 4z', copy: 'M8 8h12v12H8zM4 16V4h12',
  fwd: 'M14 5l6 6-6 6M20 11H9a5 5 0 0 0-5 5v3', rev: 'M7 7h13M7 7l3-3M7 7l3 3M17 17H4M17 17l-3-3M17 17l-3 3', block: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8',
  pin: 'M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11zM12 8a2 2 0 1 0 .01 0', los: 'M3 19l6-9 4 5 3-3 5 7z', chart: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  far: 'M5 12h14M13 6l6 6-6 6', key: 'M8 14a4 4 0 1 1 3.5-6h9.5v4h-2v2h-3v-2h-4.5A4 4 0 0 1 8 14z', edit: 'M4 20h4L19 9l-4-4L4 16z', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  send: 'M5 12h13M13 6l6 6-6 6', lines: 'M5 19L12 5M12 5l7 14M3 12h18',
};
export const ico = (n, w = 20) => `<svg class="ri" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[n] || ''}"/></svg>`;
/** wiersz okna opcji: atrybuty (np. 'data-cv="arch"'), ikona, etykieta, dopisek, dodatkowa klasa (danger / warn) */
export const irow = (attrs, icon, label, sub = '', cls = '') => `<button class="row-btn ic${cls ? ' ' + cls : ''}" ${attrs}>${ico(icon)}<span class="rt">${label}${sub ? `<small>${sub}</small>` : ''}</span></button>`;

/* szybkie wiadomości (edytowane w rozmowie) — też jako gotowe odpowiedzi w powiadomieniach i na zegarku */
export const QDEF = ['Jestem na szczycie', 'Słyszę Cię', 'Wracam', 'QRT', 'Sprawdź zasięg', 'OK, odebrałem'];
export const quickTexts = () => { const l = store.get('quick', QDEF); return Array.isArray(l) ? l.filter((x) => typeof x === 'string' && x.trim()) : QDEF; };

/* „Dziennik” na ekranach wgrywania: ekrany odświeżają się co chwilę (postęp), więc stan otwarcia i przewinięcie
   pamiętamy osobno — inaczej dziennik zwijałby się sam przy każdym odświeżeniu */
const LOGS = new Map(); // klucz → { open, pinned }
export function logHtml(key, lines) {
  const s = LOGS.get(key) || { open: false, pinned: true };
  return `<details class="fw-log" data-log="${key}"${s.open ? ' open' : ''}><summary class="muted small">Dziennik</summary><pre>${esc(lines.join('\n'))}</pre></details>`;
}
export function logAfter(root) {
  if (!root) return;
  for (const d of root.querySelectorAll('details.fw-log')) {
    const s = LOGS.get(d.dataset.log), pre = d.querySelector('pre');
    if (pre && (!s || s.pinned)) pre.scrollTop = pre.scrollHeight;
  }
}
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d || !d.matches || !d.matches('details.fw-log')) return;
  const s = LOGS.get(d.dataset.log) || { pinned: true };
  s.open = d.open; LOGS.set(d.dataset.log, s);
  if (d.open) { const pre = d.querySelector('pre'); if (pre && s.pinned) pre.scrollTop = pre.scrollHeight; }
}, true);
document.addEventListener('scroll', (e) => {
  const pre = e.target;
  if (!pre || !pre.closest) return;
  const d = pre.closest('details.fw-log'); if (!d || pre.tagName !== 'PRE') return;
  const s = LOGS.get(d.dataset.log) || { open: true };
  s.pinned = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 12; LOGS.set(d.dataset.log, s);
}, true);
