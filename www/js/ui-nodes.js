/* MeshSpeed — Węzły: zapisane w radiu / usłyszane z advertów, ulubione, mapa węzłów; ustawienia auto-dodawania. */
import { radio, R, setFavourite, addHeard, removeMany, setAutoAdd, autoPrune, forgetLastAdvert, removeContact, getAdvertPath, discoverPath, savePath } from './radio.js';
import { sess, telemetry, rpt } from './repeater.js';
import { shareContact } from './ui-setup.js';
import { addLocate } from './maploc.js';
import { ADV_TYPE, nodeCode } from './protocol.js';
import { API, M, loadConfig, myPos } from './mapper.js';
import { $, esc, nf, ago, plural, store, darkTiles, irow, fmtDist } from './util.js';
import { distM } from './mapdata.js';
import { namesMode, setNamesMode } from './maplabels.js';

let toast = alert, current = () => '';
export function initNodesUi(o) { ({ toast, current } = o); }

const bytes = () => (R.dev && R.dev.pathBytes) || 2;
const TYPE_COL = { 1: '#6CB6FF', 2: '#6FD3A4', 3: '#C9A2FF', 4: '#F2C27A' };
const FILTERS = [['all', 'Wszystkie'], ['1', 'Klient'], ['2', 'Repeatery'], ['3', 'Roomy']];
let tab = 'saved', filter = 'all', view = 'list';
const layersOn = () => store.get('nodeLayers', { saved: true, heard: true, base: true });

$('nodeChips').innerHTML = FILTERS.map(([k, l]) => `<button data-nf="${k}">${l}</button>`).join('');
$('nodeChips').addEventListener('click', (e) => { const b = e.target.closest('[data-nf]'); if (b) { filter = b.dataset.nf; renderWezly(); } });
$('nodeTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; renderWezly(); } });
$('nodeView').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { view = b.dataset.v; renderWezly(); } });
$('nodeSearch').addEventListener('input', () => renderWezly());

