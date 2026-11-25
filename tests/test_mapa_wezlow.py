# Mapa węzłów: jeden rząd filtrów, warstwy w arkuszu, grupowanie, karta węzła, nazwy bez nakładania; znacznik trasy przypięty środkiem
import subprocess, time, sys
from playwright.sync_api import sync_playwright
PORT = 8843
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
HID = "[...document.querySelectorAll('#nodeMap .map-label')].filter(t=>t.style.visibility==='hidden').length"
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4000)
        pg.click('#tabs [data-go=wezly]'); pg.wait_for_timeout(200)
        ok('filtr „Klient” zamiast „Kontakty”', pg.inner_text('#nodeChips').split('\n') == ['Wszystkie', 'Klient', 'Repeatery', 'Roomy'], pg.inner_text('#nodeChips'))
        pg.click('[data-v=map]'); pg.wait_for_timeout(1500)
        ok('bez drugiego rzędu chipów warstw', not pg.is_visible('#mapLayers'))
        ok('gęste miejsca jako kółka z liczbą', pg.locator('#nodeMap .ms-cl').count() > 5)
        pg.evaluate("(()=>{const m=document.getElementById('nodeMap').getBoundingClientRect();const c=[...document.querySelectorAll('#nodeMap .ms-cl')].find(e=>{const r=e.getBoundingClientRect();return r.top>m.top+60&&r.bottom<m.bottom-60&&r.left>m.left+20&&r.right<m.right-60});c.id='clX'})()")
        z0 = pg.evaluate('window.__nodesMap.getZoom()'); pg.click('#clX'); pg.wait_for_timeout(800)
        z1 = pg.evaluate('window.__nodesMap.getZoom()')
        ok('dotknięcie grupy: przybliżenie albo lista węzłów w jednym miejscu', z1 > z0 or pg.locator('#nmCard [data-nmi]').count() >= 2, f'{z0}->{z1}')
        if pg.locator('#nmCard [data-nmi]').count():
            pg.click('#nmCard [data-nmi] >> nth=0'); pg.wait_for_timeout(300)
            ok('z listy karta węzła z akcjami', pg.locator('#nmCard .nm-b .btn').count() >= 1 and pg.locator('#nmCard [data-cm]').count() == 1, pg.inner_text('#nmCard').replace('\n', ' | '))
            pg.click('#nmCard [data-cm]'); pg.wait_for_timeout(400); ok('„⋯” otwiera arkusz węzła', pg.is_visible('#sheetContact')); pg.click('#sheetContact [data-close-sheet]'); pg.wait_for_timeout(300)
        pg.click('#nmLayers'); pg.wait_for_timeout(400)
        ok('arkusz Warstwy: 3 warstwy, nazwy, grupowanie', pg.is_visible('#sheetMapLayers') and pg.locator('#mlRows [data-mly]').count() == 3 and pg.locator('#mlNames .on').get_attribute('data-mn') == 'auto' and pg.locator('#mlGroup [data-mly=group]').get_attribute('aria-checked') == 'true')
        pg.click('#mlGroup [data-mly=group]'); pg.wait_for_timeout(300); pg.click('#sheetMapLayers [data-close-sheet]'); pg.wait_for_timeout(300)
        pg.evaluate('window.__nodesMap.setView([49.69,18.95],12)'); pg.wait_for_timeout(1800)
        ok('bez grupowania: same punkty', pg.locator('#nodeMap .ms-cl').count() == 0)
        n = pg.locator('#nodeMap .map-label').count(); h = pg.evaluate(HID)
        ok('nazwy bez nakładania: część schowana', n > 0 and 0 < h < n, f'{h}/{n}')
        over = pg.evaluate("""(()=>{const v=[...document.querySelectorAll('#nodeMap .map-label')].filter(t=>t.style.visibility!=='hidden').map(t=>t.getBoundingClientRect());let k=0;for(let i=0;i<v.length;i++)for(let j=0;j<i;j++){const a=v[i],b=v[j];if(!(a.right<=b.left+1||a.left>=b.right-1||a.bottom<=b.top+1||a.top>=b.bottom-1))k++}return k})()""")
        ok('widoczne nazwy się nie nakładają', over == 0, str(over))
        pg.click('#nmLayers'); pg.wait_for_timeout(300); pg.click('#mlNames [data-mn=none]'); pg.wait_for_timeout(1200)
        ok('„Brak”: wszystkie nazwy schowane', pg.evaluate(HID) == pg.locator('#nodeMap .map-label').count())
        pg.click('#mlNames [data-mn=all]'); pg.wait_for_timeout(1200); ok('„Wszystkie”: nic nie schowane', pg.evaluate(HID) == 0)
        pg.click('#mlNames [data-mn=auto]'); pg.click('#sheetMapLayers [data-close-sheet]'); pg.wait_for_timeout(300)
        pg.locator('#nodeMap path.leaflet-interactive >> nth=2').dispatch_event('click'); pg.wait_for_timeout(400)
        ok('dotknięcie punktu: karta zamiast dymka', pg.is_visible('#nmCard') and pg.locator('#nodeMap .leaflet-popup').count() == 0, pg.inner_text('#nmCard').replace('\n', ' | ') if pg.is_visible('#nmCard') else '')
        pg.evaluate("window.__nodesMap.fire('click', {latlng: window.__nodesMap.getCenter()})"); pg.wait_for_timeout(200); ok('dotknięcie mapy chowa kartę', not pg.is_visible('#nmCard'))
        sty = pg.evaluate("getComputedStyle(document.querySelector('#nodeMap .map-label')).backgroundColor")
        ok('nazwy bez tła (sam tekst z obwódką)', sty in ('rgba(0, 0, 0, 0)', 'transparent'), sty)
        b.close()
finally:
    srv.terminate()
print('BŁĘDY JS:', errors); print('BŁĘDY:', bad)
