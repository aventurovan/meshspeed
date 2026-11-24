/* MeshSpeed — silnik narzędzi LOS z Mappera SF6: „Co tu słychać?”, „Nowy repeater” z punktami pośrednimi,
   „Zasięg LOS” dla 1–10 repeaterów / „Wspólny LOS”. Te same reguły i liczby co w Mapperze.
   Model: tylko rzeźba terenu (krzywizna Ziemi K = 4/3), bez zabudowy i lasu — wynik to miejsca do sprawdzenia w terenie. */
import { TERRAIN, geoDist, geoBearing, geoDest, tierZoom, stepAt, tileStep, nearSamples, pathSamples, groundPos, profile, ray, pathZoom } from './los.js';
import { store } from './util.js';

const rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;
const tick = () => new Promise((r) => setTimeout(r, 0));
export const planPathZoom = (D) => (D <= 30000 ? 12 : D <= 70000 ? 11 : 10);
export const verdictName = (v) => (v === 'ok' ? 'LOS czysta' : v === 'warn' ? 'LOS, strefa Fresnela przesłonięta' : 'brak LOS');
export const tier = (v) => (v === 'ok' ? 2 : v === 'warn' ? 1 : 0);
/* wysokości anten repeaterów: zapamiętane w telefonie albo domyślna 10 m */
export const DEF_H = 10;
export const heights = () => store.get('losHts', {});
export const heightSet = (id) => heights()[id] != null;
export const heightOf = (id) => Number(heights()[id]) || DEF_H;
export function setHeight(id, h) { const m = heights(); m[id] = Math.max(1, Math.min(200, Number(h) || DEF_H)); store.set('losHts', m); }

export const visibleAt = (rays, az, d) => { const n = rays.length, i = Math.round((((az % 360) + 360) % 360) / (360 / n)) % n; return rays[i].runs.some(([a, b]) => d >= a - 1 && d <= b + stepAt(b)); };
export const visArea = (rays) => { const dA = 2 * Math.PI / rays.length; let a = 0; for (const r of rays) for (const [d1, d2] of r.runs) a += dA / 2 * (d2 * d2 - d1 * d1); return a / 1e6; };

/* spójne płaty (4-sąsiedztwo) i ich obrysy po krawędziach komórek */
export function patches(mask, nx, ny) {
  const lab = new Int32Array(nx * ny).fill(-1), comps = [];
  for (let s = 0; s < nx * ny; s++) {
    if (!mask[s] || lab[s] >= 0) continue;
    const c = { id: comps.length, cells: [], sx: 0, sy: 0, x0: 1e9, y0: 1e9, x1: -1, y1: -1 }, st = [s]; lab[s] = c.id;
    while (st.length) {
      const k = st.pop(), x = k % nx, y = (k - x) / nx;
      c.cells.push(k); c.sx += x + 0.5; c.sy += y + 0.5; c.x0 = Math.min(c.x0, x); c.y0 = Math.min(c.y0, y); c.x1 = Math.max(c.x1, x + 1); c.y1 = Math.max(c.y1, y + 1);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue; const q = Y * nx + X; if (mask[q] && lab[q] < 0) { lab[q] = c.id; st.push(q); } }
    }
    comps.push(c);
  }
  const W = nx + 1, key = (x, y) => y * W + x;
  for (const c of comps) {
    const out = new Map(), add = (a, b) => { if (!out.has(a)) out.set(a, []); out.get(a).push(b); };
    const inC = (X, Y) => X >= 0 && Y >= 0 && X < nx && Y < ny && lab[Y * nx + X] === c.id;
    for (const k of c.cells) {
      const x = k % nx, y = (k - x) / nx;
      if (!inC(x, y - 1)) add(key(x, y), key(x + 1, y));
      if (!inC(x + 1, y)) add(key(x + 1, y), key(x + 1, y + 1));
      if (!inC(x, y + 1)) add(key(x + 1, y + 1), key(x, y + 1));
      if (!inC(x - 1, y)) add(key(x, y + 1), key(x, y));
    }
    c.rings = [];
    for (const [start] of out) {
      while (out.get(start) && out.get(start).length) {
        const ring = [start]; let v = out.get(start).pop();
        while (v !== start) { ring.push(v); const nxt = out.get(v); if (!nxt || !nxt.length) break; v = nxt.pop(); }
        const pts = ring.map((q) => [q % W, (q - q % W) / W]), simp = [];
        for (let i = 0; i < pts.length; i++) { const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], d = pts[(i + 1) % pts.length]; if ((b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]) !== 0) simp.push(b); }
        let area2 = 0; for (let i = 0; i < simp.length; i++) { const a = simp[i], b = simp[(i + 1) % simp.length]; area2 += a[0] * b[1] - b[0] * a[1]; }
        if (simp.length >= 4) c.rings.push({ pts: simp, outer: area2 > 0 });
      }
    }
  }
  return { comps, lab };
}
/* promienie widoczności → siatka → wielokąty z obrysem (obszar widoczny z punktu) */
export function reachGrid(rays, lat, lon, radius) {
  const maxR = Math.min(radius, Math.max(500, ...rays.map((r) => r.reach)));
  const mLat = 111195, mLon = 111195 * Math.cos(rad(lat)), cell = Math.max(25, 2 * maxR / 600), half = Math.ceil(maxR / cell), n = 2 * half;
  const mask = new Uint8Array(n * n), la0 = lat - half * cell / mLat, lo0 = lon - half * cell / mLon;
  const mark = (la, lo) => { const x = Math.floor((lo - lo0) * mLon / cell), y = Math.floor((la - la0) * mLat / cell); if (x >= 0 && y >= 0 && x < n && y < n) mask[y * n + x] = 1; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (x + 0.5 - half) * cell, dy = (y + 0.5 - half) * cell, d = Math.hypot(dx, dy);
    if (d > maxR) continue;
    if (d < cell || visibleAt(rays, (deg(Math.atan2(dx, dy)) + 360) % 360, d)) mask[y * n + x] = 1;
  }
  for (const r of rays) for (const [d1, d2] of r.runs) for (let d = d1; d <= d2; d += cell / 2) mark(...geoDest(lat, lon, r.az, d));
  const { comps } = patches(mask, n, n), toLL = (x, y) => [la0 + y * cell / mLat, lo0 + x * cell / mLon];
  comps.sort((a, b) => b.cells.length - a.cells.length);
  return { cell, patches: comps.map((c) => ({ cells: c.cells.length, bb: [toLL(c.x0, c.y0), toLL(c.x1, c.y1)], rings: c.rings.map((r) => r.pts.map((q) => toLL(q[0], q[1]))) })) };
}
/* największe płaty dające 90% zasięgu — do dopasowania mapy */
export function gridBounds(g, extra) {
  const tot = g.patches.reduce((t, p) => t + p.cells, 0); let acc = 0; const pts = [...extra];
  for (const p of g.patches) { if (acc >= 0.9 * tot) break; acc += p.cells; pts.push(p.bb[0], p.bb[1]); }
  return pts;
}

