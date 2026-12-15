/* MeshSpeed — Mapper: zakładka Statystyki i ekran „Statystyki RPT” (jak w Mapperze SF6).
   Wszystko liczone w telefonie z pobranych pomiarów, w wybranym okresie i profilu pomiaru — bez zapytań do serwera. */
import { M, repName, repPos, isCar, myUids, mapper } from './mapper.js';
import { P, PTS, USERS, D, mapData, viewCfg, setViewCfg, PERIODS, colorFor, hexKey, distM, userNick, loadPoints } from './mapdata.js';
import { setStatHooks, showOnMap, focusRep, farthestOnMap } from './ui-mapper.js';
import { zasiegPreset } from './ui-lostools.js';
import { $, esc, nf, fmtDist, plural, store } from './util.js';

let o = { toast: () => {}, go: () => {}, current: () => '' };
const RS_HEX = 250, RS_HEX_KM2 = 3 * Math.sqrt(3) / 2 * RS_HEX * RS_HEX / 1e6; // kratka pokrycia 250 m
const N = (n) => n.toLocaleString('pl-PL');
const sgn = (v, d = 1) => `${v > 0 ? '+' : ''}${nf(v, d)}`.replace('-', '−');
const ll = (id) => { const r = repPos(id); return r && r.lat != null && (Math.abs(r.lat) > 1e-4 || Math.abs(r.lon) > 1e-4) ? [r.lat, r.lon] : null; };
const label = (id) => `${repName(id)}${repName(id) === id.slice(0, 4).toUpperCase() ? '' : ' · ' + id.slice(0, 4).toUpperCase()}`;
const perTxt = () => ({ 0: 'cały okres', 1: 'ostatnie 24 h', 7: 'ostatnie 7 dni', 30: 'ostatnie 30 dni' }[+viewCfg().days] || 'cały okres');
function relTime(ts) {
  const s = Date.now() / 1000 - ts;
  if (s < 90) return 'przed chwilą';
  if (s < 3600) return `${Math.round(s / 60)} min temu`;
  if (s < 86400) return `${Math.round(s / 3600)} godz. temu`;
  const d = Math.round(s / 86400); return `${d} ${d === 1 ? 'dzień' : 'dni'} temu`;
}
/* pomiary w okresie i profilu (filtr „Repeater” mapy nie dotyczy statystyk), bez CAR RPT */
function rows() {
  const c = viewCfg(), cut = +c.days > 0 ? Date.now() / 1000 - c.days * 86400 : 0, pr = c.prof;
  const ok = (p) => { if (!pr) return true; const v = p[P.PROF] || 0, n = +pr[1]; return pr[0] === 'a' ? Math.floor(v / 10) === n : v % 10 === n; };
  return PTS.filter((p) => p[P.TS] >= cut && ok(p) && !isCar(p[P.RPT]));
}
function cellIJ(lat, lon) { const dLat = 250 / 111320, i = Math.floor(lat / dLat), dLon = dLat / Math.cos((i + 0.5) * dLat * Math.PI / 180); return i + ':' + Math.floor(lon / dLon); }
const mine = (R0) => { const u = myUids(); for (const [id, nick] of USERS) if (M.nick && nick === M.nick) u.add(id); return u.size ? R0.filter((p) => u.has(p[P.USER])) : []; };

