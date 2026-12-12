/* MeshSpeed — ekrany Narzędzia, Discovery, Trace i Widmo (etap 2). */
import { ble } from './ble.js';
import { radio, R, pollRadioStats, packetsPerMin, airtimePct, nearCount, addHeard } from './radio.js';
import { openRepeater } from './ui-repeater.js';
import { ADV_TYPE, nodeCode } from './protocol.js';
import { tools, D, T, discover, trace, discoveryLive, roundTrip } from './tools.js';
import { $, esc, nf, ago, plural, battPct, distBearing, fmtDist, store, darkTiles } from './util.js';
import { M, myPos, loadConfig } from './mapper.js';
import { addLocate } from './maploc.js';
import { usbAvailable } from './usbserial.js';

let go = () => {}, toast = alert, openAdvert = () => {}, current = () => '';
export function initToolsUi(o) { ({ go, toast, openAdvert, current } = o); }

/* typy pakietów: skrót i kolor */
export const PT = {
  0: ['REQ', '#A9B8B0'], 1: ['RSP', '#A9B8B0'], 2: ['MSG', '#6CB6FF'], 3: ['ACK', '#8FA59A'], 4: ['ADV', '#FF9F43'], 5: ['GRP', '#6FD3A4'],
  6: ['DAT', '#6FD3A4'], 7: ['ANON', '#A9B8B0'], 8: ['PTH', '#C9A2FF'], 9: ['TRC', '#C9A2FF'], 11: ['CTL', '#F2C27A'],
};
const pt = (t) => PT[t] || ['?' + t, '#A9B8B0'];
const tms = (ts) => new Date(ts).toLocaleTimeString('pl-PL');
const snrCol = (s) => (s >= 5 ? 'var(--good)' : s >= 0 ? 'var(--mid)' : 'var(--bad)');
const minus = (v) => String(v).replace('-', '−');

function rxRows(n) {
  const list = R.rxLog.slice(-n).reverse();
  if (!list.length) return `<p class="empty">${R.connected ? 'Czekam na pakiety…' : 'Połącz radio, żeby zobaczyć ruch.'}</p>`;
  return list.map((p) => {
    const [name, col] = pt(p.type);
    const path = p.hops ? p.path.map((x) => x.toUpperCase()).join('→') : 'bezp.';
    return `<div class="rxrow"><span class="t">${tms(p.ts)}</span><span style="color:${col}">${name}</span><span class="p">${esc(path)}</span><span class="s" style="color:${snrCol(p.snr)}">${nf(p.snr, 1)} dB</span></div>`;
  }).join('');
}

/* czas nadawania jednego pakietu LoRa (ms) — wzór Semtech */
function airtimeMs(sf, bwHz, cr, len = 60) {
  if (!sf || !bwHz) return null;
  const ts = (2 ** sf) / bwHz * 1000, de = ts > 16 ? 1 : 0, crx = cr >= 5 ? cr - 4 : cr;
  const n = 8 + Math.max(Math.ceil((8 * len - 4 * sf + 28 + 16) / (4 * (sf - 2 * de))) * (crx + 4), 0);
  return (16 + 4.25) * ts + n * ts; // preambuła 16 symboli + dane
}

