# Stała trasa do repeatera: ustawienie jak w Trace, zapis w radiu przed logowaniem i zapytaniami, komunikat gdy nie odpowiada
import subprocess, time, sys, json
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
PORT = 8832
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []
SHOT = sys.argv[1] if len(sys.argv) > 1 else None
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4000)
        pg.click('[data-sc=repeatery]'); pg.wait_for_timeout(400); pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(600)
        vis = pg.is_visible
        ok('przełącznik trasy w karcie logowania, domyślnie flood', vis('#rpPathIn [data-pm="0"].on') and not vis('#rpPathPick'))
        pg.click('#rpPathIn [data-pm="1"]'); pg.wait_for_timeout(200)
        ok('stała trasa: lista repeaterów do dodania', vis('#rpPathPick') and pg.locator('#rpPathList [data-padd]').count() >= 2)
        pg.fill('#rpPathQ', 'klim'); pg.wait_for_timeout(200); pg.click('#rpPathList [data-padd] >> nth=0'); pg.fill('#rpPathQ', ''); pg.wait_for_timeout(200)
        pg.click('#rpPathList [data-padd]:not([disabled]) >> nth=0'); pg.wait_for_timeout(200)
        codes = pg.eval_on_selector_all('#rpPathIn .hopchip', 'e => e.map(x => x.firstChild.textContent)')
        ok('dwa kody w trasie i podgląd', len(codes) == 2 and 'Ty → ' + ' → '.join(codes) in pg.inner_text('#rpPathIn'), str(codes))
        SHOT and pg.screenshot(path=f'{SHOT}/trasa_1.png')
        ok('nagłówek pokazuje stałą trasę', 'stała trasa: ' + ' → '.join(codes) in pg.inner_text('#rpSub'), pg.inner_text('#rpSub'))
        for i in range(10): 
            if pg.locator('#rpPathList [data-padd]:not([disabled])').count(): pg.click('#rpPathList [data-padd]:not([disabled]) >> nth=0'); pg.wait_for_timeout(80)
        n = pg.locator('#rpPathIn .hopchip').count(); ok('najwyżej 8 repeaterów', n <= 8, str(n))
        while pg.locator('#rpPathIn .hopchip').count() > 2: pg.click('#rpPathIn .hopchip >> nth=-1'); pg.wait_for_timeout(80)
        pg.evaluate('window.__f9 = null; window.__n13 = 0')
        pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
        f9 = pg.evaluate('window.__f9'); n13 = pg.evaluate('window.__n13')
        want = [int(c[i:i + 2], 16) for c in codes for i in (0, 2)]
        ok('przed logowaniem trasa wpisana do radia (bez kasowania na flood)', f9 is not None and f9[35] == (1 << 6) | 2 and f9[36:40] == want and n13 == 0, f'{f9[35] if f9 else None} {f9[36:40] if f9 else None} {want} reset={n13}')
        ok('zalogowano; wiersz „Trasa do repeatera” ze stałą trasą', vis('#rpPathCard') and 'stała · ' + ' → '.join(codes) in pg.inner_text('#rpPathCard'), pg.inner_text('#rpPathCard').replace('\n', ' '))
        pg.evaluate('window.__f9 = null'); pg.click('[data-ra=status]'); pg.wait_for_timeout(1500)
        ok('status też idzie stałą trasą', pg.evaluate('window.__f9') is not None and pg.evaluate('window.__n13') == 0)
        ok('„Teraz w radiu”: trasa z radia z kodami', 'Teraz w radiu: ' + ' → '.join(codes)[:4] in pg.inner_text('#rpPathCard') and '2 hopy' in pg.inner_text('#rpPathCard'), pg.inner_text('#rpPathCard').replace('\n', ' '))
        # bezpośrednio (0 hop)
        pg.click('#rpPathCard [data-pm=edit]'); pg.wait_for_timeout(200); pg.click('#rpPathCard [data-pm="2"]'); pg.wait_for_timeout(200)
        ok('bezpośrednio: bez listy repeaterów', not vis('#rpPathPick') and '0 hop' in pg.inner_text('#rpPathCard'))
        pg.click('#rpPathCard [data-pm=done]'); pg.evaluate('window.__f9 = null; window.__n13 = 0'); pg.click('[data-ra=status]'); pg.wait_for_timeout(1500)
        f9 = pg.evaluate('window.__f9')
        ok('bezpośrednio: do radia trasa 0 hop, bez kasowania na flood', f9 is not None and (f9[35] & 63) == 0 and pg.evaluate('window.__n13') == 0, str(f9[35] if f9 else None))
        ok('bezpośrednio: nagłówek i „Teraz w radiu”', 'trasa: bezpośrednio' in pg.inner_text('#rpSub') and 'Teraz w radiu: bezpośrednio' in pg.inner_text('#rpPathCard'), pg.inner_text('#rpSub') + ' | ' + pg.inner_text('#rpPathCard').replace('\n', ' '))
        pg.screenshot(path='/tmp/ms-shots/trasa0.png')
        pg.click('#rpPathCard [data-pm=edit]'); pg.wait_for_timeout(200); pg.click('#rpPathCard [data-pm="1"]'); pg.click('#rpPathCard [data-pm=done]'); pg.wait_for_timeout(200)
        pg.click('[data-ra=path]'); pg.wait_for_timeout(300); ok('„Resetuj ścieżkę” nie kasuje stałej trasy', pg.evaluate('window.__n13') == 0)
        SHOT and pg.screenshot(path=f'{SHOT}/trasa_2.png')
        # po restarcie aplikacji trasa zostaje; repeater nie odpowiada → komunikat
        pg.reload(); pg.wait_for_timeout(4000); pg.evaluate('window.__mockNoReply = true'); pg.click('[data-sc=repeatery]'); pg.wait_for_timeout(400); pg.click('#rlList [data-rp] >> nth=0'); pg.wait_for_timeout(600)
        ok('trasa zapamiętana na stałe', 'stała trasa: ' + ' → '.join(codes) in pg.inner_text('#rpSub'), pg.inner_text('#rpSub'))
        if True:
            pg.wait_for_function("!document.getElementById('rpPathWarn').hidden", timeout=150000)  # automatyczne logowanie: 3 próby stałą trasą + flood — repeater milczy
            ok('komunikat: stała trasa nie odpowiada', vis('#rpPathWarn') and 'Stała trasa nie odpowiada' in pg.inner_text('#rpPathWarn'), pg.inner_text('#rpPathWarn')[:80] if vis('#rpPathWarn') else '')
            SHOT and pg.screenshot(path=f'{SHOT}/trasa_3.png')
            pg.evaluate('window.__mockNoReply = false; window.__n13 = 0'); pg.click('[data-pf=flood]'); pg.wait_for_timeout(2500)
            ok('„Spróbuj floodem”: flood, logowanie się udaje, trasa zostaje zapisana', pg.evaluate('window.__n13') >= 1 and not vis('#rpPathWarn') and 'trasa: flood' in pg.inner_text('#rpSub') and vis('#rpPathCard'), pg.inner_text('#rpSub'))
            pg.click('#rpPathCard [data-pm=edit]'); pg.wait_for_timeout(200); pg.click('#rpPathCard [data-pm="1"]'); pg.wait_for_timeout(200)
            ok('po przełączeniu z powrotem kody są te same', pg.eval_on_selector_all('#rpPathCard .hopchip', 'e => e.map(x => x.firstChild.textContent)') == codes)
        else: ok('ekran logowania po restarcie', False)
        # stała trasa milczy 3 razy → flood się udaje: komunikat i dalej flood w tej sesji
        pg.click('#rpPathCard [data-pm=done]') if pg.is_visible('#rpPathCard [data-pm=done]') else None
        pg.click('#rpPathCard [data-pm=edit]'); pg.wait_for_timeout(200); pg.click('#rpPathCard [data-pm="1"]'); pg.click('#rpPathCard [data-pm=done]'); pg.wait_for_timeout(200)
        pg.click('#rpLogout'); pg.wait_for_timeout(300)
        pg.evaluate('window.__noReplyN = 3; window.__nLogin = 0; window.__n13 = 0'); pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(1500)
        lbl = pg.inner_text('#rpLoginBtn')
        ok('logowanie stałą trasą: licznik prób', 'Loguję zapamiętaną trasą 1/3' in lbl, lbl)
        pg.wait_for_function("document.getElementById('rpRole') && document.getElementById('rpRole').innerText === 'Admin'", timeout=120000)
        ok('po 3 nieudanych próbach: flood i zalogowano', pg.evaluate('window.__nLogin') == 4 and pg.evaluate('window.__n13') >= 1, f"logowań {pg.evaluate('window.__nLogin')}, reset {pg.evaluate('window.__n13')}")
        ok('komunikat: połączono floodem', vis('#rpPathWarn') and 'połączono floodem' in pg.inner_text('#rpPathWarn'), pg.inner_text('#rpPathWarn')[:120] if vis('#rpPathWarn') else '')
        pg.evaluate('window.__f9 = null'); pg.click('[data-ra=status]'); pg.wait_for_timeout(1500)
        ok('w tej sesji bez wpisywania stałej trasy', pg.evaluate('window.__f9') is None)
        pg.click('[data-pf=flood]'); pg.wait_for_timeout(300)
        # flood z trasą zapamiętaną w radiu: bez kasowania, a po 3 próbach flood
        pg.evaluate("""(async () => { const r = await import('./js/radio.js'); const pk = [...r.R.contacts.keys()].find(k => k.startsWith('7c02')); await r.savePath(pk, { pl: (1 << 6) | 1, bytes: Uint8Array.of(0xa3, 0xf1) }); })()""")
        pg.click('#rpLogout'); pg.wait_for_timeout(300)
        pg.evaluate('window.__nLogin = 0; window.__n13 = 0'); pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
        ok('flood: zapamiętana trasa z radia używana, bez kasowania', pg.inner_text('#rpRole') == 'Admin' and pg.evaluate('window.__n13') == 0 and pg.evaluate('window.__nLogin') == 1, f"reset {pg.evaluate('window.__n13')}")
        pg.click('#rpLogout'); pg.wait_for_timeout(300)
        pg.evaluate('window.__noReplyN = 3; window.__nLogin = 0; window.__n13 = 0'); pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn')
        pg.wait_for_function("document.getElementById('rpRole') && document.getElementById('rpRole').innerText === 'Admin'", timeout=120000)
        ok('flood: zapamiętana trasa milczy 3 razy → szukanie floodem', pg.evaluate('window.__nLogin') == 4 and pg.evaluate('window.__n13') == 1, f"logowań {pg.evaluate('window.__nLogin')}, reset {pg.evaluate('window.__n13')}")
        # wylogowanie: z gościa na admina
        pg.click('#rpPathCard [data-pm=done]') if pg.is_visible('#rpPathCard [data-pm=done]') else None
        pg.click('#rpLogout'); pg.wait_for_timeout(300)
        ok('Wyloguj: znów widać logowanie', vis('#rpLogin') and not vis('#rpLogout') and not vis('#rpRole'))
        pg.fill('#rpPass', 'tajne'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(3000)  # atrapa: „tajne” = gość
        ok('gość', pg.inner_text('#rpRole') == 'Gość' and vis('#rpLogout'), pg.inner_text('#rpRole') + ' | ' + str(vis('#rpLogin')) + ' | ' + pg.inner_text('#rpSub') + ' | ' + (pg.inner_text('#rpPathWarn') if vis('#rpPathWarn') else ''))
        pg.click('#rpLogout'); pg.wait_for_timeout(300); pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
        ok('po wylogowaniu z gościa: admin', pg.inner_text('#rpRole') == 'Admin', pg.inner_text('#rpRole'))
        b.close()
finally: srv.terminate()
print('BŁĘDY JS:', errors); print('WYNIK:', 'ZLE ' + str(bad) if bad else 'wszystko OK')
