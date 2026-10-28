import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8770', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; submits = []; logins = []
def api(route):
    url = route.request.url; act = url.split('action=')[1].split('&')[0]
    body = {'config': {'ok': True, 'preset': {'name': 'SF6', 'freq_khz': 869618, 'bw_hz': 62500, 'sf': 6, 'path_bytes': 2, 'freq_tol_khz': 5, 'bw_tol_hz': 100}},
            'repeaters': {'ok': True, 'repeaters': [{'id': 'aabbccddeeff0011', 'name': 'RPT z bazy', 'lat': 49.87, 'lon': 19.0}]}, 'challenge': {'ok': True, 'challenge': 'abc123'},
            'points': {'ok': True, 'points': [[1, int(time.time()) - 900, 49.8662, 18.9969, '7c02444b52596067', 5.5, 3, -90, 1, 5, None, 0], [2, int(time.time()) - 800, 49.8752, 19.0159, None, None, None, None, 1, 5, None, 0]], 'last': 2, 'more': False, 'users': {'1': 'Ktoś'}}}.get(act)
    if act == 'login': logins.append(json.loads(route.request.post_data)); body = {'ok': True, 'token': 'T1', 'exp': int(time.time()) + 86400 * 30, 'role': 'user', 'nick': 'Pawlo_Bielsko', 'uid': 1}
    if act == 'submit': submits.append(json.loads(route.request.post_data)); body = {'ok': True, 'saved': len(submits[-1]['samples'])}
    route.fulfill(status=200, content_type='application/json', body=json.dumps(body or {'ok': False, 'error': 'nieznane'}))
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, geolocation={'latitude': 49.8652, 'longitude': 18.9959}, permissions=['geolocation'])
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/mapper/api.php*', api); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        pg.goto('http://localhost:8770/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#tabs [data-go=mapper]'); pg.wait_for_timeout(1500)
        print('PRZED:', pg.inner_text('#mpLine'), '| przycisk:', pg.inner_text('#mpStart'), pg.is_enabled('#mpStart'))
        print('IKONY:', pg.evaluate("[...document.querySelectorAll('.map-ico')].map(b => b.title + (b.classList.contains('on') ? ' wł' : ' wył'))"), '| RPT na mapie:', pg.evaluate("document.querySelectorAll('#mapMap .leaflet-rpt-pane canvas, #mapMap .leaflet-rpt-pane path').length"))
        pg.click('.map-ico >> nth=0'); print('kratki po kliknięciu:', pg.evaluate("document.querySelector('.map-ico').classList.contains('on')"))
        print('KRATKI z bazy:', pg.evaluate("document.querySelectorAll('#mapMap canvas').length"), '| legenda:', pg.evaluate("!!document.querySelector('.map-legend')"))
        pg.click('#mpStart'); pg.wait_for_timeout(3000); print('W TRAKCIE:', pg.inner_text('#mpLast'))
        pg.wait_for_timeout(6000); pg.screenshot(path='/tmp/i1_mapper.png')
        print('PO PINGU:', pg.inner_text('#mpStats').replace('\n', ' '), '|', pg.inner_text('#mpLast'), '|', pg.inner_text('#mpLine'))
        print('LOGIN:', logins and {k: logins[0][k] for k in ('key', 'nick')}, 'sig len', len(logins[0]['sig']) if logins else None)
        print('SUBMIT:', json.dumps(submits[0]['samples'][0]) if submits else None, 'ile:', sum(len(s['samples']) for s in submits))
        pg.click('#mpStart'); print('1. dotknięcie:', pg.inner_text('#mpStart'), '| działa:', pg.evaluate("document.querySelector('#mpState').innerText"))
        pg.click('#mpStart'); pg.wait_for_timeout(300); print('2. dotknięcie:', pg.inner_text('#mpStart'), '|', pg.inner_text('#mpState'))
        pg.click('#tabs [data-go=czaty]'); pg.click('#scr-czaty [data-go=ustczaty]'); pg.wait_for_timeout(200); print('CZATY→USTAWIENIA:', pg.is_visible('#scr-ustczaty'))
        pg.click('#tabs [data-go=narzedzia]'); pg.click('#scr-narzedzia [data-go=ustnarz]'); pg.wait_for_timeout(200); print('NARZĘDZIA→USTAWIENIA:', pg.inner_text('#unWidmo').replace(chr(10), ' | '))
        pg.select_option('#unNoise', '5'); print('zapisane:', pg.evaluate("localStorage.getItem('ms.noiseEvery')"))
        pg.click('#tabs [data-go=wezly]'); pg.click('[data-v=map]'); pg.wait_for_timeout(1500); print('ETYKIETY:', pg.evaluate("document.querySelectorAll('#nodeMap .map-label').length"))
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
