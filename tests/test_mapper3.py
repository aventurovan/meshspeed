# Mapper etap 3: mapa — kratki z nową tabelą i suwakiem, filtry, legenda, warstwy (mapa cieplna, SF8),
# karta kratki, karta repeatera (Trace, zasięg, tylko ten repeater), pamięć pomiarów w telefonie
import subprocess, time, sys, json, random
from playwright.sync_api import sync_playwright
PORT = 8813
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
DBG = lambda pg, e: pg.evaluate('window.__mapDbg.' + e)
def tap(pg, lat, lon):
    x, y = DBG(pg, f'pt({lat}, {lon})'); pg.mouse.click(x, y); pg.wait_for_timeout(450)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, geolocation={'latitude': 49.8652, 'longitude': 18.9959, 'accuracy': 8}, permissions=['geolocation'])
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/mapper/api.php*', api); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#tabs [data-go=mapper]'); pg.wait_for_timeout(1800)
        DBG(pg, 'view(49.8652, 18.9959, 14)'); pg.wait_for_timeout(500)
        cells = DBG(pg, 'cells()'); main = max(cells, key=lambda c: c['n'])
        ok('kratki: zoom 14 → 45 m, CAR RPT pominięty, szara kratka z brakiem', main['sz'] == 45 and main['n'] == 21 and main['best'] == 8.5 and any(c['best'] is None for c in cells), f"{len(cells)} kratek, główna {main['n']} pkt, {main['sz']} m")
        ok('legenda na mapie: skala SNR', pg.is_visible('#mpLegend') and '−8 dB słabo' in pg.inner_text('#mpLegend') and '+12 dB mocno' in pg.inner_text('#mpLegend'), pg.inner_text('#mpLegend').replace('\n', ' '))
        ok('jeden przycisk Warstwy zamiast dwóch', pg.locator('#mapMap .map-ico').count() == 2 and pg.is_visible('#mpLayBtn'))
        # karta kratki
        tap(pg, *main['at']); t = pg.inner_text('#mpCard').replace('\n', ' ')
        ok('karta kratki: podsumowanie i repeatery', pg.is_visible('#mpCard') and 'Kratka pomiarów' in t and 'ok. 45 m' in t and '+8,5' in t and 'Repeater Skrzyczne' in t and '14 pingów' in t and 'RPT Klimczok' in t and '5 pingów' in t and 'Auto RPT' not in t and 'Sylwia_SP9' in t, t[:230])
        ok('karta kratki: linie do repeaterów, pasek mapowania schowany', DBG(pg, 'links()') == 2 and not pg.is_visible('#mpBarB') and not pg.is_visible('#mpLegend'), f"linii {DBG(pg, 'links()')}")
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/k1.png')
        pg.click('[data-mc-lines]'); pg.wait_for_timeout(200); ok('„Linie do repeaterów” wyłącza linie', DBG(pg, 'links()') == 0)
        pg.click('[data-mc-prof]'); pg.wait_for_timeout(900)
        ok('„Profil terenu” → LOS z gotowym repeaterem i punktem', pg.is_visible('#scr-los') and 'Skrzyczne' in pg.input_value('#losRpt') and pg.locator('#losPts [data-lp]').count() == 1, pg.input_value('#losRpt'))
        pg.click('#scr-los [data-go=back]'); pg.wait_for_timeout(600)
        pg.click('#mpCard [data-mc-x]'); pg.wait_for_timeout(300); ok('✕ zamyka kartę, pasek wraca', not pg.is_visible('#mpCard') and pg.is_visible('#mpBarB'))
        # karta repeatera
        DBG(pg, 'view(49.70, 19.02, 11)'); pg.wait_for_timeout(600)
        ok('repeatery na mapie bez CAR RPT', DBG(pg, 'rpt()') >= 4 and 'Auto RPT' not in pg.inner_text('#mapMap'), f"{DBG(pg, 'rpt()')} znaczników")
        tap(pg, 49.6845, 19.0303); t = pg.inner_text('#mpCard').replace('\n', ' ')
        ok('karta repeatera: pingi, maks. i praktyczny zasięg', 'Repeater Skrzyczne' in t and '7C02 444B' in t and 'Pingi 35' in t and 'Maks. zasięg 41 km' in t and 'Praktyczny' in t and ' km' in t.split('Praktyczny')[1][:9], t[:200])
        ok('karta repeatera: linie do miejsc, gdzie był słyszany; kratki schowane', DBG(pg, 'links()') > 10)
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/k2.png')
        pg.click('[data-mc-far]'); pg.wait_for_timeout(700); ok('„Pokaż najdalszy punkt”: linia z odległością', DBG(pg, 'links()') == 2 and '41 km' in pg.inner_text('#mapMap'), pg.inner_text('#mapMap .map-label >> nth=-1') if pg.locator('#mapMap .map-label').count() else '')
        pg.click('#mpCard [data-tr]'); pg.wait_for_timeout(600); ok('Trace z karty repeatera', pg.is_visible('#scr-trace') and '7C02' in pg.inner_text('#scr-trace'))
        pg.click('#scr-trace [data-go=back]'); pg.wait_for_timeout(500)
        pg.click('[data-mc-reach]'); pg.wait_for_timeout(900); ok('„Zasięg LOS” z gotowym repeaterem', pg.is_visible('#scr-zasieg') and 'Skrzyczne' in pg.inner_text('#zsCenter'), pg.inner_text('#zsCenter')[:60])
        pg.click('#scr-zasieg [data-go=back]'); pg.wait_for_timeout(500)
        pg.click('[data-mc-los]'); pg.wait_for_timeout(900); ok('„Profil LOS do repeatera” z mojej pozycji', pg.is_visible('#scr-los') and pg.locator('#losPts [data-lp]').count() == 1)
        pg.click('#scr-los [data-go=back]'); pg.wait_for_timeout(500)
        pg.click('[data-mc-only]'); pg.wait_for_timeout(500); DBG(pg, 'view(49.8652, 18.9959, 14)'); pg.wait_for_timeout(500)
        cells = DBG(pg, 'cells()'); main = max(cells, key=lambda c: c['n'])
        ok('„Pokaż tylko ten repeater”: filtr, obrys, znacznik nad legendą', main['n'] == 14 and not any(c['best'] is None for c in cells) and DBG(pg, 'cov()') == 1 and 'Repeater Skrzyczne' in pg.inner_text('#mpLegend') and not pg.is_visible('#mpCard'), f"główna {main['n']} pkt, obrys {DBG(pg, 'cov()')}")
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/k3.png')
        pg.click('#mpFiltX'); pg.wait_for_timeout(500); ok('✕ nad legendą wyłącza filtry', max(c['n'] for c in DBG(pg, 'cells()')) == 21 and DBG(pg, 'cov()') == 0)
        # warstwy
        pg.click('#mpLayBtn'); pg.wait_for_timeout(250); t = pg.inner_text('#mpLayers')
        ok('okno Warstwy: 6 pozycji', all(x in t for x in ['Repeatery', 'Nazwy repeaterów', 'Pomiary (kratki)', 'Linie i obrysy zasięgu', 'Mapa cieplna zasięgu', 'Repeatery SF8', 'MeshCore Polska']) and pg.get_attribute('[data-ly=covheat]', 'aria-checked') == 'false' and pg.get_attribute('[data-ly=sf8]', 'aria-checked') == 'false')
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/k4.png')
        pg.click('[data-ly=data]'); pg.wait_for_timeout(400); ok('warstwa pomiarów wyłączona → brak kratek z bazy', len(DBG(pg, 'cells()')) == 0)
        pg.click('[data-ly=data]'); pg.click('[data-ly=covheat]'); pg.wait_for_timeout(500); ok('mapa cieplna zasięgu', DBG(pg, 'heat()') == 1)
        pg.click('[data-ly=covheat]'); pg.click('[data-ly=sf8]'); pg.wait_for_timeout(900)
        ok('repeatery SF8: pobrane z serwera, stan w oknie warstw', len(sf8) == 1 and DBG(pg, 'sf8()') == 2 and '2 repeaterów' in pg.inner_text('#mpLayers'), pg.inner_text('#mpLayers').split('SF8')[-1].strip()[:50])
        n0 = DBG(pg, 'rpt()'); pg.click('[data-ly=rep]'); pg.wait_for_timeout(300)
        ok('warstwa repeaterów wyłączona; nazwy nieaktywne', pg.evaluate("document.querySelectorAll('#mapMap .leaflet-rpt-pane path, #mapMap .leaflet-rpt-pane canvas').length") == 0 and pg.is_disabled('[data-ly=names]'), f'było {n0}')
        pg.click('[data-ly=rep]'); pg.click('[data-ly=sf8]'); pg.mouse.click(120, 420); pg.wait_for_timeout(300); ok('dotknięcie mapy zamyka okno warstw', not pg.is_visible('#mpLayers'))
        # ustawienia mapy
        pg.click('#scr-mapper [data-go=ustmapper]'); pg.click('#umChips [data-um=mapa]'); pg.wait_for_timeout(300)
        ok('ustawienia mapy: licznik pomiarów i podpowiedź kratki', '43 pomiary' in pg.inner_text('#umLegN') and 'ok. 45 m' in pg.inner_text('#umHexHint'), pg.inner_text('#umLegN') + ' | ' + pg.inner_text('#umHexHint')[:60])
        pg.evaluate("(() => { const s = document.getElementById('umHex'); s.value = 2; s.dispatchEvent(new Event('input', { bubbles: true })); })()"); pg.wait_for_timeout(200)
        ok('suwak +2: 130 m (standard 45 m)', 'ok. 130 m' in pg.inner_text('#umHexHint') and 'standard: 45 m' in pg.inner_text('#umHexHint') and pg.inner_text('#umHexV') == '+2', pg.inner_text('#umHexHint')[:70])
        pg.select_option('#umMetric', 'rssi'); pg.select_option('#umDays', '7'); pg.select_option('#umProf', 'a1'); pg.click('#umBase [data-b=std]'); pg.click('#umMiss'); pg.wait_for_timeout(300)
        ok('filtry: okres 7 dni + antena wbudowana → 5 pomiarów; legenda RSSI', '5 pomiarów' in pg.inner_text('#umLegN') and 'RSSI' in pg.inner_text('#umLegT') and '−125 dBm' in pg.inner_text('#umLegMin'), pg.inner_text('#umLegN'))
        ok('lista filtra Repeater: tylko słyszane, bez CAR', pg.locator('#umRep option').count() == 3, pg.inner_text('#umRep').replace('\n', ' | '))
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/k5.png', full_page=True)
        pg.click('#scr-ustmapper [data-go=back]'); pg.wait_for_timeout(700)
        cells = DBG(pg, 'cells()')
        ok('mapa po zmianach: kratki 130 m, tylko profil a1, podkład standardowy, legenda RSSI + filtry', len(cells) == 1 and cells[0]['sz'] == 130 and cells[0]['n'] == 5 and pg.evaluate("document.getElementById('mapMap').classList.contains('base-std')") and '−125 dBm' in pg.inner_text('#mpLegend') and '7 dni' in pg.inner_text('#mpLegend'), json.dumps(cells)[:120])
        tap(pg, *cells[0]['at']); ok('karta kratki przy RSSI', 'Najlepszy RSSI' in pg.inner_text('#mpCard') and '−98' in pg.inner_text('#mpCard'), pg.inner_text('#mpCard').replace('\n', ' ')[:90])
        # szerokość 360 px: nic nie wystaje
        pg.set_viewport_size({'width': 360, 'height': 740}); pg.wait_for_timeout(400)
        over = pg.evaluate("[...document.querySelectorAll('#mpCard *, #mpLegend *')].filter(e => e.offsetParent && (e.getBoundingClientRect().right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 2)).map(e => e.className || e.tagName).slice(0, 5)")
        ok('360 px: karta bez wystającego tekstu', not over, str(over))
        # pamięć pomiarów: po ponownym otwarciu z serwera dociągane są tylko nowsze
        n1 = len(since); pg.reload(); pg.wait_for_timeout(6000); pg.click('#tabs [data-go=mapper]'); pg.wait_for_timeout(1800)
        ok('pamięć w telefonie: pierwsze pobranie od 0, po restarcie od ostatniego id', since[0] == 0 and len(since) > n1 and since[n1] == len(PTS), f'since: {since[:1]} … {since[n1:n1 + 1]}')
        ok('ustawienia mapy zapamiętane po restarcie', '−125 dBm' in pg.inner_text('#mpLegend') and pg.evaluate("document.getElementById('mapMap').classList.contains('base-std')"))
        print('BŁĘDY JS:', errors)
        if bad or errors: print('ZLE razem:', bad)
        b.close()
finally: srv.terminate()
