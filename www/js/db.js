/* MeshSpeed — historia wiadomości na telefonie (IndexedDB, tylko lokalnie).
 * Rozmowa ma klucz: 'ch:<nr kanału>' dla kanałów albo 'dm:<klucz publiczny>' dla wiadomości prywatnych i roomów. */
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
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function addMsg(m) {
  const db = await open();
  const id = await req(db.transaction('msgs', 'readwrite').objectStore('msgs').add(m));
  m.id = id;
  return m;
}
export async function putMsg(m) {
  const db = await open();
  await req(db.transaction('msgs', 'readwrite').objectStore('msgs').put(m));
}
export async function getMsgs(conv, limit = 200) {
  const db = await open();
  const idx = db.transaction('msgs').objectStore('msgs').index('conv');
  const all = await req(idx.getAll(IDBKeyRange.bound([conv, 0], [conv, Infinity])));
  return all.slice(-limit);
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
