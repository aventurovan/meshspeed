/* MeshSpeed — Mapper: ustawienia mapowania (jak w Mapperze SF6) i dziennik sesji. */
import { mapper, M, mapCfg, setMapCfg, ANT, MNT, carList, carAdd, carRemove, hitBeep, repName, keepScreen } from './mapper.js';
import { R } from './radio.js';
import { $, esc, store } from './util.js';

let o = { toast: () => {}, open: () => {}, close: () => {} };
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

export function initMapCfg(opts) {
  o = { ...o, ...opts };
  $('mpCfgBtn').addEventListener('click', () => { render(); o.open('sheetMapCfg'); });
  $('mpLogBtn').addEventListener('click', () => { renderLog(); o.open('sheetMapLog'); });
  $('sheetMapCfg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mc]');
    if (b) { const k = b.dataset.mc, on = b.getAttribute('aria-checked') !== 'true'; setMapCfg({ [k]: on }); if (k === 'hitBeep' && on) hitBeep(true); return render(); }
    const d = e.target.closest('[data-car-del]'); if (d) { carRemove(d.dataset.carDel); return render(); }
    if (e.target.closest('#mcCarAdd')) { try { const k = carAdd($('mcCarKey').value); o.toast(`Wykluczono CAR RPT ${k.toUpperCase()} — jego odpowiedzi nie będą zapisywane`); render(); } catch (err) { o.toast(err.message); } }
  });
  $('sheetMapCfg').addEventListener('change', (e) => {
    const s = e.target.closest('[data-mcs]'); if (s) { setMapCfg({ [s.dataset.mcs]: +s.value }); return; }
    const n = e.target.closest('[data-mcn]'); if (n) { setMapCfg({ [n.dataset.mcn]: +n.value }); render(); }
  });
  $('mlChips').innerHTML = [['all', 'Wszystkie'], ['err', 'Błędy'], ['disc', 'DISC'], ['srv', 'SRV'], ['sys', 'SYS']].map(([k, l]) => `<button data-lf="${k}">${l}</button>`).join('');
  $('mlChips').addEventListener('click', (e) => { const b = e.target.closest('[data-lf]'); if (b) { logFilter = b.dataset.lf; renderLog(); } });
  $('mlCopy').addEventListener('click', async () => { const t = M.log.map((l) => `${new Date(l.ts).toLocaleTimeString('pl-PL')} ${l.kind ? `[${KIND[l.kind]}] ` : ''}${l.msg}`).join('\n'); try { await navigator.clipboard.writeText(t); o.toast('Dziennik skopiowany'); } catch { o.toast('Nie udało się skopiować'); } });
  $('mlClear').addEventListener('click', () => { M.log.length = 0; renderLog(); });
  mapper.on('log', () => { if (!$('sheetMapLog').hidden) renderLog(); });
  void R; void store;
}
