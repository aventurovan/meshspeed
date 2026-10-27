/* MeshSpeed — ekran Mapper SF6 (etap 4). */
import { R } from './radio.js';
import { mapper, M, INTERVALS, presetIssue, start, stopTap, setInterval_, loadConfig, ensureAccount, repName, repPos, pending } from './mapper.js';
import { $, esc, nf, fmtDist, distBearing } from './util.js';

let toast = alert, current = () => '';
export function initMapperUi(o) { ({ toast, current } = o); }

$('mpInt').innerHTML = INTERVALS.map((s) => `<option value="${s}">co ${s} s</option>`).join('');
$('mpInt').addEventListener('change', () => setInterval_(+$('mpInt').value));

let map = null, layer = null, me = null, lines = null, configured = false, follow = true;
const col = (snr) => (snr >= 5 ? '#6FD3A4' : snr >= 0 ? '#F2C27A' : '#F09A7A');

function ensureMap() {
  if (map || !window.L) return;
  map = L.map('mapMap', { zoomControl: false });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
  layer = L.layerGroup().addTo(map); lines = L.layerGroup().addTo(map);
  map.setView(R.self && R.self.hasPos ? [R.self.lat, R.self.lon] : [49.8, 19.0], 11);
  map.on('dragstart', () => { follow = false; });
}

export function renderMapper() {
  ensureMap();
  if (!configured) { configured = true; loadConfig(); }
  if (R.connected && !M.token && !M.acctErr) ensureAccount();
  setTimeout(() => map && map.invalidateSize(), 50);
  draw(); drawPoints();
}

function draw() {
  const issue = R.connected ? presetIssue() : 'Połącz radio, żeby mapować.';
  $('mpWarn').hidden = !(issue || M.gpsErr);
  $('mpWarn').textContent = M.gpsErr ? 'GPS: ' + M.gpsErr : issue || '';
  $('mpState').innerHTML = M.running ? (M.paused ? '<span style="color:var(--mid)">● pauza — czekam na ruch</span>' : '<span style="color:var(--good)">● aktywny</span>') : '<span style="color:var(--muted)">○ zatrzymany</span>';
  const next = M.running && !M.paused ? Math.max(0, Math.ceil((M.nextAt - Date.now()) / 1000)) + ' s' : '—';
  const st = [['Pingi', M.stats.sent], ['Trafione', M.stats.hit], ['Brak', M.stats.miss], ['Następny', next]];
  $('mpStats').innerHTML = st.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  const live = pending();
  const hits = live || (M.last ? M.last.hits : null);
  $('mpLast').innerHTML = hits == null ? (M.running ? 'Czekam na pierwszy ping…' : 'Mapowanie wyłączone.')
    : hits.length ? (live ? 'Teraz: ' : 'Ostatni: ') + hits.map((h) => `<span style="color:${col(h.dn)}">${esc(repName(h.id))} ${nf(h.dn, 1)}</span>`).join(' · ')
      : live ? 'Czekam na odpowiedzi…' : 'Ostatni: brak odpowiedzi';
  const srv = M.srv.state === 'err' ? `<span style="color:var(--bad)">serwer: ${esc(M.srv.msg)}</span>` : M.srv.msg ? esc(M.srv.msg) : 'serwer OK';
  const acct = M.token ? `konto: ${esc(M.nick)}${M.role === 'admin' ? ' (admin)' : ''}` : M.acctErr ? `<span style="color:var(--bad)">konto: ${esc(M.acctErr)}</span>` : 'konto: logowanie…';
  $('mpLine').innerHTML = `${acct} · ${M.queue.length ? `w kolejce ${M.queue.length} · ` : ''}${srv} · interwał ${M.interval} s · pauza po 4 pingach bez ruchu`;
  $('mpInt').value = String(M.interval);
  const btn = $('mpStart');
  btn.disabled = !M.running && (!!issue || !R.connected);
  btn.classList.toggle('armed', !!M.stopArmed);
  btn.textContent = !M.running ? 'Start' : M.stopArmed ? 'Dotknij ponownie, by zatrzymać' : 'Zatrzymaj';
  // moja pozycja
  if (map && M.pos) {
    const ll = [M.pos.lat, M.pos.lon];
    if (!me) me = L.circleMarker(ll, { radius: 8, color: '#F0F3F1', weight: 3, fillColor: '#6CB6FF', fillOpacity: 1, interactive: false }).addTo(map);
    else me.setLatLng(ll);
    if (follow && M.running) map.panTo(ll, { animate: false });
  }
}

let drawn = 0;
function drawPoints() {
  if (!map) return;
  if (drawn > M.points.length) { layer.clearLayers(); drawn = 0; }
  for (; drawn < M.points.length; drawn++) {
    const p = M.points[drawn];
    L.circleMarker([p.lat, p.lon], { radius: 6, color: '#0E1512', weight: 2, fillColor: p.hit ? col(p.best.dn) : '#F09A7A', fillOpacity: 1 })
      .bindPopup(p.hit ? p.hits.map((h) => `${esc(repName(h.id))}: SNR ${nf(h.dn, 1)} dB (u rpt ${nf(h.up, 1)}) · RSSI ${h.rssi}`).join('<br>') : 'brak odpowiedzi')
      .addTo(layer);
  }
}

mapper.on('ping', (last) => {
  if (!map) return;
  lines.clearLayers();
  for (const h of last.hits) {
    const r = repPos(h.id);
    if (r) L.polyline([[last.pos.lat, last.pos.lon], [r.lat, r.lon]], { color: col(h.dn), weight: 2, opacity: 0.8 }).bindTooltip(`${repName(h.id)} · ${fmtDist(distBearing(last.pos, r).dist)}`).addTo(lines);
  }
  drawPoints();
});
mapper.on('change', () => { if (current() === 'mapper') draw(); });
setInterval(() => { if (current() === 'mapper' && M.running) draw(); }, 1000);

$('mpStart').addEventListener('click', async () => {
  if (M.running) { stopTap(); draw(); return; }
  try { follow = true; await start(); toast('Mapowanie włączone — ekran nie zgaśnie'); }
  catch (e) { toast(e.message); }
  draw();
});
