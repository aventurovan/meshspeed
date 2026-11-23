/* MeshSpeed — Węzły: zapisane w radiu / usłyszane z advertów, ulubione, mapa węzłów; ustawienia auto-dodawania. */
import { radio, R, setFavourite, addHeard, removeMany, setAutoAdd, autoPrune, forgetLastAdvert, removeContact, getAdvertPath, discoverPath, savePath } from './radio.js';
import { sess, telemetry, rpt } from './repeater.js';
import { shareContact } from './ui-setup.js';
import { addLocate } from './maploc.js';
import { ADV_TYPE, nodeCode } from './protocol.js';
import { API, M, loadConfig, myPos } from './mapper.js';
import { $, esc, nf, ago, plural, store, darkTiles } from './util.js';

let toast = alert, current = () => '';
export function initNodesUi(o) { ({ toast, current } = o); }

const bytes = () => (R.dev && R.dev.pathBytes) || 2;
const TYPE_COL = { 1: '#6CB6FF', 2: '#6FD3A4', 3: '#C9A2FF', 4: '#F2C27A' };
const FILTERS = [['all', 'Wszystkie'], ['1', 'Kontakty'], ['2', 'Repeatery'], ['3', 'Roomy']];
let tab = 'saved', filter = 'all', view = 'list';
const layersOn = () => store.get('nodeLayers', { saved: true, heard: true, base: true });

$('nodeChips').innerHTML = FILTERS.map(([k, l]) => `<button data-nf="${k}">${l}</button>`).join('');
$('nodeChips').addEventListener('click', (e) => { const b = e.target.closest('[data-nf]'); if (b) { filter = b.dataset.nf; renderWezly(); } });
$('nodeTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; renderWezly(); } });
$('nodeView').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { view = b.dataset.v; renderWezly(); } });
$('nodeSearch').addEventListener('input', () => renderWezly());
$('mapLayers').addEventListener('click', (e) => { const b = e.target.closest('[data-ml]'); if (!b) return; const lo = layersOn(); lo[b.dataset.ml] = !lo[b.dataset.ml]; store.set('nodeLayers', lo); renderWezly(); });

const pathTxt = (c) => (c.outPathLen < 0 ? 'flood' : c.outPathLen === 0 ? 'bezpośrednio' : `${c.outPathLen & 63} ${plural(c.outPathLen & 63, 'hop', 'hopy', 'hopów')}`);
const matches = (o, q) => !q || (o.name || '').toLowerCase().includes(q) || o.pubKey.startsWith(q);
const typeOk = (t) => filter === 'all' || String(t) === filter;

const TYPE_CLS = { 1: 'tc', 2: 'tr', 3: 'tm', 4: 'ts' };
const STAR_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 4l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z"/></svg>';
/* karta węzła: pełna nazwa, etykiety (typ, kod, trasa, SNR), czas advertu; akcje pod „⋯”.
   Dotknięcie karty: repeater → ekran repeatera, kontakt i room → rozmowa. */
function savedRow(c) {
  const fav = (c.flags & 1) === 1, heard = R.heard.get(nodeCode(c.pubKey, bytes()));
  const tap = c.type === 2 ? ` data-rp="${c.pubKey}"` : c.type === 1 || c.type === 3 || !c.type ? ` data-dm="${c.pubKey}"` : '';
  return `<div class="node ncard${tap ? ' click' : ''}"${tap}>
    <div class="nc-top"><span class="n-name">${esc(c.name || 'bez nazwy')}${fav ? ` <button class="nc-fav" data-fav="${c.pubKey}" aria-label="Usuń z ulubionych">${STAR_SVG}</button>` : ''}</span><button class="n-more" data-cm="${c.pubKey}" aria-label="Opcje węzła">⋯</button></div>
    <div class="nc-tags"><span class="tag ${TYPE_CLS[c.type] || ''}">${esc(ADV_TYPE[c.type] || 'węzeł')}</span><span class="tag mono">${nodeCode(c.pubKey, bytes())}</span><span class="tag">${pathTxt(c)}</span>${heard ? `<span class="tag good">SNR ${nf(heard.snr, 1)}</span>` : ''}<span class="grow"></span><small>${c.lastAdvert ? ago(c.lastAdvert * 1000) : 'brak advertu'}</small></div></div>`;
}
const srvRep = (k) => M.reps.get(k.slice(0, 16));
const heardName = (h) => h.name || (srvRep(h.pubKey) && srvRep(h.pubKey).name) || null;
const heardPos = (h) => (h.lat || h.lon ? h : srvRep(h.pubKey) && srvRep(h.pubKey).lat != null ? srvRep(h.pubKey) : null);
function heardRow(h) {
  const how = h.hops == null ? '' : h.hops === 0 ? ' · bezpośrednio' : ` · ${h.hops} ${plural(h.hops, 'hop', 'hopy', 'hopów')}`;
  const full = h.pubKey.length === 64;
  return `<div class="node"><span class="code">${nodeCode(h.pubKey, bytes())}</span><span class="n-mid"><span class="n-name">${esc(heardName(h) || 'bez nazwy')}</span>
    <span class="n-sub">${esc(ADV_TYPE[h.type] || 'węzeł')} · ${h.src === 'discovery' ? 'odpowiedział na discovery' : 'usłyszany advert'} ${ago(h.ts)}${how}${h.snr != null ? ` · SNR ${nf(h.snr, 1)}` : ''}</span></span>
    ${full ? `<button class="n-act" data-addh="${h.pubKey}">Dodaj</button>` : '<span class="n-sub" style="flex:none;max-width:80px;text-align:right">dodasz po jego advercie</span>'}</div>`;
}

