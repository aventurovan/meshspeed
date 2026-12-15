# Filtry czatów, licznik przy „wstecz”, nowa rozmowa, ustawienia listy, trasa odwrotna, zapomnij advert, strefa czasowa i wyłączenie radia
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8787', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
err = []; S = '/tmp/ms-shots/'
PUB = 'ch:8b3387e9c5cdea6ac9e5edbaa115cd72'
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e))); pg.on('dialog', lambda d: d.accept())
        pg.goto('http://localhost:8787/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4500)
        pg.evaluate("window.__queuePublic(3, 'Raf')"); pg.wait_for_timeout(3000)
        pg.click('#tabs [data-go=czaty]'); pg.wait_for_timeout(300)
        chips = lambda: pg.evaluate("[...document.querySelectorAll('#chatChips button')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '')).join(' | ')")
        rows = lambda: pg.locator('#convList .conv').count()
        print('filtry:', chips(), '| rozmów:', rows())
        pg.click('#chatChips [data-f=unread]'); n_un = rows(); print('Nieprzeczytane →', n_un, pg.inner_text('#convList')[:60].replace('\n', ' '))
        fav = pg.evaluate("import('./js/radio.js').then(m => { const c = [...m.R.contacts.values()].find(c => c.type === 1); return m.setFavourite(c.pubKey, true).then(() => c.name); })")
        pg.evaluate("import('./js/radio.js').then(async m => { const c = [...m.R.contacts.values()].find(c => c.flags & 1); const ch = await import('./js/chat.js'); ch.openDm(c); ch.chat.emit('convs'); })"); pg.wait_for_timeout(300)
        pg.click('#chatChips [data-f=fav]'); pg.wait_for_timeout(200); print('Ulubione (', fav, ') →', rows(), '|', pg.inner_text('#convList')[:40].replace('\n', ' '))
        pg.click('#chatChips [data-f=all]'); pg.screenshot(path=S + 'q_czaty.png')
        # ustawienia: podgląd wyłączony
        pg.evaluate("localStorage.setItem(Object.keys(localStorage).find(k => /device$/.test(k)).replace(/device$/, 'chatOpts'), JSON.stringify({ preview: false, oldest: true }))")
        pg.evaluate("import('./js/ui-chat.js').then(m => m.renderCzaty())"); print('bez podglądu:', repr(pg.inner_text(f'#convList [data-conv="{PUB}"] .c-last')))
        pg.evaluate("localStorage.setItem(Object.keys(localStorage).find(k => /chatOpts$/.test(k)), JSON.stringify({ preview: true, oldest: false }))")
        # nowa rozmowa
        pg.click('#newChatBtn'); pg.fill('#ncSearch', fav[:4]); pg.wait_for_timeout(200); print('nowa rozmowa, szukam „%s”:' % fav[:4], pg.inner_text('#ncList')[:60].replace('\n', ' ')); pg.screenshot(path=S + 'q_nowa.png')
        pg.click('#ncList [data-nc] >> nth=0'); pg.wait_for_timeout(600)
        print('otwarta:', pg.inner_text('#convTitle'), '| licznik przy wstecz:', pg.inner_text('#convBackN') if pg.is_visible('#convBackN') else '-')
        pg.screenshot(path=S + 'q_wstecz.png')
        pg.click('#scr-rozmowa .back'); pg.click(f'#convList [data-conv="{PUB}"]'); pg.wait_for_timeout(600)
        print('oldest=off → przewinięte na dół:', pg.evaluate("(() => { const e = document.getElementById('msgList'); return e.scrollHeight - e.scrollTop - e.clientHeight < 5; })()"), '| licznik:', pg.is_visible('#convBackN'))
        # trasa odwrotna
        pg.evaluate("import('./js/ui-chat.js').then(m => { const x = m.currentMsgs().filter(x => !x.mine).pop(); x.path = ['50b2', '1515', 'c2c2']; m.rerenderMsgs(); })")
        pg.click('#msgList .msg:not(.mine) >> nth=-1', delay=600); pg.wait_for_timeout(900); pg.click('[data-act=revpath]'); pg.wait_for_timeout(300)
        print('trasa odwrotna w schowku:', pg.evaluate('navigator.clipboard.readText()'))
        # kontakt: zapomnij ostatni advert
        pg.click('#scr-rozmowa .back'); pg.click('#tabs [data-go=wezly]'); pg.wait_for_timeout(400)
        pg.click('#nodeList [data-cm] >> nth=0'); pg.wait_for_timeout(300); print('kontakt:', pg.inner_text('#ctSub')); pg.screenshot(path=S + 'q_kontakt.png')
        pg.click('[data-ct=forget]'); pg.wait_for_timeout(600); t = pg.inner_text('#ctSub'); print('po zapomnieniu:', t, '| przycisk wyłączony:', pg.is_disabled('[data-ct=forget]')); assert 'advert zapomniany' in t and pg.is_disabled('[data-ct=forget]'), 'zapomnienie advertu'
        # strefa czasowa i wyłączenie
        pg.evaluate("document.getElementById('sheetBg').click()"); pg.evaluate("document.querySelector('[data-go=ustpol]').click()"); pg.wait_for_timeout(900)
        print('strefa widoczna:', pg.is_visible('#upTz'), '| wartość:', pg.input_value('#upTzSel')); pg.select_option('#upTzSel', '2'); pg.wait_for_timeout(500); print('radio tz =', pg.evaluate('window.__tz'))
        pg.click('#upTzPhone'); pg.wait_for_timeout(500); print('z telefonu → radio tz =', pg.evaluate('window.__tz'))
        pg.click('#upOff'); pg.wait_for_timeout(600); print('wyłączenie wysłane:', pg.evaluate('!!window.__off'))
        b.close()
finally: srv.terminate()
print('BŁĘDY', err)
