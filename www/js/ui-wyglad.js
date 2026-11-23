/* MeshSpeed — wygląd: tło aplikacji (Grafit, Morski, zdjęcie z galerii albo tapeta telefonu na Androidzie) i jego przyciemnienie. */
import { $, store } from './util.js';
import { Car } from './car.js';

const KINDS = { grafit: 'Grafit', morski: 'Morski', photo: 'Zdjęcie', tapeta: 'Tapeta telefonu' };
const THEME = { grafit: '#0D0F12', morski: '#0A1216', photo: '#0D0F12', tapeta: '#0D0F12' };
let toast = () => {};
const opts = () => ({ kind: 'grafit', dim: 40, ...store.get('wall', {}) });
const photo = () => { try { return localStorage.getItem('ms.wallPhoto'); } catch { return null; } };
export const wallName = () => KINDS[opts().kind] || 'Grafit';

export function applyWall() {
  const o = opts(), root = document.documentElement;
  let kind = KINDS[o.kind] ? o.kind : 'grafit';
  if (kind === 'photo' && !photo()) kind = 'grafit';
  if (kind === 'tapeta' && !Car) kind = 'grafit';
  root.dataset.wall = kind;
  root.style.setProperty('--dim', String(Math.max(0, Math.min(80, o.dim)) / 100));
  if (kind === 'photo') root.style.setProperty('--photo', `url("${photo()}")`); else root.style.removeProperty('--photo');
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = THEME[kind];
  if (Car && Car.wallpaper) Car.wallpaper({ on: kind === 'tapeta' }).catch(() => {});
}

/* zdjęcie zmniejszamy do 1440 px i zapisujemy jako JPEG — mieści się w pamięci aplikacji i szybko się rysuje */
function shrink(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1440 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('nie udało się otworzyć zdjęcia')); };
    img.src = url;
  });
}

export function renderWyglad() {
  const o = opts(), cs = getComputedStyle(document.documentElement);
  const phone = o.kind === 'photo' || o.kind === 'tapeta';
  for (const b of $('wallOpts').children) b.classList.toggle('on', b.dataset.wall === (phone ? 'phone' : o.kind));
  $('wallThG').style.backgroundImage = 'radial-gradient(90px 80px at 10% 6%, rgba(170,185,210,.32), transparent 70%), radial-gradient(100px 90px at 96% 60%, rgba(120,140,170,.3), transparent 70%)';
  $('wallThM').style.cssText = 'background-color:#0A1216;background-image:radial-gradient(90px 80px at 8% 6%, rgba(60,150,220,.42), transparent 70%), radial-gradient(100px 90px at 98% 60%, rgba(80,120,230,.34), transparent 70%)';
  const p = photo();
  $('wallThP').style.backgroundImage = p ? `linear-gradient(rgba(8,10,16,${o.dim / 100}), rgba(8,10,16,${o.dim / 100})), url("${p}")` : 'linear-gradient(160deg, #3a4660, #1a2030)';
  $('wallTapRow').hidden = !Car;
  $('wallTap').setAttribute('aria-checked', String(o.kind === 'tapeta')); $('wallTap').classList.toggle('on', o.kind === 'tapeta');
  $('wallDim').value = o.dim; $('wallDimV').textContent = o.dim + '%';
  void cs;
}

function save(patch) { store.set('wall', { ...opts(), ...patch }); applyWall(); renderWyglad(); const s = $('stWall'); if (s) s.textContent = wallName(); }

export function initWyglad(o) {
  toast = o.toast;
  applyWall();
  $('wallOpts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-wall]'); if (!b) return;
    if (b.dataset.wall !== 'phone') return save({ kind: b.dataset.wall });
    if (photo()) return save({ kind: 'photo' });
    $('wallFile').click();
  });
  $('wallPick').addEventListener('click', () => $('wallFile').click());
  $('wallFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const data = await shrink(f);
      try { localStorage.setItem('ms.wallPhoto', data); } catch { return toast('Zdjęcie jest za duże dla pamięci aplikacji'); }
      save({ kind: 'photo' });
    } catch (err) { toast(err.message || String(err)); }
  });
  $('wallTap').addEventListener('click', () => { const on = opts().kind !== 'tapeta'; save({ kind: on ? 'tapeta' : (photo() ? 'photo' : 'grafit') }); });
  $('wallDim').addEventListener('input', (e) => { const dim = +e.target.value; store.set('wall', { ...opts(), dim }); document.documentElement.style.setProperty('--dim', String(dim / 100)); $('wallDimV').textContent = dim + '%'; });
  $('wallDim').addEventListener('change', () => renderWyglad());
}
