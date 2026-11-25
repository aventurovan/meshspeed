/* MeshSpeed — nazwy przy punktach na wszystkich mapach: „bez nakładania” (pierwsza dodana nazwa ma pierwszeństwo,
   kolejna nachodząca na nią albo na punkt jest chowana), „wszystkie” albo „brak”. Dotyczy podpisów z boku punktu;
   podpisy na środku (np. odległości w Mapperze) zostają zawsze i są przeszkodą dla pozostałych. */
import { store } from './util.js';

export const namesMode = () => store.get('mapNames', 'auto');
export function setNamesMode(m) {
  store.set('mapNames', m);
  for (const el of document.querySelectorAll('.leaflet-container')) if (el._msNames) el._msNames();
}
const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
const shrink = (r, d) => ({ left: r.left + d, right: r.right - d, top: r.top + d, bottom: r.bottom - d });
export function declutter(el) {
  if (!el.getClientRects().length) return;
  const tips = [...el.querySelectorAll('.leaflet-tooltip')];
  const side = (t) => t.classList.contains('leaflet-tooltip-right') || t.classList.contains('leaflet-tooltip-left');
  const names = tips.filter(side);
  for (const t of names) t.style.visibility = '';
  const mode = namesMode();
  if (mode === 'all') return;
  if (mode === 'none') { for (const t of names) t.style.visibility = 'hidden'; return; }
  const box = el.getBoundingClientRect();
  const taken = tips.filter((t) => !side(t)).map((t) => t.getBoundingClientRect());
  for (const p of el.querySelectorAll('path.leaflet-interactive, .ms-cl, .pin i')) {
    const r = p.getBoundingClientRect();
    if (r.width && r.width <= 34 && r.height <= 34) taken.push(shrink(r, 2));
  }
  for (const t of names) {
    const r = t.getBoundingClientRect();
    if (r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom) continue;
    const s = shrink(r, 1);
    if (taken.some((o) => hit(s, o))) t.style.visibility = 'hidden'; else taken.push(s);
  }
}
export function hookLabels(L) {
  if (!L || L.__msNames) return;
  L.__msNames = true;
  L.Map.addInitHook(function () {
    const el = this.getContainer(); let t = 0;
    const run = () => { if (el.classList.contains('leaflet-zoom-anim')) { t = setTimeout(run, 120); return; } requestAnimationFrame(() => declutter(el)); };
    el._msNames = () => { clearTimeout(t); t = setTimeout(run, 300); }; // po animacji przybliżenia (pozycje nazw są już ostateczne)
    this.on('zoomend moveend resize layeradd viewreset', el._msNames);
  });
}
hookLabels(window.L);
