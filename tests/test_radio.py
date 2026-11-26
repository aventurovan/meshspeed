import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8779', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:8779/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4500)
        print('NAGŁÓWEK:', pg.inner_text('#scr-pulpit .top-l').replace('\n', ' | '))
        pg.evaluate("document.querySelector('#scr-ustawienia .srow[data-go=radio]').click()"); pg.wait_for_timeout(800)
        print('PRESET:', pg.inner_text('#rdPresetInfo'))
        pg.fill('#rdName', 'Pawlo_Test'); pg.select_option('#rdSf', '8'); pg.click('#rdSave'); pg.wait_for_timeout(300)
        print('OKNO SF8:', pg.is_visible('#sheetSf8')); pg.screenshot(path='/tmp/r1.png')
        pg.click('#sf8Yes'); pg.wait_for_timeout(1200)
        print('PO TAK:', pg.inner_text('#toast'), '| radio:', pg.evaluate('window.__radioSet || "bez zmian parametrów"'), '| nazwa:', pg.input_value('#rdName'))
        pg.select_option('#rdSf', '8'); pg.click('#rdSave'); pg.wait_for_timeout(300); pg.click('#sf8No'); pg.wait_for_timeout(1500)
        print('PO NIE:', pg.evaluate('window.__radioSet'), '|', pg.inner_text('#rdPresetInfo'))
        pg.click('[data-p=sf6]'); pg.click('#rdSave'); pg.wait_for_timeout(1500); print('POWRÓT SF6:', pg.evaluate('window.__radioSet'))
        pg.click('#tabs [data-go=pulpit]'); pg.wait_for_timeout(300); print('NAGŁÓWEK PO:', pg.inner_text('#scr-pulpit .top-l').replace('\n', ' | '))
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
