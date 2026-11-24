import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8778', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
errors = []; subs = []; logins = []
def api(r):
    act = r.request.url.split('action=')[1].split('&')[0]
    if act == 'login': logins.append(json.loads(r.request.post_data)); body = {'ok': True, 'token': 'TT', 'exp': int(time.time()) + 9e5, 'role': 'user', 'nick': 'Pawlo_T1'}
    elif act == 'submit': subs.append(json.loads(r.request.post_data)); body = {'ok': True, 'saved': len(subs[-1]['samples'])}
    else: body = {'challenge': {'ok': True, 'challenge': 'mmr1|abc|123456'}}.get(act, {'ok': True, 'repeaters': [], 'points': [], 'last': 0, 'more': False})
    r.fulfill(status=200, content_type='application/json', body=json.dumps(body))
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844})
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/mapper/api.php*', api); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:8778/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4000)
        pg.click('#tabs [data-go=mapper]'); pg.click('#scr-mapper [data-go=ustmapper]'); pg.wait_for_timeout(300); pg.click('#scr-ustmapper [data-go=zrzut]'); pg.wait_for_timeout(1500)
        print('COMPANION:', pg.inner_text('#zrConn').replace('\n', ' | '))
        pg.click('#zrScan'); pg.wait_for_timeout(600); pg.click('[data-zr="AA:BB:CC:02"]'); pg.wait_for_timeout(1500)
        print('TRACKER:', pg.inner_text('#zrInfo').replace('\n', ' | ')[:260])
        pg.click('#zrDump'); pg.wait_for_timeout(2500)
        print('WYNIK:', pg.inner_text('#zrProgress'), '| do wysłania teraz:', pg.inner_text('#zrInfo').split('\n')[1])
        print('LOGINY:', [(l['nick'], l['key'][:8]) for l in logins])
        print('PRÓBKI:', [ (s['uid'], s['src'], s['ivl'], s['sats'], s.get('lim')) for x in subs for s in x['samples']])
        pg.screenshot(path='/tmp/z1.png')
        pg.click('#zrBack'); pg.wait_for_timeout(3000); print('PO POWROCIE:', pg.inner_text('#zrConn').replace('\n', ' | '))
        # companion z firmware companion+mapper: okno po wejściu na Mapper
        pg2 = ctx.new_page(); pg2.on('pageerror', lambda e: errors.append(str(e)))
        pg2.add_init_script('window.__MOCK_COMBINED = true')
        pg2.goto('http://localhost:8778/index.html'); pg2.wait_for_timeout(5000)
        pg2.click('#tabs [data-go=mapper]'); pg2.wait_for_timeout(2000)
        print('OKNO:', pg2.is_visible('#sheetDump'), '|', pg2.inner_text('#sdText'))
        pg2.click('#sdGo'); pg2.wait_for_timeout(2500); print('PO ZRZUCIE:', pg2.inner_text('#zrProgress'))
        pg2.click('#tabs [data-go=pulpit]'); pg2.click('#tabs [data-go=mapper]'); pg2.wait_for_timeout(1500); print('DRUGI RAZ OKNO:', pg2.is_visible('#sheetDump'))
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
