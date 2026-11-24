# Mapper etap 4: zakładka Statystyki (baza, rankingi, sesje, lista repeaterów, zdrowie, top mapujący) i ekran Statystyki RPT
import subprocess, time, sys, json, random
from playwright.sync_api import sync_playwright
PORT = 8814
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []; since = []; sf8 = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
SK, KL, CAR = '7c02444b52596067', 'aa11bb22cc33dd44', 'ffee001122334455'
now = int(time.time()); random.seed(7); PTS = []
def add(lat, lon, rpt, snr, age=600, user=1, prof=22):
    PTS.append([len(PTS) + 1, now - age, lat, lon, rpt, snr, None if rpt is None else snr - 2, None if rpt is None else -100 + snr, user, 6, None, prof])
for i in range(14): add(49.8652 + random.uniform(-.0001, .0001), 18.9959 + random.uniform(-.0001, .0001), SK, 8.5 - i * .5, 300 + i)   # jedna kratka: 14 × Skrzyczne
for i in range(5): add(49.8652, 18.9959, KL, 2.3 - i, 300 + i, 1, 11)   # te same pingi co Skrzyczne → sąsiedzi
add(49.8652, 18.9959, None, None, 350); add(49.8652, 18.9959, None, None, 360)
add(49.8652, 18.9959, CAR, 11, 200)                                    # CAR RPT — nie może trafić na mapę
for i in range(20): add(49.8652 + .002 * (i % 5 + 1), 18.9959 + .003 * (i // 5 - 2), SK, -6 + i * .6, 5000 + i)
add(49.8700, 19.0100, None, None, 900)                                  # kratka tylko z brakiem odpowiedzi
add(50.0500, 19.0000, SK, -7.5, 86400 * 12)
for d in range(1, 7):
    for i in range(4): add(49.9000, 19.0500, SK, 6 - d * 1.5 + i * .1, 86400 * d + i * 40, 2)   # ta sama kratka w 6 różnych dniach — „zdrowie”: sygnał rośnie z dnia na dzień                             # najdalszy punkt, sprzed 12 dni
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
DBG = lambda pg, e: pg.evaluate('window.__mapDbg.' + e)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, geolocation={'latitude': 49.8652, 'longitude': 18.9959, 'accuracy': 8}, permissions=['geolocation'])
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/mapper/api.php*', api); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#tabs [data-go=mapper]'); pg.wait_for_timeout(1800)
        pg.click('#mpSeg [data-mv=stat]'); pg.wait_for_timeout(600)
        T = lambda sel: pg.inner_text(sel).replace('\n', ' ')
        t = T('#msTot')
        ok('baza pomiarów: pingi, odpowiedzi, obszar, mapujący, repeatery (bez CAR)', 'Wszystkie pingi' in t and 'Z odpowiedzią' in t and 'km²' in t and 'Mapujący 2' in t and 'Słyszane repeatery 2' in t, t[:200])
        ok('Twoje pomiary rozpoznane po koncie', 'pokaż na mapie' in T('#msMineSub') and pg.is_enabled('#msMine'), T('#msMineSub'))
        ok('ranking pingów i zasięgu', T('#msCount').startswith('1 Repeater Skrzyczne') and 'RPT Klimczok' in T('#msCount') and '41 km' in T('#msRange') and 'SNR −7,5 dB' in T('#msRange'), T('#msCount')[:70] + ' | ' + T('#msRange')[:60])
        ok('twoje sesje mapowania', pg.locator('#msSess [data-st-sess]').count() >= 2 and 'z odpowiedzią' in T('#msSess') and 'SNR śr.' in T('#msSess'), T('#msSess')[:140])
        ok('lista repeaterów', pg.locator('#msList [data-st-rs]').count() == 2 and 'maks. 41 km' in T('#msList'), T('#msList')[:110])
        pg.fill('#msQ', 'klim'); pg.wait_for_timeout(200); ok('szukanie repeatera', pg.locator('#msList [data-st-rs]').count() == 1 and 'Klimczok' in T('#msList')); pg.fill('#msQ', ''); pg.select_option('#msSort', 'name'); pg.wait_for_timeout(200)
        ok('sortowanie po nazwie', T('#msList').startswith('Repeater Skrzyczne'))
        ok('zdrowie repeatera: wykres i opis', pg.locator('#msHealth svg circle').count() >= 4 and 'Odchylenie SNR' in T('#msHealthN'), T('#msHealthN')[:150])
        ok('top mapujący', 'Pawlo_Bielsko' in T('#msLeadOut') and 'Sylwia_SP9' in T('#msLeadOut'), T('#msLeadOut')[:60]); pg.select_option('#msLead', 'km'); pg.wait_for_timeout(200); ok('top mapujący: km', ' km' in T('#msLeadOut'), T('#msLeadOut')[:60])
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/s1.png', full_page=False)
        pg.click('#msPer [data-d="1"]'); pg.wait_for_timeout(300); t24 = T('#msTot'); ok('okres 24 h zmienia statystyki i filtr mapy', '24 H' in T('#msTotT') and t24 != t and pg.evaluate("JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith('mapView')))).days") == 1, T('#msTotT'))
        pg.click('#msPer [data-d="0"]'); pg.wait_for_timeout(300)
        # Twoje pomiary na mapie
        pg.click('#msMine'); pg.wait_for_timeout(900)
        ok('Twoje pomiary na mapie: znacznik nad legendą', pg.is_visible('#mpvMap') and 'Twoje pomiary' in T('#mpLegend') and len(DBG(pg, 'cells()')) > 0, T('#mpLegend')[:60])
        pg.click('#mpSessX'); pg.wait_for_timeout(400); ok('✕ wraca do wszystkich pomiarów', 'Twoje pomiary' not in T('#mpLegend'))
        pg.click('#mpSeg [data-mv=stat]'); pg.wait_for_timeout(400); pg.click('#msSess [data-st-sess] >> nth=0'); pg.wait_for_timeout(900)
        ok('sesja na mapie', 'Sesja' in T('#mpLegend'), T('#mpLegend')[:50]); pg.click('#mpSessX'); pg.wait_for_timeout(300)
        pg.click('#mpSeg [data-mv=stat]'); pg.wait_for_timeout(400); ok('wykres SNR wybranej sesji', pg.locator('#msSessD svg').count() == 1)
        pg.click('#msRange [data-st-far] >> nth=0'); pg.wait_for_timeout(1100); ok('najdalszy punkt z rankingu zasięgu', pg.is_visible('#mpvMap') and DBG(pg, 'links()') == 2)
        pg.click('#mpSeg [data-mv=stat]'); pg.wait_for_timeout(300); pg.click('#msCount [data-st-rep] >> nth=0'); pg.wait_for_timeout(1200)
        ok('repeater z rankingu pingów: karta na mapie', pg.is_visible('#mpCard') and 'Repeater Skrzyczne' in T('#mpCard'))
        # Statystyki RPT z karty repeatera
        pg.click('[data-mc-rstat]'); pg.wait_for_timeout(600); t = T('#rsBody')
        ok('Statystyki RPT: nagłówek i podsumowanie', pg.is_visible('#scr-rstat') and T('#rsTitle') == 'Repeater Skrzyczne' and '7C02 444B' in T('#rsSub') and all(x in t for x in ['Pozycja: 49.68450', 'Pingi z odpowiedzią', 'Maks. zasięg 41 km', 'Praktyczny zasięg', 'SNR: my słyszymy RPT', 'SNR: RPT słyszy nas', 'RSSI średni', 'Pokrycie', 'tylko on']), t[:240])
        ok('Statystyki RPT: bilans, wykresy, sąsiedzi, miejsca, mapujący', all(x in t for x in ['BILANS ŁĄCZA', 'różnica +2,0 dB', 'zrównoważone', 'SNR A ODLEGŁOŚĆ', 'AKTYWNOŚĆ', 'SĄSIEDZI', 'RPT Klimczok', 'NAJLEPSZE MIEJSCA', 'TOP MAPUJĄCY']) and pg.locator('#rsBody svg').count() == 2 and pg.locator('#rsBody svg rect').count() == 60, t[-230:])
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/s2.png', full_page=False)
        over = pg.evaluate("[...document.querySelectorAll('#rsBody *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.className || e.tagName).slice(0, 5)"); ok('Statystyki RPT: nic nie wystaje', not over, str(over))
        pg.click('#rsBody [data-rs-open]'); pg.wait_for_timeout(400); ok('sąsiad → jego statystyki', T('#rsTitle') == 'RPT Klimczok', T('#rsTitle'))
        pg.click('#rsBody [data-rs=los]'); pg.wait_for_timeout(900); ok('Zasięg LOS ze statystyk', pg.is_visible('#scr-zasieg') and 'Klimczok' in T('#zsCenter')); pg.click('#scr-zasieg [data-go=back]'); pg.wait_for_timeout(500)
        pg.click('#rsBody [data-rs=map]'); pg.wait_for_timeout(1300); ok('Pokaż na mapie ze statystyk', pg.is_visible('#scr-mapper') and pg.is_visible('#mpCard') and 'RPT Klimczok' in T('#mpCard'))
        pg.click('#mpCard [data-mc-x]'); pg.click('#mpSeg [data-mv=stat]'); pg.wait_for_timeout(400); pg.click('#msList [data-st-rs] >> nth=0'); pg.wait_for_timeout(500); ok('Statystyki RPT z listy repeaterów', pg.is_visible('#scr-rstat'))
        pg.click('#scr-rstat [data-go=back]'); pg.wait_for_timeout(400)
        pg.set_viewport_size({'width': 360, 'height': 740}); pg.wait_for_timeout(400)
        over = pg.evaluate("[...document.querySelectorAll('#mpvStat *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.className || e.tagName).slice(0, 5)"); ok('Statystyki 360 px: nic nie wystaje', not over, str(over))
        print('BŁĘDY JS:', errors)
        if bad or errors: print('ZLE razem:', bad)
        b.close()
finally: srv.terminate()
