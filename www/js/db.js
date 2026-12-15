/* MeshSpeed — historia wiadomości na telefonie (IndexedDB, tylko lokalnie).
 * Rozmowa ma klucz: 'ch:<klucz kanału 32 hex>' dla kanałów (wcześniej 'ch:<nr miejsca w radiu>') albo 'dm:<klucz publiczny>' dla wiadomości prywatnych i roomów. */
const DB = 'meshspeed', VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      const m = db.createObjectStore('msgs', { keyPath: 'id', autoIncrement: true });
      m.createIndex('conv', ['conv', 'ts']);
      db.createObjectStore('convs', { keyPath: 'key' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); }; // następne wywołanie spróbuje otworzyć bazę od nowa
  });
  return dbp;
}

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/* zapis czekamy do zatwierdzenia transakcji — iOS potrafi uśpić aplikację zaraz po odebraniu wiadomości w tle */
/* Nasłuch zakończenia transakcji podpinamy PRZED zapisem (Safari potrafi zatwierdzić transakcję, zanim kod wróci z await),
   a po 3 s puszczamy dalej — zawieszony zapis nie może zatrzymać pobierania wiadomości z radia. */
const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); setTimeout(res, 3000); });
export async function addMsg(m) {
  const db = await open();
  const t = db.transaction('msgs', 'readwrite');
  const fin = done(t);
  m.id = await req(t.objectStore('msgs').add(m));
  await fin;
  return m;
}
export async function putMsg(m) {
  const db = await open();
  await req(db.transaction('msgs', 'readwrite').objectStore('msgs').put(m));
}
export async function getMsgs(conv, limit = 200) {
  const db = await open();
  const idx = db.transaction('msgs').objectStore('msgs').index('conv');
  // kursor od najnowszych: czytamy tylko tyle, ile trzeba (wcześniej cała historia kanału przy każdym powiadomieniu)
  return new Promise((res, rej) => {
    const out = [], c = idx.openCursor(IDBKeyRange.bound([conv, 0], [conv, Infinity]), 'prev');
    c.onsuccess = () => { const cur = c.result; if (cur && out.length < limit) { out.push(cur.value); cur.continue(); } else res(out.reverse()); };
    c.onerror = () => rej(c.error);
  });
}
export async function getConvs() {
  const db = await open();
  return req(db.transaction('convs').objectStore('convs').getAll());
}
export async function putConv(c) {
  const db = await open();
  await req(db.transaction('convs', 'readwrite').objectStore('convs').put(c));
}
export async function clearAll() {
  const db = await open();
  const t = db.transaction(['msgs', 'convs'], 'readwrite');
  t.objectStore('msgs').clear(); t.objectStore('convs').clear();
  await new Promise((r) => { t.oncomplete = r; });
}
/* usunięcie rozmowy razem z jej wiadomościami (przy usuwaniu kanału) */
export async function delConv(key, withMsgs = true) {
  const db = await open();
  const t = db.transaction(['msgs', 'convs'], 'readwrite');
  t.objectStore('convs').delete(key);
  if (withMsgs) {
    const idx = t.objectStore('msgs').index('conv');
    const r = idx.openCursor(IDBKeyRange.bound([key, 0], [key, Infinity]));
    r.onsuccess = () => { const c = r.result; if (c) { c.delete(); c.continue(); } };
  }
  await new Promise((res) => { t.oncomplete = res; t.onerror = res; });
}

/* przeniesienie rozmowy pod nowy klucz (z wiadomościami) — migracja kanałów z numeru miejsca na klucz kanału */
export async function renameConv(oldKey, conv) {
  const db = await open();
  const t = db.transaction(['msgs', 'convs'], 'readwrite');
  t.objectStore('convs').delete(oldKey);
  t.objectStore('convs').put(conv);
  const r = t.objectStore('msgs').index('conv').openCursor(IDBKeyRange.bound([oldKey, 0], [oldKey, Infinity]));
  r.onsuccess = () => { const c = r.result; if (c) { const m = c.value; m.conv = conv.key; c.update(m); c.continue(); } };
  await new Promise((res) => { t.oncomplete = res; t.onerror = res; });
}

/* usunięcie wiadomości rozmowy starszych niż `before` (ms) — automatyczne kasowanie historii kanału; zwraca liczbę usuniętych */
export async function pruneMsgs(key, before) {
  const db = await open();
  const t = db.transaction('msgs', 'readwrite');
  let n = 0;
  const r = t.objectStore('msgs').index('conv').openCursor(IDBKeyRange.bound([key, 0], [key, before], false, true));
  r.onsuccess = () => { const c = r.result; if (c) { c.delete(); n++; c.continue(); } };
  await new Promise((res) => { t.oncomplete = res; t.onerror = res; });
  return n;
}