/* wysokie punkty (lokalne maksima terenu) w promieniu */
export function findPeaks(elev, lat, lon, radiusM, cell, nbM = 1000, minSepM = 1500, maxN = 60) {
  const n = Math.ceil(radiusM / cell), N = 2 * n + 1, E = new Float32Array(N * N).fill(NaN), mLat = 111195, mLon = 111195 * Math.cos(rad(lat));
  const at = (i, j) => ((Math.abs(i) > n || Math.abs(j) > n) ? NaN : E[(j + n) * N + (i + n)]);
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { if ((i * i + j * j) * cell * cell > radiusM * radiusM) continue; const e = elev(lat + j * cell / mLat, lon + i * cell / mLon, 0); if (e != null) E[(j + n) * N + (i + n)] = e; }
  const nb = Math.max(1, Math.round(nbM / cell)), found = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const e = at(i, j); if (e !== e) continue;
    let isMax = true;
    for (let dj = -nb; dj <= nb && isMax; dj++) for (let di = -nb; di <= nb; di++) { if (di * di + dj * dj > nb * nb) continue; const v = at(i + di, j + dj); if (v === v && v > e) { isMax = false; break; } }
    if (isMax) found.push({ e, i, j });
  }
  const nb2 = Math.max(1, Math.round(500 / cell)); // przy równych wysokościach (płaski grzbiet) wybieraj środek, nie brzeg
  for (const f of found) { let sum = 0, cnt = 0; for (let dj = -nb2; dj <= nb2; dj++) for (let di = -nb2; di <= nb2; di++) { const v = at(f.i + di, f.j + dj); if (v === v) { sum += v; cnt++; } } f.lm = cnt ? sum / cnt : f.e; }
  found.sort((a, b) => b.e - a.e || b.lm - a.lm);
  const ring = (f) => { let sum = 0, cnt = 0; for (let a = 0; a < 8; a++) { const v = at(f.i + Math.round(Math.cos(a * Math.PI / 4) * 1500 / cell), f.j + Math.round(Math.sin(a * Math.PI / 4) * 1500 / cell)); if (v === v) { sum += v; cnt++; } } return cnt ? f.e - sum / cnt : 0; };
  const picked = [], weak = [], far = (f, list) => list.every((q) => Math.hypot((q.i - f.i) * cell, (q.j - f.j) * cell) >= minSepM);
  for (const f of found) {
    f.prom = ring(f);
    if (f.prom < 10) { if (weak.length < 400) weak.push(f); continue; } // „wysoki punkt” = co najmniej 10 m ponad otoczeniem
    if (far(f, picked)) picked.push(f);
    if (picked.length >= maxN) break;
  }
  for (const f of weak) { if (picked.length >= Math.min(maxN, 6)) break; if (far(f, picked)) picked.push(f); } // na płaskim terenie: choć kilka najwyższych
  return picked.map((f) => ({ e: f.e, lat: lat + f.j * cell / mLat, lon: lon + f.i * cell / mLon, prom: f.prom }));
}
export const relayScore = (p1, p2) => Math.min(p1.minRatio, p2.minRatio, 1);
export const relayLoss = (p1, p2) => Math.max(p1.fspl + p1.diffLoss, p2.fspl + p2.diffLoss);
const relayTier = (p1, p2) => (p1.verdict === 'ok' && p2.verdict === 'ok' ? 2 : (p1.verdict === 'ok' || p2.verdict === 'ok') ? 1 : 0);
/* kolejność: LOS czysta na obu odcinkach > na jednym > na żadnym; potem tłumienie słabszego odcinka / zapas strefy Fresnela */
export const cmpRelay = (x, y) => {
  const tx = relayTier(x.p1, x.p2), ty = relayTier(y.p1, y.p2); if (tx !== ty) return ty - tx;
  const lx = relayLoss(x.p1, x.p2), ly = relayLoss(y.p1, y.p2); if (tx === 2) return lx - ly;
  return (relayScore(y.p1, y.p2) - relayScore(x.p1, x.p2)) || (lx - ly);
};
const areaTiles = async (lat, lon, rKm, Z, prog) => { const g = []; for (let x = -rKm; x <= rKm; x += 5) for (let y = -rKm; y <= rKm; y += 5) g.push([lat + y * 1000 / 111195, lon + x * 1000 / (111195 * Math.cos(rad(lat))), Z]); await TERRAIN.ensure(TERRAIN.keysFor(g), prog); };

