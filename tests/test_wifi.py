# WiFi: ustawienia WiFi radia przez Bluetooth (polecenia tekstowe) i połączenie z radiem przez TCP (atrapa wtyczki MeshTcp)
import subprocess, time, sys
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8783', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
err = []; S = '/tmp/ms-shots/'
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2); ctx.add_init_script(path='tests/mock-ble.js')
        ctx.add_init_script("window.__MS_MOCK_TCP = window.__mockTcp; window.__WIFI = { ssid: 'Dom_2G', pwd: 'tajnehaslo', enabled: 1, connected: true, ip: '192.168.1.47' };")
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort()); ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"repeaters":[]}'))
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e))); pg.on('dialog', lambda d: d.accept())
        pg.goto('http://localhost:8783/index.html'); pg.wait_for_selector('.dev')
        print('sekcja WiFi na parowaniu:', pg.is_visible('#pairWifi'), '| zapamiętane:', pg.locator('#wifiList .dev').count())
        pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(4500)
        # 1) Ustawienia → WiFi radia przez Bluetooth
        pg.evaluate("document.querySelector('[data-go=ustwifi]').click()"); pg.wait_for_timeout(1500)
        print('SSID:', pg.input_value('#uwSsid'), '| stan:', pg.inner_text('#uwState').replace('\n', ' '))
        pg.screenshot(path=S + 'wifi_ust.png')
        pg.click('#uwShow'); pg.wait_for_timeout(500); print('hasło po „Pokaż”:', pg.input_value('#uwPwd'))
        pg.fill('#uwSsid', 'Nowa Siec'); pg.fill('#uwPwd', 'nowe haslo 1'); pg.click('#uwSave'); pg.wait_for_timeout(1500)
        print('polecenia:', [c for c in pg.evaluate('window.__cli') if c.startswith('set')], '| radio:', pg.evaluate('JSON.stringify(window.__WIFI)'))
        # 2) rozłącz i połącz przez WiFi z zapamiętanego adresu
        pg.evaluate("import('./js/ble.js').then(m => m.disconnect())"); pg.wait_for_timeout(800)
        pg.evaluate("document.querySelector('#tabs [data-go=pulpit]') && 0"); pg.evaluate("import('./js/app.js')")
        pg.evaluate("window.__show ? window.__show('parowanie') : document.querySelector('[data-go=parowanie]') && document.querySelector('[data-go=parowanie]').click()"); pg.wait_for_timeout(600)
        print('ekran parowania:', pg.is_visible('#scr-parowanie'), '| zapamiętane WiFi:', pg.inner_text('#wifiList').replace('\n', ' ') if pg.is_visible('#wifiList') else '-')
        pg.screenshot(path=S + 'wifi_par.png')
        # zły adres
        pg.click('#btnWifi'); pg.fill('#wfHost', '192.168.1.99'); pg.click('#wfGo'); pg.wait_for_timeout(800)
        print('zły adres →', pg.inner_text('#toast')[:70])
        pg.click('#btnWifi'); pg.wait_for_timeout(200); pg.screenshot(path=S + 'wifi_sheet.png')
        pg.fill('#wfHost', '192.168.1.47'); pg.fill('#wfName', 'Heltec dom'); pg.click('#wfGo'); pg.wait_for_timeout(5000)
        st = pg.evaluate("Promise.all([import('./js/radio.js'), import('./js/ble.js'), import('./js/chat.js')]).then(([r, b, c]) => ({ connected: r.R.connected, name: r.R.self && r.R.self.name, tcp: !!b.ble.device.tcp, contacts: r.R.contacts.size, channels: [...c.C.channels.values()].map(x => x.name).join(',') }))")
        print('PO WIFI:', st)
        assert st['connected'] and st['tcp'] and st['contacts'] > 5 and 'Public' in st['channels']
        # wysyłka przez WiFi i zerwanie połączenia → ponowne łączenie
        pg.evaluate("import('./js/radio.js').then(m => m.sendAdvert(true))"); pg.wait_for_timeout(300)
        pg.evaluate("window.__MS_MOCK_BLE.kill()"); pg.wait_for_timeout(300)
        print('po zerwaniu:', pg.evaluate("import('./js/ble.js').then(m => m.ble.state)")); pg.wait_for_timeout(5000)
        print('po chwili:', pg.evaluate("import('./js/ble.js').then(m => m.ble.state)"), '| zapisane radio:', pg.evaluate("localStorage.getItem(Object.keys(localStorage).find(k => /device$/.test(k)))"))
        b.close()
finally: srv.terminate()
print('BŁĘDY', err)
