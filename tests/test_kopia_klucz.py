# Kopia konfiguracji: nazwa radia i klucz prywatny (tożsamość) — zapis z kluczem, przywracanie po zaznaczeniu, potwierdzenie
import subprocess, time, sys, json
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8834', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
S = '/tmp/ms-shots/'; bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
def start(ctx, pre=''):
    pg = ctx.new_page(); err = []; pg.on('pageerror', lambda e: err.append(str(e))); dl = []; pg.on('dialog', lambda d: (dl.append(d.message), d.accept()))
    if pre: pg.add_init_script(pre)
    pg.goto('http://localhost:8834/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4500)
    pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=kopia]'); pg.wait_for_timeout(800)
    return pg, err, dl
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        def newctx():
            c = b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True); c.add_init_script(path='tests/mock-ble.js'); c.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); return c
        # radio, które nie wydaje klucza
        pg, err, dl = start(newctx(), 'window.__noKeyExport = true')
        ok('radio bez klucza: opcja wyszarzona z opisem', pg.is_disabled('#bkKeyOut') and 'nie wydaje klucza' in pg.inner_text('#bkKeyOutSub'), pg.inner_text('#bkKeyOutSub'))
        with pg.expect_download() as d0: pg.click('#bkExport')
        plain = json.load(open(d0.value.path()))
        ok('kopia bez klucza: brak pola key, jest pubKey, zwykła nazwa pliku', 'key' not in plain and len(plain['pubKey']) == 64 and 'z-kluczem' not in d0.value.suggested_filename, d0.value.suggested_filename)
        e1 = list(err); pg.context.close()
        # radio wydaje klucz
        pg, err, dl = start(newctx())
        ok('opcja dostępna i domyślnie wyłączona', pg.is_enabled('#bkKeyOut') and not pg.is_checked('#bkKeyOut'), pg.inner_text('#bkKeyOutSub'))
        pg.check('#bkKeyOut'); pg.screenshot(path=S + 'kk1.png')
        with pg.expect_download() as d1: pg.click('#bkExport')
        data = json.load(open(d1.value.path()))
        ok('kopia z kluczem: 128 znaków hex, nazwa z dopiskiem, dodatkowe potwierdzenie', len(data.get('key', '')) == 128 and 'z-kluczem' in d1.value.suggested_filename and any('podszyć' in m for m in dl), d1.value.suggested_filename)
        me = pg.evaluate("import('./js/radio.js').then(m => [m.R.self.name, m.R.self.pubKey])")
        # ta sama kopia na tym samym radiu: nic do zmiany
        pg.fill('#bkText', json.dumps(data)); pg.click('#bkPaste'); pg.wait_for_timeout(300)
        ok('to samo radio: nazwa i klucz wyszarzone', pg.is_disabled('#bkNm') and pg.is_disabled('#bkKy') and 'to samo radio' in pg.inner_text('#bkInInfo'))
        # kopia z innego radia
        other = dict(data); other['name'] = 'Piotr M5'; other['pubKey'] = '7a3f91c2' + 'cd' * 28; other['key'] = 'ef' * 64
        pg.fill('#bkText', json.dumps(other)); pg.click('#bkPaste'); pg.wait_for_timeout(300)
        ok('inne radio: obie pozycje dostępne i odznaczone', pg.is_enabled('#bkNm') and pg.is_enabled('#bkKy') and not pg.is_checked('#bkNm') and not pg.is_checked('#bkKy') and '7A3F91C2' in pg.inner_text('#bkInInfo'))
        pg.evaluate("document.querySelector('#scr-kopia .scroll').scrollTop = 1e5"); pg.screenshot(path=S + 'kk2.png')
        # bez zaznaczenia: nazwa i klucz bez zmian
        pg.uncheck('#bkCh'); pg.click('#bkGo'); pg.wait_for_timeout(1500)
        ok('bez zaznaczenia: nic nie zmienione', pg.evaluate("import('./js/radio.js').then(m => m.R.self.name)") == me[0] and not pg.evaluate('window.__keyImported') and pg.is_hidden('#sheetBkKey'))
        # nazwa + klucz: arkusz potwierdzenia, anuluj
        pg.check('#bkNm'); pg.check('#bkKy'); pg.click('#bkGo'); pg.wait_for_selector('#sheetBkKey:not([hidden])')
        ok('arkusz: teraz / po zmianie', me[1][:8].upper() in pg.inner_text('#bkKyNow') and 'Piotr M5 · 7A3F91C2' in pg.inner_text('#bkKyNew'), pg.inner_text('#bkKyNow') + ' → ' + pg.inner_text('#bkKyNew'))
        pg.screenshot(path=S + 'kk3.png')
        pg.click('#bkKyNo'); pg.wait_for_timeout(800)
        ok('anuluj: nic nie zmienione', pg.evaluate("import('./js/radio.js').then(m => m.R.self.name)") == me[0] and not pg.evaluate('window.__keyImported'))
        pg.click('#bkGo'); pg.wait_for_selector('#sheetBkKey:not([hidden])'); pg.click('#bkKyYes'); pg.wait_for_timeout(3500)
        ok('przeniesiono: nazwa ustawiona, klucz wgrany raz', pg.evaluate("import('./js/radio.js').then(m => m.R.self.name)") == 'Piotr M5' and pg.evaluate('window.__keyImported') == 1, str(pg.evaluate('window.__keyImported')))
        ok('komunikat o starym radiu', 'Stare radio' in pg.inner_text('#toast'), pg.inner_text('#toast'))
        # uszkodzony klucz w pliku jest ignorowany
        badk = dict(other); badk['key'] = 'zz'; pg.fill('#bkText', json.dumps(badk)); pg.click('#bkPaste'); pg.wait_for_timeout(300)
        ok('zły klucz w pliku: pozycja wyszarzona', pg.is_disabled('#bkKy') and 'brak w kopii' in pg.inner_text('#bkInInfo'))
        print('BŁĘDY JS:', e1 + err)
        if bad or e1 or err: print('ZLE razem:', bad)
finally: srv.kill()
