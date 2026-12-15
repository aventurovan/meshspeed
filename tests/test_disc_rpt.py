# Discovery → dotknięcie repeatera otwiera zarządzanie RPT (także gdy repeatera nie ma w kontaktach, a znamy jego advert)
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8779', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
bad = []; err = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844})
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
        pg.goto('http://localhost:8779/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=discovery]'); pg.wait_for_timeout(300)
        pg.click('#discBtn'); pg.wait_for_function("document.querySelectorAll('#discList [data-disc]').length === 2", timeout=20000)
        ok('repeatery z discovery są do dotknięcia (strzałka)', pg.locator('#discList [data-disc] .chev').count() == 2)
        pg.screenshot(path='/tmp/ms-shots/disc.png')
        name = pg.inner_text('#discList [data-disc] >> nth=0 >> .n-name')
        pg.click('#discList [data-disc] >> nth=0'); pg.wait_for_selector('#scr-repeater:not([hidden])', timeout=5000)
        ok('otwiera zarządzanie RPT', pg.inner_text('#rpName') == name, f"{pg.inner_text('#rpName')} / {name}")
        pg.click('#scr-repeater [data-go=back]'); pg.wait_for_timeout(300)
        # drugi repeater: usunięty z kontaktów, ale znamy jego advert
        k2 = pg.get_attribute('#discList [data-disc] >> nth=1', 'data-disc')
        pg.evaluate("""(async (id) => { const m = await import('./js/radio.js'); const c = [...m.R.contacts.values()].find((x) => x.pubKey.startsWith(id));
          m.R.contacts.delete(c.pubKey); m.R.heardAdv.set(c.pubKey, { pubKey: c.pubKey, name: c.name, type: 2, ts: Date.now(), raw: c.raw }); })""", k2)
        pg.click('#discList [data-disc] >> nth=1'); pg.wait_for_selector('#scr-repeater:not([hidden])', timeout=8000)
        ok('repeater spoza kontaktów: dodany i otwarty', pg.evaluate(f"import('./js/radio.js').then(m => [...m.R.contacts.keys()].some(k => k.startsWith('{k2}')))"))
        print('BŁĘDY JS:', err)
        if bad or err: print('ZLE razem:', bad)
finally: srv.kill()
