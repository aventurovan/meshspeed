/* Atrapa radia MeshCore do testów w przeglądarce (Playwright). Ramki budowane wg MyMesh.cpp. */
(function () {
  const enc = new TextEncoder();
  const le32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const le16 = (v) => [v & 255, (v >> 8) & 255];
  const pad = (s, n) => { const b = new Uint8Array(n); b.set(enc.encode(s).subarray(0, n)); return [...b]; };
  const key = (seed) => Array.from({ length: 32 }, (_, i) => (seed * 31 + i * 7) & 255);
  const SELF = key(1); SELF[0] = 0xc3; SELF[1] = 0x7f;
  const contacts = [];
  const SELF0 = SELF.slice();
  for (let i = 0; i < 198; i++) { const k = key(i + 10); contacts.push({ k, type: i % 5 === 0 ? 2 : 1, name: (i % 5 === 0 ? 'RPT ' : 'Node ') + i }); }
  contacts[0].k[0] = 0x7c; contacts[0].k[1] = 0x02; contacts[0].name = 'Repeater Skrzyczne';
  contacts[5].k[0] = 0xa3; contacts[5].k[1] = 0xf1; contacts[5].name = 'RPT Klimczok';
  contacts[15].k[0] = 0xa3; contacts[15].k[1] = 0xf1; contacts[15].name = 'RPT Daleki';
  contacts[10].k[0] = 0xe4; contacts[10].k[1] = 0x0d; contacts[10].name = 'RPT Czantoria';
  contacts[2].name = 'Wojtek'; contacts[2].type = 1;
  contacts[3].name = 'Room Ogłoszenia SF6'; contacts[3].type = 3;
  contacts[0].flags = 1; contacts[5].flags = 1;
  contacts.forEach((c, i) => { c.lat = 49.6 + (i % 13) * 0.03; c.lon = 18.7 + (i % 7) * 0.06; });
  Object.assign(contacts[0], { lat: 49.68, lon: 19.03 }); Object.assign(contacts[5], { lat: 49.78, lon: 19.08 });
  Object.assign(contacts[15], { lat: 50.4, lon: 20.2 }); Object.assign(contacts[10], { lat: 49.68, lon: 18.80 }); Object.assign(contacts[2], { lat: 49.62, lon: 18.70 });
  let emit = null, drop = null, timers = [], devId = null, trkAcked = 4;
  const CHS = { 0: ['Public', '8b3387e9c5cdea6ac9e5edbaa115cd72'], 1: ['#test', '11223344556677889900aabbccddeeff'], 2: ['#test', '11223344556677889900aabbccddeeff'] };
  // test: radio po aktualizacji firmware — część kontaktów i kanałów znika, opcjonalnie nowa tożsamość
  window.__otaWipe = (o = {}) => { contacts.splice(o.keep ?? 190); for (const k of o.chs || [1, 2]) delete CHS[k]; if (o.name) ST.name = o.name; if (o.sf) ST.sf = o.sf; if (o.newKey) SELF[5] ^= 0xff; };
  window.__addChannelRaw = (i, n, s) => { CHS[i] = [n, s]; };
  window.__setChannels = (o) => { for (const k of Object.keys(CHS)) delete CHS[k]; Object.assign(CHS, o); };
  const ST = { name: 'Pawlo_Bielsko', freq: 869618, bw: 62500, sf: 6, cr: 8, tx: 22, pb: 1 };
  const H = { pub: 17, test: 75 };
  const rx = (code, snr, rssi, pkt) => emit && emit(Uint8Array.from([code, snr & 255, rssi & 255, ...pkt]));
  const queue = []; let air = 0;
  // test: n wiadomości na kanale 0 (Public) czekających w radiu
  window.__queueChannelIdx = (idx, text, ago = 0) => { queue.push([17, 18, 0, 0, idx, 2, 0, ...le32(Math.floor(Date.now() / 1000) - ago), ...new TextEncoder().encode(text)]); emit && emit(Uint8Array.from([0x83])); };
  window.__emit = (arr) => emit && emit(Uint8Array.from(arr));
  window.__queuePublic = (n, from = 'Nocny') => { for (let i = 1; i <= n; i++) queue.push([17, 18, 0, 0, 0, 2, 0, ...le32(Math.floor(Date.now() / 1000) - 3600 + i), ...new TextEncoder().encode(`${from}: wiadomość ${i}`)]); emit && emit(Uint8Array.from([0x83])); };
  const now = () => Math.floor(Date.now() / 1000);
  function contactFrame(code, c) {
    return [code, ...c.k, c.type, c.flags || 0, 0xff, ...new Array(64).fill(0), ...pad(c.name, 32), ...le32(now() - 600), ...le32(Math.round(c.lat * 1e6)), ...le32(Math.round(c.lon * 1e6)), ...le32(now())];
  }
  function advertPacket(c, hops, path) {
    const hdr = (4 << 2) | 1; // advert, flood
    const app = [0x10 | 0x80 | c.type, ...le32(49912345), ...le32(19054321), ...enc.encode(c.name)];
    return [hdr, (1 << 6) | hops, ...path.flat(), ...c.k, ...le32(now()), ...new Array(64).fill(7), ...app];
  }
  function reply(b) {
    const out = (a) => setTimeout(() => emit && emit(Uint8Array.from(a)), 15);
    if (window.__SILENT) return;
    if (b[0] === 42) { // trasa ostatniego advertu: znamy ją tylko dla węzła z __advPath
      const ap = window.__advPath; if (!ap) return out([1, 2]);
      const t = Math.floor(Date.now() / 1000) - 120; return out([22, t & 255, (t >> 8) & 255, (t >> 16) & 255, (t >> 24) & 255, 0x40 | (ap.length / 2), ...ap]);
    } // stare parowanie: połączenie jest, radio milczy
    if (b[0] === 66) { // polecenia tekstowe (firmware 1.18+): WiFi radia
      const W = (window.__WIFI = window.__WIFI || { ssid: '', pwd: '', enabled: 1, connected: false, ip: '' });
      const c = new TextDecoder().decode(b.slice(1)); let r = 'Unknown command';
      if (window.__NO_WIFI) r = 'Unknown command';
      else if (c === 'get wifi.ssid') r = '> ' + (W.ssid || '(not set)');
      else if (c === 'ver') r = 'v1.18.0 (Build: test)';
      else if (c === 'get tz.offset') r = '> ' + (window.__tz ?? 0);
      else if (c.startsWith('set tz.offset ')) { const v = parseInt(c.slice(14), 10); if (v < -12 || v > 14) r = 'Error, must be from -12 to +14'; else { window.__tz = v; r = 'OK'; } }
      else if (c === 'poweroff') { window.__off = true; (window.__cli = window.__cli || []).push(c); return; }
      else if (c === 'get wifi.pwd') r = '> ' + W.pwd;
      else if (c === 'get wifi.enabled') r = '> ' + W.enabled;
      else if (c === 'get wifi.status') r = W.connected ? '> connected' : '> disconnected';
      else if (c === 'get wifi.ip') r = W.connected ? '> ' + W.ip : '> (not connected)';
      else if (c.startsWith('set wifi.ssid ')) { W.ssid = c.slice(14); r = '> wifi.ssid is now ' + W.ssid; }
      else if (c.startsWith('set wifi.pwd ')) { W.pwd = c.slice(13); r = '> wifi.pwd updated (reboot to apply)'; }
      else if (c.startsWith('set wifi.enabled ')) { W.enabled = +c.slice(17) ? 1 : 0; r = '> wifi.enabled is now ' + W.enabled; }
      else if (c === 'set wifi.clear') { W.ssid = ''; W.pwd = ''; r = '> wifi config cleared (reboot to apply)'; }
      (window.__cli = window.__cli || []).push(c);
      return out([29, ...enc.encode(r)]);
    }
    if (devId === 'AA:BB:CC:02' || (window.__MOCK_COMBINED && b[0] >= 0xa0 && b[0] <= 0xa7)) { // atrapa trackera SF6 Mapper (protokół 4); companion+mapper gdy __MOCK_COMBINED
      const TK = key(77), recs = [5, 6, 7].filter((s) => s > trkAcked);
      const pend = recs.length;
      if (b[0] === 0xa0) { const nm = enc.encode('Pawlo_T1'), fw = enc.encode('1.5.7'); out([0xa0, 4, 0x03, ...TK, ...le32(pend), ...le32(trkAcked), ...le32(7), ...le32(120), ...le16(3950), 9, ...le32(49865000), ...le32(18995000), ...le32(4096), ...le32(1572864), 20, fw.length, ...fw, nm.length, ...nm, ...le32(now() - 86400), 3, 1]); return; }
      if (b[0] === 0xa1) { recs.forEach((s, i) => setTimeout(() => emit && emit(Uint8Array.from([0xa1, ...le32(s), ...le32(now() - 600 + s * 20), ...le32(49865000 + s * 300), ...le32(18995000 + s * 400), ...le16(420), 9, 0x32, s === 6 ? 0 : 1, ...(s === 6 ? [] : [...contacts[0].k.slice(0, 8), 30, 22, -70 & 255])])), 20 + i * 10));
        setTimeout(() => emit && emit(Uint8Array.from([0xa2, ...le16(recs.length), ...le32(7), 0])), 80); return; }
      if (b[0] === 0xa3) { trkAcked = b[1] | (b[2] << 8); out([0xa3, ...le32(trkAcked), ...le32(0)]); return; }
      if (b[0] === 0xa4) { out([0xa4, b[1], 0x03]); return; }
      if (b[0] === 0xa5) { out([0xa5, b[1]]); return; }
      if (b[0] === 33) { out([19, 0, ...le32(512)]); return; } if (b[0] === 34) { out([0]); return; } if (b[0] === 35) { out([20, ...new Array(64).fill(0xcd)]); return; }
      out([1, 1]); return;
    }
    switch (b[0]) {
      case 23: if (window.__noKeyExport) out([15]); else out([14, ...SELF0, ...SELF0]); break;
      case 24: for (let i = 0; i < 32; i++) SELF[i] = b[1 + i]; window.__keyImported = (window.__keyImported || 0) + 1; out([0]); break;
      case 19: window.__rebooted = (window.__rebooted || 0) + 1; break;
      case 22: out([13, 10, 250, 40, ...le32(123456), ...pad('14 Aug 2026', 12), ...pad('Seeed Wio Tracker L1', 40), ...pad('v1.17.1', 20), 0, ST.pb]); break;
      case 1: out([5, 1, ST.tx & 255, 22, ...SELF, ...le32(49865200), ...le32(18995900), 0, 0, 0, 1, ...le32(ST.freq), ...le32(ST.bw), ST.sf, ST.cr, ...enc.encode(ST.name)]); break;
      case 8: ST.name = new TextDecoder().decode(b.slice(1)); out([0]); break;
      case 11: { const d = new DataView(b.buffer, b.byteOffset); ST.freq = d.getUint32(1, true); ST.bw = d.getUint32(5, true); ST.sf = b[9]; ST.cr = b[10]; window.__radioSet = { ...ST }; out([0]); break; }
      case 12: ST.tx = b[1] > 127 ? b[1] - 256 : b[1]; out([0]); break;
      case 61: ST.pb = b[2]; out([0]); break;
      case 21: out([0]); break;
      case 43: out([23, ...le32(0), ...le32(1000)]); break;
      case 6: out([0]); break;
      case 20: out([12, ...le16(3905), ...le32(336), ...le32(2048)]); break;
      case 56: if (b[1] === 0) out([24, 0, ...le16(3905), ...le32(55680), 0, 0, 0]); else if (b[1] === 1) { air += 3; out([24, 1, ...le16((-119 + Math.round(Math.random() * 3)) & 0xffff), -104 & 255, 14, ...le32(120 + air), ...le32(900 + air * 2)]); } else if (b[1] === 2) out([24, 2, ...le32(18204), ...le32(9731), ...new Array(20).fill(0)]); else out([1, 6]); break;
      case 64: { const r = window.__region; if (!r) out([28]); else { const f = new Uint8Array(48); f[0] = 28; f.set(new TextEncoder().encode(r), 1); out([...f]); } break; }
      case 63: if (b.length >= 48) { const raw = b.slice(1, 32), e = raw.indexOf(0); window.__region = new TextDecoder().decode(raw.slice(0, e < 0 ? 31 : e)); window.__regionKey = [...b.slice(32, 48)].map((x) => x.toString(16).padStart(2, '0')).join(''); } else window.__region = null; out([0]); break;
      case 5: out([9, ...le32(now() + (window.__clockSkew || 0))]); break;
      case 40: out([21, ...enc.encode('gps:1,gps_interval:0')]); break;
      case 4: if (window.__errInContacts) setTimeout(() => emit && emit(Uint8Array.from([1, 2])), 25); out([2, ...le32(contacts.length)]); contacts.forEach((c, i) => setTimeout(() => emit && emit(Uint8Array.from(contactFrame(3, c))), 20 + i)); setTimeout(() => emit && emit(Uint8Array.from([4, ...le32(now())])), 40 + contacts.length); break;
      case 7: out([0]); window.__adverts = (window.__adverts || 0) + 1; break;
      case 32: { const nm = new TextDecoder().decode(b.slice(2, 34)).replace(/\0.*$/, ''), sx = [...b.slice(34, 50)].map((x) => x.toString(16).padStart(2, '0')).join('');
        if (!nm && /^0+$/.test(sx)) delete CHS[b[1]]; else CHS[b[1]] = [nm, sx]; out([0]); break; }
      case 31: {
        const c = CHS[b[1]];
        if (b[1] >= 40) out([1, 2]);
        else out([18, b[1], ...pad(c ? c[0] : '', 32), ...(c ? c[1].match(/../g).map((x) => parseInt(x, 16)) : new Array(16).fill(0))]);
        break;
      }
      case 10: { if (window.__dropSync > 0) { window.__dropSync--; break; } if (window.__syncErr > 0) { window.__syncErr--; out([1, 0]); break; } const m = queue.shift(); out(m || [10]); break; }
      case 55: { out([0]); const tag = b.slice(3, 7);
        [[contacts[0], 34, -62, 29], [contacts[5], 9, -96, 4]].forEach(([c, snr, rssi, up], i) => setTimeout(() => emit && emit(Uint8Array.from([0x8e, snr & 255, rssi & 255, 0, 0x92, up & 255, ...tag, ...c.k.slice(0, 8)])), 700 + i * 500));
        break; }
      case 36: { const tag = b.slice(1, 5), flags = b[9], hashes = [...b.slice(10)], sz = 1 << (flags & 3), n = hashes.length / sz;
        out([6, 0, ...tag, ...le32(3000)]);
        const snrs = Array.from({ length: n }, (_, i) => (30 - i * 9) & 255);
        setTimeout(() => emit && emit(Uint8Array.from([0x89, 0, hashes.length, flags, ...tag, 0, 0, 0, 0, ...hashes, ...snrs, 22])), 1200);
        break; }
      case 26: { const k = [...b.slice(1, 33)], pw = new TextDecoder().decode(b.slice(33)); out([6, 0, ...k.slice(0, 4), ...le32(4000)]);
        window.__nLogin = (window.__nLogin || 0) + 1;
        if (window.__mockNoReply) break;
        if (window.__noReplyN > 0) { window.__noReplyN--; break; }
        const roPw = window.__fw119 && window.__rptCfgState && window.__rptCfgState['ro.password'];
        const okPw = pw === 'tajne' || pw === 'admin' || (roPw && pw === roPw), perms = pw === 'admin' ? 3 : roPw && pw === roPw ? 1 : 0;
        setTimeout(() => emit && emit(Uint8Array.from([okPw ? 0x85 : 0x86, pw === 'admin' ? 1 : 0, ...k.slice(0, 6), ...(window.__fw119 && okPw ? [1, 2, 3, 4, perms, 2] : [])])), 500);
        if (pw === 'tajne') setTimeout(() => { queue.push([16, 30, 0, 0, ...k.slice(0, 6), 0xff, 2, ...le32(now()), ...contacts[2].k.slice(0, 4), ...enc.encode('Spotkanie w sobotę')]); emit && emit(Uint8Array.from([0x83])); }, 900);
        break; }
      case 3: if (window.__failSend) { window.__failSend = false; out([1, 3]); break; } out([0]); setTimeout(() => rx(0x88, 30, -70, [(5 << 2) | 1, (1 << 6) | 1, 0x7c, 0x02, H.test, 9, 9, 42, 42, 42]), 600); setTimeout(() => rx(0x88, 20, -80, [(5 << 2) | 1, (1 << 6) | 2, 0xa3, 0xf1, 0x7c, 0x02, H.test, 9, 9, 42, 42, 42]), 900); break;
      case 33: out([19, 1, 0]); break;
      case 34: out([0]); break;
      case 35: out([20, ...new Array(64).fill(0xab)]); break;
      case 27: { const k = [...b.slice(1, 33)]; out([6, 0, 1, 2, 3, 4, ...le32(3000)]); if (k[0] === 0xa3) break; // A3F1 nie odpowiada (test powtórki)
        const st = [...le16(window.__rptMv || 4120), ...le16(0), ...le16(-117 & 0xffff), ...le16(-92 & 0xffff), ...le32(18204), ...le32(9731), ...le32(4200), ...le32(1051200),
          ...le32(8000), ...le32(1731), ...le32(15000), ...le32(3204), ...le16(2), ...le16(21 & 0xffff), ...le16(5), ...le16(310), ...le32(52000), ...le32(14)];
        setTimeout(() => emit && emit(Uint8Array.from([0x87, 0, ...k.slice(0, 6), ...st])), 700); break; }
      case 39: { const k = [...b.slice(4, 36)]; out([6, 0, 5, 6, 7, 8, ...le32(3000)]);
        setTimeout(() => emit && emit(Uint8Array.from([0x8b, 0, ...k.slice(0, 6), 1, 116, 0x01, 0x9c, 2, 103, 0x00, 0xd7, 2, 104, 0x82])), 700); break; }
      case 52: { const k = [...b.slice(2, 34)]; out([6, 1, 4, 4, 4, 4, ...le32(3000)]); window.__disc = (window.__disc || 0) + 1;
        if (!window.__noPath) setTimeout(() => emit && emit(Uint8Array.from([0x8d, 0, ...k.slice(0, 6), (1 << 6) | 2, 0xa3, 0xf1, 0x7c, 0x02, (1 << 6) | 3, 0x7c, 0x02, 0x19, 0xbe, 0xa3, 0xf1])), 600); break; }
      case 50: if (b[33] === 8 || b[33] === 9) { // subskrypcja telemetrii (1.19): odpowiedź z czasem i regionem, potem odczyt wysłany przez repeater
          const tag = [7, 7, 7, b[33]]; out([6, 0, ...tag, ...le32(3000)]); window.__subReq = (window.__subReq || []).concat([Array.from(b.slice(33))]);
          if (b[33] === 9) { setTimeout(() => emit && emit(Uint8Array.from([0x8c, 0, ...tag, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2])), 400); break; }
          const ok = window.__fw119 && !window.__subNoRegion, push = [...b.slice(34, 38)];
          setTimeout(() => emit && emit(Uint8Array.from([0x8c, 0, ...tag, ...(ok ? le16(3600) : [0, 0]), 0, 0, ...(ok ? enc.encode('beskidy') : [])])), 400);
          if (ok) { const mv = window.__subMv || 352; setTimeout(() => emit && emit(Uint8Array.from([0x8c, 0, ...push, ...le32(now()), 1, 116, mv >> 8, mv & 255, 1, 103, 0x00, 0xb4])), 1500); }
          break; }
        { const tag = [9, 9, 9, (b[36] + 1) & 255]; out([6, 0, ...tag, ...le32(3000)]);
        if (!window.__nbList) window.__nbList = Array.from({ length: 20 }, (_, i) => ({ k: contacts[i * 3 % contacts.length].k, ago: 60 * (i + 1), snr: 20 - i * 2 }));
        const L = window.__nbList, off = b[36] | (b[37] << 8), total = L.length, n = Math.max(0, Math.min(14, total - off));
        const e = (x) => [...x.k.slice(0, 4), ...le32(x.ago), x.snr & 255];
        const ents = []; for (let i = 0; i < n; i++) ents.push(...e(L[off + i]));
        setTimeout(() => emit && emit(Uint8Array.from([0x8c, 0, ...tag, ...le16(total), ...le16(n), ...ents])), 500); break; }
      case 9: case 15: case 38: case 58: case 13: case 41: case 14: case 37: if (b[0] === 9) window.__f9 = Array.from(b); if (b[0] === 13) window.__n13 = (window.__n13 || 0) + 1; out([0]); window.__set = (window.__set || []).concat([b[0]]); break;
      case 59: out([25, 0x04, 0]); break;
      case 2: if (b[1] === 1) { out([6, 0, 1, 1, 1, 1, ...le32(3000)]); const cmdTxt = new TextDecoder().decode(b.slice(13)), pre = [...b.slice(7, 13)];
          const hx = (k) => k.slice(0, 32).map((x) => x.toString(16).padStart(2, '0')).join('');
          if (cmdTxt === 'discover.neighbors') setTimeout(() => { const L = window.__nbList || []; for (const i of [1, 2]) { const c = contacts[contacts.length - i]; if (!L.some((x) => x.k === c.k)) L.unshift({ k: c.k, ago: 5, snr: 22 }); } window.__nbList = L; }, 3000);
          if (cmdTxt.startsWith('neighbor.remove ')) { const pre = cmdTxt.slice(16).toLowerCase(); window.__nbList = (window.__nbList || []).filter((x) => !hx(x.k).startsWith(pre)); }
          let ans = (cmdTxt === 'discover.neighbors' ? '> OK - Discover sent' : cmdTxt.startsWith('neighbor.remove ') ? '> OK' : null) || (window.__mockCli && window.__mockCli[cmdTxt]) || rptCfg(cmdTxt) || { 'get radio': '> 869.618,62.5,6,8', ver: '> v1.17.1 (14 Aug 2026)', advert: '> OK - Advert sent', reboot: '> OK', filter: 'on; rules 0/32; chans 1/32; ratelimit advert 0h; cache 0/512; limiter 0; aborted 0', 'filter chan': '0:Public:11', 'filter key': 'keys 0/16; priv off', 'clock sync': '> OK - clock set: 19:20 - 23/11/2026 UTC', clock: (() => { const d = new Date(Date.now() + (window.__rptSkew || 0) * 1000); return `> ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} - ${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()} UTC`; })() }[cmdTxt] || (cmdTxt.startsWith('set name ') ? '> OK' : '> ??: ' + cmdTxt); window.__cliLog = (window.__cliLog || []).concat([cmdTxt]); if (cmdTxt === 'clock sync') { if ((window.__rptSkew || 0) > 0) ans = 'ERR: clock cannot go backwards'; else window.__rptSkew = 0; } if (cmdTxt === 'clkreboot') { window.__rptSkew = 1715770351 - Math.floor(Date.now() / 1000); return; }
          setTimeout(() => { queue.push([16, 30, 0, 0, ...pre, 0, 1, ...le32(now()), ...enc.encode(ans)]); if (!window.__noPush) emit && emit(Uint8Array.from([0x83])); }, (window.__cliDelayFor && window.__cliDelayFor[cmdTxt]) || window.__cliDelay || 600); break; }
      { const ack = [0xde, 0xad, 0xbe, b[2] + 1]; out([6, 0, ...ack, ...le32(5000)]); if (b[2] >= 1 && !window.__dmNoAck) setTimeout(() => emit && emit(Uint8Array.from([0x82, ...ack, ...le32(2300)])), 400); window.__dmAttempts = b[2] + 1; window.__dmSends = (window.__dmSends || 0) + 1; break; }
      default: out([1, 1]);
    }
  }
  // atrapa ustawień repeatera (CLI MeshCore v1.18)
  const RC = window.__rptCfgState = { name: 'Skrzyczne RPT', lat: '49.6849', lon: '19.0302', 'owner.info': 'SP9PAW', radio: '869.618,62.5,6,8', tx: '22', af: '1.0', repeat: 'on', 'flood.max': '64', 'loop.detect': 'minimal',
    'advert.interval': '120', 'flood.advert.interval': '12', 'flood.max.advert': '8', 'guest.password': 'gosc', 'allow.read.only': 'on', powersaving: 'off', gps: 'off',
    'pwrmgt.bootreason': 'Reset: Power on; Shutdown: None', 'pwrmgt.bootmv': '3920 mV', 'public.key': 'e40d7c02a3f19b5512c0ffee00112233445566778899aabbccddeeff00112233', cad: 'off', 'radio.rxgain': 'on', 'int.thresh': '14', rxdelay: '0.0', txdelay: '0.5', 'direct.txdelay': '0.3', 'agc.reset.interval': '0',
    regions: [{ n: 'Slask', p: '*', f: 1 }, { n: 'Beskidy', p: 'Slask', f: 1 }], home: 'Slask' };
  function rptCfg(c) {
    if (!window.__rptCfg) return null;
    let m;
    if (window.__fw119) { // MeshCore 1.19: hasło tylko do odczytu, lokalizacja w advercie, nowy status GPS, różne hasła
      if (!('ro.password' in RC)) { RC['ro.password'] = ''; RC['advert.loc'] = 'prefs'; }
      if (c === 'gps') return RC.gps === 'on' ? '> on, active, 7 sats 2m ago, periodic (300s)' : '> off, continuous';
      const pw = { admin: RC.__pass || 'admin', guest: RC['guest.password'], ro: RC['ro.password'] };
      if ((m = /^set ro\.password ?(.*)$/.exec(c))) { if (m[1] && (m[1] === pw.admin || m[1] === pw.guest)) return 'Error, must differ from admin and guest passwords'; RC['ro.password'] = m[1]; return 'OK'; }
      if ((m = /^set guest\.password (.*)$/.exec(c)) && m[1] && (m[1] === pw.admin || m[1] === pw.ro)) return 'Error, must differ from admin and ro passwords';
      if ((m = /^password (.+)$/.exec(c)) && (m[1] === pw.guest || m[1] === pw.ro)) return 'Error, must differ from guest and ro passwords';
      if ((m = /^set advert\.loc (.*)$/.exec(c))) { if (!['none', 'share', 'prefs'].includes(m[1])) return 'Error, invalid policy'; RC['advert.loc'] = m[1]; return 'OK'; }
    }
    if (c === 'get prv.key') return window.__prvExport ? '> ' + 'ab'.repeat(64) : '??: prv.key';
    if ((m = /^get (.+)$/.exec(c)) && m[1] in RC && m[1] !== 'regions') return '> ' + RC[m[1]];
    if (c === 'powersaving') return RC.powersaving;
    if (c === 'gps') return RC.gps === 'on' ? 'on, active, fix, 7 sats' : 'off';
    if ((m = /^powersaving (on|off)$/.exec(c))) { RC.powersaving = m[1]; return m[1] === 'on' ? 'on - Immediate effect' : 'off'; }
    if ((m = /^gps (on|off)$/.exec(c))) { RC.gps = m[1]; return 'ok'; }
    if (c === 'gps setloc') { RC.lat = '49.68510'; RC.lon = '19.02990'; return 'ok'; }
    if ((m = /^set radio (.+)$/.exec(c))) { RC.radio = m[1]; return 'OK - reboot to apply'; }
    if ((m = /^set (\S+) (.*)$/.exec(c))) { if (m[1] === 'tx' && +m[2] > 30) return 'Error'; if (m[1] === 'prv.key') return 'OK, reboot to apply! New pubkey: 0011'; RC[m[1]] = m[2]; return m[1] === 'repeat' ? `OK - repeat is now ${m[2].toUpperCase()}` : 'OK'; }
    if ((m = /^password (.+)$/.exec(c))) { RC.__pass = m[1]; return 'password now: ' + m[1]; }
    if (c === 'region') { const lines = ['* F']; const walk = (p, d) => RC.regions.filter((r) => r.p === p).forEach((r) => { lines.push(' '.repeat(d) + r.n + (RC.home === r.n ? '^' : '') + (r.f ? ' F' : '')); walk(r.n, d + 1); }); walk('*', 1); return lines.join('\n'); }
    if ((m = /^region put (\S+)/.exec(c))) { RC.regions.push({ n: m[1], p: '*', f: 1 }); return 'OK - (flood allowed)'; }
    if ((m = /^region remove (\S+)/.exec(c))) { RC.regions = RC.regions.filter((r) => r.n !== m[1]); return 'OK'; }
    if ((m = /^region home (\S+)/.exec(c))) { RC.home = m[1]; return ' home is now ' + m[1]; }
    if (c === 'region save') return 'OK';
    if (c === 'clear stats') return '(OK - stats reset)';
    if (c.startsWith('tempradio ')) return 'OK - temp params for ' + c.split(',').pop() + ' mins';
    return null;
  }
  window.__MS_MOCK_BLE = {
    scan(cb) { setTimeout(() => cb({ id: 'AA:BB:CC:01', name: 'MeshCore-Pawlo_Bielsko', rssi: -58 }), 200); setTimeout(() => cb({ id: 'AA:BB:CC:02', name: 'MeshCore-Tracker2', rssi: -81 }), 400); },
    async connect(dev, onFrame, onDrop) {
      if (window.__away) { window.__tries = (window.__tries || 0) + 1; throw new Error('radio poza zasięgiem'); }
      emit = onFrame; drop = onDrop; devId = dev && dev.id;
      if (devId === 'AA:BB:CC:02') return; // tracker: bez ruchu companiona
      timers.push(setTimeout(() => emit && emit(Uint8Array.from([0x88, 35, -61 & 255, ...advertPacket(contacts[0], 0, [])])), 1500));
      timers.push(setTimeout(() => emit && emit(Uint8Array.from([0x88, 10, -90 & 255, (5 << 2) | 1, (1 << 6) | 2, 0xa3, 0xf1, 0xe4, 0x0d, 1, 2, 3, 4, 5])), 1800));
      timers.push(setTimeout(() => { const k = key(500); emit && emit(Uint8Array.from(contactFrame(0x8a, { k, type: 1, name: 'Nowy Wędrowiec', lat: 49.75, lon: 19.1 }))); }, 2200));
      // wiadomość na #test: najpierw log odbioru (trasa E40D→A3F1→7C02), potem w kolejce radia, potem kopie
      timers.push(setTimeout(() => {
        rx(0x88, 18, -88, [(5 << 2) | 1, (1 << 6) | 3, 0xe4, 0x0d, 0xa3, 0xf1, 0x7c, 0x02, H.test, 1, 2, 77, 77, 77]);
        queue.push([17, 18, 0, 0, 1, 3, 0, ...le32(now() - 5), ...enc.encode('Wojtek: Test @[Pawlo_Bielsko] słyszysz?')]);
        queue.push([16, 36, 0, 0, ...contacts[1].k.slice(0, 6), 1, 0, ...le32(now() - 3), ...enc.encode('Cześć, tu Node 1')]);
        emit && emit(Uint8Array.from([0x83]));
      }, 2600));
      timers.push(setInterval(() => rx(0x88, (Math.random() * 40 - 10) | 0, -70 - ((Math.random() * 40) | 0), [((1 + ((Math.random() * 5) | 0)) << 2) | 1, (1 << 6) | 1, 0x7c, 0x02, 1, 2, 3, 4, 5, (Math.random() * 255) | 0]), 1500));
      timers.push(setTimeout(() => rx(0x88, 10, -95, [(5 << 2) | 1, (1 << 6) | 2, 0xe4, 0x0d, 0x19, 0xbe, H.test, 1, 2, 77, 77, 77]), 3200));
      timers.push(setTimeout(() => rx(0x88, 8, -97, [(5 << 2) | 1, (1 << 6) | 4, 0xe4, 0x0d, 0xa3, 0xf1, 0x7c, 0x02, 0x55, 0x55, H.test, 1, 2, 77, 77, 77]), 3600));
    },
    write(b) { (window.__cmds = window.__cmds || []).push(b[0] + ':' + Array.from(b.slice(1, 3)).map((x) => x.toString(16).padStart(2, '0')).join('')); reply(b); return Promise.resolve(); },
    disconnect() { timers.forEach((x) => { clearTimeout(x); clearInterval(x); }); timers = []; emit = null; },
    kill() { const d = drop; this.disconnect(); d && d(); },
  };
  const b64 = (u) => btoa(String.fromCharCode(...u)), unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const L = { data: [], closed: [] }; let tgen = 0, carry = [];
  window.__mockTcp = {
    addListener(ev, fn) { L[ev].push(fn); return Promise.resolve({ remove() {} }); },
    connect({ host, port }) {
      if (host !== '192.168.1.47' || port !== 5000) return new Promise((_, rej) => setTimeout(() => rej(new Error('radio nie odpowiada pod ' + host + ':' + port)), 100));
      const g = ++tgen; carry = [];
      return window.__MS_MOCK_BLE.connect({ id: 'tcp' }, (f) => {
        const all = [...carry, 0x3e, f.length & 255, f.length >> 8, ...f]; carry = [];
        const cut = all.length > 6 ? all.length - 2 : all.length; // końcówka dojdzie z następną ramką albo po chwili
        L.data.forEach((fn) => fn({ d: b64(Uint8Array.from(all.slice(0, 2))) })); L.data.forEach((fn) => fn({ d: b64(Uint8Array.from(all.slice(2, cut))) }));
        carry = all.slice(cut);
        setTimeout(() => { if (carry.length) { const c = carry; carry = []; L.data.forEach((fn) => fn({ d: b64(Uint8Array.from(c)) })); } }, 5);
      }, () => L.closed.forEach((fn) => fn({ gen: g }))).then(() => ({ gen: g }));
    },
    write({ d }) { const u = unb64(d); if (u[0] !== 0x3c || (u[1] | (u[2] << 8)) !== u.length - 3) throw new Error('zła koperta'); return window.__MS_MOCK_BLE.write(u.slice(3)); },
    disconnect() { window.__MS_MOCK_BLE.disconnect(); return Promise.resolve(); },
  };
})();
