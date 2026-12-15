/* MeshSpeed — sąsiedzi repeatera: lista albo mapa (linie w kolorze SNR), wykrywanie 0-hop („discover.neighbors”, od MeshCore 1.14),
   usuwanie pojedynczego sąsiada i wszystkich („neighbor.remove”). Wykrywanie i usuwanie — tylko administrator. */
import { R } from './radio.js';
import { sess, neighbours, cliAsk, rpt } from './repeater.js';
import { M } from './mapper.js';
import { $, esc, nf, ago, store, distBearing, fmtDist, darkTiles } from './util.js';

let toast = alert, openRpt = () => {}, cur = () => null, openSheet = () => {}, closeSheet = () => {};
export function initRptNb(o) { ({ toast, openRpt, cur, openSheet, closeSheet } = o); }

const DISC_MS = 60000;
let disc = null; // {pk, at, before:Set, fresh:Set, timers}
const fresh = new Map(); // klucz repeatera → Set prefiksów nowych z ostatniego wykrywania
let map = null, layer = null, sel = null, nbBusy = '', mapSig = '';
const snrCol = (s) => (s >= 5 ? 'var(--good)' : s >= 0 ? 'var(--mid)' : 'var(--bad)');
const snrHex = (s) => (s >= 5 ? '#6FD3A4' : s >= 0 ? '#F2C27A' : '#FF7A66');
const hhmm = (ts) => new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
const hasPos = (c) => c && (c.lat || c.lon);

/* pozycja węzła po kluczu albo prefiksie: kontakty radia, potem lista repeaterów z serwera mapy */
function posOf(prefix) {
  const p = String(prefix).toLowerCase();
  const c = [...R.contacts.values()].find((x) => x.pubKey.startsWith(p) && hasPos(x));
  if (c) return { lat: c.lat, lon: c.lon, name: c.name, pubKey: c.pubKey, type: c.type };
  for (const r of (M.reps && M.reps.values ? M.reps.values() : [])) if (r && r.lat != null && r.id && String(r.id).toLowerCase().startsWith(p)) return { lat: +r.lat, lon: +r.lon, name: r.name, pubKey: String(r.id).toLowerCase(), type: 2 };
  return null;
}

