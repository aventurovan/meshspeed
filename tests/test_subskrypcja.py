# Obserwacja repeatera (subskrypcja telemetrii, MeshCore 1.19): ramka 50/8, odpowiedź z regionem, odczyt wysłany przez repeater, alarm baterii, koniec obserwacji (50/9)
import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8777', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
bad = []; errors = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
def start(p, extra=''):
    br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844})
    ctx.add_init_script(path='tests/mock-ble.js'); ctx.add_init_script("window.__rptCfg = true; window.__fw119 = true;" + extra)
    ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
    pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept()); pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto('http://localhost:8777/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(5000)
    pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=repeatery]'); pg.wait_for_timeout(500)
    pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(300)
    pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
    return br, pg
try:
    with sync_playwright() as p:
        br, pg = start(p)
        ok('karta obserwacji po zalogowaniu', pg.is_visible('#rpObsCard') and pg.is_enabled('#rpObsOn'))
        pg.fill('#rpObsA', '3,6'); pg.click('#rpObsOn'); pg.wait_for_timeout(3000)
        req = pg.evaluate('window.__subReq[0]')
        ok('ramka subskrypcji: typ 8, 3600 s, progi 0,1 V i 2 °C', req[0] == 8 and req[5] == 0x10 and req[6] == 0x0e and req[9:] == [1, 116, 0, 10, 1, 103, 0, 20], req)
        t = pg.inner_text('#rpObsCard')
        ok('obserwuję, region i alarm', 'Obserwuję' in t and 'beskidy' in t and 'poniżej 3,60 V' in t, t.replace('\n', ' | ')[:200])
        tel = pg.inner_text('#rpTelCard')
        ok('odczyt wysłany przez repeater w telemetrii', '3,52' in tel and 'sam wysłał' in tel, tel.replace('\n', ' | '))
        ok('alarm baterii (toast)', 'bateria 3,52 V' in pg.inner_text('#toast'), pg.inner_text('#toast'))
        ok('subskrypcja zapamiętana', pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('ms.rptSubs'))).length") == 1)
        pg.locator('#rpObsCard').scroll_into_view_if_needed(); pg.screenshot(path='/tmp/sub_on.png')
        pg.click('#rpObsOff'); pg.wait_for_timeout(1500)
        ok('koniec obserwacji: ramka 9 i czysto', pg.evaluate('window.__subReq.at(-1)[0]') == 9 and pg.evaluate("localStorage.getItem('ms.rptSubs')") == '{}' and pg.is_visible('#rpObsOn'))
        br.close()
        br, pg = start(p, 'window.__subNoRegion = true;')
        pg.click('#rpObsOn'); pg.wait_for_timeout(2500)
        ok('bez regionu: odmowa po polsku', 'nie ma domyślnego regionu' in pg.inner_text('#toast'), pg.inner_text('#toast'))
        br.close()
        print('BŁĘDY JS:', errors)
        if bad or errors: print('ZLE razem:', bad)
finally: srv.kill()
