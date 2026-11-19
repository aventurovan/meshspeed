# Opcje wiadomości po przytrzymaniu (także gdy wiadomość to sam link); dotknięcie nie otwiera opcji, link otwiera stronę
import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8786', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
err = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
        pg.goto('http://localhost:8786/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4000)
        pg.evaluate("window.__queuePublic(1, 'Raf')"); pg.wait_for_timeout(2500)
        pg.click('#tabs [data-go=czaty]'); pg.click('#convList [data-conv="ch:8b3387e9c5cdea6ac9e5edbaa115cd72"]'); pg.wait_for_timeout(600)
        pg.fill('#msgInput', 'https://meshcoresouth.pl/statystyki.php'); pg.click('#msgSend'); pg.wait_for_timeout(800)
        vis = lambda: pg.is_visible('#sheetMsg')
        close = lambda: (pg.wait_for_timeout(800), pg.evaluate("document.getElementById('sheetBg').click()"), pg.wait_for_timeout(300))
        other = '#msgList .msg:not(.mine) >> nth=-1'; link = '#msgList .msg.mine a.link >> nth=-1'
        pg.click(other); pg.wait_for_timeout(300); print('dotknięcie wiadomości → opcje:', vis())
        pg.click(other, delay=600); pg.wait_for_timeout(200); print('przytrzymanie wiadomości → opcje:', vis()); close()
        pages = len(ctx.pages)
        pg.click(link, delay=600); pg.wait_for_timeout(400); print('przytrzymanie samego linku → opcje:', vis(), '| otwarto stronę:', len(ctx.pages) > pages); close()
        pg.dispatch_event(link, 'contextmenu'); pg.wait_for_timeout(200); print('systemowe przytrzymanie linku (contextmenu) → opcje:', vis()); close()
        with ctx.expect_page() as np: pg.click(link)
        print('dotknięcie linku → strona:', bool(np.value), '| opcje:', vis())
        # przesunięcie palca (przewijanie) nie otwiera opcji
        bx = pg.locator(other).bounding_box(); pg.mouse.move(bx['x'] + 20, bx['y'] + 20); pg.mouse.down(); pg.mouse.move(bx['x'] + 20, bx['y'] + 60, steps=4); pg.wait_for_timeout(600); pg.mouse.up()
        print('przesunięcie → opcje:', vis())
        b.close()
finally: srv.terminate()
print('BŁĘDY', err)