export function renderNb(pk, s, { admin, busy }) {
  const nb = s.neighbours;
  $('rpNbCard').hidden = !nb;
  if (!nb) return;
  const view = store.get('nbView', 'list'), by = store.get('nbSort', 'snr');
  const d = disc && disc.pk === pk ? disc : null;
  $('rpNbAt').innerHTML = `${nb.list.length} z ${nb.total}${nb.loading ? ' · pobieram…' : ''} · ${hhmm(nb.at)}`;
  $('rpNbView').innerHTML = [['list', 'Lista'], ['map', 'Mapa']].map(([k, l]) => `<button data-nbv="${k}" class="${view === k ? 'on' : ''}">${l}</button>`).join('');
  $('rpNbSort').hidden = view !== 'list';
  $('rpNbSort').innerHTML = [['snr', 'SNR'], ['time', 'czas'], ['name', 'nazwa']].map(([k, l]) => `<button data-nbs="${k}" class="${by === k ? 'on' : ''}">${l}</button>`).join('');
  if (d) {
    const left = Math.max(0, Math.ceil((d.at + DISC_MS - Date.now()) / 1000)), pct = Math.min(100, ((Date.now() - d.at) / DISC_MS) * 100);
    $('rpNbDisc').hidden = false;
    $('rpNbDisc').innerHTML = `<div class="nb-disc"><b><i class="spin"></i>Repeater wysłał zapytanie 0-hop</b><small>Sąsiedzi odpowiadają do 60 s — lista odświeży się sama${d.fresh.size ? ` · nowi: ${d.fresh.size}` : ''}</small><div class="nb-prog"><i style="width:${pct.toFixed(0)}%"></i></div><button class="btn nb-end" data-nba="end" ${d.ending ? 'disabled' : ''}>${d.ending ? 'Pobieram listę…' : 'Zakończ teraz'}</button></div>`;
    $('rpNbDisc').dataset.left = left;
  } else $('rpNbDisc').hidden = true;
  const nw = fresh.get(pk) || new Set();
  const sorted = nb.list.slice().sort(by === 'time' ? (a, b) => a.ago - b.ago : by === 'name' ? (a, b) => (a.name || a.code).localeCompare(b.name || b.code, 'pl') : (a, b) => b.snr - a.snr);
  $('rpNb').hidden = view !== 'list';
  $('rpNb').innerHTML = sorted.length ? sorted.map((n) => `<button class="rxrow nb-row" data-nbp="${n.prefix}" style="grid-template-columns:52px 1fr 90px 60px"><span>${n.code}</span><span class="p">${esc(n.name || '—')}${nw.has(n.prefix) ? ' <b class="nb-new">nowy</b>' : ''}</span><span class="t">${ago(Date.now() - n.ago * 1000)}</span><span class="s" style="color:${snrCol(n.snr)}">${nf(n.snr, 2)}</span></button>`).join('') : '<p class="empty">Repeater nie słyszał jeszcze sąsiadów.</p>';
  $('rpNbMapBox').hidden = view !== 'map';
  if (view === 'map') drawMap(pk, nb);
  const left = d ? $('rpNbDisc').dataset.left : 0;
  $('rpNbActs').hidden = !admin;
  $('rpNbActs').innerHTML = `<button class="btn" data-nba="disc" style="color:var(--accent)" ${d || busy || nbBusy || !R.connected ? 'disabled' : ''}>${d ? `Wykrywam… ${left} s` : nbBusy === 'disc' ? 'Wysyłam…' : 'Wykryj sąsiadów'}</button><button class="btn warnbtn" data-nba="clear" ${d || busy || nbBusy || !R.connected || !nb.list.length ? 'disabled' : ''}>${nbBusy === 'clear' ? 'Usuwam…' : 'Usuń wszystkich'}</button>`;
}

function drawMap(pk, nb) {
  if (!window.L) { $('rpNbMap').innerHTML = '<p class="empty pad">Mapa niedostępna.</p>'; return; }
  if (!map) { map = L.map('rpNbMap', { zoomControl: false, attributionControl: true }); darkTiles(L).addTo(map); }
  const sig = `${pk}|${nb.at}|${nb.list.length}|${sel}`;
  if (sig === mapSig && layer) return;
  mapSig = sig;
  if (layer) layer.remove();
  layer = L.layerGroup().addTo(map);
  const me = posOf(pk), pts = [], nopos = [];
  for (const n of nb.list) {
    const p = posOf(n.prefix);
    if (!p) { nopos.push(n.code); continue; }
    pts.push([p.lat, p.lon]);
    const on = sel == null || sel === n.prefix;
    if (me) {
      L.polyline([[me.lat, me.lon], [p.lat, p.lon]], { color: snrHex(n.snr), weight: sel === n.prefix ? 4.5 : 2.5, dashArray: '6 6', opacity: on ? 1 : 0.25 }).addTo(layer);
      const mid = [(me.lat + p.lat) / 2, (me.lon + p.lon) / 2];
      L.marker(mid, { interactive: false, icon: L.divIcon({ className: '', iconSize: null, html: `<span class="nb-snr" style="color:${snrHex(n.snr)};opacity:${on ? 1 : 0.3}">${nf(n.snr, 1)}</span>` }) }).addTo(layer);
    }
    L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', iconSize: null, html: `<div class="pin" style="opacity:${on ? 1 : 0.35}"><i style="background:${snrHex(n.snr)}"></i><span>${esc(n.code)}</span></div>` }) }).on('click', () => openNb(pk, n.prefix)).addTo(layer);
  }
  if (me) { L.marker([me.lat, me.lon], { icon: L.divIcon({ className: '', iconSize: null, html: `<div class="pin"><i style="background:#FF9F43;border-color:#F0F3F1"></i><span>${esc(me.name || 'repeater')}</span></div>` }) }).addTo(layer); pts.push([me.lat, me.lon]); }
  $('rpNbMapInfo').innerHTML = `<span class="nb-leg"><i style="background:#6FD3A4"></i>SNR ≥ 5</span><span class="nb-leg"><i style="background:#F2C27A"></i>0–5</span><span class="nb-leg"><i style="background:#FF7A66"></i>&lt; 0</span>${!me ? '<div class="muted small">Repeater nie ma pozycji — linii nie da się narysować.</div>' : ''}${nopos.length ? `<div class="muted small">Bez pozycji: <span class="mono">${nopos.join(' · ')}</span></div>` : ''}`;
  setTimeout(() => {
    map.invalidateSize();
    const s = sel && posOf(sel);
    if (s) map.setView([s.lat, s.lon], Math.max(map.getZoom() || 11, 11));
    else if (pts.length > 1) map.fitBounds(pts, { padding: [30, 30], maxZoom: 13 });
    else if (pts.length) map.setView(pts[0], 11);
    else map.setView([49.8, 19.0], 9);
  }, 50);
}