export function showNodesMap() { view = 'map'; }

export function renderWezly() {
  for (const b of $('nodeChips').children) b.classList.toggle('on', b.dataset.nf === filter);
  for (const b of $('nodeView').children) b.classList.toggle('on', b.dataset.v === view);
  const nh = R.heardAdv.size;
  $('nodeTabs').innerHTML = `<button data-t="saved" class="${tab === 'saved' ? 'on' : ''}">Zapisane (${R.contacts.size})</button><button data-t="heard" class="${tab === 'heard' ? 'on' : ''}">Usłyszane (${nh})</button>`;
  $('nodeListWrap').hidden = view !== 'list'; $('nodeMap').hidden = view !== 'map';
  $('nodeTabs').hidden = view === 'map'; $('mapLayers').hidden = view !== 'map';
  const lo = layersOn();
  $('mapLayers').innerHTML = [['saved', 'Kontakty'], ['heard', 'Usłyszane'], ['base', 'Baza MeshCore Płd.']].map(([k, l]) => `<button data-ml="${k}" class="${lo[k] ? 'on' : ''}">${l}</button>`).join('');
  if (view === 'map') return renderMap();
  const q = $('nodeSearch').value.trim().toLowerCase();
  if (tab === 'heard') {
    const list = [...R.heardAdv.values()].filter((h) => typeOk(h.type) && (matches(h, q) || (heardName(h) || '').toLowerCase().includes(q))).sort((a, b) => b.ts - a.ts);
    $('nodeList').innerHTML = list.length ? `<p class="muted small">Węzły z advertów i odpowiedzi Discovery, których nie ma w kontaktach radia. „Dodaj” zapisuje węzeł w radiu.</p>${list.slice(0, 300).map(heardRow).join('')}`
      : `<p class="empty">Brak usłyszanych węzłów spoza kontaktów. ${R.autoadd && R.autoadd.manual === 0 ? 'Radio dodaje nowe węzły automatycznie — zmienisz to w ustawieniach (ikona obok).' : ''}</p>`;
    return;
  }
  const all = [...R.contacts.values()].filter((c) => typeOk(c.type) && matches(c, q)).sort((a, b) => (b.lastAdvert || 0) - (a.lastAdvert || 0));
  if (!all.length) { $('nodeList').innerHTML = `<p class="empty">${R.contacts.size ? 'Brak węzłów pasujących do wyszukiwania.' : 'Połącz radio, żeby pobrać kontakty.'}</p>`; return; }
  const fav = all.filter((c) => c.flags & 1), rest = all.filter((c) => !(c.flags & 1));
  $('nodeList').innerHTML = (fav.length ? `<div class="sec-head"><span>Ulubione ${fav.length}</span></div>${fav.map(savedRow).join('')}<div class="sec-head"><span>Pozostałe ${rest.length}</span></div>` : '')
    + rest.slice(0, 300).map(savedRow).join('') + (rest.length > 300 ? `<p class="empty">… i ${rest.length - 300} więcej — zawęź wyszukiwanie.</p>` : '');
}

