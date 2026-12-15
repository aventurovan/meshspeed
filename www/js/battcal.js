/* MeshSpeed — kalibracja baterii mojego radia: procent z napięcia wg wybranej krzywej (MeshCore liniowo, Li-ion, LiFePO4 albo własna tabela).
   Osobno dla każdego radia (klucz publiczny). Repeatery: typ ogniwa i próg alarmu niskiej baterii osobno dla każdego repeatera (rptCal). */
import { store, battPct } from './util.js';
import { R } from './radio.js';
import { ble } from './ble.js';

export const CURVES = {
  meshcore: { name: 'MeshCore', desc: 'liniowo 3,0 – 4,2 V', pts: [[3000, 0], [4200, 100]] },
  liion: { name: 'Li-ion', desc: 'typowa krzywa 18650 / LiPo', pts: [[3300, 0], [3500, 5], [3600, 10], [3700, 30], [3750, 45], [3800, 55], [3900, 70], [4000, 82], [4100, 92], [4200, 100]] },
  lifepo4: { name: 'LiFePO4', desc: '3,45 V = 100%, 2,8 V = 0%', pts: [[2800, 0], [3000, 5], [3200, 20], [3250, 40], [3300, 70], [3350, 90], [3450, 100]] },
  custom: { name: 'Własna', desc: 'tabela punktów % → V', pts: null },
};
export const STEPS = [100, 80, 60, 40, 20, 0];

export const radioKey = () => (R.self && R.self.pubKey) || (ble.device && ble.device.id) || (store.get('device', null) || {}).id || '';

/* procent z napięcia po łamanej przez punkty [mV, %] (posortowane rosnąco po napięciu) */
export function interp(mv, pts) {
  if (!mv) return null;
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  if (mv <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) if (mv <= p[i][0]) { const [v0, q0] = p[i - 1], [v1, q1] = p[i]; return v1 === v0 ? Math.max(q0, q1) : Math.round(q0 + ((mv - v0) * (q1 - q0)) / (v1 - v0)); } // dwa punkty o tym samym napięciu
  return p[p.length - 1][1];
}
/* napięcie dla procentu (odwrotność — do wypełnienia tabeli z krzywej) */
export function voltAt(pct, pts) {
  const p = [...pts].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  if (pct <= p[0][1]) return p[0][0];
  for (let i = 1; i < p.length; i++) if (pct <= p[i][1]) { const [v0, q0] = p[i - 1], [v1, q1] = p[i]; return q1 === q0 ? v1 : Math.round(v0 + ((pct - q0) * (v1 - v0)) / (q1 - q0)); }
  return p[p.length - 1][0];
}

const all = () => store.get('battCal', {}) || {};
export function getCal(key = radioKey()) {
  const c = all()[key];
  if (!c || !CURVES[c.curve] || (c.curve === 'custom' && !(Array.isArray(c.pts) && c.pts.length >= 2))) return { curve: 'meshcore', pts: null };
  return c;
}
export function setCal(cal, key = radioKey()) {
  if (!key) return;
  const a = all();
  if (cal.curve === 'meshcore' && !cal.pts) delete a[key]; else a[key] = cal;
  store.set('battCal', a);
}
export const calPts = (cal = getCal()) => (cal.curve === 'custom' ? cal.pts : CURVES[cal.curve].pts);
export const curveName = (cal = getCal()) => CURVES[cal.curve].name;

/* procent baterii MOJEGO radia — wg jego kalibracji (MeshCore: dokładnie jak firmware) */
export function myBattPct(mv) {
  if (!mv) return null;
  const cal = getCal();
  return cal.curve === 'meshcore' ? battPct(mv) : interp(mv, calPts(cal));
}

/* ---------- bateria repeatera: typ ogniwa (krzywa) i próg alarmu, osobno dla każdego repeatera ---------- */
export const RPT_CURVES = ['meshcore', 'liion', 'lifepo4'];
export const rptAlarmDef = (curve) => (curve === 'lifepo4' ? 3100 : 3600);
export function rptCal(pk) {
  const c = (store.get('rptBatt', {}) || {})[pk] || {};
  const curve = RPT_CURVES.includes(c.curve) ? c.curve : 'meshcore';
  return { curve, alarm: c.alarm >= 2000 && c.alarm <= 5000 ? c.alarm : rptAlarmDef(curve) };
}
export function setRptCal(pk, cal) {
  const a = store.get('rptBatt', {}) || {};
  if (cal.curve === 'meshcore' && cal.alarm === rptAlarmDef('meshcore')) delete a[pk]; else a[pk] = { curve: cal.curve, alarm: cal.alarm };
  store.set('rptBatt', a);
}
export function rptBattPct(pk, mv) {
  if (!mv) return null;
  const { curve } = rptCal(pk);
  return curve === 'meshcore' ? battPct(mv) : interp(mv, CURVES[curve].pts);
}
export const rptLow = (pk, mv) => !!mv && mv < rptCal(pk).alarm;