/* ---------- arkusz sąsiada ---------- */
let sheetNb = null;
function openNb(pk, prefix) {
  const s = sess(pk), n = s.neighbours && s.neighbours.list.find((x) => x.prefix === prefix);
  if (!n) return;
  sheetNb = { pk, prefix };
  const p = posOf(prefix), me = posOf(pk);
  const c = [...R.contacts.values()].find((x) => x.pubKey.startsWith(prefix));
  $('nbShName').textContent = n.name || (p && p.name) || n.code;
  $('nbShSub').textContent = `${n.code}${c ? ' · ' + ({ 1: 'kontakt', 2: 'repeater', 3: 'room', 4: 'sensor' }[c.type] || 'węzeł') : ''}`;
  $('nbShTiles').innerHTML = [['SNR', `${nf(n.snr, 2)} dB`, snrCol(n.snr)], ['Słyszany', ago(Date.now() - n.ago * 1000), ''], ['Odległość', p && me ? fmtDist(distBearing(me, p).dist) : '—', '']].map(([k, v, col]) => `<div class="det"><span>${k}</span><b style="${col ? 'color:' + col : ''}">${esc(v)}</b></div>`).join('');
  $('nbShMap').disabled = !p;
  $('nbShOpen').hidden = !(c && c.type === 2);
  $('nbShDel').hidden = !s.admin;
  openSheet('sheetNb');
}

async function discover(pk) {
  nbBusy = 'disc'; rpt.emit('change', pk);
  try {
    const r = String((await cliAsk(pk, 'discover.neighbors', 15000)) || '');
    if (!/ok/i.test(r)) throw new Error(/\?\?|unknown/i.test(r) ? 'repeater nie zna polecenia (wymaga firmware 1.14 lub nowszego)' : r.replace(/^\s*>\s*/, '') || 'brak potwierdzenia');
    const s = sess(pk);
    disc = { pk, at: Date.now(), before: new Set(((s.neighbours && s.neighbours.list) || []).map((n) => n.prefix)), fresh: new Set(), timers: [] };
    fresh.set(pk, disc.fresh);
    const pull = async () => {
      if (!disc || disc.pk !== pk) return;
      try { const nb = await neighbours(pk); for (const n of nb.list) if (!disc.before.has(n.prefix)) disc.fresh.add(n.prefix); } catch { /* następna próba */ }
      rpt.emit('change', pk);
    };
    disc.timers = [20000, 40000, DISC_MS].map((ms) => setTimeout(pull, ms));
    const d0 = disc;
    d0.finish = () => { if (disc !== d0) return; d0.timers.forEach(clearTimeout); const n = d0.fresh.size; disc = null; rpt.emit('change', pk); toast(n ? `Wykryto nowych sąsiadów: ${n}` : 'Wykrywanie zakończone — bez nowych sąsiadów'); };
    d0.pull = pull;
    disc.timers.push(setTimeout(d0.finish, DISC_MS + 4000));
    const tick = setInterval(() => { if (!disc || disc.pk !== pk) clearInterval(tick); else if (cur() === pk) renderTick(); }, 1000);
  } catch (e) { toast('Wykrywanie: ' + e.message); }
  nbBusy = ''; rpt.emit('change', pk);
}
/* co sekundę tylko licznik i pasek — bez przerysowania listy i mapy */
function renderTick() {
  if (!disc) return;
  const left = Math.max(0, Math.ceil((disc.at + DISC_MS - Date.now()) / 1000)), pct = Math.min(100, ((Date.now() - disc.at) / DISC_MS) * 100);
  const bar = document.querySelector('#rpNbDisc .nb-prog i'); if (bar) bar.style.width = pct.toFixed(0) + '%';
  const b = document.querySelector('[data-nba="disc"]'); if (b) b.textContent = `Wykrywam… ${left} s`;
}

