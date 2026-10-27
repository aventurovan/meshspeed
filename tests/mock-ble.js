/* Atrapa radia MeshCore do testów w przeglądarce (Playwright). Ramki budowane wg MyMesh.cpp. */
(function () {
  const enc = new TextEncoder();
  const le32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const le16 = (v) => [v & 255, (v >> 8) & 255];
  const pad = (s, n) => { const b = new Uint8Array(n); b.set(enc.encode(s).subarray(0, n)); return [...b]; };
  const key = (seed) => Array.from({ length: 32 }, (_, i) => (seed * 31 + i * 7) & 255);
  const SELF = key(1); SELF[0] = 0xc3; SELF[1] = 0x7f;
  const contacts = [];
  for (let i = 0; i < 198; i++) { const k = key(i + 10); contacts.push({ k, type: i % 5 === 0 ? 2 : 1, name: (i % 5 === 0 ? 'RPT ' : 'Node ') + i }); }
  contacts[0].k[0] = 0x7c; contacts[0].k[1] = 0x02; contacts[0].name = 'Repeater Skrzyczne';
  let emit = null, drop = null, timers = [];
  const now = () => Math.floor(Date.now() / 1000);
  function contactFrame(code, c) {
    return [code, ...c.k, c.type, 0, 0xff, ...new Array(64).fill(0), ...pad(c.name, 32), ...le32(now() - 600), ...le32(49865100), ...le32(18995800), ...le32(now())];
  }
  function advertPacket(c, hops, path) {
    const hdr = (4 << 2) | 1; // advert, flood
    const app = [0x10 | 0x80 | c.type, ...le32(49912345), ...le32(19054321), ...enc.encode(c.name)];
    return [hdr, (1 << 6) | hops, ...path.flat(), ...c.k, ...le32(now()), ...new Array(64).fill(7), ...app];
  }
  function reply(b) {
    const out = (a) => setTimeout(() => emit && emit(Uint8Array.from(a)), 15);
    switch (b[0]) {
      case 22: out([13, 10, 250, 40, ...le32(123456), ...pad('14 Aug 2026', 12), ...pad('Seeed Wio Tracker L1', 40), ...pad('v1.17.1', 20), 0, 1]); break;
      case 1: out([5, 1, 22, 22, ...SELF, ...le32(49865200), ...le32(18995900), 0, 0, 0, 1, ...le32(869618), ...le32(62500), 6, 8, ...enc.encode('Pawlo_Bielsko')]); break;
      case 6: out([0]); break;
      case 20: out([12, ...le16(3905), ...le32(336), ...le32(2048)]); break;
      case 56: if (b[1] === 0) out([24, 0, ...le16(3905), ...le32(55680), 0, 0, 0]); else if (b[1] === 1) out([24, 1, ...le16(-119 & 0xffff), -104 & 255, 14, ...le32(120), ...le32(900)]); else out([1, 6]); break;
      case 40: out([21, ...enc.encode('gps:1,gps_interval:0')]); break;
      case 4: out([2, ...le32(contacts.length)]); contacts.forEach((c, i) => setTimeout(() => emit && emit(Uint8Array.from(contactFrame(3, c))), 20 + i)); setTimeout(() => emit && emit(Uint8Array.from([4, ...le32(now())])), 40 + contacts.length); break;
      case 7: out([0]); window.__adverts = (window.__adverts || 0) + 1; break;
      default: out([1, 1]);
    }
  }
  window.__MS_MOCK_BLE = {
    scan(cb) { setTimeout(() => cb({ id: 'AA:BB:CC:01', name: 'MeshCore-Pawlo_Bielsko', rssi: -58 }), 200); setTimeout(() => cb({ id: 'AA:BB:CC:02', name: 'MeshCore-Tracker2', rssi: -81 }), 400); },
    async connect(dev, onFrame, onDrop) {
      emit = onFrame; drop = onDrop;
      timers.push(setTimeout(() => emit && emit(Uint8Array.from([0x88, 35, -61 & 255, ...advertPacket(contacts[0], 0, [])])), 1500));
      timers.push(setTimeout(() => emit && emit(Uint8Array.from([0x88, 10, -90 & 255, (5 << 2) | 1, (1 << 6) | 2, 0xa3, 0xf1, 0xe4, 0x0d, 1, 2, 3, 4, 5])), 1800));
    },
    write(b) { reply(b); return Promise.resolve(); },
    disconnect() { timers.forEach(clearTimeout); timers = []; emit = null; },
    kill() { const d = drop; this.disconnect(); d && d(); },
  };
})();