/* ---------- Narzędzia ---------- */
const TI = {
  discovery: ['M5 12a7 7 0 0 1 14 0M8 12a4 4 0 0 1 8 0M12 12v8', 'o'], trace: ['M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h5a3 3 0 0 0 3-3v-5', 'o'],
  widmo: ['M4 18V8M10 18V5M16 18v-7M21 18H3', 'b'], obserwator: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'b'],
  advert: ['M4 10v4h3l5 4V6L7 10zM16 9a4 4 0 0 1 0 6', 'y'], repeatery: ['M12 4v16M8 7a5 5 0 0 0 0 8M16 7a5 5 0 0 1 0 8', 'p'], zrzut: ['M12 4v10M8 10l4 4 4-4M5 19h14', 'p'], konsola: ['M5 8l4 4-4 4M12 16h7', 'p'], kopia: ['M6 4h9l3 3v13H6zM9 4v5h6M9 15h6', 'p'],
  cotu: ['M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11zM12 7.5v3.5M12 14h.01', 'g'], nowyrpt: ['M12 4v17M8 21h8M8 6.5a5 5 0 0 0 0 7M16 6.5a5 5 0 0 1 0 7M5 4a9 9 0 0 0 0 12M19 4a9 9 0 0 1 0 12', 'g'],
  fwusb: ['M12 3v13M9 6l3-3 3 3M8 9v3l4 2M16 7v4l-4 2M12 16.5a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z', 'b'], otafix: ['M7 7l10 10-5 4V3l5 4L7 17', 'b'],
  los: ['M3 18l6-9 4 5 3-4 5 8zM17 6h.01', 'g'], zasieg: ['M12 21s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'g'],
};
const GROUPS = [
  ['SIEĆ NA ŻYWO', [['discovery', 'Discovery', 'Kto słyszy mnie bezpośrednio'], ['trace', 'Trace', 'SNR na każdym hopie'], ['widmo', 'Widmo', 'Szum, ruch, zajętość eteru'], ['obserwator', 'Obserwator', 'Pakiety na żywo na mapie']]],
  ['MOJE URZĄDZENIA', [['advert', 'Advert', 'Ogłoś swój węzeł'], ['repeatery', 'Moje repeatery', 'Status, telemetria, sąsiedzi, CLI'], ['zrzut', 'Zrzut z trackera', 'Dane z firmware SF6 Mapper do bazy'], ['konsola', 'Konsola radia', 'Polecenia tekstowe do połączonego radia'], ['kopia', 'Kopia konfiguracji', 'Zapis i odczyt kanałów, kontaktów, ustawień']]],
  ['ZASIĘG I TEREN', [['los', 'LOS do repeatera', 'Profil terenu z każdego punktu na mapie'], ['zasieg', 'Zasięg LOS', 'Łączny zasięg 1–10 anten albo wspólny LOS'], ['cotu', 'Sprawdź zasięg', 'Najbliższe repeatery dla companiona 2 m'], ['nowyrpt', 'Nowy repeater', 'Co widać z planowanego miejsca, punkty pośrednie']]],
];
/* funkcje testowe (Ustawienia → O aplikacji): wgrywanie firmware kablem (tylko Android) i OTAFIX przez Bluetooth */
const TEST_TOOLS = () => (store.get('testFeatures', false) ? [...(usbAvailable() ? [['fwusb', 'Wgraj firmware (USB)', 'Firmware SF6 repeatera kablem z telefonu · test']] : []), ['otafix', 'Bootloader OTAFIX (Bluetooth)', 'Dla płytki nRF52 w trybie aktualizacji · test']] : []);
function drawTools() {
  const groups = GROUPS.map(([g, items]) => [g, g === 'MOJE URZĄDZENIA' ? [...items, ...TEST_TOOLS()] : items]);
  $('toolTiles').innerHTML = groups.map(([g, items]) => `<span class="label">${g}</span><div class="card tool-group">${items.map(([k, l, d]) => `<button class="tool-row" data-tool="${k}"><span class="tic tic-${TI[k][1]}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${TI[k][0]}"/></svg></span><span class="tr-mid"><b>${l}</b><small>${d}</small></span><span class="chev" aria-hidden="true">›</span></button>`).join('')}</div>`).join('');
}
drawTools();
$('toolTiles').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tool]');
  if (!b) return;
  if (b.dataset.tool === 'advert') return openAdvert();
  go(b.dataset.tool);
});

export function renderNarzedzia() {
  drawTools();
  $('toolRx').innerHTML = rxRows(store.get('logRows', 5));
}

