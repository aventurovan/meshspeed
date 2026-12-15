# Poprawki po audycie 0.56.1: XSS w konfiguracji z linku, dane z serwera aktualizacji, linki meshspeed:// z potwierdzeniem,
# hasła repeatera poza pamięcią aplikacji, stała trasa przy telemetrii, błąd radia przy pobieraniu wiadomości, bajt trasy 3 B
import subprocess, time, sys, json, base64
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8781', '-d', 'www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
bad = []; err = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
b64u = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844})
        # --- strona konfiguracji: wstrzyknięcie przez pole SF
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
        evil = b64u({'v': 1, 'n': 'X', 'c': [['Public', '00']], 'r': [869618, 62500, '<img src=x onerror="window.__xss=1">', 8, 2]})
        pg.goto('http://localhost:8781/setup/#d=' + evil); pg.wait_for_timeout(800)
        ok('setup: pole SF z linku nie wykonuje kodu', pg.evaluate("window.__xss") is None and pg.locator('#list img').count() == 0, pg.inner_text('#list').replace('\n', ' ')[:80])
        good = b64u({'v': 1, 'n': 'Test', 'c': [['Public', '00']], 'r': [869618, 62500, 8, 8, 2]})
        pg.goto('http://localhost:8781/setup/?x=1#d=' + good); pg.reload(); pg.wait_for_timeout(800)
        ok('setup: poprawny link dalej działa', 'SF8' in pg.inner_text('#list') and pg.get_attribute('#open', 'href').startswith('meshspeed://setup?d='), pg.inner_text('#list').replace('\n', ' ')[:80])
        pg.close()
        # --- aplikacja
        ctx.add_init_script(path='tests/mock-ble.js'); ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
        asked = []; answer = {'v': False}
        def dlg(d): asked.append(d.message); d.accept() if answer['v'] else d.dismiss()
        pg.on('dialog', dlg)
        pg.goto('http://localhost:8781/index.html'); pg.wait_for_selector('.dev'); pg.click('#devList .dev >> nth=0'); pg.wait_for_timeout(5000)
        # serwer aktualizacji zwraca śmieci
        r = pg.evaluate("""(async () => { const m = await import('./js/update.js'); const f = window.fetch;
          window.fetch = async () => ({ json: async () => ({ latest: '9.9.9<img src=x onerror=window.__xss2=1>', files: [{ file: '../../evil.apk' }] }) });
          const u = await m.check(true); window.fetch = f; return [u.latest, u.file, m.downloadUrl()]; })()""")
        ok('aktualizacja: zła wersja i nazwa pliku odrzucone', r[0] is None and r[1] is None and r[2].endswith('/apk/'), r)
        r = pg.evaluate("""(async () => { const m = await import('./js/update.js'); const f = window.fetch;
          window.fetch = async () => ({ json: async () => ({ latest: '9.9.9', files: [{ file: 'meshspeed-9.9.9.apk' }] }) });
          const u = await m.check(true); window.fetch = f; return [u.latest, m.downloadUrl()]; })()""")
        ok('aktualizacja: poprawna odpowiedź przyjęta', r[0] == '9.9.9' and r[1].endswith('meshspeed-9.9.9.apk'), r)
        # --- bajt trasy 3 B
        r = pg.evaluate("""(async () => { const p = await import('./js/protocol.js'); const f = new Uint8Array(148); f[0] = 3; f[35] = 0x82; const a = p.parseContact(f).outPathLen; f[35] = 0xff; return [a, p.parseContact(f).outPathLen]; })()""")
        ok('trasa z kodami 3 B to nie flood (0x82 → 2 hopy), 0xFF → flood', r == [0x82, -1], r)
        # --- hasła repeatera nie w pamięci aplikacji
        pg.evaluate("window.__rptCfg = true; window.__fw119 = true; window.__cliDelay = 40")
        pg.click('#tabs [data-go=narzedzia]'); pg.click('[data-tool=repeatery]'); pg.wait_for_timeout(500)
        pg.fill('#rlSearch', 'Skrzy'); pg.click('#rlAdd [data-rp] >> nth=0'); pg.wait_for_timeout(300)
        pg.fill('#rpPass', 'admin'); pg.click('#rpLoginBtn'); pg.wait_for_timeout(2500)
        pg.click('[data-ra=set]'); pg.wait_for_selector('#scr-rptset:not([hidden])'); pg.wait_for_timeout(300); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=60000)
        pg.click('[data-rso=acc]'); pg.wait_for_timeout(300); pg.wait_for_function("!document.querySelector('.rs-when.busy')", timeout=60000)
        ok('ustawienia: hasło gościa widoczne na ekranie', '•' in pg.inner_text('[data-rse=guest]'))
        ls = pg.evaluate("localStorage.getItem('ms.rptSet') || ''")
        ok('…ale nie zapisane w pamięci aplikacji', 'gosc' not in ls and '"guest"' not in ls and '"rop"' not in ls, ls[:120])
        pg.evaluate("document.getElementById('updBanner').hidden = true")
        pg.click('#scr-rptset [data-go=back]'); pg.wait_for_timeout(300)
        # --- telemetria ustawia stałą trasę w radiu (klucz w poleceniu zaczyna się od 4. bajtu)
        r = pg.evaluate("""(async () => { const rp = await import('./js/repeater.js'), rd = await import('./js/radio.js');
          const pk = [...rd.R.contacts.values()].find((c) => c.name.includes('Skrzy')).pubKey;
          await rp.resetPath(pk); const before = rd.R.contacts.get(pk).raw[35];
          rp.setPathCfg(pk, { on: true, direct: false, codes: ['a3f1'] });
          try { await rp.telemetry(pk); } catch (e) { return ['err', e.message]; }
          const c = rd.R.contacts.get(pk); return [before, c.raw[35], [...c.raw.subarray(36, 38)].map((x) => x.toString(16)).join('')]; })()""")
        ok('telemetria: stała trasa wpisana do radia przed zapytaniem', r[0] == 0xff and r[1] == 0x41 and r[2] == 'a3f1', r)
        # --- błąd radia przy oddawaniu wiadomości to nie „koniec kolejki”
        pg.evaluate("window.__syncErr = 1; window.__queueChannelIdx(0, 'Ala: po bledzie radia')"); pg.wait_for_timeout(9000)
        log = pg.evaluate("localStorage.getItem('ms.btlog') || ''")
        got = pg.evaluate("(async () => { const c = await import('./js/chat.js'); const k = c.sortedConvs().find((x) => x.idx === 0).key; return (await c.getMessages(k)).some((m) => m.text.includes('po bledzie radia')); })()")
        ok('pobieranie: po błędzie radia ponowienie i wiadomość dochodzi', got and 'radio zgłosiło błąd' in log, log[-140:])
        # --- linki meshspeed://: nawigacja od razu, advert z potwierdzeniem
        adv = lambda: pg.evaluate("window.__advCount || 0")
        pg.evaluate("(async () => { const r = await import('./js/radio.js'); const o = r.radio.emit.bind(r.radio); window.__st = () => r.R; })()")
        pg.evaluate("import('./js/widgets.js').then(m => m.handleAppUrl('meshspeed://czaty'))"); pg.wait_for_timeout(400)
        ok('link czaty: otwiera ekran bez pytania', pg.is_visible('#scr-czaty') and not asked, asked)
        t0 = pg.evaluate("JSON.parse(localStorage.getItem('ms.advSentAt') || '0')")
        answer['v'] = False
        pg.evaluate("import('./js/widgets.js').then(m => m.handleAppUrl('meshspeed://advert'))"); pg.wait_for_timeout(1200)
        ok('link advert: pyta; odmowa = nic nie wysłano', len(asked) == 1 and 'advert' in asked[0].lower() and pg.evaluate("JSON.parse(localStorage.getItem('ms.advSentAt') || '0')") == t0, asked)
        answer['v'] = True
        pg.evaluate("import('./js/widgets.js').then(m => m.handleAppUrl('meshspeed://advert'))"); pg.wait_for_timeout(1500)
        ok('link advert: po zgodzie wysłany', len(asked) == 2 and pg.evaluate("JSON.parse(localStorage.getItem('ms.advSentAt') || '0')") != t0)
        n = len(asked)
        pg.evaluate("import('./js/widgets.js').then(m => { m.handleAppUrl('meshspeed://setup?d=abc'); m.handleAppUrl('meshspeed://cokolwiek'); m.handleAppUrl('https://example.com/advert'); })"); pg.wait_for_timeout(400)
        ok('nieznane linki ignorowane', len(asked) == n)
        print('BŁĘDY JS:', err)
        if bad or err: print('ZLE razem:', bad)
finally: srv.kill()
