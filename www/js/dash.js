/* MeshSpeed — Pulpit z widżetami. Jeden układ startowy (jak dotychczasowy Pulpit); każdy dostosowuje go sam:
 * kolejność, szerokość (cały / ½), dodawanie i usuwanie widżetów. Układ zapisany na telefonie. */
import { radio, R, packetsPerMin, airtimePct, sendAdvert, nearCount, nearMin } from './radio.js';
import { ble } from './ble.js';
import { chat, C, sortedConvs, sendText } from './chat.js';
import { M, start, stopTap, presetIssue, myPos } from './mapper.js';
import { D, discover, tools } from './tools.js';
import { rpt, sess, myList, refreshOne, refreshAll, isRefreshing, dailyDue, refreshingNow } from './repeater.js';
import { ADV_TYPE, nodeCode } from './protocol.js';
import { $, esc, nf, ago, uptime, store, plural, darkTiles, battPct } from './util.js';
import { myBattPct, rptBattPct, rptLow } from './battcal.js';
import { PT } from './ui-tools.js';

let go = () => {}, toast = alert, current = () => '';
export function initDash(o) { ({ go, toast, current } = o); }

export const WIDGETS = [
  { id: 'stan', name: 'Stan radia', desc: 'Bateria, kontakty, węzły w zasięgu', g: 'all', fixed: true },
  { id: 'skroty', name: 'Skróty', desc: 'Discovery, Advert, Trace, Widmo, Mapa, Repeatery', g: 'all', fixed: true },
  { id: 'rozmowy', name: 'Ostatnie rozmowy', desc: '3 ostatnie rozmowy', g: 'all', fixed: true },
  { id: 'advert', name: 'Ostatnio usłyszany advert', desc: 'Kod, nazwa, SNR, odległość', g: 'all', fixed: true },
  { id: 'mapa', name: 'Mini mapa', desc: 'Ty i węzły w zasięgu', g: 'all' },
  { id: 'szybka', name: 'Szybka wiadomość', desc: 'Na wybrany kanał', g: 'all', fullOnly: true },
  { id: 'mapper', name: 'Mapper', desc: 'Stan sesji, pingi, start/stop', g: 'all' },
  { id: 'nowe', name: 'Nowe węzły', desc: 'Ostatnio usłyszane spoza kontaktów', g: 'all' },
  { id: 'rpt', name: 'Moje repeatery', desc: 'Bateria, czas pracy · raz na dobę lub ręcznie', g: 'rpt' },
  { id: 'alarmy', name: 'Alarmy repeaterów', desc: 'Niska bateria, brak odpowiedzi, restart', g: 'rpt' },
  { id: 'kanal', name: 'Kanał', desc: 'Szum, zajętość eteru, pakiety/min', g: 'rpt' },
  { id: 'sasiedzi', name: 'Sąsiedzi repeatera', desc: '5 najsilniejszych z SNR', g: 'rpt' },
  { id: 'telemetria', name: 'Telemetria repeatera', desc: 'Temperatura, napięcie, czujniki', g: 'rpt' },
  { id: 'discovery', name: 'Ostatnie Discovery', desc: 'Kto mnie słyszy, przycisk Ponów', g: 'rpt' },
  { id: 'log', name: 'Log odbioru', desc: 'Pakiety na żywo', g: 'rpt', fullOnly: true },
  { id: 'kdzien', name: 'Radio i dzień', desc: 'Nazwa, płytka · firmware, wschód i zachód słońca', g: 'kaf', fullOnly: true },
  { id: 'kbat', name: 'Bateria', desc: 'Procent, ocena, napięcie, pasek', g: 'kaf' },
  { id: 'kpol', name: 'Połączenie', desc: 'Bluetooth / WiFi, stan, PIN', g: 'kaf' },
  { id: 'kradio', name: 'Radio', desc: 'Częstotliwość, preset, SF · BW · CR, moc', g: 'kaf' },
  { id: 'kgps', name: 'GPS', desc: 'Źródło, współrzędne, udostępnianie', g: 'kaf' },
  { id: 'kwez', name: 'Węzły', desc: 'W zasięgu, zapisane, ostatni advert', g: 'kaf' },
  { id: 'kczat', name: 'Czaty', desc: 'Nieprzeczytane, 2 ostatnie rozmowy', g: 'kaf' },
  { id: 'kakcje', name: 'Akcje', desc: 'Advert, Discovery, Moje RPT, Lokalizacja', g: 'kaf', fullOnly: true },
];
const DEFAULT = [{ id: 'kdzien', size: 'full' }, { id: 'stan', size: 'full' }, { id: 'skroty', size: 'full' }, { id: 'rozmowy', size: 'full' }, { id: 'advert', size: 'full' }];
export const layout = () => {
  const l = store.get('dash', DEFAULT);
  // 0.49.1: kafelek „Radio i dzień” na górę także u tych, którzy mają już własny układ (raz; usunięty — nie wraca)
  if (!store.get('dashKdzien', false)) { store.set('dashKdzien', true); if (!l.some((x) => x.id === 'kdzien')) { l.unshift({ id: 'kdzien', size: 'full' }); store.set('dash', l); } }
  return l;
};
const saveLayout = (l) => { store.set('dash', l); applyLayout(); renderEdit(); };
const meta = (id) => WIDGETS.find((w) => w.id === id) || {}; // nieznany kafelek w zapisanym układzie (np. po starszej wersji) nie może wywrócić startu

