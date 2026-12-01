/* MeshSpeed — ekran „Kalibracja baterii”: wybór krzywej (MeshCore, Li-ion, LiFePO4, własna tabela % → V) dla podłączonego radia, wykres z obecnym odczytem. */
import { $, nf } from './util.js';
import { R, radio } from './radio.js';
import { CURVES, STEPS, getCal, setCal, calPts, myBattPct, interp, voltAt, radioKey } from './battcal.js';

let ctx = { toast: () => {}, current: () => '', open: () => {}, close: () => {} };
let draft = null, dirty = false, editPct = null;

const fmtV = (mv) => nf(mv / 1000, 2) + ' V';
const tableFrom = (pts) => STEPS.map((p) => [voltAt(p, pts), p]);

function chart(pts, edit) {
  const w = 330, h = 150, x = (mv) => 16 + ((mv / 1000 - 2.8) / (4.3 - 2.8)) * (w - 32), y = (p) => h - 22 - (p / 100) * (h - 40);
  const cx = (mv) => Math.max(16, Math.min(w - 16, x(mv)));
  const grid = [0, 50, 100].map((p) => `<line x1="16" x2="${w - 16}" y1="${y(p)}" y2="${y(p)}" stroke="rgba(255,255,255,.08)"/><text x="${w - 14}" y="${y(p) + 4}" fill="currentColor" opacity=".55" font-size="10" text-anchor="end">${p}%</text>`).join('');
  const ax = [3000, 3500, 4000].map((v) => `<text x="${x(v)}" y="${h - 6}" fill="currentColor" opacity=".55" font-size="10" text-anchor="middle">${nf(v / 1000, 1)} V</text>`).join('');
  const s = [...pts].sort((a, b) => a[0] - b[0]);
  const path = 'M' + s.map(([v, p]) => `${cx(v).toFixed(1)},${y(p).toFixed(1)}`).join(' L');
  const dots = edit ? s.map(([v, p]) => `<circle cx="${cx(v).toFixed(1)}" cy="${y(p).toFixed(1)}" r="4" fill="#1d2026" stroke="var(--accent)" stroke-width="2"/>`).join('') : '';
  let cur = '';
  if (R.battMv) { const p = myPctFor(pts), X = cx(R.battMv).toFixed(1); cur = `<line x1="${X}" x2="${X}" y1="${y(100)}" y2="${h - 22}" stroke="var(--good)" stroke-dasharray="3 3"/><circle cx="${X}" cy="${y(p).toFixed(1)}" r="5" fill="var(--good)"/>`; }
  return `<svg class="bk-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Krzywa baterii">${grid}${ax}<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>${dots}${cur}</svg>`;
}
/* procent wg pokazywanej krzywej (w trakcie edycji tabeli — wg szkicu) */
const myPctFor = (pts) => (getCal().curve === 'meshcore' && pts !== draft ? myBattPct(R.battMv) : interp(R.battMv, pts));

export function renderKalBat() {
  const cal = getCal(), custom = cal.curve === 'custom';
  if (custom && !draft) { draft = cal.pts.map((p) => [...p]); dirty = false; }
  if (!custom) { draft = null; dirty = false; }
  const pts = custom ? draft : calPts(cal);
  $('kbSub').textContent = `${(R.self && R.self.name) || 'moje radio'}${R.dev && R.dev.model ? ' · ' + R.dev.model : ''}`;
  const pct = R.battMv ? myPctFor(pts) : null;
  const now = `<div class="bk-now"><b>${pct == null ? '—' : pct + '%'}</b><span class="mono">${R.battMv ? fmtV(R.battMv) : ''}</span><span class="bk-sp"></span><span class="muted">${R.battMv ? 'teraz' : 'brak odczytu'}</span></div>`;
  const opts = Object.entries(CURVES).map(([k, c]) => `<button class="srow bk-opt" data-bk="${k}" role="radio" aria-checked="${cal.curve === k}"><span class="bk-dot"></span><span class="sn"><b>${c.name}</b><small>${c.desc}</small></span></button>`).join('');
  let tbl = '';
  if (custom) {
    const rows = [...draft].sort((a, b) => b[1] - a[1]).map(([v, p]) => `<button class="srow bk-pt" data-bkpt="${p}"><span class="bk-p mono">${p}%</span><span class="sn"></span><span class="bk-v mono">${fmtV(v)}</span></button>`).join('');
    tbl = `<span class="label">WŁASNA TABELA</span><div class="card rows sgroup">${rows}</div>
      <button class="btn primary bk-save" id="bkSave"${dirty ? '' : ' disabled'}>Zapisz</button>
      <button class="btn bk-load" id="bkLoad">Wczytaj z krzywej Li-ion</button>`;
  }
  $('kbBody').innerHTML = `${now}<div class="card bk-ch">${chart(pts, custom)}</div><span class="label">KRZYWA</span><div class="card rows sgroup" role="radiogroup" aria-label="Krzywa">${opts}</div>${tbl}`;
}