/* ---------- „Co tu słychać?” bez pomiarów: najbliższe repeatery z LOS (do 25 km pełna ocena, do 150 km sam status) ---------- */
export const WHO_LOS_KM = 25, WHO_FAR_KM = 150;
export async function whoSuggest(pt, reps, hr, alive, onStage) {
  const all = reps.map((r) => ({ ...r, D: geoDist(pt.lat, pt.lon, r.lat, r.lon) })).filter((c) => c.D <= WHO_FAR_KM * 1000).sort((a, b) => a.D - b.D);
  const out = { near: [], far: [], hasAny: all.length > 0, nearCount: 0 };
  if (!all.length) return out;
  const nearC = all.filter((c) => c.D <= WHO_LOS_KM * 1000).slice(0, 8); out.nearCount = nearC.length;
  if (nearC.length) {
    const z = 12, samples = [[pt.lat, pt.lon, z]];
    for (const c of nearC) samples.push(...nearSamples(c.lat, c.lon), ...pathSamples(pt.lat, pt.lon, c.lat, c.lon, z));
    await TERRAIN.ensure(TERRAIN.keysFor(samples)); if (!alive()) return null;
    const elev = (la, lo) => TERRAIN.elevAt(la, lo, z), e0 = elev(pt.lat, pt.lon);
    if (e0 == null) throw new Error('brak danych terenu w tym miejscu');
    for (const c of nearC) {
      const g = groundPos(elev, c.lat, c.lon); if (!g) continue;
      const D = geoDist(pt.lat, pt.lon, g.lat, g.lon), prof = profile(elev, pt.lat, pt.lon, hr, g.lat, g.lon, heightOf(c.id), Math.max(60, Math.min(500, Math.round(D / 40))), e0);
      if (prof) out.near.push({ ...c, D, prof, loss: prof.fspl + prof.diffLoss });
    }
    out.near.sort((a, b) => tier(b.prof.verdict) - tier(a.prof.verdict) || a.loss - b.loss);
  }
  if (out.near[0] && tier(out.near[0].prof.verdict) === 2) return out;
  out.needSites = true;
  const farC = all.filter((c) => c.D > WHO_LOS_KM * 1000).slice(0, 6);
  if (!farC.length) return out;
  if (onStage) onStage(out);
  const fz = tierZoom(WHO_FAR_KM * 1000), fs = [[pt.lat, pt.lon, fz]];
  for (const c of farC) fs.push(...nearSamples(c.lat, c.lon, fz), ...pathSamples(pt.lat, pt.lon, c.lat, c.lon, fz));
  await TERRAIN.ensure(TERRAIN.keysFor(fs)); if (!alive()) return null;
  const felev = (la, lo) => TERRAIN.elevAt(la, lo, fz);
  for (const c of farC) {
    const g = groundPos(felev, c.lat, c.lon); if (!g) continue;
    const D = geoDist(pt.lat, pt.lon, g.lat, g.lon), prof = profile(felev, pt.lat, pt.lon, hr, g.lat, g.lon, heightOf(c.id), Math.max(40, Math.min(300, Math.round(D / 400))));
    if (prof && tier(prof.verdict) >= 1) out.far.push({ ...c, D, verdict: prof.verdict });
  }
  out.far.sort((a, b) => tier(b.verdict) - tier(a.verdict) || a.D - b.D); out.far = out.far.slice(0, 3);
  return out;
}
/* gdzie postawić repeater, żeby dać zasięg temu miejscu: wysokie punkty do 12 km widzące to miejsce i istniejący repeater (do 40 km);
   gdy żaden pojedynczy nie łączy — para punktów A (widzi miejsce) → B (widzi A i sieć) */
