# Tryb prosty / zaawansowany: pytanie przy pierwszym uruchomieniu, zakładki, Kontakty z kartą radia, Ustawienia jako zakładka
import subprocess, time, sys
from playwright.sync_api import sync_playwright
PORT = 8831
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []
SHOT = sys.argv[1] if len(sys.argv) > 1 else None
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        def ctx_page(ask):
            ctx = b.new_context(viewport={'width': 390, 'height': 844})
            ctx.add_init_script(path='tests/mock-ble.js')
            if ask: ctx.add_init_script('window.__MS_ASK_MODE = true')
            pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
            pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4000)
            return pg
        tabs = lambda pg: [x.strip() for x in pg.eval_on_selector_all('#tabs button', 'e => e.map(x => x.textContent)')]
        vis = lambda pg, s: pg.is_visible(s)
        shot = lambda pg, n: SHOT and pg.screenshot(path=f'{SHOT}/tryb_{n}.png')
        wide = lambda pg: pg.evaluate('document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".screen:not([hidden]) *")].every(e => { const r = e.getBoundingClientRect(); return r.width === 0 || r.right <= innerWidth + 1 || e.closest(".chips, .leaflet-container") })')
        # --- bez pytania (atrapa): jak dotąd, 5 zakładek
        pg = ctx_page(False)
        ok('domyślnie 5 zakładek', tabs(pg) == ['Pulpit', 'Czaty', 'Węzły', 'Narzędzia', 'Mapper'], tabs(pg))
        ok('domyślnie Pulpit', vis(pg, '#scr-pulpit'))
        # --- nowy użytkownik: pytanie o tryb
        pg = ctx_page(True)
        ok('pytanie o tryb', vis(pg, '#scr-tryb0') and not vis(pg, '#tabs')); shot(pg, 1)
        ok('pytanie mieści się', wide(pg))
        ok('domyślnie zaznaczony Prosty', pg.get_attribute('[data-mode0=prosty]', 'aria-pressed') == 'true')
        pg.click('[data-mode0=zaaw]'); ok('wybór Zaawansowany', pg.get_attribute('[data-mode0=zaaw]', 'aria-pressed') == 'true' and pg.get_attribute('[data-mode0=prosty]', 'aria-pressed') == 'false')
        pg.click('[data-mode0=prosty]'); pg.click('#mode0Go'); pg.wait_for_timeout(500)
        ok('prosty: 3 zakładki', tabs(pg) == ['Kontakty', 'Czaty', 'Ustawienia'], tabs(pg))
        ok('prosty: start na Kontaktach', vis(pg, '#scr-wezly') and pg.inner_text('#wzTitle') == 'Kontakty'); shot(pg, 2)
        ok('prosty: zakładka Kontakty podświetlona', pg.get_attribute('#tabs [data-go=wezly]', 'class') == 'on')
        t = pg.inner_text('#wzRadio'); ok('karta radia', vis(pg, '#wzRadio') and 'połączono' in t and 'Advert' in t, t.replace('\n', ' | '))
        ok('Kontakty mieszczą się', wide(pg))
        pg.click('#wrAdvert'); pg.wait_for_timeout(200); ok('Advert otwiera okno', vis(pg, '#sheetAdvert')); pg.click('#sheetBg', position={'x': 10, 'y': 10}); pg.wait_for_timeout(200)
        pg.click('#wrMain'); pg.wait_for_timeout(300); ok('karta radia → Połączenia', vis(pg, '#scr-polaczenia')); pg.click('.screen:not([hidden]) [data-go=back]'); pg.wait_for_timeout(200)
        ok('wstecz → Kontakty', vis(pg, '#scr-wezly'))
        pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(300); ok('Czaty', vis(pg, '#scr-czaty')); shot(pg, 3)
        pg.click('#tabs [data-go=ustawienia]'); pg.wait_for_timeout(300); shot(pg, 4)
        ok('Ustawienia jako zakładka', vis(pg, '#scr-ustawienia') and not vis(pg, '#scr-ustawienia .back') and pg.get_attribute('#tabs [data-go=ustawienia]', 'class') == 'on')
        ok('schowane wiersze', not vis(pg, '#scr-ustawienia [data-go=ustnarz]') and not vis(pg, '#scr-ustawienia [data-go=repeatery]') and not vis(pg, '#scr-ustawienia [data-go=dostosuj]') and vis(pg, '#scr-ustawienia [data-go=wyglad]'))
        ok('wiersz Tryb aplikacji', pg.inner_text('#stTryb') == 'Prosty' and pg.inner_text('#stWzName') == 'Kontakty i auto-dodawanie')
        ok('Ustawienia mieszczą się', wide(pg))
        pg.click('#scr-ustawienia [data-go=tryb]'); pg.wait_for_timeout(300); shot(pg, 5)
        ok('ekran Tryb aplikacji', vis(pg, '#scr-tryb') and pg.get_attribute('#tbSeg [data-mode=prosty]', 'class') == 'on' and wide(pg))
        ok('przełączniki wyłączone', pg.eval_on_selector_all('[data-tab-on]', 'e => e.map(x => x.getAttribute("aria-checked"))') == ['false'] * 3)
        pg.click('[data-tab-on=mapper]'); pg.wait_for_timeout(200)
        ok('prosty + Mapper', tabs(pg) == ['Kontakty', 'Czaty', 'Mapper', 'Ustawienia'] and pg.get_attribute('#tbSeg [data-mode=prosty]', 'class') != 'on', tabs(pg))
        pg.click('.screen:not([hidden]) [data-go=back]'); pg.wait_for_timeout(200); ok('tryb Własny', pg.inner_text('#stTryb') == 'Własny')
        pg.click('#tabs [data-go=mapper]'); pg.wait_for_timeout(800); ok('Mapper działa', vis(pg, '#scr-mapper'))
        pg.click('#tabs [data-go=ustawienia]'); pg.click('#scr-ustawienia [data-go=tryb]'); pg.wait_for_timeout(300)
        pg.click('#tbSeg [data-mode=zaaw]'); pg.wait_for_timeout(300)
        ok('zaawansowany: 5 zakładek', tabs(pg) == ['Pulpit', 'Czaty', 'Węzły', 'Narzędzia', 'Mapper'], tabs(pg))
        pg.click('.screen:not([hidden]) [data-go=back]'); pg.wait_for_timeout(200)
        ok('Ustawienia znów ze strzałką i wszystkimi wierszami', vis(pg, '#scr-ustawienia .back') and vis(pg, '#scr-ustawienia [data-go=repeatery]') and pg.inner_text('#stTryb') == 'Zaawansowany' and pg.inner_text('#stWzName') == 'Węzły i auto-dodawanie')
        pg.click('.screen:not([hidden]) [data-go=back]'); pg.wait_for_timeout(300); ok('wstecz → poprzedni ekran (Mapper)', vis(pg, '#scr-mapper'))
        pg.click('#tabs [data-go=wezly]'); pg.wait_for_timeout(300); ok('Węzły bez karty radia', pg.inner_text('#wzTitle') == 'Węzły' and not vis(pg, '#wzRadio'))
        # --- prosty, po restarcie: bez pytania, od razu Kontakty; węzeł repeatera ma zarządzanie
        pg.click('#tabs [data-go=pulpit]'); pg.click('[data-go=ustawienia]'); pg.click('#scr-ustawienia [data-go=tryb]'); pg.click('#tbSeg [data-mode=prosty]'); pg.wait_for_timeout(200)
        pg.reload(); pg.wait_for_timeout(4000)
        ok('po restarcie: Kontakty bez pytania', vis(pg, '#scr-wezly') and tabs(pg) == ['Kontakty', 'Czaty', 'Ustawienia'], tabs(pg))
        ok('po restarcie: karta radia połączona', 'połączono' in pg.inner_text('#wzRadio'), pg.inner_text('#wzRadio').replace('\n', ' | '))
        pg.click('[data-nf="2"]'); pg.wait_for_timeout(300); pg.click('#nodeList .node >> nth=0'); pg.wait_for_timeout(400); shot(pg, 6)
        ok('repeater: zarządzanie dostępne', pg.locator('#nodeList [data-rp]').count() > 0)
        b.close()
finally: srv.terminate()
print('BŁĘDY JS:', errors); print('WYNIK:', 'ZLE ' + str(bad) if bad else 'wszystko OK')
