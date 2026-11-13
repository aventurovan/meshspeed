/* MeshSpeed — „Kanały w radiu”: lista kanałów zapisanych w radiu (z duplikatami), dodawanie (#hashtag, prywatny, Public) i usuwanie. */
import { R } from './radio.js';
import { chat, C, addChannel, removeChannel, hashtagSecret, channelKind, PUBLIC_SECRET } from './chat.js';
import { $, esc } from './util.js';

let toast = alert, current = () => '';
export function initKanalyUi(o) { ({ toast, current } = o); }
let type = 'hashtag';
const KIND = { public: 'publiczny', hashtag: 'hashtag', private: 'prywatny' };

export function renderKanaly() {
  const max = (R.dev && R.dev.maxChannels) || 8, list = [...C.channels.values()].sort((a, b) => a.idx - b.idx);
  $('khLabel').textContent = `KANAŁY · ${list.length} z ${max} miejsc`;
  $('khList').innerHTML = !R.connected ? '<p class="empty">Połącz radio, żeby zarządzać kanałami.</p>'
    : list.length ? list.map((c) => `<div class="node"><span class="code">${c.idx}</span><span class="n-mid"><span class="n-name">${esc(c.name)}</span>
      <span class="n-sub">${KIND[channelKind(c)]}${c.dupOf != null ? ` · <span style="color:var(--bad)">duplikat kanału nr ${c.dupOf}</span>` : ''}</span></span>
      ${channelKind(c) === 'private' ? `<button class="n-act" data-khcopy="${c.idx}" style="background:var(--chip);color:var(--text)">Klucz</button>` : ''}
      <button class="n-act" data-khdel="${c.idx}" style="background:#3A1E1A;color:var(--bad)">Usuń</button></div>`).join('')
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
$('khList').addEventListener('click', async (e) => {
  const d = e.target.closest('[data-khdel]'), k = e.target.closest('[data-khcopy]');
  if (k) {
    const c = C.channels.get(+k.dataset.khcopy);
    try { await navigator.clipboard.writeText(c.secret); toast('Skopiowano klucz kanału'); } catch { toast(c.secret); }
    return;
  }
  if (!d) return;
  const c = C.channels.get(+d.dataset.khdel);
  if (!c) return;
  if (!confirm(`Usunąć kanał ${c.name} z radia?${c.dupOf != null ? '' : ' Historia tego kanału na telefonie też zostanie usunięta.'}`)) return;
  try { await removeChannel(c.idx, true); toast(`Usunięto ${c.name}`); } catch (err) { toast(err.message); }
  renderKanaly();
});
