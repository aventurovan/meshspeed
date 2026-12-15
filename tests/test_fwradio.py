# Firmware radia: aktualizacja companiona nRF52 przez Bluetooth z kopią i uzupełnieniem brakujących danych (atrapa radia + atrapa DFU)
import subprocess, time, sys, json, hashlib, io, zipfile
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8773', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
S = '/tmp/ms-shots/'; bad = []; errors = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
b = io.BytesIO()
with zipfile.ZipFile(b, 'w') as z:
    z.writestr('manifest.json', '{"manifest":{"application":{"bin_file":"firmware.bin","dat_file":"firmware.dat"}}}'); z.writestr('firmware.bin', bytes(range(256)) * 900); z.writestr('firmware.dat', bytes(14))
ZIP = b.getvalue()
FW = {'zip': 'firmware/companion_ble/1.18.0/wio.zip', 'zip_sha256': hashlib.sha256(ZIP).hexdigest(), 'uf2': 'x'}
MAN = {'version': 'v1.18.0-sf6', 'roles': {'companion_ble': {'version': 'v1.18.0-sf6', 'upstream': 'v1.18.0'}},
       'devices': [{'id': 'wiotrackerl1', 'name': 'Seeed Wio Tracker L1', 'platform': 'nrf52', 'firmware': {'companion_ble': FW}},
                   {'id': 'wiotrackerl1-1w', 'name': 'Seeed Wio Tracker L1 (1W)', 'platform': 'nrf52', 'firmware': {'companion_ble': FW}}]}
