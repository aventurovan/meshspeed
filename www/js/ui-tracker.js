/* MeshSpeed — ekran „Zrzut danych z trackera”. */
import { ble, startScan, stopScan, connect, disconnect } from './ble.js';
import { trk, T, hello, dump, setRun, setInterval as setInt } from './tracker.js';
import { $, esc, nf, store, plural } from './util.js';

let toast = alert, current = () => '', go = () => {};
export function initTrackerUi(o) { ({ toast, current, go } = o); }

/* po połączeniu z companionem i wejściu na Mapper: czy radio (firmware companion + mapper) ma punkty do zrzutu?
   pytamy raz na połączenie; zwykły companion odpowie błędem i nic się nie pokaże */
let askedFor = null;
export async function checkOnMapper() {
  if (ble.state !== 'on' || ble.mode !== 'radio' || T.busy) return;
  const conn = (ble.device && ble.device.id) + '@' + connStamp;
  if (askedFor === conn) return;
  askedFor = conn;
  const i = await hello();
  if (!i || !i.pending || current() !== 'mapper') return;
  $('sdText').innerHTML = `Radio <b>${esc(i.name || (ble.device && ble.device.name) || '')}</b> ma w pamięci <b>${i.pending}</b> ${plural(i.pending, 'punkt', 'punkty', 'punktów')} z mapowania, które nie są jeszcze w bazie Mappera SF6. Ostatni zrzut: ${dt(i.lastSync)}.`;
  $('sheetBg').hidden = false; $('sheetDump').hidden = false;
}
let connStamp = 0;
ble.on('state', (s) => { if (s === 'on') connStamp++; });
const closeDump = () => { $('sheetBg').hidden = true; $('sheetDump').hidden = true; };
$('sdLater').addEventListener('click', closeDump);
$('sdGo').addEventListener('click', () => { closeDump(); go('zrzut'); dump(); });

const found = new Map();
const dt = (s) => (s ? new Date(s * 1000).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'nigdy');

export async function renderZrzut() {
  render();
  if (ble.state === 'on' && !T.info) { await hello(); }
}
function render() {
  const on = ble.state === 'on', isTrk = !!T.info;
  $('zrConn').innerHTML = `<div class="whead"><span><b>${on ? esc((ble.device && ble.device.name) || 'urządzenie') : 'Nic nie jest połączone'}</b><br><span class="small" style="color:var(--muted)">${on ? (isTrk ? 'tracker SF6 Mapper' : 'zwykłe radio companion — nie ma danych do zrzutu') : 'połącz tracker z listy poniżej'}</span></span>
    ${on && ble.mode === 'tracker' ? '<button class="btn" id="zrBack">Wróć do radia</button>' : on && !isTrk ? '<button class="btn" id="zrHello">Sprawdź</button>' : ''}</div>`;
  const i = T.info;
  $('zrInfo').innerHTML = i ? `<div class="card" style="display:flex;flex-direction:column;gap:10px">
      <div class="grid3">${[['Do wysłania', String(i.pending)], ['Wszystkie', String(i.total)], ['Pamięć', (i.memPct ?? Math.round(100 * i.logBytes / Math.max(1, i.logCap))) + '%'],
        ['Bateria', nf(i.mv / 1000, 2) + ' V'], ['GPS', i.gpsOff ? 'wył.' : i.fix ? `fix · ${i.sats} sat.` : `szukam · ${i.sats}`], ['Interwał', i.interval + ' s']].map(([k, v]) => `<div class="det"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
      <span class="small">Nazwa (nick): <b>${esc(i.name)}</b> · firmware ${esc(i.fw)} · mapowanie ${i.run ? (i.paused ? '<span style="color:var(--mid)">pauza (postój)</span>' : '<span style="color:var(--good)">włączone</span>') : 'wyłączone'}${i.full ? ' · <span style="color:var(--bad)">pamięć pełna</span>' : ''}${i.lowBatt ? ' · <span style="color:var(--bad)">słaba bateria</span>' : ''}</span>
      <span class="small" style="color:var(--muted)">Ostatni zrzut: ${dt(i.lastSync)}</span>
      <button class="btn primary big" id="zrDump" ${T.busy ? 'disabled' : ''}>${T.busy ? 'Zrzut w toku…' : i.pending ? `Zrzuć i wyślij (${i.pending})` : 'Sprawdź i zrzuć'}</button>
      <div class="tp-row"><button class="btn" id="zrRun" style="flex:1">${i.run ? 'Zatrzymaj mapowanie' : 'Włącz mapowanie'}</button>
        <select class="mp-sel" id="zrInt" aria-label="Interwał">${[20, 30, 40, 50, 60].map((s) => `<option value="${s}" ${s === i.interval ? 'selected' : ''}>co ${s} s</option>`).join('')}</select></div></div>` : '';
  $('zrProgress').innerHTML = T.error ? `<span style="color:var(--bad)">${esc(T.error)}</span>` : esc(T.progress || '');
  $('zrScanBox').hidden = isTrk;
  const list = [...found.values()].sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
  $('zrDevs').innerHTML = list.map((d) => `<button class="dev" data-zr="${esc(d.id)}"><span class="n"><b>${esc(d.name)}</b><span>${esc(d.id)}</span></span><span class="rssi">${d.rssi ?? '—'} dBm</span></button>`).join('');
  $('zrScan').textContent = ble.native || window.__MS_MOCK_BLE ? 'Szukaj trackera' : 'Wybierz tracker';
}
trk.on('change', () => { if (current() === 'zrzut') render(); });
ble.on('state', () => { if (current() === 'zrzut') { if (ble.state !== 'on') T.info = null; render(); } });
ble.on('scan', (d) => { if (current() === 'zrzut') { found.set(d.id, d); render(); } });
ble.on('scanEnd', () => { if (current() === 'zrzut') $('zrScanState').textContent = found.size ? '' : 'nic nie znaleziono'; });

async function connectTracker(dev) {
  try {
    if (ble.state !== 'off') await disconnect();
    await connect(dev, 'tracker');
    const i = await hello();
    if (!i) toast('To urządzenie nie odpowiada jak tracker SF6 Mapper');
  } catch (e) { if (!e || e.name !== 'NotFoundError') toast('Nie połączono: ' + ((e && e.message) || e)); }
  render();
}
document.addEventListener('click', async (e) => {
  if (current() !== 'zrzut') return;
  const t = e.target;
  if (t.id === 'zrScan') { if (ble.native || window.__MS_MOCK_BLE) { found.clear(); $('zrScanState').textContent = 'szukam…'; await startScan(false); } else connectTracker(null); }
  const d = t.closest('[data-zr]'); if (d) { await stopScan(); const x = found.get(d.dataset.zr); connectTracker({ id: x.id, name: x.name }); }
  if (t.id === 'zrHello') { await hello(); if (!T.info) toast('To radio nie ma firmware SF6 Mapper'); }
  if (t.id === 'zrDump') dump();
  if (t.id === 'zrRun') { try { await setRun(!T.info.run); } catch (err) { toast(err.message); } }
  if (t.id === 'zrBack') {
    await disconnect(); T.info = null;
    const saved = store.get('device', null);
    if (saved) { try { await connect(saved); toast('Połączono z radiem'); } catch (err) { toast('Nie połączono z radiem: ' + err.message); } }
    render();
  }
});
document.addEventListener('change', async (e) => { if (e.target.id === 'zrInt') { try { await setInt(+e.target.value); } catch (err) { toast(err.message); } } });
