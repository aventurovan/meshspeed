import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8769', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []
V = '.screen:not([hidden]) '
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js'); pg = ctx.new_page()
        pg.on('dialog', lambda d: d.accept())
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto('http://localhost:8769/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('[data-sc=repeatery]'); pg.wait_for_timeout(300); print('LISTA:', pg.inner_text('#rlList')[:120])
        pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(300)
        pg.fill('#rpPass', 'zle'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(1200); print('ZŁE:', pg.inner_text('#toast'))
        pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
        print('KAFLE:', pg.inner_text('#rpTiles').replace('\n', ' | '))
        pg.click('[data-ra=nb]'); pg.wait_for_timeout(1200); print('SĄSIEDZI:', pg.inner_text('#rpNb').replace('\n', ' | '))
        pg.click('[data-ra=tel]'); pg.wait_for_timeout(1200); print('TELEMETRIA:', pg.inner_text('#rpTel').replace('\n', ' | '))
        pg.click('#rpQuick [data-q="get radio"]'); pg.wait_for_timeout(2000); print('CLI:', pg.inner_text('#rpCli').replace('\n', ' | '))
        pg.click('[data-ra=reboot]'); pg.wait_for_timeout(1500)
        pg.screenshot(path='/tmp/h1_rpt.png', full_page=True)
        pg.click(V + '[data-go=back]'); pg.wait_for_timeout(300); print('MOJE:', pg.inner_text('#rlList').replace('\n', ' | '))
        pg.screenshot(path='/tmp/h2_lista.png')
        pg.reload(); pg.wait_for_timeout(5000)
        pg.click('[data-sc=repeatery]'); pg.click('#rlList [data-rp] >> nth=0'); pg.wait_for_timeout(2500)
        print('AUTO-LOGIN:', pg.inner_text('#rpRole'), '|', pg.inner_text('#rpTiles')[:60].replace('\n', ' '))
        pg.click('#tabs [data-go=wezly]'); pg.click('[data-nf="2"]'); pg.click('#nodeList [data-cm] >> nth=0'); pg.wait_for_timeout(300); pg.click('#ctMain [data-tr]'); pg.wait_for_timeout(300); print('TRACE Z WĘZŁÓW OK:', pg.is_visible('#scr-trace'))
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