/* sekcje widżetów: pierwsze cztery są w HTML, pozostałe tworzymy */
function section(id) {
  let el = document.querySelector(`#dash > [data-w="${id}"]`);
  if (!el) { el = document.createElement('section'); el.className = 'w'; el.dataset.w = id; $('dash').appendChild(el); }
  return el;
}
/* rozmiar faktyczny: widżet ½ bez sąsiada ½ (sam w wierszu) rozciąga się na całą szerokość */
export function effectiveSizes(l = layout()) {
  const out = []; let col = 0;
  for (let i = 0; i < l.length; i++) {
    const want = l[i].size === 'half' && !meta(l[i].id).fullOnly;
    if (!want) { out.push('full'); col = 0; continue; }
    if (col === 1) { out.push('half'); col = 0; continue; }
    const next = l[i + 1];
    if (next && next.size === 'half' && !meta(next.id).fullOnly) { out.push('half'); col = 1; } else { out.push('full'); col = 0; }
  }
  return out;
}
export function applyLayout() {
  const l = layout(), eff = effectiveSizes(l), on = new Map(l.map((x, i) => [x.id, { ...x, i, eff: eff[i] }]));
  for (const w of WIDGETS) {
    const el = section(w.id), x = on.get(w.id);
    el.hidden = !x;
    if (x) { el.style.order = x.i; el.classList.toggle('half', x.eff === 'half'); }
  }
  renderWidgets();
}

const REF = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>';
const snrCol = (s) => (s >= 5 ? 'var(--good)' : s >= 0 ? 'var(--mid)' : 'var(--bad)');
const hhmm = (ts) => (ts ? new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) : '—');
const dateTime = (ts) => (ts ? new Date(ts).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'brak odczytu');
const dayTime = (ts) => { if (!ts) return 'brak odczytu'; const d = new Date(ts), t = new Date(); return (d.toDateString() === t.toDateString() ? 'dziś ' : d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }) + ' ') + hhmm(ts); };
const rname = (pk) => { const c = R.contacts.get(pk); return c ? c.name : nodeCode(pk); };
const head = (title, right = '') => `<div class="whead"><span class="label">${title}</span>${right}</div>`;
const optRpt = (wid) => { const l = myList(), o = store.get('dashOpt', {})[wid]; return l.includes(o) ? o : l[0]; };

