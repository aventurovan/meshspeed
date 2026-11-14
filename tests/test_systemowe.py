import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8776', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844})
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        pg.goto('http://localhost:8776/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.evaluate("window.__queuePublic && window.__queuePublic(3, 'Wojtek')"); pg.wait_for_timeout(4000)
        s = pg.evaluate("import('./js/widgets.js').then(m => m.widgetState())")
        print(json.dumps(s, ensure_ascii=False, indent=1)[:1500])
        assert s['connected'] and s['batt'] >= 0 and isinstance(s['convs'], list)
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
