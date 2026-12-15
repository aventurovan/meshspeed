# Mapper etap 5: narzędzia LOS w Narzędziach — Co tu słychać?, Nowy repeater (+ punkty pośrednie), Zasięg LOS 1–10 / Wspólny LOS
import subprocess, time, sys, json, random
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
PORT = 8815
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); tile = open('tests/terrarium.png', 'rb').read(); errors = []; bad = []; since = []; sf8 = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
SK, KL, CAR = '7c02444b52596067', 'aa11bb22cc33dd44', 'ffee001122334455'
now = int(time.time()); random.seed(7); PTS = []
def add(lat, lon, rpt, snr, age=600, user=1, prof=22):
    PTS.append([len(PTS) + 1, now - age, lat, lon, rpt, snr, None if rpt is None else snr - 2, None if rpt is None else -100 + snr, user, 6, None, prof])
for i in range(14): add(49.8652 + random.uniform(-.0001, .0001), 18.9959 + random.uniform(-.0001, .0001), SK, 8.5 - i * .5, 300 + i)   # jedna kratka: 14 × Skrzyczne
for i in range(5): add(49.8652, 18.9959, KL, 2.3 - i, 400, 2, 11)
add(49.8652, 18.9959, None, None, 350); add(49.8652, 18.9959, None, None, 360)
add(49.8652, 18.9959, CAR, 11, 200)                                    # CAR RPT — nie może trafić na mapę
for i in range(20): add(49.8652 + .002 * (i % 5 + 1), 18.9959 + .003 * (i // 5 - 2), SK, -6 + i * .6, 5000 + i)
add(49.8700, 19.0100, None, None, 900)                                  # kratka tylko z brakiem odpowiedzi
add(50.0500, 19.0000, SK, -7.5, 86400 * 12)                             # najdalszy punkt, sprzed 12 dni
def api(route):
    url = route.request.url; act = url.split('action=')[1].split('&')[0]
    body = {'config': {'ok': True, 'preset': {'name': 'SF6', 'freq_khz': 869618, 'bw_hz': 62500, 'sf': 6, 'path_bytes': 2}, 'car': [CAR[:8]]},
            'repeaters': {'ok': True, 'repeaters': [{'id': SK, 'name': 'Repeater Skrzyczne', 'lat': 49.6845, 'lon': 19.0303}, {'id': KL, 'name': 'RPT Klimczok', 'lat': 49.7397, 'lon': 19.0103}, {'id': CAR, 'name': 'Auto RPT', 'lat': 49.86, 'lon': 19.0}]},
            'challenge': {'ok': True, 'challenge': 'abc123'}, 'login': {'ok': True, 'token': 'T1', 'exp': now + 86400 * 30, 'role': 'user', 'nick': 'Pawlo_Bielsko', 'uid': 1}}.get(act)
    if act == 'points':
        s = int(url.split('since=')[1].split('&')[0]); since.append(s)
        new = [p for p in PTS if p[0] > s]
        body = {'ok': True, 'points': new, 'last': PTS[-1][0], 'more': False, 'rev': 3, 'car': [CAR[:8]], 'users': {'1': 'Pawlo_Bielsko', '2': 'Sylwia_SP9'}}
    if act == 'sf8':
        sf8.append(1)
        body = {'ok': True, 'ts': now - 600, 'nodes': [{'id': 'ab12cd34', 'name': 'SF8 Kraków', 'lat': 50.06, 'lon': 19.94, 'f': 869.618, 'bw': 62.5, 'la': now - 3600}, {'id': 'ef56ab78', 'name': 'SF8 Katowice', 'lat': 50.26, 'lon': 19.02, 'f': 869.525, 'bw': 250, 'la': 0}]}
    route.fulfill(status=200, content_type='application/json', body=json.dumps(body or {'ok': False, 'error': 'nieznane'}))
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, geolocation={'latitude': 49.8652, 'longitude': 18.9959, 'accuracy': 8}, permissions=['geolocation'])
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/mapper/api.php*', api); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        ctx.route('**/elevation-tiles-prod/**', lambda r: r.fulfill(status=200, content_type='image/png', body=tile, headers={'Access-Control-Allow-Origin': '*'}))
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        T = lambda sel: pg.inner_text(sel).replace('\n', ' ')
        LAY = lambda k, l: pg.evaluate(f"window.__losDbg.layers('{k}', '{l}')")
        SH = '/tmp/ms-shots/'
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#tabs [data-go=narzedzia]'); pg.wait_for_timeout(400); t = T('#scr-narzedzia')
        ok('Narzędzia: LOS do repeatera, Zasięg LOS, Sprawdź zasięg, Nowy repeater', all(x in t for x in ['LOS do repeatera', 'Zasięg LOS', 'Sprawdź zasięg', 'Nowy repeater']) and 'NOWE' not in t and 'Co tu słychać' not in t and t.index('Zasięg LOS') < t.index('Sprawdź zasięg') < t.index('Nowy repeater'))
        # --- Co tu słychać?
        pg.click('[data-tool=cotu]'); pg.wait_for_timeout(900)
        pg.fill('#ctCoord', '49.8652, 18.9959'); pg.click('#ctSet'); pg.wait_for_timeout(9000); t = T('#ctOut')
        ok('Sprawdź zasięg: najpierw najbliższe możliwe repeatery (antena 2 m)', 'NAJBLIŻSZE MOŻLIWE REPEATERY' in t and t.index('NAJBLIŻSZE MOŻLIWE REPEATERY') < t.index('Z POMIARÓW MAPPERA'), t[:300])
        ok('Sprawdź zasięg: pomiary Mappera jako osobna sekcja', 'Z POMIARÓW MAPPERA' in t and 'Repeater Skrzyczne' in t and 'RPT Klimczok' in t and '+8,5 dB' in t and 'śr.' in t and 'Auto RPT' not in t, t[t.find('Z POMIARÓW'):][:230])
        ok('Sprawdź zasięg: linie do repeaterów z km', pg.locator('#ctMap .map-label').count() >= 1, str(pg.locator('#ctMap .map-label').count()))
        pg.screenshot(path=SH + 'l1.png')
        pg.click('#ctOut [data-ct-los] >> nth=0'); pg.wait_for_timeout(1500); ok('Sprawdź zasięg → profil terenu do repeatera', pg.is_visible('#scr-los') and pg.input_value('#losRpt') != '' and pg.locator('#losPts [data-lp]').count() == 1)
        pg.click('#scr-los [data-go=back]'); pg.wait_for_timeout(500)
        pg.fill('#ctCoord', '49.6000, 19.3000'); pg.click('#ctSet'); pg.wait_for_timeout(9000); t = T('#ctPanel')
        ok('Sprawdź zasięg bez pomiarów: sam szacunek z rzeźby terenu', 'Z POMIARÓW MAPPERA' not in t and ('NAJBLIŻSZE MOŻLIWE REPEATERY' in t or 'Brak znanych repeaterów' in t), t[:300])
        ok('Sprawdź zasięg bez LOS: „Gdzie postawić repeater” albo czysta LOS', 'GDZIE POSTAWIĆ REPEATER' in t or 'z czystą LOS' in t, T('#ctSites')[:200])
        pg.screenshot(path=SH + 'l2.png')
        if pg.locator('[data-ct-plan]').count():
            pg.click('[data-ct-plan] >> nth=0'); pg.wait_for_timeout(1500); ok('„Sprawdź w Nowy repeater” przenosi punkt', pg.is_visible('#scr-nowyrpt') and ',' in T('#nrSub') and 'przeciągać' in T('#nrSub'), T('#nrSub'))
            pg.click('#scr-nowyrpt [data-go=back]'); pg.wait_for_timeout(400)
        pg.click('#scr-cotu [data-go=back]'); pg.wait_for_timeout(400)
        # --- Nowy repeater
        pg.click('[data-tool=nowyrpt]'); pg.wait_for_timeout(900)
        pg.select_option('#nrR', '30'); pg.fill('#nrCoord', '49.8000, 19.0500'); pg.click('#nrSet'); pg.wait_for_timeout(12000); t = T('#nrOut')
        ok('Nowy repeater: ocena łączy, widoczność i zmierzone miejsca', 'W promieniu 40 km:' in t and 'LOS czysta:' in t and 'Widoczne z punktu:' in t and 'km²' in t and 'Zmierzone miejsca' in t and 'REPEATERY W ZASIĘGU WIDOCZNOŚCI' in t, t[:330])
        ok('Nowy repeater: obszar widoczności i znacznik', LAY('nr', 'vis') > 0 and pg.locator('#nrMap .lt-pin.new').count() == 1 and 'grunt' in T('#nrStatus'), T('#nrStatus')[:90])
        if pg.locator('#nrOut [data-nr-link]').count():
            pg.click('#nrOut [data-nr-link] >> nth=0'); pg.wait_for_timeout(500); ok('Nowy repeater: profil terenu łącza', pg.locator('#nrDetail svg').count() == 1 and 'tłumienie' in T('#nrDetail'), T('#nrDetail')[:120])
        ok('Punkty pośrednie: sekcja z ustawieniami', 'PUNKTY POŚREDNIE' in T('#nrRelay') and pg.is_visible('#rlGo'))
        pg.select_option('#rlKm', '10'); pg.click('#rlGo'); pg.wait_for_timeout(15000); t = T('#nrRelay')
        ok('Punkty pośrednie: wynik albo jasny komunikat', 'Punkt 1 ·' in t or 'wysokich punkt' in t or 'Brak istniejących' in t or 'kandydat' in t, t[:300])
        if pg.locator('[data-rl]').count():
            pg.click('[data-rl] >> nth=0'); pg.wait_for_timeout(500); ok('Punkt pośredni: dwa profile i „Ustaw tu nowy repeater”', pg.locator('#nrDetail svg').count() == 2 and pg.is_visible('[data-rl-set]') and pg.is_visible('[data-rl-osm]'))
        pg.screenshot(path=SH + 'l3.png')
        over = pg.evaluate("[...document.querySelectorAll('#nrPanel *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.className || e.tagName).slice(0, 5)"); ok('Nowy repeater: nic nie wystaje', not over, str(over))
        pg.click('#scr-nowyrpt [data-go=back]'); pg.wait_for_timeout(400)
        # --- Zasięg LOS
        pg.click('[data-tool=zasieg]'); pg.wait_for_timeout(900)
        ok('Zasięg LOS: pusty start, Przelicz nieaktywne', 'WYBRANE (0/10)' in T('#zsCtl') and pg.is_disabled('#zsGo'))
        pg.fill('#zsCoord', '49.8652, 18.9959'); pg.click('#zsSet'); pg.wait_for_timeout(300)
        ok('dowolny punkt ze współrzędnych', 'Punkt 1' in T('#zsList') and 'WYBRANE (1/10)' in T('#zsCtl') and '⚠ domyślna' in T('#zsList'))
        pg.select_option('#zsR', '10'); pg.click('#zsGo'); pg.wait_for_timeout(9000); t = T('#zsOut')
        ok('jedna antena (punkt): łączny zasięg', 'Łączny zasięg LOS:' in t and 'km²' in t and 'Punkt 1: widzi' in t, t[:200])
        pg.fill('#zsFind', 'Klim'); pg.wait_for_timeout(300); pg.click('[data-zs-add] >> nth=0'); pg.wait_for_timeout(400)
        ok('repeater z wyszukiwarki; wynik oznaczony jako nieaktualny', 'RPT Klimczok' in T('#zsList') and 'WYBRANE (2/10)' in T('#zsCtl') and 'Zmieniono ustawienia' in T('#zsOut'))
        pg.fill('[data-zs-h] >> nth=1', '14'); pg.locator('[data-zs-h] >> nth=1').dispatch_event('change'); pg.wait_for_timeout(300)
        ok('wysokość anteny zapamiętana (bez ostrzeżenia)', T('#zsList').count('⚠ domyślna') == 1 and pg.input_value('[data-zs-h] >> nth=1') == '14', T('#zsList'))
        pg.select_option('#zsR', '20'); pg.click('#zsGo'); pg.wait_for_timeout(14000); t = T('#zsOut')
        ok('dwie anteny: łączny zasięg, zapas i wkład każdej', 'Łączny zasięg LOS:' in t and 'Co najmniej 2 anteny' in t and 'tylko on:' in t and 'antena 14 m' in t, t[:300])
        ok('na mapie: strefy pojedyncze i wynik', LAY('zs', 'fans') == 2 and LAY('zs', 'res') >= 1, f"{LAY('zs', 'fans')} / {LAY('zs', 'res')}")
        pg.screenshot(path=SH + 'l4.png')
        pg.evaluate("void window.__losDbg.tap('zs', 49.8011, 19.0013)"); pg.wait_for_timeout(5000)
        ok('dotknięcie mapy: profile LOS z każdej anteny', pg.locator('#zsDetail svg').count() == 2 and 'Profile LOS do' in T('#zsDetail'), T('#zsDetail')[:120])
        pg.check('#zsCommon'); pg.wait_for_timeout(300); ok('Wspólny LOS: przełącznik Wybrane / Wykluczone', pg.is_visible('[data-zs-target=exc]'))
        pg.click('#zsGo'); pg.wait_for_timeout(14000); t = T('#zsOut')
        ok('Wspólny LOS: obszar wspólny albo wyjaśnienie braku', ('Obszar wspólny (wszystkie 2)' in t and 'Środek ciężkości' in t and 'Płat 1' in t) or 'Brak wspólnego obszaru' in t, t[:260])
        if pg.locator('[data-zs-patch]').count():
            pg.click('[data-zs-patch] >> nth=0'); pg.wait_for_timeout(5000); ok('płat → profile LOS', '(płat 1)' in T('#zsDetail') and pg.locator('#zsDetail svg').count() == 2)
        pg.screenshot(path=SH + 'l5.png')
        pg.click('.zs-sets summary'); pg.fill('#zsName', 'Test 1'); pg.click('#zsSave'); pg.wait_for_timeout(300)
        ok('zapis zestawu', 'Zapisano „Test 1”' in T('#zsStatus') and pg.locator('#zsSetSel option').count() == 1)
        pg.click('[data-zs-rm] >> nth=0'); pg.click('[data-zs-rm] >> nth=0'); pg.wait_for_timeout(200); pg.click('.zs-sets summary'); pg.click('#zsLoad'); pg.wait_for_timeout(400)
        ok('wczytanie zestawu przywraca anteny', 'Punkt 1' in T('#zsList') and 'RPT Klimczok' in T('#zsList') and pg.is_checked('#zsCommon'), T('#zsList'))
        pg.click('#zsAddPt'); pg.evaluate("void window.__losDbg.tap('zs', 49.9011, 18.9013)"); pg.wait_for_timeout(400)
        ok('„Punkt z mapy” dodaje dowolne miejsce', 'Punkt 2' in T('#zsList') and 'WYBRANE (3/10)' in T('#zsCtl') and pg.locator('#zsN option').count() == 2, T('#zsList'))
        pg.click('#zsPanel .tp-toggle'); pg.wait_for_timeout(300); ok('zwinięty panel: opis', '3 anteny' in T('#zsPanel'), T('#zsPanel')[:60]); pg.click('#zsPanel .tp-toggle')
        pg.set_viewport_size({'width': 360, 'height': 740}); pg.wait_for_timeout(400)
        over = pg.evaluate("[...document.querySelectorAll('#zsPanel *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.className || e.tagName).slice(0, 5)"); ok('Zasięg LOS 360 px: nic nie wystaje', not over, str(over))
        print('BŁĘDY JS:', errors)
        if bad or errors: print('ZLE razem:', bad)
        b.close()
finally: srv.terminate()