const kv = (k, v, sub, col) => `<div class="st-kv"><span>${k}</span><b${col ? ` style="color:${col}"` : ''}>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
const rankRow = (i, name, val, sub, w, cls, attr) => `<${attr ? 'button' : 'div'} class="st-row ${cls || ''}" ${attr || ''} style="--w:${Math.max(0, Math.min(100, w)).toFixed(1)}%">${i ? `<span class="rk">${i}</span>` : ''}<span class="nm">${name}</span><span class="val"><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</span></${attr ? 'button' : 'div'}>`;
const empty = '<p class="empty">Brak danych w wybranym okresie.</p>';

/* ---------- zakładka Statystyki ---------- */
let rlistAll = false, sessSel = null, SESS = [];
function renderStats() {
  const el = $('mpvStat'); if (!el || el.hidden) return;
  const c = viewCfg(), R0 = rows();
  for (const b of $('msPer').children) b.classList.toggle('on', +b.dataset.d === +c.days);
  // baza pomiarów
  const pings = new Map(), cells = new Set(), cellsHit = new Set(), users = new Set(), cnt = new Map(), far = new Map(), agg = new Map();
  for (const p of R0) {
    const k = p[P.USER] + '|' + p[P.TS], hx = hexKey(p[P.LAT], p[P.LON], RS_HEX).join(','), id = p[P.RPT];
    cells.add(hx); users.add(p[P.USER]);
    if (id === null) { if (!pings.has(k)) pings.set(k, false); continue; }
    pings.set(k, true); cellsHit.add(hx);
    cnt.set(id, (cnt.get(id) || 0) + 1);
    let a = agg.get(id); if (!a) agg.set(id, a = { id, n: 0, far: 0, last: 0, rp: ll(id) });
    a.n++; a.last = Math.max(a.last, p[P.TS]);
    if (a.rp) { const d = distM(a.rp, [p[P.LAT], p[P.LON]]); if (d > a.far) a.far = d; const f = far.get(id); if (!f || d > f.d) far.set(id, { d, snr: p[P.SNR] }); }
  }
  const total = pings.size, hit = [...pings.values()].filter(Boolean).length, miss = total - hit;
  $('msTotT').textContent = 'BAZA POMIARÓW' + (+c.days ? ' · ' + perTxt().toUpperCase() : '');
  $('msTot').innerHTML = !total ? `<p class="empty" style="grid-column:1/-1">${D.loading ? 'Pobieram pomiary…' : 'Brak pomiarów w wybranym okresie.'}</p>`
    : kv('Wszystkie pingi', N(total), `${N(R0.length)} ${plural(R0.length, 'pomiar', 'pomiary', 'pomiarów')}`) + kv('Z odpowiedzią', N(hit), `${nf(hit / total * 100, 1)}% pingów`, 'var(--good)') + kv('Bez odpowiedzi', N(miss), `${nf(miss / total * 100, 1)}% pingów`)
      + kv('Zeskanowany obszar', `${nf(cells.size * RS_HEX_KM2, 0)} km²`, `z zasięgiem: ${nf(cellsHit.size * RS_HEX_KM2, 0)} km²`) + kv('Mapujący', N(users.size)) + kv('Słyszane repeatery', N(cnt.size));
  // Twoje pomiary
  const my = mine(R0), mp = new Set(my.map((p) => p[P.USER] + '|' + p[P.TS])), mh = new Set(my.filter((p) => p[P.RPT] !== null).map((p) => p[P.USER] + '|' + p[P.TS]));
  $('msMine').disabled = !my.length;
  $('msMineSub').textContent = my.length ? `${N(mp.size)} ${plural(mp.size, 'ping', 'pingi', 'pingów')} · ${N(mh.size)} z odpowiedzią — pokaż na mapie` : M.token || myUids().size ? 'Brak Twoich pomiarów w wybranym okresie' : 'Połącz radio, żeby rozpoznać Twoje konto';
  // rankingi
  const byCount = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 10), byRange = [...far].sort((a, b) => b[1].d - a[1].d).slice(0, 10);
  $('msCount').innerHTML = byCount.length ? byCount.map(([id, n], i) => rankRow(i + 1, esc(label(id)), N(n), '', n / byCount[0][1] * 100, 'c-o', `data-st-rep="${id}"`)).join('') : empty;
  $('msRange').innerHTML = byRange.length ? byRange.map(([id, f], i) => rankRow(i + 1, esc(label(id)), fmtDist(f.d), `SNR ${sgn(f.snr)} dB`, f.d / byRange[0][1].d * 100, 'c-b', `data-st-far="${id}"`)).join('') : empty;
  // sesje (własne, z pomiarów w telefonie: przerwa ponad 10 min zaczyna nową)
  SESS = sessions(my);
  $('msSess').innerHTML = SESS.length ? SESS.slice(0, 12).map((s, i) => `<button class="st-row plain${sessSel === s.t0 ? ' on' : ''}" data-st-sess="${i}"><span class="nm">${new Date(s.t0 * 1000).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${fmtDur(s.t1 - s.t0)}<small>${s.n} ${plural(s.n, 'ping', 'pingi', 'pingów')} · ${s.hits} z odpowiedzią · ${s.reps} ${plural(s.reps, 'repeater', 'repeatery', 'repeaterów')}${s.avg != null ? ` · SNR śr. ${sgn(s.avg)} dB, maks. ${sgn(s.max)} dB` : ''}</small></span><span class="val"><b>Pokaż</b></span></button>`).join('')
    : `<p class="empty">${my.length ? 'Brak sesji w wybranym okresie.' : 'Tu pojawią się Twoje przejazdy z mapowaniem.'}</p>`;
  const ss = SESS.find((s) => s.t0 === sessSel);
  $('msSessD').innerHTML = ss ? (snrSvg(ss.pts) || '') : '';
  // lista repeaterów
  const q = ($('msQ').value || '').trim().toLowerCase(), sort = $('msSort').value, qh = q.replace(/[^0-9a-f]/g, '');
  let list = [...agg.values()].filter((a) => !q || repName(a.id).toLowerCase().includes(q) || (qh.length >= 2 && a.id.startsWith(qh)));
  const unnamed = (id) => repName(id) === id.slice(0, 4).toUpperCase();
  list.sort(sort === 'far' ? (a, b) => b.far - a.far : sort === 'last' ? (a, b) => b.last - a.last : sort === 'name' ? (a, b) => (unnamed(a.id) - unnamed(b.id)) || repName(a.id).localeCompare(repName(b.id), 'pl') : (a, b) => b.n - a.n);
  const shown = rlistAll || q ? list : list.slice(0, 25), maxN = Math.max(1, ...list.map((a) => a.n));
  $('msList').innerHTML = !list.length ? empty : shown.map((a) => rankRow(0, `${esc(repName(a.id))}<small>${a.id.slice(0, 4).toUpperCase()} · ${relTime(a.last)}${a.far ? ' · maks. ' + fmtDist(a.far) : ''}</small>`, N(a.n), 'pomiarów', sort === 'n' ? a.n / maxN * 100 : 0, 'c-o', `data-st-rs="${esc(a.id)}"`)).join('')
    + (shown.length < list.length ? `<button class="row-btn" id="msMore">Pokaż wszystkie (${list.length})</button>` : '');
  // zdrowie repeatera
  const hs = $('msHealthSel'), prev = hs.value, ids = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([id]) => id);
  hs.innerHTML = ids.map((id) => `<option value="${id}">${esc(label(id))}</option>`).join(''); hs.value = ids.includes(prev) ? prev : (ids[0] || '');
  drawHealth(R0);
  drawLeaders(R0);
  // bieżąca sesja mapowania
  const dur = M.runStart ? Math.round((Date.now() - M.runStart) / 60000) : 0;
  $('mpSess').innerHTML = [['Pingi', M.stats.sent ? `${M.stats.sent} · ${M.stats.hit} z odpowiedzią` : 'brak pingów'], ['Czas mapowania', M.running ? `${dur} min` : '—'], ['Zapisane na serwerze', String(M.stats.saved)]].map(([k, v]) => `<div class="r"><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`).join('');
}
const fmtDur = (sec) => { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };
function sessions(my) {
  const out = [], byU = new Map();
  for (const p of my) { if (!byU.has(p[P.USER])) byU.set(p[P.USER], []); byU.get(p[P.USER]).push(p); }
  for (const list of byU.values()) {
    list.sort((a, b) => a[P.TS] - b[P.TS]);
    let cur = null;
    for (const p of list) { if (!cur || p[P.TS] - cur.t1 > 600) out.push(cur = { t0: p[P.TS], t1: p[P.TS], pts: [] }); cur.t1 = p[P.TS]; cur.pts.push(p); }
  }
  for (const s of out) {
    const pg = new Set(), hp = new Set(), reps = new Set(), snr = [];
    for (const p of s.pts) { pg.add(p[P.TS]); if (p[P.RPT] !== null) { hp.add(p[P.TS]); reps.add(p[P.RPT]); if (p[P.SNR] != null) snr.push(p[P.SNR]); } }
    Object.assign(s, { n: pg.size, hits: hp.size, reps: reps.size, avg: snr.length ? snr.reduce((a, b) => a + b, 0) / snr.length : null, max: snr.length ? Math.max(...snr) : null });
  }
  return out.filter((s) => s.n >= 2).sort((a, b) => b.t0 - a.t0);
}
function snrSvg(pts) { // najlepszy SNR w każdym pingu sesji
  const best = new Map();
  for (const p of pts) if (p[P.RPT] !== null && p[P.SNR] != null) best.set(p[P.TS], Math.max(best.get(p[P.TS]) ?? -1e9, p[P.SNR]));
  const s = [...best].sort((a, b) => a[0] - b[0]); if (s.length < 2) return '';
  const W = 340, H = 130, L0 = 34, R0 = 8, T0 = 10, B0 = 22, t0 = s[0][0], t1 = s[s.length - 1][0], span = Math.max(1, t1 - t0);
  const vs = s.map((a) => a[1]), lo = Math.floor(Math.min(...vs, 0) - 1), hi = Math.ceil(Math.max(...vs) + 1);
  const x = (t) => (L0 + (t - t0) / span * (W - L0 - R0)).toFixed(1), y = (v) => (T0 + (hi - v) / (hi - lo) * (H - T0 - B0)).toFixed(1);
  const hm = (t) => new Date(t * 1000).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  return `<div class="card st-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="SNR słyszanych repeaterów w czasie sesji"><text x="${L0 - 4}" y="${+y(hi) + 4}" text-anchor="end">${hi}</text><text x="${L0 - 4}" y="${+y(lo) + 4}" text-anchor="end">${lo}</text><line x1="${L0}" x2="${W - R0}" y1="${y(0)}" y2="${y(0)}" class="gl" stroke-dasharray="4 4"/><polyline points="${s.map(([t, v]) => x(t) + ',' + y(v)).join(' ')}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" opacity=".5"/>${s.map(([t, v]) => `<circle cx="${x(t)}" cy="${y(v)}" r="3.2" fill="${colorFor(v, 'snr')}"/>`).join('')}<text x="${L0}" y="${H - 5}">${hm(t0)}</text><text x="${W - R0}" y="${H - 5}" text-anchor="end">${hm(t1)}</text></svg><p class="muted small" style="margin:0">Najlepszy SNR w kolejnych pingach tej sesji.</p></div>`;
}
/* zdrowie: odchylenie SNR od średniej z tej samej kratki 250 m, uśrednione dziennie */
function drawHealth(R0) {
  const id = $('msHealthSel').value, box = $('msHealth'), note = $('msHealthN');
  if (!id) { box.innerHTML = ''; note.textContent = 'Brak danych w wybranym okresie.'; return; }
  const rs = R0.filter((p) => p[P.RPT] === id && p[P.SNR] != null), cells = new Map();
  for (const p of rs) { const k = cellIJ(p[P.LAT], p[P.LON]); let c = cells.get(k); if (!c) cells.set(k, c = { sum: 0, n: 0, days: new Set() }); c.sum += p[P.SNR]; c.n++; c.days.add(Math.floor(p[P.TS] / 86400)); }
  const byDay = new Map(); let used = 0;
  for (const p of rs) { const c = cells.get(cellIJ(p[P.LAT], p[P.LON])); if (c.days.size < 2) continue; const day = Math.floor(p[P.TS] / 86400); let d = byDay.get(day); if (!d) byDay.set(day, d = { sum: 0, n: 0 }); d.sum += p[P.SNR] - c.sum / c.n; d.n++; used++; }
  const series = [...byDay].filter(([, d]) => d.n >= 3).sort((a, b) => a[0] - b[0]).map(([day, d]) => ({ day, v: d.sum / d.n }));
  if (series.length < 2) { box.innerHTML = ''; note.textContent = `Za mało danych (${rs.length} ${plural(rs.length, 'pomiar', 'pomiary', 'pomiarów')}): potrzebne są pomiary z tych samych kratek 250 m w co najmniej dwóch różnych dniach, po min. 3 w dniu.`; return; }
  const W = 340, H = 140, L0 = 34, R1 = 8, T0 = 10, B0 = 22, maxAbs = Math.max(3, Math.ceil(Math.max(...series.map((s) => Math.abs(s.v)))));
  const d0 = series[0].day, d1 = series[series.length - 1].day, span = Math.max(1, d1 - d0);
  const x = (d) => (L0 + (d - d0) / span * (W - L0 - R1)).toFixed(1), y = (v) => (T0 + (maxAbs - v) / (2 * maxAbs) * (H - T0 - B0)).toFixed(1);
  const fd = (day) => new Date(day * 86400e3).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Średnie odchylenie SNR w kolejnych dniach"><line x1="${L0}" x2="${W - R1}" y1="${y(0)}" y2="${y(0)}" class="gl" stroke-dasharray="4 4"/><text x="${L0 - 4}" y="${+y(maxAbs) + 4}" text-anchor="end">+${maxAbs}</text><text x="${L0 - 4}" y="${+y(0) + 4}" text-anchor="end">0</text><text x="${L0 - 4}" y="${+y(-maxAbs) + 4}" text-anchor="end">−${maxAbs}</text><polyline points="${series.map((s) => x(s.day) + ',' + y(s.v)).join(' ')}" fill="none" stroke="#6CB6FF" stroke-width="2" stroke-linejoin="round"/>${series.map((s) => `<circle cx="${x(s.day)}" cy="${y(s.v)}" r="3.5" fill="${s.v < -2 ? '#FF7A66' : s.v > 2 ? '#6CB6FF' : '#F0F3F1'}"/>`).join('')}<text x="${L0}" y="${H - 5}">${fd(d0)}</text><text x="${W - R1}" y="${H - 5}" text-anchor="end">${fd(d1)}</text></svg>`;
  const last = series.slice(-3), avg = last.reduce((a, s) => a + s.v, 0) / last.length;
  note.textContent = `Odchylenie SNR od średniej z tej samej kratki 250 m, uśrednione dziennie (${used} z ${rs.length} pomiarów). ` + (series.length >= 4 && avg <= -3 ? `Uwaga: w ostatnich dniach SNR jest średnio ${nf(Math.abs(avg), 1)} dB niżej niż zwykle w tych samych miejscach. Sprawdź antenę, złącza i zasilanie (pogoda też ma wpływ).` : series.length >= 4 && avg >= 3 ? `W ostatnich dniach SNR jest średnio ${nf(avg, 1)} dB wyżej niż zwykle.` : 'Poziom sygnału jest w normie względem zwykłego w tych samych miejscach.');
}
function drawLeaders(R0) {
  const metric = $('msLead').value, U = new Map(), owner = new Map();
  for (const p of R0.slice().sort((a, b) => a[P.TS] - b[P.TS])) {
    const id = p[P.USER] ?? 0;
    let u = U.get(id); if (!u) U.set(id, u = { id, pings: 0, cells: new Set(), fresh: 0, km: 0, last: null });
    if (p[P.RPT] !== null) { u.pings++; const k = cellIJ(p[P.LAT], p[P.LON]); u.cells.add(k); if (!owner.has(k)) { owner.set(k, id); u.fresh++; } }
    if (u.last && p[P.TS] - u.last[0] <= 120 && p[P.TS] >= u.last[0]) { const d = distM([u.last[1], u.last[2]], [p[P.LAT], p[P.LON]]); if (d <= 3000) u.km += d / 1000; }
    u.last = [p[P.TS], p[P.LAT], p[P.LON]];
  }
  const val = { fresh: (u) => u.fresh, cells: (u) => u.cells.size, pings: (u) => u.pings, km: (u) => u.km }[metric];
  const list = [...U.values()].filter((u) => val(u) > 0).sort((a, b) => val(b) - val(a)).slice(0, 10), top = list.length ? val(list[0]) : 1;
  $('msLeadOut').innerHTML = list.length ? list.map((u, i) => rankRow(i + 1, esc(u.id === 0 ? 'anonim' : userNick(u.id)), metric === 'km' ? nf(u.km, 1) + ' km' : N(val(u)), '', val(u) / top * 100, 'c-g')).join('') : empty;
}

