/* MeshSpeed — ekrany Moje repeatery i szczegóły repeatera (etap 3). */
import { R } from './radio.js';
import { nodeCode } from './protocol.js';
import { rpt, sess, myList, addMine, removeMine, savedPassword, login, status, telemetry, neighbours, cli, floodPath } from './repeater.js';
import { secureNative } from './secrets.js';
import { $, esc, nf, ago, uptime, plural, store } from './util.js';

let go = () => {}, toast = alert, current = () => '';
export function initRepeaterUi(o) { ({ go, toast, current } = o); }

const bytes = () => (R.dev && R.dev.pathBytes) || 2;
const contact = (pk) => R.contacts.get(pk);
const snrCol = (s) => (s >= 5 ? 'var(--good)' : s >= 0 ? 'var(--mid)' : 'var(--bad)');
const hhmm = (ts) => new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
const pathTxt = (c) => (!c ? '' : c.outPathLen < 0 ? 'trasa: flood' : c.outPathLen === 0 ? 'bezpośrednio' : `${c.outPathLen & 63} ${plural(c.outPathLen & 63, 'hop', 'hopy', 'hopów')}`);

/* ---------- lista ---------- */
export function renderRepeatery() {
  const mine = myList();
  $('rlSub').textContent = secureNative ? 'hasła w bezpiecznym magazynie telefonu' : 'hasła w pamięci przeglądarki';
  $('rlList').innerHTML = mine.length ? mine.map((pk) => {
    const c = contact(pk), s = sess(pk), st = s.status;
    const sub = st ? `${nf(st.mv / 1000, 2)} V · działa ${uptime(st.uptime)} · status ${hhmm(s.statusAt)}` : c ? `advert ${c.lastAdvert ? ago(c.lastAdvert * 1000) : '—'} · ${pathTxt(c)}` : 'brak w kontaktach radia';
    return `<div class="node click" data-rp="${pk}"><span class="code">${nodeCode(pk, bytes())}</span><span class="n-mid"><span class="n-name">${esc(c ? c.name : 'nieznany')}</span><span class="n-sub">${esc(sub)}</span></span>${s.loggedIn ? `<span class="pill">${s.admin ? 'Admin' : 'Gość'}</span>` : ''}</div>`;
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
  pk = key; busy = '';
  go('repeater');
  $('rpPass').value = (await savedPassword(pk)) || '';
  renderRepeater();
  const s = sess(pk);
  if (!s.loggedIn && $('rpPass').value && R.connected) doLogin(true); // zapisane hasło — logujemy od razu
}

const ACTS = [['status', 'Odśwież status'], ['tel', 'Telemetria'], ['nb', 'Sąsiedzi'], ['advert', 'Wyślij advert'], ['path', 'Resetuj ścieżkę'], ['reboot', 'Restart']];
const QUICK = ['get radio', 'get name', 'get tx', 'get af', 'get repeat', 'get flood.max', 'ver', 'clock', 'neighbors'];
$('rpQuick').innerHTML = QUICK.map((q) => `<button data-q="${q}">${q}</button>`).join('');

export function renderRepeater() {
  if (!pk) return;
  const c = contact(pk), s = sess(pk), st = s.status;
  $('rpName').textContent = c ? c.name : nodeCode(pk, bytes());
  $('rpSub').textContent = `${nodeCode(pk, bytes())} · ${c ? (c.type === 3 ? 'room' : 'repeater') : 'nieznany'}${c ? ' · ' + pathTxt(c) : ''}`;
  $('rpRole').hidden = !s.loggedIn;
  $('rpRole').textContent = s.admin ? 'Admin' : 'Gość';
  $('rpLogin').hidden = !!s.loggedIn;
  $('rpLoginBtn').disabled = busy === 'login' || !R.connected;
  $('rpLoginBtn').textContent = busy === 'login' ? 'Loguję…' : 'Zaloguj';
  const tiles = st
    ? [['Bateria', nf(st.mv / 1000, 2) + ' V'], ['Działa', uptime(st.uptime)], ['Szum', String(st.noise).replace('-', '−')],
      ['Odebrane', st.recv.toLocaleString('pl-PL')], ['Wysłane', st.sent.toLocaleString('pl-PL')], ['Kolejka', String(st.queue)],
      ['Ostatni SNR', nf(st.snr, 1)], ['Eter (nad.)', uptime(st.air)], ['Błędy', String(st.errors)]]
    : [['Status', s.loggedIn ? (busy === 'status' ? 'pobieram…' : '—') : 'zaloguj się']];
  $('rpTiles').innerHTML = tiles.map(([k, v]) => `<div class="det"><span>${k}</span><b>${esc(v)}</b></div>`).join('') + (s.statusAt ? `<div class="det"><span>Odczyt</span><b>${hhmm(s.statusAt)}</b></div>` : '');
  $('rpActs').innerHTML = ACTS.map(([k, l]) => `<button class="btn${k === 'reboot' ? ' warnbtn' : ''}" data-ra="${k}" ${(!s.loggedIn && k !== 'path') || busy || !R.connected ? 'disabled' : ''}>${busy === k ? 'Czekam…' : l}</button>`).join('');
  const nb = s.neighbours;
  $('rpNbCard').hidden = !nb;
  if (nb) {
    const by = store.get('nbSort', 'snr');
    $('rpNbAt').innerHTML = `${nb.list.length} z ${nb.total}${nb.loading ? ' · pobieram…' : ''} · ${hhmm(nb.at)}`;
    $('rpNbSort').innerHTML = [['snr', 'SNR'], ['time', 'czas'], ['name', 'nazwa']].map(([k, l]) => `<button data-nbs="${k}" class="${by === k ? 'on' : ''}">${l}</button>`).join('');
    const sorted = nb.list.slice().sort(by === 'time' ? (a, b) => a.ago - b.ago : by === 'name' ? (a, b) => (a.name || a.code).localeCompare(b.name || b.code, 'pl') : (a, b) => b.snr - a.snr);
    $('rpNb').innerHTML = sorted.length ? sorted.map((n) => `<div class="rxrow" style="grid-template-columns:52px 1fr 90px 60px"><span>${n.code}</span><span class="p">${esc(n.name || '—')}</span><span class="t">${ago(Date.now() - n.ago * 1000)}</span><span class="s" style="color:${snrCol(n.snr)}">${nf(n.snr, 2)}</span></div>`).join('') : '<p class="empty">Repeater nie słyszał jeszcze sąsiadów.</p>';
  }
  $('rpTelCard').hidden = !s.telemetry;
  if (s.telemetry) {
    $('rpTelAt').textContent = hhmm(s.telemetryAt);
    $('rpTel').innerHTML = s.telemetry.length ? s.telemetry.map((x) => `<div class="r"><span class="k">${esc(x.name)}${x.ch > 1 ? ` <small>kanał ${x.ch}</small>` : ''}</span><span class="v">${esc(typeof x.value === 'number' ? nf(x.value, x.value % 1 ? 2 : 0) : x.value)} ${esc(x.unit)}</span></div>`).join('') : '<p class="empty">Brak danych telemetrii.</p>';
  }
  renderCli();
}
function renderCli() {
  const s = sess(pk), el = $('rpCli');
  el.innerHTML = s.cli.length ? s.cli.map((l) => `<span class="${l.dir === 'out' ? 'o' : l.dir === 'in' ? 'i' : 'e'}">${l.dir === 'out' ? '&gt; ' : ''}${esc(l.text)}</span>`).join('')
    : `<span class="e" style="color:var(--muted)">${s.loggedIn && s.admin ? 'Wpisz polecenie albo wybierz z listy poniżej.' : 'CLI wymaga zalogowania jako administrator.'}</span>`;
  el.scrollTop = el.scrollHeight;
  const ok = s.loggedIn && s.admin && R.connected;
  $('rpCmdBtn').disabled = !ok; $('rpCmd').disabled = !ok;
}

async function doLogin(auto) {
  busy = 'login'; renderRepeater();
  try {
    await login(pk, $('rpPass').value, $('rpRemember').checked);
    busy = '';
    toast(sess(pk).admin ? 'Zalogowano jako administrator' : 'Zalogowano jako gość');
    await act('status');
  } catch (e) { busy = ''; renderRepeater(); if (!auto || e.message !== 'repeater nie odpowiedział') toast('Logowanie: ' + e.message); }
}
$('rpLoginBtn').addEventListener('click', () => doLogin(false));

async function act(k) {
  if (k === 'reboot' && !confirm('Uruchomić repeater ponownie? Przez chwilę nie będzie przekazywał pakietów.')) return;
  busy = k; renderRepeater();
  try {
    if (k === 'path') { await floodPath(pk); toast('Ścieżka skasowana — następne zapytanie pójdzie floodem'); }
    if (k === 'status') await status(pk);
    if (k === 'tel') await telemetry(pk);
    if (k === 'nb') await neighbours(pk);
    if (k === 'advert') { await cli(pk, 'advert'); toast('Wysłano polecenie advert'); }
    if (k === 'reboot') { await cli(pk, 'reboot'); toast('Wysłano polecenie restartu'); }
  } catch (e) { toast(e.message); }
  busy = ''; renderRepeater();
}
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
$('rpForget').addEventListener('click', async () => {
  if (!confirm('Usunąć ten repeater z listy i zapomnieć jego hasło?')) return;
  await removeMine(pk); go('repeatery');
});

$('rpNbSort').addEventListener('click', (e) => { const b = e.target.closest('[data-nbs]'); if (b) { store.set('nbSort', b.dataset.nbs); renderRepeater(); } });
rpt.on('change', () => { if (current() === 'repeater') renderRepeater(); if (current() === 'repeatery') renderRepeatery(); });
rpt.on('cli', (key) => { if (current() === 'repeater' && key === pk) renderCli(); });
export { addMine };
