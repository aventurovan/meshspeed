/* MeshSpeed — ekrany Moje repeatery i szczegóły repeatera (etap 3). */
import { R } from './radio.js';
import { nodeCode } from './protocol.js';
import { rpt, sess, myList, addMine, removeMine, savedPassword, login, LOGIN_TRIES, status, telemetry, neighbours, cli, cliAsk, resetPath, pathCfg, fixedPath, radioPath, setPathCfg, PATH_MAX, subscribe, unsubscribe, subOf, setSub } from './repeater.js';
import { notifyInfo } from './car.js';
import { secureNative } from './secrets.js';
import { $, esc, nf, ago, uptime, plural, store, battPct } from './util.js';
import { openRptFw, testFeatures } from './ui-rptfw.js';
import { openRptSet } from './ui-rptset.js';
import { renderNb, initRptNb } from './ui-rptnb.js';
import { CURVES, RPT_CURVES, rptCal, setRptCal, rptBattPct, rptAlarmDef, rptLow } from './battcal.js';
const roleName = (s) => ({ admin: 'Admin', ro: 'Tylko odczyt', rw: 'Odczyt i zapis' }[s.role] || (s.admin ? 'Admin' : 'Gość'));

let go = () => {}, toast = alert, current = () => '';
export function initRepeaterUi(o) { ({ go, toast, current } = o); sheetApi = { open: o.open, close: o.close }; initRptNb({ toast, openRpt: (k) => openRepeater(k), cur: () => (current() === 'repeater' ? pk : null), openSheet: o.open, closeSheet: o.close }); }

const bytes = () => (R.dev && R.dev.pathBytes) || 2;
const contact = (pk) => R.contacts.get(pk);
const snrCol = (s) => (s >= 5 ? 'var(--good)' : s >= 0 ? 'var(--mid)' : 'var(--bad)');
const hhmm = (ts) => new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
const pathTxt = (c) => (!c ? '' : pathCfg(c.pubKey).direct ? 'trasa: bezpośrednio' : fixedPath(c.pubKey) ? 'stała trasa: ' + fixedPath(c.pubKey).join(' → ') : c.outPathLen < 0 ? 'trasa: flood' : (c.outPathLen & 63) === 0 ? 'bezpośrednio' : `${c.outPathLen & 63} ${plural(c.outPathLen & 63, 'hop', 'hopy', 'hopów')}`);

/* ---------- lista ---------- */
export function renderRepeatery() {
  const mine = myList();
  $('rlSub').textContent = secureNative ? 'hasła w bezpiecznym magazynie telefonu' : 'hasła w pamięci przeglądarki';
  $('rlList').innerHTML = mine.length ? mine.map((pk) => {
    const c = contact(pk), s = sess(pk), st = s.status;
    const sub = st ? `${rptBattPct(pk, st.mv)}% · ${nf(st.mv / 1000, 2)} V · działa ${uptime(st.uptime)} · status ${hhmm(s.statusAt)}` : c ? `advert ${c.lastAdvert ? ago(c.lastAdvert * 1000) : '—'} · ${pathTxt(c)}` : 'brak w kontaktach radia';
    return `<div class="node click" data-rp="${pk}"><span class="code">${nodeCode(pk, bytes())}</span><span class="n-mid"><span class="n-name">${esc(c ? c.name : 'nieznany')}</span><span class="n-sub">${esc(sub)}</span></span>${s.loggedIn ? `<span class="pill">${roleName(s)}</span>` : ''}</div>`;
  }).join('') : '<p class="empty">Nie masz jeszcze zapisanych repeaterów. Wybierz repeater poniżej i zaloguj się — po udanym logowaniu trafi na tę listę.</p>';
  renderAddList();
}
function renderAddList() {
  const q = $('rlSearch').value.trim().toLowerCase(), mine = new Set(myList());
  const list = [...R.contacts.values()].filter((c) => (c.type === 2 || c.type === 3) && !mine.has(c.pubKey))
    .filter((c) => !q || c.name.toLowerCase().includes(q) || c.pubKey.startsWith(q))
    .sort((a, b) => (b.lastAdvert || 0) - (a.lastAdvert || 0)).slice(0, 30);
  $('rlAdd').innerHTML = list.length ? list.map((c) => `<div class="node click" data-rp="${c.pubKey}"><span class="code">${nodeCode(c.pubKey, bytes())}</span><span class="n-mid"><span class="n-name">${esc(c.name)}</span><span class="n-sub">${c.type === 3 ? 'room' : 'repeater'} · ${esc(pathTxt(c))}</span></span><button class="n-act">Otwórz</button></div>`).join('')
    : `<p class="empty">${R.contacts.size ? 'Brak pasujących repeaterów.' : 'Połącz radio, żeby pobrać kontakty.'}</p>`;
}
$('rlSearch').addEventListener('input', renderAddList);
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-tr],[data-dm]')) return; // przyciski Trace / Napisz na liście Węzłów
  const b = e.target.closest('[data-rp]');
  if (b) openRepeater(b.dataset.rp);
});

/* ---------- szczegóły ---------- */
let pk = null, busy = '';
export async function openRepeater(key) {
  pk = key; busy = ''; pathEdit = false;
  go('repeater');
  $('rpPass').value = (await savedPassword(pk)) || '';
  renderRepeater();
  const s = sess(pk);
  if (!s.loggedIn && $('rpPass').value && R.connected) doLogin(true); // zapisane hasło — logujemy od razu
}

const ACTS = [['status', 'Odśwież status'], ['tel', 'Telemetria'], ['nb', 'Sąsiedzi'], ['flt', 'Filtr pakietów'], ['advert', 'Wyślij advert'], ['clock', 'Synchronizuj zegar'], ['set', 'Ustawienia'], ['path', 'Resetuj ścieżkę'], ['reboot', 'Restart']];
const QUICK = ['get radio', 'get name', 'get tx', 'get af', 'get repeat', 'get flood.max', 'ver', 'clock', 'neighbors'];
$('rpQuick').innerHTML = QUICK.map((q) => `<button data-q="${q}">${q}</button>`).join('');

