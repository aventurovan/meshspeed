# Przegląd ekranów i okien: czy tekst albo elementy nie wychodzą poza ekran / kartę / okno (szerokość 360 i 390 px)
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8795', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
S = '/tmp/ms-shots/'
PUB = 'ch:8b3387e9c5cdea6ac9e5edbaa115cd72'
AUDIT = r"""(() => {
  const W = document.documentElement.clientWidth, out = [], seen = new Set();
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const scr = [...document.querySelectorAll('.screen:not([hidden]), .sheet:not([hidden])')];
  for (const root of scr) for (const e of root.querySelectorAll('*')) {
    if (!vis(e) || e.closest('.leaflet-container, svg, .chips, .cli-quick, .mention-bar, [hidden]')) continue;
    const r = e.getBoundingClientRect(); let why = '';
    if (r.right > W + 1 || r.left < -1) why = 'poza ekranem';
    const box = e.parentElement && e.parentElement.closest('.card, .sheet, .node, .tool-panel, .bar');
    if (!why && box) { const b = box.getBoundingClientRect(); if (r.right > b.right + 1 || r.left < b.left - 1) why = 'poza ramką'; }
    const cs = getComputedStyle(e);
    if (!why && e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && cs.overflowX === 'visible' && cs.display !== 'inline') why = 'tekst szerszy niż element';
    if (why) { const k = why + '|' + (e.id || e.className || e.tagName) + '|' + (e.textContent || '').trim().slice(0, 30); if (!seen.has(k)) { seen.add(k); out.push(k + ' @' + Math.round(r.left) + '-' + Math.round(r.right)); } }
  }
  return out;
})()"""
bad = []
def audit(pg, name):
    r = pg.evaluate(AUDIT)
    if r: bad.append(name); print('ZLE', name); [print('    ', x) for x in r[:8]]
    else: print('OK ', name)
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        for W in ((int(sys.argv[1]),) if len(sys.argv) > 1 else (360, 390)):
            ctx = b.new_context(viewport={'width': W, 'height': 800}, device_scale_factor=1); ctx.add_init_script(path='tests/mock-ble.js')
            ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
            pg = ctx.new_page(); err = []; pg.on('pageerror', lambda e: err.append(str(e))); pg.on('dialog', lambda d: d.accept('RPT Skrzyczne Szczyt Nowa Nazwa'))
            pg.goto('http://localhost:8795/index.html'); pg.wait_for_selector('.dev'); audit(pg, f'{W} parowanie'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4500)
            pg.evaluate("window.__queuePublic(2, 'Bardzo_Długi_Nick_Użytkownika_SP9XYZ')"); pg.wait_for_timeout(2500)
            go = lambda g: (pg.evaluate(f"document.querySelector('[data-go={g}]').click()"), pg.wait_for_timeout(500))
            audit(pg, f'{W} pulpit')
            for g in ['oradiu', 'ustmapper', 'ustawienia', 'polaczenia', 'radio', 'ustlok', 'bateria', 'ustwezly', 'ustpol', 'ustwifi', 'ustinfo', 'wyglad', 'ustczaty', 'ustnarz', 'kanaly', 'dostosuj', 'widmo', 'zrzut']:
                go('ustawienia'); go(g); audit(pg, f'{W} {g}')
            pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(300); audit(pg, f'{W} czaty')
            pg.click(f'#convList [data-conv="{PUB}"]', delay=700); pg.wait_for_timeout(900); audit(pg, f'{W} okno rozmowy'); pg.evaluate("document.getElementById('sheetBg').click()")
            pg.click(f'#convList [data-conv="{PUB}"]'); pg.wait_for_timeout(600); audit(pg, f'{W} rozmowa')
            pg.click('#msgList .msg >> nth=-1', delay=600); pg.wait_for_timeout(900); audit(pg, f'{W} okno wiadomości'); pg.evaluate("document.getElementById('sheetBg').click()"); pg.click('#scr-rozmowa .back')
            pg.click('#newChatBtn'); pg.wait_for_timeout(300); audit(pg, f'{W} nowa rozmowa'); pg.evaluate("document.getElementById('sheetBg').click()")
            pg.click('#tabs [data-go=wezly]'); pg.wait_for_timeout(400); audit(pg, f'{W} węzły')
            pg.click('#nodeList [data-cm] >> nth=0'); pg.wait_for_timeout(300); pg.click('[data-ct=tel]'); pg.wait_for_timeout(1500); audit(pg, f'{W} okno węzła z telemetrią')
            pg.click('[data-ct=route]'); pg.wait_for_selector('#rtBody .hops', timeout=20000); audit(pg, f'{W} znajdź trasę'); pg.evaluate("document.getElementById('sheetBg').click()")
            pg.click('[data-t=heard]'); pg.wait_for_timeout(200); audit(pg, f'{W} usłyszane'); pg.click('[data-t=saved]')
            pg.click('#tabs [data-go=narzedzia]'); pg.wait_for_timeout(300); audit(pg, f'{W} narzędzia')
            for t in ['konsola', 'kopia', 'discovery', 'trace', 'obserwator', 'los', 'zasieg', 'repeatery']:
                pg.click('#tabs [data-go=narzedzia]'); pg.click(f'[data-tool={t}]'); pg.wait_for_timeout(1500); audit(pg, f'{W} {t}')
            pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(300)
            pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
            for k in ['nb', 'tel']: pg.click(f'[data-ra={k}]'); pg.wait_for_timeout(1300)
            pg.click('[data-ra=clock]'); pg.wait_for_timeout(1800); print('   zegar:', pg.inner_text('#toast'))
            pg.evaluate("window.__rptCfg = true; window.__cliDelay = 40"); pg.click('[data-ra=set]'); pg.wait_for_timeout(300); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=90000)
            for sec in ['fwd', 'reg', 'rx']: pg.click(f'[data-rso={sec}]'); pg.wait_for_timeout(300); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=90000); audit(pg, f'{W} ustawienia repeatera')
            pg.click('[data-rse=radio] >> nth=0'); pg.wait_for_timeout(300); audit(pg, f'{W} ustawienia repeatera — radio'); pg.evaluate("document.getElementById('sheetBg').click()"); pg.click('#scr-rptset [data-go=back]'); pg.wait_for_timeout(300)
            audit(pg, f'{W} repeater'); pg.evaluate("document.getElementById('rpTelCard').scrollIntoView()"); pg.wait_for_timeout(2600); pg.screenshot(path=S + f'r_rpt{W}.png')
            pg.click('#tabs [data-go=mapper]'); pg.wait_for_timeout(800); audit(pg, f'{W} mapper')
            print('BŁĘDY JS:', err); ctx.close()
        if bad: print('ZLE ekrany:', bad)
finally: srv.kill()
