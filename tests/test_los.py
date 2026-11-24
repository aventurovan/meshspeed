import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8773', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
errors = []; tile = open('tests/terrarium.png', 'rb').read()
def api(r):
    act = r.request.url.split('action=')[1].split('&')[0]
    body = {'repeaters': {'ok': True, 'repeaters': [{'id': 'aabbccddeeff0011', 'name': 'RPT z bazy', 'lat': 49.9, 'lon': 19.2}]}, 'config': {'ok': True}, 'points': {'ok': True, 'points': [], 'last': 0, 'more': False}}.get(act, {'ok': False})
    r.fulfill(status=200, content_type='application/json', body=json.dumps(body))
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, geolocation={'latitude': 49.8652, 'longitude': 18.9959}, permissions=['geolocation'])
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/mapper/api.php*', api); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        ctx.route('**/elevation-tiles-prod/**', lambda r: r.fulfill(status=200, content_type='image/png', body=tile, headers={'Access-Control-Allow-Origin': '*'}))
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        pg.goto('http://localhost:8773/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=los]'); pg.wait_for_timeout(800)
        pg.fill('#losRpt', 'Skrzy'); pg.wait_for_timeout(200); pg.click('[data-losr] >> nth=0'); pg.wait_for_timeout(400)
        box = pg.locator('#losMap').bounding_box(); pg.mouse.click(box['x'] + box['width'] * 0.3, box['y'] + box['height'] * 0.6); pg.wait_for_timeout(3000)
        pg.fill('#losCoord', '49.70, 19.10'); pg.click('#losAdd'); pg.wait_for_timeout(3000)
        print('LOS PUNKTY:', pg.inner_text('#losPts').replace('\n', ' | ')); print('WERDYKT:', pg.inner_text('#losOut')[:120].replace('\n', ' '))
        pg.screenshot(path='/tmp/l1.png')
        pg.click('.screen:not([hidden]) [data-go=back]'); pg.click('[data-tool=zasieg]'); pg.wait_for_timeout(600)
        pg.fill('#zsCoord', '49.8652, 18.9959'); pg.click('#zsSet'); pg.select_option('#zsR', '10'); pg.click('#zsGo'); pg.wait_for_timeout(8000)
        z = pg.inner_text('#zsOut')[:160].replace('\n', ' '); print('ZASIĘG:', z); print('OK  zasięg policzony' if 'Łączny zasięg LOS' in z else 'ZLE zasięg'); pg.screenshot(path='/tmp/l2.png')
        pg.click('#tabs [data-go=mapper]'); pg.wait_for_timeout(1500); print('GPS źródło:', pg.input_value('#mpGps'), '| kratki:', pg.evaluate("document.querySelectorAll('.map-ico').length"), '| zoom:', pg.evaluate("document.querySelector('#mapMap').querySelector('.leaflet-pane.leaflet-me-pane') ? 'pane me OK' : 'brak'"))
        pg.click('#scr-mapper [data-go=ustmapper]'); pg.wait_for_timeout(300); pg.select_option('#mpGps', 'radio'); pg.click('#scr-ustmapper [data-go=back]'); pg.wait_for_timeout(1500); print('pozycja z radia:', pg.evaluate("1"))
        pg.click('#tabs [data-go=czaty]'); pg.click('#convList [data-conv=\"ch:11223344556677889900aabbccddeeff\"]'); pg.wait_for_timeout(300); print('MENU W CZACIE (ma być ukryte):', pg.is_visible('#tabs'))
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