/* ---------- Discovery ---------- */
function hitRow(h) {
  let dist = '';
  if (h.contact && (h.contact.lat || h.contact.lon) && R.self && R.self.hasPos) dist = ' · ' + fmtDist(distBearing(R.self, h.contact).dist);
  const w = Math.max(5, Math.min(100, ((h.snr + 15) / 30) * 100));
  const rpt = h.type === 2; // repeater — dotknięcie otwiera zarządzanie
  return `<${rpt ? `button class="node node-btn" data-disc="${h.key}"` : 'div class="node"'}><span class="code">${esc(h.code)}</span><span class="n-mid"><span class="n-name">${esc(h.name || 'nieznany węzeł')}</span>
    <span class="n-sub">${esc(ADV_TYPE[h.type] || 'węzeł')} · u niego SNR ${nf(h.up, 1)} · RSSI ${minus(h.rssi)}${dist}</span></span>
    <span class="n-r"><span style="color:${snrCol(h.snr)}">${nf(h.snr, 1)} dB</span><span class="snrbar"><i style="width:${w}%;background:${snrCol(h.snr)}"></i></span></span>${rpt ? '<span class="chev" aria-hidden="true">›</span>' : ''}</${rpt ? 'button' : 'div'}>`;
}
export function renderDiscovery() {
  const live = discoveryLive(), list = live || (D.last ? D.last.hits : null);
  $('discBtn').disabled = D.running || !R.connected;
  $('discBtn').textContent = D.running ? 'Czekam na odpowiedzi…' : 'Wyślij discovery';
  if (!list) $('discList').innerHTML = '';
  else if (!list.length) $('discList').innerHTML = `<p class="empty">${D.running ? 'Czekam…' : 'Nikt nie odpowiedział. W zasięgu bezpośrednim nie ma repeatera albo nie obsługuje discovery.'}</p>`;
  else $('discList').innerHTML = (D.running ? '' : `<p class="muted small">${list.length} ${plural(list.length, 'odpowiedź', 'odpowiedzi', 'odpowiedzi')} · ${tms(D.last.at)}</p>`) + list.map(hitRow).join('');
  const hist = D.history.slice(1);
  $('discHist').hidden = $('discHistLabel').hidden = !hist.length;
  $('discHist').innerHTML = hist.map((h) => `<div class="r"><span class="k">${tms(h.at)}</span><span class="v">${h.hits.length ? h.hits.map((x) => x.code).join(', ') : 'brak odpowiedzi'}</span></div>`).join('');
}
$('discBtn').addEventListener('click', async () => { try { await discover(); } catch (e) { toast('Discovery: ' + e.message); } });
/* repeater z discovery → zarządzanie RPT; gdy nie ma go w kontaktach radia, dodajemy go z zapamiętanego advertu */
$('discList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-disc]');
  if (!b) return;
  const id = b.dataset.disc;
  let c = [...R.contacts.values()].find((x) => x.pubKey.startsWith(id));
  if (!c) {
    const h = [...R.heardAdv.values()].find((x) => x.pubKey && x.pubKey.length === 64 && x.pubKey.startsWith(id));
    if (!h) { toast('Repeatera nie ma w kontaktach i nie znam jeszcze jego pełnego klucza — poczekaj na jego advert'); return; }
    try { b.disabled = true; await addHeard(h.pubKey); c = R.contacts.get(h.pubKey); toast(`Dodano ${h.name || 'repeater'} do kontaktów`); } catch (err) { b.disabled = false; toast('Dodawanie: ' + err.message); return; }
  }
  openRepeater((c && c.pubKey) || id);
});
tools.on('discovery', () => { if (current() === 'discovery') renderDiscovery(); });