/* ---------- opcje kontaktu (⋯ na liście zapisanych): dane, „Zapomnij ostatni advert”, usunięcie ---------- */
let sheets = { open: () => {}, close: () => {}, trace: () => {} }, ctKey = '', ctPath = null;
export function initNodeSheets(o) { sheets = o; }
function openContact(pk) {
  const c = R.contacts.get(pk);
  if (!c) return;
  ctKey = pk;
  $('ctName').textContent = c.name || 'bez nazwy';
  const rows = [['Typ', ADV_TYPE[c.type] || 'węzeł'], ['Kod', nodeCode(c.pubKey, bytes())], ['Klucz', `${c.pubKey.slice(0, 8)}…${c.pubKey.slice(-8)}`],
    ['Ostatni advert', c.lastAdvert ? `${new Date(c.lastAdvert * 1000).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })} (${ago(c.lastAdvert * 1000)})` : 'brak (zapomniany)'], ['Trasa', pathTxt(c)]];
  $('ctRows').innerHTML = rows.map(([k, v]) => `<div class="r"><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`).join('');
  ctPath = null;
  renderCtTel(pk);
  const fav = (c.flags & 1) === 1;
  $('ctMain').innerHTML = c.type === 2 ? `<button class="btn primary" data-tr="${nodeCode(c.pubKey, bytes())}">Trace</button>`
    : c.type === 3 ? `<div class="grid2"><button class="btn primary" data-dm="${c.pubKey}">Wejdź</button><button class="btn" data-rp="${c.pubKey}">Zarządzaj</button></div>`
      : c.type === 1 || !c.type ? `<button class="btn primary" data-dm="${c.pubKey}">Napisz</button>` : '';
  $('ctActs').innerHTML = `<button class="row-btn" data-ct="fav">${fav ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}</button>`
    + `<button class="row-btn" data-ct="tel">Odśwież telemetrię z sieci</button><button class="row-btn" data-ct="route">Znajdź trasę</button><button class="row-btn" data-ct="share">Udostępnij kontakt (kod QR)</button><button class="row-btn" data-ct="advmap" id="ctAdvMap" hidden>Pokaż trasę advertu na mapie</button><button class="row-btn" data-ct="forget"${c.lastAdvert ? '' : ' disabled'}>Zapomnij ostatni advert</button><button class="row-btn danger" data-ct="del">Usuń z kontaktów radia</button>`;
  $('ctHint').textContent = 'Zapomnij ostatni advert: użyj, gdy pozycja, nazwa albo trasa tego kontaktu przestały się aktualizować (np. po resecie zegara w jego radiu). Radio przyjmie wtedy jego następny advert.';
  sheets.open('sheetContact');
  loadAdvertPath(pk);
}
/* telemetria kontaktu: ostatni odczyt zapisany w telefonie pokazuje się od razu (także bez radia) */
function renderCtTel(pk) {
  const s = sess(pk), el = $('ctTel');
  el.hidden = !s.telemetry;
  if (!s.telemetry) return;
  const at = new Date(s.telemetryAt);
  el.innerHTML = `<div class="row-head"><span class="label">TELEMETRIA · ZAPISANA ${at.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }).toUpperCase()}</span><span class="small muted">${s.telemetryAuto ? 'przysłana sama · ' : ''}${ago(s.telemetryAt)}</span></div>
    <div class="card rows">${s.telemetry.length ? s.telemetry.map((x) => `<div class="r"><span class="k">${esc(x.name)}${x.ch > 1 ? ` <small>kanał ${x.ch}</small>` : ''}</span><span class="v">${esc(typeof x.value === 'number' ? nf(x.value, x.value % 1 ? 2 : 0) : x.value)} ${esc(x.unit)}</span></div>`).join('') : '<p class="empty">Kontakt nie udostępnił żadnych danych.</p>'}</div>`;
}
rpt.on('autotel', (k) => { if (k === ctKey && !$('sheetContact').hidden) renderCtTel(k); });
/* „Znajdź trasę”: trasa do kontaktu i powrotna, z nazwami znanych repeaterów */
let rtRes = null;
const hopName = (code) => { const l = [...R.contacts.values()].filter((c) => c.pubKey.startsWith(code)); const r = l.filter((c) => c.type === 2); return (r[0] || l[0] || {}).name || 'nieznany repeater'; };
const routeHtml = (title, p, a, b) => `<span class="label">${title} · ${p.pl === 0xff ? 'BRAK' : p.codes.length ? `${p.codes.length} ${plural(p.codes.length, 'HOP', 'HOPY', 'HOPÓW')}` : 'BEZPOŚREDNIO'}</span>
  <div class="card hops"><div class="hop me"><i></i><span>${esc(a)}</span></div>${p.codes.map((c) => `<div class="hop"><i></i><code>${esc(c.toUpperCase())}</code><span>${esc(hopName(c))}</span></div>`).join('')}<div class="hop me"><i></i><span>${esc(b)}</span></div></div>`;
