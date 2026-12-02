# Wiadomość przychodzi w trakcie otwierania kanału (pobieranie zaległych po powrocie do aplikacji) — musi być widoczna w rozmowie
import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8799', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
SLOW = '''(() => { const orig = IDBIndex.prototype.getAll; IDBIndex.prototype.getAll = function (...a) { const r = orig.apply(this, a); if (!window.__slowGetAll) return r;
  const f = {}; r.onsuccess = () => setTimeout(() => { f.result = r.result; f.onsuccess && f.onsuccess(); }, 700); r.onerror = () => { f.error = r.error; f.onerror && f.onerror(); }; return f; }; })();'''
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js'); ctx.add_init_script(SLOW)
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); err = []; pg.on('pageerror', lambda e: err.append(str(e)))
        pg.goto('http://localhost:8799/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4500)
        pg.evaluate("window.__queueChannelIdx(0, 'Ala: pierwsza')"); pg.wait_for_timeout(2500)
        key = pg.evaluate("import('./js/chat.js').then(m => m.sortedConvs().find(c => c.idx === 0).key)")
        for i, txt in enumerate(['w trakcie otwierania', 'druga w trakcie']):
            pg.evaluate("import('./js/ui-chat.js').then(m => m.leaveConversation())")
            pg.evaluate("window.__slowGetAll = true")
            pg.evaluate(f"import('./js/ui-chat.js').then(m => {{ m.openConversation('{key}'); setTimeout(() => window.__queueChannelIdx(0, 'Ola: {txt}'), 150); }})")
            pg.wait_for_timeout(3000); pg.evaluate("window.__slowGetAll = false")
            t = pg.inner_text('#msgList')
            ok(f'wiadomość z czasu otwierania widoczna ({i + 1})', txt in t and 'pierwsza' in t, t.replace('\n', ' | ')[-120:])
            ok(f'bez duplikatów ({i + 1})', t.count(txt) == 1)
        # wiadomość zapisana w bazie, a niedostarczona do otwartej rozmowy — dociągnięta po pobraniu z radia
        pg.evaluate("""(async () => { const db = await import('./js/db.js'); await db.addMsg({ conv: '%s', ts: Date.now(), sentTs: 0, from: 'Ela', text: 'z bazy w tle', mine: false, rx: 1 }); })()""" % key)
        pg.evaluate("window.__queueChannelIdx(0, 'Ula: wyzwala pobranie')"); pg.wait_for_timeout(2500)
        t = pg.inner_text('#msgList'); ok('po pobraniu z radia rozmowa dociąga brakujące', 'z bazy w tle' in t and 'wyzwala pobranie' in t, t.replace('\n', ' | ')[-120:])
        last = pg.inner_text('#czatyList') if pg.locator('#czatyList').count() else ''
        print('BŁĘDY JS:', err)
        if bad or err: print('ZLE razem:', bad)
finally: srv.kill()
