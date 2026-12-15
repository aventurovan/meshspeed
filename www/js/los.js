/* MeshSpeed — linia widoczności (LOS) i zasięg: silnik przeniesiony z Mappera SF6.
 * Teren: kafelki wysokościowe Terrarium (AWS Open Data, bez klucza). Model: krzywizna Ziemi z K = 4/3, pierwsza strefa
 * Fresnela dla częstotliwości radia, wysokości anten nad gruntem (bez zabudowy i lasu). To szacunek, nie gwarancja zasięgu. */
import { R } from './radio.js';

const TERRAIN_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const EARTH_R = 6371000, K_EFF = 4 / 3;
const rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;
const freqMhz = () => (R.self && R.self.freqKhz ? R.self.freqKhz / 1000 : 869.618);
const lambda = () => 299.792458 / freqMhz(); // długość fali (m)

export function geoDist(lat1, lon1, lat2, lon2) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
}
export function geoBearing(lat1, lon1, lat2, lon2) {
  const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2)), x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
export function geoDest(lat, lon, brg, d) {
  const f1 = rad(lat), l1 = rad(lon), dl = d / EARTH_R, t = rad(brg);
  const f2 = Math.asin(Math.sin(f1) * Math.cos(dl) + Math.cos(f1) * Math.sin(dl) * Math.cos(t));
  const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(dl) * Math.cos(f1), Math.cos(dl) - Math.sin(f1) * Math.sin(f2));
  return [deg(f2), ((deg(l2) + 540) % 360) - 180];
}
export const tierZoom = (d) => (d <= 5000 ? 12 : d <= 20000 ? 11 : d <= 50000 ? 10 : 9); // ~25 · 50 · 100 · 200 m na piksel
export const stepAt = (d) => (d < 5000 ? 30 : d < 20000 ? 60 : d < 50000 ? 120 : 250);
// próbki do wyznaczenia kafelków: gęsto (1/8 kafelka), żeby linia ścinająca róg kafelka go nie pominęła
export const tileStep = (d) => (d < 5000 ? 400 : d < 20000 ? 800 : d < 50000 ? 1600 : 3200);
export const pathZoom = (D) => (D <= 10000 ? 13 : D <= 30000 ? 12 : D <= 70000 ? 11 : 10);

export const TERRAIN = {
  tiles: new Map(),
  decode: (r, g, b) => r * 256 + g + b / 256 - 32768,
  tileCoords(lat, lon, z) { const n = 2 ** z, sn = Math.sin(rad(lat)); return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * n]; },
  px(z, gx, gy) {
    const n = 2 ** z * 256; gx = ((gx % n) + n) % n; gy = Math.max(0, Math.min(n - 1, gy));
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256), t = this.tiles.get(z + '/' + tx + '/' + ty);
    return t ? t[(gy - ty * 256) * 256 + (gx - tx * 256)] : null;
  },
  elevAt(lat, lon, z) {
    const [fx, fy] = this.tileCoords(lat, lon, z), gx = fx * 256 - 0.5, gy = fy * 256 - 0.5;
    const x0 = Math.floor(gx), y0 = Math.floor(gy), ax = gx - x0, ay = gy - y0;
    const a = this.px(z, x0, y0), b = this.px(z, x0 + 1, y0), c = this.px(z, x0, y0 + 1), d = this.px(z, x0 + 1, y0 + 1);
    if (a == null || b == null || c == null || d == null) return null;
    return (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
  },
  keysFor(points, z0) {
    const set = new Set();
    for (const [lat, lon, zi] of points) {
      const z = zi ?? z0, n = 2 ** z, [fx, fy] = this.tileCoords(lat, lon, z), gx = fx * 256 - 0.5, gy = fy * 256 - 0.5;
      for (const dx of [0, 1]) for (const dy of [0, 1]) {
        const tx = (((Math.floor((Math.floor(gx) + dx) / 256)) % n) + n) % n, ty = Math.max(0, Math.min(n - 1, Math.floor((Math.floor(gy) + dy) / 256)));
        set.add(z + '/' + tx + '/' + ty);
      }
    }
    return [...set];
  },
  async ensure(keys, onProgress) {
    const need = keys.filter((k) => !this.tiles.has(k)), total = need.length, failed = []; let done = 0;
    const work = async () => {
      while (need.length) {
        const k = need.shift(), [z, x, y] = k.split('/').map(Number);
        try { this.tiles.set(k, await this.loadTile(z, x, y)); } catch { failed.push(k); }
        if (onProgress) onProgress(++done, total);
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    // najwyżej ~260 kafelków w pamięci, ale nigdy mniej niż potrzeba do bieżącego liczenia (Zasięg LOS z kilku anten)
    const keep = new Set(keys), cap = Math.max(260, keys.length);
    for (const k of [...this.tiles.keys()]) { if (this.tiles.size <= cap) break; if (!keep.has(k)) this.tiles.delete(k); }
    if (failed.length) throw new Error(`nie pobrano ${failed.length} z ${total} kafelków terenu — sprawdź internet`);
  },
  loadTile(z, x, y) {
    return new Promise((res, rej) => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = c.height = 256;
          const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0);
          const d = ctx.getImageData(0, 0, 256, 256).data, arr = new Float32Array(65536);
          for (let i = 0; i < 65536; i++) arr[i] = this.decode(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
          res(arr);
        } catch (e) { rej(e); }
      };
      img.onerror = () => rej(new Error('kafelek ' + z + '/' + x + '/' + y));
      img.src = TERRAIN_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    });
  },
};

