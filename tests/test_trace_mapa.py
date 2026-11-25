# Trace: czas pakietu w ms, odległości między hopami, suma (w jedną stronę, tam i z powrotem, najdłuższy skok), mapa z km i dotknięciem odcinka
import subprocess, time, sys, math
from playwright.sync_api import sync_playwright
PORT = 8844
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []
SHOT = sys.argv[1] if len(sys.argv) > 1 else None
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
def hav(a, b):
    R = 6371; la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4000)
        pg.click('#tabs [data-go=narzedzia]'); pg.wait_for_timeout(500); pg.click('[data-tool=trace]'); pg.wait_for_timeout(300)
        pg.fill('#trSearch', 'RPT Kli'); pg.click('#trPick [data-add] >> nth=0'); pg.fill('#trSearch', 'Skrzy'); pg.click('#trPick [data-add] >> nth=0')
        pg.click('#trBtn'); pg.wait_for_timeout(2200)
        t = pg.inner_text('#trResult')
        import re
        ok('nagłówek wyniku z czasem w ms', re.search(r'WYNIK · [\d:]+ · \d+ ms', t) is not None, t.split('\n')[0])
        ok('„Ty” odebrano po … ms', re.search(r'odebrano po \d+ ms', t) is not None)
        me = pg.evaluate("import('./js/mapper.js').then(m => m.myPos())")
        pos = dict(pg.evaluate("import('./js/radio.js').then(m=>[...m.R.contacts.values()].filter(c=>/^(a3f1|7c02)/.test(c.pubKey)&&c.name!=='RPT Daleki').map(c=>[c.pubKey.slice(0,4),[c.lat,c.lon]]))"))
        d1 = hav((me['lat'], me['lon']), pos['a3f1']) if me else None; d2 = hav(pos['a3f1'], pos['7c02'])
        one = (d1 or 0) + d2
        fmt = lambda v: (f'{v:.1f}' if v < 10 else f'{v:.0f}').replace('.', ',') + ' km'
        ok('odległości między hopami', pg.locator('#trResult .tr-dist').count() == 4 and fmt(d2) in pg.inner_text('#trResult .tr-dist >> nth=1'), pg.inner_text('#trResult .tr-dist >> nth=1'))
        sm = pg.inner_text('#trResult .tr-sum').replace('\n', ' ')
        ok('suma: w jedną stronę, tam i z powrotem, najdłuższy skok', fmt(one) in sm and fmt(one * 2) in sm and fmt(max(d1 or 0, d2)) in sm, sm)
        SHOT and pg.screenshot(path=f'{SHOT}/trace_1.png', full_page=True)
        pg.click('[data-trv=map]'); pg.wait_for_timeout(1200)
        ok('mapa: 3 punkty i 2 odcinki z km', pg.locator('#trMap path.leaflet-interactive').count() >= 5 and pg.locator('#trMap .tr-km').count() == 2, str(pg.locator('#trMap .tr-km').all_inner_texts()))
        SHOT and pg.screenshot(path=f'{SHOT}/trace_2.png')
        pg.locator('#trMap path.leaflet-interactive >> nth=1').dispatch_event('click'); pg.wait_for_timeout(700)
        st = pg.inner_text('#trSeg').replace('\n', ' | ')
        ok('dotknięty odcinek: km i SNR tam / z powrotem', '→' in st and 'tam' in st and 'z powrotem' in st and 'km' in st, st)
        SHOT and pg.screenshot(path=f'{SHOT}/trace_3.png')
        pg.click('[data-trv=list]'); pg.wait_for_timeout(300); ok('powrót do listy', pg.locator('#trResult .hop').count() == 4)
        pg.fill('#trPaste', 'c2c2,bebe,0c8b,5261,3a22'); pg.click('#trPasteBtn'); pg.wait_for_timeout(200)
        chips = pg.eval_on_selector_all('#trRoute .hopchip', 'e => e.map(x => x.firstChild.textContent)')
        ok('wklejona trasa c2c2,bebe,0c8b,5261,3a22', chips == ['C2C2', 'BEBE', '0C8B', '5261', '3A22'] and pg.input_value('#trPaste') == '', str(chips))
        pg.fill('#trPaste', 'c2c2 → zz11'); pg.press('#trPaste', 'Enter'); pg.wait_for_timeout(200)
        ok('zły kod: trasa bez zmian', pg.eval_on_selector_all('#trRoute .hopchip', 'e => e.length') == 5)
        long = ','.join(f'{0x1000 + i * 0x111:04x}' for i in range(32))
        pg.fill('#trPaste', long); pg.click('#trPasteBtn'); pg.wait_for_timeout(200)
        ok('trasa do 32 repeaterów', pg.eval_on_selector_all('#trRoute .hopchip', 'e => e.length') == 32)
        pg.fill('#trPaste', long + ',abcd'); pg.click('#trPasteBtn'); pg.wait_for_timeout(200)
        ok('33 repeatery — odmowa', pg.eval_on_selector_all('#trRoute .hopchip', 'e => e.length') == 32)
        pg.click('#trBtn'); pg.wait_for_timeout(2500)
        ok('trace 32 repeaterów: 63 hopy + Ty w wyniku', pg.locator('#trResult .hop').count() == 64, str(pg.locator('#trResult .hop').count()))
        pg.fill('#trPaste', ''); pg.fill('#trPaste', 'a3f1 7c02'); pg.click('#trPasteBtn'); pg.wait_for_timeout(200)
        ok('spacje też działają', pg.eval_on_selector_all('#trRoute .hopchip', 'e => e.map(x => x.firstChild.textContent)') == ['A3F1', '7C02'])
        b.close()
finally:
    srv.terminate()
print('BŁĘDY JS:', errors); print('BŁĘDY:', bad)
