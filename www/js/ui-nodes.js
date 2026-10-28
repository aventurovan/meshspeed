/* MeshSpeed — Węzły: zapisane w radiu / usłyszane z advertów, ulubione, mapa węzłów; ustawienia auto-dodawania. */
import { radio, R, setFavourite, addHeard, removeMany, setAutoAdd, autoPrune } from './radio.js';
import { ADV_TYPE, nodeCode } from './protocol.js';
import { API } from './mapper.js';
import { $, esc, nf, ago, plural, store, darkTiles } from './util.js';

let toast = alert, current = () => '';
export function initNodesUi(o) { ({ toast, current } = o); }

const bytes = () => (R.dev && R.dev.pathBytes) || 2;
const TYPE_COL = { 1: '#6CB6FF', 2: '#6FD3A4', 3: '#C9A2FF', 4: '#F2C27A' };
const FILTERS = [['all', 'Wszystkie'], ['1', 'Kontakty'], ['2', 'Repeatery'], ['3', 'Roomy']];
let tab = 'saved', filter = 'all', view = 'list';

$('nodeChips').innerHTML = FILTERS.map(([k, l]) => `<button data-nf="${k}">${l}</button>`).join('');
$('nodeChips').addEventListener('click', (e) => { const b = e.target.closest('[data-nf]'); if (b) { filter = b.dataset.nf; renderWezly(); } });
$('nodeTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; renderWezly(); } });
$('nodeView').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { view = b.dataset.v; renderWezly(); } });
$('nodeSearch').addEventListener('input', () => renderWezly());

const pathTxt = (c) => (c.outPathLen < 0 ? 'flood' : c.outPathLen === 0 ? 'bezpośrednio' : `${c.outPathLen & 63} ${plural(c.outPathLen & 63, 'hop', 'hopy', 'hopów')}`);
const matches = (o, q) => !q || (o.name || '').toLowerCase().includes(q) || o.pubKey.startsWith(q);
const typeOk = (t) => filter === 'all' || String(t) === filter;

function savedRow(c) {
  const fav = (c.flags & 1) === 1, heard = R.heard.get(nodeCode(c.pubKey, bytes()));
  const act = c.type === 1 || c.type === 3 ? `<button class="n-act" data-dm="${c.pubKey}">Napisz</button>` : c.type === 2 ? `<button class="n-act" data-tr="${nodeCode(c.pubKey, bytes())}">Trace</button>` : '';
  return `<div class="node${c.type === 2 || c.type === 3 ? ' click' : ''}"${c.type === 2 || c.type === 3 ? ` data-rp="${c.pubKey}"` : ''}>
    <button class="fav${fav ? ' on' : ''}" data-fav="${c.pubKey}" aria-label="${fav ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}">${fav ? '★' : '☆'}</button>
    <span class="code">${nodeCode(c.pubKey, bytes())}</span><span class="n-mid"><span class="n-name">${esc(c.name || 'bez nazwy')}</span>
    <span class="n-sub">${esc(ADV_TYPE[c.type] || 'węzeł')} · advert ${c.lastAdvert ? ago(c.lastAdvert * 1000) : '—'} · ${pathTxt(c)}${heard ? ` · <span style="color:var(--good)">w zasięgu, SNR ${nf(heard.snr, 1)}</span>` : ''}</span></span>${act}</div>`;
}
function heardRow(h) {
  const how = h.hops == null ? '' : h.hops === 0 ? ' · bezpośrednio' : ` · ${h.hops} ${plural(h.hops, 'hop', 'hopy', 'hopów')}`;
  return `<div class="node"><span class="code">${nodeCode(h.pubKey, bytes())}</span><span class="n-mid"><span class="n-name">${esc(h.name || 'bez nazwy')}</span>
    <span class="n-sub">${esc(ADV_TYPE[h.type] || 'węzeł')} · usłyszany ${ago(h.ts)}${how}${h.snr != null ? ` · SNR ${nf(h.snr, 1)}` : ''}</span></span>
    <button class="n-act" data-addh="${h.pubKey}">Dodaj</button></div>`;
}