export const nearSamples = (lat, lon, z = 12) => [[lat, lon, z], ...[0, 90, 180, 270].map((a) => [...geoDest(lat, lon, a, 110), z])];
export function pathSamples(lat1, lon1, lat2, lon2, z) {
  const D = geoDist(lat1, lon1, lat2, lon2), br = geoBearing(lat1, lon1, lat2, lon2), step = Math.max(100, 40075e3 * Math.cos(rad(lat1)) / 2 ** z / 8), out = [];
  for (let d = 0; d < D; d += step) out.push([...geoDest(lat1, lon1, br, d), z]);
  out.push([lat2, lon2, z]); return out;
}
/* maszty stoją zwykle na kulminacji, a pozycje bywają przesunięte — bierzemy najwyższy punkt w promieniu 75 m */
export function groundPos(elev, lat, lon, snap = 75) {
  const e = elev(lat, lon, 0); if (e == null) return null;
  let best = { e, lat, lon };
  for (const r of [snap / 2, snap]) for (let a = 0; a < 360; a += 45) { const [la, lo] = geoDest(lat, lon, a, r), v = elev(la, lo, r); if (v != null && v > best.e) best = { e: v, lat: la, lon: lo }; }
  return best;
}

/* profil terenu między repeaterem a punktem + strefa Fresnela + szacunek tłumienia */
export function profile(elev, lat1, lon1, h1, lat2, lon2, h2, n = 240, ground1 = null) {
  const D = Math.max(1, geoDist(lat1, lon1, lat2, lon2)), brg = geoBearing(lat1, lon1, lat2, lon2), lam = lambda(), pts = []; // punkt na samym repeaterze: liczymy jak 1 m, bez −∞ dB
  for (let i = 0; i <= n; i++) {
    const d = D * i / n, [la, lo] = i === 0 ? [lat1, lon1] : i === n ? [lat2, lon2] : geoDest(lat1, lon1, brg, d), e = elev(la, lo, d);
    if (e == null) return null;
    pts.push({ d, e });
  }
  if (ground1 != null) pts[0].e = ground1;
  const z1 = pts[0].e + h1, z2 = pts[n].e + h2;
  let minClear = Infinity, minRatio = Infinity, worst = 1, maxV = -Infinity;
  for (let i = 0; i <= n; i++) {
    const p = pts[i], bulge = p.d * (D - p.d) / (2 * K_EFF * EARTH_R);
    p.zt = p.e + bulge; p.zl = z1 + (z2 - z1) * p.d / D; p.clear = p.zl - p.zt;
    p.f1 = i === 0 || i === n ? 0 : Math.sqrt(lam * p.d * (D - p.d) / D);
    if (i > 0 && i < n) {
      if (p.clear < minClear) { minClear = p.clear; worst = i; }
      minRatio = Math.min(minRatio, p.clear / p.f1);
      maxV = Math.max(maxV, -p.clear * Math.sqrt(2 * D / (lam * p.d * (D - p.d))));
    }
  }
  const J = (v) => (v > -0.78 ? 6.9 + 20 * Math.log10(Math.sqrt((v - 0.1) ** 2 + 1) + v - 0.1) : 0);
  const fspl = 32.44 + 20 * Math.log10(D / 1000) + 20 * Math.log10(freqMhz());
  return { D, pts, z1, z2, minClear, minRatio, worst, diffLoss: Math.max(0, J(maxV)), fspl, verdict: minClear < 0 ? 'bad' : minRatio < 0.6 ? 'warn' : 'ok' };
}

