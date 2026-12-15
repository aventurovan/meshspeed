# Pulpit: kafelki (Radio i dzień, Bateria, Połączenie, Radio, GPS, Węzły, Czaty, Akcje) — katalog, rozmiar ½, treść, nawigacja
import subprocess, time, sys, re
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
PORT = 8845
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
KAF = ['kdzien', 'kbat', 'kpol', 'kradio', 'kgps', 'kwez', 'kczat', 'kakcje']
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4500)
        pg.click('#tabs [data-go=pulpit]'); pg.click('[data-go=dostosuj]'); pg.wait_for_timeout(200)
        pg.click('#dashAdd'); pg.wait_for_timeout(200)
        cat = pg.inner_text('#widgetCat')
        ok('katalog: grupa „Kafelki”; „Radio i dzień” już na pulpicie (domyślnie na górze)', 'KAFELKI · POŁOWA SZEROKOŚCI' in cat and all(pg.locator(f'[data-addw={k}]').count() == 1 for k in KAF[1:]) and pg.locator('[data-addw=kdzien]').count() == 0 and pg.evaluate("import('./js/dash.js').then(m => m.layout()[0].id)") == 'kdzien', cat[cat.find('KAFELKI'):][:200].replace('\n', ' | '))
        for k in KAF[1:]: pg.click(f'[data-addw={k}]')
        lay = pg.evaluate("JSON.parse(localStorage.getItem('ms.dash'))")
        sz = {x['id']: x['size'] for x in lay}
        ok('kafelki dochodzą do obecnych widżetów, ½ domyślnie (oprócz Radio i dzień, Akcje)', all(k in sz for k in KAF) and 'stan' in sz and sz['kbat'] == 'half' and sz['kdzien'] == 'full' and sz['kakcje'] == 'full', str(sz))
        pg.mouse.click(195, 20); pg.click('#tabs [data-go=pulpit]'); pg.wait_for_timeout(700)
        T = lambda k: pg.inner_text(f'#dash > [data-w={k}]').replace('\n', ' | ')
        ok('Radio i dzień: nazwa, płytka · firmware, wschód i zachód', 'Pawlo_Bielsko' in T('kdzien') and 'v1.17.1' in T('kdzien') and len(re.findall(r'\d\d:\d\d', T('kdzien'))) == 2, T('kdzien'))
        ok('Bateria: procent z oceną i napięcie', re.search(r'\d+% \| ?(dobra|średnia|niska)', T('kbat')) is not None or re.search(r'\d+% (dobra|średnia|niska)', T('kbat')) is not None, T('kbat'))
        ok('Połączenie: Bluetooth, połączono, PIN', 'Bluetooth' in T('kpol') and 'połączono' in T('kpol') and 'PIN' in T('kpol'), T('kpol'))
        ok('Radio: MHz, preset, SF · kHz, CR w osobnej linii', 'MHz' in T('kradio') and 'SF6 · 62,5 kHz' in T('kradio') and re.search(r'\| CR 4/\d · \d+ dBm', T('kradio')) is not None, T('kradio'))
        ok('GPS: źródło i współrzędne', ('Telefon' in T('kgps') or 'Radio' in T('kgps')) and re.search(r'\d+\.\d{4}, \d+\.\d{4}', T('kgps')) is not None, T('kgps'))
        ok('Węzły: w zasięgu, zapisane, advert', 'w zasięgu' in T('kwez') and 'zapisanych' in T('kwez'), T('kwez'))
        ok('Czaty: dwie ostatnie rozmowy', pg.locator('#dash > [data-w=kczat] .kc').count() == 2, T('kczat'))
        ok('Akcje: Advert, Discovery, Moje RPT, Lokalizacja ze stanem + Narzędzia', re.match(r'Advert \| nie wysłany \| Discovery \| (szukam…|\d+ RPT w zasięgu|brak odpowiedzi) \| Moje RPT \| \S.* \| Lokalizacja \| (nie )?udostępniam \| Narzędzia', T('kakcje')) is not None, T('kakcje'))
        ok('Akcje: niskie przyciski (ikona i tekst w wierszu)', (lambda bb: bb is not None and bb['height'] < 70)(pg.locator('#dash > [data-w=kakcje] .kact').first.bounding_box() if pg.locator('#dash > [data-w=kakcje] .kact').count() else None))
        ok('kafelki ½ obok siebie', pg.locator('#dash > [data-w=kbat]').bounding_box()['y'] == pg.locator('#dash > [data-w=kpol]').bounding_box()['y'])
        pg.click('#dash > [data-w=kbat] .ktile'); pg.wait_for_timeout(300); ok('Bateria → ekran baterii', pg.is_visible('#scr-bateria')); pg.click('#scr-bateria [data-go=back]'); pg.wait_for_timeout(300)
        pg.click('#dash > [data-w=kakcje] [data-kact=advert]'); pg.wait_for_timeout(300); ok('Advert → arkusz advertu', pg.is_visible('#sheetAdvert'))
        pg.click('#advZero'); pg.wait_for_timeout(1500); pg.screenshot(path='/tmp/ms-shots/kakcje.png')
        ok('Advert po wysłaniu: „przed chwilą”', 'Advert | przed chwilą' in T('kakcje'), T('kakcje')[:60])
        b.close()
finally:
    srv.terminate()
print('BŁĘDY JS:', errors); print('BŁĘDY:', bad)
