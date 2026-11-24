# Mapper etap 1: rdzeń mapowania jak w Mapperze SF6 — profil pomiaru, maks. błąd GPS, CAR RPT, auto-pauza i wznowienie,
# dziennik z powodami pominięcia, dźwięk, ponowne logowanie po 401
import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8803', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
    route.fulfill(status=200, content_type='application/json', body=json.dumps(body or {'ok': False, 'error': 'nieznane'}))
LOG = "import('./js/mapper.js').then(m => m.M.log.map(l => l.msg))"
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, geolocation={'latitude': 49.8652, 'longitude': 18.9959, 'accuracy': 8}, permissions=['geolocation'])
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/mapper/api.php*', api); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('dialog', lambda d: d.accept())
        pg.clock.install()
        pg.goto('http://localhost:8803/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.clock.fast_forward(6000); pg.wait_for_timeout(1500)
        pg.click('#tabs [data-go=mapper]'); pg.clock.fast_forward(2000); pg.wait_for_timeout(800)
        # ustawienia
        pg.click('#scr-mapper [data-go=ustmapper]'); pg.wait_for_timeout(300)
        pg.select_option('[data-mcs=ant]', '2'); pg.select_option('[data-mcs=mnt]', '2'); pg.click('[data-mc=hitBeep]')
        key = pg.evaluate("import('./js/radio.js').then(m => [...m.R.contacts.values()][5].pubKey.slice(0, 8))")
        pg.fill('#mcCarKey', key); pg.click('#mcCarAdd'); pg.wait_for_timeout(200)
        ok('ustawienia: lista CAR (własny + z serwera)', key.upper() in pg.inner_text('#mcCar') and 'FFEE0011' in pg.inner_text('#mcCar') and 'z serwera' in pg.inner_text('#mcCar'), pg.inner_text('#mcCar').replace('\n', ' ')[:120])
        pg.click('#scr-ustmapper [data-go=back]'); pg.wait_for_timeout(300)
        step = lambda ms=21000: (pg.clock.run_for(ms), pg.wait_for_timeout(350))
        pg.click('#mpStart'); step(3000); step(8000)
        s = submits[0]['samples'] if submits else []
        ok('1. ping: jedna odpowiedź (CAR RPT pominięty), profil 22', len(s) == 1 and s[0]['prof'] == 22 and s[0]['rpt'] and not s[0]['rpt'].startswith(key), json.dumps(s[:1])[:200])
        log = pg.evaluate(LOG)
        ok('dziennik: discovery, odpowiedź, CAR, zapis', any('Discovery wysłany (#1)' in l for l in log) and any('Pominięto CAR RPT' in l for l in log) and any('Zapisano na serwerze' in l for l in log) and any('SNR' in l for l in log), ' | '.join(log)[:260])
        ok('dźwięk przy odpowiedzi', pg.evaluate('window.__mapBeeps') >= 2)
        # zły GPS → pominięty ping z powodem
        step(6000); ctx.set_geolocation({'latitude': 49.86521, 'longitude': 18.9959, 'accuracy': 180}); pg.wait_for_timeout(300); step(5000)
        log = pg.evaluate(LOG)
        ok('pominięty ping: błąd GPS ponad limit', any('GPS ±180 m (limit 50 m)' in l for l in log) and 'Pominięto' in pg.inner_text('#mpState'), pg.inner_text('#mpState')[:80])
        ctx.set_geolocation({'latitude': 49.8652, 'longitude': 18.9959, 'accuracy': 8}); pg.wait_for_timeout(300)
        # auto-pauza po 4 pingach w miejscu
        fail401[0] = True
        for _ in range(6): step(); step(7000)
        sent = pg.evaluate("import('./js/mapper.js').then(m => m.M.stats.sent)")
        ok('auto-pauza po 4 pingach w miejscu', sent == 4 and 'Pauza' in pg.inner_text('#mpState'), f'wysłane {sent} | {pg.inner_text("#mpState")}')
        log = pg.evaluate(LOG)
        ok('401 → ponowne logowanie i powtórka', len(logins) >= 2 and any('zalogowano ponownie' in l for l in log), f'logowań {len(logins)}')
        ok('serwer: „pominął z postoju” w dzienniku', any('z postoju' in l for l in log))
        # ruch → wznowienie od razu
        ctx.set_geolocation({'latitude': 49.8662, 'longitude': 18.9959, 'accuracy': 8}); pg.wait_for_timeout(400); step(1500); step(8000)
        sent2 = pg.evaluate("import('./js/mapper.js').then(m => m.M.stats.sent)")
        ok('ruch → pingi wracają', sent2 == 5 and any('Ruch wykryty' in l for l in pg.evaluate(LOG)), f'wysłane {sent2}')
        # dziennik w aplikacji
        ok('okno LIVE: belka z ostatnim pingiem', pg.is_visible('#mpLive') and 'LIVE' in pg.inner_text('#mpLive') and 'Skrzyczne' in pg.inner_text('#mpLive'), pg.inner_text('#mpLive').replace('\n', ' ')[:90])
        c0 = pg.evaluate("window.__mapCenterY = (() => { const m = document.querySelector('#mapMap .leaflet-me-pane path, #mapMap .leaflet-me-pane canvas'); return m ? m.getBoundingClientRect().top : 0; })()")
        pg.click('#mpLive .lv-sub'); pg.clock.run_for(600); pg.wait_for_timeout(300)
        ok('LIVE rozwinięte: lista pingów', pg.get_attribute('#mpLive', 'data-state') == 'open' and pg.locator('#mpLive .lv-g').count() >= 2, f"{pg.locator('#mpLive .lv-g').count()} pingów")
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/m2.png')
        pg.click('#mpLiveX'); pg.wait_for_timeout(200); ok('LIVE wyłączone: zostaje przycisk, pasek pokazuje ostatnie odczyty', not pg.is_visible('#mpLive') and pg.is_visible('#mpLiveBtn') and pg.is_visible('#mpLast'))
        pg.click('#mpLiveBtn'); pg.wait_for_timeout(200); ok('przycisk LIVE przywraca belkę', pg.is_visible('#mpLive') and pg.get_attribute('#mpLive', 'data-state') == 'min')
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/m3.png')
        pg.click('#mpSeg [data-mv=log]'); pg.wait_for_timeout(300); n_all = pg.locator('#mlOut .ml-row').count(); pg.click('#mlChips [data-lf=err]'); pg.wait_for_timeout(100)
        ok('widok Log z dziennikiem i filtrem Błędy', n_all > 10 and 0 < pg.locator('#mlOut .ml-row').count() < n_all and 'Pominięto' in pg.inner_text('#mlOut'), f'{n_all} wierszy')
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/m1.png')
        pg.click('#mpSeg [data-mv=stat]'); pg.wait_for_timeout(200); ok('Statystyki: baza pomiarów i bieżąca sesja', 'BAZA POMIARÓW' in pg.inner_text('#mpvStat') and 'TA SESJA' in pg.inner_text('#mpvStat'))
        pg.click('#scr-mapper [data-go=ustmapper]'); pg.click('#umChips [data-um=konto]'); pg.wait_for_timeout(200); ok('Ustawienia → Konto', 'zalogowano' in pg.inner_text('#umAcct'), pg.inner_text('#umAcct').replace('\n', ' ')[:80])
        pg.screenshot(path='/tmp/claude-0/-home-claude/0d2ac63f-18f2-5dd7-b3b7-6525ceda78e7/scratchpad/m4.png')
        print('BŁĘDY JS:', errors)
        if bad or errors: print('ZLE razem:', bad)
        b.close()
finally: srv.terminate()
