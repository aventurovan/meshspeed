# Ustawienia repeatera: odczyt przez CLI, zmiany czekające na zapis, okno edycji, region, działania serwisowe (atrapa radia)
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8775', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
S = '/tmp/ms-shots/'; bad = []; errors = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
RC = lambda pg, k: pg.evaluate(f"window.__rptCfgState[{k!r}]")
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.add_init_script("window.__rptCfg = true; window.__cliDelay = 60")
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); ANS = {'v': ''}; pg.on('dialog', lambda d: d.accept(ANS['v']) if d.type == 'prompt' else d.accept())
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:8775/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=repeatery]'); pg.wait_for_timeout(500)
        pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(300)
        pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
        ok('przycisk „Ustawienia” dla admina', pg.locator('[data-ra=set]').is_enabled())
        pg.evaluate("window.__cliLog = []"); pg.click('[data-ra=set]'); pg.wait_for_selector('#scr-rptset:not([hidden])')
        pg.wait_for_timeout(300); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=60000)
        ok('po wejściu czytane tylko Podstawowe i Radio', sorted(pg.evaluate("window.__cliLog")) == sorted(['get name', 'get lat', 'get lon', 'get owner.info', 'get radio', 'get tx', 'get af']), pg.evaluate("window.__cliLog"))
        ok('pozostałe sekcje zwinięte', pg.locator('[data-rso]').count() == 9 and 'nie odczytano' in pg.inner_text('[data-rso=fwd]'))
        pg.screenshot(path=S + 'rs0.png', full_page=True)
        for sec in ['fwd', 'adv', 'reg', 'rx']:
            pg.click(f'[data-rso={sec}]'); pg.wait_for_timeout(200); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=60000)
        t = pg.inner_text('#rsetBody').replace('\n', ' | ')
        ok('odczyt: nazwa, lokalizacja, radio, moc', 'Skrzyczne RPT' in t and '49.6849, 19.0302' in t and '869.618 MHz' in t and '62.5 kHz · SF6 · 4/8' in t and '22 dBm' in t, t[:300])
        ok('odczyt: adverty, dostęp, odbiornik', 'co 120 min' in t and 'co 12 h' in t and '14 dB' in t and 'Opóźnienie TX flood' in t, t[300:700])
        ok('rozwinięta sekcja: czas odczytu', 'PRZEKAZYWANIE' in t and 'przed chwilą' in t)
        ok('regiony z repeatera, domowy wyróżniony', pg.locator('.rs-chip.on').inner_text() == 'Slask' and pg.locator('.rs-chip').count() == 3)
        ok('wykrywanie pętli: minimal', pg.locator('[data-rsg=loop].on').inner_text() == 'minimal')
        pg.screenshot(path=S + 'rs1.png', full_page=True)
        # przełącznik + wybór: czekają na „Zapisz”
        pg.click('[data-rst=repeat]'); pg.click('[data-rsg=loop][data-v=strict]')
        ok('pasek: 2 zmiany', pg.is_visible('#rsBar') and pg.inner_text('#rsBarN') == '2 zmiany')
        ok('zmienione wiersze wyróżnione', pg.locator('.rs-chg').count() == 2)
        pg.screenshot(path=S + 'rs2.png')
        pg.evaluate("window.__cliLog = []"); pg.click('#rsSave'); pg.wait_for_function("document.getElementById('rsBar').hidden", timeout=20000)
        ok('zapis tylko zmienionych', pg.evaluate("window.__cliLog") == ['set repeat off', 'set loop.detect strict'], pg.evaluate("window.__cliLog"))
        ok('repeater ma nowe wartości', RC(pg, 'repeat') == 'off' and RC(pg, 'loop.detect') == 'strict')
        pg.click('#rsUndo') if pg.is_visible('#rsUndo') else None
        # okno edycji: moc TX zapisuje od razu
        pg.click('[data-rse=tx]'); pg.wait_for_selector('#sheetRsEdit:not([hidden])'); pg.fill('#rsIn', '20'); pg.click('#rsEdGo')
        pg.wait_for_function("window.__rptCfgState.tx === '20' && !document.getElementById('rsReload').disabled", timeout=15000)
        ok('moc TX zapisana', '20 dBm' in pg.inner_text('#rsetBody'))
        pg.click('[data-rse=tx]'); pg.fill('#rsIn', '40'); pg.click('#rsEdGo'); pg.wait_for_timeout(300)
        ok('zła wartość: komunikat, nic nie wysłano', 'od -9 do 30' in pg.inner_text('#toast') and RC(pg, 'tx') == '20')
        pg.evaluate("document.getElementById('sheetBg').click()")
        # radio: okno z BW/SF/CR, potwierdzenia, restart
        pg.click('[data-rse=radio] >> nth=1'); pg.wait_for_timeout(200)
        ok('okno radia z ostrzeżeniem', pg.is_visible('#rsEdBody .banner') and pg.locator('#rsEdBody [data-rss=sf] .on').inner_text() == '6')
        pg.screenshot(path=S + 'rs3.png')
        pg.click('#rsEdBody [data-rss=sf] [data-v="8"]'); pg.evaluate("window.__cliLog = []"); pg.click('#rsEdGo')
        pg.wait_for_function("window.__rptCfgState.radio === '869.618,62.5,8,8'", timeout=15000); pg.wait_for_timeout(1500)
        ok('radio zapisane i restart', 'reboot' in pg.evaluate("window.__cliLog"), pg.evaluate("window.__cliLog"))
        # nazwa → advert
        pg.click('[data-rse=name]'); pg.fill('#rsIn', 'Skrzyczne SF6'); pg.evaluate("window.__cliLog = []"); pg.click('#rsEdGo')
        pg.wait_for_function("window.__cliLog.includes('advert') && !document.getElementById('rsReload').disabled", timeout=15000)
        ok('nazwa zapisana, advert wysłany', RC(pg, 'name') == 'Skrzyczne SF6')
        # lokalizacja
        pg.click('[data-rse=loc]'); pg.fill('#rsLat', '49,7'); pg.fill('#rsLon', '19.05'); pg.click('#rsEdGo')
        pg.wait_for_function("window.__rptCfgState.lon === '19.05' && !document.getElementById('rsReload').disabled", timeout=15000)
        ok('lokalizacja zapisana (przecinek też działa)', RC(pg, 'lat') == '49.7')
        # hasło admina
        pg.click('[data-rso=acc]'); pg.wait_for_timeout(200); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=60000)
        pg.click('[data-rse=pass]'); pg.fill('#rsIn', 'nowe123'); pg.click('#rsEdGo'); pg.wait_for_function("window.__rptCfgState.__pass === 'nowe123' && !document.getElementById('rsReload').disabled", timeout=15000)
        ok('hasło admina zmienione', True)
        # region: dodaj
        ANS['v'] = 'Podhale'; pg.click('[data-rsa=regadd]')
        pg.wait_for_function("document.querySelectorAll('.rs-chip').length === 4", timeout=15000)
        ok('region dodany i zapisany', 'region save' in pg.evaluate("window.__cliLog"))
        # GPS włączony → lokalizacja z GPS
        pg.click('[data-rso=pwr]'); pg.wait_for_timeout(200); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=60000)
        pg.click('[data-rst=gps]'); pg.click('#rsSave'); pg.wait_for_selector('[data-rsa=gpsloc]', timeout=15000)
        pg.click('[data-rsa=gpsloc]'); pg.wait_for_function("document.getElementById('rsetBody').innerText.includes('49.6851')", timeout=15000)
        ok('GPS: lokalizacja z GPS', True)
        # tymczasowe radio
        pg.click('[data-rso=temp]'); pg.click('[data-rso=key]'); pg.wait_for_timeout(200)
        pg.evaluate("window.__cliLog = []"); pg.click('[data-rsa=temp]'); pg.wait_for_timeout(1500)
        ok('tymczasowe radio', pg.evaluate("window.__cliLog") == ['tempradio 869.618,62.5,8,8,30'], pg.evaluate("window.__cliLog"))
        # klucz: zły format
        ANS['v'] = 'abc'; pg.click('[data-rsa=key]'); pg.wait_for_timeout(300)
        ok('import klucza: zły format odrzucony', '128 znaków' in pg.inner_text('#toast'))
        # eksport klucza: oficjalny firmware odmawia, SF6 z łatką oddaje
        pg.click('[data-rsa=export]'); pg.wait_for_timeout(1200)
        ok('eksport: oficjalny firmware — komunikat', 'tylko przez USB' in pg.inner_text('#toast'), pg.inner_text('#toast'))
        pg.evaluate("window.__prvExport = true")
        with pg.expect_download() as dl: pg.click('[data-rsa=export]')
        import json as _j; d = _j.load(open(dl.value.path()))
        ok('eksport: plik z kluczem', d['prvKey'] == 'ab' * 64 and d['kind'] == 'repeater-key' and dl.value.suggested_filename.startswith('klucz-'), dl.value.suggested_filename)
        ANS['v'] = _j.dumps(d); pg.evaluate("window.__cliLog = []"); pg.click('[data-rsa=key]'); pg.wait_for_timeout(1500)
        ok('import: zawartość pliku klucza przyjęta', ('set prv.key ' + 'ab' * 64) in pg.evaluate("window.__cliLog"), pg.evaluate("window.__cliLog"))
        # spóźniona odpowiedź nie trafia do następnego pytania (kolejka pytań i okno na spóźnione)
        r = pg.evaluate("""(async () => { const m = await import('./js/repeater.js'); const pk = [...(await import('./js/radio.js')).R.contacts.keys()].find(k => k.startsWith('7c02'));
          window.__cliDelayFor = { 'get name': 2500 };
          const a = m.cliAsk(pk, 'get name', 800).catch(e => 'timeout'); const b = m.cliAsk(pk, 'ver', 8000);
          const out = [await a, await b]; window.__cliDelayFor = null; return out; })()""")
        ok('spóźniona odpowiedź nie trafia do następnego pytania', r[0] == 'timeout' and 'v1.' in r[1], r)
        # nieobsługiwane pole znika
        pg.evaluate("window.__mockCli = { 'get radio.rxgain': 'Error: unsupported' }"); pg.click('[data-rsl=rx]')
        pg.wait_for_timeout(300); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=60000)
        ok('nieobsługiwane ustawienie ukryte', 'Wzmocnienie RX' not in pg.inner_text('#rsetBody'))
        pg.screenshot(path=S + 'rs4.png', full_page=True)
        # zapamiętane: ponowne wejście pokazuje od razu wartości i rozwinięte sekcje
        pg.click('#scr-rptset [data-go=back]'); pg.wait_for_timeout(300); pg.evaluate("window.__cliLog = []")
        pg.evaluate("(async () => { const m = await import('./js/repeater.js'); for (const s of m.S.values()) delete s.set; })()")
        pg.click('[data-ra=set]'); pg.wait_for_timeout(150)
        t = pg.inner_text('#rsetBody')
        ok('ponowne wejście: wartości z telefonu od razu, sekcje rozwinięte', 'Skrzyczne SF6' in t and 'PRZEKAZYWANIE' in t and 'ODBIORNIK' in t and 'get cad' not in pg.evaluate("window.__cliLog"), pg.evaluate("window.__cliLog"))
        br.close()
finally:
    srv.terminate()
print('BŁĘDY JS:', errors)
if bad: print('ZLE:', bad)