export async function whoSites(pt, reps0, H, hr, alive, msg) {
  const RAD = 12000, HOP = 40000, Z = 11, zEl = (la, lo) => TERRAIN.elevAt(la, lo, Z), zHop = (D) => (D > 40000 ? 10 : Z);
  const reps = reps0.map((r) => ({ ...r, hR: heightOf(r.id) })).filter((r) => geoDist(pt.lat, pt.lon, r.lat, r.lon) <= RAD + 2 * HOP);
  const prof = (a, ha, b, hb) => { const D = geoDist(a.lat, a.lon, b.lat, b.lon); return profile((la, lo) => TERRAIN.elevAt(la, lo, zHop(D)), a.lat, a.lon, ha, b.lat, b.lon, hb, Math.max(30, Math.min(300, Math.round(D / 60)))); };
  const linkRep = async (c) => {
    const near = reps.map((r) => ({ ...r, D: geoDist(c.lat, c.lon, r.lat, r.lon) })).filter((r) => r.D <= HOP).sort((a, b) => a.D - b.D).slice(0, 8);
    const paths = []; for (const r of near) paths.push(...pathSamples(c.lat, c.lon, r.lat, r.lon, zHop(r.D)));
    await TERRAIN.ensure(TERRAIN.keysFor(paths));
    let best = null;
    for (const r of near) { const p = prof(c, H, r, r.hR); if (!p || p.minClear < 0) continue; const loss = p.fspl + p.diffLoss; if (!best || tier(p.verdict) > tier(best.p.verdict) || (tier(p.verdict) === tier(best.p.verdict) && loss < best.loss)) best = { r, p, loss }; }
    return best;
  };
  msg('Szukam wysokich punktów w promieniu 12 km…');
  await areaTiles(pt.lat, pt.lon, 12, Z); if (!alive()) return null;
  const peaks = findPeaks(zEl, pt.lat, pt.lon, RAD, 250, 1000, 1200, 80), vis = [];
  for (const c of peaks) { if (vis.length >= 30) break; const D1 = geoDist(pt.lat, pt.lon, c.lat, c.lon); if (D1 < 300) continue; const p1 = prof(pt, hr, c, H); if (p1 && p1.minClear >= 0) vis.push({ ...c, D1, p1 }); }
  if (!vis.length) return { none: 'Z żadnego wysokiego punktu w promieniu 12 km nie widać tego miejsca (głęboka dolina albo brak danych terenu). Repeater trzeba postawić blisko — sprawdź „Nowy repeater” w pobliżu.' };
  msg(`Z ${vis.length} wysokich punktów widać to miejsce. Szukam połączenia z istniejącymi repeaterami…`);
  const singles = [];
  for (const c of vis) { const b = await linkRep(c); if (!alive()) return null; if (b) singles.push({ ...c, rep: b.r, p2: b.p, D2: b.r.D }); }
  const items = [], pairs0 = [];
  if (singles.length) {
    singles.sort((a, b) => cmpRelay(a, b));
    for (const it of singles) { if (items.every((q) => geoDist(q.lat, q.lon, it.lat, it.lon) > 1500)) items.push(it); if (items.length >= 3) break; }
    return { items, pairs: [], vis: vis.length, H, hr };
  }
  msg('Żaden pojedynczy punkt nie łączy tego miejsca z siecią — szukam pary punktów…');
  const As = [...vis].sort((a, b) => tier(b.p1.verdict) - tier(a.p1.verdict) || b.e - a.e).slice(0, 3);
  for (const A of As) {
    await areaTiles(A.lat, A.lon, 15, Z); if (!alive()) return null;
    const Bs = findPeaks(zEl, A.lat, A.lon, 15000, 300, 1000, 1500, 40).filter((B) => geoDist(A.lat, A.lon, B.lat, B.lon) > 1000).slice(0, 25);
    for (const B of Bs) {
      const pab = prof(A, H, B, H); if (!pab || pab.minClear < 0) continue;
      const b = await linkRep(B); if (!alive()) return null; if (!b) continue;
      pairs0.push({ A, B, pab, rep: b.r, p2: b.p, DAB: geoDist(A.lat, A.lon, B.lat, B.lon), D2: b.r.D, score: Math.min(tier(A.p1.verdict), tier(pab.verdict), tier(b.p.verdict)), loss: Math.max(A.p1.fspl + A.p1.diffLoss, pab.fspl + pab.diffLoss, b.loss) });
    }
  }
  pairs0.sort((x, y) => y.score - x.score || x.loss - y.loss);
  const pairs = pairs0.filter((p, i) => pairs0.findIndex((q) => geoDist(q.A.lat, q.A.lon, p.A.lat, p.A.lon) < 1500 && geoDist(q.B.lat, q.B.lon, p.B.lat, p.B.lon) < 1500) === i).slice(0, 2);
  return { items: [], pairs, vis: vis.length, H, hr };
}

