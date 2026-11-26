# Aktualizacja firmware repeatera przez Bluetooth (atrapa radia + atrapa wtyczki DFU)
import subprocess, time, sys, json, hashlib
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8771', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []
import io, zipfile
def mkzip(files):  # paczka tworzona w teście — bez zależności od plików spoza repozytorium
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED) as z:
        for n, d in files.items(): z.writestr(n, d)
    return b.getvalue()
ZIP = mkzip({'manifest.json': '{"manifest":{"application":{"bin_file":"firmware.bin","dat_file":"firmware.dat"}}}', 'firmware.bin': bytes(range(256)) * 600, 'firmware.dat': bytes(14)})
BL = mkzip({'manifest.json': '{"manifest":{"softdevice_bootloader":{"bin_file":"sd_bl.bin","dat_file":"sd_bl.dat"}}}', 'sd_bl.bin': bytes(4096), 'sd_bl.dat': bytes(14)})
MAN = {'version': 'v1.18.0-sf6', 'roles': {'repeater': {'version': 'v1.18.0-sf6', 'upstream': 'v1.18.0'}},
       'devices': [{'id': 'rak_4631', 'name': 'RAK 4631', 'platform': 'nrf52', 'firmware': {'repeater': {'zip': 'firmware/repeater/1.18.0/rak.zip', 'zip_sha256': hashlib.sha256(ZIP).hexdigest(), 'uf2': 'x'}}}]}