MOCK_DFU = '''window.__dfuCalls = [];
window.__MS_MOCK_DFU = {
  scan: async () => [],
  start: async (o, emit) => { window.__dfuCalls.push({ id: o.deviceId, keepBond: o.keepBond, len: o.b64.length });
    if (window.__dfuFail) { window.__dfuFail = false; setTimeout(() => emit({ state: 'connecting' }), 100); setTimeout(() => emit({ state: 'error', message: 'DFU: urządzenie rozłączone' }), 300); return; }
    window.__otaWipe(window.__wipeOpts || {});
    let t = 0; for (const e of ['connecting', 'enabling', 10, 50, 100, 'validating', 'completed']) { t += 150; setTimeout(() => emit(typeof e === 'number' ? { state: 'uploading', percent: e, speed: 9000 } : { state: e }), t); } },
  abort: async () => {}
};'''
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.add_init_script(MOCK_DFU)
        ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        ctx.route('https://meshcoresouth.pl/flasher/manifest.json', lambda r: r.fulfill(body=json.dumps(MAN), content_type='application/json', headers={'access-control-allow-origin': '*'}))
        ctx.route('https://meshcoresouth.pl/flasher/firmware/**', lambda r: r.fulfill(body=ZIP, content_type='application/zip', headers={'access-control-allow-origin': '*'}))
        pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        pg.goto('http://localhost:8773/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(5000)
        pg.click('#ringBatt'); pg.wait_for_timeout(1200)
        ok('bez funkcji testowych: brak „Firmware radia”', pg.locator('#orLinks [data-go=fwradio]').count() == 0)
        pg.evaluate("localStorage.setItem('ms.testFeatures', 'true')"); pg.click('#scr-oradiu [data-go=back]'); pg.wait_for_timeout(200); pg.click('#ringBatt'); pg.wait_for_timeout(1200)
        ok('z funkcjami testowymi: „Firmware radia” z wersją', pg.locator('#orLinks [data-go=fwradio]').count() == 1 and 'v1.17.1' in pg.inner_text('#orLinks [data-go=fwradio]'), pg.inner_text('#orLinks').replace('\n', ' '))
        pg.click('#orLinks [data-go=fwradio]'); pg.wait_for_selector('#frStart', timeout=10000)
        t = pg.inner_text('#frBody').replace('\n', ' | ')
        ok('sprawdzenie: płytka, wersja, nowa wersja, kopia', 'Seeed Wio Tracker L1' in t and 'v1.17.1' in t and 'v1.18.0-sf6' in t and 'KOPIA' in t, t[:400])
        ok('wybór wariantu płytki (2 w manifeście)', pg.locator('#frDev option').count() == 2)
        pg.screenshot(path=S + 'fr1.png')
        # 1) błąd wysyłania → spróbuj ponownie
        pg.evaluate("window.__dfuFail = true"); pg.click('#frStart')
        pg.wait_for_selector('#frRetry', timeout=20000)
        t = pg.inner_text('#frBody').replace('\n', ' | ')
        bk = pg.evaluate("JSON.parse(localStorage.getItem('ms.fwRadioBackup'))")
        key = pg.evaluate("localStorage.getItem('ms.sec.fwRadioKey')")  # w przeglądarce bezpieczny magazyn to pamięć strony; w aplikacji Keychain / Keystore
        ok('kopia zapisana przed wysyłką; klucz prywatny osobno, w bezpiecznym magazynie', bk and bk['key'] is None and bk.get('hasKey') and len(key or '') == 128 and len(bk['contacts']) >= 190 and len(bk['channels']) == 2 and bk['name'] == 'Pawlo_Bielsko', (bk or {}).get('name'))
        ok('błąd wysyłania: komunikat i „Spróbuj ponownie”', 'Nie udało się' in t and 'rozłączone' in t, t[:300])
        ok('DFU z keepBond (parowanie przechodzi do bootloadera)', pg.evaluate("window.__dfuCalls[0].keepBond") is True)
        pg.screenshot(path=S + 'fr2.png')
        # 2) udana aktualizacja: radio traci kontakty, kanał #test, nazwę i tożsamość
        pg.evaluate("window.__wipeOpts = { keep: 185, chs: [1, 2], name: 'MeshCore-c37f', newKey: true }; window.__set = []; window.__keyImported = 0; window.__rebooted = 0")
        pg.click('#frRetry')
        pg.wait_for_function("document.getElementById('frBody').innerText.includes('ZAKTUALIZOWANO')", timeout=90000)
        t = pg.inner_text('#frBody').replace('\n', ' | ')
        ok('po aktualizacji: nazwa przywrócona', 'przywrócono' in t and pg.evaluate("window.__cmds.some(c => c.startsWith('8:'))"), t[:600])
        ok('kanał #test uzupełniony', 'uzupełniono 1: #test' in t)
        n9 = pg.evaluate("window.__set.filter(x => x === 9).length")
        ok('kontakty: uzupełniono tylko brakujące', n9 >= 13 and 'uzupełniono 1' in t, f'ramki 9: {n9}')
        ok('klucz prywatny przywrócony i restart radia', pg.evaluate("window.__keyImported") == 1 and pg.evaluate("window.__rebooted") == 1 and 'Klucz prywatny' in t)
        pg.screenshot(path=S + 'fr3.png', full_page=True)
        # 3) druga aktualizacja bez strat: wszystko bez zmian
        pg.click('#frBody [data-go=back]'); pg.wait_for_timeout(300)
        pg.click('#orLinks [data-go=fwradio]'); pg.wait_for_selector('#frStart', timeout=10000)
        pg.evaluate("window.__wipeOpts = { keep: 999, chs: [] }; window.__set = []; window.__keyImported = 0")
        pg.click('#frStart'); pg.wait_for_function("document.getElementById('frBody').innerText.includes('ZAKTUALIZOWANO')", timeout=90000)
        t = pg.inner_text('#frBody').replace('\n', ' | ')
        ok('bez strat: nic nie dopisane', t.count('bez zmian') >= 4 and pg.evaluate("window.__set.filter(x => x === 9).length") == 0 and pg.evaluate("window.__keyImported") == 0, t[:400])
        br.close()
finally:
    srv.terminate()
print('BŁĘDY JS:', errors)
if bad: print('ZLE:', bad)
