# Stare parowanie: radio połączone, ale milczy / nie oddaje wiadomości → podpowiedź „Sparuj ponownie”
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8784', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
err = []; S = '/tmp/ms-shots/'
def page(ctx):
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e))); pg.on('dialog', lambda d: d.accept()); return pg
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        def ctxf(init=''):
            c = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2); c.add_init_script(path='tests/mock-ble.js')
            if init: c.add_init_script(init)
            c.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); c.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}')); return c
        # 1) radio milczy
        pg = page(ctxf('window.__SILENT = true;')); pg.goto('http://localhost:8784/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0')
        pg.wait_for_selector('#sheetPair:not([hidden])', timeout=20000)
        print('MILCZY →', pg.inner_text('#prText')[:90]); pg.screenshot(path=S + 'pair.png')
        pg.evaluate('window.__SILENT = false'); pg.click('#prFix'); pg.wait_for_timeout(6000)
        print('po „Sparuj ponownie”: usunięć =', pg.evaluate('window.__repaired'), '| połączone:', pg.evaluate("import('./js/radio.js').then(m => m.R.connected && !!m.R.self && m.R.contacts.size)"), '| problem:', pg.evaluate("import('./js/radio.js').then(m => m.R.link)"))
        # 2) zdrowe radio — bez podpowiedzi
        pg = page(ctxf()); pg.goto('http://localhost:8784/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(12000)
        print('ZDROWE → okno widoczne:', pg.is_visible('#sheetPair'), '| problem:', pg.evaluate("import('./js/radio.js').then(m => m.R.link)"))
        # 3) błąd parowania zgłoszony przez system przy łączeniu
        r = pg.evaluate("import('./js/ui-pair.js').then(m => m.pairErrorHelp(new Error('Peer removed pairing information')))"); pg.wait_for_timeout(200)
        print('BŁĄD SYSTEMU → rozpoznany:', r, '| okno:', pg.is_visible('#sheetPair'), '| zwykły błąd:', pg.evaluate("import('./js/ui-pair.js').then(m => m.pairErrorHelp(new Error('Connection timeout')))"))
        b.close()
finally: srv.terminate()
print('BŁĘDY', err)
