# Dwa radia z kanałami w innej kolejności: nazwy i historia nie mogą się zamieniać + migracja starych kluczy ch:<nr>
import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8778', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
errors = []
A = "{0:['Public','8b3387e9c5cdea6ac9e5edbaa115cd72'],1:['#test','11223344556677889900aabbccddeeff'],2:['#bot','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']}"
B = "{0:['Public','8b3387e9c5cdea6ac9e5edbaa115cd72'],1:['#bot','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],2:['#test','11223344556677889900aabbccddeeff']}"
def chs(pg, m):
    return pg.evaluate("import('./js/chat.js').then(m => [...m.C.convs.values()].filter(c => c.kind==='ch' && !c.gone).map(c => c.idx+'='+c.title+'('+c.key.slice(3,7)+')').sort().join(', '))")
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844})
        ctx.add_init_script(path='tests/mock-ble.js')
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.type+':'+m.text) if m.type in ('error','warning') else None)
        pg.goto('http://localhost:8778/index.html'); pg.wait_for_selector('.dev')
        # stara baza: rozmowa ch:1 (#test) z wiadomością, zapisana starym kluczem
        pg.evaluate("""new Promise(res => { const r = indexedDB.open('meshspeed', 1); r.onupgradeneeded = () => { const db = r.result; const m = db.createObjectStore('msgs', { keyPath: 'id', autoIncrement: true }); m.createIndex('conv', ['conv','ts']); db.createObjectStore('convs', { keyPath: 'key' }); };
          r.onsuccess = () => { const t = r.result.transaction(['msgs','convs'],'readwrite'); t.objectStore('convs').put({key:'ch:1', kind:'ch', title:'#test', idx:1, unread:0, lastTs:Date.now(), lastText:'stara'}); t.objectStore('msgs').add({conv:'ch:1', ts:Date.now()-5000, from:'Ala', text:'stara wiadomość #test', mine:false}); t.oncomplete = res; }; })""")
        pg.reload(); pg.wait_for_selector('.dev')
        pg.evaluate(f"window.__setChannels({A})")
        pg.evaluate("import('./js/radio.js').then(m => { window.__ready = 0; m.radio.on('ready', () => window.__ready++); })")
        pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        print('RADIO A:', chs(pg, 0))
        hist = pg.evaluate("import('./js/db.js').then(m => m.getMsgs('ch:11223344556677889900aabbccddeeff')).then(a => a.map(x => x.text))")
        print('HISTORIA #test po migracji:', hist)
        pg.evaluate(f"window.__setChannels({B})")
        pg.evaluate("import('./js/chat.js').then(m => m.reloadChannels())"); pg.wait_for_timeout(1500)  # drugie radio: inna kolejność kanałów
        print('STAN:', pg.evaluate('window.__ready'), pg.evaluate("import('./js/ble.js').then(m => m.ble.state)"), pg.evaluate("import('./js/radio.js').then(m => m.R.connected)"), pg.evaluate("import('./js/chat.js').then(m => [...m.C.channels.values()].map(c => c.idx + c.name).join())"))
        print('RADIO B:', chs(pg, 0))
        t = pg.evaluate("import('./js/chat.js').then(m => m.C.convs.get('ch:11223344556677889900aabbccddeeff'))")
        assert t['title'] == '#test' and t['idx'] == 2, t
        # duplikat #test (miejsca 1 i 3) — usunięcie duplikatu nie kasuje historii
        pg.evaluate("window.__setChannels({0:['Public','8b3387e9c5cdea6ac9e5edbaa115cd72'],1:['#test','11223344556677889900aabbccddeeff'],3:['#test','11223344556677889900aabbccddeeff']})")
        pg.evaluate("import('./js/chat.js').then(m => m.reloadChannels())"); pg.wait_for_timeout(1000)
        pg.evaluate("import('./js/chat.js').then(m => m.removeChannel(3, true))"); pg.wait_for_timeout(1000)
        n = pg.evaluate("import('./js/db.js').then(m => m.getMsgs('ch:11223344556677889900aabbccddeeff')).then(a => a.length)")
        print('PO USUNIĘCIU DUPLIKATU wiadomości #test:', n, '| kanały:', chs(pg, 0)); assert n >= 1
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
