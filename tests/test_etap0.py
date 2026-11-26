import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js')
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        pg.goto('http://localhost:8765/index.html')
        pg.wait_for_selector('.dev')
        pg.screenshot(path='/tmp/s1_parowanie.png')
        pg.click('.dev >> nth=0')
        pg.wait_for_selector('#scr-pulpit:not([hidden])')
        pg.wait_for_timeout(2500)
        pg.screenshot(path='/tmp/s2_pulpit.png')
        txt = pg.inner_text('#scr-pulpit')
        print(txt)
        assert '198' in txt and 'z 500 miejsc' in txt, 'kontakty'
        assert not pg.is_visible('#gpsPill') and not pg.is_visible('#radioSum'), 'pod MeshSpeed bez danych radia'
        assert 'Repeater Skrzyczne' in txt and '7C02' in txt, 'advert'
        assert 'bezpośrednio' in txt
        pg.click('[data-sc=advert]'); pg.wait_for_timeout(300); pg.screenshot(path='/tmp/s3_advert.png')
        pg.click('#advFlood'); pg.wait_for_timeout(300)
        assert pg.evaluate('window.__adverts') == 1
        pg.click('[data-go=ustawienia]'); pg.wait_for_timeout(300); pg.screenshot(path='/tmp/s4_ustawienia.png')
        print(pg.inner_text('#scr-ustawienia'))
        pg.click('.screen:not([hidden]) [data-go=back]'); pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(200)
        assert pg.is_visible('#scr-czaty')
        pg.click('#tabs [data-go=pulpit]')
        pg.evaluate('window.__MS_MOCK_BLE.kill()'); pg.wait_for_timeout(500)
        pg.screenshot(path='/tmp/s5_zerwane.png')
        print('BANNER:', pg.inner_text('#connBanner'))
        pg.wait_for_timeout(2500)
        print('PO PONOWIENIU:', pg.is_hidden('#connBanner'))
        # restart aplikacji: zapamiętane radio
        pg.reload(); pg.wait_for_timeout(2500)
        print('RESTART pulpit:', pg.is_visible('#scr-pulpit'), pg.is_hidden('#connBanner'))
        b.close()
finally:
    srv.terminate()
print('BŁĘDY:', errors)
