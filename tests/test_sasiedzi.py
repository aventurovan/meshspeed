# Sąsiedzi repeatera: lista/mapa, wykrywanie 0-hop (lista odświeża się sama, nowi oznaczeni), usuwanie jednego i wszystkich
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8778', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
bad = []; err = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844})
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        # krótsze wykrywanie w teście
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e))); pg.on('dialog', lambda d: d.accept())
        pg.goto('http://localhost:8778/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=repeatery]'); pg.wait_for_timeout(500)
        pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(300)
        pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
        pg.click('[data-ra=nb]'); pg.wait_for_function("document.querySelectorAll('#rpNb [data-nbp]').length === 20", timeout=20000)
        ok('lista 20 sąsiadów + Wykryj / Usuń wszystkich', pg.is_visible('[data-nba=disc]') and pg.is_visible('[data-nba=clear]'))
        pg.click('[data-nbv=map]'); pg.wait_for_timeout(800)
        ok('mapa: widok, lista ukryta', pg.is_visible('#rpNbMap') and not pg.is_visible('#rpNb') and pg.locator('#rpNbMap .pin').count() >= 1, pg.locator('#rpNbMap .pin').count())
        ok('mapa: legenda SNR', 'SNR ≥ 5' in pg.inner_text('#rpNbMapInfo'))
        pg.locator('#rpNbCard').screenshot(path='/tmp/ms-shots/nb_map.png')
        pg.click('[data-nbv=list]'); pg.wait_for_timeout(300)
        pg.click('[data-nba=disc]'); pg.wait_for_selector('#rpNbDisc:not([hidden])', timeout=20000)
        ok('wykrywanie: pasek i licznik', 'zapytanie 0-hop' in pg.inner_text('#rpNbDisc') and 'Wykrywam' in pg.inner_text('[data-nba=disc]'), pg.inner_text('[data-nba=disc]'))
        ok('polecenie discover.neighbors', 'discover.neighbors' in pg.evaluate("window.__cliLog.join('|')"))
        pg.wait_for_function("document.querySelectorAll('#rpNb .nb-new').length === 2", timeout=40000)
        ok('po odświeżeniu: 2 nowi oznaczeni', pg.locator('#rpNb [data-nbp]').count() == 22)
        pg.locator('#rpNbCard').screenshot(path='/tmp/ms-shots/nb_disc.png')
        # arkusz sąsiada i usunięcie jednego
        first = pg.get_attribute('#rpNb [data-nbp] >> nth=1', 'data-nbp')
        pg.click('#rpNb [data-nbp] >> nth=1'); pg.wait_for_selector('#sheetNb:not([hidden])')
        ok('arkusz: SNR, słyszany, przyciski', 'SNR' in pg.inner_text('#nbShTiles') and pg.is_visible('#nbShDel') and pg.is_visible('#nbShMap'))
        pg.screenshot(path='/tmp/ms-shots/nb_sheet.png')
        pg.click('#nbShDel'); pg.wait_for_timeout(2500)
        ok('usunięto jednego', pg.locator(f'#rpNb [data-nbp="{first}"]').count() == 0 and f'neighbor.remove {first}' in pg.evaluate("window.__cliLog.join('|')"))
        pg.wait_for_selector('#rpNbDisc', state='hidden', timeout=80000)
        # zakończenie wykrywania przed czasem
        pg.click('[data-nba=disc]'); pg.wait_for_selector('#rpNbDisc:not([hidden])', timeout=20000)
        ok('wykrywanie: przycisk „Zakończ teraz”', pg.is_visible('[data-nba=end]'))
        pg.locator('#rpNbCard').screenshot(path='/tmp/ms-shots/nb_end.png')
        t0 = time.time(); pg.click('[data-nba=end]'); pg.wait_for_selector('#rpNbDisc', state='hidden', timeout=15000)
        ok('zakończono od razu, przyciski znów aktywne', time.time() - t0 < 15 and pg.is_enabled('[data-nba=disc]') and 'Wykryj' in pg.inner_text('[data-nba=disc]'), f'{time.time() - t0:.1f} s · ' + pg.inner_text('#toast'))
        ok('po 60 s wykrywanie się kończy', not pg.is_disabled('[data-nba=clear]'))
        pg.click('[data-nba=clear]'); pg.wait_for_function("document.querySelectorAll('#rpNb [data-nbp]').length === 0", timeout=30000)
        ok('usuń wszystkich: pusty klucz', 'neighbor.remove |' in pg.evaluate("window.__cliLog.join('|') + '|'") and 'Repeater nie słyszał' in pg.inner_text('#rpNb'))
        print('BŁĘDY JS:', err)
        if bad or err: print('ZLE razem:', bad)
finally: srv.kill()
