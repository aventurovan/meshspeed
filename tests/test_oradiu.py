# Strona „O radiu” (pierścienie → strona, zegar radia) oraz zegar repeatera: ostrzeżenie, synchronizacja ręczna i automatyczna
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8799', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
S = '/tmp/ms-shots/'; bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); err = []; pg.on('pageerror', lambda e: err.append(str(e))); pg.on('dialog', lambda d: d.accept())
        pg.goto('http://localhost:8799/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4500)
        pg.evaluate('window.__clockSkew = -300')
        pg.click('#ringBatt'); pg.wait_for_timeout(2500)
        ok('pierścienie otwierają „O radiu”', pg.is_visible('#scr-oradiu'), pg.inner_text('#orSub'))
        ok('na żywo: Czas pracy, odebrane/wysłane', 'Czas pracy' in pg.inner_text('#orLive') and '18' in pg.inner_text('#orTraffic') and '%' in pg.inner_text('#orBatt'), pg.inner_text('#orLive').replace('\n', ' ')[:160])
        t = pg.inner_text('#orTime').replace('\n', ' ')
        ok('zegar radia: różnica 5 min i przycisk Ustaw', 'spóźnia się o 5 min' in t and pg.is_visible('#orClockFix'), t)
        pg.screenshot(path=S + 'o1.png', full_page=False); pg.evaluate("document.querySelector('#scr-oradiu .scroll').scrollTo(0, 9999)"); pg.wait_for_timeout(200); pg.screenshot(path=S + 'o2.png')
        pg.evaluate('window.__clockSkew = 0'); pg.click('#orClockFix'); pg.wait_for_timeout(1200)
        ok('po ustawieniu: zgodny z telefonem', 'zgodny z telefonem' in pg.inner_text('#orTime'))
        pg.click('#orTime [data-go=ustpol]'); pg.wait_for_timeout(900); ok('strefa czasowa: ustawienie widoczne', pg.is_visible('#upTz') and 'Strefa czasowa' in pg.inner_text('#upTz'), pg.inner_text('#upTz').replace('\n', ' ')[:80]); pg.click('#scr-ustpol [data-go=back]'); pg.wait_for_timeout(300)
        pg.click('#orLinks [data-go=radio]'); pg.wait_for_timeout(300); ok('skrót do „Nazwa i radio”', pg.is_visible('#scr-radio'))
        pg.click('#scr-radio [data-go=back]'); pg.click('#scr-oradiu [data-go=back]'); pg.wait_for_timeout(300); ok('Pulpit: bez nazwy i ustawień radia pod „MeshSpeed”, na górze kafelek „Radio i dzień”', not pg.is_visible('#nodeName') and not pg.is_visible('#radioSum') and pg.evaluate("import('./js/dash.js').then(m => m.layout()[0].id)") == 'kdzien' and pg.is_visible('#dash > [data-w=kdzien]')); pg.click('#dash > [data-w=kdzien] .ktile'); pg.wait_for_timeout(300); ok('„Radio i dzień” otwiera „O radiu”', pg.is_visible('#scr-oradiu')); pg.click('#scr-oradiu [data-go=back]')
        # repeater: zły zegar
        pg.evaluate('window.__rptSkew = -7200')
        pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=repeatery]'); pg.wait_for_timeout(300)
        pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(300)
        pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_function("document.getElementById('rpClock').innerText.includes('spóźnia')", timeout=20000)
        pg.wait_for_function("document.getElementById('rpTiles').innerText.includes('v1.17.1')", timeout=20000)
        tt = pg.inner_text('#rpTiles').replace('\n', ' ')
        ok('kafelki statusu: zegar repeatera z datą i wersja firmware', 'Zegar' in tt and 'Firmware v1.17.1' in tt and __import__('re').search(r'Zegar \d\d\.\d\d \d\d:\d\d', tt), tt[-120:])
        pg.screenshot(path=S + 'o4.png')
        ok('ostrzeżenie po zalogowaniu jako admin', 'spóźnia się o 2 h' in pg.inner_text('#rpClock'), pg.inner_text('#rpClock').replace('\n', ' ')[:120]); pg.screenshot(path=S + 'o3.png')
        pg.click('[data-rc=sync]'); pg.wait_for_function("document.getElementById('rpClock').innerText.includes('jest dobry')", timeout=20000)
        ok('synchronizacja ręczna', True, pg.inner_text('#toast'))
        # zegar w przyszłości: zwykła synchronizacja odmawia, „Cofnij zegar” = clkreboot + logowanie + clock sync
        pg.evaluate('window.__rptSkew = 3 * 3600; window.__cliLog = []'); pg.click('#rpClock [data-rc]') if pg.locator('#rpClock [data-rc=check]').count() else None
        pg.evaluate("(async () => { const m = await import('./js/repeater.js'); })()")
        pg.click('[data-ra=status]'); pg.wait_for_function("document.getElementById('rpClock').innerText.includes('spieszy')", timeout=20000)
        ok('zegar w przyszłości: przycisk „Cofnij zegar”', pg.locator('[data-rc=reset]').count() == 1, pg.inner_text('#rpClock').replace('\n', ' ')[:160])
        pg.screenshot(path=S + 'o5.png')
        pg.click('[data-rc=reset]'); pg.wait_for_function("document.getElementById('rpClock').innerText.includes('jest dobry')", timeout=90000)
        ok('cofnięcie zegara: clkreboot, logowanie, clock sync', pg.evaluate("window.__cliLog.filter(c => c !== 'clock' && c !== 'ver')") == ['clkreboot', 'clock sync'] and pg.evaluate('window.__rptSkew') == 0, pg.evaluate('window.__cliLog'))
        # automatyczna po zalogowaniu
        pg.check('#rpAutoClock'); pg.evaluate('window.__rptSkew = -86400 * 3; window.__cliLog = []')
        pg.reload(); pg.wait_for_timeout(5000); pg.evaluate('window.__rptSkew = -86400 * 3; window.__cliLog = []')
        pg.click('[data-sc=repeatery]'); pg.click('#rlList [data-rp] >> nth=0')
        pg.wait_for_function("document.getElementById('rpClock').innerText.includes('zsynchronizowany')", timeout=30000)
        ok('synchronizacja automatyczna po zalogowaniu', 'clock sync' in pg.evaluate('window.__cliLog'), str(pg.evaluate('window.__cliLog')))
        print('BŁĘDY JS:', err)
        if bad or err: print('ZLE razem:', bad)
finally: srv.kill()