/* ---------- Statystyki RPT ---------- */
let rsId = null;
function compute(id) {
  const R0 = rows(), rp = ll(id), hexOf = (p) => hexKey(p[P.LAT], p[P.LON], RS_HEX).join(',');
  const my = [], pingRpts = new Map(), hexRpts = new Map(), pings = new Map();
  for (const p of R0) {
    const k = p[P.USER] + '|' + p[P.TS];
    let pg = pings.get(k); if (!pg) pings.set(k, pg = { ts: p[P.TS], hx: hexOf(p) });
    const r = p[P.RPT]; if (r === null) continue;
    let s = pingRpts.get(k); if (!s) pingRpts.set(k, s = new Set()); s.add(r);
    let h = hexRpts.get(pg.hx); if (!h) hexRpts.set(pg.hx, h = new Set()); h.add(r);
    if (r === id) my.push(p);
  }
  if (!my.length) return null;
  const S = { id, rp, n: my.length, first: Infinity, last: 0, users: new Map(), days: new Set(), myPings: new Set(), myHex: new Set(), down: [], up: [], rssi: [], far: null, scatter: [] };
  for (const p of my) {
    const k = p[P.USER] + '|' + p[P.TS];
    S.first = Math.min(S.first, p[P.TS]); S.last = Math.max(S.last, p[P.TS]);
    S.users.set(p[P.USER], (S.users.get(p[P.USER]) || 0) + 1); S.days.add(new Date(p[P.TS] * 1000).toDateString());
    S.myPings.add(k); S.myHex.add(pings.get(k).hx);
    if (p[P.SNR] != null) S.down.push(p[P.SNR]); if (p[P.USNR] != null) S.up.push(p[P.USNR]); if (p[P.RSSI] != null) S.rssi.push(p[P.RSSI]);
    if (rp) { const d = distM(rp, [p[P.LAT], p[P.LON]]); S.scatter.push([d, p[P.SNR]]); if (!S.far || d > S.far.d) S.far = { d, snr: p[P.SNR] }; }
  }
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  S.downAvg = avg(S.down); S.downBest = S.down.length ? Math.max(...S.down) : null; S.upAvg = avg(S.up); S.upBest = S.up.length ? Math.max(...S.up) : null; S.rssiAvg = avg(S.rssi);
  const good = S.scatter.filter(([, s]) => s >= -5).map(([d]) => d).sort((a, b) => a - b);
  S.practical = good.length >= 5 ? good[Math.floor(good.length * 0.75)] : null; // 3/4 odpowiedzi z SNR ≥ −5 dB jest bliżej
  S.coverKm2 = S.myHex.size * RS_HEX_KM2; S.only = [...S.myHex].filter((hx) => hexRpts.get(hx) && hexRpts.get(hx).size === 1).length;
  S.silent = 0; for (const pg of pings.values()) if (pg.ts > S.last && S.myHex.has(pg.hx)) S.silent++;
  const ds = (ts) => { const d = new Date(ts * 1000); d.setHours(0, 0, 0, 0); return d.getTime() / 1000; }, d0 = ds(Date.now() / 1000) - 29 * 86400, di = (ts) => Math.floor((ds(ts) - d0) / 86400 + 0.5);
  S.act = Array.from({ length: 30 }, (_, i) => ({ t: d0 + i * 86400, resp: 0, zone: 0 }));
  for (const p of my) { const i = di(p[P.TS]); if (i >= 0 && i < 30) S.act[i].resp++; }
  for (const pg of pings.values()) if (S.myHex.has(pg.hx)) { const i = di(pg.ts); if (i >= 0 && i < 30) S.act[i].zone++; }
  const nb = new Map(); for (const k of S.myPings) for (const x of pingRpts.get(k) || []) if (x !== id) nb.set(x, (nb.get(x) || 0) + 1);
  S.neighbours = [...nb].map(([x, c]) => ({ id: x, c, pct: c / S.myPings.size })).sort((a, b) => b.c - a.c).slice(0, 6);
  const seen = new Set();
  S.best = my.filter((p) => p[P.SNR] != null).sort((a, b) => b[P.SNR] - a[P.SNR]).filter((p) => { const h = pings.get(p[P.USER] + '|' + p[P.TS]).hx; if (seen.has(h)) return false; seen.add(h); return true; }).slice(0, 5);
  S.topUsers = [...S.users].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return S;
}
function scatterSvg(S) {
  if (!S.scatter.length) return '<p class="muted small" style="margin:0">Brak pozycji repeatera — wykres SNR od odległości niedostępny.</p>';
  const W = 340, H = 160, L0 = 30, B0 = 22, T0 = 8, R1 = 8, maxD = Math.max(1000, ...S.scatter.map(([d]) => d)) * 1.05, lo = -20, hi = 15;
  const x = (d) => (L0 + d / maxD * (W - L0 - R1)).toFixed(1), y = (s) => (T0 + (hi - Math.max(lo, Math.min(hi, s))) / (hi - lo) * (H - T0 - B0)).toFixed(1);
  const pts = S.scatter.length > 2000 ? S.scatter.filter((_, i) => i % Math.ceil(S.scatter.length / 2000) === 0) : S.scatter, km = maxD / 1000, step = km > 40 ? 10 : km > 16 ? 5 : km > 6 ? 2 : 1;
  let ticks = ''; for (let k = step; k < km - step * 0.5; k += step) ticks += `<line x1="${x(k * 1000)}" x2="${x(k * 1000)}" y1="${T0}" y2="${H - B0}" class="gl"/><text x="${x(k * 1000)}" y="${H - 7}" text-anchor="middle">${k}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="SNR odpowiedzi w zależności od odległości od repeatera">${ticks}${[10, 0, -10].map((v) => `<line x1="${L0}" x2="${W - R1}" y1="${y(v)}" y2="${y(v)}" class="gl"${v === 0 ? ' stroke-dasharray="4 4"' : ''}/><text x="${L0 - 4}" y="${+y(v) + 4}" text-anchor="end">${v}</text>`).join('')}${pts.map(([d, s]) => `<circle cx="${x(d)}" cy="${y(s)}" r="2.3" fill="${colorFor(s, 'snr')}" opacity=".8"/>`).join('')}${S.practical ? `<line x1="${x(S.practical)}" x2="${x(S.practical)}" y1="${T0}" y2="${H - B0}" stroke="#6CB6FF" stroke-width="1.5" stroke-dasharray="5 3"/>` : ''}<text x="${W - R1}" y="${H - 7}" text-anchor="end">km</text><text x="${L0 - 4}" y="${T0 + 2}" text-anchor="end">dB</text></svg>`;
}
function actSvg(S) {
  const W = 340, H = 92, L0 = 4, B0 = 18, T0 = 6, bw = (W - L0 * 2) / 30, max = Math.max(1, ...S.act.map((a) => Math.max(a.zone, a.resp))), h = (v) => v / max * (H - T0 - B0);
  const dm = (t) => new Date(t * 1000).toLocaleDateString('pl-PL', { day: 'numeric', month: 'numeric' });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Odpowiedzi repeatera dzień po dniu w ostatnich 30 dniach">${S.act.map((a, i) => { const x0 = (L0 + i * bw + 1).toFixed(1), w = (bw - 2).toFixed(1); return `<rect x="${x0}" y="${(H - B0 - h(a.zone)).toFixed(1)}" width="${w}" height="${h(a.zone).toFixed(1)}" fill="rgba(255,255,255,.18)"/><rect x="${x0}" y="${(H - B0 - h(a.resp)).toFixed(1)}" width="${w}" height="${h(a.resp).toFixed(1)}" fill="#5fb49c"/>`; }).join('')}<text x="${L0}" y="${H - 4}">${dm(S.act[0].t)}</text><text x="${W - L0}" y="${H - 4}" text-anchor="end">dziś</text></svg>`;
}
export function openRstat(id) {
  const S = compute(id);
  if (!S) return o.toast('Brak odpowiedzi tego repeatera w wybranym okresie');
  rsId = id;
  const r = M.reps.get(id), silentDays = (Date.now() / 1000 - S.last) / 86400;
  $('rsTitle').textContent = repName(id); $('rsSub').textContent = `${id.slice(0, 4).toUpperCase()} ${id.slice(4, 8).toUpperCase()} · ${perTxt()}`;
  let h = `<div class="card st-head"><div>${S.rp ? `Pozycja: ${S.rp[0].toFixed(5)}, ${S.rp[1].toFixed(5)}` : 'Brak pozycji repeatera (nie ma go na liście sieci)'}${r && r.city ? ` · ${esc(r.city)}` : ''}</div><div><span class="muted">Pierwszy raz: ${new Date(S.first * 1000).toLocaleDateString('pl-PL')} · ostatnio:</span> <b>${relTime(S.last)}</b></div></div>`;
  if (silentDays > 2 && S.silent >= 5) h += `<p class="warn-box">Nie odpowiada od ${Math.floor(silentDays)} dni, choć w jego zasięgu było od tego czasu ${S.silent} ${plural(S.silent, 'ping', 'pingi', 'pingów')}. Możliwa awaria albo zmiana klucza.</p>`;
  h += `<span class="label">PODSUMOWANIE</span><div class="st-grid">${kv('Pingi z odpowiedzią', N(S.myPings.size), `${N(S.n)} ${plural(S.n, 'pomiar', 'pomiary', 'pomiarów')}`)}${kv('Mapujący', N(S.users.size), `${S.days.size} ${S.days.size === 1 ? 'dzień' : 'dni'} z odpowiedzią`)}${kv('Maks. zasięg', S.far ? fmtDist(S.far.d) : '—', S.far ? `SNR ${sgn(S.far.snr)} dB` : 'brak pozycji', '#6CB6FF')}${kv('Praktyczny zasięg', S.practical ? '~' + fmtDist(S.practical) : '—', S.practical ? 'dobry sygnał (≥ −5 dB)' : 'za mało danych')}${kv('SNR: my słyszymy RPT', S.downAvg != null ? `${sgn(S.downAvg)} dB` : '—', S.downBest != null ? `najlepszy ${sgn(S.downBest)} dB` : '', S.downAvg != null ? colorFor(S.downAvg, 'snr') : '')}${kv('SNR: RPT słyszy nas', S.upAvg != null ? `${sgn(S.upAvg)} dB` : '—', S.upBest != null ? `najlepszy ${sgn(S.upBest)} dB` : '', S.upAvg != null ? colorFor(S.upAvg, 'snr') : '')}${kv('RSSI średni', S.rssiAvg != null ? `${sgn(S.rssiAvg, 0)} dBm` : '—')}${kv('Pokrycie', `${nf(S.coverKm2, 1)} km²`, `${N(S.myHex.size)} ${plural(S.myHex.size, 'kratka', 'kratki', 'kratek')} · tylko on: ${S.only}`)}</div>`;
  h += `<div class="mc-btns three">${S.far ? '<button class="btn" data-rs="far">Pokaż najdalszy punkt</button>' : ''}${S.rp ? '<button class="btn" data-rs="map">Pokaż na mapie</button><button class="btn" data-rs="los">Zasięg LOS</button>' : ''}</div>`;
  if (S.upAvg != null && S.up.length >= 5 && S.downAvg != null) {
    const diff = S.downAvg - S.upAvg;
    h += `<span class="label">BILANS ŁĄCZA</span><div class="card st-bal"><div class="b3"><div><span>my → RPT</span><b>${sgn(S.upAvg)} dB</b></div><div><span>RPT → my</span><b>${sgn(S.downAvg)} dB</b></div><div><span>różnica</span><b>${sgn(diff)} dB</b></div></div><p class="muted small" style="margin:0">${Math.abs(diff) <= 4 ? 'Łącze jest zrównoważone — repeater słyszy nas podobnie jak my jego.' : diff > 0 ? 'Repeater słyszy nas wyraźnie słabiej niż my jego — warto sprawdzić odbiór repeatera (antena, kabel, zakłócenia w miejscu instalacji).' : 'My słyszymy repeater wyraźnie słabiej niż on nas — możliwa niższa moc nadawania repeatera albo słabsza antena po stronie nadawania.'}</p></div>`;
  }
  h += `<span class="label">SNR A ODLEGŁOŚĆ</span><div class="card st-chart">${scatterSvg(S)}${S.practical ? `<p class="muted small" style="margin:0">Niebieska linia: praktyczny zasięg — 3/4 odpowiedzi z dobrym sygnałem (SNR ≥ −5 dB) jest bliżej niż ${fmtDist(S.practical)}.</p>` : ''}</div>`;
  h += `<span class="label">AKTYWNOŚĆ · OSTATNIE 30 DNI</span><div class="card st-chart">${actSvg(S)}<p class="muted small" style="margin:0">Zielone: odpowiedzi repeatera · szare: wszystkie pingi w jego zasięgu (dzień bez słupków = nikt tam nie mapował).</p></div>`;
  h += '<span class="label">SĄSIEDZI</span>' + (S.neighbours.length ? `<div class="card st-rank">${S.neighbours.map((n) => rankRow(0, esc(label(n.id)), `${Math.round(n.pct * 100)}%`, `${N(n.c)} ${plural(n.c, 'wspólny ping', 'wspólne pingi', 'wspólnych pingów')}`, n.pct * 100, 'c-p', `data-rs-open="${n.id}"`)).join('')}</div><p class="muted small" style="margin:0">Repeatery, które odpowiedziały na te same pingi. Wysoki procent = duża nadmiarowość w tym rejonie. Dotknij, żeby zobaczyć jego statystyki.</p>` : '<p class="muted small" style="margin:0">Na żaden ping nie odpowiedział razem z nim inny repeater.</p>');
  h += `<span class="label">NAJLEPSZE MIEJSCA</span><div class="card st-rank">${S.best.map((p, i) => rankRow(i + 1, `${new Date(p[P.TS] * 1000).toLocaleDateString('pl-PL', { day: 'numeric', month: 'numeric', year: '2-digit' })} · ${esc(userNick(p[P.USER]))}${S.rp ? ' · ' + fmtDist(distM(S.rp, [p[P.LAT], p[P.LON]])) : ''}`, `${sgn(p[P.SNR])} dB`, '', (p[P.SNR] + 8) / 20 * 100, 'c-b', `data-rs-go="${p[P.LAT]},${p[P.LON]}"`)).join('')}</div>`;
  h += `<span class="label">TOP MAPUJĄCY TEGO REPEATERA</span><div class="card st-rank">${S.topUsers.map(([u, c], i) => rankRow(i + 1, esc(userNick(u)), N(c), '', c / S.topUsers[0][1] * 100, 'c-g')).join('')}</div>`;
  $('rsBody').innerHTML = h; $('rsBody').scrollTop = 0;
  if (o.current() !== 'rstat') o.go('rstat');
}

