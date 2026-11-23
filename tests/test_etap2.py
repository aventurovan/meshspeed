import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8768', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []
V = '.screen:not([hidden]) '
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js'); pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto('http://localhost:8768/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#tabs [data-go=narzedzia]'); pg.wait_for_timeout(4500); pg.screenshot(path='/tmp/g1_narz.png')
        print('NARZ:', pg.inner_text('#toolTiles').replace('\n', ' | ')[:120])
        pg.click('[data-tool=discovery]'); pg.click('#discBtn'); pg.wait_for_timeout(1600)
        print('LIVE:', pg.inner_text('#discList').replace('\n', ' | '))
        pg.wait_for_timeout(6000); pg.screenshot(path='/tmp/g2_disc.png')
        t = pg.inner_text('#discList'); print('DISC:', t.replace('\n', ' | ')); assert 'Repeater Skrzyczne' in t and 'RPT Klimczok' in t
        pg.click(V + '[data-go=back]'); pg.click('[data-tool=trace]'); pg.wait_for_timeout(300)
        pg.fill('#trSearch', 'RPT Kli'); pg.click('#trPick [data-add] >> nth=0'); pg.fill('#trSearch', 'Skrzy'); pg.click('#trPick [data-add] >> nth=0')
        print('TRASA:', pg.inner_text('#trRouteInfo'))
        pg.click('#trBtn'); pg.wait_for_timeout(2000); pg.screenshot(path='/tmp/g3_trace.png')
        t = pg.inner_text('#trResult'); print('TRACE:', t.replace('\n', ' | ')); assert 'A3F1' in t and 'Ty' in t
        pg.click(V + '[data-go=back]'); pg.click('[data-tool=widmo]'); pg.wait_for_timeout(5000); pg.screenshot(path='/tmp/g4_widmo.png')
        print('WIDMO:', pg.inner_text('#wState').replace('\n', ' | '), '/', pg.inner_text('#wStats').replace('\n', ' '))
        pg.click(V + '[data-go=back]'); pg.click('#tabs [data-go=wezly]'); pg.click('[data-nf="2"]'); pg.click('#nodeList [data-cm] >> nth=0'); pg.wait_for_timeout(300); pg.click('#ctMain [data-tr]'); pg.wait_for_timeout(300)
        print('Z WĘZŁÓW:', pg.inner_text('#trRouteInfo'))
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