function check(pts) {
  const s = [...pts].sort((a, b) => b[1] - a[1]);
  for (const [v] of s) if (!(v >= 2000 && v <= 5000)) throw new Error('napięcie od 2,00 do 5,00 V');
  for (let i = 1; i < s.length; i++) if (s[i][0] >= s[i - 1][0]) throw new Error(`${s[i][1]}% musi mieć niższe napięcie niż ${s[i - 1][1]}%`);
}

function pick(k) {
  const cal = getCal();
  if (k === cal.curve) return;
  if (k === 'custom') {
    const saved = Array.isArray(cal.pts) && cal.pts.length >= 2 ? cal.pts : tableFrom(calPts(cal));
    setCal({ curve: 'custom', pts: saved });
    draft = saved.map((p) => [...p]); dirty = false;
  } else {
    if (cal.curve === 'custom' && dirty) ctx.toast('Niezapisane zmiany tabeli odrzucone');
    setCal({ curve: k, pts: cal.pts || null });
  }
  radio.emit('change');
  renderKalBat();
}

function openPt(p) {
  editPct = p;
  const v = draft.find((x) => x[1] === p);
  $('bkPtTitle').textContent = `${p}%`;
  $('bkPtIn').value = v ? nf(v[0] / 1000, 2) : '';
  $('bkPtNow').disabled = !R.battMv;
  $('bkPtNow').textContent = R.battMv ? `Wpisz obecne: ${fmtV(R.battMv)}` : 'Wpisz obecne: brak odczytu';
  ctx.open('sheetBkPt');
  setTimeout(() => $('bkPtIn').focus(), 50);
}
function ptDone() {
  const v = parseFloat(String($('bkPtIn').value).replace(',', '.'));
  if (!(v >= 2 && v <= 5)) { ctx.toast('napięcie od 2,00 do 5,00 V'); return; }
  const mv = Math.round(v * 1000), x = draft.find((q) => q[1] === editPct);
  if (x) x[0] = mv;
  dirty = true; ctx.close(); renderKalBat();
}

export function initBattCal(c) {
  ctx = { ...ctx, ...c };
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-bk]'); if (o) { pick(o.dataset.bk); return; }
    const p = e.target.closest('[data-bkpt]'); if (p) { openPt(+p.dataset.bkpt); return; }
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'bkSave') {
      try { check(draft); setCal({ curve: 'custom', pts: draft.map((q) => [...q]) }); dirty = false; radio.emit('change'); renderKalBat(); ctx.toast('Kalibracja zapisana'); } catch (err) { ctx.toast(err.message); }
    } else if (id === 'bkLoad') { draft = tableFrom(CURVES.liion.pts); dirty = true; renderKalBat(); }
    else if (id === 'bkPtNow') { if (R.battMv) $('bkPtIn').value = nf(R.battMv / 1000, 2); }
    else if (id === 'bkPtGo') ptDone();
  });
  $('bkPtIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') ptDone(); });
  radio.on('change', () => { if (ctx.current() === 'kalbat') renderKalBat(); });
}
/* zmiana radia: szkic tabeli nie przechodzi na inne radio */
let lastKey = null;
export function kalbatEnter() { const k = radioKey(); if (k !== lastKey) { draft = null; dirty = false; lastKey = k; } renderKalBat(); }