export function initMapStat(opts) {
  o = { ...o, ...opts };
  $('msPer').innerHTML = PERIODS.map(([d, l]) => `<button data-d="${d}">${l}</button>`).join('');
  $('msPer').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b) setViewCfg({ days: +b.dataset.d }); });
  let qT = null; // wyszukiwarka: przeliczamy po chwili bez pisania, nie przy każdej literze
  $('msQ').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(renderStats, 250); });
  for (const id of ['msSort', 'msHealthSel', 'msLead']) $(id).addEventListener('change', renderStats);
  $('msMine').addEventListener('click', () => { const my = mine(rows()); if (!my.length) return; showOnMap(my, `Twoje pomiary · ${perTxt()}`, false); });
  $('mpvStat').addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('#msMore')) { rlistAll = true; return renderStats(); }
    let b = t.closest('[data-st-rep]'); if (b) return focusRep(b.dataset.stRep);
    b = t.closest('[data-st-far]'); if (b) return farthestOnMap(b.dataset.stFar);
    b = t.closest('[data-st-rs]'); if (b) return openRstat(b.dataset.stRs);
    b = t.closest('[data-st-sess]'); if (b) { const s = SESS[+b.dataset.stSess]; if (!s) return; sessSel = s.t0; showOnMap(s.pts, `Sesja ${new Date(s.t0 * 1000).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}`, true); }
  });
  $('rsBody').addEventListener('click', (e) => {
    const t = e.target, id = rsId; if (!id) return;
    let b = t.closest('[data-rs-open]'); if (b) return openRstat(b.dataset.rsOpen);
    b = t.closest('[data-rs-go]'); if (b) { const [la, lo] = b.dataset.rsGo.split(',').map(Number); o.go('mapper'); return focusRep(null, [la, lo]); }
    b = t.closest('[data-rs]'); if (!b) return;
    if (b.dataset.rs === 'los') { zasiegPreset(id); return o.go('zasieg'); }
    o.go('mapper'); if (b.dataset.rs === 'far') farthestOnMap(id); else focusRep(id);
  });
  setStatHooks({ render: renderStats, openRstat });
  mapData.on('points', () => { if (o.current() === 'mapper') renderStats(); });
  mapData.on('view', () => { if (o.current() === 'mapper') renderStats(); });
  mapper.on('change', () => { if (o.current() === 'mapper' && !$('mpvStat').hidden) { clearTimeout(initMapStat.t); initMapStat.t = setTimeout(renderStats, 800); } });
  void store; void loadPoints;
}
