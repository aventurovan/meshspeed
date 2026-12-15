# Godzina wiadomości: zaległe wiadomości z radia (pobrane po połączeniu) mają godzinę z pakietu, nowe — godzinę odbioru
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8774', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
S = '/tmp/ms-shots/'; bad = []; errors = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
MSGS = """(async () => { const db = await import('./js/db.js'); const cs = await db.getConvs(); const out = {};
  for (const c of cs) out[c.title] = (await db.getMsgs(c.key)).map(m => [m.text, Math.round((Date.now() - m.ts) / 1000), m.sentTs]); return out; })()"""
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844})
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:8774/index.html'); pg.wait_for_selector('.dev')
        pg.evaluate("window.__queuePublic(3, 'Nocny')")  # czekają w radiu od ok. godziny
        pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(9000)
        m = pg.evaluate(MSGS); pub = m.get("Public", [])
        zal = [x for x in pub if x[0].startswith('wiadomość')]
        ok('zaległe wiadomości: godzina z pakietu (ok. 1 h temu), każda inna', len(zal) == 3 and all(3500 < x[1] < 3700 for x in zal) and len({x[1] for x in zal}) == 3, zal)
        # nowa wiadomość przy połączeniu, nadawca z zegarem cofniętym o 2 h — godzina odbioru
        pg.evaluate("window.__queueChannelIdx(0, 'Teraz: na żywo', 7200)"); pg.wait_for_timeout(2500)
        m = pg.evaluate(MSGS); live = [x for x in m['Public'] if x[0] == 'na żywo']
        ok('wiadomość na żywo: godzina odbioru', live and live[0][1] < 10, live)
        # telefon odchodzi od radia: połączenie zerwane, wiadomości czekają w radiu
        pg.evaluate("window.__away = true; window.__MS_MOCK_BLE.kill()"); pg.wait_for_timeout(5000)
        ok('rozłączenie: aplikacja próbuje się łączyć', pg.evaluate("window.__tries") >= 2, pg.evaluate("window.__tries"))
        pg.evaluate("window.__queuePublic(2, 'Wieczorny')")
        pg.wait_for_timeout(500)
        # powrót do radia i do aplikacji — łączy od razu, nie czeka na odliczanie
        n0 = pg.evaluate("window.__cmds.filter(c => c.startsWith('1:')).length")
        pg.evaluate("window.__away = false; document.dispatchEvent(new Event('visibilitychange'))"); pg.wait_for_timeout(1200)
        ok('powrót do aplikacji: łączy od razu', pg.evaluate("window.__cmds.filter(c => c.startsWith('1:')).length") > n0)
        pg.wait_for_timeout(6000)
        m = pg.evaluate(MSGS); w = [x for x in m['Public'] if x[0].startswith('wiadomość') and x[1] < 3700 and x[1] > 3500]
        ok('po ponownym połączeniu: zaległe pobrane, z godziną z pakietu', len(w) == 5, [x[:2] for x in m['Public']])
        lg = pg.evaluate("localStorage.getItem('ms.btlog') || ''")
        ok('dziennik połączenia: zerwanie, próby, przywrócenie', 'połączenie zerwane' in lg and 'Łączenie nieudane' in lg and 'przywrócone' in lg, lg[-300:])
        ok('pasek „Utracono połączenie” zniknął', not pg.is_visible('#connBanner .bh') or 'Utracono' not in pg.inner_text('#connBanner'))
        br.close()
finally:
    srv.terminate()
print('BŁĘDY JS:', errors)
if bad: print('ZLE:', bad)