/* ---------- Trace ---------- */
let route = [];
export const TRACE_MAX = 32;
export function setTraceRoute(codes) { route = codes.slice(0, TRACE_MAX); }
function renderRoute() {
  $('trRoute').innerHTML = route.length
    ? route.map((c, i) => `${i ? '<span class="arr">→</span>' : ''}<button class="hopchip" data-rm="${i}">${esc(c)}<span class="x" aria-label="Usuń">×</span></button>`).join('')
    : '<span class="muted small">Dodaj repeatery z listy poniżej, w kolejności od najbliższego.</span>';
  $('trRouteInfo').textContent = route.length ? `Pakiet przejdzie: Ty → ${roundTrip(route).join(' → ')} → Ty` : '';
  $('trBtn').disabled = !route.length || T.running || !R.connected;
  $('trBtn').textContent = T.running ? 'Czekam na powrót…' : 'Wyślij trace';
}
/* pozycje hopów: kontakty radia z pozycją, potem baza MeshCore Płd.; przy kilku pasujących — najbliższy poprzedniemu punktowi */
const hasPos = (o) => o && o.lat != null && (o.lat || o.lon);
function hopPos(code, prev) {
  const k = code.toLowerCase();
  const cand = [...R.contacts.values()].filter((c) => c.pubKey.startsWith(k) && hasPos(c)).map((c) => ({ lat: c.lat, lon: c.lon, name: c.name }));
  for (const r of M.reps.values()) if (r.id.startsWith(k) && hasPos(r) && !cand.some((c) => Math.abs(c.lat - r.lat) < 1e-4 && Math.abs(c.lon - r.lon) < 1e-4)) cand.push({ lat: r.lat, lon: r.lon, name: r.name });
  if (cand.length > 1 && prev) cand.sort((a, b) => distBearing(prev, a).dist - distBearing(prev, b).dist);
  return cand[0] || null;
}
/* geometria trace: punkty trasy w jedną stronę (Ty + hopy) i odcinki z km oraz SNR tam / z powrotem */
function traceGeo(r) {
  const k = r.route ? (r.route.length + 1) / 2 : Math.ceil(r.hops.length / 2);
  const fwd = r.hops.slice(0, k), me = myPos();
  const pts = [{ code: 'Ty', pos: me ? { lat: me.lat, lon: me.lon } : null }];
  let prev = pts[0].pos;
  for (const h of fwd) { const pos = hopPos(h.code, prev); pts.push({ code: h.code, name: h.name, pos }); if (pos) prev = pos; }
  const segs = [];
  for (let s = 0; s < k; s++) {
    const a = pts[s], b = pts[s + 1], back = 2 * k - s - 1;
    segs.push({ s, a, b, km: a.pos && b.pos ? distBearing(a.pos, b.pos).dist / 1000 : null, tam: r.hops[s].snr, wstecz: back < r.hops.length ? r.hops[back].snr : r.finalSnr });
  }
  const known = segs.filter((x) => x.km != null), one = known.reduce((t, x) => t + x.km, 0);
  return { k, pts, segs, one, partial: known.length < segs.length, longest: known.length ? Math.max(...known.map((x) => x.km)) : null, missing: pts.filter((p) => !p.pos).map((p) => p.code) };
}
const kmTxt = (v) => (v == null ? '—' : fmtDist(v * 1000));
let trView = 'list', trSel = null, trMap = null, trLayer = null, trAt = 0;
function renderTraceResult() {
  const r = T.last;
  if (!r) { $('trResult').innerHTML = ''; return; }
  if (r.error) { $('trResult').innerHTML = `<div class="card"><p class="empty" style="color:var(--bad)">${esc(r.error)}</p></div>`; return; }
  if (r.at !== trAt) { trAt = r.at; trSel = null; }
  const g = traceGeo(r), ge = g.partial ? '≥ ' : '';
  // odległość przed wierszem: od poprzedniego punktu pełnej trasy (tam i z powrotem po tych samych odcinkach)
  const segOf = (j) => (j < g.k ? g.segs[j] : g.segs[2 * g.k - 1 - j]);
  const dist = (j) => { const x = segOf(j); return x ? `<div class="tr-dist">↕ ${x.km != null ? kmTxt(x.km) : 'brak pozycji'}</div>` : ''; };
  const rows = r.hops.map((h, i) => `${dist(i)}<div class="hop"><span class="n">${i + 1}</span><span class="c"><b>${esc(h.code)}</b><span>${esc(h.name || 'nieznany')}${h.type ? ' · ' + esc(h.type) : ''} · odebrał z SNR</span></span><span style="font:500 13px var(--mono);color:${snrCol(h.snr)}">${nf(h.snr, 1)} dB</span></div>`);
  rows.push(`${dist(r.hops.length)}<div class="hop"><span class="n">${r.hops.length + 1}</span><span class="c"><b>Ty</b><span>odebrano po ${r.ms} ms</span></span><span style="font:500 13px var(--mono);color:${snrCol(r.finalSnr)}">${nf(r.finalSnr, 1)} dB</span></div>`);
  const sum = `<div class="tr-sum"><span><b>${ge}${kmTxt(g.one)}</b><small>W jedną stronę</small></span><span><b>${ge}${kmTxt(g.one * 2)}</b><small>Tam i z powrotem</small></span><span><b>${g.longest != null ? kmTxt(g.longest) : '—'}</b><small>Najdłuższy skok</small></span></div>`;
  const miss = g.missing.length ? `<p class="muted small">Bez pozycji: ${g.missing.map(esc).join(', ')} — odcinki przez ${g.missing.length > 1 ? 'nie' : 'niego'} nie są liczone.</p>` : '';
  $('trResult').innerHTML = `<div class="trres"><span class="label">WYNIK · ${tms(r.at)} · ${r.ms} ms</span>
    <div class="seg2" id="trView"><button data-trv="list" class="${trView === 'list' ? 'on' : ''}">Lista</button><button data-trv="map" class="${trView === 'map' ? 'on' : ''}">Mapa</button></div>
    ${sum}${miss}${trView === 'map' ? '<div class="map tr-map" id="trMap"></div><div id="trSeg"></div>' : rows.join('')}</div>`;
  if (trView === 'map') drawTraceMap(g);
}
function drawTraceMap(g) {
  if (!window.L) return;
  if (trMap) { trMap.remove(); trMap = null; }
  trMap = L.map('trMap', { zoomControl: false }); if (window.__MS_MOCK_BLE) window.__traceMap = trMap;
  darkTiles(L).addTo(trMap); addLocate(L, trMap, toast);
  trLayer = L.layerGroup().addTo(trMap);
  const ll = [];
  // odcinki: znane pozycje; przez hop bez pozycji — przerywana linia do następnego znanego punktu
  let last = null, gap = false;
  for (const p of g.pts) {
    if (!p.pos) { gap = true; continue; }
    if (last) {
      const seg = g.segs.find((x) => x.b === p && x.a === last) || null;
      const w = seg ? Math.min(seg.tam, seg.wstecz ?? seg.tam) : null;
      const col = w == null ? '#A9B8B0' : w >= 5 ? '#6FD3A4' : w >= 0 ? '#F2C27A' : '#FF7A66', on = trSel == null || (seg && trSel === seg.s);
      const line = L.polyline([[last.pos.lat, last.pos.lon], [p.pos.lat, p.pos.lon]], { color: col, weight: seg && trSel === seg.s ? 6 : 4, opacity: on ? 1 : 0.35, dashArray: gap ? '8 7' : null }).addTo(trLayer);
      if (seg) {
        line.on('click', (e) => { L.DomEvent.stop(e); trSel = seg.s; renderTraceResult(); });
        line.bindTooltip(kmTxt(seg.km), { permanent: true, direction: 'center', className: 'map-label tr-km' });
      }
    }
    last = p; gap = false; ll.push([p.pos.lat, p.pos.lon]);
  }
  for (const p of g.pts) if (p.pos) L.circleMarker([p.pos.lat, p.pos.lon], { radius: 7, color: '#0E1512', weight: 2.5, fillColor: p.code === 'Ty' ? '#FF9F43' : '#6FD3A4', fillOpacity: 1 })
    .bindTooltip(esc(p.code), { permanent: true, direction: 'right', offset: [8, 0], className: 'map-label' }).addTo(trLayer);
  trMap.on('click', () => { if (trSel != null) { trSel = null; renderTraceResult(); } });
  setTimeout(() => { trMap.invalidateSize(); if (ll.length > 1) trMap.fitBounds(ll, { padding: [40, 40], maxZoom: 13 }); else trMap.setView(ll[0] || [49.8, 19.0], 11); }, 30);
  const s = trSel != null ? g.segs[trSel] : null;
  $('trSeg').innerHTML = s ? `<div class="card tr-segc"><div class="row-head"><b class="mono">${esc(s.a.code)} → ${esc(s.b.code)}</b><b class="mono">${kmTxt(s.km)}</b></div>
    <span class="muted small">${esc(s.a.name || (s.a.code === 'Ty' ? 'Ty' : 'nieznany'))} → ${esc(s.b.name || 'nieznany')}</span>
    <span class="mono small">tam <b style="color:${snrCol(s.tam)}">${nf(s.tam, 1)} dB</b>${s.wstecz != null ? ` · z powrotem <b style="color:${snrCol(s.wstecz)}">${nf(s.wstecz, 1)} dB</b>` : ''}</span></div>` : '';
}
$('trResult').addEventListener('click', (e) => {
  const v = e.target.closest('[data-trv]');
  if (v && v.dataset.trv !== trView) { trView = v.dataset.trv; trSel = null; if (trView === 'map' && !M.reps.size) loadConfig().then(() => { if (trView === 'map') renderTraceResult(); }); renderTraceResult(); }
});
function renderPick() {
  const q = $('trSearch').value.trim().toLowerCase(), bytes = (R.dev && R.dev.pathBytes) || 2;
  const list = [...R.contacts.values()].filter((c) => c.type === 2 || c.type === 3)
    .filter((c) => !q || c.name.toLowerCase().includes(q) || c.pubKey.startsWith(q))
    .sort((a, b) => {
      const ha = R.heard.get(nodeCode(a.pubKey, bytes)), hb = R.heard.get(nodeCode(b.pubKey, bytes));
      return (hb ? 1 : 0) - (ha ? 1 : 0) || (b.lastAdvert || 0) - (a.lastAdvert || 0);
    }).slice(0, 40);
  $('trPick').innerHTML = list.length ? list.map((c) => {
    const code = nodeCode(c.pubKey, bytes), heard = R.heard.get(code);
    return `<div class="node"><span class="code">${code}</span><span class="n-mid"><span class="n-name">${esc(c.name)}</span><span class="n-sub">${heard ? `<span style="color:var(--good)">w zasięgu · SNR ${nf(heard.snr, 1)}</span>` : 'advert ' + (c.lastAdvert ? ago(c.lastAdvert * 1000) : '—')}</span></span><button class="n-act" data-add="${code}">Dodaj</button></div>`;
  }).join('') : `<p class="empty">${R.contacts.size ? 'Brak pasujących repeaterów.' : 'Połącz radio, żeby pobrać kontakty.'}</p>`;
}
export function renderTrace() { renderRoute(); renderTraceResult(); renderPick(); }
$('trRoute').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { route.splice(+b.dataset.rm, 1); renderRoute(); } });
$('trPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-add]');
  if (!b) return;
  if (route.length >= TRACE_MAX) return toast(`Najwyżej ${TRACE_MAX} repeaterów w trasie`);
  route.push(b.dataset.add); renderRoute();
});
$('trSearch').addEventListener('input', renderPick);
/* wklejona trasa: kody hex oddzielone przecinkiem, spacją, średnikiem albo strzałką (np. „c2c2,bebe,0c8b”) */
export function parseRoute(txt, bytes) {
  const parts = String(txt || '').trim().split(/[\s,;>→\-]+/).filter(Boolean);
  if (!parts.length) return { error: 'wklej kody repeaterów, np. c2c2,bebe,0c8b' };
  const bad = parts.filter((x) => !/^[0-9a-f]+$/i.test(x) || x.length < bytes * 2);
  if (bad.length) return { error: `niepoprawne kody: ${bad.join(', ')} (każdy kod to ${bytes * 2} znaki hex)` };
  if (parts.length > TRACE_MAX) return { error: `najwyżej ${TRACE_MAX} repeaterów w trasie` };
  return { codes: parts.map((x) => x.slice(0, bytes * 2).toUpperCase()) };
}
function applyPaste() {
  const r = parseRoute($('trPaste').value, (R.dev && R.dev.pathBytes) === 1 ? 1 : 2);
  if (r.error) return toast(r.error);
  route = r.codes; $('trPaste').value = ''; renderRoute();
}
$('trPasteBtn').addEventListener('click', applyPaste);
$('trPaste').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyPaste(); } });
$('trPaste').addEventListener('paste', () => setTimeout(applyPaste, 0));
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tr]');
  if (!b) return;
  route = [b.dataset.tr]; T.last = null; go('trace');
});
$('trBtn').addEventListener('click', async () => { try { await trace(route); } catch (e) { /* błąd pokazany w wyniku */ } });
tools.on('trace', () => { if (current() === 'trace') { renderRoute(); renderTraceResult(); } });

