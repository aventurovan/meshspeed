# Funkcje testowe: „Wgraj firmware (USB)” (atrapa wtyczki USB z emulatorem bootloadera nRF52) i „Bootloader OTAFIX (Bluetooth)”
import subprocess, time, sys, json, hashlib, io, zipfile
import os; os.makedirs('/tmp/ms-shots', exist_ok=True)  # katalog na zrzuty ekranu z testu
from playwright.sync_api import sync_playwright
PORT = 8816
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); errors = []; bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
def mkzip(files):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED) as z:
        for n, d in files.items(): z.writestr(n, d)
    return b.getvalue()
DAT6 = bytes([0xff] * 8 + [1, 0, 0xB6, 0, 0x12, 0x34])                 # paczka pod SoftDevice s140 6.1.1 (0x00B6)
ZIP = mkzip({'manifest.json': '{"manifest":{"application":{"bin_file":"fw.bin","dat_file":"fw.dat"}}}', 'fw.bin': bytes(range(256)) * 200, 'fw.dat': DAT6})
BLZ = mkzip({'manifest.json': '{"manifest":{"softdevice_bootloader":{"bin_file":"sd_bl.bin","dat_file":"sd_bl.dat","sd_size":3000,"bl_size":1096}}}', 'sd_bl.bin': bytes(4096), 'sd_bl.dat': DAT6})
BIN, MERGED, UF2 = bytes(range(256)) * 40, bytes(range(256)) * 80, b'UF2\n' + bytes(508)
MAN = {'version': 'v1.18.0-sf6', 'roles': {'repeater': {'version': 'v1.18.0-sf6'}}, 'devices': [
    {'id': 'rak_4631', 'name': 'RAK 4631', 'platform': 'nrf52', 'firmware': {'repeater': {'zip': 'firmware/repeater/rak.zip', 'zip_sha256': hashlib.sha256(ZIP).hexdigest(), 'uf2': 'firmware/repeater/rak.uf2'}}},
    {'id': 'xiao_nrf52', 'name': 'Seeed Xiao nRF52840', 'platform': 'nrf52', 'firmware': {'repeater': {'zip': 'firmware/repeater/xiao.zip'}}},
    {'id': 'heltec_v3', 'name': 'Heltec V3', 'platform': 'esp32', 'firmware': {'repeater': {'update': 'firmware/repeater/heltec.bin', 'full': 'firmware/repeater/heltec-merged.bin', 'reset_ota': True}}},
    {'id': 'pico_w', 'name': 'Raspberry Pi Pico W', 'platform': 'rp2040', 'firmware': {'repeater': {'uf2': 'firmware/repeater/pico.uf2'}}},
    {'id': 't_deck', 'name': 'T-Deck (tylko companion)', 'platform': 'esp32', 'firmware': {'companion_ble': {'update': 'x.bin'}}}]}
OTX = {'version': '0.9.2-OTAFIX2.3-BP1.4', 'boards': {'wiscore_rak4631_board': {'zip': 'otafix/bl-rak.zip', 'zip_sha256': hashlib.sha256(BLZ).hexdigest(), 'sd': '6.1.1', 'uf2': 'otafix/rak.uf2'},
                                                    'xiao_board': {'zip': 'otafix/bl-xiao.zip', 'zip_sha256': hashlib.sha256(BLZ).hexdigest(), 'sd': '7.3.0'}},
       'devices': {'rak_4631': 'wiscore_rak4631_board', 'xiao_nrf52': 'xiao_board'}}
def files(r):
    u = r.request.url
    body = BLZ if '/otafix/' in u else ZIP if u.endswith('.zip') else UF2 if u.endswith('.uf2') else MERGED if 'merged' in u else BIN
    r.fulfill(body=body, content_type='application/octet-stream', headers={'access-control-allow-origin': '*'})