/* ---------- kafelki ---------- */
const KI = {
  bat: 'M3 8h15v8H3zM20 11v2', bt: 'M7 7l10 10-5 5V2l5 5L7 17', wifi: 'M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01', radio: 'M3 12h2M7 8v8M11 5v14M15 8v8M19 11v2',
  gps: 'M3 11l18-8-8 18-2-8z', nodes: 'M12 4l-8 16h16zM12 4v6', chat: 'M4 5h16v11H9l-5 4z', chev: 'M9 6l6 6-6 6',
  rise: 'M12 3v4M5 10l1.5 1.5M19 10l-1.5 1.5M3 17h18M7 17a5 5 0 0 1 10 0', set: 'M12 9v4M3 17h18M7 17a5 5 0 0 1 10 0M9 6l3 3 3-3',
  adv: 'M4 10v4h4l5 4V6L8 10zM17 9a4 4 0 0 1 0 6', disc: 'M5 12a7 7 0 0 1 14 0M8 12a4 4 0 0 1 8 0M12 12h.01', rpt: 'M12 3v18M8 7a6 6 0 0 0 0 10M16 7a6 6 0 0 1 0 10', tools: 'M3 12h4l2-6 4 12 2-6h6',
};
const kic = (d, c = 'currentColor', s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ktile = (go, icon, col, label, body, badge = '') => `<button class="ktile"${go ? ` data-go="${go}"` : ''}><span class="kh">${kic(KI[icon], col)}<span class="kl">${label}</span>${badge}${kic(KI.chev, 'var(--muted)', 15)}</span>${body}</button>`;
const kline = (t, cls = '') => `<span class="ks ${cls}">${t}</span>`;
/* wschód i zachód słońca (algorytm NOAA, dokładność ~1 min) dla pozycji telefonu, a gdy jej brak — radia */
export function sunTimes(lat, lon, date = new Date()) {
  const rad = Math.PI / 180, N = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 0)) / 864e5);
  const g = (2 * Math.PI / 365) * (N - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosH = (Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(dec))) - Math.tan(lat * rad) * Math.tan(dec);
  if (cosH > 1 || cosH < -1) return null; // dzień albo noc polarna
  const H = Math.acos(cosH) / rad, base = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const at = (min) => new Date(base + min * 60000);
  return { rise: at(720 - 4 * (lon + H) - eq), set: at(720 - 4 * (lon - H) - eq) };
}
export const battRate = (p) => (p == null ? null : p >= 50 ? ['dobra', 'var(--good)'] : p >= 20 ? ['średnia', 'var(--mid)'] : ['niska', 'var(--bad)']);
const fmtCoord = (v) => v.toFixed(4);
const preset = (s) => (s && Math.abs(s.freqKhz - 869618) <= 5 && s.bwHz === 62500 && s.sf === 6 && R.dev && R.dev.pathBytes === 2 ? 'SF6 — MeshCore Płd.' : 'Niestandardowy');
const kafel = {
  kdzien(el) {
    const s = R.self, d = R.dev, mp = myPos() || (s && s.hasPos ? { lat: s.lat, lon: s.lon } : null), st = mp ? sunTimes(mp.lat, mp.lon) : null;
    const dt = new Date().toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' });
    el.innerHTML = `<button class="ktile kdzien" data-go="oradiu"><span class="kh"><b class="kn">${esc((s && s.name) || (ble.device && ble.device.name) || 'Radio niepołączone')}</b><span class="ks">${esc(dt)}</span>${kic(KI.chev, 'var(--muted)', 15)}</span>
      ${d && (d.model || d.version) ? kline(esc([d.model, d.version].filter(Boolean).join(' · '))) : ''}
      ${st ? `<span class="ksun">${kic(KI.rise, '#F2C27A', 17)}${hhmm(st.rise)}<span style="width:12px"></span>${kic(KI.set, '#F2C27A', 17)}${hhmm(st.set)}</span>` : kline('wschód i zachód: brak pozycji')}</button>`;
  },
  kbat(el) {
    const p = myBattPct(R.battMv), r = battRate(p);
    el.innerHTML = ktile('bateria', 'bat', r ? r[1] : 'var(--muted)', 'BATERIA', p == null ? `<b class="kb">—</b>${kline(R.connected ? 'brak odczytu' : 'radio rozłączone')}`
      : `<b class="kb">${p}% <small style="color:${r[1]}">${r[0]}</small></b>${kline(`${nf(R.battMv / 1000, 2)} V · ${R.battAt ? ago(R.battAt) : ''}`, 'mono')}<span class="kbar"><i style="width:${p}%;background:${r[1]}"></i></span>`);
  },
  kpol(el) {
    const dev = ble.device, tcp = dev && dev.tcp, st = ble.state, pin = R.dev && R.dev.pin;
    const body = st === 'on' ? `<b class="kb">${tcp ? 'WiFi' : 'Bluetooth'}</b>${kline('połączono', 'good')}${tcp ? kline(esc((dev.tcp && dev.tcp.host) || '')) : kline(pin == null ? '' : pin === 123456 || pin === 0 ? 'PIN domyślny' : 'PIN własny')}`
      : st === 'connecting' || st === 'reconnecting' ? `<b class="kb">Łączę…</b>${kline(esc((dev && dev.name) || ''))}`
        : `<b class="kb">Rozłączono</b>${kline(dev ? esc(dev.name || '') : 'brak radia')}${kline('dotknij — połącz', 'acc')}`;
    el.innerHTML = ktile(st === 'on' ? 'polaczenia' : '', tcp ? 'wifi' : 'bt', st === 'on' ? '#6CB6FF' : 'var(--bad)', 'POŁĄCZENIE', body).replace('class="ktile"', `class="ktile"${st === 'off' ? ' data-wconn="1"' : ''}`);
  },
  kradio(el) {
    const s = R.self;
    el.innerHTML = ktile('radio', 'radio', '#FF9F43', 'RADIO', s && s.freqKhz ? `<b class="kb sm">${nf(s.freqKhz / 1000, 3)} MHz</b>${kline(esc(preset(s)))}${kline(`SF${s.sf} · ${nf(s.bwHz / 1000, s.bwHz % 1000 ? 1 : 0)} kHz`, 'mono')}${kline(`CR 4/${s.cr} · ${s.txPower} dBm`, 'mono')}` : `<b class="kb">—</b>${kline('radio rozłączone')}`);
  },
  kgps(el) {
    const s = R.self, mp = myPos(), src = mp ? 'Telefon' : s && s.hasPos ? 'Radio' : null;
    const p = mp || (s && s.hasPos ? { lat: s.lat, lon: s.lon } : null);
    const rg = R.gpsVar === '1' ? (s && s.hasPos ? 'radio: GPS fix' : 'radio: brak fix') : R.gpsVar === '0' ? 'radio: GPS wył.' : 'radio: brak GPS';
    el.innerHTML = ktile('ustlok', 'gps', p ? 'var(--good)' : '#F2C27A', 'GPS', `<b class="kb sm">${src || 'Szukam…'}</b>${p ? kline(`${fmtCoord(p.lat)}, ${fmtCoord(p.lon)}`, 'mono') : kline('telefon: brak pozycji')}${kline(s ? (s.advertLocPolicy ? 'udostępniam' : 'nie udostępniam') : '')}${kline(rg)}`);
  },
  kwez(el) {
    const n = R.connected ? nearCount() : null, a = R.lastAdvert;
    el.innerHTML = ktile('wezly', 'nodes', n ? 'var(--good)' : 'var(--muted)', 'WĘZŁY', `<b class="kb">${n == null ? '—' : n} <small>w zasięgu</small></b>${kline(`${nearMin()} min · ${R.contacts.size} zapisanych`)}${kline(a ? 'advert: ' + esc(a.name || '') : `brak advertów od ${nearMin()} min`)}`);
  },
  kczat(el) {
    const cs = sortedConvs(), unread = cs.reduce((t, c) => t + (c.unread || 0), 0), top = cs.slice(0, 2);
    el.innerHTML = ktile('czaty', 'chat', '#6CB6FF', 'CZATY', top.length ? top.map((c) => `<span class="kc"><b>${esc(c.title || '')}</b><span class="mono">${hhmm(c.lastTs)}</span></span>${kline(esc((c.lastFrom ? c.lastFrom + ': ' : '') + (c.lastText || '')))}`).join('') : kline('brak rozmów'), unread ? `<span class="kbadge">${unread > 99 ? '99+' : unread}</span>` : '');
  },
  kakcje(el) {
    const a = (k, icon, t, col, d, go = '') => `<button class="kact krow" data-kact="${k}"${go ? ` data-go="${go}"` : ''}><span class="kai" style="background:${col}">${kic(KI[icon], '#fff', 17)}</span><span class="kwt"><b>${t}</b>${kline(d)}</span></button>`;
    const adv = store.get('advSentAt', 0);
    const hits = D.last ? D.last.hits.filter((h) => h.type === 2).length : 0;
    const disc = D.running ? 'szukam…' : D.last ? (hits ? `${hits} RPT w zasięgu` : 'brak odpowiedzi') : 'nie sprawdzano';
    const mine = myList(), off = mine.filter((pk) => { const c = R.contacts.get(pk); return !c || !c.lastAdvert || Date.now() / 1000 - c.lastAdvert > 24 * 3600; }).length;
    const rp = mine.length ? `${mine.length}${off ? ` · ${off} offline` : ''}` : 'dodaj swoje';
    const lok = R.self ? (R.self.advertLocPolicy ? 'udostępniam' : 'nie udostępniam') : '—';
    el.innerHTML = `<div class="kgrid">${a('advert', 'adv', 'Advert', '#B87A3E', adv ? ago(adv) : 'nie wysłany')}${a('discovery', 'disc', 'Discovery', '#7a4a1e', disc, 'discovery')}${a('rpt', 'rpt', 'Moje RPT', '#3F7F64', rp, 'repeatery')}${a('lok', 'gps', 'Lokalizacja', '#2F6F9F', lok, 'ustlok')}</div>
      <button class="ktile kwide" data-go="narzedzia"><span class="kai" style="background:#4A5560">${kic(KI.tools, '#fff', 19)}</span><span class="kwt"><b>Narzędzia</b>${kline('Trace · LOS · Sprawdź zasięg · Widmo')}</span>${kic(KI.chev, 'var(--muted)', 15)}</button>`;
  },
};

