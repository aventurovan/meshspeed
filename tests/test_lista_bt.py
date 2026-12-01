# Parowanie: „Pokaż wszystkie” z dużą liczbą urządzeń — lista się przewija, aplikacja reaguje, wiersze nie skaczą pod palcem
import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8799', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
FLOOD = '''window.__floodScan = () => { const m = window.__MS_MOCK_BLE, orig = m.scan; m.scan = (cb) => { orig(cb); let n = 0; const t = setInterval(() => {
  for (let i = 0; i < 40; i++) { const k = Math.floor(Math.random() * 150); cb({ id: 'DE:AD:00:' + String(k).padStart(3, '0'), name: k % 3 ? 'Urządzenie ' + k : 'DE:AD:00:' + String(k).padStart(3, '0'), rssi: -40 - Math.floor(Math.random() * 60) }); }
  if (++n > 300) clearInterval(t); }, 10); }; };'''
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True); ctx.add_init_script(path='tests/mock-ble.js'); ctx.add_init_script(FLOOD + 'window.__floodScan();')
        pg = ctx.new_page(); err = []; pg.on('pageerror', lambda e: err.append(str(e)))
        pg.goto('http://localhost:8799/index.html'); pg.wait_for_selector('.dev'); pg.wait_for_timeout(1500)
        n = pg.locator('#devList .dev').count(); ok('dużo urządzeń (limit 80)', 40 < n <= 82, n)
        first = pg.inner_text('#devList .dev >> nth=0'); ok('radia MeshCore na górze listy', 'MeshCore' in first, first.split('\n')[0])
        geo = pg.evaluate("(() => { const l = document.getElementById('devList'), bt = document.getElementById('btnScan').getBoundingClientRect(); return [l.scrollHeight, l.clientHeight, bt.bottom, innerHeight]; })()")
        ok('lista przewijana, „Szukaj ponownie” widoczny', geo[0] > geo[1] + 50 and geo[2] <= geo[3], geo)
        t0 = time.time(); pg.evaluate("document.getElementById('devList').scrollTop = 600"); pg.wait_for_timeout(500)
        st = pg.evaluate("document.getElementById('devList').scrollTop"); ok('przewinięcie zostaje mimo napływu ogłoszeń', st >= 500, st)
        ids = pg.evaluate("[...document.getElementById('devList').children].map(e => e.dataset.dev).join()"); pg.wait_for_timeout(900)
        ok('kolejność stoi podczas przewijania', ids == pg.evaluate("[...document.getElementById('devList').children].map(e => e.dataset.dev).join()"))
        t0 = time.time(); pg.click('#showAll', timeout=3000); ok('aplikacja reaguje (przełącznik)', time.time() - t0 < 2 and pg.is_checked('#showAll'), f'{time.time() - t0:.2f}s')
        pg.evaluate("document.getElementById('devList').scrollTop = 0"); pg.wait_for_timeout(2500)
        pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4500)
        ok('wybór radia z listy łączy', pg.is_visible('#ringBatt') or pg.is_visible('#scr-tryb0'), '')
        print('BŁĘDY JS:', err)
        if bad or err: print('ZLE razem:', bad)
finally: srv.kill()
