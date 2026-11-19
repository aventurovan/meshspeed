import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8777', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        pg.goto('http://localhost:8777/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.evaluate("window.__queuePublic(1, 'Zbyszek')"); pg.wait_for_timeout(3000)
        pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(300)
        pg.click('#convList [data-conv="ch:8b3387e9c5cdea6ac9e5edbaa115cd72"]'); pg.wait_for_timeout(800)
        pg.click('#msgList .msg:not(.mine) >> nth=-1', delay=600); pg.wait_for_timeout(800)
        print('AKCJE:', pg.inner_text('#smActions').replace('\n', ' | '))
        pg.click('[data-act=dm]'); pg.wait_for_timeout(300)
        print('BRAK ADVERTU:', pg.inner_text('#sheetDmFind').replace('\n', ' | '))
        pg.screenshot(path='/tmp/dm1.png')
        pg.click('#dmfAsk'); pg.wait_for_timeout(1500)
        print('WYSŁANE:', pg.evaluate("[...document.querySelectorAll('.msg.mine .bubble')].pop().innerText"))
        print('CZEKA:', pg.evaluate("localStorage.getItem(Object.keys(localStorage).find(k => k.includes('dmWait')))"))
        # advert od Zbyszka przychodzi
        pg.evaluate("""import('./js/radio.js').then(m => { m.R.heardAdv.set('ab'.repeat(32), { pubKey: 'ab'.repeat(32), name: 'Zbyszek', type: 1, ts: Date.now(), snr: 5.5, hops: 1 }); m.radio.emit('change'); })""")
        pg.wait_for_timeout(2500)
        print('PO ADVERCIE: kontakt =', pg.evaluate("import('./js/radio.js').then(m => !!m.R.contacts.get('ab'.repeat(32)))"), '| toast:', pg.evaluate("(document.querySelector('.toast')||{}).innerText"))
        # dwa węzły o tym samym nicku
        pg.evaluate("""import('./js/radio.js').then(m => { for (const k of ['cd','ef']) m.R.heardAdv.set(k.repeat(32), { pubKey: k.repeat(32), name: 'Ola', type: 1, ts: Date.now() - (k==='cd'?600000:0), snr: 3, hops: 0 }); })""")
        pg.evaluate("import('./js/ui-extra.js').then(m => m.writePrivately('Ola'))"); pg.wait_for_timeout(300)
        print('WYBÓR:', pg.inner_text('#sheetDmFind').replace('\n', ' | '))
        pg.screenshot(path='/tmp/dm2.png')
        pg.click('[data-dmf] >> nth=0'); pg.wait_for_timeout(1500)
        print('OTWARTA:', pg.inner_text('#convTitle') if pg.query_selector('#convTitle') else pg.evaluate("import('./js/chat.js').then(m => m.openConvKey())"))
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