export function renderRepeater() {
  if (!pk) return;
  const c = contact(pk), s = sess(pk), st = s.status;
  $('rpName').textContent = c ? c.name : nodeCode(pk, bytes());
  $('rpSub').textContent = `${nodeCode(pk, bytes())} · ${c ? (c.type === 3 ? 'room' : 'repeater') : 'nieznany'}${c ? ' · ' + pathTxt(c) : ''}`;
  $('rpRole').hidden = !s.loggedIn;
  $('rpRole').textContent = roleName(s);
  $('rpLogin').hidden = !!s.loggedIn;
  $('rpLogout').hidden = !s.loggedIn;
  renderClock();
  $('rpLoginBtn').disabled = busy === 'login' || !R.connected;
  const lt = sess(pk).loginTry;
  $('rpLoginBtn').textContent = busy === 'login' ? (lt && lt.flood ? (lt.of ? 'Trasa nie odpowiada — szukam floodem…' : 'Loguję floodem…') : lt && lt.of ? `Loguję zapamiętaną trasą ${lt.n}/${lt.of}…` : 'Loguję…') : 'Zaloguj';
  const tiles = st
    ? [['Bateria', `${rptBattPct(pk, st.mv)}% · ${nf(st.mv / 1000, 2)} V`], ['Działa', uptime(st.uptime)], ['Szum', String(st.noise).replace('-', '−')],
      ['Odebrane', st.recv.toLocaleString('pl-PL')], ['Wysłane', st.sent.toLocaleString('pl-PL')], ['Kolejka', String(st.queue)],
      ['Ostatni SNR', nf(st.snr, 1)], ['Eter (nad.)', uptime(st.air)], ['Błędy', String(st.errors)],
      ...(s.admin ? [['Zegar', s.clock && s.clock.sec ? rptTime(s.clock.sec) : '…'], ['Firmware', isVer(s.ver) ? verShort(s.ver) : '…']] : [])]
    : [['Status', s.loggedIn ? (busy === 'status' ? 'pobieram…' : '—') : 'zaloguj się']];
  $('rpTiles').innerHTML = tiles.map(([k, v]) => (k === 'Bateria' ? `<button class="det click" data-rbat><span>${k}</span><b${rptLow(pk, st.mv) ? ' style="color:var(--mid)"' : ''}>${esc(v)}</b></button>` : `<div class="det"><span>${k}</span><b>${esc(v)}</b></div>`)).join('') + (s.statusAt ? `<div class="det"><span>Odczyt</span><b>${hhmm(s.statusAt)}</b></div>` : '');
  const acts = testFeatures() ? [...ACTS.slice(0, -1), ['fw', 'Aktualizuj firmware'], ACTS[ACTS.length - 1]] : ACTS;
  $('rpActs').innerHTML = acts.map(([k, l]) => `<button class="btn${k === 'reboot' ? ' warnbtn' : ''}" data-ra="${k}" ${(!s.loggedIn && k !== 'path') || ((k === 'clock' || k === 'set' || k === 'fw') && !s.admin) || busy || !R.connected ? 'disabled' : ''}>${busy === k ? 'Czekam…' : l}</button>`).join('');
  renderNb(pk, s, { admin: s.admin, busy });
  $('rpTelCard').hidden = !s.telemetry;
  if (s.telemetry) {
    $('rpTelAt').textContent = hhmm(s.telemetryAt) + (s.telemetryAuto === 'sub' ? ' · sam wysłał' : '');
    $('rpTel').innerHTML = s.telemetry.length ? s.telemetry.map((x) => `<div class="r"><span class="k">${esc(x.name)}${x.ch > 1 ? ` <small>kanał ${x.ch}</small>` : ''}</span><span class="v">${esc(typeof x.value === 'number' ? nf(x.value, x.value % 1 ? 2 : 0) : x.value)} ${esc(x.unit)}</span></div>`).join('') : '<p class="empty">Brak danych telemetrii.</p>';
  }
  renderSub();
  renderFilter();
  renderCli();
  renderPath();
}