/* LOS: repeater (lat, lon, wysokość anteny h) → punkt (wysokość odbiornika hr) */
export async function losProfile(rpt, pt, h, hr, onProgress) {
  await TERRAIN.ensure(TERRAIN.keysFor(nearSamples(rpt.lat, rpt.lon)), onProgress);
  const g = groundPos((la, lo) => TERRAIN.elevAt(la, lo, 12), rpt.lat, rpt.lon);
  if (!g) throw new Error('brak danych terenu przy repeaterze');
  const D = geoDist(g.lat, g.lon, pt.lat, pt.lon), z = pathZoom(D);
  await TERRAIN.ensure(TERRAIN.keysFor(pathSamples(g.lat, g.lon, pt.lat, pt.lon, z)), onProgress);
  const prof = profile((la, lo) => TERRAIN.elevAt(la, lo, z), g.lat, g.lon, h, pt.lat, pt.lon, hr, Math.max(80, Math.min(500, Math.round(D / (z >= 13 ? 25 : 40)))));
  if (!prof) throw new Error('brak danych terenu na trasie');
  prof.zoom = z;
  return prof;
}

/* promień widoczności w kierunku brg: przedziały widoczne z anteny (z0 n.p.m.) dla odbiornika na wysokości hr */
export function ray(elev, lat, lon, brg, radius, z0, hr, step = stepAt) {
  const drop = (d) => d * d / (2 * K_EFF * EARTH_R);
  let maxA = -Infinity, first = radius, blocked = false, farthest = 0, run = null, prev = 0;
  const runs = [], close = () => { if (run) { runs.push(run); run = null; } };
  for (let d = step(0); d <= radius + 1e-6; d += step(d)) {
    const [la, lo] = geoDest(lat, lon, brg, d), e = elev(la, lo, d);
    if (e == null) break;
    const zc = e - drop(d), vis = (zc + hr - z0) / d >= maxA, aT = (zc - z0) / d;
    if (aT > maxA) maxA = aT;
    if (vis) { farthest = d; if (run) run[1] = d; else run = [prev, d]; } else { if (!blocked) { blocked = true; first = prev; } close(); }
    prev = d;
  }
  close();
  return { reach: farthest, first, blocked, runs };
}

/* zasięg LOS z punktu: promienie co 360/n stopni → przedziały widoczności */
export async function losReach(center, h, hr, radiusKm, onProgress, snap = 75) {
  const radius = radiusKm * 1000, n = radiusKm > 60 ? 144 : 120;
  const samples = [...nearSamples(center.lat, center.lon)];
  for (let a = 0; a < n; a++) for (let d = 0; d <= radius; d += tileStep(d)) samples.push([...geoDest(center.lat, center.lon, a * 360 / n, d), tierZoom(d)]);
  await TERRAIN.ensure(TERRAIN.keysFor(samples), onProgress);
  const elev = (la, lo, d) => TERRAIN.elevAt(la, lo, tierZoom(d));
  const g0 = groundPos(elev, center.lat, center.lon, snap);
  if (!g0) throw new Error('brak danych terenu w tym miejscu');
  const rays = [];
  for (let i = 0; i < n; i++) { const az = i * 360 / n; rays.push({ az, ...ray(elev, g0.lat, g0.lon, az, radius, g0.e + h, hr) }); }
  const dA = 2 * Math.PI / n; let area = 0;
  for (const r of rays) for (const [d1, d2] of r.runs) area += dA / 2 * (d2 * d2 - d1 * d1);
  return { rays, ground: g0, radius, area: area / 1e6, share: 100 * area / 1e6 / (Math.PI * radiusKm * radiusKm), max: rays.reduce((m, r) => (r.reach > m.reach ? r : m), rays[0]), avg: rays.reduce((t, r) => t + r.reach, 0) / n };
}
/* wachlarz widoczności do narysowania: czworokąt dla każdego przedziału każdego promienia */
export function reachFan(res) {
  const { rays, ground } = res, half = 180 / rays.length, rings = [], minLen = (d) => Math.min(1500, d * 0.006);
  for (const r of rays) for (let [d1, d2] of r.runs) {
    if (d2 - d1 < minLen(d2)) d1 = Math.max(0, d2 - minLen(d2));
    const a = geoDest(ground.lat, ground.lon, r.az - half, Math.max(d2, 1)), b = geoDest(ground.lat, ground.lon, r.az + half, Math.max(d2, 1));
    rings.push(d1 < 1 ? [[ground.lat, ground.lon], a, b] : [geoDest(ground.lat, ground.lon, r.az - half, d1), geoDest(ground.lat, ground.lon, r.az + half, d1), b, a]);
  }
  return rings;
}