/* ---------- Widmo ---------- */
const RANGES = [['1 min', 60e3], ['10 min', 600e3], ['1 h', 3600e3]];
let range = store.get('widmoRange', 0);
$('wRange').innerHTML = RANGES.map(([l], i) => `<button data-r="${i}">${l}</button>`).join('');
$('wRange').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) { range = +b.dataset.r; renderWidmo(); } });
$('wLegend').innerHTML = [2, 5, 4, 3, 9, 8].map((t) => `<span style="color:${pt(t)[1]}">${pt(t)[0]}</span>`).join('') + '<span style="color:#6FD3A4">— szum</span>';

function chart(win) {
  const W = 334, H = 170, x0 = 34, y0 = 8, y1 = H - 18, now = Date.now(), from = now - win;
  const lo = -130, hi = -60, y = (v) => y1 - ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (y1 - y0), x = (ts) => x0 + ((ts - from) / win) * (W - x0 - 4);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Wykres szumu i pakietów">`;
  for (const v of [-70, -90, -110, -130]) s += `<path d="M${x0} ${y(v)}H${W - 4}" stroke="#2A3A33"/><text x="0" y="${y(v) + 3}" fill="#A9B8B0" font-size="10" font-family="IBM Plex Mono, monospace">${minus(v)}</text>`;
  const ns = R.radioStats.filter((p) => p.ts >= from && p.noise);
  if (ns.length > 1) s += `<path d="${ns.map((p, i) => `${i ? 'L' : 'M'}${x(p.ts).toFixed(1)} ${y(p.noise).toFixed(1)}`).join('')}" fill="none" stroke="#6FD3A4" stroke-width="2"/>`;
  for (const p of R.rxLog) if (p.ts >= from) s += `<circle cx="${x(p.ts).toFixed(1)}" cy="${y(p.rssi).toFixed(1)}" r="3.5" fill="${pt(p.type)[1]}"/>`;
  s += `<text x="${x0}" y="${H - 3}" fill="#A9B8B0" font-size="10" font-family="IBM Plex Mono, monospace">−${RANGES[range][0]}</text><text x="${W - 4}" y="${H - 3}" text-anchor="end" fill="#A9B8B0" font-size="10" font-family="IBM Plex Mono, monospace">teraz</text></svg>`;
  return s;
}
export function renderWidmo() {
  for (const b of $('wRange').children) b.classList.toggle('on', +b.dataset.r === range);
  const s = R.self, air = airtimePct(), ppm = packetsPerMin();
  const last = R.rxLog[R.rxLog.length - 1];
  const busy = air != null ? air : Math.min(100, ppm * 0.4);
  const [state, col] = !R.connected ? ['Radio rozłączone', '#A9B8B0'] : busy < 10 ? ['Kanał spokojny', '#6FD3A4'] : busy < 30 ? ['Umiarkowany ruch', '#F2C27A'] : ['Kanał zajęty', '#FF7A66'];
  const at = s ? airtimeMs(s.sf, s.bwHz, s.cr) : null;
  $('wState').innerHTML = `<i style="background:${col}"></i><div><b>${state}</b><p>${s ? `${nf(s.freqKhz / 1000, 3)} · SF${s.sf} · ${nf(s.bwHz / 1000, 1)} kHz · CR 4/${s.cr}${at ? ` · ~${Math.round(at)} ms/pak.` : ''}` : '—'}</p></div>`;
  const st = [
    ['Ostatni', last ? minus(last.rssi) : '—', 'dBm'], ['Szum', R.noise != null ? minus(R.noise) : '—', 'dBm'],
    ['Eter', air != null ? nf(air, 0) + '%' : '…', 'zajętość'], ['Pakiety', String(ppm), 'na minutę'],
  ];
  $('wStats').innerHTML = st.map(([k, v, u]) => `<div><span>${k}</span><b>${esc(v)}</b><span>${u}</span></div>`).join('');
  $('wChart').innerHTML = chart(RANGES[range][1]);
  const n = R.rxLog.filter((p) => Date.now() - p.ts <= RANGES[range][1]).length;
  $('wCount').textContent = `${n} ${plural(n, 'pakiet', 'pakiety', 'pakietów')} · ${RANGES[range][0]}`;
  $('wRx').innerHTML = rxRows(12);
}

