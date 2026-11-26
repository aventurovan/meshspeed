# Czat: przesunięcie cudzej wiadomości w prawo (jak w WhatsAppie) wstawia wzmiankę @[nadawca]
import subprocess, time, sys
from playwright.sync_api import sync_playwright
PORT = 8846
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
SW = """([sel, dx, dy]) => { const el = document.querySelector(sel), r = el.querySelector('.bubble').getBoundingClientRect(), x = r.left + 20, y = r.top + r.height / 2;
  const ev = (t, X, Y) => el.querySelector('.bubble').dispatchEvent(new PointerEvent(t, { bubbles: true, pointerType: 'touch', pointerId: 7, clientX: X, clientY: Y, isPrimary: true }));
  ev('pointerdown', x, y); for (let i = 1; i <= 8; i++) ev('pointermove', x + dx * i / 8, y + dy * i / 8);
  const t = el.style.transform; ev('pointerup', x + dx, y + dy); return t; }"""
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True); ctx.add_init_script(path='tests/mock-ble.js')
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4500)
        pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(400)
        pg.click('#convList [data-conv="ch:11223344556677889900aabbccddeeff"]'); pg.wait_for_timeout(800)
        sel = '#msgList .msg[data-mid]:not(.mine)'
        who = pg.evaluate(f"(() => {{ const e = document.querySelector('{sel} .who'); return e ? e.textContent : ''; }})()")
        pg.fill('#msgInput', '')
        t = pg.evaluate(SW, [sel, 30, 0]); pg.wait_for_timeout(300)
        ok('krótkie przesunięcie (za mało) — nic', pg.input_value('#msgInput') == '' and 'translateX' in t, t)
        pg.evaluate(SW, [sel, 20, 120]); pg.wait_for_timeout(300)
        ok('ruch w pionie (przewijanie) — nic', pg.input_value('#msgInput') == '')
        t = pg.evaluate(SW, [sel, 140, 6]); pg.wait_for_timeout(300)
        ok('przesunięcie w prawo → @[nadawca] w polu wiadomości', pg.input_value('#msgInput') == f'@[{who}] ' and who != '', repr(pg.input_value('#msgInput')))
        ok('wiadomość wraca na miejsce, menu się nie otwiera', pg.evaluate(f"document.querySelector('{sel}').style.transform") == '' and not pg.is_visible('#sheetMsg'))
        mine = pg.locator('#msgList .msg.mine').count()
        if mine:
            pg.fill('#msgInput', ''); pg.evaluate(SW, ['#msgList .msg.mine', 140, 0]); pg.wait_for_timeout(300)
            ok('własnej wiadomości nie da się przesunąć', pg.input_value('#msgInput') == '')
        b.close()
finally:
    srv.terminate()
print('BŁĘDY JS:', errors); print('BŁĘDY:', bad)
