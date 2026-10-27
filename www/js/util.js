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
