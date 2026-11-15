# Dwa równoległe odczyty kanałów (np. połączenie + dodanie kanału) nie mogą przesunąć kanałów względem miejsc w radiu
import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8781', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
err = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
        pg.goto('http://localhost:8781/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4000)
        pg.evaluate("window.__setChannels({0:['Public','8b3387e9c5cdea6ac9e5edbaa115cd72'],1:['#test','11223344556677889900aabbccddeeff'],2:['#bot','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],3:['#slask','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'],4:['PDG','cccccccccccccccccccccccccccccccc']})")
        ok = True
        for n in range(5):
            pg.evaluate("import('./js/chat.js').then(m => Promise.all([m.reloadChannels(), new Promise(r => setTimeout(r, %d)).then(() => m.reloadChannels())]))" % (n * 40))
            pg.wait_for_timeout(500)
            got = pg.evaluate("import('./js/chat.js').then(m => [...m.C.channels.values()].map(c => c.idx + '=' + c.name + ':' + c.secret.slice(0,2)).join(' '))")
            print(n, got)
            ok = ok and got == '0=Public:8b 1=#test:11 2=#bot:aa 3=#slask:bb 4=PDG:cc'
        print('OK' if ok else 'PRZESUNIĘTE!')
        pg.evaluate("window.__queuePublic(2, 'Ala')"); pg.wait_for_timeout(2000)
        pg.on('dialog', lambda d: d.accept())
        pg.evaluate("import('./js/app.js')"); pg.evaluate("document.getElementById('clearChHist').click()"); pg.wait_for_timeout(800)
        n = pg.evaluate("import('./js/db.js').then(m => m.getMsgs('ch:8b3387e9c5cdea6ac9e5edbaa115cd72')).then(a => a.length)")
        print('PO WYCZYSZCZENIU Public:', n, '| kanały w liście:', pg.evaluate("import('./js/chat.js').then(m => [...m.C.convs.values()].filter(c => c.kind==='ch').map(c => c.title).join(','))"))
        b.close()
finally: srv.terminate()
print('BŁĘDY', err)