const pathTxt = (c) => (c.outPathLen < 0 ? 'flood' : (c.outPathLen & 63) === 0 ? 'bezpośrednio' : `${c.outPathLen & 63} ${plural(c.outPathLen & 63, 'hop', 'hopy', 'hopów')}`);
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
  $('nodeTabs').hidden = view === 'map'; $('mapLayers').hidden = true;
  if (view !== 'map') hideCard();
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
  $('ctSub').textContent = [ADV_TYPE[c.type] || 'węzeł', nodeCode(c.pubKey, bytes()), c.lastAdvert ? 'advert ' + ago(c.lastAdvert * 1000) : 'advert zapomniany', pathTxt(c)].join(' · ');
  ctPath = null;
  renderCtTel(pk);
  const fav = (c.flags & 1) === 1, code = nodeCode(c.pubKey, bytes());
  $('ctMain').innerHTML = c.type === 2 ? `<button class="btn primary" data-tr="${code}">Trace</button><button class="btn primary" data-rp="${c.pubKey}">Zarządzaj</button>`
    : c.type === 3 ? `<button class="btn primary" data-dm="${c.pubKey}">Wejdź</button><button class="btn primary" data-rp="${c.pubKey}">Zarządzaj</button>`
      : c.type === 1 || !c.type ? `<button class="btn primary" data-dm="${c.pubKey}">Napisz</button>` : '';
  $('ctActs').innerHTML = irow('data-ct="fav"', 'star', fav ? 'Usuń z ulubionych' : 'Dodaj do ulubionych')
    + irow('data-ct="route"', 'route', 'Znajdź trasę')
    + irow('data-ct="tel"', 'therm', 'Telemetria', 'odśwież z sieci')
    + irow('data-ct="share"', 'qr', 'Udostępnij kontakt (kod QR)')
    + irow('data-ct="advmap" id="ctAdvMap" hidden', 'map', 'Trasa advertu na mapie')
    + irow(`data-ct="forget"${c.lastAdvert ? '' : ' disabled'}`, 'forget', 'Zapomnij ostatni advert')
    + irow('data-ct="del"', 'trash', 'Usuń z kontaktów radia', '', 'danger');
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
export function routeTo(pk) { ctKey = pk; return findRoute(pk); }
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
  $('ctAdvMap').hidden = !(p && p.codes.length);
  if (p && p.codes.length) $('ctAdvMap').querySelector('.rt').innerHTML = `Trasa advertu na mapie<small>${esc(txt)}${p.ts ? ' · ' + ago(p.ts * 1000) : ''}</small>`;
}
$('ctActs').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-ct]'), c = R.contacts.get(ctKey);
  if (!b || !c) return;
  if (!R.connected) return toast('Najpierw połącz radio');
  try {
    if (b.dataset.ct === 'share') return shareContact(c);
    if (b.dataset.ct === 'fav') { await setFavourite(ctKey, !(c.flags & 1)); toast(c.flags & 1 ? 'Dodano do ulubionych' : 'Usunięto z ulubionych'); openContact(ctKey); renderWezly(); return; }
    if (b.dataset.ct === 'route') return findRoute(ctKey);
    if (b.dataset.ct === 'tel') { const lab = b.querySelector('small'); b.disabled = true; lab.textContent = 'pytam kontakt (do 30 s)…'; try { await telemetry(ctKey); toast('Telemetria odświeżona'); } catch (err) { toast(String(err.message).replace('repeater', 'kontakt')); } if (!$('sheetContact').hidden) { renderCtTel(ctKey); b.disabled = false; lab.textContent = 'odśwież z sieci'; } return; }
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
const LAY_ICO = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4"/></svg>';
const groupOn = () => store.get('nodeGroup', true);
let card = null, sel = null, selRing = null;
function hideCard() { if (card) card.hidden = true; sel = null; if (selRing) { selRing.remove(); selRing = null; } }
function cardHtml(it) {
  const me = myPos(), d = me ? ` · ${fmtDist(distM([me.lat, me.lon], [it.lat, it.lon]))}` : '';
  if (it.kind === 'saved') {
    const c = it.c, code = nodeCode(c.pubKey, bytes()), fav = (c.flags & 1) === 1;
    const main = c.type === 2 ? `<button class="btn primary" data-tr="${code}">Trace</button><button class="btn" data-rp="${c.pubKey}">Zarządzaj</button>`
      : c.type === 3 ? `<button class="btn primary" data-dm="${c.pubKey}">Wejdź</button><button class="btn" data-rp="${c.pubKey}">Zarządzaj</button>`
        : `<button class="btn primary" data-dm="${c.pubKey}">Napisz</button>`;
    return `<div class="nm-h"><span><b>${esc(c.name || 'bez nazwy')}</b><small>${esc(ADV_TYPE[c.type] || 'węzeł')} · ${code} · ${pathTxt(c)}${d}</small></span>${fav ? `<span class="nm-star">${STAR_SVG.replace(/14/g, '20')}</span>` : ''}</div>
      <div class="nm-b">${main}<button class="n-more" data-cm="${c.pubKey}" aria-label="Opcje węzła">⋯</button></div>`;
  }
  if (it.kind === 'heard') {
    const h = it.h, full = h.pubKey.length === 64;
    return `<div class="nm-h"><span><b>${esc(heardName(h) || 'bez nazwy')}</b><small>${esc(ADV_TYPE[h.type] || 'węzeł')} · ${nodeCode(h.pubKey, bytes())} · ${h.src === 'discovery' ? 'discovery' : 'advert'} ${ago(h.ts)}${d}</small></span></div>
      ${full ? `<div class="nm-b"><button class="btn primary" data-nmadd="${h.pubKey}">Dodaj do kontaktów</button></div>` : ''}`;
  }
  const r = it.r, code = r.id.slice(0, bytes() * 2).toUpperCase();
  return `<div class="nm-h"><span><b>${esc(r.name || code)}</b><small>repeater · ${code} · baza MeshCore Płd.${r.city ? ' · ' + esc(r.city) : ''}${d}</small></span></div>
    <div class="nm-b"><button class="btn primary" data-tr="${code}">Trace</button></div>`;
}
function showCard(it) {
  sel = it.id;
  card.innerHTML = cardHtml(it); card.hidden = false;
  if (selRing) selRing.remove();
  selRing = L.circleMarker([it.lat, it.lon], { radius: 14, color: '#FF9F43', weight: 2, fill: false, interactive: false }).addTo(map);
}
let grp = [];
const itName = (it) => (it.kind === 'saved' ? it.c.name : it.kind === 'heard' ? heardName(it.h) : it.r.name || it.r.id.slice(0, 4).toUpperCase()) || 'bez nazwy';
function showGroup(g) {
  grp = g; sel = null;
  card.innerHTML = `<div class="nm-h"><span><b>${g.length} ${plural(g.length, 'węzeł', 'węzły', 'węzłów')} w tym miejscu</b></span></div><div class="card rows nm-list">${g.map((it, i) => `<button class="r" data-nmi="${i}"><span class="k">${esc(itName(it))}<small>${esc(ADV_TYPE[it.kind === 'saved' ? it.c.type : it.kind === 'heard' ? it.h.type : 2] || 'węzeł')}${it.kind === 'heard' ? ' · usłyszany' : it.kind === 'base' ? ' · baza' : ''}</small></span><span class="chev" aria-hidden="true">›</span></button>`).join('')}</div>`;
  card.hidden = false;
}
function renderMap() {
  if (!window.L) return;
  if (!map) {
    map = L.map('nodeMap', { zoomControl: false }); if (window.__MS_MOCK_BLE) window.__nodesMap = map;
    addLocate(L, map, toast);
    const Lay = L.Control.extend({ options: { position: 'bottomright' }, onAdd() {
      const b = L.DomUtil.create('button', 'map-ico lay'); b.type = 'button'; b.id = 'nmLayers'; b.innerHTML = LAY_ICO; b.setAttribute('aria-label', 'Warstwy');
      L.DomEvent.disableClickPropagation(b); b.addEventListener('click', openLayers); return b;
    } });
    new Lay().addTo(map);
    darkTiles(L).addTo(map);
    layer = L.layerGroup().addTo(map);
    card = L.DomUtil.create('div', 'nm-card', map.getContainer()); card.id = 'nmCard'; card.hidden = true;
    L.DomEvent.disableClickPropagation(card); L.DomEvent.disableScrollPropagation(card);
    card.addEventListener('click', async (e) => {
      const gi = e.target.closest('[data-nmi]');
      if (gi) { const it = grp[+gi.dataset.nmi]; if (it) showCard(it); return; }
      const a = e.target.closest('[data-nmadd]');
      if (a) { try { await addHeard(a.dataset.nmadd); toast('Dodano do kontaktów radia'); hideCard(); renderMap(); } catch (err) { toast(err.message); } }
    });
    map.on('click', hideCard);
    const me0 = myPos(); map.setView(me0 ? [me0.lat, me0.lon] : [49.8, 19.0], 10);
    let lastZ = map.getZoom();
    map.on('zoomend', () => { const z = map.getZoom(); if (groupOn() || (z >= 10) !== (lastZ >= 10) || (z >= 13) !== (lastZ >= 13)) renderMap(); lastZ = z; });
  }
  loadServerNodes(); loadConfig();
  setTimeout(() => map.invalidateSize(), 50);
  layer.clearLayers(); mapKey = dataKey();
  const q = $('nodeSearch').value.trim().toLowerCase(), seen = new Set();
  const z = map.getZoom();
  const labels = z >= 10; // nazwy repeaterów i roomów od przybliżenia 10
  const near = z >= 13; // nazwy companionów, czujników i węzłów z bazy od przybliżenia 13
  const lo = layersOn(), items = [];
  // kolejność = pierwszeństwo nazw: ulubione, repeatery i roomy z kontaktów, pozostałe kontakty, usłyszane, baza
  const cs = [...R.contacts.values()].filter((c) => lo.saved && (c.lat || c.lon) && typeOk(c.type) && matches(c, q));
  const rank = (c) => ((c.flags & 1) ? 0 : c.type === 2 || c.type === 3 ? 1 : 2);
  cs.sort((a, b) => rank(a) - rank(b));
  for (const c of cs) {
    seen.add(c.pubKey.slice(0, 16));
    items.push({ kind: 'saved', id: c.pubKey, c, lat: c.lat, lon: c.lon, name: c.type === 2 || c.type === 3 || near ? c.name : '' });
  }
  for (const h of R.heardAdv.values()) {
    const pos = heardPos(h), nm = heardName(h);
    if (!lo.heard || !pos || !typeOk(h.type) || !(matches(h, q) || (nm || '').toLowerCase().includes(q))) continue;
    seen.add(h.pubKey.slice(0, 16));
    items.push({ kind: 'heard', id: h.pubKey, h, lat: pos.lat, lon: pos.lon, name: nm && (h.type === 2 || h.type === 3 || near) ? nm : '' });
  }
  if (lo.base && srvNodes && (filter === 'all' || filter === '2')) {
    for (const r of srvNodes) {
      if (seen.has(r.id) || (q && !(r.name || '').toLowerCase().includes(q) && !r.id.startsWith(q))) continue;
      items.push({ kind: 'base', id: r.id, r, lat: r.lat, lon: r.lon, name: near ? r.name || r.id.slice(0, 4).toUpperCase() : '' });
    }
  }
  // grupowanie: punkty bliżej niż 30 px na ekranie łączą się w kółko z liczbą (dotknięcie przybliża)
  let groups = items.map((it) => [it]);
  if (groupOn() && z < 15) {
    groups = [];
    const pt = (it) => map.project([it.lat, it.lon], z);
    for (const it of items) {
      const p = pt(it);
      const g = groups.find((x) => x.p.distanceTo(p) < 30);
      if (g) g.push(it); else { const n = [it]; n.p = p; groups.push(n); }
    }
  }
  const singles = [];
  for (const g of groups) {
    if (g.length === 1) { singles.push(g[0]); continue; }
    const lat = g.reduce((a, x) => a + x.lat, 0) / g.length, lon = g.reduce((a, x) => a + x.lon, 0) / g.length;
    L.marker([lat, lon], { icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="ms-cl">${g.length}</div>` }), keyboard: false })
      .on('click', (e) => {
        L.DomEvent.stop(e); hideCard();
        const bb = L.latLngBounds(g.map((x) => [x.lat, x.lon]));
        if (map.getZoom() >= 14 || bb.getNorthWest().distanceTo(bb.getSouthEast()) < 80) return showGroup(g); // w jednym miejscu — lista
        map.fitBounds(bb, { padding: [70, 70], maxZoom: 16 });
      })
      .addTo(layer);
  }
  for (const it of singles) {
    let m;
    if (it.kind === 'heard') m = L.circleMarker([it.lat, it.lon], { radius: 8, color: '#FF9F43', weight: 2, dashArray: '3 3', fillColor: TYPE_COL[it.h.type] || '#A9B8B0', fillOpacity: 0.55 });
    else if (it.kind === 'base') m = L.circleMarker([it.lat, it.lon], { radius: 5, color: '#0E1512', weight: 2, fillColor: '#5A6A62', fillOpacity: 1 });
    else m = L.circleMarker([it.lat, it.lon], { radius: 7, color: (it.c.flags & 1) ? '#F5C542' : '#0E1512', weight: 2, fillColor: TYPE_COL[it.c.type] || '#A9B8B0', fillOpacity: 1 });
    m.on('click', (e) => { L.DomEvent.stop(e); showCard(it); }).addTo(layer);
    if (labels && it.name) m.bindTooltip(esc(it.name), { permanent: true, direction: 'right', offset: [it.kind === 'heard' ? 9 : 7, 0], className: 'map-label' });
  }
  if (sel) { const it = items.find((x) => x.id === sel); if (it) showCard(it); else hideCard(); }
  const me = myPos();
  if (me) L.circleMarker([me.lat, me.lon], { radius: 8, color: '#F0F3F1', weight: 3, fillColor: '#6CB6FF', fillOpacity: 1 }).bindPopup(me.src === 'phone' ? 'Ty (GPS telefonu)' : 'Ty (pozycja radia)').addTo(layer);
}
/* arkusz „Warstwy”: kontakty / usłyszane / baza, nazwy na mapie, grupowanie */
function renderLayers() {
  const lo = layersOn(), sw = (id, t, on) => `<div class="r"><span class="k">${t}</span><button class="switch" role="switch" aria-label="${t}" aria-checked="${on}" data-mly="${id}"></button></div>`;
  $('mlRows').innerHTML = sw('saved', 'Kontakty radia', !!lo.saved) + sw('heard', 'Usłyszane', !!lo.heard) + sw('base', 'Baza MeshCore Płd.', !!lo.base);
  $('mlGroup').innerHTML = sw('group', 'Grupuj gęste miejsca', groupOn());
  const nm = namesMode();
  for (const b of $('mlNames').children) b.classList.toggle('on', b.dataset.mn === nm);
}
function openLayers() { renderLayers(); sheets.open('sheetMapLayers'); }
$('sheetMapLayers').addEventListener('click', (e) => {
  const t = e.target.closest('[data-mly]'), n = e.target.closest('[data-mn]');
  if (t) {
    const k = t.dataset.mly;
    if (k === 'group') store.set('nodeGroup', !groupOn());
    else { const lo = layersOn(); lo[k] = !lo[k]; store.set('nodeLayers', lo); }
  } else if (n) setNamesMode(n.dataset.mn);
  else return;
  renderLayers(); if (map) renderMap();
});
let mapKey = '';
const dataKey = () => { const me = myPos(); return `${R.contacts.size}|${R.heardAdv.size}|${srvNodes ? srvNodes.length : 0}|${me ? me.lat.toFixed(4) + ',' + me.lon.toFixed(4) : ''}`; };
radio.on('change', () => { if (current() === 'wezly' && view === 'map') { clearTimeout(mt); mt = setTimeout(() => { if (dataKey() !== mapKey) renderMap(); }, 1500); } });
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
