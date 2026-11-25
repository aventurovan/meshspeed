# Stan Mappera poza aplikacją (karta na ekranie blokady / Apple Watch, powiadomienie Mappera / Wear OS) i szybkie odpowiedzi
import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8833', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; submits = []; logins = []; bad = []; fail401 = [False]
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
def api(route):
    url = route.request.url; act = url.split('action=')[1].split('&')[0]
    body = {'config': {'ok': True, 'preset': {'name': 'SF6', 'freq_khz': 869618, 'bw_hz': 62500, 'sf': 6, 'path_bytes': 2, 'freq_tol_khz': 1, 'bw_tol_hz': 100}, 'car': ['ffee0011']},
            'repeaters': {'ok': True, 'repeaters': []}, 'challenge': {'ok': True, 'challenge': 'abc123'}, 'points': {'ok': True, 'points': [], 'last': 0, 'more': False, 'users': {}}}.get(act)
    if act == 'login': logins.append(1); body = {'ok': True, 'token': 'T%d' % len(logins), 'exp': int(time.time()) + 86400 * 30, 'role': 'user', 'nick': 'Pawlo_Bielsko', 'uid': 1}
    if act == 'submit':
        if fail401[0]: fail401[0] = False; return route.fulfill(status=401, content_type='application/json', body='{"ok":false,"error":"sesja wygasła"}')
        submits.append(json.loads(route.request.post_data)); body = {'ok': True, 'saved': len(submits[-1]['samples']), 'still': 1 if len(submits) == 2 else 0}
ST = "import('./js/watch.js').then(m => m.mapperLive())"
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, geolocation={'latitude': 49.8652, 'longitude': 18.9959, 'accuracy': 8}, permissions=['geolocation'])
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/mapper/api.php*', api)
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('dialog', lambda d: d.accept())
        pg.clock.install()
        pg.goto('http://localhost:8833/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.clock.fast_forward(6000); pg.wait_for_timeout(1500)
        ok('przed wejściem w Mapper: brak karty', pg.evaluate(ST) is None)
        snap = pg.evaluate("import('./js/widgets.js').then(m => m.widgetState().mapper)"); ok('stan widżetów: mapper = null', snap is None)
        pg.click('#tabs [data-go=mapper]'); pg.clock.fast_forward(2000); pg.wait_for_timeout(800)
        s = pg.evaluate(ST); ok('po wejściu w zakładkę: gotowy, bez podsumowania', s == {'state': 'ready', 'summary': ''}, json.dumps(s))
        pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(300)
        ok('po wyjściu z zakładki: znowu zwykła karta radia i rozmów', pg.evaluate(ST) is None)
        # start z karty / zegarka (jak przycisk w powiadomieniu)
        pg.evaluate("import('./js/watch.js').then(m => { m.mapperAction('start'); })"); pg.wait_for_timeout(300)
        for ms in (3000, 8000, 21000): pg.clock.run_for(ms); pg.wait_for_timeout(400)
        s = pg.evaluate(ST)
        ok('mapowanie: pingi, odpowiedzi, repeatery, ostatni ping', s and s['state'] == 'run' and s['pings'] >= 1 and s['ok'] >= 1 and s['reps'] >= 1 and s['lastName'] and s['lastSnr'] and s['since'] > 0, json.dumps(s))
        snap = pg.evaluate("import('./js/widgets.js').then(m => m.widgetState().mapper)"); ok('stan dla karty iPhone zawiera Mappera', snap and snap['state'] == 'run')
        pg.evaluate("import('./js/watch.js').then(m => m.mapperAction('stop'))"); pg.wait_for_timeout(300)
        s = pg.evaluate(ST)
        ok('po Stop poza zakładką: zwykła karta', s is None, json.dumps(s, ensure_ascii=False))
        pg.click('#tabs [data-go=mapper]'); pg.wait_for_timeout(500); s = pg.evaluate(ST)
        ok('w zakładce po Stop: gotowy z podsumowaniem sesji', s and s['state'] == 'ready' and 'Ostatnia sesja' in s['summary'] and 'z odpowiedzią' in s['summary'], json.dumps(s, ensure_ascii=False))
        # akcja z powiadomienia / karty przez wspólną obsługę (meshspeed://mapperStart)
        pg.evaluate("import('./js/mapper.js').then(m => m.M.running)") 
        pg.evaluate("import('./js/ble.js').then(m => m.disconnect())"); pg.wait_for_timeout(800)
        ok('po rozłączeniu radia karta znika', pg.evaluate(ST) is None)
        # szybkie wiadomości jako gotowe odpowiedzi
        q = pg.evaluate("import('./js/util.js').then(m => m.quickTexts())")
        ok('lista szybkich wiadomości dla powiadomień', q[:3] == ['Jestem na szczycie', 'Słyszę Cię', 'Wracam'] and len(q) == 6, str(q))
        import os; sys.stderr = open(os.devnull, 'w')  # przy zamykaniu Playwright zgłasza anulowane obsługi zapytań do serwera Mappera (zamrożony zegar) — to nie błąd aplikacji
        b.close()
finally: srv.terminate()
print('BŁĘDY JS:', errors); print('WYNIK:', 'ZLE ' + str(bad) if bad else 'wszystko OK')
