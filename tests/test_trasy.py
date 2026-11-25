# Wszystkie trasy wiadomości z kanału: kopie z różnymi trasami, menu „Wszystkie trasy (n)”, mapa w kolorach, wyróżnienie
import subprocess, time, sys
from playwright.sync_api import sync_playwright
PORT = 8834
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []
SHOT = sys.argv[1] if len(sys.argv) > 1 else None
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.route('**/*tile*/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(6000)
        pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(400)
        pg.click('#convList [data-conv="ch:11223344556677889900aabbccddeeff"]'); pg.wait_for_timeout(800)
        pg.locator('#msgList .msg', has_text='słyszysz').first.click(delay=600); pg.wait_for_timeout(1000)  # okno opcji ignoruje dotknięcia przez chwilę po przytrzymaniu
        acts = pg.inner_text('#smActions')
        ok('menu: „Wszystkie trasy (3)”', 'Wszystkie trasy (3)' in acts, acts.replace('\n', ' | ')[:120])
        SHOT and pg.screenshot(path=f'{SHOT}/trasy_1.png')
        pg.click('[data-act=routes]'); pg.wait_for_timeout(900)
        rows = pg.eval_on_selector_all('.rt-row b', 'e => e.map(x => x.textContent)')
        ok('trzy trasy w kolejności odbioru', rows == ['E40D → A3F1 → 7C02', 'E40D → 19BE', 'E40D → A3F1 → 7C02 → 5555'], str(rows))
        ok('nagłówek: wszystkie trasy, 3 kopie', pg.inner_text('#traceTitle') == 'Wszystkie trasy' and '3 kopie' in pg.inner_text('#traceSub'), pg.inner_text('#traceSub'))
        cols = pg.evaluate("[...document.querySelectorAll('#traceMap path.leaflet-interactive')].map(p => p.getAttribute('stroke'))")
        ok('mapa: linie w trzech kolorach', {'#FF9F43', '#6CB6FF', '#6FD3A4'} <= set(cols), str(sorted(set(cols))))
        ok('repeater bez pozycji opisany na liście', 'bez pozycji' in pg.inner_text('#traceList'))
        SHOT and pg.screenshot(path=f'{SHOT}/trasy_2.png')
        pg.click('[data-rt="1"]'); pg.wait_for_timeout(600)
        ok('dotknięta trasa wyróżniona, hopy rozwinięte', pg.locator('.rt-row.on').count() == 1 and pg.locator('.rt-row.dim').count() == 2 and pg.locator('.rt-det .hop').count() == 3)
        op = pg.evaluate("[...document.querySelectorAll('#traceMap path.leaflet-interactive')].map(p => [p.getAttribute('stroke'), p.getAttribute('stroke-opacity')])")
        ok('na mapie pozostałe przygaszone', any(c == '#6CB6FF' and o == '1' for c, o in op) and all(o != '1' for c, o in op if c != '#6CB6FF'), str(op)[:200])
        over = pg.evaluate("document.documentElement.scrollWidth <= innerWidth"); ok('nic nie wystaje', over)
        SHOT and pg.screenshot(path=f'{SHOT}/trasy_3.png')
        pg.click('[data-rt="1"]'); pg.wait_for_timeout(400); ok('ponowne dotknięcie: wszystkie', pg.locator('.rt-row.on').count() == 0)
        # trwałość: po ponownym uruchomieniu trasy są zapisane z wiadomością
        pg.reload(); pg.wait_for_timeout(5000); pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(400)
        pg.click('#convList [data-conv="ch:11223344556677889900aabbccddeeff"]'); pg.wait_for_timeout(800)
        pg.locator('#msgList .msg', has_text='słyszysz').first.click(delay=600); pg.wait_for_timeout(1000)  # okno opcji ignoruje dotknięcia przez chwilę po przytrzymaniu
        ok('po restarcie trasy zostają', 'Wszystkie trasy (3)' in pg.inner_text('#smActions'))
        # „Pokaż trasę na mapie” nadal pojedyncza trasa
        pg.click('#smTrace'); pg.wait_for_timeout(600); ok('pojedyncza trasa bez zmian', pg.inner_text('#traceTitle') == 'Trasa wiadomości' and pg.locator('.rt-row').count() == 0)
        b.close()
finally: srv.terminate()
print('BŁĘDY JS:', errors); print('WYNIK:', 'ZLE ' + str(bad) if bad else 'wszystko OK')