/* ---------- „Nowy repeater”: co widać z punktu, łącza do istniejących repeaterów, widoczne zmierzone miejsca ---------- */
export async function planRun(pl, reps, measured, h, hr, radiusKm, nearKm, alive, progress, status) {
  const radius = radiusKm * 1000, nRays = radiusKm > 60 ? 144 : 120;
  const cand = reps.map((r) => ({ ...r, D: geoDist(pl.lat, pl.lon, r.lat, r.lon) })).filter((c) => c.D <= nearKm * 1000 && c.D > 30).sort((a, b) => a.D - b.D);
  const samples = [...nearSamples(pl.lat, pl.lon)];
  for (let a = 0; a < nRays; a++) for (let d = 0; d <= radius; d += tileStep(d)) samples.push([...geoDest(pl.lat, pl.lon, a * 360 / nRays, d), tierZoom(d)]);
  for (const c of cand) samples.push(...nearSamples(c.lat, c.lon));
  await TERRAIN.ensure(TERRAIN.keysFor(samples), progress); if (!alive()) return null;
  const near12 = (la, lo) => TERRAIN.elevAt(la, lo, 12), gP = groundPos(near12, pl.lat, pl.lon);
  if (!gP) throw new Error('brak danych terenu w tym miejscu');
  for (const c of cand) c.g = groundPos(near12, c.lat, c.lon);
  const paths = [];
  for (const c of cand) if (c.g) { c.D = geoDist(gP.lat, gP.lon, c.g.lat, c.g.lon); c.z = planPathZoom(c.D); paths.push(...pathSamples(gP.lat, gP.lon, c.g.lat, c.g.lon, c.z)); }
  await TERRAIN.ensure(TERRAIN.keysFor(paths), progress); if (!alive()) return null;
  status('Liczę widoczność…'); await tick();
  const elev = (la, lo, d) => TERRAIN.elevAt(la, lo, tierZoom(d)), rays = [];
  for (let i = 0; i < nRays; i++) { const az = i * 360 / nRays; rays.push({ az, ...ray(elev, gP.lat, gP.lon, az, radius, gP.e + h, hr) }); }
  const grid = reachGrid(rays, gP.lat, gP.lon, radius), links = [];
  for (const c of cand) {
    if (!c.g) continue;
    const hR = heightOf(c.id), ez = (la, lo) => TERRAIN.elevAt(la, lo, c.z);
    const prof = profile(ez, gP.lat, gP.lon, h, c.g.lat, c.g.lon, hR, Math.max(60, Math.min(500, Math.round(c.D / 40))));
    if (prof) links.push({ ...c, hR, prof, loss: prof.fspl + prof.diffLoss });
  }
  let seenHit = 0, seenMiss = 0, totalMiss = 0, total = 0;
  for (const [lat, lon, miss] of measured) {
    const D = geoDist(gP.lat, gP.lon, lat, lon); if (D > radius) continue;
    total++; if (miss) totalMiss++;
    if (D < 30 || visibleAt(rays, geoBearing(gP.lat, gP.lon, lat, lon), D)) { if (miss) seenMiss++; else seenHit++; }
  }
  const far = [...rays].sort((a, b) => b.reach - a.reach)[0], area = visArea(rays);
  return { gP, links, nearKm, radiusKm, h, hr, e0: gP.e, seenHit, seenMiss, totalMiss, measured: total, far, share: 100 * area / (Math.PI * radiusKm * radiusKm), area, grid };
}
/* punkty pośrednie: wysokie miejsca widzące nowy punkt i istniejący repeater */
export async function relayRun(R, reps0, radiusKm, hopKm, alive, msg) {
  const h = R.h, gP = R.gP, HOP = hopKm * 1000, Z = 11, zEl = (la, lo) => TERRAIN.elevAt(la, lo, Z), zHop = (D) => (D > 40000 ? 10 : Z);
  const reps = reps0.map((r) => ({ ...r, hR: heightOf(r.id), D0: geoDist(gP.lat, gP.lon, r.lat, r.lon) })).filter((r) => r.D0 <= radiusKm * 1000 + HOP);
  if (!reps.length) return { msg: `Brak istniejących repeaterów w promieniu ${Math.round(radiusKm + hopKm)} km od nowego punktu.` };
  msg('Pobieram teren wokół punktu…');
  await areaTiles(gP.lat, gP.lon, radiusKm, Z, (k, n) => msg(`Pobieram teren wokół punktu: ${k}/${n} kafelków…`)); if (!alive()) return null;
  msg('Szukam wysokich punktów…'); await tick();
  const cell = radiusKm <= 15 ? 250 : radiusKm <= 30 ? 400 : 500, peaks = findPeaks(zEl, gP.lat, gP.lon, radiusKm * 1000, cell, 1000, radiusKm > 30 ? 3000 : 1500, 80), vis = [];
  for (const c of peaks) {
    if (vis.length >= 24) break;
    const D1 = geoDist(gP.lat, gP.lon, c.lat, c.lon); if (D1 < 300) continue;
    const p1 = profile(zEl, gP.lat, gP.lon, h, c.lat, c.lon, h, Math.max(30, Math.min(250, Math.round(D1 / 60))));
    if (p1 && p1.minClear >= 0) vis.push({ ...c, D1, p1 });
  }
  if (!peaks.length) return { msg: 'Nie znalazłem wysokich punktów w tym promieniu (brak danych terenu?).' };
  if (!vis.length) return { msg: `Z żadnego wysokiego punktu w promieniu ${radiusKm} km nie widać nowego punktu — zwiększ promień albo wysokość masztu.` };
  msg(`Znalazłem ${vis.length} wysokich punktów widocznych z nowego. Szukam łączy do istniejących repeaterów…`);
  for (const c of vis) c.reps = reps.map((r) => ({ ...r, D2: geoDist(c.lat, c.lon, r.lat, r.lon) })).filter((r) => r.D2 <= HOP).sort((a, b) => a.D2 - b.D2).slice(0, 8);
  const paths = []; for (const c of vis) for (const r of c.reps) paths.push(...pathSamples(c.lat, c.lon, r.lat, r.lon, zHop(r.D2)));
  await TERRAIN.ensure(TERRAIN.keysFor(paths), (k, n) => msg(`Pobieram teren między punktami a repeaterami: ${k}/${n} kafelków…`)); if (!alive()) return null;
  msg('Liczę łącza…'); await tick();
  const pre = [];
  for (const c of vis) {
    let best = null;
    for (const r of c.reps) {
      const p2 = profile((la, lo) => TERRAIN.elevAt(la, lo, zHop(r.D2)), c.lat, c.lon, h, r.lat, r.lon, r.hR, Math.max(30, Math.min(400, Math.round(r.D2 / 60))));
      if (!p2 || p2.minClear < 0) continue;
      const cand = { r, p1: c.p1, p2 }; if (!best || cmpRelay(cand, best) < 0) best = cand;
    }
    if (best) pre.push({ ...c, best });
  }
  if (!pre.length) return { msg: `Widać ${vis.length} wysokich punktów z nowego miejsca, ale z żadnego nie widać istniejącego repeatera w promieniu ${hopKm} km.` };
  pre.sort((a, b) => cmpRelay({ p1: a.p1, p2: a.best.p2 }, { p1: b.p1, p2: b.best.p2 }));
  const top = [...new Set([...pre.slice(0, 6), ...[...pre].sort((a, b) => b.e - a.e).slice(0, 4)])];
  msg('Sprawdzam najlepsze punkty dokładniej…');
  const near = []; for (const c of top) { near.push(...nearSamples(c.lat, c.lon)); near.push(...nearSamples(c.best.r.lat, c.best.r.lon)); }
  await TERRAIN.ensure(TERRAIN.keysFor(near)); if (!alive()) return null;
  const n12 = (la, lo) => TERRAIN.elevAt(la, lo, 12), fine = [];
  for (const c of top) {
    c.g = groundPos(n12, c.lat, c.lon) || { e: zEl(c.lat, c.lon), lat: c.lat, lon: c.lon };
    c.gr = groundPos(n12, c.best.r.lat, c.best.r.lon) || { lat: c.best.r.lat, lon: c.best.r.lon };
    c.z1 = planPathZoom(geoDist(gP.lat, gP.lon, c.g.lat, c.g.lon)); c.z2 = planPathZoom(geoDist(c.g.lat, c.g.lon, c.gr.lat, c.gr.lon));
    fine.push(...pathSamples(gP.lat, gP.lon, c.g.lat, c.g.lon, c.z1), ...pathSamples(c.g.lat, c.g.lon, c.gr.lat, c.gr.lon, c.z2));
  }
  await TERRAIN.ensure(TERRAIN.keysFor(fine), (k, n) => msg(`Sprawdzam dokładniej: ${k}/${n} kafelków…`)); if (!alive()) return null;
  const items = [];
  for (const c of top) {
    const D1 = geoDist(gP.lat, gP.lon, c.g.lat, c.g.lon), D2 = geoDist(c.g.lat, c.g.lon, c.gr.lat, c.gr.lon);
    const p1 = profile((la, lo) => TERRAIN.elevAt(la, lo, c.z1), gP.lat, gP.lon, h, c.g.lat, c.g.lon, h, Math.max(60, Math.min(400, Math.round(D1 / 40))));
    const p2 = profile((la, lo) => TERRAIN.elevAt(la, lo, c.z2), c.g.lat, c.g.lon, h, c.gr.lat, c.gr.lon, c.best.r.hR, Math.max(60, Math.min(400, Math.round(D2 / 40))));
    if (!p1 || !p2 || p1.minClear < 0 || p2.minClear < 0) continue; // po dokładniejszym sprawdzeniu LOS znikła
    items.push({ lat: c.g.lat, lon: c.g.lon, e: c.g.e, prom: c.prom, D1, D2, rep: c.best.r, p1, p2, maxLoss: relayLoss(p1, p2) });
  }
  if (!items.length) return { msg: 'Po dokładniejszym sprawdzeniu żaden z kandydatów nie ma pewnej LOS na obu odcinkach.' };
  items.sort(cmpRelay); items.forEach((it, i) => { it.n = i + 1; });
  return { items, radiusKm, sort: 'link', peaks: peaks.length, visible: vis.length };
}

