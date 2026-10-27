import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8771', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []
V = '.screen:not([hidden]) '
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'repeaters': [{'id': 'aabbccddeeff0011', 'name': 'RPT z bazy', 'lat': 49.9, 'lon': 19.2}]})))
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        pg.goto('http://localhost:8771/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5500)
        pg.click('[data-go=ustawienia]'); pg.wait_for_timeout(300); pg.screenshot(path='/tmp/j1_ust.png', full_page=True)
        print('ZAPOMNIJ widoczne:', pg.is_visible('#btnForget'), '| auto:', pg.inner_text('#aaShort'))
        pg.click('#tabs [data-go=wezly]'); pg.wait_for_timeout(400); pg.screenshot(path='/tmp/j2_wezly.png')
        print('ZAKŁADKI:', pg.inner_text('#nodeTabs').replace('\n', ' '), '| sekcje:', [s for s in pg.inner_text('#nodeList').split('\n') if 'Ulubione' in s or 'Pozostałe' in s])
        pg.click('#nodeList [data-fav] >> nth=0'); pg.wait_for_timeout(300); print('PO ODZNACZENIU:', [s for s in pg.inner_text('#nodeList').split('\n') if 'Ulubione' in s], '| ekran:', pg.is_visible('#scr-wezly'))
        pg.click('[data-t=heard]'); pg.wait_for_timeout(200); print('USŁYSZANE:', pg.inner_text('#nodeList').replace('\n', ' | ')[:200])
        pg.click('[data-addh] >> nth=0'); pg.wait_for_timeout(500); print('PO DODANIU:', pg.inner_text('#nodeTabs').replace('\n', ' '))
        pg.click('[data-v=map]'); pg.wait_for_timeout(800); pg.screenshot(path='/tmp/j3_mapa.png'); print('MARKERY:', pg.evaluate("document.querySelectorAll('#nodeMap path.leaflet-interactive').length"))
        pg.click('[data-v=list]'); pg.click('#scr-wezly [data-go=ustwezly]'); pg.wait_for_timeout(300)
        pg.click('[data-aam=types]'); pg.click('[data-aat="3"]'); pg.click('#aaApply'); pg.wait_for_timeout(400); print('AUTO:', pg.inner_text('#toast'))
        pg.screenshot(path='/tmp/j4_aa.png')
        pg.click(V + '[data-go=back]'); pg.click('[data-t=saved]'); pg.click('[data-nf="2"]'); pg.click('#nodeList [data-rp] >> nth=0'); pg.wait_for_timeout(300)
        pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500); pg.click('[data-ra=nb]'); pg.wait_for_timeout(2500)
        print('SĄSIEDZI:', pg.inner_text('#rpNbAt'))
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
