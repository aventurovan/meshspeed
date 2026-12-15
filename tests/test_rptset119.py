# Ustawienia repeatera pod MeshCore 1.19: hasło tylko do odczytu, lokalizacja w advercie, status GPS po polsku, odmowy po polsku; na 1.18 nowe wiersze ukryte
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8776', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
bad = []; errors = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
def wait(pg): pg.wait_for_timeout(200); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=60000)
def start(p, fw119):
    br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844})
    ctx.add_init_script(path='tests/mock-ble.js'); ctx.add_init_script("window.__rptCfg = true; window.__cliDelay = 60;" + ("window.__fw119 = true;" if fw119 else ''))
    ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
    pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept()); pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto('http://localhost:8776/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(5000)
    pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=repeatery]'); pg.wait_for_timeout(500)
    pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(300)
    pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
    pg.click('[data-ra=set]'); pg.wait_for_selector('#scr-rptset:not([hidden])'); wait(pg)
    for sec in ['adv', 'acc', 'pwr']: pg.click(f'[data-rso={sec}]'); wait(pg)
    return br, pg
try:
    with sync_playwright() as p:
        br, pg = start(p, False)
        t = pg.inner_text('#rsetBody')
        ok('1.18: bez hasła tylko do odczytu i lokalizacji w advercie', 'Hasło tylko do odczytu' not in t and 'Lokalizacja w advercie' not in t and 'Hasło gościa' in t)
        pg.click('[data-rst=gps]'); pg.click('#rsSave'); pg.wait_for_selector('[data-rsa=gpsloc]', timeout=15000)
        s = pg.inner_text('#rsetBody'); ok('1.18: GPS po polsku', 'aktywny · fix · 7 sat.' in s, [l for l in s.split('\n') if 'sat' in l])
        br.close()
        br, pg = start(p, True)
        t = pg.inner_text('#rsetBody')
        ok('1.19: wiersze hasła tylko do odczytu i lokalizacji w advercie', 'Hasło tylko do odczytu' in t and 'Lokalizacja w advercie' in t)
        ok('lokalizacja w advercie: z ustawień', pg.locator('[data-rsg=advloc].on').inner_text() == 'z ustawień')
        pg.click('[data-rsg=advloc][data-v=share]'); pg.click('#rsSave'); pg.wait_for_function("document.getElementById('rsBar').hidden", timeout=20000)
        ok('lokalizacja w advercie zapisana: z GPS', pg.evaluate("window.__rptCfgState['advert.loc']") == 'share')
        pg.click('[data-rse=rop]'); pg.wait_for_selector('#sheetRsEdit:not([hidden])'); pg.fill('#rsIn', 'gosc'); pg.click('#rsEdGo'); pg.wait_for_timeout(1500)
        ok('to samo hasło co gościa — odmowa po polsku', 'hasło musi być inne niż hasło admina i gościa' in pg.inner_text('#toast'), pg.inner_text('#toast'))
        if pg.is_visible('#sheetRsEdit'): pg.fill('#rsIn', 'czyt1'); pg.click('#rsEdGo')
        else: pg.click('[data-rse=rop]'); pg.fill('#rsIn', 'czyt1'); pg.click('#rsEdGo')
        pg.wait_for_function("window.__rptCfgState['ro.password'] === 'czyt1'", timeout=15000); wait(pg)
        ok('hasło tylko do odczytu ustawione', '•••••' in pg.inner_text('[data-rse=rop]'))
        pg.click('[data-rse=pass]'); pg.fill('#rsIn', 'czyt1'); pg.click('#rsEdGo'); pg.wait_for_timeout(1500)
        ok('hasło admina = tylko do odczytu — odmowa po polsku', 'hasło musi być inne niż hasło gościa i tylko do odczytu' in pg.inner_text('#toast'), pg.inner_text('#toast'))
        if pg.is_visible('#sheetRsEdit'): pg.click('#sheetRsEdit .handle', force=True); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        pg.evaluate("document.querySelectorAll('.sheet').forEach(s => s.hidden = true); document.getElementById('scrim') && (document.getElementById('scrim').hidden = true)")
        pg.click('[data-rst=gps]'); pg.click('#rsSave'); pg.wait_for_selector('[data-rsa=gpsloc]', timeout=15000)
        s = pg.inner_text('#rsetBody'); ok('1.19: GPS po polsku', 'aktywny · 7 sat., fix 2 min temu · co 5 min' in s, [l for l in s.split('\n') if 'sat' in l])
        pg.locator('[data-rsg=advloc] >> nth=0').scroll_into_view_if_needed(); pg.screenshot(path='/tmp/ms-shots/rs119a.png'); pg.locator('[data-rse=rop]').scroll_into_view_if_needed(); pg.screenshot(path='/tmp/ms-shots/rs119b.png'); pg.locator('[data-rsa=gpsloc]').scroll_into_view_if_needed(); pg.screenshot(path='/tmp/ms-shots/rs119c.png')
        # logowanie hasłem tylko do odczytu → rola „Tylko odczyt”, bez działań admina
        pg.click('#scr-rptset [data-go=back]'); pg.wait_for_timeout(300)
        pg.evaluate("(async () => { const m = await import('./js/repeater.js'); const r = await import('./js/radio.js'); const pk = [...r.R.contacts.values()].find(c => c.name.includes('Skrzy')).pubKey; await m.login(pk, 'czyt1', false); })()"); pg.wait_for_timeout(800)
        ok('rola: Tylko odczyt', pg.inner_text('#rpRole') == 'Tylko odczyt', pg.inner_text('#rpRole'))
        ok('tylko odczyt: Ustawienia niedostępne', pg.locator('[data-ra=set]').is_disabled())
        print('BŁĘDY JS:', errors)
        if bad or errors: print('ZLE razem:', bad)
finally: srv.kill()
