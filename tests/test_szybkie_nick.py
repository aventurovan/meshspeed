import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8780', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
err = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
        pg.goto('http://localhost:8780/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4000)
        pg.evaluate("import('./js/radio.js').then(m => m.R.heardAdv.set('ab'.repeat(32), { pubKey:'ab'.repeat(32), name:'Zbyszek', type:1, ts:Date.now() }))")
        pg.evaluate("window.__queuePublic(1, 'Wojtek')"); pg.wait_for_timeout(2500)
        pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(300)
        pg.click('#convList [data-conv="ch:8b3387e9c5cdea6ac9e5edbaa115cd72"]'); pg.wait_for_timeout(800)
        # szybkie: edycja
        pg.click('#quickBtn'); pg.click('#qEdit'); pg.click('#qList [data-q="1"]')
        pg.fill('#qNew', 'Słyszę Cię dobrze'); pg.click('#qAddBtn')
        pg.click('#qList [data-q="2"] [data-mv]')
        print('SZABLONY:', pg.evaluate("[...document.querySelectorAll('#qList button')].map(b => b.innerText.replace(/[×‹]/g,'').trim())"))
        pg.click('#qEdit'); pg.click('#qList [data-q="0"]'); pg.wait_for_timeout(200)
        print('WSTAWIONE:', pg.input_value('#msgInput'))
        # @nick
        pg.fill('#msgInput', ''); pg.type('#msgInput', 'cześć @zb'); pg.wait_for_timeout(200)
        print('PODPOWIEDZI zb:', pg.inner_text('#mentionBar').replace('\n', ' '))
        pg.click('#mentionBar [data-mn]'); print('PO WYBORZE:', repr(pg.input_value('#msgInput')))
        pg.type('#msgInput', 'i @'); pg.wait_for_timeout(200)
        print('PODPOWIEDZI @:', pg.inner_text('#mentionBar').replace('\n', ' ')[:200])
        pg.screenshot(path='/tmp/mention.png')
        b.close()
finally: srv.terminate()
print('BŁĘDY', err)
