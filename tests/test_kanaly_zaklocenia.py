# Odczyt kanałów przy zakłóceniach: obce ERR w trakcie odczytu, równoległe pytania, dodawanie/usuwanie ze sprawdzeniem miejsca
import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8782', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
err = []
WANT = '0=Public:8b 1=#test:11 2=#bot:aa 3=#slask:bb 4=PDG:cc'
CH = "import('./js/chat.js').then(m => [...m.C.channels.values()].map(c => c.idx + '=' + c.name + ':' + c.secret.slice(0,2)).join(' '))"
LIST = "import('./js/chat.js').then(m => m.sortedConvs().filter(c => c.kind==='ch').map(c => c.title).sort().join(','))"
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
        pg.goto('http://localhost:8782/index.html'); pg.wait_for_selector('.dev')
        pg.evaluate("window.__setChannels({0:['Public','8b3387e9c5cdea6ac9e5edbaa115cd72'],1:['#test','11223344556677889900aabbccddeeff'],2:['#bot','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],3:['#slask','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'],4:['PDG','cccccccccccccccccccccccccccccccc']})")
        pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        ok = True
        # 1) równoległe inne pytania do radia (advert → OK, zły kanał → ERR) w trakcie odczytu kanałów
        for n in range(4):
            pg.evaluate("""Promise.all([import('./js/chat.js'), import('./js/radio.js')]).then(([c, r]) => Promise.all([
              c.reloadChannels(), r.ask(Uint8Array.of(31, 200), [18, 1], 2500).catch(() => 0), r.sendAdvert(false).catch(() => 0),
              r.ask(Uint8Array.of(31, 201), [18, 1], 2500).catch(() => 0), c.reloadChannels()]))""")
            pg.wait_for_timeout(300)
            got = pg.evaluate(CH); print('zakłócenia', n, got); ok = ok and got == WANT
        print('lista:', pg.evaluate(LIST))
        # 2) dodanie kanału, gdy lista w aplikacji jest nieaktualna (ktoś dodał kanał inną aplikacją w miejscu 5)
        pg.evaluate("window.__addChannelRaw && window.__addChannelRaw(5, 'Obcy', 'dddddddddddddddddddddddddddddddd')")
        idx = pg.evaluate("import('./js/chat.js').then(m => m.addChannel('#nowy', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'))")
        got = pg.evaluate(CH); print('po dodaniu (miejsce %s):' % idx, got); ok = ok and '5=Obcy:dd' in got and '6=#nowy:ee' in got
        # 3) usunięcie: w miejscu jest inny kanał niż myśli aplikacja → odmowa, nic nie znika
        pg.evaluate("import('./js/chat.js').then(m => { const c = m.C.channels.get(6); c.secret = 'ff'.repeat(16); })")
        r = pg.evaluate("import('./js/chat.js').then(m => m.removeChannel(6, true).then(() => 'USUNIĘTO', e => 'odmowa: ' + e.message))")
        got = pg.evaluate(CH); print(r, '|', got); ok = ok and r.startswith('odmowa') and '6=#nowy:ee' in got
        r = pg.evaluate("import('./js/chat.js').then(m => m.removeChannel(6, true).then(() => 'usunięto', e => 'odmowa: ' + e.message))")
        got = pg.evaluate(CH); print(r, '|', got); ok = ok and r == 'usunięto' and '#nowy' not in got and '0=Public:8b' in got
        print('WYNIK:', 'OK' if ok else 'BŁĄD')
        b.close()
finally: srv.terminate()
print('BŁĘDY', err)
