/* MeshSpeed — przycisk „moja pozycja” na mapach: centruje na pozycji z GPS telefonu albo radia (jak w Mapperze). */
import { myPos } from './mapper.js';

const ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>';
function phonePos() {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lon: p.coords.longitude }), () => res(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
  });
}
export function addLocate(L, map, toast = () => {}) {
  const C = L.Control.extend({
    options: { position: 'bottomright' },
    onAdd() {
      const b = L.DomUtil.create('button', 'loc-btn');
      b.type = 'button'; b.innerHTML = ICON; b.setAttribute('aria-label', 'Moja pozycja'); b.title = 'Moja pozycja';
      L.DomEvent.disableClickPropagation(b);
      b.addEventListener('click', async () => {
        const me = myPos() || await phonePos();
        if (!me) return toast('Nie znam Twojej pozycji — włącz lokalizację w telefonie albo GPS w radiu');
        map.setView([me.lat, me.lon], Math.max(map.getZoom(), 13), { animate: true });
      });
      return b;
    },
  });
  const c = new C(); c.addTo(map);
  return c;
}