/* ---------- odświeżanie: próbki szumu co 2 s na ekranach narzędzi ---------- */
let rt = 0;
radio.on('rx', () => { clearTimeout(rt); rt = setTimeout(refresh, 250); });
function refresh() {
  const c = current();
  if (c === 'narzedzia') renderNarzedzia();
  if (c === 'widmo') renderWidmo();
}
let lastPoll = 0;
setInterval(() => {
  const c = current(), every = store.get('noiseEvery', 2) * 1000;
  if (Date.now() - lastPoll < every - 100) return;
  if ((c === 'widmo' || c === 'narzedzia') && document.visibilityState === 'visible' && ble.state === 'on') { lastPoll = Date.now(); pollRadioStats().then(refresh); }
}, 1000);

/* ---------- Ustawienia → Narzędzia ---------- */
const DTYPES = [[2, 'Repeatery'], [3, 'Roomy'], [4, 'Czujniki']];
const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
export function renderUstNarz() {
  const dt = store.get('discTypes', [2, 3, 4]);
  $('unDisc').innerHTML = DTYPES.map(([v, l]) => `<label class="opt"><input type="checkbox" data-dt="${v}" ${dt.includes(v) ? 'checked' : ''}> ${l}</label>`).join('')
    + '<p class="muted small" style="margin:6px 0 0">Mapper zawsze pyta tylko repeatery — to ustawienie dotyczy narzędzia Discovery.</p>';
  $('unWidmo').innerHTML = `<div class="r"><span class="k">Odczyt szumu co<small>częściej = dokładniejszy wykres, więcej zapytań do radia</small></span>${sel('unNoise', [[2, '2 s'], [5, '5 s'], [10, '10 s']], store.get('noiseEvery', 2))}</div>
    <div class="r"><span class="k">Domyślny zakres wykresu</span>${sel('unRange', [[0, '1 min'], [1, '10 min'], [2, '1 h']], store.get('widmoRange', 0))}</div>`;
  $('unNear').innerHTML = `<div class="r"><span class="k">Okno czasu<small>węzeł liczy się, jeśli był słyszany bezpośrednio w tym czasie</small></span>${sel('unNearMin', [[10, '10 min'], [30, '30 min'], [60, '60 min']], store.get('nearMin', 30))}</div>
    <div class="r"><span class="k">Discovery po połączeniu radia<small>od razu sprawdza, kto Cię słyszy bezpośrednio</small></span><button class="switch" role="switch" aria-label="Discovery po połączeniu radia" aria-checked="${store.get('discOnConnect', true)}" id="unDiscConn"></button></div>`;
  $('unLog').innerHTML = `<div class="r"><span class="k">Wierszy w Narzędziach</span>${sel('unRows', [[5, '5'], [10, '10'], [20, '20']], store.get('logRows', 5))}</div>`;
}
document.addEventListener('click', (e) => { if (e.target.id === 'unDiscConn') { store.set('discOnConnect', !store.get('discOnConnect', true)); renderUstNarz(); } });
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.dt) { store.set('discTypes', [...document.querySelectorAll('[data-dt]:checked')].map((x) => +x.dataset.dt)); }
  if (t.id === 'unNoise') store.set('noiseEvery', +t.value);
  if (t.id === 'unRange') { store.set('widmoRange', +t.value); range = +t.value; }
  if (t.id === 'unRows') store.set('logRows', +t.value);
  if (t.id === 'unNearMin') store.set('nearMin', +t.value);
});