/* ---------- „Zasięg LOS”: łączny zasięg 1–10 anten albo część wspólna („Wspólny LOS”) ---------- */
export const FOX_MAX = 10, FOX_EXCL_MAX = 3;
function gridBox(reps, radius, needAll, box) {
  let b = null;
  for (const r of reps) {
    const dLat = radius / 111195, dLon = radius / (111195 * Math.cos(rad(r.lat))), rb = [r.lat - dLat, r.lon - dLon, r.lat + dLat, r.lon + dLon];
    b = !b ? rb : needAll ? [Math.max(b[0], rb[0]), Math.max(b[1], rb[1]), Math.min(b[2], rb[2]), Math.min(b[3], rb[3])] : [Math.min(b[0], rb[0]), Math.min(b[1], rb[1]), Math.max(b[2], rb[2]), Math.max(b[3], rb[3])];
  }
  if (b && box) b = [Math.max(b[0], box[0]), Math.max(b[1], box[1]), Math.min(b[2], box[2]), Math.min(b[3], box[3])];
  return b && b[2] > b[0] && b[3] > b[1] ? b : null;
}
/* promienie jednej anteny w sektorze pokrywającym prostokąt siatki → funkcja widoczności punktu */
async function antennaVis(r, hr, radius, gb, cell, progress) {
  const p = [r.lat, r.lon], [lat1, lon1, lat2, lon2] = gb;
  const inside = p[0] >= lat1 && p[0] <= lat2 && p[1] >= lon1 && p[1] <= lon2, corners = [[lat1, lon1], [lat1, lon2], [lat2, lon1], [lat2, lon2]];
  const cLat = Math.max(lat1, Math.min(lat2, p[0])), cLon = Math.max(lon1, Math.min(lon2, p[1]));
  const Dmin = inside ? 0 : geoDist(p[0], p[1], cLat, cLon), Dmax = Math.max(...corners.map((c) => geoDist(p[0], p[1], c[0], c[1])));
  if (Dmin > radius) return { none: true };
  const Dfar = Math.min(radius, Dmax + cell);
  let az0 = 0, span = 360;
  if (!inside) {
    const bs = corners.map((c) => geoBearing(p[0], p[1], c[0], c[1])).sort((a, b) => a - b);
    let gap = -1, gi = 0; for (let i = 0; i < 4; i++) { const g = ((bs[(i + 1) % 4] - bs[i]) + 360) % 360; if (g > gap) { gap = g; gi = i; } }
    az0 = bs[(gi + 1) % 4]; span = 360 - gap;
  }
  const fine = cell < 70, boxZ = cell <= 25 ? 13 : 12;
  const zoomAt = (d) => (fine && d >= Dmin - 500 ? Math.max(boxZ, tierZoom(d)) : tierZoom(d));
  const step = (d) => (d >= Dmin - cell ? Math.min(stepAt(d), Math.max(cell * 0.6, 12)) : stepAt(d));
  const full = span >= 359.9, spanP = full ? 360 : span + 2;
  const n = Math.max(16, Math.min(2400, Math.ceil(rad(spanP) * Dfar / (cell * 0.9)))), dAz = full ? 360 / n : spanP / (n - 1), a0 = full ? 0 : az0 - 1;
  const samples = [...nearSamples(p[0], p[1], zoomAt(0))], nS = Math.ceil(rad(spanP) * Dfar / (fine ? 800 : 1500)) + 2;
  for (let k = 0; k < nS; k++) { const az = full ? k * 360 / nS : a0 + k * spanP / (nS - 1); for (let d = 0; d <= Dfar; d += (fine && d >= Dmin - 500) ? 800 : tileStep(d)) samples.push([...geoDest(p[0], p[1], az, d), zoomAt(d)]); }
  await TERRAIN.ensure(TERRAIN.keysFor(samples), progress);
  const elev = (la, lo, d) => TERRAIN.elevAt(la, lo, zoomAt(d)), g = groundPos(elev, p[0], p[1], r.snap || 75);
  if (!g) throw new Error('brak danych terenu przy ' + r.name);
  const runs = new Array(n);
  for (let i = 0; i < n; i++) runs[i] = ray(elev, g.lat, g.lon, a0 + i * dAz, Dfar, g.e + r.h, hr, step).runs;
  const vis = (la, lo) => {
    const d = geoDist(g.lat, g.lon, la, lo);
    if (d < 30) return true; if (d > radius) return false;
    const rel = ((geoBearing(g.lat, g.lon, la, lo) - a0) % 360 + 360) % 360;
    let i = Math.round(rel / dAz); if (full) i %= n; else if (i >= n) return false;
    const tol = step(d);
    return runs[i].some(([a, b]) => d >= a - tol && d <= b + tol);
  };
  const fan = [];
  for (let i = 0; i < n; i++) for (const [d1, d2] of runs[i]) {
    const az = a0 + i * dAz, hA = dAz / 2, e = Math.max(d2, 1);
    fan.push(d1 < 1 ? [[g.lat, g.lon], geoDest(g.lat, g.lon, az - hA, e), geoDest(g.lat, g.lon, az + hA, e)] : [geoDest(g.lat, g.lon, az - hA, d1), geoDest(g.lat, g.lon, az + hA, d1), geoDest(g.lat, g.lon, az + hA, e), geoDest(g.lat, g.lon, az - hA, e)]);
  }
  return { g, vis, fan };
}
export const FOX_COLORS = ['#2563eb', '#d97706', '#0891b2', '#65a30d', '#9333ea', '#0d9488', '#0f766e', '#c026d3', '#854d0e', '#4f46e5'], FOX_EXCL_COLOR = '#64748b';
/* inc / exc: [{ id, name, lat, lon, h, snap }] · N: ile z M musi widzieć (1 = suma zasięgów) */
export async function foxRun(inc, exc, o, alive, status) {
  const M = inc.length, radius = o.radiusKm * 1000, N = o.common ? (o.n == null ? M : Math.max(2, Math.min(M, o.n))) : 1, needAll = N === M && o.common;
  const gb = gridBox(inc, radius, needAll, o.box);
  if (!gb) return { empty: true, reason: 'far', N, M, cov: !o.common };
  const lat0 = (gb[0] + gb[2]) / 2, mLat = 111195, mLon = 111195 * Math.cos(rad(lat0)), Wm = (gb[3] - gb[1]) * mLon, Hm = (gb[2] - gb[0]) * mLat;
  const cell = Math.max(o.box ? 12 : 60, Math.max(Wm, Hm) / (o.box ? 220 : 260)), nx = Math.max(1, Math.ceil(Wm / cell)), ny = Math.max(1, Math.ceil(Hm / cell)), NC = nx * ny;
  const cLat = (y) => gb[0] + (y + 0.5) * cell / mLat, cLon = (x) => gb[1] + (x + 0.5) * cell / mLon;
  const vis = [], exVis = new Uint8Array(NC), all = [...inc.map((r) => ({ ...r, kind: 'inc' })), ...exc.map((r) => ({ ...r, kind: 'exc' }))], reps = [];
  for (let k = 0; k < all.length; k++) {
    const r = all[k], lbl = `Antena ${k + 1}/${all.length} (${r.name})`;
    status(`${lbl}: pobieram teren…`);
    const V = await antennaVis(r, o.hr, radius, gb, cell, (a, b) => status(`${lbl}: teren ${a}/${b} kafelków…`));
    if (!alive()) return null;
    status(`${lbl}: liczę widoczność…`); await tick();
    const v = new Uint8Array(NC); let cnt = 0;
    if (!V.none) for (let y = 0; y < ny; y++) { const la = cLat(y); for (let x = 0; x < nx; x++) if (V.vis(la, cLon(x))) { v[y * nx + x] = 1; cnt++; } }
    if (r.kind === 'inc') vis.push(v); else for (let s = 0; s < NC; s++) exVis[s] |= v[s];
    reps.push({ id: r.id, name: r.name, kind: r.kind, h: r.h, cells: cnt, fan: V.fan || [], g: V.g, color: r.kind === 'inc' ? FOX_COLORS[reps.filter((q) => q.kind === 'inc').length % FOX_COLORS.length] : FOX_EXCL_COLOR });
    await tick(); if (!alive()) return null;
  }
  const count = new Uint8Array(NC), mask = new Uint8Array(NC); let removed = 0;
  for (let s = 0; s < NC; s++) { let c = 0; for (const v of vis) c += v[s]; count[s] = c; if (c >= N) { if (exVis[s]) removed++; else mask[s] = 1; } }
  let multi = 0; const uniq = inc.map(() => 0), mask2 = new Uint8Array(NC);
  for (let s = 0; s < NC; s++) { if (count[s] >= 2) { multi++; mask2[s] = 1; } else if (count[s] === 1) uniq[vis.findIndex((v) => v[s])]++; }
  const loo = inc.map((r, i) => { let c = 0; for (let s = 0; s < NC; s++) if (count[s] - vis[i][s] >= M - 1 && !vis[i][s]) c++; return c; });
  const { comps } = patches(mask, nx, ny); comps.sort((a, b) => b.cells.length - a.cells.length);
  const cells = comps.reduce((t, c) => t + c.cells.length, 0), ca = cell * cell / 1e6;
  let sx = 0, sy = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (const c of comps) { sx += c.sx; sy += c.sy; x0 = Math.min(x0, c.x0); y0 = Math.min(y0, c.y0); x1 = Math.max(x1, c.x1); y1 = Math.max(y1, c.y1); }
  const toLL = (x, y) => [gb[0] + y * cell / mLat, gb[1] + x * cell / mLon], multiP = !o.common && multi ? patches(mask2, nx, ny).comps : [];
  return { cov: !o.common, multi: multi * ca, uniq: uniq.map((c) => c * ca), multiRings: multiP.map((c) => c.rings.map((r) => r.pts.map((q) => toLL(q[0], q[1])))),
    cells, area: cells * ca, cell, N, M, removed: removed * ca, reps, loo: loo.map((c) => c * ca), boxed: !!o.box, radiusKm: o.radiusKm, hr: o.hr,
    centroid: cells ? toLL(sx / cells, sy / cells) : null, size: cells ? [(x1 - x0) * cell / 1000, (y1 - y0) * cell / 1000] : null, bounds: cells ? [toLL(x0, y0), toLL(x1, y1)] : null,
    patches: comps.map((c, i) => ({ n: i + 1, area: c.cells.length * ca, centroid: toLL(c.sx / c.cells.length, c.sy / c.cells.length), rings: c.rings.map((r) => r.pts.map((q) => toLL(q[0], q[1]))) })), empty: !cells };
}
/* profile LOS z każdej anteny do wskazanego miejsca */
export async function profilesAt(list, pt, hr, alive) {
  await TERRAIN.ensure(TERRAIN.keysFor(list.flatMap((r) => nearSamples(r.lat, r.lon)))); if (!alive()) return null;
  const n12 = (la, lo) => TERRAIN.elevAt(la, lo, 12), items = [];
  for (const r of list) { const g = groundPos(n12, r.lat, r.lon, r.snap || 75); if (g) items.push({ ...r, g, D: geoDist(g.lat, g.lon, pt.lat, pt.lon) }); }
  for (const it of items) { it.z = pathZoom(it.D); await TERRAIN.ensure(TERRAIN.keysFor(pathSamples(it.g.lat, it.g.lon, pt.lat, pt.lon, it.z))); if (!alive()) return null; }
  for (const it of items) it.prof = profile((la, lo) => TERRAIN.elevAt(la, lo, it.z), it.g.lat, it.g.lon, it.h, pt.lat, pt.lon, hr, Math.max(60, Math.min(400, Math.round(it.D / 40))));
  return items;
}
