import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8775', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        pg.goto('http://localhost:8775/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        vis = pg.evaluate("[...document.querySelectorAll('#dash > .w')].filter(e => !e.hidden).map(e => e.dataset.w)"); print('DOMYŚLNE:', vis)
        # dodaj repeater do Moich (logowanie)
        pg.click('[data-sc=repeatery]'); pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
        pg.click('#tabs [data-go=pulpit]'); pg.click('[data-go=dostosuj]'); pg.wait_for_timeout(200)
        for w in ['kanal', 'rpt', 'alarmy', 'sasiedzi', 'mapa', 'szybka', 'mapper', 'nowe', 'discovery', 'log', 'telemetria']:
            pg.click('#dashAdd'); pg.click(f'[data-addw={w}]'); pg.mouse.click(195, 20)
        pg.click('#dashEdit .erow:nth-child(5) [data-sz=half]'); pg.click('#dashEdit .erow:nth-child(2) [data-sz=half]')
        n5 = pg.inner_text('#dashEdit .erow:nth-child(5) .nm'); g = pg.locator('#dashEdit .erow:nth-child(5) .grip').bounding_box(); r4 = pg.locator('#dashEdit .erow:nth-child(4)').bounding_box()
        pg.mouse.move(g['x'] + 8, g['y'] + 20); pg.mouse.down(); pg.mouse.move(g['x'] + 8, r4['y'] + 10, steps=8); pg.mouse.up(); pg.wait_for_timeout(300)
        assert pg.inner_text('#dashEdit .erow:nth-child(4) .nm') == n5, 'przeciąganie widżetu'
        assert pg.get_attribute('#dashEdit .erow:nth-child(2) [data-sz=half]', 'class') == 'on', '½'
        print('EDYCJA:', pg.inner_text('#dashEdit').replace('\n', ' ')[:200]); pg.screenshot(path='/tmp/w1.png')
        pg.click('#scr-dostosuj [data-go=pulpit]'); pg.wait_for_timeout(800)
        pg.click('[data-wref=sasiedzi]'); pg.wait_for_timeout(3000)
        print('RPT:', pg.inner_text('#dash > [data-w=rpt]').replace('\n', ' | ')[:160])
        print('SĄSIEDZI:', pg.inner_text('#dash > [data-w=sasiedzi]').replace('\n', ' | ')[:160])
        pg.screenshot(path='/tmp/w2.png', full_page=True)
        pg.reload(); pg.wait_for_timeout(1500); print('PO RESTARCIE:', pg.evaluate("[...document.querySelectorAll('#dash > .w')].filter(e => !e.hidden).length"), 'widżetów')
        pg.click('[data-go=dostosuj]'); pg.click('#dashReset'); pg.wait_for_timeout(200); print('RESET:', pg.evaluate("[...document.querySelectorAll('#dash > .w')].filter(e => !e.hidden).map(e => e.dataset.w)"))
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