export function renderWezly() {
  for (const b of $('nodeChips').children) b.classList.toggle('on', b.dataset.nf === filter);
  for (const b of $('nodeView').children) b.classList.toggle('on', b.dataset.v === view);
  const nh = R.heardAdv.size;
  $('nodeTabs').innerHTML = `<button data-t="saved" class="${tab === 'saved' ? 'on' : ''}">Zapisane (${R.contacts.size})</button><button data-t="heard" class="${tab === 'heard' ? 'on' : ''}">Usłyszane (${nh})</button>`;
  $('nodeListWrap').hidden = view !== 'list'; $('nodeMap').hidden = view !== 'map';
  if (view === 'map') return renderMap();
  const q = $('nodeSearch').value.trim().toLowerCase();
  if (tab === 'heard') {
    const list = [...R.heardAdv.values()].filter((h) => typeOk(h.type) && matches(h, q)).sort((a, b) => b.ts - a.ts);
    $('nodeList').innerHTML = list.length ? `<p class="muted small">Węzły z advertów, których nie ma w kontaktach radia. „Dodaj” zapisuje węzeł w radiu.</p>${list.slice(0, 300).map(heardRow).join('')}`
      : `<p class="empty">Brak usłyszanych węzłów spoza kontaktów. ${R.autoadd && R.autoadd.manual === 0 ? 'Radio dodaje nowe węzły automatycznie — zmienisz to w ustawieniach (ikona obok).' : ''}</p>`;
    return;
  }
  const all = [...R.contacts.values()].filter((c) => typeOk(c.type) && matches(c, q)).sort((a, b) => (b.lastAdvert || 0) - (a.lastAdvert || 0));
  if (!all.length) { $('nodeList').innerHTML = `<p class="empty">${R.contacts.size ? 'Brak węzłów pasujących do wyszukiwania.' : 'Połącz radio, żeby pobrać kontakty.'}</p>`; return; }
  const fav = all.filter((c) => c.flags & 1), rest = all.filter((c) => !(c.flags & 1));
  $('nodeList').innerHTML = (fav.length ? `<div class="sec-head"><span>Ulubione ${fav.length}</span></div>${fav.map(savedRow).join('')}<div class="sec-head"><span>Pozostałe ${rest.length}</span></div>` : '')
    + rest.slice(0, 300).map(savedRow).join('') + (rest.length > 300 ? `<p class="empty">… i ${rest.length - 300} więcej — zawęź wyszukiwanie.</p>` : '');
}

document.addEventListener('click', async (e) => {
  const f = e.target.closest('[data-fav]');
  if (f) {
    e.stopPropagation();
    const c = R.contacts.get(f.dataset.fav);
    try { await setFavourite(c.pubKey, !(c.flags & 1)); renderWezly(); } catch (err) { toast(err.message); }
    return;
  }
  const a = e.target.closest('[data-addh]');
  if (a) { try { await addHeard(a.dataset.addh); toast('Dodano do kontaktów radia'); renderWezly(); } catch (err) { toast(err.message); } }
}, true);