async function findRoute(pk) {
  const c = R.contacts.get(pk); if (!c) return;
  const me = `Ty (${(R.self && R.self.name) || 'moje radio'})`;
  rtRes = null;
  $('rtSub').textContent = `${c.name || 'kontakt'} · szukam (do 30 s)…`;
  $('rtBody').innerHTML = '<p class="muted small">Zapytanie idzie floodem przez całą sieć.</p>';
  $('rtActs').hidden = true;
  sheets.open('sheetRoute');
  try {
    const r = await discoverPath(pk);
    if (ctKey !== pk) return;
    rtRes = r;
    $('rtSub').textContent = `${c.name || 'kontakt'} · odpowiedź po ${nf(r.ms / 1000, 1)} s`;
    $('rtBody').innerHTML = routeHtml('TRASA DO KONTAKTU', r.out, me, c.name || 'kontakt') + routeHtml('TRASA POWROTNA', r.back, c.name || 'kontakt', me)
      + `<div class="card rows"><div class="r"><span class="k">Zapisana w radiu</span><span class="v">${esc(pathTxt(c))}</span></div></div>`;
    $('rtActs').hidden = false; $('rtMap').disabled = !r.out.codes.length; $('rtSave').disabled = r.out.pl === 0xff;
  } catch (err) {
    if (ctKey !== pk) return;
    $('rtSub').textContent = c.name || 'kontakt';
    $('rtBody').innerHTML = `<p class="banner">${esc(err.message)}</p>`;
    $('rtActs').hidden = false; $('rtMap').disabled = true; $('rtSave').disabled = true;
  }
}
$('rtActs').addEventListener('click', async (e) => {
  const b = e.target.closest('button'), c = R.contacts.get(ctKey); if (!b || !c) return;
  try {
    if (b.id === 'rtAgain') return findRoute(ctKey);
    if (b.id === 'rtMap' && rtRes) { sheets.close(); return sheets.trace(rtRes.out.codes, c.name); }
    if (b.id === 'rtSave' && rtRes) { await savePath(ctKey, rtRes.out); toast('Trasa zapisana w radiu'); sheets.close(); renderWezly(); }
  } catch (err) { toast(err.message); }
});
/* trasa ostatniego advertu: radio pamięta ją tylko dla ostatnio słyszanych węzłów */
async function loadAdvertPath(pk) {
  if (!R.connected) return;
  let p = null;
  try { p = await getAdvertPath(pk); } catch { p = null; }
  if (ctKey !== pk || $('sheetContact').hidden) return;
  ctPath = p;
  const txt = !p ? 'radio jej nie pamięta' : !p.codes.length ? 'bezpośrednio (0 hopów)' : p.codes.map((x) => x.toUpperCase()).join(' → ');
  $('ctRows').insertAdjacentHTML('beforeend', `<div class="r"><span class="k">Trasa advertu${p && p.ts ? `<small>${ago(p.ts * 1000)}</small>` : ''}</span><span class="v">${esc(txt)}</span></div>`);
  $('ctAdvMap').hidden = !(p && p.codes.length);
}
$('ctActs').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-ct]'), c = R.contacts.get(ctKey);
  if (!b || !c) return;
  if (!R.connected) return toast('Najpierw połącz radio');
  try {
    if (b.dataset.ct === 'share') return shareContact(c);
    if (b.dataset.ct === 'fav') { await setFavourite(ctKey, !(c.flags & 1)); toast(c.flags & 1 ? 'Dodano do ulubionych' : 'Usunięto z ulubionych'); openContact(ctKey); renderWezly(); return; }
    if (b.dataset.ct === 'route') return findRoute(ctKey);
    if (b.dataset.ct === 'tel') { b.disabled = true; b.textContent = 'Pytam kontakt (do 30 s)…'; try { await telemetry(ctKey); toast('Telemetria odświeżona'); } catch (err) { toast(String(err.message).replace('repeater', 'kontakt')); } if (!$('sheetContact').hidden) { renderCtTel(ctKey); b.disabled = false; b.textContent = 'Odśwież telemetrię z sieci'; } return; }
    if (b.dataset.ct === 'advmap') { if (ctPath && ctPath.codes.length) { sheets.close(); sheets.trace(ctPath.codes, c.name); } return; }
    if (b.dataset.ct === 'forget') { await forgetLastAdvert(ctKey); toast('Zapomniano ostatni advert — radio przyjmie następny'); openContact(ctKey); }
    if (b.dataset.ct === 'del') { if (!confirm(`Usunąć „${c.name}” z kontaktów radia?`)) return; await removeContact(ctKey); sheets.close(); toast('Usunięto z kontaktów radia'); }
    renderWezly();
  } catch (err) { toast(err.message); }
});