MOCK = r'''
(() => {
  // atrapa wtyczki MeshUsb: aplikacja RAK → dotknięcie 1200 bps → bootloader (potwierdza każdą ramkę HCI/SLIP) → restart do aplikacji
  const L = { data: [], closed: [] }; let gen = 1, mode = 'app', devs, cur = null, baud = 0, buf = [];
  const D = { app: () => ({ id: gen, vid: 0x239a, pid: 0x8029, name: 'RAK4631', driver: 'CdcAcm' }), dfu: () => ({ id: gen, vid: 0x239a, pid: 0x0029, name: 'RAK4631 DFU', driver: 'CdcAcm' }) };
  const set = (m, delay) => { devs = []; setTimeout(() => { gen++; mode = m; devs = [D[m]()]; }, delay); };
  devs = [D.app()];
  const emit = (u8) => L.data.slice().forEach((f) => f({ data: btoa(String.fromCharCode(...u8)) }));
  window.__usb = { opens: [], touch: 0, pkts: 0, stops: 0, sizes: [], text: '' };
  window.__MS_MOCK_USB = {
    list: async () => ({ devices: window.__usbNone ? [] : devs }),
    addListener: async (ev, f) => { L[ev].push(f); return { remove: async () => { L[ev] = L[ev].filter((x) => x !== f); } }; },
    open: async ({ id, baud: b }) => { if (!devs.some((d) => d.id === id)) throw new Error('urządzenie USB odłączone'); cur = id; baud = b; buf = []; window.__usb.opens.push([mode, b]); },
    setBaud: async ({ baud: b }) => { baud = b; },
    setSignals: async (o) => { if (baud === 1200 && o.dtr === false && mode === 'app') { window.__usb.touch++; set('dfu', 400); } },
    close: async () => { cur = null; },
    write: async ({ data }) => {
      const s = atob(data);
      if (mode === 'app') { window.__usb.text += s; if (/ver\r/.test(s)) setTimeout(() => emit(new TextEncoder().encode('  -> v1.18.0-sf6 (Build: 20 Nov 2026)\r\n')), 100); return; }
      for (let i = 0; i < s.length; i++) buf.push(s.charCodeAt(i));
      for (;;) {
        const a = buf.indexOf(0xc0); if (a < 0) break; const e = buf.indexOf(0xc0, a + 1); if (e < 0) break;
        const fr = []; for (let i = a + 1; i < e; i++) { if (buf[i] === 0xdb) { fr.push(buf[i + 1] === 0xdc ? 0xc0 : 0xdb); i++; } else fr.push(buf[i]); }
        buf.splice(0, e + 1); if (fr.length < 8) continue;
        const seq = fr[0] & 7, op = fr[4]; window.__usb.pkts++;
        if (op === 3) window.__usb.sizes.push(fr[20] | (fr[21] << 8) | (fr[22] << 16));
        setTimeout(() => emit([0xc0, ((seq + 1) % 8) << 3, 0, 0, 0, 0xc0]), 1);
        if (op === 5) { window.__usb.stops++; const eraser = window.__usb.sizes[window.__usb.sizes.length - 1] < 1000; set(eraser ? 'dfu' : 'app', eraser ? 1500 : 700); }
      }
    },
  };
  window.__MS_MOCK_ESP = async ({ files, full }, prog, log) => { window.__esp = { addr: files.map((f) => f.address), len: files.map((f) => f.data.length), full }; log('atrapa esptool'); for (const p of [10, 55, 100]) { await new Promise((r) => setTimeout(r, 120)); prog(p, 100); } };
  window.__dfuCalls = [];
  window.__MS_MOCK_DFU = {
    scan: async (o) => { await new Promise((r) => setTimeout(r, 250)); return window.__noDfuDev ? [] : [{ id: 'C0:FF:EE:00:11:22', name: window.__dfuCalls.length ? 'RAK4631_OTA' : 'AdaDFU', rssi: -58, score: 1 }, { id: 'AA:BB:CC:00:00:01', name: 'XIAO_OTA', rssi: -84, score: 1 }]; },
    start: async (o, emit) => { window.__dfuCalls.push({ id: o.deviceId, kind: o.kind, prn: o.prn, len: o.b64.length });
      const ev = window.__dfuFail ? ['connecting', 'error'] : window.__dfuStuck ? ['connecting', 'starting', 30, 100] : ['connecting', 'starting', 30, 100, 'validating', 'completed']; let t = 0; window.__dfuStuck = false;
      for (const e of ev) { t += 120; setTimeout(() => emit(typeof e === 'number' ? { state: 'uploading', percent: e, speed: 4000 } : e === 'error' ? { state: 'error', message: 'DFU: urządzenie rozłączone' } : { state: e }), t); }
      window.__dfuFail = false; },
    abort: async () => {},
  };
})();'''
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844})
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.add_init_script(MOCK)
        H = {'access-control-allow-origin': '*'}
        ctx.route('https://meshcoresouth.pl/flasher/manifest.json', lambda r: r.abort() if OFF[0] else r.fulfill(body=json.dumps(MAN), content_type='application/json', headers=H))
        ctx.route('https://meshcoresouth.pl/flasher/otafix.json', lambda r: r.fulfill(body=json.dumps(OTX), content_type='application/json', headers=H))
        ctx.route('https://meshcoresouth.pl/flasher/firmware/**', files); ctx.route('https://meshcoresouth.pl/flasher/otafix/**', files)
        ctx.route('**/mapper/api.php*', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":false}'))
        OFF = [False]
        pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
        T = lambda sel: pg.inner_text(sel).replace('\n', ' ')
        SH = '/tmp/ms-shots/'
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_selector('.dev'); pg.click('.dev >> nth=0'); pg.wait_for_timeout(4500)
        pg.click('#tabs [data-go=narzedzia]'); pg.wait_for_timeout(300)
        ok('bez „Funkcji testowych” narzędzi nie widać', pg.locator('[data-tool=fwusb]').count() == 0 and pg.locator('[data-tool=otafix]').count() == 0)
        pg.evaluate("localStorage.setItem('ms.testFeatures', 'true')"); pg.click('#tabs [data-go=pulpit]'); pg.click('#tabs [data-go=narzedzia]'); pg.wait_for_timeout(300)
        t = T('#toolTiles'); ok('z „Funkcjami testowymi”: dwie pozycje w „Moje urządzenia”', pg.locator('[data-tool=fwusb]').count() == 1 and pg.locator('[data-tool=otafix]').count() == 1 and t.index('Kopia') < t.index('Wgraj firmware (USB)') < t.index('ZASIĘG I TEREN'))
        # ---------- USB: nRF52
        pg.click('[data-tool=fwusb]'); pg.wait_for_timeout(700)
        ok('lista płytek z firmware repeatera (bez samych companionów)', pg.locator('[data-fu-dev]').count() == 4 and 'T-Deck' not in T('#fuList') and 'RP2040' in T('#fuList'), T('#fuList')[:120])
        pg.fill('#fuQ', 'rak'); pg.wait_for_timeout(200); ok('szukanie płytki', pg.locator('[data-fu-dev]').count() == 1)
        pg.click('[data-fu-dev=rak_4631]'); pg.wait_for_timeout(300); t = T('#fuBody')
        ok('wybrana płytka: rola Repeater, wersja, plik', 'Rola Repeater' in t and 'v1.18.0-sf6' in t and 'rak.zip' in t and pg.locator('#fuNext').count() == 0, t[-200:])
        pg.click('#fuDl'); pg.wait_for_timeout(900); t = T('#fuBody')
        ok('pobranie na telefon z kontrolą sumy', 'Pobrane na telefon' in t and 'suma SHA-256 zgodna' in t and pg.is_enabled('#fuNext'), t[t.find('Pobrane'):][:90])
        pg.screenshot(path=SH + 'u1.png')
        pg.click('#fuNext'); pg.wait_for_timeout(400); t = T('#fuBody')
        ok('krok 2: płytka wykryta na USB', 'Płytka podłączona' in t and '239A:8029' in t and pg.is_enabled('#fuStart') and 'krok 2 z 2' in T('#fuSub'), t[:90])
        pg.click('#fuStart'); pg.wait_for_selector('.banner.ok', timeout=60000); t = T('#fuBody'); u = pg.evaluate('window.__usb')
        ok('nRF52: tryb DFU → wysyłanie → restart → wersja', 'Gotowe — firmware wgrane' in t and 'v1.18.0-sf6 (Build: 20 Nov 2026)' in t and 'pominięte' in t and u['touch'] == 1 and u['stops'] == 1 and u['sizes'] == [51200] and u['pkts'] == 103, f"pakietów {u['pkts']}, rozmiar {u['sizes']}, otwarcia {u['opens']}")
        pg.screenshot(path=SH + 'u2.png')
        pg.click('#fuAgain'); pg.wait_for_timeout(400); pg.check('#fuErase'); pg.click('#fuStart'); pg.wait_for_selector('.banner.ok', timeout=90000); t = T('#fuBody'); u = pg.evaluate('window.__usb')
        ok('nRF52 z kasowaniem: program kasujący, potem firmware', 'pamięć skasowana' in t and 'Gotowe' in t and u['stops'] == 3 and u['sizes'] == [51200, 252, 51200], str(u['sizes']))
        pg.evaluate('window.__usbNone = true'); pg.click('#fuAgain'); pg.wait_for_timeout(400)
        ok('brak płytki na USB: jasny komunikat, start zablokowany', 'Nie widzę płytki' in T('#fuBody') and pg.is_disabled('#fuStart')); pg.evaluate('window.__usbNone = false')
        # ---------- USB: ESP32
        pg.click('#fuBack'); pg.fill('#fuQ', ''); pg.wait_for_timeout(200); pg.click('[data-fu-dev=heltec_v3]'); pg.wait_for_timeout(200); pg.click('#fuDl'); pg.wait_for_timeout(900)
        ok('ESP32: pobrane oba pliki', 'heltec.bin, heltec-merged.bin' in T('#fuBody') and 'Pobrane na telefon' in T('#fuBody'))
        pg.click('#fuNext'); pg.wait_for_timeout(300); pg.click('#fuStart'); pg.wait_for_selector('.banner.ok', timeout=20000); e = pg.evaluate('window.__esp')
        ok('ESP32 bez kasowania: aplikacja pod 0x10000 + czyszczenie otadata', e['addr'] == [0xe000, 0x10000] and e['full'] is False and e['len'] == [0x2000, len(BIN)], str(e))
        pg.click('#fuAgain'); pg.check('#fuErase'); pg.click('#fuStart'); pg.wait_for_timeout(1500); pg.wait_for_selector('.banner.ok', timeout=20000); e = pg.evaluate('window.__esp')
        ok('ESP32 z kasowaniem: pełny obraz od 0', e['addr'] == [0] and e['full'] is True and e['len'] == [len(MERGED)] and 'pamięć skasowana' in T('#fuBody'), str(e))
        # ---------- USB: plik .uf2
        pg.click('#fuBack'); pg.click('[data-fu-dev=pico_w]'); pg.wait_for_timeout(200); pg.click('#fuDl'); pg.wait_for_timeout(700); pg.click('#fuNext'); pg.wait_for_timeout(300); t = T('#fuBody')
        ok('RP2040: plik .uf2 i instrukcja', 'nie wgrywa się przez port szeregowy' in t and 'pico.uf2' in t and 'RPI-RP2' in t and pg.is_visible('#fuSave'), t[:120])
        pg.screenshot(path=SH + 'u3.png')
        over = pg.evaluate("[...document.querySelectorAll('#fuBody *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.className || e.tagName).slice(0, 5)"); ok('USB: nic nie wystaje', not over, str(over))
        # ---------- pliki zostają w telefonie
        pg.reload(); pg.wait_for_timeout(5000); OFF[0] = False
        pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=fwusb]'); pg.wait_for_timeout(700); pg.click('[data-fu-dev=rak_4631]'); pg.wait_for_timeout(500)
        ok('po ponownym uruchomieniu plik jest w telefonie', 'zapisane w telefonie' in T('#fuBody') and pg.is_visible('#fuNext'), T('#fuBody')[-170:-90])
        pg.click('#scr-fwusb [data-go=back]'); pg.wait_for_timeout(300)
        # ---------- OTAFIX przez Bluetooth
        pg.click('[data-tool=otafix]'); pg.wait_for_timeout(700); t = T('#oxBody')
        ok('OTAFIX: ostrzeżenie i wybór płytki', 'może ją trwale unieruchomić' in t and pg.locator('#oxDev option').count() == 3 and pg.is_disabled('#oxScan'), t[:110])
        pg.select_option('#oxDev', 'xiao_nrf52'); pg.wait_for_timeout(200); t = T('#oxBody'); ok('płytka: wersja bootloadera i SoftDevice', '0.9.2-OTAFIX2.3-BP1.4' in t and 's140 7.3.0' in t)
        for i in range(3): pg.check(f'[data-ox-ok="{i}"]')
        ok('trzy potwierdzenia odblokowują szukanie', pg.is_enabled('#oxScan'))
        pg.click('#oxScan'); pg.wait_for_timeout(700); ok('lista urządzeń w trybie aktualizacji — zawsze do wskazania', pg.locator('[data-ox-pick]').count() == 2 and 'AdaDFU' in T('#oxBody') and '−58' in T('#oxBody').replace('-58', '−58'))
        pg.click('[data-ox-pick="0"]'); pg.wait_for_timeout(1500); t = T('#oxBody')
        ok('niezgodny SoftDevice: przerwane przed wysłaniem', 'SoftDevice v6, a OTAFIX ma 7.3.0' in t and pg.evaluate('window.__dfuCalls.length') == 0 and 'Zmniejszyłem' not in t, t[:160])
        pg.click('#oxStart'); pg.select_option('#oxDev', 'rak_4631'); ok('zmiana płytki kasuje potwierdzenia', pg.is_disabled('#oxScan'))
        for i in range(3): pg.check(f'[data-ox-ok="{i}"]')
        pg.evaluate('window.__dfuFail = true'); pg.click('#oxScan'); pg.wait_for_timeout(700); pg.click('[data-ox-pick="0"]'); pg.wait_for_timeout(1800); t = T('#oxBody')
        ok('zerwane wysyłanie bootloadera: stary zostaje, wolniej, ponowienie', 'Stary bootloader zostaje' in t and 'Zmniejszyłem prędkość' in t and pg.is_visible('#oxRetryBl'), t[:200])
        ok('po zerwaniu: wskaźnik „Połączenie zerwane”', 'Połączenie zerwane' in T('#oxBody'))
        pg.evaluate("document.querySelector('#oxBody details.fw-log').open = true"); pg.wait_for_timeout(300)
        pg.evaluate('window.__dfuStuck = true; window.__MS_DFU_STALL = 500')  # bootloader: 100% bez potwierdzenia końca
        pg.click('#oxRetryBl'); pg.wait_for_timeout(700); pg.click('[data-ox-pick="0"]'); pg.wait_for_timeout(420); t = T('#oxBody')
        ok('wgrywanie: wskaźnik połączenia Bluetooth z sygnałem', 'Połączono · ' in t and 'KB/s' in t and '−58 dBm' in t and pg.locator('.bt-bars i').count() == 4, t[:120].replace('\n', ' | '))
        st = pg.evaluate("import('./js/dfu.js').then(m => { const L = m.linkStart(-75); m.linkEvent(L, { state: 'uploading', percent: 40, speed: 3000 }); L.t -= 9000; const a = m.linkHtml(L); L.t -= 10000; return [a, m.linkHtml(L)]; })")
        ok('brak postępu: „brak danych od … s”, po 15 s na czerwono', 'Brak danych od 9 s' in st[0] and 'bt-dot mid' in st[0] and 'bt-dot bad' in st[1])
        ok('dziennik zostaje otwarty przy odświeżaniu postępu', pg.evaluate("document.querySelector('#oxBody details.fw-log').open"))
        pg.wait_for_selector('.banner.ok', timeout=15000)
        ok('w trakcie i chwilę po wgrywaniu nie ma komunikatu „radio nie odpowiada”', pg.evaluate("import('./js/dfu.js').then(m => m.dfuBusy())"))
        ok('bootloader: brak potwierdzenia końca, ale widać nowy bootloader → sukces', 'nowy bootloader widoczny: RAK4631_OTA' in pg.evaluate("document.querySelector('#oxBody pre').textContent")); c = pg.evaluate('window.__dfuCalls'); t = T('#oxBody')
        ok('bootloader wysłany jako SoftDevice + bootloader; propozycja firmware', [x['kind'] for x in c] == ['bootloader', 'bootloader'] and c[1]['prn'] < c[0]['prn'] and 'bootloader OTAFIX wgrany' in t and pg.is_visible('#oxFw') and pg.is_visible('#oxUsb'), str(c))
        pg.screenshot(path=SH + 'u4.png')
        pg.click('#oxFw'); pg.wait_for_timeout(700); ok('po OTAFIX: szukanie płytki do firmware', 'RAK4631_OTA' in T('#oxBody') and 'firmware SF6' in T('#oxBody'))
        pg.evaluate('window.__dfuStuck = true'); pg.click('[data-ox-pick="0"]'); pg.wait_for_timeout(2500); t = T('#oxBody')
        ok('firmware: 100% bez potwierdzenia, płytka nadal w trybie aktualizacji → błąd i ponowienie', 'nadal czeka w trybie aktualizacji' in t and pg.is_visible('#oxFw'), t[:200].replace('\n', ' | '))
        pg.click('#oxFw'); pg.wait_for_timeout(700)
        pg.click('[data-ox-pick="0"]'); pg.wait_for_timeout(600); pg.wait_for_selector('.banner.ok', timeout=15000); c = pg.evaluate('window.__dfuCalls'); t = T('#oxBody')
        ok('firmware SF6 wysłane jako aplikacja; koniec', c[-1]['kind'] == 'application' and 'OTAFIX i firmware SF6 wgrane' in t, str(c[-1]))
        over = pg.evaluate("[...document.querySelectorAll('#oxBody *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.className || e.tagName).slice(0, 5)"); ok('OTAFIX: nic nie wystaje', not over, str(over))
        print('BŁĘDY JS:', errors)
        if bad or errors: print('ZLE razem:', bad)
        b.close()
finally: srv.terminate()