/* ---------- obserwacja (subskrypcja telemetrii, MeshCore 1.19+): repeater sam wysyła odczyt przy zmianie ---------- */
let subBusy = false;
function renderSub() {
  const s = sess(pk), sub = subOf(pk), card = $('rpObsCard');
  card.hidden = !s.loggedIn && !sub;
  if (card.hidden) return;
  const can = !!s.loggedIn && (s.admin || s.role === 'ro' || s.role === 'rw') && R.connected && !subBusy;
  $('rpObsAt').textContent = sub && sub.lastAt ? 'odczyt ' + hhmm(sub.lastAt) : '';
  if (sub) {
    $('rpObs').innerHTML = `<div class="card rows flat">
        <div class="r"><span class="k">Obserwuję</span><span class="v">do ${hhmm(sub.until)} · odnawiam sam</span></div>
        <div class="r"><span class="k">Próg zmiany</span><span class="v">bateria ±${nf(sub.volt, 2)} V${sub.temp ? ` · temp. ±${nf(sub.temp, 0)} °C` : ''}</span></div>
        ${sub.alarm ? `<div class="r"><span class="k">Alarm baterii</span><span class="v">poniżej ${nf(sub.alarm, 2)} V</span></div>` : ''}
        ${sub.region ? `<div class="r"><span class="k">Region</span><span class="v">${esc(sub.region)}</span></div>` : ''}
      </div>
      ${sub.err ? `<div class="banner"><b>Nie udało się odnowić</b> — ${esc(sub.err)}. Spróbuję znowu za minutę.</div>` : ''}
      <button class="btn" id="rpObsOff" ${subBusy ? 'disabled' : ''}>${subBusy ? 'Czekam…' : 'Przestań obserwować'}</button>`;
    return;
  }
  // nie przebudowujemy pól w trakcie wpisywania (odświeżenia statusu przychodzą w tle) — tylko przycisk
  const btn = $('rpObsOn');
  if (btn && $('rpObs').contains(document.activeElement)) { btn.disabled = !can; return; }
  const keepV = $('rpObsV') ? $('rpObsV').value : '0.1', keepA = $('rpObsA') ? $('rpObsA').value : '';
  const guest = s.loggedIn && !s.admin && s.role !== 'ro' && s.role !== 'rw';
  $('rpObs').innerHTML = `<p class="muted small">Repeater co minutę sprawdza baterię i temperaturę i sam wysyła odczyt, gdy zmienią się bardziej niż próg — bez odpytywania. Działa od MeshCore 1.19. Subskrypcja trwa godzinę; aplikacja odnawia ją, dopóki radio jest połączone.</p>
    ${guest ? '<div class="banner">Zaloguj się hasłem <b>tylko do odczytu</b> albo administratora — gość nie może obserwować.</div>' : ''}
    <div class="grid2">
      <label class="fld"><span class="label">Próg zmiany baterii</span><select id="rpObsV">${[['0.05', '0,05 V'], ['0.1', '0,1 V'], ['0.2', '0,2 V']].map(([v, l]) => `<option value="${v}"${v === keepV ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="fld"><span class="label">Alarm poniżej (V)</span><input id="rpObsA" type="text" inputmode="decimal" autocomplete="off" placeholder="np. 3,5" value="${esc(keepA)}"></label>
    </div>
    <button class="btn primary" id="rpObsOn" ${can ? '' : 'disabled'}>${subBusy ? 'Czekam…' : 'Obserwuj'}</button>`;
}
$('rpObs').addEventListener('click', async (e) => {
  const on = e.target.closest('#rpObsOn'), off = e.target.closest('#rpObsOff');
  if ((!on && !off) || subBusy) return;
  subBusy = true; renderSub();
  try {
    if (on) {
      const a = parseFloat(String($('rpObsA').value).replace(',', '.'));
      await subscribe(pk, { volt: parseFloat($('rpObsV').value), temp: 2, alarm: a > 0 ? a : null });
      toast('Obserwuję — repeater sam wyśle odczyt przy zmianie');
    } else { await unsubscribe(pk); toast('Koniec obserwacji'); }
  } catch (err) { toast('Obserwacja: ' + err.message); }
  subBusy = false; renderRepeater();
});
/* alarm baterii: jedno powiadomienie przy spadku poniżej progu; znowu dopiero po wzroście o 0,1 V ponad próg */
rpt.on('subtel', ({ pk: key, tel }) => {
  const sub = subOf(key), v = tel.find((x) => x.unit === 'V' && x.ch === 1);
  if (!sub || !sub.alarm || !v) return;
  const c = contact(key), name = c ? c.name : nodeCode(key, bytes());
  if (v.value < sub.alarm && !sub.alarmed) {
    setSub(key, { alarmed: true });
    notifyInfo('dm:' + key, 'Słaba bateria: ' + name, `${nf(v.value, 2)} V — poniżej ${nf(sub.alarm, 2)} V`);
    toast(`${name}: bateria ${nf(v.value, 2)} V`);
  } else if (v.value > sub.alarm + 0.1 && sub.alarmed) setSub(key, { alarmed: false });
});

/* ---------- trasa do repeatera: flood albo stała trasa ustawiona ręcznie (jak w Trace) ---------- */
let pathEdit = false;
const pathFailed = (e) => { if (!fixedPath(pk) || !/nie odpowiedział/.test(e.message)) return false; sess(pk).pathFail = true; return true; };
/* trasa zapisana w radiu, z nazwami repeaterów */
function radioPathHtml() {
  const rp = radioPath(pk);
  if (rp === undefined) return '';
  const b = bytes(), nm = (code) => { const c = [...R.contacts.values()].find((x) => (x.type === 2 || x.type === 3) && nodeCode(x.pubKey, code.length / 2) === code); return c ? c.name : ''; };
  const txt = rp === null ? 'flood (radio samo szuka trasy)' : !rp.length ? 'bezpośrednio (0 hop)' : rp.map((x) => { const n = nm(x); return `<b class="mono">${esc(x)}</b>${n ? ` ${esc(n)}` : ''}`; }).join(' → ') + ` · ${rp.length} ${plural(rp.length, 'hop', 'hopy', 'hopów')}`;
  return `<p class="rp-pv rp-radio">Teraz w radiu: ${txt}</p>`;
}
function renderPath() {
  const cfg = pathCfg(pk), s = sess(pk), logged = !!s.loggedIn, edit = !logged || pathEdit, c = contact(pk);
  const name = c ? c.name : nodeCode(pk, bytes());
  const mode = cfg.direct ? 'direct' : cfg.on ? 'fixed' : 'flood';
  const box = `<span class="label">TRASA DO REPEATERA</span><div class="mode-seg sm"><button data-pm="0" class="${mode === 'flood' ? 'on' : ''}">Flood</button><button data-pm="2" class="${mode === 'direct' ? 'on' : ''}">Bezpośrednio</button><button data-pm="1" class="${mode === 'fixed' ? 'on' : ''}">Stała trasa</button></div>`
    + (mode === 'direct' ? `<p class="rp-pv">Ty → ${esc(name)} · 0 hop, bez repeaterów po drodze</p>` : '')
    + (mode === 'fixed' ? `<div class="route">${cfg.codes.length ? cfg.codes.map((x, i) => `${i ? '<span class="arr">→</span>' : ''}<button class="hopchip" data-prm="${i}">${esc(x)}<span class="x" aria-label="Usuń">×</span></button>`).join('') : '<span class="muted small">Dodaj repeatery z listy poniżej, od najbliższego.</span>'}</div>`
      + (cfg.codes.length ? `<p class="rp-pv">Ty → ${cfg.codes.map(esc).join(' → ')} → ${esc(name)}</p>` : '') : '')
    + radioPathHtml();
  $('rpPathIn').innerHTML = logged ? '' : box;
  $('rpPathCard').hidden = !logged;
  const sum = mode === 'direct' ? 'bezpośrednio (0 hop)' : mode === 'fixed' && cfg.codes.length ? 'stała · ' + cfg.codes.map(esc).join(' → ') : 'flood (automatycznie)';
  if (logged) $('rpPathCard').innerHTML = edit ? box + '<button class="btn" data-pm="done" style="margin-top:4px">Gotowe</button>'
    : `<div class="rp-prow"><span class="k">Trasa do repeatera<small>${sum}</small></span><button class="link" data-pm="edit">Zmień</button></div>${radioPathHtml()}`;
  $('rpPathWarn').hidden = !(s.pathFail && fixedPath(pk));
  if (!$('rpPathWarn').hidden && s.floodNow) $('rpPathWarn').innerHTML = `<div class="banner"><b>${mode === 'direct' ? 'Bezpośrednio nie odpowiada' : 'Stała trasa nie odpowiada'}</b> — ${LOGIN_TRIES} próby bez odpowiedzi, połączono floodem. Do końca połączenia aplikacja używa trasy znalezionej floodem.</div><div class="grid2"><button class="btn primary" data-pf="flood">Przełącz na flood</button><button class="btn" data-pf="edit">Zmień trasę</button></div>`;
  else if (!$('rpPathWarn').hidden) $('rpPathWarn').innerHTML = `<div class="banner"><b>${mode === 'direct' ? 'Bezpośrednio nie odpowiada.' : 'Stała trasa nie odpowiada.'}</b> Repeater nie odpowiedział ${mode === 'direct' ? 'bezpośrednio (0 hop) — może jest poza zasięgiem' : 'przez ' + cfg.codes.map(esc).join(' → ')}.</div><div class="grid2"><button class="btn primary" data-pf="flood">Spróbuj floodem</button><button class="btn" data-pf="edit">Zmień trasę</button></div>`;
  $('rpPathPick').hidden = !(mode === 'fixed' && edit);
  if (!$('rpPathPick').hidden) renderPathPick();
}
function renderPathPick() {
  const q = $('rpPathQ').value.trim().toLowerCase(), b = bytes(), used = new Set(pathCfg(pk).codes);
  const list = [...R.contacts.values()].filter((c) => (c.type === 2 || c.type === 3) && c.pubKey !== pk)
    .filter((c) => !q || c.name.toLowerCase().includes(q) || c.pubKey.startsWith(q) || nodeCode(c.pubKey, b).toLowerCase().startsWith(q))
    .sort((x, y) => (R.heard.get(nodeCode(y.pubKey, b)) ? 1 : 0) - (R.heard.get(nodeCode(x.pubKey, b)) ? 1 : 0) || (y.lastAdvert || 0) - (x.lastAdvert || 0)).slice(0, 40);
  $('rpPathList').innerHTML = list.length ? list.map((c) => {
    const code = nodeCode(c.pubKey, b), heard = R.heard.get(code);
    return `<div class="node"><span class="code">${code}</span><span class="n-mid"><span class="n-name">${esc(c.name)}</span><span class="n-sub">${heard ? `<span style="color:var(--good)">w zasięgu · SNR ${nf(heard.snr, 1)}</span>` : 'advert ' + (c.lastAdvert ? ago(c.lastAdvert * 1000) : '—')}</span></span><button class="n-act" data-padd="${code}"${used.has(code) ? ' disabled' : ''}>Dodaj</button></div>`;
  }).join('') : `<p class="empty">${R.contacts.size ? 'Brak pasujących repeaterów.' : 'Połącz radio, żeby pobrać kontakty.'}</p>`;
}
$('rpPathQ').addEventListener('input', renderPathPick);
document.addEventListener('click', async (e) => {
  if (!pk || !e.target.closest('#scr-repeater')) return;
  const cfg = pathCfg(pk), m = e.target.closest('[data-pm]'), rm = e.target.closest('[data-prm]'), add = e.target.closest('[data-padd]'), pf = e.target.closest('[data-pf]');
  if (m) {
    if (m.dataset.pm === 'edit') { pathEdit = true; return renderPath(); }
    if (m.dataset.pm === 'done') { pathEdit = false; return renderPath(); }
    const was = fixedPath(pk);
    setPathCfg(pk, { ...cfg, on: m.dataset.pm === '1', direct: m.dataset.pm === '2' });
    if (was && m.dataset.pm === '0') resetPath(pk); // ręczna trasa w kontakcie radia to nie trasa z floodu — kasujemy
  }
  if (rm) { cfg.codes.splice(+rm.dataset.prm, 1); setPathCfg(pk, cfg); }
  if (add) { if (cfg.codes.length >= PATH_MAX) return toast(`Najwyżej ${PATH_MAX} repeaterów w trasie`); cfg.codes.push(add.dataset.padd); setPathCfg(pk, cfg); }
  if (pf && pf.dataset.pf === 'edit') { pathEdit = true; sess(pk).pathFail = false; renderPath(); $('rpPathCard').scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  if (pf && pf.dataset.pf === 'flood') { setPathCfg(pk, { ...cfg, on: false, direct: false }); await resetPath(pk); if (sess(pk).loggedIn) act('status'); else doLogin(false); }
});
function renderCli() {
  const s = sess(pk), el = $('rpCli');
  el.innerHTML = s.cli.length ? s.cli.map((l) => `<span class="${l.dir === 'out' ? 'o' : l.dir === 'in' ? 'i' : 'e'}">${l.dir === 'out' ? '&gt; ' : ''}${esc(l.text)}</span>`).join('')
    : `<span class="e" style="color:var(--muted)">${s.loggedIn && s.admin ? 'Wpisz polecenie albo wybierz z listy poniżej.' : 'CLI wymaga zalogowania jako administrator.'}</span>`;
  el.scrollTop = el.scrollHeight;
  const ok = s.loggedIn && s.admin && R.connected;
  $('rpCmdBtn').disabled = !ok; $('rpCmd').disabled = !ok;
}

/* ---------- zegar repeatera: sprawdzenie po zalogowaniu jako admin, ostrzeżenie i synchronizacja ---------- */
const rptTime = (sec) => { const d = new Date(sec * 1000); return `${d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`; };
const isVer = (v) => /^v?\d+\.\d+/.test(String(v || '').trim());
const verShort = (v) => { const m = /v?\d+\.\d+(\.\d+)?[^\s(]*/.exec(v); return m ? m[0] : v.slice(0, 16); };
const CLOCK_TOL = 180; // s — odpowiedź „clock” ma dokładność do minuty, a pytanie idzie przez sieć
const autoClock = () => store.get('rptAutoClock', false);
function parseClock(text) { // „19:20 - 23/11/2026 UTC”
  const m = /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text || '');
  return m ? Date.UTC(+m[5], +m[4] - 1, +m[3], +m[1], +m[2]) / 1000 + 30 : null;
}
async function checkClock(key) {
  const s = sess(key);
  s.clock = { state: 'checking' }; if (key === pk) renderClock();
  const sec = parseClock(await cliAsk(key, 'clock'));
  if (sec == null) { s.clock = null; if (key === pk) renderClock(); return; }
  const diff = Math.round(sec - Date.now() / 1000);
  s.clock = { state: Math.abs(diff) <= CLOCK_TOL ? 'ok' : diff < 0 ? 'behind' : 'ahead', diff, at: Date.now(), sec };
  if (key === pk) renderClock();
  if (s.clock.state === 'behind' && autoClock()) await syncClock(key, true);
}
async function syncClock(key, auto = false) {
  const s = sess(key);
  const r = await cliAsk(key, 'clock sync');
  if (/^\s*>?\s*OK/i.test(r || '')) { s.clock = { state: 'ok', diff: 0, at: Date.now(), sec: Date.now() / 1000, synced: true }; if (key === pk) renderRepeater(); toast(auto ? 'Zegar repeatera był zły — zsynchronizowany automatycznie' : 'Zegar repeatera zsynchronizowany z telefonem'); }
  else toast('Repeater: ' + String(r || 'brak odpowiedzi').replace(/^>\s*/, ''));
  if (key === pk) renderClock();
}
/* Zegar w przyszłości: oficjalne „clkreboot” ustawia zegar na 15.05.2024 i restartuje repeater (zwykły restart zostawia
   zegar, który przetrwał w RTC albo w pamięci). Potem ponowne logowanie i „clock sync” — zegar może już iść tylko do przodu. */
async function resetClock(key) {
  const s = sess(key), step = (t) => { s.clock = { ...(s.clock || {}), state: 'resetting', step: t }; if (key === pk) renderClock(); };
  const pass = await savedPassword(key);
  if (pass == null) throw new Error('zaloguj się z zapamiętaniem hasła — po restarcie trzeba zalogować się ponownie');
  step('Cofam zegar i uruchamiam repeater ponownie…');
  await cli(key, 'clkreboot');
  for (let t = 30; t > 0; t--) { step(`Repeater uruchamia się ponownie… ${t} s`); await new Promise((r) => setTimeout(r, 1000)); }
  let ok = false;
  for (let i = 1; i <= 4 && !ok; i++) {
    step(`Loguję się ponownie (${i}/4)…`);
    try { await login(key, pass, true); ok = true; } catch { await new Promise((r) => setTimeout(r, 8000)); }
  }
  if (!ok) { s.clock = null; if (key === pk) renderRepeater(); throw new Error('repeater nie odpowiada po restarcie — spróbuj zalogować się za chwilę'); }
  step('Ustawiam czas z telefonu…');
  const r = await cliAsk(key, 'clock sync');
  if (/^\s*>?\s*OK/i.test(r || '')) { s.clock = { state: 'ok', diff: 0, at: Date.now(), sec: Date.now() / 1000, synced: true }; toast('Zegar repeatera cofnięty i zsynchronizowany'); }
  else { await checkClock(key).catch(() => {}); toast('Repeater: ' + String(r || 'brak odpowiedzi').replace(/^>\s*/, '')); }
  if (key === pk) renderRepeater();
}
const diffTxt = (d) => { const a = Math.abs(d); return a < 3600 ? `${Math.round(a / 60)} min` : a < 172800 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86400)} dni`; };
function renderClock() {
  const s = sess(pk), c = s.clock, el = $('rpClock');
  el.hidden = !(s.loggedIn && s.admin);
  if (el.hidden) return;
  const auto = `<label class="check"><input type="checkbox" id="rpAutoClock"${autoClock() ? ' checked' : ''}> Synchronizuj zegar automatycznie po zalogowaniu</label>`;
  let body = '';
  if (!c) body = '<span class="muted small">Zegar repeatera nie był jeszcze sprawdzany.</span><button class="btn" data-rc="check">Sprawdź zegar</button>';
  else if (c.state === 'checking') body = '<span class="muted small">Sprawdzam zegar repeatera…</span>';
  else if (c.state === 'ok') body = `<span class="small" style="color:var(--good)">● Zegar repeatera jest dobry${c.synced ? ' (zsynchronizowany)' : ''}</span>`;
  else if (c.state === 'behind') body = `<p class="banner"><b>Zegar repeatera spóźnia się o ${diffTxt(c.diff)}.</b> Przez zły czas inne węzły mogą odrzucać jego adverty i wiadomości. Zsynchronizować z telefonem?</p><button class="btn primary" data-rc="sync">Synchronizuj zegar</button>`;
  else if (c.state === 'resetting') body = `<span class="small" style="color:var(--accent)">● ${esc(c.step || 'Cofam zegar…')}</span>`;
  else body = `<p class="banner"><b>Zegar repeatera spieszy się o ${diffTxt(c.diff)}.</b> Zwykłe „Synchronizuj” nie cofa zegara. „Cofnij zegar” uruchamia repeater ponownie z zegarem ustawionym na 2024 r., loguje się jeszcze raz i synchronizuje czas z telefonem.</p><button class="btn primary" data-rc="reset">Cofnij zegar</button>`;
  el.innerHTML = `<span class="label">ZEGAR REPEATERA</span>${body}${auto}`;
}
$('rpClock').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-rc]'); if (!b || !R.connected) return;
  b.disabled = true;
  try {
    if (b.dataset.rc === 'sync') await syncClock(pk);
    else if (b.dataset.rc === 'reset') { if (confirm('Repeater uruchomi się ponownie (ok. 30 s przerwy w pracy), a potem aplikacja ustawi mu czas z telefonu. Cofnąć zegar?')) await resetClock(pk); else b.disabled = false; }
    else await checkClock(pk);
  } catch (err) { toast(err.message); renderClock(); }
});
$('rpClock').addEventListener('change', (e) => { if (e.target.id === 'rpAutoClock') store.set('rptAutoClock', e.target.checked); });
async function doLogin(auto) {
  busy = 'login'; renderRepeater();
  try {
    await login(pk, $('rpPass').value, $('rpRemember').checked);
    busy = '';
    toast({ admin: 'Zalogowano jako administrator', ro: 'Zalogowano — tylko do odczytu', rw: 'Zalogowano — odczyt i zapis' }[sess(pk).role] || 'Zalogowano jako gość');
    if (!sess(pk).floodNow) sess(pk).pathFail = false;
    pathEdit = false;
    await act('status');
  } catch (e) {
    busy = '';
    if (pathFailed(e)) { renderRepeater(); return; }
    renderRepeater(); if (!auto || e.message !== 'repeater nie odpowiedział') toast('Logowanie: ' + e.message);
  }
}
$('rpLoginBtn').addEventListener('click', () => doLogin(false));

