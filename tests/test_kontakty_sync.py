# Pobieranie kontaktów: obcy ERR w trakcie nie urywa listy; automatyczne usuwanie nie patrzy na zegar nadawcy
import subprocess, time, sys
from playwright.sync_api import sync_playwright
PORT = 8841
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.add_init_script('window.__errInContacts = true; localStorage.setItem("ms.prune", JSON.stringify({on: true, days: 30}))')
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        st = pg.evaluate('import("./js/radio.js").then(m => ({n: m.R.contacts.size, c: m.R.contactsCount, ok: m.R.contactsOk}))')
        ok('ERR w trakcie pobierania nie urywa listy: 198 kontaktów, licznik 198, lista pełna', st == {'n': 198, 'c': 198, 'ok': True}, str(st))
        ok('auto-usuwanie nie skasowało świeżych kontaktów', st['n'] == 198)
        r = pg.evaluate('''import("./js/radio.js").then(m => { const now = Date.now() / 1000, lim = now - 30 * 86400;
          return [m.pruneable({flags: 0, lastAdvert: 1715000000, lastMod: now - 3600}, lim),
                  m.pruneable({flags: 0, lastAdvert: now - 90 * 86400, lastMod: now - 90 * 86400}, lim),
                  m.pruneable({flags: 1, lastAdvert: now - 90 * 86400, lastMod: now - 90 * 86400}, lim),
                  m.pruneable({flags: 0, lastAdvert: now - 90 * 86400}, lim),
                  m.pruneable({flags: 0, lastAdvert: 1715000000, lastMod: 1715000000}, lim)]; })''')
        ok('repeater ze złym zegarem, ale słyszany niedawno — zostaje', r[0] is False)
        ok('naprawdę stary węzeł — do usunięcia', r[1] is True)
        ok('ulubiony — zostaje', r[2] is False)
        ok('bez lastmod (stary firmware) — zostaje', r[3] is False)
        ok('lastmod z niewiarygodną datą radia — zostaje', r[4] is False)
        pg.click('[data-tab=pulpit]') if pg.is_visible('[data-tab=pulpit]') else None; pg.wait_for_timeout(300)
        ok('Pulpit: pierścień Kontakty = 198', '198' in pg.inner_text('#ringContacts'), pg.inner_text('#ringContacts').replace('\n', ' '))
        b.close()
finally:
    srv.terminate()
print('BŁĘDY JS:', errors); print('BŁĘDY:', bad)