/* wykres profilu (SVG) */
export function profileSvg(prof, leftLabel = 'repeater', rightLabel = 'punkt') {
  const W = 340, H = 150, pl = 34, pr = 6, pt = 8, pb = 18, pts = prof.pts;
  const lo = Math.min(...pts.map((p) => p.zt)) - 10, hi = Math.max(...pts.map((p) => Math.max(p.zt, p.zl + p.f1))) + 10;
  const x = (d) => pl + (d / prof.D) * (W - pl - pr), y = (z) => pt + (1 - (z - lo) / (hi - lo)) * (H - pt - pb);
  const terr = `M${x(0)} ${H - pb} ` + pts.map((p) => `L${x(p.d).toFixed(1)} ${y(p.zt).toFixed(1)}`).join(' ') + ` L${x(prof.D)} ${H - pb} Z`;
  const fres = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)} ${y(p.zl - p.f1).toFixed(1)}`).join(' ');
  const col = { ok: '#6FD3A4', warn: '#F2C27A', bad: '#FF7A66' }[prof.verdict];
  const w = pts[prof.worst];
  return `<svg viewBox="0 0 ${W} ${H}" class="prof" role="img" aria-label="Profil terenu">
    <path d="${terr}" fill="#3A4A42" stroke="#8FA59A" stroke-width="1"/>
    <path d="${fres}" fill="none" stroke="#A9B8B0" stroke-width="1" stroke-dasharray="2 3"/>
    <path d="M${x(0)} ${y(prof.z1)} L${x(prof.D)} ${y(prof.z2)}" stroke="${col}" stroke-width="2"/>
    <circle cx="${x(w.d)}" cy="${y(w.zt)}" r="3.5" fill="${col}"/>
    <text x="2" y="${y(hi - 10) + 4}" fill="#A9B8B0" font-size="10" font-family="IBM Plex Mono, monospace">${Math.round(hi - 10)}</text>
    <text x="2" y="${H - pb}" fill="#A9B8B0" font-size="10" font-family="IBM Plex Mono, monospace">${Math.round(lo + 10)}</text>
    <text x="${pl}" y="${H - 4}" fill="#A9B8B0" font-size="10" font-family="IBM Plex Sans, sans-serif">${leftLabel}</text>
    <text x="${W - pr}" y="${H - 4}" text-anchor="end" fill="#A9B8B0" font-size="10" font-family="IBM Plex Sans, sans-serif">${rightLabel} · ${(prof.D / 1000).toFixed(1).replace('.', ',')} km</text>
  </svg>`;
}

/* „49.86520, 18.99590” albo „49,8652 18,9959” → {lat, lon} */
export function parseCoords(s) {
  const m = String(s).trim().match(/^(-?\d{1,2}(?:[.,]\d+)?)[\s,;]+(-?\d{1,3}(?:[.,]\d+)?)$/);
  if (!m) return null;
  const lat = parseFloat(m[1].replace(',', '.')), lon = parseFloat(m[2].replace(',', '.'));
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