document.addEventListener('click', async (e) => {
  const cm = e.target.closest('[data-cm]');
  if (cm) { e.stopPropagation(); openContact(cm.dataset.cm); return; }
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
    map = L.map('nodeMap', { zoomControl: false }); if (window.__MS_MOCK_BLE) window.__nodesMap = map;
    addLocate(L, map, toast);
    darkTiles(L).addTo(map);
    layer = L.layerGroup().addTo(map);
    const me0 = myPos(); map.setView(me0 ? [me0.lat, me0.lon] : [49.8, 19.0], 10);
    let lastZ = map.getZoom();
    map.on('zoomend', () => { const z = map.getZoom(); if ((z >= 10) !== (lastZ >= 10) || (z >= 13) !== (lastZ >= 13)) renderMap(); lastZ = z; });
  }
  loadServerNodes(); loadConfig();
  setTimeout(() => map.invalidateSize(), 50);
  layer.clearLayers();
  const q = $('nodeSearch').value.trim().toLowerCase(), seen = new Set();
  const labels = map.getZoom() >= 10; // nazwy repeaterów i roomów przy punktach od przybliżenia 10
  const near = map.getZoom() >= 13; // nazwy companionów i czujników od przybliżenia 13
  const dot = (lat, lon, color, ring, html, r = 6, name = '') => {
    if (!labels) name = '';
    const m = L.circleMarker([lat, lon], { radius: r, color: ring, weight: 2, fillColor: color, fillOpacity: ring === color ? 0.25 : 1 }).bindPopup(html).addTo(layer);
    if (labels && name) m.bindTooltip(esc(name), { permanent: true, direction: 'right', offset: [6, 0], className: 'map-label' });
    return m;
  };
  const lo = layersOn();
  for (const c of R.contacts.values()) {
    if (!lo.saved || !(c.lat || c.lon) || !typeOk(c.type) || !matches(c, q)) continue;
    seen.add(c.pubKey.slice(0, 16));
    dot(c.lat, c.lon, TYPE_COL[c.type] || '#A9B8B0', (c.flags & 1) ? '#F5C542' : '#0E1512', `<b>${esc(c.name)}</b><br>${nodeCode(c.pubKey, bytes())} · ${ADV_TYPE[c.type] || 'węzeł'} · zapisany`, 7, c.type === 2 || c.type === 3 || near ? c.name : '');
  }
  for (const h of R.heardAdv.values()) {
    const pos = heardPos(h), nm = heardName(h);
    if (!lo.heard || !pos || !typeOk(h.type) || !(matches(h, q) || (nm || '').toLowerCase().includes(q))) continue;
    seen.add(h.pubKey.slice(0, 16));
    // usłyszane: pomarańczowa przerywana otoczka
    const m = L.circleMarker([pos.lat, pos.lon], { radius: 8, color: '#FF9F43', weight: 2, dashArray: '3 3', fillColor: TYPE_COL[h.type] || '#A9B8B0', fillOpacity: 0.55 })
      .bindPopup(`<b>${esc(nm || 'bez nazwy')}</b><br>${nodeCode(h.pubKey, bytes())} · ${h.src === 'discovery' ? 'discovery' : 'advert'} ${ago(h.ts)} · nie ma w kontaktach`).addTo(layer);
    if (nm && ((labels && (h.type === 2 || h.type === 3)) || near)) m.bindTooltip(esc(nm), { permanent: true, direction: 'right', offset: [8, 0], className: 'map-label' });
  }
  if (lo.base && srvNodes && (filter === 'all' || filter === '2')) {
    for (const r of srvNodes) {
      if (seen.has(r.id) || (q && !(r.name || '').toLowerCase().includes(q) && !r.id.startsWith(q))) continue;
      dot(r.lat, r.lon, '#5A6A62', '#0E1512', `<b>${esc(r.name || r.id)}</b><br>${r.id.slice(0, 4).toUpperCase()} · repeater z bazy MeshCore Południe${r.city ? ' · ' + esc(r.city) : ''}`, 5, r.name || r.id.slice(0, 4).toUpperCase());
    }
  }
  const me = myPos();
  if (me) L.circleMarker([me.lat, me.lon], { radius: 8, color: '#F0F3F1', weight: 3, fillColor: '#6CB6FF', fillOpacity: 1 }).bindPopup(me.src === 'phone' ? 'Ty (GPS telefonu)' : 'Ty (pozycja radia)').addTo(layer);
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
    <div class="r"><span class="k">Po czasie</span><select id="pruneDays" aria-label="Po czasie">${[7, 14, 30, 60, 90, 120, 180, 365].map((d) => `<option value="${d}" ${pr.days === d ? 'selected' : ''}>${d} dni</option>`).join('')}</select></div>`;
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
