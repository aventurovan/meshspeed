# Zapis wiadomości w bazie telefonu „wisi” (np. Safari nie zgłasza zakończenia transakcji) — pobieranie z radia musi iść dalej, wiadomości widoczne
import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8799', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
HANG = """Object.defineProperty(IDBTransaction.prototype, 'oncomplete', { configurable: true, set(f) { if (!window.__noComplete) this.addEventListener('complete', f); } });"""
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js'); ctx.add_init_script(HANG)
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); err = []; pg.on('pageerror', lambda e: err.append(str(e)))
        pg.goto('http://localhost:8799/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4500)
        pg.evaluate("window.__noComplete = true")
        for t in ['Ala: jeden', 'Ola: dwa', 'Ela: trzy']: pg.evaluate(f"window.__queueChannelIdx(0, {t!r})")
        pg.wait_for_timeout(14000)
        key = pg.evaluate("import('./js/chat.js').then(m => m.sortedConvs().find(c => c.idx === 0).key)")
        n = pg.evaluate(f"import('./js/db.js').then(m => m.getMsgs('{key}')).then(a => a.map(x => x.text).join('|'))")
        ok('wszystkie 3 wiadomości zapisane mimo „wiszącej” transakcji', all(x in n for x in ['jeden', 'dwa', 'trzy']), n)
        pg.evaluate("window.__noComplete = false")
        pg.evaluate(f"import('./js/ui-chat.js').then(m => m.openConversation('{key}'))"); pg.wait_for_timeout(800)
        t = pg.inner_text('#msgList'); ok('widoczne w rozmowie', all(x in t for x in ['jeden', 'dwa', 'trzy']), t.replace('\n', ' | ')[-100:])
        pg.evaluate("window.__queueChannelIdx(0, 'Ula: cztery')"); pg.wait_for_timeout(2500)
        ok('kolejna wiadomość dochodzi normalnie', 'cztery' in pg.inner_text('#msgList'))
        log = pg.evaluate("localStorage.getItem('ms.btlog')") or ''
        ok('dziennik: pobrano z radia', 'pobrano z radia' in log, log[-160:])
        print('BŁĘDY JS:', err)
        if bad or err: print('ZLE razem:', bad)
finally: srv.kill()
