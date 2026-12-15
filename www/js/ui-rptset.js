/* MeshSpeed — „Ustawienia repeatera”: wszystkie ustawienia repeatera MeshCore (v1.18–1.19) przez zdalne CLI, tylko admin.
 * Odczyt pole po polu (każde pytanie to podróż przez sieć), wartości w pamięci sesji repeatera.
 * Przełączniki i wybory czekają na „Zapisz”; okno edycji zapisuje od razu wszystkie zmiany. Do repeatera idą tylko zmienione. */
import { R } from './radio.js';
import { sess, cli, cliAsk } from './repeater.js';
import { phoneFix } from './mapper.js';
import { $, esc, nf, ago, store } from './util.js';
import { saveFile } from './savefile.js';

let go = () => {}, toast = alert, current = () => '', open = () => {}, close = () => {};
export function initRptSet(o) { ({ go, toast, current, open, close } = o); }

const BW = ['7.8', '10.4', '15.6', '20.8', '31.25', '41.7', '62.5', '125', '250', '500'];
const BW_SHOW = ['31.25', '62.5', '125', '250'];
const LOOP = [['off', 'wył.'], ['minimal', 'minimal'], ['moderate', 'moderate'], ['strict', 'strict']];
const strip = (r) => String(r == null ? '' : r).replace(/^\s*>\s?/, '').trim();
const bad = (r) => /^(\?\?|error|err\b|unknown|unsupported|can't find|gps provider not found|board not supported)/i.test(strip(r)) || /not supported/i.test(r || '');
const okR = (r) => /^\s*>?\s*(ok|on\b|off\b|password now)/i.test(r || '');
const onOff = (r) => /^on/i.test(strip(r));
/* status GPS (1.18: „on, active, fix, 7 sats”; 1.19: „on, active, 7 sats 2m ago, periodic (300s)”) po polsku */
const DUR = (t) => t.replace(/^(\d+)s$/, '$1 s').replace(/^(\d+)m$/, '$1 min').replace(/^(\d+)h$/, '$1 h');
export function gpsPl(txt) {
  const parts = strip(txt).split(/,\s*/).slice(1);
  const out = [];
  for (const p of parts) {
    let m;
    if (p === 'active') out.push('aktywny');
    else if (p === 'waiting') out.push('czeka na odczyt');
    else if (p === 'inactive' || p === 'deactivated') out.push('nieaktywny');
    else if (p === 'off(hw)') out.push('wyłączony sprzętowo');
    else if (p === 'no fix') out.push('bez fixa');
    else if (p === 'fix') out.push('fix');
    else if ((m = p.match(/^(\d+) sats? (\S+) ago$/))) out.push(`${m[1]} sat., fix ${DUR(m[2])} temu`);
    else if ((m = p.match(/^(\d+) sats?$/))) out.push(`${m[1]} sat.`);
    else if (p === 'continuous') out.push('ciągły');
    else if ((m = p.match(/^periodic \((\d+)s\)$/))) out.push(`co ${DUR(+m[1] % 3600 === 0 ? m[1] / 3600 + 'h' : +m[1] % 60 === 0 ? m[1] / 60 + 'm' : m[1] + 's')}`);
    else out.push(p);
  }
  return out.join(' · ');
}
/* odmowy repeatera po polsku (1.19: hasła admina, gościa i tylko do odczytu muszą się różnić) */
export function errPl(t) {
  const s = strip(t);
  const who = { admin: 'admina', guest: 'gościa', ro: 'tylko do odczytu' };
  const m = s.match(/must differ from (\w+) and (\w+) passwords/i);
  if (m) return `hasło musi być inne niż hasło ${who[m[1]] || m[1]} i ${who[m[2]] || m[2]}`;
  if (/invalid policy/i.test(s)) return 'nieprawidłowa wartość';
  if (/bad chars/i.test(s)) return 'niedozwolone znaki';
  return s;
}
const num = (r) => { const v = parseFloat(strip(r)); return Number.isFinite(v) ? v : null; };

/* pola: get → wartość; set(v) → polecenie; show(v) → tekst w wierszu */
const F = {
  name: { label: 'Nazwa', get: 'get name', parse: strip, set: (v) => `set name ${v}`, show: (v) => v, edit: 'text', max: 31 },
  loc: { label: 'Lokalizacja', get: ['get lat', 'get lon'], parse: (a, b) => ({ lat: num(a), lon: num(b) }), set: (v) => [`set lat ${v.lat}`, `set lon ${v.lon}`], show: (v) => (v.lat || v.lon ? `${nf(v.lat, 4).replace(',', '.')}, ${nf(v.lon, 4).replace(',', '.')}` : 'brak'), edit: 'loc' },
  owner: { label: 'Właściciel', get: 'get owner.info', parse: strip, set: (v) => `set owner.info ${v.replace(/\n/g, '|')}`, show: (v) => v || '—', edit: 'text', max: 119 },
  radio: { label: 'Radio', get: 'get radio', parse: (r) => { const [f, bw, sf, cr] = strip(r).split(','); return { f: +f, bw: String(+bw), sf: +sf, cr: +cr }; }, set: (v) => `set radio ${v.f},${v.bw},${v.sf},${v.cr}`, show: (v) => `${v.f.toFixed(3)} MHz · ${v.bw} kHz · SF${v.sf} · 4/${v.cr}`, edit: 'radio', reboot: true },
  tx: { label: 'Moc TX', get: 'get tx', parse: num, set: (v) => `set tx ${v}`, show: (v) => `${v} dBm`, edit: 'num', min: -9, max: 30, unit: 'dBm' },
  af: { label: 'Airtime factor', get: 'get af', parse: num, set: (v) => `set af ${v}`, show: (v) => String(v), edit: 'num', min: 0, max: 9, step: 0.1 },
  repeat: { label: 'Repeat', get: 'get repeat', parse: onOff, set: (v) => `set repeat ${v ? 'on' : 'off'}`, edit: 'toggle' },
  fmax: { label: 'Maks. skoków floodu', get: 'get flood.max', parse: num, set: (v) => `set flood.max ${v}`, show: String, edit: 'num', min: 0, max: 64 },
  loop: { label: 'Wykrywanie pętli', get: 'get loop.detect', parse: strip, set: (v) => `set loop.detect ${v}`, edit: 'seg', opts: LOOP },
  adv: { label: 'Advert lokalny', get: 'get advert.interval', parse: num, set: (v) => `set advert.interval ${v}`, show: (v) => (v ? `co ${v} min` : 'wył.'), edit: 'num', min: 0, max: 240, unit: 'min', hint: '0 albo 60–240' },
  fadv: { label: 'Advert flood', get: 'get flood.advert.interval', parse: num, set: (v) => `set flood.advert.interval ${v}`, show: (v) => (v ? `co ${v} h` : 'wył.'), edit: 'num', min: 0, max: 168, unit: 'h', hint: '0 albo 3–168' },
  advloc: { label: 'Lokalizacja w advercie', get: 'get advert.loc', parse: strip, set: (v) => `set advert.loc ${v}`, edit: 'seg', opts: [['none', 'brak'], ['prefs', 'z ustawień'], ['share', 'z GPS']] },
  fmaxadv: { label: 'Skoki advertu flood', get: 'get flood.max.advert', parse: num, set: (v) => `set flood.max.advert ${v}`, show: String, edit: 'num', min: 0, max: 64 },
  pass: { label: 'Hasło admina', parse: () => '', set: (v) => `password ${v}`, show: () => '••••••', edit: 'pass', noget: true },
  guest: { label: 'Hasło gościa', get: 'get guest.password', parse: strip, set: (v) => `set guest.password ${v}`, show: (v) => (v ? '•'.repeat(Math.min(8, v.length)) : 'brak'), edit: 'pass' },
  rop: { label: 'Hasło tylko do odczytu', get: 'get ro.password', parse: strip, set: (v) => (v ? `set ro.password ${v}` : 'set ro.password'), show: (v) => (v ? '•'.repeat(Math.min(8, v.length)) : 'brak'), edit: 'pass' },
  ro: { label: 'Goście tylko do odczytu', get: 'get allow.read.only', parse: onOff, set: (v) => `set allow.read.only ${v ? 'on' : 'off'}`, edit: 'toggle' },
  psave: { label: 'Oszczędzanie energii', get: 'powersaving', parse: onOff, set: (v) => `powersaving ${v ? 'on' : 'off'}`, edit: 'toggle' },
  gps: { label: 'GPS', get: 'gps', parse: (r) => ({ on: /^on/i.test(strip(r)) && !/deactivated/i.test(r), txt: strip(r) }), set: (v) => `gps ${v.on ? 'on' : 'off'}`, edit: 'gps', reread: true },
  boot: { label: 'Ostatni start', get: ['get pwrmgt.bootreason', 'get pwrmgt.bootmv'], parse: (a, b) => ({ why: strip(a).replace(/^Reset:\s*/, '').replace(/; Shutdown:\s*/, ' · '), mv: bad(b) ? null : num(b) }), show: (v) => [v.why, v.mv ? `${nf(v.mv / 1000, 2)} V` : ''].filter(Boolean).join(' · '), edit: 'none' },
  pub: { label: 'Klucz publiczny', get: 'get public.key', parse: strip, show: (v) => `${v.slice(0, 8)}…${v.slice(-4)}`, edit: 'copy' },
  cad: { label: 'CAD', get: 'get cad', parse: onOff, set: (v) => `set cad ${v ? 'on' : 'off'}`, edit: 'toggle' },
  rxgain: { label: 'Wzmocnienie RX', get: 'get radio.rxgain', parse: onOff, set: (v) => `set radio.rxgain ${v ? 'on' : 'off'}`, edit: 'toggle' },
  ithr: { label: 'Próg zakłóceń', get: 'get int.thresh', parse: num, set: (v) => `set int.thresh ${v}`, show: (v) => `${v} dB`, edit: 'num', min: 0, max: 255, unit: 'dB' },
  rxd: { label: 'Opóźnienie RX', get: 'get rxdelay', parse: num, set: (v) => `set rxdelay ${v}`, show: String, edit: 'num', min: 0, max: 20, step: 0.1 },
  txd: { label: 'Opóźnienie TX flood', get: 'get txdelay', parse: num, set: (v) => `set txdelay ${v}`, show: String, edit: 'num', min: 0, max: 2, step: 0.1 },
  dtxd: { label: 'Opóźnienie TX direct', get: 'get direct.txdelay', parse: num, set: (v) => `set direct.txdelay ${v}`, show: String, edit: 'num', min: 0, max: 2, step: 0.1 },
  agc: { label: 'Reset AGC', get: 'get agc.reset.interval', parse: num, set: (v) => `set agc.reset.interval ${v}`, show: (v) => (v ? `co ${v} s` : 'wył.'), edit: 'num', min: 0, max: 1020, unit: 's', step: 4 },
};
const SECTIONS = [
  ['base', 'PODSTAWOWE', 'Podstawowe', ['name', 'loc', 'owner']],
  ['radio', 'RADIO', 'Radio', ['radio', 'tx', 'af']],
  ['fwd', 'PRZEKAZYWANIE', 'Przekazywanie', ['repeat', 'fmax', 'loop']],
  ['adv', 'ADVERTY', 'Adverty', ['adv', 'fadv', 'fmaxadv', 'advloc']],
  ['acc', 'DOSTĘP', 'Dostęp', ['pass', 'guest', 'rop', 'ro']],
  ['reg', 'REGION', 'Region', []],
  ['pwr', 'ZASILANIE I GPS', 'Zasilanie i GPS', ['psave', 'gps', 'boot']],
  ['svc', 'SERWIS', 'Serwis', ['pub']],
  ['rx', 'ODBIORNIK', 'Odbiornik', ['cad', 'rxgain', 'ithr', 'rxd', 'txd', 'dtxd', 'agc']],
  ['temp', 'TYMCZASOWE RADIO', 'Tymczasowe radio', []],
  ['key', 'KLUCZ PRYWATNY', 'Klucz prywatny', []],
];
const FIXED = ['base', 'radio']; // zawsze rozwinięte i czytane przy wejściu
const SEC = Object.fromEntries(SECTIONS.map(([id, , , ks]) => [id, ks]));
const reads = (id) => SEC[id].filter((k) => !F[k].noget);
const readable = (id) => reads(id).length > 0 || id === 'reg';

let pk = null, S = null, saving = false, edit = null;
/* stan ustawień repeatera: wartości i czasy odczytu sekcji zapisane na telefonie (bez zmian czekających na zapis) */
const st = () => {
  const s = sess(pk);
  if (!s.set) {
    const c = (store.get('rptSet', {}) || {})[pk] || {};
    if (c.v && ('guest' in c.v || 'rop' in c.v)) { delete c.v.guest; delete c.v.rop; const all = store.get('rptSet', {}) || {}; all[pk] = c; store.set('rptSet', all); } // sprzątanie po starszych wersjach
    s.set = { v: c.v || {}, miss: c.miss || {}, err: {}, pend: {}, regions: c.regions ?? null, secAt: c.secAt || {}, open: c.open || [], busy: {}, temp: c.temp || { f: 869.618, bw: '62.5', sf: 8, cr: 8, min: 30 } };
  }
  return s.set;
};
function persist(P = pk, X = S) {
  const all = store.get('rptSet', {}) || {};
  all[P] = { v: { ...X.v, pass: undefined, guest: undefined, rop: undefined }, // żadne hasło repeatera nie zostaje w pamięci aplikacji
    miss: X.miss, regions: X.regions, secAt: X.secAt, open: X.open, temp: X.temp };
  store.set('rptSet', all);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const val = (k) => (k in S.pend ? S.pend[k] : S.v[k]);
const isOpen = (id) => FIXED.includes(id) || S.open.includes(id);

export function openRptSet(key) {
  pk = key; S = st();
  go('rptset');
  render();
  for (const id of FIXED) loadSec(id);
  for (const id of S.open) if (!S.secAt[id] && readable(id)) loadSec(id);
}
export const renderRptSet = () => { if (pk) { S = st(); render(); } };

/* ---------- odczyt: sekcja po sekcji (polecenia do repeatera i tak idą po kolei) ---------- */
async function loadSec(id) {
  const S = st(), P = pk;
  if (S.busy[id] || !readable(id)) return;
  const ks = reads(id), b = (S.busy[id] = { done: 0, total: ks.length + (id === 'reg' ? 1 : 0) });
  let got = 0;
  if (P === pk) render();
  for (const k of ks) {
    const f = F[k];
    try {
      const gets = Array.isArray(f.get) ? f.get : [f.get];
      const rs = [];
      for (const g of gets) rs.push(await cliAsk(P, g, 15000));
      if (bad(rs[0])) { S.miss[k] = true; delete S.v[k]; }
      else { S.v[k] = f.parse(...rs); delete S.miss[k]; delete S.err[k]; }
      got++;
    } catch (e) { S.err[k] = e.message; }
    b.done++; if (P === pk) render();
  }
  if (id === 'reg') {
    try { const r = await cliAsk(P, 'region', 15000); S.regions = bad(r) ? false : parseRegions(r); got++; } catch { /* zostaje stara lista */ }
    b.done++;
  }
  delete S.busy[id];
  if (got) S.secAt[id] = Date.now();
  persist(P, S); if (P === pk) render();
}
function parseRegions(r) {
  const out = [];
  for (const line of String(r).split('\n')) {
    const m = /^(\s*)(\S+?)(\^)?(\s+F)?\s*$/.exec(line.replace(/^>\s?/, ''));
    if (!m || m[2] === '*' || m[2] === '>') continue;
    out.push({ name: m[2], home: !!m[3], flood: !!m[4], depth: m[1].length });
  }
  return out;
}

/* ---------- zapis ---------- */
async function save() {
  const keys = Object.keys(S.pend).filter((k) => !same(S.pend[k], S.v[k]) || F[k].noget);
  if (!keys.length) { S.pend = {}; render(); return; }
  if (keys.includes('radio') && !confirm('Nowe parametry radia działają po restarcie repeatera. Jeśli nie zgadzają się z siecią SF6, repeater zniknie z sieci i będzie go można zmienić tylko przez USB. Zapisać?')) return;
  saving = true; render();
  const done = [], fail = [];
  for (const k of keys) {
    const f = F[k], v = S.pend[k];
    try {
      const cmds = [].concat(f.set(v));
      for (const c of cmds) { const r = await cliAsk(pk, c, 20000); if (!okR(r)) throw new Error(errPl(r) || 'brak potwierdzenia'); }
      if (!f.noget) S.v[k] = v;
      if (f.reread) { try { await new Promise((r) => setTimeout(r, 1500)); const nv = f.parse(await cliAsk(pk, f.get, 15000)); if (nv && nv.on === v.on) S.v[k] = nv; } catch { /* zostaje zapisana wartość */ } }
      delete S.pend[k]; done.push(k);
    } catch (e) { fail.push(`${f.label}: ${e.message}`); }
    render();
  }
  saving = false; persist();
  if (done.includes('name') || done.includes('loc')) {
    const c = R.contacts.get(pk); if (c && done.includes('name')) c.name = S.v.name;
    try { await cli(pk, 'advert'); } catch { /* bez advertu */ }
  }
  render();
  if (fail.length) toast('Nie zapisano — ' + fail.join('; '));
  else toast(done.length === 1 ? `Zapisano: ${F[done[0]].label.toLowerCase()}` : `Zapisano ${done.length} ${done.length < 5 ? 'zmiany' : 'zmian'}`);
  if (done.includes('radio') && confirm('Uruchomić repeater ponownie, żeby zastosować nowe radio?')) { try { await cli(pk, 'reboot'); toast('Wysłano polecenie restartu'); } catch (e) { toast(e.message); } }
}

/* ---------- działania od razu ---------- */
async function run(cmd, msg, check = okR) {
  saving = true; render();
  try { const r = await cliAsk(pk, cmd, 20000); if (!check(r)) throw new Error(errPl(r) || 'brak potwierdzenia'); if (msg) toast(msg); return r; }
  catch (e) { toast(e.message); return null; }
  finally { saving = false; render(); }
}
async function regionOp(cmd) {
  const r = await run(cmd, '', (x) => /^\s*>?\s*ok/i.test(x || '') || /home is now|default scope is now/i.test(x || ''));
  if (r == null) return;
  await run('region save', 'Region zapisany');
  try { S.regions = parseRegions(await cliAsk(pk, 'region', 15000)); S.secAt.reg = Date.now(); persist(); } catch { /* nic */ }
  render();
}

/* ---------- widok ---------- */
const CH = '<span class="rs-ch" aria-hidden="true">›</span>';
function row(k, last) {
  const f = F[k];
  if (S.miss[k]) return '';
  const has = k in S.v || f.noget, v = val(k), changed = k in S.pend && (!same(S.pend[k], S.v[k]) || f.noget);
  const cls = `r rs-r${changed ? ' rs-chg' : ''}`;
  const shown = !has ? (S.err[k] ? 'brak odpowiedzi' : '…') : null;
  if (f.edit === 'toggle') return `<div class="${cls}"><span class="k">${f.label}</span>${has ? `<button class="switch" role="switch" aria-checked="${!!v}" aria-label="${esc(f.label)}" data-rst="${k}" ${saving ? 'disabled' : ''}></button>` : `<span class="v">${shown}</span>`}</div>`;
  if (f.edit === 'gps') return `<div class="${cls}"><span class="k">GPS${has && v.txt && v.on ? `<small>${esc(gpsPl(v.txt))}</small>` : ''}</span>${has ? `<button class="switch" role="switch" aria-checked="${!!v.on}" aria-label="GPS" data-rst="gps" ${saving ? 'disabled' : ''}></button>` : `<span class="v">${shown}</span>`}</div>${has && S.v.gps && S.v.gps.on ? `<button class="r rs-r row-btn" data-rsa="gpsloc"><span class="k">Lokalizacja z GPS</span>${CH}</button>` : ''}`;
  if (f.edit === 'seg') return `<div class="${cls} rs-seg"><span class="k">${f.label}</span>${has ? `<div class="seg rs-segs">${f.opts.map(([o, l]) => `<button data-rsg="${k}" data-v="${o}" class="${v === o ? 'on' : ''}" ${saving ? 'disabled' : ''}>${l}</button>`).join('')}</div>` : `<span class="v">${shown}</span>`}</div>`;
  if (f.edit === 'radio') {
    const r2 = (l, t) => `<${has && !saving ? 'button' : 'div'} class="${cls}${has && !saving ? ' row-btn' : ''}" ${has && !saving ? 'data-rse="radio"' : ''}><span class="k">${l}</span><span class="v">${esc(t)}</span>${has && !saving ? CH : ''}</${has && !saving ? 'button' : 'div'}>`;
    return r2('Częstotliwość', has ? `${v.f.toFixed(3)} MHz` : shown) + r2('BW · SF · CR', has ? `${v.bw} kHz · SF${v.sf} · 4/${v.cr}` : shown);
  }
  const txt = has ? f.show(v) : shown;
  const click = f.edit !== 'none' && has && !saving;
  return `<${click ? 'button' : 'div'} class="${cls}${click ? ' row-btn' : ''}" ${click ? `data-rse="${k}"` : ''}><span class="k">${f.label}</span><span class="v">${esc(txt)}</span>${click && f.edit !== 'copy' ? CH : ''}</${click ? 'button' : 'div'}>`;
}
const REF = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
function secBody(id) {
  if (id === 'reg') {
    if (S.regions === false) return '<div class="card rows"><div class="r"><span class="k muted">Ten firmware nie ma regionów</span></div></div>';
    return `<div class="card rs-reg">${(S.regions || []).map((r) => `<button class="rs-chip${r.home ? ' on' : ''}" data-rsr="${esc(r.name)}" ${saving ? 'disabled' : ''}>${esc(r.name)}</button>`).join('')}${S.regions ? `<button class="rs-chip rs-add" data-rsa="regadd" ${saving ? 'disabled' : ''}>+ Dodaj</button>` : '<span class="muted small">…</span>'}</div>`;
  }
  if (id === 'temp') {
    const tr = S.temp;
    return `<div class="card rows"><button class="r rs-r row-btn" data-rse="temp"><span class="k">Częstotliwość</span><span class="v">${tr.f.toFixed(3)} MHz</span>${CH}</button><button class="r rs-r row-btn" data-rse="temp"><span class="k">BW · SF · CR</span><span class="v">${tr.bw} kHz · SF${tr.sf} · 4/${tr.cr}</span>${CH}</button><button class="r rs-r row-btn" data-rse="tempmin"><span class="k">Czas</span><span class="v">${tr.min} min</span>${CH}</button><button class="r rs-r row-btn rs-act" data-rsa="temp" ${saving ? 'disabled' : ''}><span class="k" style="color:var(--accent)">Przełącz tymczasowo</span></button></div>`;
  }
  if (id === 'key') return `<div class="card rows"><button class="r rs-r row-btn rs-act" data-rsa="export" ${saving ? 'disabled' : ''}><span class="k">Eksportuj klucz</span></button><button class="r rs-r row-btn rs-act" data-rsa="key" ${saving ? 'disabled' : ''}><span class="k" style="color:var(--bad)">Importuj klucz</span></button></div>`;
  const rows = SEC[id].map((k) => row(k)).join('');
  return `<div class="card rows">${rows}${id === 'svc' ? `<button class="r rs-r row-btn rs-act" data-rsa="clear" ${saving ? 'disabled' : ''}><span class="k">Wyczyść statystyki</span></button><button class="r rs-r row-btn rs-act" data-rsa="off" ${saving ? 'disabled' : ''}><span class="k" style="color:var(--bad)">Wyłącz repeater</span></button>` : ''}</div>`;
}
const secWhen = (id) => (S.busy[id] ? `odczytuję ${S.busy[id].done + 1 > S.busy[id].total ? S.busy[id].total : S.busy[id].done + 1}/${S.busy[id].total}…` : S.secAt[id] ? ago(S.secAt[id]) : readable(id) ? 'nie odczytano' : '');
function render() {
  if (!pk || current() !== 'rptset') return;
  const c = R.contacts.get(pk);
  $('rsetSub').textContent = `${(c && c.name) || 'repeater'} · admin`;
  const any = Object.keys(S.busy).length > 0;
  $('rsReload').disabled = any || saving;
  const h = [];
  for (const [id, T] of SECTIONS) {
    if (!isOpen(id)) continue;
    const fixed = FIXED.includes(id);
    h.push(`<div class="rs-sh"><button class="rs-st" ${fixed ? 'disabled' : `data-rsc="${id}"`}>${T}<span class="rs-when${S.busy[id] ? ' busy' : ''}">${secWhen(id)}</span></button>${readable(id) ? `<button class="rs-ref" data-rsl="${id}" aria-label="Odczytaj ${T.toLowerCase()}" ${S.busy[id] || saving ? 'disabled' : ''}>${REF}</button>` : ''}</div>${secBody(id)}`);
  }
  const rest = SECTIONS.filter(([id]) => !isOpen(id));
  if (rest.length) h.push(`<span class="label">POZOSTAŁE</span><div class="card rows">${rest.map(([id, , name]) => `<button class="r rs-r row-btn rs-coll" data-rso="${id}"><span class="k">${name}</span><span class="v rs-when">${secWhen(id)}</span><span class="rs-ch" aria-hidden="true">⌄</span></button>`).join('')}</div>`);
  $('rsetBody').innerHTML = h.join('');
  const n = Object.keys(S.pend).filter((k) => !same(S.pend[k], S.v[k]) || F[k].noget).length;
  $('rsBar').hidden = !n;
  $('rsBarN').textContent = `${n} ${n === 1 ? 'zmiana' : n < 5 ? 'zmiany' : 'zmian'}`;
  $('rsSave').disabled = saving; $('rsSave').textContent = saving ? 'Zapisuję…' : 'Zapisz';
}

/* ---------- okno edycji ---------- */
function segHtml(id, opts, on) { return `<div class="seg rs-segs" data-rss="${id}">${opts.map(([o, l]) => `<button data-v="${o}" class="${String(o) === String(on) ? 'on' : ''}">${l}</button>`).join('')}</div>`; }
function radioForm(v, warn) {
  const bws = BW_SHOW.includes(v.bw) ? BW_SHOW : [...BW_SHOW, v.bw].sort((a, b) => a - b);
  return `<label class="rs-lab">Częstotliwość (MHz)<input id="rsF" class="search" inputmode="decimal" value="${v.f.toFixed(3)}"></label>
    <span class="rs-lab">BW (kHz)</span>${segHtml('bw', bws.map((b) => [b, b]), v.bw)}
    <span class="rs-lab">SF</span>${segHtml('sf', [6, 7, 8, 9, 10, 11, 12].map((x) => [x, x]), v.sf)}
    <span class="rs-lab">CR</span>${segHtml('cr', [5, 6, 7, 8].map((x) => [x, '4/' + x]), v.cr)}
    ${warn ? '<p class="banner">Po zapisie repeater zniknie z sieci SF6</p>' : ''}`;
}
function openEdit(k) {
  if (k === 'pub') { navigator.clipboard && navigator.clipboard.writeText(S.v.pub).then(() => toast('Klucz publiczny skopiowany'), () => {}); return; }
  edit = k;
  let title, body, btn = 'Zapisz w repeaterze';
  if (k === 'temp') { title = 'Tymczasowe radio'; body = radioForm(S.temp, false); btn = 'Gotowe'; }
  else if (k === 'tempmin') { title = 'Czas tymczasowego radia'; body = `<label class="rs-lab">Minuty<input id="rsIn" class="search" inputmode="numeric" value="${S.temp.min}"></label>`; btn = 'Gotowe'; }
  else {
    const f = F[k], v = val(k);
    title = f.label;
    if (f.edit === 'text') body = `<input id="rsIn" class="search" value="${esc(v || '')}" maxlength="${f.max}" autocapitalize="off" spellcheck="false">`;
    else if (f.edit === 'pass') body = `<input id="rsIn" class="search" type="text" value="${k !== 'pass' ? esc(v || '') : ''}" maxlength="15" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${k === 'pass' ? 'Nowe hasło admina' : 'puste = bez hasła'}">`;
    else if (f.edit === 'num') body = `<label class="rs-lab">${f.unit || ''}${f.hint ? ` · ${f.hint}` : ''}<input id="rsIn" class="search" inputmode="decimal" value="${v}"></label>`;
    else if (f.edit === 'loc') body = `<div class="grid2"><label class="rs-lab">Szerokość<input id="rsLat" class="search" inputmode="decimal" value="${v.lat || ''}"></label><label class="rs-lab">Długość<input id="rsLon" class="search" inputmode="decimal" value="${v.lon || ''}"></label></div><button class="btn" id="rsPhone">Pozycja telefonu</button>`;
    else if (f.edit === 'radio') body = radioForm(v, true);
  }
  $('rsEdTitle').textContent = title; $('rsEdBody').innerHTML = body; $('rsEdGo').textContent = btn;
  open('sheetRsEdit');
  const i = $('rsIn'); if (i) setTimeout(() => i.focus(), 50);
}
function segVal(id) { const b = $('rsEdBody').querySelector(`[data-rss="${id}"] .on`); return b ? b.dataset.v : null; }
function readRadio() {
  const f = parseFloat(String($('rsF').value).replace(',', '.'));
  if (!(f >= 150 && f <= 2500)) throw new Error('częstotliwość poza zakresem');
  return { f: Math.round(f * 1000) / 1000, bw: segVal('bw'), sf: +segVal('sf'), cr: +segVal('cr') };
}
async function editDone() {
  const k = edit;
  try {
    if (k === 'temp') { Object.assign(S.temp, readRadio()); persist(); close(); render(); return; }
    if (k === 'tempmin') { const m = parseInt($('rsIn').value, 10); if (!(m > 0 && m <= 1440)) throw new Error('podaj od 1 do 1440 minut'); S.temp.min = m; persist(); close(); render(); return; }
    const f = F[k];
    let v;
    if (f.edit === 'text') { v = $('rsIn').value.trim(); if (k === 'name' && (!v || new TextEncoder().encode(v).length > 31)) throw new Error('nazwa: od 1 do 31 bajtów'); }
    else if (f.edit === 'pass') { v = $('rsIn').value; if (k === 'pass' && !v) throw new Error('wpisz nowe hasło'); if (/\s/.test(v)) throw new Error('hasło bez spacji'); }
    else if (f.edit === 'num') {
      v = parseFloat(String($('rsIn').value).replace(',', '.'));
      if (!Number.isFinite(v) || v < f.min || v > f.max) throw new Error(`wartość od ${f.min} do ${f.max}`);
      if (k === 'adv' && v > 0 && v < 60) throw new Error('advert lokalny: 0 albo 60–240 min');
      if (k === 'fadv' && v > 0 && v < 3) throw new Error('advert flood: 0 albo 3–168 h');
      if (!f.step || f.step === 1) v = Math.round(v);
    } else if (f.edit === 'loc') {
      const lat = parseFloat(String($('rsLat').value).replace(',', '.')), lon = parseFloat(String($('rsLon').value).replace(',', '.'));
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error('złe współrzędne');
      v = { lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 };
    } else if (f.edit === 'radio') v = readRadio();
    S.pend[k] = v;
    close();
    await save();
  } catch (e) { toast(e.message); }
}

/* ---------- zdarzenia ---------- */
document.addEventListener('click', async (e) => {
  if (current() !== 'rptset' || !pk) return;
  const t = e.target.closest('[data-rst],[data-rsg],[data-rse],[data-rsa],[data-rsr],[data-rso],[data-rsc],[data-rsl],[data-rss] button,#rsSave,#rsUndo,#rsReload,#rsEdGo,#rsPhone');
  if (!t) return;
  if (t.closest('[data-rss]')) { for (const b of t.parentNode.children) b.classList.toggle('on', b === t); return; }
  if (t.dataset.rst) { const k = t.dataset.rst, cur = val(k); S.pend[k] = k === 'gps' ? { ...cur, on: !cur.on } : !cur; if (same(S.pend[k], S.v[k])) delete S.pend[k]; render(); return; }
  if (t.dataset.rsg) { const k = t.dataset.rsg; S.pend[k] = t.dataset.v; if (same(S.pend[k], S.v[k])) delete S.pend[k]; render(); return; }
  if (t.dataset.rse) { openEdit(t.dataset.rse); return; }
  if (t.dataset.rso) { const id = t.dataset.rso; if (!S.open.includes(id)) S.open.push(id); persist(); render(); loadSec(id); return; }
  if (t.dataset.rsc) { S.open = S.open.filter((x) => x !== t.dataset.rsc); persist(); render(); return; }
  if (t.dataset.rsl) { loadSec(t.dataset.rsl); return; }
  if (t.dataset.rsr) {
    const name = t.dataset.rsr, r = (S.regions || []).find((x) => x.name === name);
    if (r && !r.home && confirm(`Ustawić „${name}” jako region domowy repeatera?`)) return regionOp(`region home ${name}`);
    if (r && confirm(`Usunąć region „${name}” z repeatera?`)) return regionOp(`region remove ${name}`);
    return;
  }
  const id = t.id || t.dataset.rsa;
  if (id === 'rsSave') save();
  if (id === 'rsUndo') { S.pend = {}; render(); }
  if (id === 'rsReload') { S.err = {}; for (const [sid] of SECTIONS) if (isOpen(sid)) loadSec(sid); }
  if (id === 'rsEdGo') editDone();
  if (id === 'rsPhone') { t.disabled = true; const p = await phoneFix(); t.disabled = false; if (!p) return toast('Brak pozycji telefonu'); $('rsLat').value = p.lat.toFixed(5); $('rsLon').value = p.lon.toFixed(5); }
  if (id === 'regadd') { const n = (prompt('Nazwa nowego regionu (np. Beskidy):') || '').trim(); if (n) { if (/\s|,/.test(n)) return toast('Nazwa bez spacji i przecinków'); regionOp(`region put ${n}`); } }
  if (id === 'gpsloc') { if (await run('gps setloc', 'Lokalizacja repeatera ustawiona z GPS')) { try { S.v.loc = F.loc.parse(await cliAsk(pk, 'get lat', 15000), await cliAsk(pk, 'get lon', 15000)); } catch { /* nic */ } render(); } }
  if (id === 'clear' && confirm('Wyczyścić statystyki repeatera (liczniki pakietów, czas w eterze)?')) run('clear stats', 'Statystyki wyczyszczone', (r) => /ok/i.test(r || ''));
  if (id === 'off' && confirm('Wyłączyć repeater? Włączysz go tylko na miejscu (przycisk albo zasilanie).') && confirm('Na pewno wyłączyć repeater?')) { try { await cli(pk, 'poweroff'); toast('Wysłano polecenie wyłączenia'); } catch (err) { toast(err.message); } }
  if (id === 'temp') {
    const tr = S.temp;
    if (confirm(`Przełączyć repeater na ${tr.f.toFixed(3)} MHz · ${tr.bw} kHz · SF${tr.sf} · 4/${tr.cr} na ${tr.min} min? W tym czasie nie będzie słyszał sieci SF6.`)) run(`tempradio ${tr.f},${tr.bw},${tr.sf},${tr.cr},${tr.min}`, `Tymczasowe radio na ${tr.min} min`, (r) => /ok/i.test(r || ''));
  }
  if (id === 'export') {
    if (!confirm('Klucz prywatny to tożsamość repeatera — kto go ma, może podszyć się pod ten repeater. Pobrać go i zapisać?')) return;
    const r = await run('get prv.key', '', (x) => /^[0-9a-f]{128}$/i.test(strip(x)) || bad(x));
    if (r == null) return;
    if (bad(r)) return toast('Firmware tego repeatera oddaje klucz tylko przez USB — potrzebny firmware SF6 z eksportem klucza');
    const c = R.contacts.get(pk), name = ((c && c.name) || 'repeater').replace(/[^\p{L}\p{N}_-]+/gu, '_');
    const text = JSON.stringify({ app: 'MeshSpeed', kind: 'repeater-key', name: (c && c.name) || '', pubKey: S.v.pub || pk, prvKey: strip(r).toLowerCase(), created: new Date().toISOString() }, null, 1);
    try { const w = await saveFile(`klucz-${name}-${new Date().toISOString().slice(0, 10)}.json`, text, 'application/json', 'Klucz repeatera'); if (w === 'downloaded') toast('Klucz zapisany w pobranych'); if (w === 'shared') toast('Wybierz, gdzie zapisać klucz'); }
    catch { toast('Nie udało się zapisać klucza'); } // klucza prywatnego nie kopiujemy do schowka — czytają go inne aplikacje
    return;
  }
  if (id === 'key') {
    let hex = (prompt('Klucz prywatny repeatera (128 znaków hex albo zawartość pliku klucza):') || '').trim();
    try { const j = JSON.parse(hex); if (j && j.prvKey) hex = j.prvKey; } catch { /* sam klucz */ }
    hex = hex.toLowerCase();
    if (!hex) return;
    if (!/^[0-9a-f]{128}$/.test(hex)) return toast('Klucz musi mieć 128 znaków hex');
    if (!confirm('Repeater dostanie nową tożsamość po restarcie — zmieni się jego klucz publiczny i kod w sieci. Kontynuować?')) return;
    const r = await run(`set prv.key ${hex}`, '', (x) => /^\s*>?\s*ok/i.test(x || ''));
    if (r && confirm(`Klucz przyjęty. ${strip(r).replace(/^OK,?\s*/i, '')}\nUruchomić repeater ponownie?`)) { try { await cli(pk, 'reboot'); toast('Wysłano polecenie restartu'); } catch (err) { toast(err.message); } }
  }
});