async function removeOne(pk, prefix) {
  const r = String((await cliAsk(pk, `neighbor.remove ${prefix}`, 15000)) || '');
  if (!/ok/i.test(r)) throw new Error(r.replace(/^\s*>\s*/, '') || 'brak potwierdzenia');
  const s = sess(pk);
  if (s.neighbours) { s.neighbours.list = s.neighbours.list.filter((n) => n.prefix !== prefix); s.neighbours.total = Math.max(0, s.neighbours.total - 1); }
}
async function clearAll(pk) {
  nbBusy = 'clear'; rpt.emit('change', pk);
  try {
    const r = String((await cliAsk(pk, 'neighbor.remove ', 15000)) || ''); // pusty klucz = wszyscy
    if (!/ok/i.test(r)) throw new Error(r.replace(/^\s*>\s*/, '') || 'brak potwierdzenia');
    let nb = await neighbours(pk);
    if (nb.list.length) { for (const n of nb.list.slice()) await removeOne(pk, n.prefix); nb = await neighbours(pk); } // starszy firmware: po jednym
    fresh.delete(pk);
    toast(nb.list.length ? `Zostało ${nb.list.length} — repeater nie usunął wszystkich` : 'Lista sąsiadów wyczyszczona — repeater zbuduje ją od nowa');
  } catch (e) { toast('Usuwanie: ' + e.message); }
  nbBusy = ''; rpt.emit('change', pk);
}

document.addEventListener('click', async (e) => {
  const pk = cur();
  const v = e.target.closest('[data-nbv]'); if (v) { store.set('nbView', v.dataset.nbv); sel = null; if (pk) rpt.emit('change', pk); return; }
  const row = e.target.closest('[data-nbp]'); if (row && pk) { openNb(pk, row.dataset.nbp); return; }
  const a = e.target.closest('[data-nba]');
  if (a && pk) {
    if (a.dataset.nba === 'disc') discover(pk);
    if (a.dataset.nba === 'end' && disc && disc.pk === pk && !disc.ending) { const d = disc; d.ending = true; d.timers.forEach(clearTimeout); rpt.emit('change', pk); await d.pull(); d.finish(); } // nie czekamy 60 s — bierzemy to, co repeater już zebrał
    if (a.dataset.nba === 'clear' && confirm('Usunąć wszystkich sąsiadów z listy repeatera? Repeater zbuduje ją od nowa z kolejnych advertów.')) clearAll(pk);
    return;
  }
  const id = e.target.closest('button') && e.target.closest('button').id;
  if (!sheetNb || !['nbShMap', 'nbShOpen', 'nbShDel'].includes(id)) return;
  const { pk: rp, prefix } = sheetNb;
  closeSheet();
  if (id === 'nbShMap') { store.set('nbView', 'map'); sel = prefix; rpt.emit('change', rp); setTimeout(() => $('rpNbCard').scrollIntoView({ block: 'start', behavior: 'smooth' }), 100); }
  if (id === 'nbShOpen') { const c = [...R.contacts.values()].find((x) => x.pubKey.startsWith(prefix)); if (c) openRpt(c.pubKey); }
  if (id === 'nbShDel' && confirm('Usunąć tego sąsiada z listy repeatera? Wróci, gdy repeater znów usłyszy jego advert.')) {
    try { await removeOne(rp, prefix); toast('Usunięto z sąsiadów'); } catch (err) { toast('Usuwanie: ' + err.message); }
    rpt.emit('change', rp);
  }
});
