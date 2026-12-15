# Konfiguracja z linku/QR, udostępnianie, linki meshcore://, opcje kanału (retencja), trasa advertu, puste miejsca, przycisk „moja pozycja”
import subprocess, time, sys, json, base64, urllib.parse
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
import hashlib
TEST = hashlib.sha256(b'#test').hexdigest()[:32]
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8788', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
err = []; S = '/tmp/ms-shots/'
CH = "import('./js/chat.js').then(m => [...m.C.channels.values()].map(c => c.idx + '=' + c.name).join(' '))"
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        ctx.route('https://meshcoresouth.pl/meshspeed/setup/*', lambda r: r.abort())  # bez sieci → kopia z aplikacji
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e))); dlg = []
        pg.on('dialog', lambda d: (dlg.append(d.message), d.accept()))
        # 1) link konfiguracji przed połączeniem radia → zapamiętanie → po połączeniu okno
        pg.goto('http://localhost:8788/index.html#setup=sf6'); pg.wait_for_selector('#sheetSetup:not([hidden])', timeout=8000)
        print('bez radia:', pg.inner_text('#suNote')[:60], '|', pg.inner_text('#suApply'))
        pg.click('#suApply'); pg.wait_for_timeout(300)
        pg.evaluate("window.__setChannels({0:['Public','8b3387e9c5cdea6ac9e5edbaa115cd72'],1:['#test','" + TEST + "']})")
        pg.evaluate("document.querySelector('#devList .dev').click()")
        pg.wait_for_selector('#sheetSetup:not([hidden])', timeout=20000); pg.wait_for_timeout(500)
        print('po połączeniu:', pg.inner_text('#suList').replace('\n', ' '))
        pg.screenshot(path=S + 's_setup.png')
        pg.click('#suApply'); pg.wait_for_timeout(2500)
        print('kanały po zastosowaniu:', pg.evaluate(CH), '| toast:', pg.inner_text('#toast')[:60])
        # ponownie → nic do zmiany
        pg.evaluate("import('./js/ui-setup.js').then(m => m.handleLink('meshspeed://setup?id=sf6'))"); pg.wait_for_timeout(1200)
        print('drugi raz:', pg.inner_text('#suNote')[:48], '|', pg.inner_text('#suApply')); pg.click('#suApply'); pg.wait_for_timeout(300)
        # 2) meshcore:// kanał prywatny i kontakt
        pg.evaluate("import('./js/ui-setup.js').then(m => m.handleLink('meshcore://channel/add?name=Ekipa+Beskidy&secret=0123456789abcdef0123456789abcdef'))"); pg.wait_for_timeout(700)
        print('link kanału:', pg.inner_text('#suTitle'), '|', pg.inner_text('#suList').replace('\n', ' ')); pg.click('#suApply'); pg.wait_for_timeout(1500)
        print('kanały:', pg.evaluate(CH))
        pg.evaluate("import('./js/ui-setup.js').then(m => m.handleLink('meshcore://contact/add?name=Example+Contact&public_key=9cd8fcf22a47333b591d96a2b848b73f457b1bb1a3ea2453a885f9e5787765b1&type=1'))"); pg.wait_for_timeout(1500)
        print('kontakt z linku:', pg.evaluate("import('./js/radio.js').then(m => (m.R.contacts.get('9cd8fcf22a47333b591d96a2b848b73f457b1bb1a3ea2453a885f9e5787765b1') || {}).name)"), '| pytanie:', dlg[-1].replace('\n', ' ')[:60], '| otwarta rozmowa:', pg.inner_text('#convTitle'))
        print('zły link:', pg.evaluate("import('./js/ui-setup.js').then(m => m.parseLink('meshcore://channel/add?name=X&secret=zz').then(() => 'OK', e => e.message))"), '|', pg.evaluate("import('./js/ui-setup.js').then(m => m.parseLink('https://example.com/abc').then(r => String(r)))"))
        # 3) udostępnij moją konfigurację → kod → rozpakowanie daje to samo
        pg.evaluate("document.querySelector('[data-go=kanaly]').click()"); pg.wait_for_timeout(400)
        pg.click('#cfgShare'); pg.wait_for_timeout(300); print('udostępnij (prywatny domyślnie odznaczony):', pg.evaluate("[...document.querySelectorAll('#shList [data-sh]')].map(b => b.getAttribute('aria-label') + '=' + b.getAttribute('aria-checked')).join(' ')"))
        pg.screenshot(path=S + 's_share.png'); pg.click('#shGo'); pg.wait_for_timeout(400)
        link = pg.inner_text('#qrLink'); d = link.split('#d=')[1]; cfg = json.loads(base64.urlsafe_b64decode(d + '=' * (-len(d) % 4)))
        print('link:', link[:52] + '…', len(link), 'znaków | zawartość:', cfg, '| QR modułów:', pg.evaluate("document.querySelector('#qrBox svg').getAttribute('viewBox')"))
        pg.screenshot(path=S + 's_qr.png'); pg.evaluate("document.getElementById('sheetBg').click()")
        # 4) opcje kanału: udostępnienie i retencja
        pg.click('#khList [data-khmore="1"]'); pg.wait_for_timeout(300); pg.screenshot(path=S + 's_kanal.png')
        pg.evaluate("import('./js/db.js').then(async m => { const k = 'ch:" + TEST + "'; for (const [t, d] of [['stara', 40], ['średnia', 10], ['nowa', 0]]) await m.addMsg({ conv: k, ts: Date.now() - d * 86400e3, from: 'X', text: t }); })")
        pg.select_option('#chKeep', '30'); pg.wait_for_timeout(700)
        print('retencja 30 dni → zostały:', pg.evaluate("import('./js/db.js').then(m => m.getMsgs('ch:" + TEST + "')).then(a => a.map(x => x.text).join(','))"), '| toast:', pg.inner_text('#toast')[:50])
        pg.click('[data-cha=share]'); pg.wait_for_timeout(300); print('link kanału:', pg.inner_text('#qrLink')); pg.evaluate("document.getElementById('sheetBg').click()")
        # 5) puste miejsce (stary firmware): wiadomość z kanału nr 7, którego nie ma → pomijana
        before = pg.evaluate("import('./js/chat.js').then(m => m.C.convs.size)")
        pg.evaluate("window.__queueChannelIdx && window.__queueChannelIdx(7, 'Obcy: test')"); pg.wait_for_timeout(2500)
        print('puste miejsce: rozmów przed/po:', before, pg.evaluate("import('./js/chat.js').then(m => m.C.convs.size)"), '| pominięte:', pg.evaluate("import('./js/chat.js').then(m => m.emptySlotMsgs)"))
        # 6) trasa advertu + przycisk „moja pozycja”
        pg.evaluate("window.__advPath = [0x50, 0xb2, 0x15, 0x15]"); pg.click('#tabs [data-go=wezly]'); pg.wait_for_timeout(400)
        pg.click('#nodeList [data-cm] >> nth=0'); pg.wait_for_timeout(900); t = pg.inner_text('#ctAdvMap'); print('kontakt:', t.replace('\n', ' ')[:60], '| mapa:', pg.is_visible('#ctAdvMap')); assert pg.is_visible('#ctAdvMap') and '→' in t, 'trasa advertu'; pg.screenshot(path=S + 's_kontakt.png')
        pg.click('#ctAdvMap'); pg.wait_for_timeout(900); print('ekran trasy:', pg.is_visible('#scr-trasa'), '| moja pozycja na mapie trasy:', pg.locator('#traceMap .loc-btn').count())
        pg.click('#scr-trasa .back'); pg.wait_for_timeout(300); pg.click('#tabs [data-go=wezly]'); pg.click('#scr-wezly >> text=Mapa'); pg.wait_for_timeout(900); print('moja pozycja na mapie węzłów:', pg.locator('#nodeMap .loc-btn').count())
        b.close()
        # 7) strona z kodem QR (komputer i telefon)
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': 900, 'height': 900}); pg.on('pageerror', lambda e: err.append(str(e)))
        pg.goto('http://localhost:8788/setup/?id=sf6'); pg.wait_for_timeout(900); print('strona (komputer):', pg.inner_text('#title'), '|', pg.inner_text('#list').replace('\n', ' ')[:90], '| QR:', pg.locator('#qr svg').count()); pg.screenshot(path=S + 's_strona.png')
        ph = b.new_context(user_agent='Mozilla/5.0 (Linux; Android 14) Mobile', viewport={'width': 390, 'height': 800}).new_page(); ph.goto('http://localhost:8788/setup/#d=' + d); ph.wait_for_timeout(900)
        print('strona (telefon, udostępniona):', ph.inner_text('#title'), '| przycisk:', ph.get_attribute('#open', 'href')[:30], '| ostrzeżenie o kluczach:', ph.is_visible('#priv'))
        b.close()
finally: srv.terminate()
print('BŁĘDY', err)