async function act(k) {
  if (k === 'fw') return openRptFw(pk);
  if (k === 'set') return openRptSet(pk);
  if (k === 'reboot' && !confirm('Uruchomić repeater ponownie? Przez chwilę nie będzie przekazywał pakietów.')) return;
  busy = k; renderRepeater();
  try {
    if (k === 'path') { if (fixedPath(pk)) toast('Włączona jest stała trasa albo bezpośrednio — przełącz na flood w „Trasa do repeatera”'); else { await resetPath(pk); toast('Ścieżka skasowana — następne zapytanie pójdzie floodem'); } }
    if (k === 'status') await status(pk);
    if (k === 'tel') await telemetry(pk);
    if (k === 'nb') await neighbours(pk);
    if (k === 'flt') await loadFilter();
    if (k === 'advert') { await cli(pk, 'advert'); toast('Wysłano polecenie advert'); }
    if (k === 'clock') await syncClock(pk);
    if (k === 'reboot') { await cli(pk, 'reboot'); toast('Wysłano polecenie restartu'); }
    if (fixedPath(pk) && !sess(pk).floodNow) sess(pk).pathFail = false;
  } catch (e) { if (!pathFailed(e)) toast(e.message); }
  busy = ''; renderRepeater();
  if (k === 'status' && sess(pk).admin) statusExtra(pk).catch(() => {});
}
/* zegar i wersja firmware do kafelków statusu (polecenia CLI — tylko admin) */
async function statusExtra(key) {
  const s = sess(key);
  await checkClock(key);
  if (!isVer(s.ver)) { const v = String((await cliAsk(key, 'ver')) || '').replace(/^\s*>\s*/, '').trim(); if (isVer(v)) s.ver = v; }
  if (key === pk) renderRepeater();
}
/* ---------- bateria repeatera: typ ogniwa i próg alarmu ---------- */
let sheetApi = { open: () => {}, close: () => {} };
const volt = (mv) => nf(mv / 1000, 2);
function renderRptBatt() {
  const cal = rptCal(pk), st = sess(pk).status, c = contact(pk);
  $('rbSub').textContent = `${c ? c.name : 'repeater'} · ${nodeCode(pk, bytes())}`;
  $('rbTiles').innerHTML = `<div class="det"><span>Napięcie</span><b>${st ? volt(st.mv) + ' V' : '—'}</b></div><div class="det"><span>Poziom</span><b style="color:${st && rptLow(pk, st.mv) ? 'var(--mid)' : 'var(--good)'}">${st ? rptBattPct(pk, st.mv) + '%' : '—'}</b></div>`;
  $('rbTypes').innerHTML = RPT_CURVES.map((k) => `<button class="srow bk-opt" data-rbc="${k}" role="radio" aria-checked="${cal.curve === k}"><span class="bk-dot"></span><span class="sn"><b>${CURVES[k].name}</b><small>${CURVES[k].desc}</small></span></button>`).join('');
  if (document.activeElement !== $('rbAlarm')) $('rbAlarm').value = volt(cal.alarm) + ' V';
}
function saveRptAlarm() {
  const v = parseFloat($('rbAlarm').value.replace(',', '.')), cal = rptCal(pk);
  if (!(v >= 2 && v <= 5)) { toast('Próg alarmu: od 2,00 do 5,00 V'); return false; }
  setRptCal(pk, { curve: cal.curve, alarm: Math.round(v * 1000) });
  return true;
}
$('rpTiles').addEventListener('click', (e) => { if (e.target.closest('[data-rbat]')) { rbBad = false; $('rbAlarm').blur(); renderRptBatt(); sheetApi.open('sheetRptBatt'); } });
$('rbTypes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rbc]'); if (!b) return;
  const cal = rptCal(pk), k = b.dataset.rbc;
  setRptCal(pk, { curve: k, alarm: cal.alarm === rptAlarmDef(cal.curve) ? rptAlarmDef(k) : cal.alarm }); // próg domyślny idzie za typem ogniwa, własny zostaje
  rbBad = false; $('rbAlarm').blur(); renderRptBatt(); rpt.emit('change', pk);
});
$('rbAlarm').addEventListener('focus', () => { $('rbAlarm').value = $('rbAlarm').value.replace(/\s*V$/, ''); $('rbAlarm').select(); });
let rbBad = false;
$('rbAlarm').addEventListener('change', () => { rbBad = !saveRptAlarm(); if (rbBad) return; $('rbAlarm').blur(); renderRptBatt(); rpt.emit('change', pk); });
$('rbDone').addEventListener('click', () => { if (rbBad && !saveRptAlarm()) return; rbBad = false; sheetApi.close(); rpt.emit('change', pk); });
$('rpActs').addEventListener('click', (e) => { const b = e.target.closest('[data-ra]'); if (b && !b.disabled) act(b.dataset.ra); });