/* ---------- widżety ---------- */
const R_ = {
  ...kafel,
  mapa(el) {
    if (!window.L) return;
    if (!el.querySelector('.wmap')) {
      el.innerHTML = `<div class="wcard" style="padding:0;overflow:hidden"><div class="wmap"></div></div>`;
      el._map = L.map(el.querySelector('.wmap'), { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false });
      darkTiles(L).addTo(el._map); el._lay = L.layerGroup().addTo(el._map);
      el.querySelector('.wmap').addEventListener('click', () => go('wezly'));
    }
    const m = el._map; el._lay.clearLayers();
    const mp = myPos(), me = mp ? [mp.lat, mp.lon] : null;
    const pts = [];
    for (const c of R.contacts.values()) {
      const h = R.heard.get(nodeCode(c.pubKey, (R.dev && R.dev.pathBytes) || 2));
      if (!h || !(c.lat || c.lon)) continue;
      pts.push([c.lat, c.lon]);
      L.circleMarker([c.lat, c.lon], { radius: 6, color: '#0E1512', weight: 2, fillColor: '#6FD3A4', fillOpacity: 1 }).bindTooltip(esc(c.name), { permanent: true, direction: 'right', className: 'map-label' }).addTo(el._lay);
      if (me) L.polyline([me, [c.lat, c.lon]], { color: '#E6EEF0', weight: 1.5, dashArray: '4 5', opacity: 0.7 }).addTo(el._lay);
    }
    if (me) { L.circleMarker(me, { radius: 7, color: '#F0F3F1', weight: 3, fillColor: '#6CB6FF', fillOpacity: 1 }).addTo(el._lay); pts.push(me); }
    setTimeout(() => { m.invalidateSize(); if (pts.length > 1) m.fitBounds(pts, { padding: [24, 24], maxZoom: 12 }); else m.setView(pts[0] || [49.8, 19.0], 11); }, 30);
  },
  szybka(el) {
    const chs = [...C.channels.values()], sel = store.get('dashCh', 0);
    if (el.querySelector('input') && el._chs === chs.length) return;
    el._chs = chs.length;
    el.innerHTML = `<div class="wcard">${head('SZYBKA WIADOMOŚĆ')}<div class="tp-row"><select class="mp-sel" style="height:44px;max-width:40%" aria-label="Kanał">${chs.map((c) => `<option value="${c.idx}" ${c.idx === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('') || '<option>brak kanałów</option>'}</select><input class="search" placeholder="Wiadomość" aria-label="Wiadomość"><button class="send" aria-label="Wyślij"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></button></div></div>`;
    el.querySelector('select').onchange = (e) => store.set('dashCh', +e.target.value);
    const sendIt = async () => {
      const inp = el.querySelector('input'), idx = +el.querySelector('select').value, ch = C.channels.get(idx), conv = ch && C.convs.get(ch.key);
      if (!inp.value.trim() || !conv) return;
      try { await sendText(conv, inp.value); inp.value = ''; toast('Wysłano na ' + conv.title); } catch (e) { toast('Nie wysłano: ' + e.message); }
    };
    el.querySelector('.send').onclick = sendIt;
    el.querySelector('input').onkeydown = (e) => { if (e.key === 'Enter') sendIt(); };
  },
  mapper(el) {
    const issue = R.connected ? presetIssue() : 'radio rozłączone';
    const st = M.running ? (M.paused ? '<span style="color:var(--mid)">pauza</span>' : '<span style="color:var(--good)">● aktywny</span>') : '<span style="color:var(--muted)">○ zatrzymany</span>';
    el.innerHTML = `<div class="wcard">${head('MAPPER SF6', st)}<span class="mono small">pingi ${M.stats.sent} · trafione ${M.stats.hit} · brak ${M.stats.miss}${M.queue.length ? ` · w kolejce ${M.queue.length}` : ''}</span>
      <button class="btn ${M.running ? (M.stopArmed ? 'armed' : '') : 'primary'}" ${!M.running && issue ? 'disabled' : ''}>${M.running ? (M.stopArmed ? 'Dotknij ponownie' : 'Zatrzymaj') : issue ? 'Niedostępny: ' + esc(issue.split('.')[0]) : 'Start'}</button></div>`;
    el.querySelector('button').onclick = async () => { if (M.running) stopTap(); else { try { await start(); } catch (e) { toast(e.message); } } renderWidgets(); };
  },
  nowe(el) {
    const list = [...R.heardAdv.values()].sort((a, b) => b.ts - a.ts).slice(0, 5);
    el.innerHTML = `<div class="wcard">${head('NOWE WĘZŁY', `<button class="link" data-go="wezly">Wszystkie</button>`)}${list.length ? list.map((h) => `<div class="wrow"><span class="code">${nodeCode(h.pubKey)}</span><span><b>${esc(h.name || 'bez nazwy')}</b><small>${esc(ADV_TYPE[h.type] || 'węzeł')} · ${ago(h.ts)}</small></span><span class="mono small" style="color:${h.snr != null ? snrCol(h.snr) : 'var(--muted)'}">${h.snr != null ? nf(h.snr, 1) : ''}</span></div>`).join('') : '<p class="empty">Brak nowych węzłów spoza kontaktów.</p>'}</div>`;
  },
  rpt(el) {
    const l = myList(), busyPk = refreshingNow();
    const right = `<button class="wref" data-wref="all">${isRefreshing() ? 'odczytuję…' : 'odczytaj'} ${REF}</button>`;
    el.innerHTML = `<div class="wcard">${head('MOJE REPEATERY', right)}${l.length ? l.map((pk) => {
      const s = sess(pk), st = s.status, low = st && rptLow(pk, st.mv);
      const when = busyPk === pk ? `<span style="color:var(--accent)">odczyt w toku${s.tryNo === 2 ? ' (powtórka)' : ''}…</span>`
        : s.fail && (!s.statusAt || s.failAt > s.statusAt) ? `<span style="color:var(--bad)">brak odpowiedzi ${dateTime(s.failAt)}</span>${st ? ` · dane z ${dateTime(s.statusAt)}` : ''}`
        : st ? `odczyt ${dateTime(s.statusAt)}` : 'brak odczytu';
      const sub = st ? `działa ${uptime(st.uptime)}${low ? ' · <span style="color:var(--mid)">niska bateria</span>' : ''}<br>${when}` : when;
      return `<div class="wrow click" data-rp="${pk}"><span class="code">${nodeCode(pk)}</span><span><b>${esc(rname(pk))}</b><small>${sub}</small></span><span class="mono small" style="color:${s.fail ? 'var(--bad)' : low ? 'var(--mid)' : 'var(--good)'}">${st ? `${rptBattPct(pk, st.mv)}% · ${nf(st.mv / 1000, 2)} V` : '—'}</span></div>`;
    }).join('') : '<p class="empty">Dodaj repeatery w Narzędzia → Moje repeatery.</p>'}</div>`;
  },
  alarmy(el) {
    const al = [];
    for (const pk of myList()) {
      const s = sess(pk), st = s.status;
      if (s.fail && (!s.statusAt || s.failAt > s.statusAt)) al.push(['bad', `${esc(rname(pk))} nie odpowiada (${dateTime(s.failAt)}, 2 próby)`]);
      if (st && rptLow(pk, st.mv)) al.push(['mid', `${esc(rname(pk))}: bateria ${rptBattPct(pk, st.mv)}% · ${nf(st.mv / 1000, 2)} V`]);
      if (st && s.prevUptime != null && st.uptime < s.prevUptime) al.push(['mid', `${esc(rname(pk))} uruchomił się ponownie (działa ${uptime(st.uptime)})`]);
      if (st && st.errors > 50) al.push(['mid', `${esc(rname(pk))}: ${st.errors} błędów`]);
    }
    el.innerHTML = `<div class="wcard${al.length ? ' alarm' : ''}">${head('ALARMY REPEATERÓW')}${al.length ? al.map(([c, t]) => `<span class="small" style="color:var(--${c === 'bad' ? 'bad' : 'mid'})">${t}</span>`).join('') : '<p class="empty" style="margin:0">Brak alarmów.</p>'}</div>`;
  },
  kanal(el) {
    const now = Date.now(), bins = Array(20).fill(0);
    for (const p of R.rxLog) { const k = Math.floor((now - p.ts) / 90000); if (k < 20) bins[19 - k]++; }
    const mx = Math.max(1, ...bins), air = airtimePct();
    el.innerHTML = `<div class="wcard">${head('KANAŁ')}<span class="mono" style="font-size:18px">${R.noise != null ? String(R.noise).replace('-', '−') : '—'} <span class="small" style="color:var(--muted)">dBm</span></span>
      <div style="height:40px;display:flex;align-items:flex-end;gap:2px">${bins.map((b, i) => `<span style="flex:1;height:${Math.max(2, (b / mx) * 40)}px;border-radius:2px;background:${i === 19 ? 'var(--accent)' : '#3A4A42'}"></span>`).join('')}</div>
      <span class="small" style="color:var(--muted)">${packetsPerMin()} pak/min${air != null ? ` · eter ${nf(air, 0)}%` : ''}</span></div>`;
    el.onclick = () => go('widmo');
  },
  sasiedzi(el) { const pk = optRpt('sasiedzi'); renderRptDetail(el, 'sasiedzi', pk, 'SĄSIEDZI', (s) => (s.neighbours ? nbSorted(s.neighbours.list).slice(0, 5).map((n) => `<div class="rxrow" style="grid-template-columns:48px 1fr 52px"><span>${n.code}</span><span class="p">${esc(n.name || '—')}</span><span class="s" style="color:${snrCol(n.snr)}">${nf(n.snr, 2)}</span></div>`).join('') : null), (x) => x.neighbours && x.neighbours.at); },
  telemetria(el) { const pk = optRpt('telemetria'); renderRptDetail(el, 'telemetria', pk, 'TELEMETRIA', (s) => (s.telemetry ? s.telemetry.map((x) => `<div class="whead"><span class="small">${esc(x.name)}</span><span class="mono small">${esc(typeof x.value === 'number' ? nf(x.value, x.value % 1 ? 2 : 0) : x.value)} ${esc(x.unit)}</span></div>`).join('') : null), (x) => x.telemetryAt); },
  discovery(el) {
    const r = D.last;
    el.innerHTML = `<div class="wcard">${head('OSTATNIE DISCOVERY', `<button class="wref" data-disc>${D.running ? 'czekam…' : r ? hhmm(r.at) : 'Wyślij'} ${REF}</button>`)}${r ? (r.hits.length ? r.hits.slice(0, 5).map((h) => `<div class="rxrow" style="grid-template-columns:48px 1fr 52px"><span>${h.code}</span><span class="p">${esc(h.name || '—')}</span><span class="s" style="color:${snrCol(h.snr)}">${nf(h.snr, 1)}</span></div>`).join('') : '<p class="empty" style="margin:0">Nikt nie odpowiedział.</p>') : '<p class="empty" style="margin:0">Jeszcze nie wysłano.</p>'}</div>`;
  },
  log(el) {
    const list = R.rxLog.slice(-5).reverse();
    el.innerHTML = `<div class="wcard">${head('LOG ODBIORU', '<button class="link" data-go="widmo">Widmo</button>')}${list.length ? list.map((p) => `<div class="rxrow"><span class="t">${new Date(p.ts).toLocaleTimeString('pl-PL')}</span><span style="color:${(PT[p.type] || ['', '#A9B8B0'])[1]}">${(PT[p.type] || ['?' + p.type])[0]}</span><span class="p">${p.hops ? p.path.map((x) => x.toUpperCase()).join('→') : 'bezp.'}</span><span class="s" style="color:${snrCol(p.snr)}">${nf(p.snr, 1)}</span></div>`).join('') : '<p class="empty" style="margin:0">Czekam na pakiety…</p>'}</div>`;
  },
};
const nbSorted = (l) => { const by = store.get('nbSort', 'snr'); return l.slice().sort(by === 'time' ? (a, b) => a.ago - b.ago : by === 'name' ? (a, b) => (a.name || a.code).localeCompare(b.name || b.code, 'pl') : (a, b) => b.snr - a.snr); };
function renderRptDetail(el, wid, pk, title, body, at) {
  if (!pk) { el.innerHTML = `<div class="wcard">${head(title)}<p class="empty" style="margin:0">Dodaj repeater w Moich repeaterach.</p></div>`; return; }
  const s = sess(pk), l = myList(), html = body(s);
  el.innerHTML = `<div class="wcard">${head(title, `<button class="wref" data-wref="${wid}">${s._busy ? 'odczytuję…' : 'odczytaj'} ${REF}</button>`)}
    ${l.length > 1 ? `<select class="mp-sel" style="height:36px;max-width:100%" data-wsel="${wid}" aria-label="Repeater">${l.map((k) => `<option value="${k}" ${k === pk ? 'selected' : ''}>${esc(rname(k))}</option>`).join('')}</select>` : `<span class="small"><b>${esc(rname(pk))}</b></span>`}
    <span class="small" style="color:var(--muted)">${at(s) ? 'odczyt ' + dateTime(at(s)) : 'brak odczytu'}</span>
    ${html || '<p class="empty" style="margin:0">Dotknij „odczytaj”.</p>'}</div>`;
}

let wT = 0;
export function renderWidgets() {
  if (current() !== 'pulpit') return;
  for (const x of layout()) if (R_[x.id]) { try { R_[x.id](section(x.id)); } catch (e) { console.error(e); } }
}
const soon = () => { clearTimeout(wT); wT = setTimeout(renderWidgets, 300); };
for (const [em, ev] of [[radio, 'change'], [chat, 'convs'], [rpt, 'change'], [tools, 'discovery']]) em.on(ev, soon);
ble.on('state', soon);

$('dash').addEventListener('click', async (e) => {
  const r = e.target.closest('[data-wref]');
  if (r) {
    const w = r.dataset.wref;
    if (!R.connected) return toast('Najpierw połącz radio');
    if (w === 'all') { refreshAll(); return; }
    const pk = optRpt(w), s = sess(pk); s._busy = true; renderWidgets();
    await refreshOne(pk, { nb: w === 'sasiedzi', tel: w === 'telemetria' });
    s._busy = false; renderWidgets();
    return;
  }
  if (e.target.closest('[data-disc]')) { try { await discover(); } catch (err) { toast(err.message); } }
  if (e.target.closest('[data-wconn]')) { const b = document.querySelector('#connBanner [data-conn]'); if (b) b.click(); return; }
  const ka = e.target.closest('[data-kact="advert"]');
  if (ka) { const b = document.querySelector('#shortcuts [data-sc="advert"]'); if (b) b.click(); }
});
$('dash').addEventListener('change', (e) => {
  const s = e.target.closest('[data-wsel]');
  if (s) { const o = store.get('dashOpt', {}); o[s.dataset.wsel] = s.value; store.set('dashOpt', o); renderWidgets(); }
});

/* automatyczny odczyt repeaterów raz na dobę (po połączeniu radia) */
radio.on('ready', () => {
  if (!dailyDue()) return;
  const ids = layout().map((x) => x.id);
  setTimeout(() => refreshAll({ nb: ids.includes('sasiedzi') ? [optRpt('sasiedzi')] : [], tel: ids.includes('telemetria') ? [optRpt('telemetria')] : [] }), 8000);
});

/* ---------- tryb Dostosuj ---------- */
export function renderEdit() {
  const l = layout(), eff = effectiveSizes(l);
  $('dashEdit').innerHTML = l.map((x, i) => `<div class="erow" data-i="${i}">
    <span class="grip" aria-label="Przeciągnij, żeby przenieść" role="button" tabindex="-1"><svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="4" r="1.6"/><circle cx="11" cy="4" r="1.6"/><circle cx="5" cy="10" r="1.6"/><circle cx="11" cy="10" r="1.6"/><circle cx="5" cy="16" r="1.6"/><circle cx="11" cy="16" r="1.6"/></svg></span>
    <span class="nm">${esc(meta(x.id).name)}</span>
    ${meta(x.id).fullOnly ? '<span class="szs"><button disabled>½</button><button class="on" disabled>cały</button></span>' : `<span class="szs" role="group" aria-label="Szerokość"><button data-sz="half" class="${x.size === 'half' ? 'on' : ''}">½</button><button data-sz="full" class="${x.size === 'half' ? '' : 'on'}">cały</button></span>`}
    <button class="rm" data-rm aria-label="Usuń">−</button></div>`).join('') || '<p class="empty">Pulpit jest pusty — dodaj widżet.</p>';
}
$('dashEdit').addEventListener('click', (e) => {
  const row = e.target.closest('.erow'); if (!row) return;
  const l = layout(), i = +row.dataset.i;
  const sz = e.target.closest('[data-sz]');
  if (sz) { if (l[i].size !== sz.dataset.sz) { l[i].size = sz.dataset.sz; saveLayout(l); } }
  if (e.target.closest('[data-rm]')) { l.splice(i, 1); saveLayout(l); }
});
/* przeciąganie za uchwyt: wiersz jedzie za palcem, pozostałe się rozsuwają, po puszczeniu nowa kolejność */
$('dashEdit').addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('.grip'); if (!grip) return;
  e.preventDefault();
  const row = grip.closest('.erow'), rows = [...$('dashEdit').querySelectorAll('.erow')], from = rows.indexOf(row);
  const rects = rows.map((r) => r.getBoundingClientRect()), h = rects[from].height + 8, y0 = e.clientY;
  let to = from;
  row.classList.add('drag');
  try { grip.setPointerCapture(e.pointerId); } catch { /* nic */ }
  const move = (ev) => {
    const dy = ev.clientY - y0, mid = rects[from].top + rects[from].height / 2 + dy;
    const c = (r) => r.top + r.height / 2;
    to = dy < 0 ? Math.max(0, rects.findIndex((r) => mid < c(r))) : rects.reduce((k, r, j) => (mid > c(r) ? j : k), from);
    if (to < 0) to = from;
    row.style.transform = `translateY(${dy}px)`;
    rows.forEach((r, j) => { if (r !== row) r.style.transform = from < to && j > from && j <= to ? `translateY(${-h}px)` : from > to && j >= to && j < from ? `translateY(${h}px)` : ''; });
  };
  const up = () => {
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
    rows.forEach((r) => { r.style.transform = ''; }); row.classList.remove('drag');
    if (to !== from) { const l = layout(); const [x] = l.splice(from, 1); l.splice(to, 0, x); saveLayout(l); }
  };
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
});
$('dashReset').addEventListener('click', () => { if (confirm('Przywrócić pulpit startowy?')) saveLayout(DEFAULT.map((x) => ({ ...x }))); });
function renderCat() {
  const on = new Set(layout().map((x) => x.id));
  const group = (g, t) => `<span class="label" style="display:block;margin-top:8px">${t}</span>` + WIDGETS.filter((w) => w.g === g).map((w) => `<div class="catrow"><span><b>${esc(w.name)}</b><small>${esc(w.desc)}</small></span>${on.has(w.id) ? '<span class="small" style="flex:none;color:var(--good)">na pulpicie</span>' : `<button class="n-act" data-addw="${w.id}">Dodaj</button>`}</div>`).join('');
  $('widgetCat').innerHTML = group('all', 'DLA KAŻDEGO') + group('kaf', 'KAFELKI · POŁOWA SZEROKOŚCI') + group('rpt', 'REPEATERY');
}
$('dashAdd').addEventListener('click', () => { renderCat(); $('sheetBg').hidden = false; $('sheetWidgets').hidden = false; });
$('widgetCat').addEventListener('click', (e) => {
  const b = e.target.closest('[data-addw]'); if (!b) return;
  const m = meta(b.dataset.addw), l = layout(); l.push({ id: b.dataset.addw, size: m.g === 'kaf' && !m.fullOnly ? 'half' : 'full' }); saveLayout(l); renderCat();
});
