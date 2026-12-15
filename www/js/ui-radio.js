/* MeshSpeed — „Nazwa i radio”: nick, preset (SF6 domyślny), parametry radia, strojenie.
 * Zmiana SF6 → SF8 pyta: „Czy jesteś Misjonarzem SF8?” — Tak: SF zostaje bez zmian, Nie: SF zmienione. */
import { R, applyRadio, getTuning } from './radio.js';
import { PRESET } from './mapper.js';
import { $, esc, nf } from './util.js';

let toast = alert;
export function initRadioUi(o) { ({ toast } = o); }

const SF6 = () => ({ freqKhz: PRESET.freqKhz || 869618, bwHz: PRESET.bwHz || 62500, sf: PRESET.sf || 6, cr: 8, pathBytes: PRESET.pathBytes || 2 });
const BWS = [7800, 10400, 15600, 20800, 31250, 41700, 62500, 125000, 250000, 500000];
let form = null, tuning = null;

const isSf6 = (f) => { const p = SF6(); return Math.abs(f.freqKhz - p.freqKhz) <= 5 && f.bwHz === p.bwHz && f.sf === p.sf && f.pathBytes === p.pathBytes; };

export async function renderRadio() {
  const s = R.self, d = R.dev;
  if (!s) { $('rdParams').innerHTML = '<p class="empty pad">Połącz radio, żeby zmienić ustawienia.</p>'; $('rdSave').disabled = true; return; }
  form = { name: s.name, freqKhz: s.freqKhz, bwHz: s.bwHz, sf: s.sf, cr: s.cr, txPower: s.txPower, pathBytes: (d && d.pathBytes) || 2 };
  $('rdName').value = s.name || '';
  draw();
  tuning = await getTuning();
  drawTune();
}
const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
function draw() {
  const f = form, sf6 = isSf6(f), max = (R.self && R.self.txMax) || 22;
  for (const b of $('rdPreset').children) b.classList.toggle('on', (b.dataset.p === 'sf6') === sf6);
  $('rdPresetInfo').textContent = sf6 ? 'Preset sieci MeshCore Południe: 869,618 MHz · 62,5 kHz · SF6 · hash ścieżki 2 B (domyślny).' : 'Ustawienia różnią się od presetu SF6 — radio nie będzie rozmawiać z siecią MeshCore Południe.';
  $('rdParams').innerHTML = `
    <div class="r"><span class="k">Częstotliwość (MHz)</span><input class="num" id="rdFreq" inputmode="decimal" value="${nf(f.freqKhz / 1000, 3)}"></div>
    <div class="r"><span class="k">Szerokość pasma</span>${sel('rdBw', BWS.map((b) => [b, nf(b / 1000, b % 1000 ? 1 : 0) + ' kHz']), f.bwHz)}</div>
    <div class="r"><span class="k">Spreading factor</span>${sel('rdSf', [5, 6, 7, 8, 9, 10, 11, 12].map((x) => [x, 'SF' + x]), f.sf)}</div>
    <div class="r"><span class="k">Coding rate</span>${sel('rdCr', [5, 6, 7, 8].map((x) => [x, '4/' + x]), f.cr)}</div>
    <div class="r"><span class="k">Moc nadawania<small>maks. ${max} dBm dla tego radia</small></span>${sel('rdTx', Array.from({ length: max + 10 }, (_, i) => i - 9).reverse().map((x) => [x, x + ' dBm']), f.txPower)}</div>
    <div class="r"><span class="k">Hash ścieżki</span>${sel('rdPb', [[1, '1 bajt'], [2, '2 bajty'], [3, '3 bajty']], f.pathBytes)}</div>`;
  $('rdSave').disabled = !R.connected;
}
function drawTune() {
  $('rdTune').innerHTML = tuning
    ? `<div class="r"><span class="k">Opóźnienie RX<small>dłużej wstrzymuje słabsze floody, 0 wyłącza</small></span><input class="num" id="rdRx" inputmode="decimal" value="${nf(tuning.rx, 1)}"></div>
       <div class="r"><span class="k">Współczynnik czasu nadawania<small>wyższy zostawia więcej miejsca innym</small></span><input class="num" id="rdAf" inputmode="decimal" value="${nf(tuning.af, 1)}"></div>`
    : '<p class="empty pad">Radio nie podało strojenia.</p>';
}
const num = (id) => parseFloat(String($(id).value).replace(',', '.'));
function readForm() {
  form.name = $('rdName').value.trim();
  form.freqKhz = Math.round(num('rdFreq') * 1000);
  form.bwHz = +$('rdBw').value; form.sf = +$('rdSf').value; form.cr = +$('rdCr').value; form.txPower = +$('rdTx').value; form.pathBytes = +$('rdPb').value;
}
$('rdPreset').addEventListener('click', (e) => {
  const b = e.target.closest('[data-p]'); if (!b || !form) return;
  readForm();
  if (b.dataset.p === 'sf6') Object.assign(form, SF6());
  draw();
});
$('rdParams').addEventListener('change', () => { readForm(); draw(); });

/* okno „Misjonarz SF8” */
function askMissionary() {
  return new Promise((res) => {
    $('sheetBg').hidden = false; $('sheetSf8').hidden = false;
    const bg = () => done(null); // dotknięcie tła = anulowanie zapisu
    const done = (v) => { $('sheetBg').hidden = true; $('sheetSf8').hidden = true; $('sf8Yes').onclick = $('sf8No').onclick = null; $('sheetBg').removeEventListener('click', bg); res(v); };
    $('sheetBg').addEventListener('click', bg);
    $('sf8Yes').onclick = () => done(true); $('sf8No').onclick = () => done(false);
  });
}

$('rdSave').addEventListener('click', async () => {
  if (!form || !R.connected) return toast('Najpierw połącz radio');
  readForm();
  if (!form.name || form.name.length < 2) return toast('Nazwa węzła musi mieć co najmniej 2 znaki');
  if (!(form.freqKhz >= 150000 && form.freqKhz <= 2500000)) return toast('Nieprawidłowa częstotliwość');
  if (R.self.sf === 6 && form.sf === 8) {
    const missionary = await askMissionary();
    if (missionary === null) return;
    if (missionary) { form.sf = 6; draw(); toast('Misjonarz SF8 zostaje na SF6 — SF bez zmian'); }
  }
  const rx = tuning && $('rdRx') ? num('rdRx') : null, af = tuning && $('rdAf') ? num('rdAf') : null;
  $('rdSave').disabled = true; $('rdSave').textContent = 'Zapisuję…';
  try {
    await applyRadio({ ...form, tuning: tuning && (rx !== tuning.rx || af !== tuning.af) ? { rx, af } : null });
    toast('Zapisano w radiu');
    renderRadio();
  } catch (e) { toast(e.message); }
  $('rdSave').disabled = false; $('rdSave').textContent = 'Zapisz w radiu';
});