async function sendCmd(text) {
  text = text.trim();
  if (!text) return;
  $('rpCmd').value = '';
  try { await cli(pk, text); } catch (e) { toast('CLI: ' + e.message); }
}
$('rpCmdBtn').addEventListener('click', () => sendCmd($('rpCmd').value));
$('rpCmd').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendCmd($('rpCmd').value); });
$('rpQuick').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b && !$('rpCmdBtn').disabled) sendCmd(b.dataset.q); });
/* wylogowanie w aplikacji: pokazuje znowu logowanie, np. żeby z gościa przejść na admina (nowe hasło zastąpi zapamiętane) */
$('rpLogout').addEventListener('click', () => {
  const s = sess(pk);
  s.loggedIn = null; s.admin = false; s.role = null; busy = '';
  $('rpPass').value = '';
  renderRepeater();
  $('scr-repeater').querySelector('.scroll').scrollTop = 0;
  $('rpPass').focus();
  toast('Wylogowano — wpisz hasło i zaloguj się ponownie');
});
$('rpForget').addEventListener('click', async () => {
  if (!confirm('Usunąć ten repeater z listy i zapomnieć jego hasło?')) return;
  await removeMine(pk); go('repeatery');
});

$('rpNbSort').addEventListener('click', (e) => { const b = e.target.closest('[data-nbs]'); if (b) { store.set('nbSort', b.dataset.nbs); renderRepeater(); } });
/* ---------- filtr pakietów (firmware „Repeater SF6 + filtr”: fork jhuebert + nasza blokada po kluczu) ----------
   Komendy CLI forka: filter, filter list [n], filter stats, filter add …, filter enable|disable|del <n>, filter on|off,
   filter chan [add|del], filter ratelimit advert <h>; nasze: filter key [add|del|priv]. Odpowiedzi parsujemy z tekstu. */
