import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8766', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js'); pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        pg.goto('http://localhost:8766/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0')
        pg.wait_for_timeout(5000)
        pg.screenshot(path='/tmp/e1_pulpit.png')
        print('PULPIT ROZMOWY:', pg.inner_text('#chatList'))
        pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(300); pg.screenshot(path='/tmp/e2_czaty.png')
        print('CZATY:', pg.inner_text('#convList'))
        pg.click('#convList [data-conv="ch:11223344556677889900aabbccddeeff"]'); pg.wait_for_timeout(500)
        t = pg.inner_text('#msgList'); print('ROZMOWA:', t)
        assert 'E40D→A3F1→7C02' in t and '×3' in t and '3 hopy' in t, 'meta'
        pg.fill('#msgInput', 'Słyszę Cię, 2 hopy'); pg.click('#msgSend'); pg.wait_for_timeout(1500)
        t = pg.inner_text('#msgList'); print('PO WYSŁANIU:', t[-120:])
        assert 'Powtórzone ×2' in t, 'echo'
        pg.screenshot(path='/tmp/e3_rozmowa.png')
        pg.click('.screen:not([hidden]) [data-go=back]'); pg.wait_for_timeout(200)
        pg.click('#tabs [data-go=wezly]'); pg.wait_for_timeout(300); pg.click('[data-nf="2"]'); pg.wait_for_timeout(200)
        pg.screenshot(path='/tmp/e4_wezly.png'); print('WEZLY:', pg.inner_text('#nodeList')[:200])
        pg.click('[data-nf="1"]'); pg.click('[data-dm] >> nth=0'); pg.wait_for_timeout(300)
        pg.fill('#msgInput', 'Test DM'); pg.click('#msgSend'); pg.wait_for_timeout(9500)
        t = pg.inner_text('#msgList'); print('DM:', t); assert 'Doręczono' in t
        print('próby DM:', pg.evaluate('window.__dmAttempts'))
        pg.click('.screen:not([hidden]) [data-go=back]'); pg.click('#tabs [data-go=pulpit]'); pg.click('[data-go=ustawienia]'); pg.click('[data-go=ustczaty]'); pg.wait_for_timeout(200)
        pg.click('[data-meta=trace]'); pg.wait_for_timeout(200); pg.screenshot(path='/tmp/e5_ustczaty.png')
        print('PODGLĄD:', pg.inner_text('#metaPreview'))
        pg.reload(); pg.wait_for_timeout(3000); pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(300)
        print('PO RESTARCIE:', pg.inner_text('#convList')[:200])
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
