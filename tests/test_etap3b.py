# Etap 3 (0.32): region, konsola radia, kopia konfiguracji, wykrywanie drugiej aplikacji, telemetria samoczynna
import subprocess, time, sys, json
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8801', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
S = '/tmp/ms-shots/'; bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); err = []; pg.on('pageerror', lambda e: err.append(str(e))); pg.on('dialog', lambda d: d.accept())
        pg.goto('http://localhost:8801/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4500)
        # region
        pg.click('#ringBatt'); pg.wait_for_timeout(2500); pg.click('[data-region]'); pg.wait_for_timeout(800)
        ok('region: brak na starcie', 'brak' in pg.inner_text('#rgNow'), pg.inner_text('#rgNow'))
        pg.fill('#rgName', 'pl-slaskie'); pg.click('#rgSave'); pg.wait_for_timeout(800)
        ok('region zapisany z # i kluczem SHA-256', pg.evaluate('window.__region') == '#pl-slaskie' and len(pg.evaluate('window.__regionKey')) == 32, str(pg.evaluate('[window.__region, window.__regionKey]')))
        ok('region widoczny w „O radiu”', '#pl-slaskie' in pg.inner_text('#orRadio')); pg.screenshot(path=S + 'x1.png')
        pg.click('[data-region]'); pg.wait_for_timeout(600); pg.click('#rgClear'); pg.wait_for_timeout(600); ok('region wyczyszczony', pg.evaluate('window.__region') is None)
        # konsola
        pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=konsola]'); pg.wait_for_timeout(300)
        pg.click('#ksQuick [data-q="get tz.offset"]'); pg.wait_for_timeout(700); pg.fill('#ksCmd', 'set tz.offset 1'); pg.click('#ksBtn'); pg.wait_for_timeout(700)
        ok('konsola: polecenie i odpowiedź', 'get tz.offset' in pg.inner_text('#ksOut') and 'OK' in pg.inner_text('#ksOut') and pg.evaluate('window.__tz') == 1, pg.inner_text('#ksOut').replace('\n', ' | ')); pg.screenshot(path=S + 'x2.png')
        # kopia: zapis
        pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=kopia]'); pg.wait_for_timeout(300)
        with pg.expect_download() as dl: pg.click('#bkExport')
        data = json.load(open(dl.value.path()))
        ok('kopia: plik z kanałami (z kluczami), kontaktami i ustawieniami', data['app'] == 'MeshSpeed' and len(data['channels']) >= 2 and all(len(c['secret']) == 32 for c in data['channels']) and len(data['contacts']) > 100 and data['tz'] == 1, f"{dl.value.suggested_filename} · kanały {len(data['channels'])} · kontakty {len(data['contacts'])}")
        # kopia: odczyt — nowy kontakt, region i ustawienie
        data['contacts'].append({'pubKey': 'ab' * 32, 'name': 'Z_kopii', 'type': 1, 'fav': True}); data['region'] = '#test-region'; data['settings']['sendOpts'] = {'tries': 5, 'lastFlood': False, 'chRetry': True}
        pg.fill('#bkText', json.dumps(data)); pg.click('#bkPaste'); pg.wait_for_timeout(300)
        ok('kopia: podsumowanie', '1 brakuje' in pg.inner_text('#bkInInfo'), pg.inner_text('#bkInInfo').replace('\n', ' ')[:150]); pg.screenshot(path=S + 'x3.png')
        pg.uncheck('#bkCh'); pg.click('#bkGo'); pg.wait_for_timeout(2500)
        ok('kopia: przywrócony kontakt, region i ustawienia', pg.evaluate("import('./js/radio.js').then(m => m.R.contacts.has('" + 'ab' * 32 + "'))") and pg.evaluate('window.__region') == '#test-region' and pg.evaluate("JSON.parse(localStorage.getItem('ms.sendOpts')).tries") == 5, pg.inner_text('#toast'))
        ok('kopia: zły plik odrzucony', (pg.fill('#bkText', '{"x":1}'), pg.click('#bkPaste'), pg.wait_for_timeout(300), 'nie jest plik' in pg.inner_text('#toast'))[-1])
        # telemetria samoczynna
        pk = pg.evaluate("import('./js/radio.js').then(m => [...m.R.contacts.values()].find(c => c.type === 1).pubKey)")
        pre = [int(pk[i:i + 2], 16) for i in range(0, 12, 2)]
        pg.evaluate(f"window.__emit([0x8b, 0, {','.join(map(str, pre))}, 1, 116, 0x01, 0x90])"); pg.wait_for_timeout(400)
        ok('telemetria samoczynna zapisana', pg.evaluate("import('./js/repeater.js').then(m => { const s = m.sess('%s'); return !!(s.telemetry && s.telemetryAuto); })" % pk))
        # druga aplikacja
        pg.evaluate("for (let i = 0; i < 6; i++) window.__emit([0])"); pg.wait_for_timeout(500)
        ok('ostrzeżenie o drugiej aplikacji', 'inna aplikacja' in pg.inner_text('#toast'), pg.inner_text('#toast'))
        pg.click('#tabs [data-go=pulpit]'); pg.click('#ringBatt'); pg.wait_for_timeout(1500); ok('ostrzeżenie w „O radiu”', 'Inna aplikacja' in pg.inner_text('#orConn'))
        print('BŁĘDY JS:', err)
        if bad or err: print('ZLE razem:', bad)
finally: srv.kill()