/* ---------- mapa węzłów: kontakty radia, usłyszane adverty, węzły z bazy MeshCore Południe ---------- */
let map = null, layer = null, srvNodes = null;
async function loadServerNodes() {
  if (srvNodes) return;
  srvNodes = [];
  try { const j = await (await fetch(`${API}?action=repeaters`)).json(); srvNodes = (j.repeaters || []).filter((r) => r.lat != null); } catch { /* bez sieci — same kontakty */ }
  if (view === 'map' && current() === 'wezly') renderMap();
}
function renderMap() {
  if (!window.L) return;
  if (!map) {
    map = L.map('nodeMap', { zoomControl: false });
    darkTiles(L).addTo(map);
    layer = L.layerGroup().addTo(map);
    map.setView(R.self && R.self.hasPos ? [R.self.lat, R.self.lon] : [49.8, 19.0], 10);
    let lastZ = map.getZoom();
    map.on('zoomend', () => { const z = map.getZoom(); if ((z >= 10) !== (lastZ >= 10)) renderMap(); lastZ = z; });
  }
  loadServerNodes();
  setTimeout(() => map.invalidateSize(), 50);
  layer.clearLayers();
  const q = $('nodeSearch').value.trim().toLowerCase(), seen = new Set();
  const labels = map.getZoom() >= 10; // nazwy repeaterów i roomów przy punktach od przybliżenia 10
  const dot = (lat, lon, color, ring, html, r = 6, name = '') => {
    const m = L.circleMarker([lat, lon], { radius: r, color: ring, weight: 2, fillColor: color, fillOpacity: ring === color ? 0.25 : 1 }).bindPopup(html).addTo(layer);
    if (labels && name) m.bindTooltip(esc(name), { permanent: true, direction: 'right', offset: [6, 0], className: 'map-label' });
    return m;
  };
  for (const c of R.contacts.values()) {
    if (!(c.lat || c.lon) || !typeOk(c.type) || !matches(c, q)) continue;
    seen.add(c.pubKey.slice(0, 16));
    dot(c.lat, c.lon, TYPE_COL[c.type] || '#A9B8B0', (c.flags & 1) ? '#F5C542' : '#0E1512', `<b>${esc(c.name)}</b><br>${nodeCode(c.pubKey, bytes())} · ${ADV_TYPE[c.type] || 'węzeł'} · zapisany`, 7, c.type === 2 || c.type === 3 ? c.name : '');
  }
  for (const h of R.heardAdv.values()) {
    if (!(h.lat || h.lon) || !typeOk(h.type) || !matches(h, q)) continue;
    seen.add(h.pubKey.slice(0, 16));
    dot(h.lat, h.lon, TYPE_COL[h.type] || '#A9B8B0', TYPE_COL[h.type] || '#A9B8B0', `<b>${esc(h.name || 'bez nazwy')}</b><br>${nodeCode(h.pubKey, bytes())} · usłyszany ${ago(h.ts)}`, 6, h.type === 2 || h.type === 3 ? h.name : '');
  }
  if (srvNodes && (filter === 'all' || filter === '2')) {
    for (const r of srvNodes) {
      if (seen.has(r.id) || (q && !(r.name || '').toLowerCase().includes(q) && !r.id.startsWith(q))) continue;
      dot(r.lat, r.lon, '#5A6A62', '#0E1512', `<b>${esc(r.name || r.id)}</b><br>${r.id.slice(0, 4).toUpperCase()} · repeater z bazy MeshCore Południe${r.city ? ' · ' + esc(r.city) : ''}`, 5, r.name || r.id.slice(0, 4).toUpperCase());
    }
  }
  if (R.self && R.self.hasPos) L.circleMarker([R.self.lat, R.self.lon], { radius: 8, color: '#F0F3F1', weight: 3, fillColor: '#FF9F43', fillOpacity: 1 }).bindPopup('Ty').addTo(layer);
}
radio.on('change', () => { if (current() === 'wezly' && view === 'map') { clearTimeout(mt); mt = setTimeout(renderMap, 1500); } });
let mt = 0;

