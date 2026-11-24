/* MeshSpeed — Mapper: ustawienia mapowania (jak w Mapperze SF6) i dziennik sesji. */
import { mapper, M, mapCfg, setMapCfg, ANT, MNT, carList, carAdd, carRemove, hitBeep, repName, keepScreen, ensureAccount } from './mapper.js';
import { R } from './radio.js';
import { $, esc, store, fmtDist } from './util.js';
import { D, mapData, viewCfg, setViewCfg, RAMP, STOPS, PROFS, PERIODS, HEX_M, hexSize, filtered, heardIds, clearPointCache, loadPoints } from './mapdata.js';

let o = { toast: () => {}, open: () => {}, close: () => {}, current: () => '' };
const sw = (k, on, label) => `<button class="switch" role="switch" aria-label="${label}" aria-checked="${on}" data-mc="${k}"></button>`;
const row = (k, sub, ctrl) => `<div class="r"><span class="k">${k}${sub ? `<small>${sub}</small>` : ''}</span>${ctrl}</div>`;
const sel = (k, opts, val) => `<select data-mcs="${k}" aria-label="${k}">${opts.map(([v, l]) => `<option value="${v}"${String(v) === String(val) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
const num = (k, val, min, max, unit) => `<span class="mc-num"><input type="number" inputmode="numeric" data-mcn="${k}" min="${min}" max="${max}" value="${val}" aria-label="${k}"><small>${unit}</small></span>`;

function render() {
  const c = mapCfg();
  $('mcRows').innerHTML = row('Pauza, gdy stoję', 'po 4 pingach w jednym miejscu; wznowienie od razu po ruchu', sw('autoPause', c.autoPause, 'Pauza, gdy stoję'))
    + row('Ruch = więcej niż', 'próg ruchu (albo 1,5 × błąd GPS, gdy większy)', num('moveM', c.moveM, 10, 200, 'm'))
    + row('Maks. błąd GPS', 'ping z gorszą dokładnością jest pomijany', num('maxAcc', c.maxAcc, 5, 500, 'm'))
    + row('Dźwięk przy odpowiedzi', 'piknięcie, gdy odpowie repeater', sw('hitBeep', c.hitBeep, 'Dźwięk przy odpowiedzi'))
    + row('Nie wygaszaj ekranu', 'Android mapuje też przy zgaszonym ekranie; iPhone potrzebuje włączonego', sw('keepScreen', keepScreen(), 'Nie wygaszaj ekranu'));
  $('mcProf').innerHTML = row('Antena', 'trafia do pomiaru — pozwala porównywać wyniki', sel('ant', ANT.map((l, i) => [i, l]), c.ant))
    + row('Sposób mapowania', '', sel('mnt', MNT.map((l, i) => [i, l]), c.mnt));
  const mine = new Set(c.carRpt.map((k) => String(k).toLowerCase())), list = carList();
  $('mcCar').innerHTML = (list.length ? list.map((k) => `<div class="r"><span class="k">${esc(repName(k.padEnd(16, '0')) === k.padEnd(16, '0').slice(0, 4).toUpperCase() ? k.toUpperCase() : repName(k.padEnd(16, '0')))}<small>${k.toUpperCase()}${mine.has(k) ? '' : ' · lista z serwera (dla wszystkich)'}</small></span>${mine.has(k) ? `<button class="mini-btn" data-car-del="${k}">Usuń</button>` : ''}</div>`).join('') : '<p class="empty">Brak wykluczonych repeaterów.</p>')
    + `<div class="r" style="gap:8px"><input class="search" id="mcCarKey" style="flex:1;min-width:0" placeholder="klucz repeatera (min. 4 znaki)" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn" id="mcCarAdd">Dodaj</button></div>`;
}
const KIND = { disc: 'DISC', srv: 'SRV', sys: 'SYS', err: 'BŁĄD' };
let logFilter = 'all';
function renderLog() {
  const list = M.log.filter((l) => logFilter === 'all' || (logFilter === 'err' ? l.kind === 'err' || /Pominięto ping|nieudana|odrzucił/.test(l.msg) : l.kind === logFilter)).slice(-200).reverse();
  for (const b of $('mlChips').children) b.classList.toggle('on', b.dataset.lf === logFilter);
  $('mlOut').innerHTML = list.length ? list.map((l) => `<div class="ml-row${l.kind === 'err' ? ' err' : ''}"><span class="t">${new Date(l.ts).toLocaleTimeString('pl-PL')}</span>${l.kind ? `<span class="kd k-${l.kind}">${KIND[l.kind] || ''}</span>` : ''}<span class="m">${esc(l.msg)}</span></div>`).join('') : '<p class="empty">Dziennik jest pusty — pojawi się po uruchomieniu mapowania.</p>';
}

export function renderLogView() { renderLog(); }

/* ---------- zakładka „Mapa”: kratki, filtry, podkład, legenda ---------- */
const opt = (list, val) => list.map(([v, l]) => `<option value="${v}"${String(v) === String(val) ? ' selected' : ''}>${esc(l)}</option>`).join('');
const sg = (v) => `${v > 0 ? '+' : ''}${v}`.replace('-', '−');
function renderMapa() {
  const c = viewCfg(), z = D.zoom || 13, m = RAMP[c.metric] || RAMP.snr, st = Math.max(-3, Math.min(3, Math.round(+c.hexStep || 0)));
  $('umHex').value = st; $('umHexV').textContent = st === 0 ? 'standard' : sg(st);
  $('umHexHint').textContent = `przy tym zbliżeniu kratka ma ok. ${fmtDist(hexSize(z, st))}` + (st ? ` (standard: ${fmtDist(hexSize(z, 0))})` : '') + ` · zakres ${fmtDist(HEX_M[0])}–${fmtDist(HEX_M[HEX_M.length - 1])} zależnie od zbliżenia`;
  $('umMetric').innerHTML = opt(Object.entries(RAMP).map(([k, r]) => [k, r.label]), c.metric);
  $('umMiss').setAttribute('aria-checked', !!c.showMiss); $('umFollow').setAttribute('aria-checked', !!c.follow);
  const ids = heardIds(); if (c.rep) ids.add(c.rep);
  const unnamed = (id) => repName(id) === id.slice(0, 4).toUpperCase(); // bez nazwy — na koniec listy
  const list = [...ids].sort((a, b) => (unnamed(a) - unnamed(b)) || repName(a).localeCompare(repName(b), 'pl'));
  $('umRep').innerHTML = opt([['', 'Wszystkie'], ...list.map((id) => [id, `${repName(id)} (${id.slice(0, 4).toUpperCase()})`])], c.rep);
  $('umProf').innerHTML = opt(PROFS, c.prof); $('umDays').innerHTML = opt(PERIODS, c.days);
  for (const b of $('umBase').children) { b.classList.toggle('on', b.dataset.b === c.basemap); b.setAttribute('aria-checked', b.dataset.b === c.basemap); }
  const n = filtered().length;
  $('umLegT').textContent = 'LEGENDA · ' + m.label.toUpperCase();
  $('umLegN').textContent = D.loading && !n ? 'pobieram pomiary…' : `${n.toLocaleString('pl-PL')} ${n === 1 ? 'pomiar' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'pomiary' : 'pomiarów'}` + (D.err ? ' · bez sieci' : '');
  $('umLegB').style.background = `linear-gradient(90deg,${STOPS.join(',')})`;
  $('umLegMin').textContent = `${sg(m.min)} ${m.unit} słabo`; $('umLegMax').textContent = `${sg(m.max)} ${m.unit} mocno`;
}
let umTab = 'map';
function renderAcct() {
  const key = R.self ? R.self.pubKey : '';
  $('umAcct').innerHTML = `<div class="r"><span class="k">Nick<small>nazwa radia — zmienisz ją w „Nazwa i radio”</small></span><span class="v">${esc(M.nick || (R.self && R.self.name) || '—')}</span></div>`
    + `<div class="r"><span class="k">Stan konta</span><span class="v" style="${M.acctErr ? 'color:var(--bad)' : M.token ? 'color:var(--good)' : ''}">${M.token ? `zalogowano${M.role === 'admin' ? ' (administrator)' : ''}` : M.acctErr ? esc(M.acctErr) : R.connected ? 'logowanie…' : 'połącz radio'}</span></div>`
    + `<div class="r"><span class="k">Klucz konta</span><span class="v">${key ? `${key.slice(0, 8)}…${key.slice(-8)}` : '—'}</span></div>`
    + `<button class="row-btn" id="umRelog"${R.connected ? '' : ' disabled'}>Zaloguj ponownie</button><button class="row-btn" id="umKey"${key ? '' : ' disabled'}>Kopiuj klucz</button>`;
}
export function renderUstMapper() {
  for (const b of $('umChips').children) b.classList.toggle('on', b.dataset.um === umTab);
  const names = { map: 'Mapowanie', mapa: 'Mapa', konto: 'Konto', instr: 'Instrukcja' };
  $('umSub').textContent = names[umTab];
  for (const [k, id] of [['map', 'umMap'], ['mapa', 'umMapa'], ['konto', 'umKonto'], ['instr', 'umInstr']]) $(id).hidden = k !== umTab;
  if (umTab === 'map') render();
  if (umTab === 'konto') renderAcct();
  if (umTab === 'mapa') { renderMapa(); loadPoints(); }
}
export function initMapCfg(opts) {
  o = { ...o, ...opts };
  $('umChips').addEventListener('click', (e) => { const b = e.target.closest('[data-um]'); if (b) { umTab = b.dataset.um; renderUstMapper(); } });
  $('umMap').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mc]');
    if (b) { const k = b.dataset.mc, on = b.getAttribute('aria-checked') !== 'true'; setMapCfg({ [k]: on }); if (k === 'hitBeep' && on) hitBeep(true); return render(); }
    const d = e.target.closest('[data-car-del]'); if (d) { carRemove(d.dataset.carDel); return render(); }
    if (e.target.closest('#mcCarAdd')) { try { const k = carAdd($('mcCarKey').value); o.toast(`Wykluczono CAR RPT ${k.toUpperCase()} — jego odpowiedzi nie będą zapisywane`); render(); } catch (err) { o.toast(err.message); } }
  });
  $('umMap').addEventListener('change', (e) => {
    const s = e.target.closest('[data-mcs]'); if (s) { setMapCfg({ [s.dataset.mcs]: +s.value }); return; }
    const n = e.target.closest('[data-mcn]'); if (n) { setMapCfg({ [n.dataset.mcn]: +n.value }); render(); }
  });
  $('umHex').addEventListener('input', () => setViewCfg({ hexStep: +$('umHex').value }));
  $('umMetric').addEventListener('change', () => setViewCfg({ metric: $('umMetric').value }));
  $('umRep').addEventListener('change', () => setViewCfg({ rep: $('umRep').value }));
  $('umProf').addEventListener('change', () => setViewCfg({ prof: $('umProf').value }));
  $('umDays').addEventListener('change', () => setViewCfg({ days: +$('umDays').value }));
  $('umMiss').addEventListener('click', () => setViewCfg({ showMiss: !viewCfg().showMiss }));
  $('umFollow').addEventListener('click', () => setViewCfg({ follow: !viewCfg().follow }));
  $('umBase').addEventListener('click', (e) => { const b = e.target.closest('[data-b]'); if (b) setViewCfg({ basemap: b.dataset.b }); });
  $('umCacheClr').addEventListener('click', async () => { await clearPointCache(); o.toast('Pamięć pomiarów wyczyszczona — pobieram od nowa'); loadPoints(true); });
  const mapaLive = () => { if (o.current() === 'ustmapper' && umTab === 'mapa') renderMapa(); };
  mapData.on('view', mapaLive); mapData.on('points', mapaLive);
  $('umAcct').addEventListener('click', async (e) => {
    if (e.target.closest('#umRelog')) { o.toast('Loguję kluczem radia…'); await ensureAccount(true); renderAcct(); o.toast(M.token ? 'Zalogowano' : 'Logowanie nieudane: ' + (M.acctErr || '')); }
    if (e.target.closest('#umKey') && R.self) { try { await navigator.clipboard.writeText(R.self.pubKey); o.toast('Klucz skopiowany'); } catch { o.toast('Nie udało się skopiować'); } }
  });
  $('umInstrOpen').addEventListener('click', () => {
    const url = 'https://meshcoresouth.pl/mapper/instrukcja.html', Cap = window.Capacitor;
    if (Cap && Cap.isNativePlatform && Cap.isNativePlatform()) Cap.registerPlugin(Cap.getPlatform() === 'ios' ? 'MeshLive' : 'MeshCar').openUrl({ url }).catch(() => window.open(url, '_blank'));
    else window.open(url, '_blank', 'noopener');
  });
  $('mlChips').innerHTML = [['all', 'Wszystkie'], ['err', 'Błędy'], ['disc', 'DISC'], ['srv', 'SRV'], ['sys', 'SYS']].map(([k, l]) => `<button data-lf="${k}">${l}</button>`).join('');
  $('mlChips').addEventListener('click', (e) => { const b = e.target.closest('[data-lf]'); if (b) { logFilter = b.dataset.lf; renderLog(); } });
  $('mlCopy').addEventListener('click', async () => { const t = M.log.map((l) => `${new Date(l.ts).toLocaleTimeString('pl-PL')} ${l.kind ? `[${KIND[l.kind]}] ` : ''}${l.msg}`).join('\n'); try { await navigator.clipboard.writeText(t); o.toast('Dziennik skopiowany'); } catch { o.toast('Nie udało się skopiować'); } });
  $('mlClear').addEventListener('click', () => { M.log.length = 0; renderLog(); });
  mapper.on('log', () => { if (!$('mpvLog').hidden && o.current() === 'mapper') renderLog(); });
  mapper.on('change', () => { if (o.current() === 'ustmapper' && umTab === 'konto') renderAcct(); });
}