MOCK_DFU = '''window.__dfuCalls = [];
window.__MS_MOCK_DFU = {
  scan: async (o) => { window.__scan = o; await new Promise(r => setTimeout(r, 300)); return window.__noDfuDev ? [] : [{ id: 'C0:FF:EE:00:11:22', name: 'RAK4631_OTA', rssi: -61, score: 3 }]; },
  start: async (o, emit) => { window.__dfuCalls.push({ id: o.deviceId, len: o.b64.length, prn: o.prn });
    if (window.__dfuBond) { window.__dfuBond = false; setTimeout(() => emit({ state: 'log', message: 'Error 14: Peer removed pairing information' }), 100); setTimeout(() => emit({ state: 'error', message: 'Device failed to connect' }), 200); return; }
    const ev = window.__dfuFail ? ['connecting', 'error'] : window.__dfuStuck ? ['connecting', 'starting', 'enabling', 10, 40, 75, 100] : ['connecting', 'starting', 'enabling', 10, 40, 75, 100, 'validating', 'completed'];
    if (window.__dfuStuck) { window.__dfuStuck = false; setTimeout(() => { window.__noDfuDev = true; }, 1300); }
    let t = 0; for (const e of ev) { t += 150; setTimeout(() => emit(typeof e === 'number' ? { state: 'uploading', percent: e, speed: 9000 } : e === 'error' ? { state: 'error', message: 'DFU: urządzenie rozłączone' } : { state: e }), t); }
    if (window.__dfuFail) window.__dfuFail = false; },
  abort: async () => {}
};'''
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.add_init_script(MOCK_DFU)
        ctx.route('https://meshcoresouth.pl/flasher/manifest.json', lambda r: r.fulfill(body=json.dumps(MAN), content_type='application/json', headers={'access-control-allow-origin': '*'}))
        ctx.route('https://meshcoresouth.pl/flasher/otafix.json', lambda r: r.fulfill(body=json.dumps({'version': '0.9.2-OTAFIX2.3-BP1.4', 'boards': {'rak': {'zip': 'otafix/bl.zip', 'zip_sha256': 'x', 'sd': '6.1.1'}}, 'devices': {'rak_4631': 'rak'}}), content_type='application/json', headers={'access-control-allow-origin': '*'}))
        ctx.route('https://meshcoresouth.pl/flasher/firmware/**', lambda r: r.fulfill(body=(BL if 'bl' in r.request.url else ZIP), content_type='application/zip', headers={'access-control-allow-origin': '*'}))
        pg = ctx.new_page()
        pg.on('dialog', lambda d: d.accept())
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto('http://localhost:8771/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('[data-sc=repeatery]'); pg.wait_for_timeout(300)
        pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(300)
        pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(3500)
        print('BEZ FLAGI fw:', pg.locator('[data-ra=fw]').count())
        pg.evaluate("localStorage.setItem('ms.testFeatures', 'true')")
        pg.evaluate("window.__mockCli = { board: '> RAK 4631', 'get bootloader.ver': '> 0.6.2-11', 'start ota': '> OK - mac: C0:FF:EE:00:11:22' }")
        # flaga przez Ustawienia
        pg.click('#tabs [data-go=pulpit]'); pg.wait_for_timeout(200)
        pg.evaluate("document.querySelector('[data-go=ustawienia]') && document.querySelector('[data-go=ustawienia]').click()"); pg.wait_for_timeout(400)
        st = pg.locator('#stTest')
        print('PRZEŁĄCZNIK:', st.count(), st.get_attribute('aria-checked') if st.count() else None)
        if st.count() and st.get_attribute('aria-checked') != 'true': st.click(); pg.wait_for_timeout(200)
        print('FLAGA:', pg.evaluate("localStorage.getItem('ms.testFeatures')"), pg.evaluate("Object.keys(localStorage).filter(k=>/test/i.test(k))"))
        pg.click('[data-sc=repeatery]') if pg.locator('[data-sc=repeatery]').is_visible() else None
        pg.evaluate("document.querySelector('[data-go=repeatery]') && 0")
        pg.click('#tabs [data-go=pulpit]'); pg.wait_for_timeout(200); pg.click('[data-sc=repeatery]'); pg.wait_for_timeout(300)
        pg.click('#rlList [data-rp] >> nth=0'); pg.wait_for_timeout(2500)
        print('PRZYCISK fw:', pg.locator('[data-ra=fw]').count(), pg.locator('[data-ra=fw]').is_disabled() if pg.locator('[data-ra=fw]').count() else '')
        # 1) zwykły bootloader -> blokada
        pg.click('[data-ra=fw]'); pg.wait_for_timeout(6000)
        print('BLOKADA:', pg.inner_text('#fwBody')[:900].replace('\n', ' | '))
        pg.screenshot(path='/tmp/fw1_blokada.png', full_page=True)
        pg.click('#fwOtafix'); pg.wait_for_timeout(900)
        print(('OK  ' if pg.is_visible('#scr-otafix') and pg.input_value('#oxDev') == 'rak_4631' and 'odczytana zdalnie' in pg.inner_text('#oxBody') else 'ZLE ') + 'bez OTAFIX: skrót do narzędzia OTAFIX z płytką odczytaną z repeatera')
        pg.click('#scr-otafix [data-go=back]'); pg.wait_for_timeout(400)
        # 1b) zdalne „start ota” i przejście do OTAFIX z płytką i adresem
        pg.click('#fwOtaOtafix'); pg.wait_for_timeout(3000)
        t = pg.inner_text('#oxBody') if pg.is_visible('#scr-otafix') else ''
        print(('OK  ' if pg.is_visible('#scr-otafix') and pg.input_value('#oxDev') == 'rak_4631' and 'jest w trybie aktualizacji' in t and 'C0:FF:EE:00:11:22' in t and pg.is_checked('[data-ox-ok="1"]') else 'ZLE ') + 'start ota zdalnie → OTAFIX: płytka, adres, zaznaczony tryb aktualizacji', t[:160].replace('\n', ' | '))
        pg.click('#scr-otafix [data-go=back]'); pg.wait_for_timeout(400)
        # 2) OTAFIX -> gotowe
        pg.evaluate("window.__mockCli['get bootloader.ver'] = '> 0.9.2-OTAFIX2.3-BP1.4'")
        pg.click('#fwRecheck'); pg.wait_for_timeout(6000)
        print('GOTOWE:', pg.inner_text('#fwBody')[:700].replace('\n', ' | '))
        print('START disabled przed zgodą:', pg.is_disabled('#fwStart'))
        pg.check('#fwOk1'); pg.check('#fwOk2')
        pg.screenshot(path='/tmp/fw2_gotowe.png', full_page=True)
        # 3) błąd wysyłania -> Wznów
        print(('OK  ' if pg.is_visible('#fwSpeed') and 'spokojnie (domyślnie)' in pg.inner_text('#fwSpeedV') and 'co 8 pakietów' in pg.inner_text('#fwSpeedN') else 'ZLE ') + 'suwak prędkości przed startem', pg.inner_text('#fwSpeedV'))
        pg.evaluate("(() => { const s = document.getElementById('fwSpeed'); s.value = 5; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); pg.wait_for_timeout(200)
        print(('OK  ' if pg.inner_text('#fwSpeedV') == 'szybko' and 'co 20 pakietów' in pg.inner_text('#fwSpeedN') else 'ZLE ') + 'suwak ustawiony na „szybko”', pg.inner_text('#fwSpeedV'))
        pg.evaluate("window.__dfuFail = true")
        pg.click('#fwStart'); pg.wait_for_timeout(20000)
        print('BŁĄD:', pg.inner_text('#fwBody')[:900].replace('\n', ' | '))
        print(('OK  ' if 'Zmniejszyłem prędkość wysyłania na „standardowo”' in pg.inner_text('#fwBody') and pg.is_visible('#fwSpeed') else 'ZLE ') + 'po błędzie: wolniej i suwak przy „Wznów”')
        pg.screenshot(path='/tmp/fw3_blad.png', full_page=True)
        pg.evaluate("window.__dfuBond = true"); pg.click("#fwResume"); pg.wait_for_timeout(5000)
        bt = pg.inner_text('#fwBody')
        print(('OK  ' if 'stare parowanie' in bt and 'Zapomnij to urządzenie' in bt and 'Zmniejszyłem' not in bt and 'podejdź bliżej' not in bt else 'ZLE ') + 'Error 14 (stare parowanie): porada „Zapomnij urządzenie”, bez zwalniania', bt[bt.find('Nie udało'):][:300].replace('\n', ' | '))
        print(('OK  ' if not pg.is_visible('#sheetPair') else 'ZLE ') + 'bez arkusza „Radio nie odpowiada” na ekranie aktualizacji')
        pg.evaluate("window.__mockCli.ver = '> v1.18.0-sf6 (Build: 20 Nov 2026)'")
        pg.evaluate('window.__dfuStuck = true; window.__MS_DFU_STALL = 600')  # 100% bez potwierdzenia, repeater wychodzi z trybu aktualizacji
        pg.click('#fwResume'); pg.wait_for_timeout(12000)
        lg = pg.evaluate("document.querySelector('#fwBody pre') ? document.querySelector('#fwBody pre').textContent : ''")
        print(('OK  ' if 'brak potwierdzenia końca' in lg and 'repeater wyszedł z trybu aktualizacji' in lg and 'v1.18.0-sf6' in pg.inner_text('#fwBody') else 'ZLE ') + 'aktualizacja: brak potwierdzenia końca → sprawdzenie repeatera i wersji')
        print('KONIEC:', pg.inner_text('#fwBody')[:900].replace('\n', ' | '))
        calls = pg.evaluate('window.__dfuCalls')
        print(('OK  ' if [c['prn'] for c in calls] == [20, 12, 12] else 'ZLE ') + 'prędkość: pierwsza próba wg suwaka (PRN 20), po błędzie o stopień wolniej (PRN 12), po Error 14 bez zmian', [c['prn'] for c in calls])
        print('DFU:', pg.evaluate('window.__dfuCalls'), 'SCAN:', pg.evaluate('window.__scan && [window.__scan.mac, window.__scan.otaName]'))
        print('KOPIA:', pg.evaluate("JSON.parse(localStorage.getItem('ms.rptBackup')||'{}')") )
        pg.screenshot(path='/tmp/fw4_koniec.png', full_page=True)
        b.close()
finally: srv.terminate()
print('BŁĘDY:', errors)