/* ---------- Ustawienia → Węzły i auto-dodawanie ---------- */
const AA_TYPES = [[1, 'Companiony'], [2, 'Repeatery'], [3, 'Roomy'], [4, 'Czujniki']];
let aaMode = null;
export function aaSummary() {
  const a = R.autoadd;
  if (!a || a.manual == null) return '';
  return a.manual === 0 ? 'automatycznie' : (a.config & 0x1e) ? 'wybrane typy' : 'ręcznie';
}
export function renderUstWezly() {
  const a = R.autoadd || {};
  if (!R.connected || a.manual == null) { $('aaCard').innerHTML = '<p class="empty">Połącz radio, żeby zmienić automatyczne dodawanie węzłów.</p>'; }
  else {
    if (!aaMode) aaMode = a.manual === 0 ? 'all' : (a.config & 0x1e) ? 'types' : 'manual';
    const types = AA_TYPES.map(([t, l]) => `<label class="opt"><input type="checkbox" data-aat="${t}" ${(a.config >> t) & 1 ? 'checked' : ''}> ${l}</label>`).join('');
    $('aaCard').innerHTML = `<div class="seg2" style="grid-template-columns:1fr 1fr 1fr" id="aaMode">${[['all', 'Wszystkie'], ['types', 'Wybrane'], ['manual', 'Ręcznie']].map(([k, l]) => `<button data-aam="${k}" class="${aaMode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="muted small" style="margin-top:10px">${aaMode === 'all' ? 'Radio zapisuje każdy usłyszany węzeł.' : aaMode === 'types' ? 'Radio zapisuje tylko zaznaczone typy. Pozostałe trafiają do „Usłyszane”.' : 'Radio nic nie zapisuje samo. Nowe węzły są w „Usłyszane” — dodajesz je ręcznie.'}</p>
      ${aaMode === 'types' ? `<div class="aa-types">${types}</div>` : ''}
      <label class="opt"><input type="checkbox" id="aaOver" ${a.config & 1 ? 'checked' : ''}> Nadpisuj najstarsze (gdy pamięć radia jest pełna, poza ulubionymi)</label>
      <button class="btn primary" id="aaApply" style="width:100%;margin-top:6px">Zastosuj w radiu</button>`;
  }
  const pr = store.get('prune', { on: false, days: 30 });
  $('pruneRows').innerHTML = `<div class="r"><span class="k">Usuwaj automatycznie<small>węzły bez advertu dłużej niż wybrany czas (bez ulubionych)</small></span><button class="switch" role="switch" aria-label="Usuwaj automatycznie" aria-checked="${pr.on}" id="pruneOn"></button></div>
    <div class="r"><span class="k">Po czasie</span><select id="pruneDays" aria-label="Po czasie">${[7, 14, 30, 60, 90].map((d) => `<option value="${d}" ${pr.days === d ? 'selected' : ''}>${d} dni</option>`).join('')}</select></div>`;
}
$('aaCard').addEventListener('click', async (e) => {
  const m = e.target.closest('[data-aam]');
  if (m) { aaMode = m.dataset.aam; renderUstWezly(); return; }
  if (e.target.id !== 'aaApply') return;
  const types = [...document.querySelectorAll('[data-aat]:checked')].map((x) => +x.dataset.aat);
  try { await setAutoAdd({ mode: aaMode, types, overwrite: $('aaOver').checked }); toast('Zapisano w radiu'); renderUstWezly(); }
  catch (err) { toast(err.message); }
});
$('pruneRows').addEventListener('click', async (e) => {
  if (e.target.id !== 'pruneOn') return;
  const pr = store.get('prune', { on: false, days: 30 }); pr.on = !pr.on; store.set('prune', pr); renderUstWezly();
  if (pr.on) { const n = await autoPrune(); if (n) toast(`Usunięto ${n} starych węzłów`); }
});
$('pruneRows').addEventListener('change', (e) => { if (e.target.id === 'pruneDays') { const pr = store.get('prune', { on: false, days: 30 }); pr.days = +e.target.value; store.set('prune', pr); } });
$('delNonFav').addEventListener('click', async () => {
  if (!R.connected) return toast('Najpierw połącz radio');
  if (!confirm('Usunąć z radia wszystkie węzły poza ulubionymi? Razem z nimi znikną wiadomości od tych węzłów w radiu.')) return;
  toast(`Usunięto ${await removeMany((c) => !(c.flags & 1))} węzłów`);
});
$('delAll').addEventListener('click', async () => {
  if (!R.connected) return toast('Najpierw połącz radio');
  if (!confirm('Usunąć z radia WSZYSTKIE węzły, także ulubione?')) return;
  toast(`Usunięto ${await removeMany(() => true)} węzłów`);
});
