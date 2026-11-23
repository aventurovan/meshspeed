/* MeshSpeed — „Kanały w radiu”: lista kanałów zapisanych w radiu (z duplikatami), dodawanie (#hashtag, prywatny, Public) i usuwanie. */
import { R } from './radio.js';
import { chat, C, addChannel, removeChannel, hashtagSecret, channelKind, PUBLIC_SECRET, setKeepDays, KEEP_DAYS } from './chat.js';
import { shareChannel } from './ui-setup.js';
import { $, esc } from './util.js';

let toast = alert, current = () => '';
export function initKanalyUi(o) { ({ toast, current } = o); }
let sheets = { open: () => {}, close: () => {} }, chIdx = -1;
export function initKanalySheets(o) { sheets = o; }
let type = 'hashtag';
const KIND = { public: 'publiczny', hashtag: 'hashtag', private: 'prywatny' };

export function renderKanaly() {
  const max = (R.dev && R.dev.maxChannels) || 8, list = [...C.channels.values()].sort((a, b) => a.idx - b.idx);
  $('khLabel').textContent = `KANAŁY · ${list.length} z ${max} miejsc`;
  $('khList').innerHTML = !R.connected ? '<p class="empty">Połącz radio, żeby zarządzać kanałami.</p>'
    : list.length ? list.map((c) => `<div class="node"><span class="code">${c.idx}</span><span class="n-mid"><span class="n-name">${esc(c.name)}</span>
      <span class="n-sub">${KIND[channelKind(c)]}${c.dupOf != null ? ` · <span style="color:var(--bad)">duplikat kanału nr ${c.dupOf}</span>` : ''}</span></span>
      <button class="n-more" data-khmore="${c.idx}" aria-label="Opcje kanału ${esc(c.name)}">⋯</button></div>`).join('')
    : '<p class="empty">W radiu nie ma kanałów.</p>';
  for (const b of $('khType').children) b.classList.toggle('on', b.dataset.kt === type);
  $('khKeyRow').hidden = type !== 'private';
  $('khName').hidden = type === 'public';
  $('khName').placeholder = type === 'hashtag' ? '#nazwa' : 'Nazwa kanału';
  $('khHint').textContent = type === 'hashtag' ? 'Kanał otwarty: każdy, kto doda ten sam #hashtag, jest w tym kanale. Klucz wynika z nazwy.'
    : type === 'private' ? 'Kanał zamknięty: rozmawiają tylko osoby z tym samym kluczem. Wylosuj klucz i przekaż go znajomym (przycisk „Klucz” przy kanale).'
      : C.channels.size && [...C.channels.values()].some((c) => c.secret === PUBLIC_SECRET) ? 'Kanał Public jest już w radiu.' : 'Wspólny kanał wszystkich użytkowników MeshCore.';
  $('khAdd').disabled = !R.connected;
}
chat.on('channels', () => { if (current() === 'kanaly') renderKanaly(); });

$('khType').addEventListener('click', (e) => { const b = e.target.closest('[data-kt]'); if (b) { type = b.dataset.kt; renderKanaly(); } });
$('khGen').addEventListener('click', () => { $('khKey').value = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join(''); });
$('khAdd').addEventListener('click', async () => {
  try {
    let name, key;
    if (type === 'public') { name = 'Public'; key = PUBLIC_SECRET; }
    else if (type === 'hashtag') {
      name = $('khName').value.trim().toLowerCase().replace(/\s+/g, '-');
      if (!name) throw new Error('podaj nazwę, np. #test');
      if (!name.startsWith('#')) name = '#' + name;
      if (!/^#[a-z0-9ąćęłńóśźż_-]{1,30}$/.test(name)) throw new Error('nazwa: litery, cyfry, - i _ (bez spacji)');
      key = await hashtagSecret(name);
    } else {
      name = $('khName').value.trim();
      key = $('khKey').value.trim().toLowerCase().replace(/[^0-9a-f]/g, '');
      if (!name) throw new Error('podaj nazwę kanału');
    }
    $('khAdd').disabled = true;
    const idx = await addChannel(name, key);
    toast(`Dodano ${name} (miejsce ${idx})`);
    $('khName').value = ''; $('khKey').value = '';
  } catch (e) { toast(e.message); }
  renderKanaly();
});
/* ---------- opcje kanału (⋯): udostępnianie, klucz, czas przechowywania historii, usunięcie ---------- */
const KEEP_TXT = { 0: 'zawsze', 7: '7 dni', 30: '30 dni', 90: '90 dni' };
function openChannel(idx) {
  const c = C.channels.get(idx);
  if (!c) return;
  chIdx = idx;
  const conv = C.convs.get(c.key), keep = (conv && conv.keepDays) || 0;
  $('chName').textContent = c.name;
  $('chRows').innerHTML = `<div class="r"><span class="k">Typ</span><span class="v">${KIND[channelKind(c)]}</span></div><div class="r"><span class="k">Miejsce w radiu</span><span class="v">${c.idx}${c.dupOf != null ? ` (duplikat kanału nr ${c.dupOf})` : ''}</span></div>`
    + `<div class="r"><span class="k">Trzymaj wiadomości<small>starsze są usuwane z telefonu automatycznie</small></span><select id="chKeep" aria-label="Trzymaj wiadomości">${KEEP_DAYS.map((d) => `<option value="${d}" ${d === keep ? 'selected' : ''}>${KEEP_TXT[d]}</option>`).join('')}</select></div>`;
  $('chActs').innerHTML = `<button class="row-btn" data-cha="share">Udostępnij kanał (kod QR)</button>`
    + (channelKind(c) === 'private' ? '<button class="row-btn" data-cha="key">Kopiuj klucz</button>' : '')
    + '<button class="row-btn danger" data-cha="del">Usuń kanał z radia</button>';
  sheets.open('sheetChannel');
}
$('khList').addEventListener('click', (e) => { const m = e.target.closest('[data-khmore]'); if (m) openChannel(+m.dataset.khmore); });
$('chRows').addEventListener('change', async (e) => {
  if (e.target.id !== 'chKeep') return;
  const c = C.channels.get(chIdx), days = +e.target.value;
  if (!c) return;
  if (days && !confirm(`Usuwać z telefonu wiadomości kanału ${c.name} starsze niż ${KEEP_TXT[days]}? Starsze wiadomości znikną od razu i nie da się ich przywrócić.`)) { e.target.value = String((C.convs.get(c.key) || {}).keepDays || 0); return; }
  const n = await setKeepDays(c.key, days);
  toast(days ? `Wiadomości ${c.name}: ${KEEP_TXT[days]}${n ? ` (usunięto ${n})` : ''}` : `Wiadomości ${c.name}: bez limitu`);
});
$('chActs').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cha]'), c = C.channels.get(chIdx);
  if (!b || !c) return;
  if (b.dataset.cha === 'share') return shareChannel(c);
  if (b.dataset.cha === 'key') { try { await navigator.clipboard.writeText(c.secret); toast('Skopiowano klucz kanału'); } catch { toast(c.secret); } return; }
  if (!confirm(`Usunąć kanał ${c.name} z radia?${c.dupOf != null ? '' : ' Historia tego kanału na telefonie też zostanie usunięta.'}`)) return;
  sheets.close();
  try { await removeChannel(c.idx, true); toast(`Usunięto ${c.name}`); } catch (err) { toast(err.message); }
  renderKanaly();
});
