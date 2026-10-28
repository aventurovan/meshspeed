import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8776', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844})
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:8776/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.evaluate("localStorage.setItem('ms.myRpt', JSON.stringify([...document.querySelectorAll('x')].length ? [] : null))")
        keys = pg.evaluate("""async () => { const r = await import('./js/radio.js'); const ks = [...r.R.contacts.keys()].filter(k => k.startsWith('7c02') || k.startsWith('a3f1')).slice(0, 2);
          localStorage.setItem('ms.myRpt', JSON.stringify(ks)); localStorage.setItem('ms.dash', JSON.stringify([{id:'rpt',size:'full'},{id:'alarmy',size:'full'}])); return ks; }""")
        print('MOJE:', [k[:4] for k in keys])
        pg.evaluate("window.__cmds = []")
        pg.evaluate("""async () => { const d = await import('./js/dash.js'); d.applyLayout(); }""")
        pg.evaluate("""async () => { const r = await import('./js/repeater.js'); r.refreshAll(); }"""); pg.wait_for_timeout(1500)
        print('W TRAKCIE:', pg.inner_text('#dash > [data-w=rpt]').replace('\n', ' | ')[:220])
        pg.wait_for_timeout(26000)
        print('PO:', pg.inner_text('#dash > [data-w=rpt]').replace('\n', ' | '))
        print('ALARMY:', pg.inner_text('#dash > [data-w=alarmy]').replace('\n', ' | '))
        print('KOLEJNOŚĆ:', [c for c in pg.evaluate('window.__cmds') if c.split(':')[0] in ('13', '26', '27')])
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