const reEsc = (t) => t.replace(/[.*+?^$|\\()[\]{}]/g, '\\$&');
async function listPages(first, more) {    // strony listy: ostatnia linia „...” = kolejna strona od (ostatni indeks + 1)
  let r = typeof first === 'string' && first.startsWith('filter') ? await cliAsk(pk, first) : first.text, out = [];
  for (let guard = 0; guard < 12; guard++) {
    const lines = r.split('\n').filter(Boolean);
    const cont = lines.length && lines[lines.length - 1].trim() === '...';
    if (cont) lines.pop();
    out.push(...lines);
    const last = /^(\d+):/.exec((lines[lines.length - 1] || '').trim());
    if (!cont || !last) break;
    r = await cliAsk(pk, `${more} ${+last[1] + 1}`);
  }
  return out;
}
async function loadFilter() {
  const s = sess(pk), f = { at: Date.now(), rules: [], chans: [], keys: [], hits: {} };
  const st = await cliAsk(pk, 'filter');
  const m = /^(on|off); rules (\d+)\/(\d+); chans (\d+)\/(\d+); ratelimit advert (\d+)h/.exec(st);
  if (!m) { s.flt = { ok: false, at: Date.now(), msg: st }; renderRepeater(); return; }
  Object.assign(f, { ok: true, on: m[1] === 'on', maxRules: +m[3], rate: +m[6] });
  if (+m[2] > 0) {
    for (const l of await listPages('filter list', 'filter list')) {
      const x = /^(\d+): (disabled )?(drop|forward) ?(.*)$/.exec(l.trim());
      if (x) f.rules.push({ n: +x[1], on: !x[2], act: x[3], body: x[4] || '(wszystko)' });
    }
    const hs = await cliAsk(pk, 'filter stats');
    f.air = (/air:(\d+)s:(\d+)%/.exec(hs) || []).slice(1);
    for (const h of hs.matchAll(/ (\d+):(\d+)/g)) f.hits[h[1]] = +h[2];
  }
  let ch = await cliAsk(pk, 'filter chan');
  for (let guard = 0; guard < 6; guard++) {
    for (const c of ch.replace(/; next=\d+$/, '').split(' ')) { const y = /^(\d+):(.+):([0-9A-F]{2})$/i.exec(c); if (y) f.chans.push(y[2]); }
    const nx = /; next=(\d+)$/.exec(ch); if (!nx) break;
    ch = await cliAsk(pk, 'filter chan list ' + nx[1]);
  }
  const kh = await cliAsk(pk, 'filter key');
  f.keyOk = /^keys \d+\/\d+; priv (on|off)/.test(kh);
  if (f.keyOk) {
    f.priv = /priv on/.test(kh);
    for (const l of await listPages({ text: kh }, 'filter key list')) {
      const k = /^(\d+): ([0-9a-f]+) ?(.*)$/i.exec(l.trim());
      if (k) f.keys.push({ n: +k[1], hex: k[2].toLowerCase(), name: k[3] || '' });
    }
  }
  s.flt = f;
  renderRepeater();
}
const RULE_KINDS = [['nick', 'Nick na kanale (bot)'], ['chan', 'Cały kanał'], ['text', 'Treść wiadomości'], ['raw', 'Własne warunki (zaawansowane)']];
function renderFilter() {
  const s = sess(pk), f = s.flt;
  $('rpFltCard').hidden = !f;
  if (!f) return;
  $('rpFltAt').textContent = hhmm(f.at);
  if (!f.ok) {
    $('rpFlt').innerHTML = `<p class="empty">Ten repeater nie ma firmware z filtrem. Potrzebny jest „Repeater SF6 + filtr” (na razie w testach).</p>`;
    return;
  }
  const keep = {};
  for (const id of ['rpFltKind', 'rpFltChanSel', 'rpFltVal', 'rpFltRaw', 'rpFltKey', 'rpFltChan', 'rpFltPsk']) if ($(id)) keep[id] = $(id).value;
  const keepShadow = $('rpFltShadow') ? $('rpFltShadow').checked : false, keepExact = $('rpFltExact') ? $('rpFltExact').checked : true;
  const dis = !s.loggedIn || !s.admin || !R.connected || busy ? 'disabled' : '';
  const contacts = [...R.contacts.values()].filter((c) => c.type === 1 || c.type === 0).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const chanOpts = f.chans.filter((c) => c !== 'Public' || true).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  $('rpFlt').innerHTML = `
    <div class="seg" style="margin:8px 0;flex-wrap:wrap">
      <button data-fx="${f.on ? 'filter off' : 'filter on'}" class="${f.on ? 'on' : ''}" ${dis}>${f.on ? 'Filtr włączony' : 'Filtr wyłączony'}</button>
      <button data-rate="1" ${dis}>Limit advertów: ${f.rate ? f.rate + ' h' : 'wył.'}</button>
    </div>
    ${f.air && f.air.length ? `<p class="n-sub" style="font-size:12px;margin:0 0 6px">Zaoszczędzony czas nadawania: ${f.air[0]} s (${f.air[1]}%)</p>` : ''}
    <div class="row-head"><span class="label">REGUŁY (${f.rules.length}/${f.maxRules})</span></div>
    <div class="rxlog">${f.rules.length ? f.rules.map((r) => `<div class="rxrow" style="grid-template-columns:22px 1fr 44px 52px 52px;opacity:${r.on ? 1 : .55}">
        <span>${r.n}</span><span class="p" style="white-space:normal;word-break:break-all">${r.act === 'forward' ? '<b>próbna</b> ' : ''}${esc(r.body)}</span>
        <span class="t" title="trafienia">${f.hits[r.n] ?? 0}×</span>
        <button class="n-act" data-fx="filter ${r.on ? 'disable' : 'enable'} ${r.n}" ${dis}>${r.on ? 'Wył.' : 'Wł.'}</button>
        <button class="n-act" data-fx="filter del ${r.n}" data-confirm="Usunąć regułę ${r.n}: ${esc(r.body)}?" ${dis}>Usuń</button></div>`).join('')
      : '<p class="empty">Brak reguł — repeater przekazuje wszystko.</p>'}</div>
    <div class="row-head" style="margin-top:10px"><span class="label">NOWA REGUŁA</span></div>
    <div class="cli-in" style="margin-top:6px"><select id="rpFltKind" aria-label="Rodzaj reguły">${RULE_KINDS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="cli-in" style="margin-top:6px" id="rpFltRow"></div>
    <label class="n-sub" style="display:flex;gap:8px;align-items:center;margin:6px 0;font-size:12px"><input type="checkbox" id="rpFltShadow"> tryb próbny — tylko licz trafienia, przepuszczaj</label>
    <button class="btn primary" id="rpFltAdd" style="width:100%" ${dis}>Dodaj regułę</button>
    <p class="n-sub" style="margin:6px 0 10px;font-size:12px">Nick i treść rozróżniają wielkość liter. Działa tylko na kanałach z listy poniżej (repeater musi znać ich klucz). Pierwsza pasująca reguła decyduje.</p>
    <div class="row-head"><span class="label">ZABLOKOWANE KLUCZE${f.keyOk ? ` (${f.keys.length}/16)` : ''}</span></div>
    ${f.keyOk ? `<div class="rxlog">${f.keys.length ? f.keys.map((k) => {
        const c = contacts.find((x) => x.pubKey.startsWith(k.hex));
        return `<div class="rxrow" style="grid-template-columns:22px 1fr 52px"><span>${k.n}</span><span class="p">${esc(k.hex)} <b>${esc(k.name || (c ? c.name : ''))}</b></span><button class="n-act" data-fx="filter key del ${k.n}" data-confirm="Odblokować klucz ${esc(k.hex)}?" ${dis}>Usuń</button></div>`;
      }).join('') : '<p class="empty">Brak zablokowanych kluczy.</p>'}</div>
      <div class="cli-in" style="margin-top:6px"><input id="rpFltKey" list="rpFltContacts" placeholder="kontakt albo klucz hex" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn" id="rpFltKeyAdd" ${dis}>Zablokuj</button></div>
      <datalist id="rpFltContacts">${contacts.map((c) => `<option value="${esc(c.name)}">${esc(c.pubKey.slice(0, 8))}</option>`).join('')}</datalist>
      <div class="seg" style="margin:6px 0"><button data-fx="filter key priv ${f.priv ? 'off' : 'on'}" class="${f.priv ? 'on' : ''}" ${dis}>Też wiadomości prywatne: ${f.priv ? 'tak' : 'nie'}</button></div>
      <p class="n-sub" style="margin:0 0 10px;font-size:12px">Blokuje adverty i logowanie od tego klucza oraz jego wiadomości na kanałach z listy (po nazwie z advertu). Prywatne: tylko 1 bajt klucza — mogą trafić też inne osoby.</p>`
      : '<p class="empty">Ten firmware nie ma blokady po kluczu.</p>'}
    <div class="row-head"><span class="label">KANAŁY ODCZYTYWANE PRZEZ FILTR</span></div>
    <div class="chips" style="flex-wrap:wrap;margin:6px 0">${f.chans.map((c) => `<button data-fx="filter chan del ${esc(c)}" data-confirm="Usunąć kanał ${esc(c)} z filtra? Reguły z tym kanałem zostaną zaktualizowane." ${dis}>${esc(c)} ✕</button>`).join('') || '<span class="n-sub">brak</span>'}</div>
    <div class="cli-in"><input id="rpFltChan" placeholder="#kanał" autocapitalize="off" autocorrect="off" spellcheck="false"><input id="rpFltPsk" placeholder="klucz hex (tylko prywatny)" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn" id="rpFltChanAdd" ${dis}>Dodaj</button></div>`;
  for (const [id, v] of Object.entries(keep)) if ($(id)) $(id).value = v;
  $('rpFltShadow').checked = keepShadow;
  renderRuleRow(chanOpts, keep, keepExact);
}
function renderRuleRow(chanOpts, keep = {}, exact = true) {
  const k = $('rpFltKind').value, chanSel = `<select id="rpFltChanSel" aria-label="Kanał"><option value="">każdy kanał</option>${chanOpts}</select>`;
  $('rpFltRow').innerHTML = k === 'nick'
    ? `${chanSel}<input id="rpFltVal" placeholder="nick, np. DX Bot" spellcheck="false"><label class="n-sub" style="display:flex;gap:4px;align-items:center;font-size:12px"><input type="checkbox" id="rpFltExact" ${exact ? 'checked' : ''}>cały</label>`
    : k === 'chan' ? chanSel.replace('<option value="">każdy kanał</option>', '')
    : k === 'text' ? `${chanSel}<input id="rpFltVal" placeholder="tekst, np. ^BEACON" spellcheck="false">`
    : `<input id="rpFltRaw" placeholder="np. type=advert hops=[3,*]" autocapitalize="off" autocorrect="off" spellcheck="false">`;
  for (const id of ['rpFltChanSel', 'rpFltVal', 'rpFltRaw']) if ($(id) && keep[id] != null) $(id).value = keep[id];
}
function buildRule() {
  const k = $('rpFltKind').value, ch = $('rpFltChanSel') ? $('rpFltChanSel').value : '', v = ($('rpFltVal') ? $('rpFltVal').value : '').trim();
  const parts = [];
  if (k === 'raw') { const raw = $('rpFltRaw').value.trim(); if (!raw) throw new Error('Wpisz warunki reguły'); parts.push(raw); }
  else {
    if (ch) parts.push(`chan=${ch}`);
    if (k === 'chan' && !ch) throw new Error('Najpierw dodaj kanał do filtra');
    if (k === 'nick' || k === 'text') {
      if (!v) throw new Error(k === 'nick' ? 'Wpisz nick' : 'Wpisz tekst');
      if (v.includes('"')) throw new Error('Bez cudzysłowów');
      const pat = k === 'nick' ? ($('rpFltExact').checked ? `^${reEsc(v)}$` : reEsc(v)) : v;
      parts.push(`${k === 'nick' ? 'sender' : 'text'}="${pat}"`);
    }
  }
  if ($('rpFltShadow').checked) parts.push('action=forward');
  return 'filter add ' + parts.join(' ');
}
async function fltCmd(cmd) {
  busy = 'flt'; renderRepeater();
  try {
    const r = await cliAsk(pk, cmd);
    toast(/^Err/.test(r) ? r : r.replace(/^OK - /, 'OK: '));
    await loadFilter();
  } catch (e) { toast('Filtr: ' + e.message); }
  busy = ''; renderRepeater();
}
$('rpFlt').addEventListener('change', (e) => {
  if (e.target.id === 'rpFltKind') { const f = sess(pk).flt; renderRuleRow(f.chans.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')); }
});
$('rpFlt').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.fx) { if (b.dataset.confirm && !confirm(b.dataset.confirm)) return; fltCmd(b.dataset.fx); return; }
  if (b.dataset.rate) {
    const cur = sess(pk).flt.rate || 0;
    const h = prompt('Limit advertów: każdy węzeł przekazywany najwyżej raz na ile godzin? (0 = wyłączony, do 720)', String(cur || 12));
    if (h == null) return;
    if (!/^\d+$/.test(h.trim()) || +h > 720) return toast('Podaj liczbę godzin 0–720');
    fltCmd(`filter ratelimit advert ${+h}`);
    return;
  }
  if (b.id === 'rpFltAdd') { try { fltCmd(buildRule()); } catch (err) { toast(err.message); } }
  if (b.id === 'rpFltKeyAdd') {
    const v = $('rpFltKey').value.trim();
    const c = [...R.contacts.values()].find((x) => x.name === v);
    const hex = c ? c.pubKey.slice(0, 16) : v.toLowerCase();
    if (!/^([0-9a-f]{2}){1,32}$/.test(hex)) return toast('Wybierz kontakt z listy albo wpisz klucz hex (parzysta liczba znaków)');
    fltCmd(`filter key add ${hex.slice(0, 16)}`);
  }
  if (b.id === 'rpFltChanAdd') {
    const name = $('rpFltChan').value.trim(), psk = $('rpFltPsk').value.trim().toLowerCase();
    if (!name || /[\s,="]/.test(name)) return toast('Nazwa kanału bez spacji, przecinków i cudzysłowów');
    if (!name.startsWith('#') && !psk && name !== 'Public') return toast('Kanał prywatny wymaga klucza (32 albo 64 znaki hex); kanał z # nie');
    if (psk && !/^([0-9a-f]{32}|[0-9a-f]{64})$/.test(psk)) return toast('Klucz: 32 albo 64 znaki hex');
    fltCmd(`filter chan add ${name}${psk ? ' ' + psk : ''}`);
  }
});

rpt.on('change', () => { if (current() === 'repeater') renderRepeater(); if (current() === 'repeatery') renderRepeatery(); });
rpt.on('cli', (key) => { if (current() === 'repeater' && key === pk) renderCli(); });
export { addMine };
