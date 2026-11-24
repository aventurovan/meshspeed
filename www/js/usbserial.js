/* MeshSpeed — port szeregowy USB na Androidzie w kształcie Web Serial (open / readable / writable / setSignals / close),
 * żeby ten sam kod co we flasherze na stronie (nrf-dfu.js, esptool-js) działał w aplikacji.
 * Natywnie: wtyczka MeshUsb (plugins/meshspeed-usb, usb-serial-for-android). Testy: atrapa window.__MS_MOCK_USB
 * o tym samym kształcie co wtyczka: list(), open(), write(), setSignals(), setBaud(), close(), addListener(). */
const C = window.Capacitor;
const NATIVE = !!(C && C.isNativePlatform && C.isNativePlatform());
const Plugin = NATIVE && C.getPlatform() === 'android' && C.registerPlugin ? C.registerPlugin('MeshUsb') : null;
const impl = () => window.__MS_MOCK_USB || Plugin;
export const usbAvailable = () => !!impl();

const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (b) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

export async function usbList() { const p = impl(); if (!p) return []; const r = await p.list(); return (r && r.devices) || []; }

export class UsbPort {
  constructor(dev) { this.dev = dev; this.opened = false; this.readable_ = null; this.writable_ = null; this.ctrl = null; this.subs = []; }
  getInfo() { return { usbVendorId: this.dev.vid, usbProductId: this.dev.pid }; }
  get readable() {
    if (!this.readable_ && this.opened) {
      this.readable_ = new ReadableStream({ start: (c) => { this.ctrl = c; }, cancel: () => { this.ctrl = null; this.readable_ = null; } }, { highWaterMark: 64 });
    }
    return this.readable_;
  }
  get writable() {
    if (!this.writable_ && this.opened) {
      this.writable_ = new WritableStream({
        write: async (chunk) => { const u8 = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk); for (let i = 0; i < u8.length; i += 4096) await impl().write({ data: toB64(u8.subarray(i, i + 4096)) }); },
        close: () => { this.writable_ = null; }, abort: () => { this.writable_ = null; },
      });
    }
    return this.writable_;
  }
  async open({ baudRate = 115200 } = {}) {
    const p = impl(); if (!p) throw new Error('USB niedostępne w tej wersji aplikacji');
    if (this.opened) throw new Error('port jest już otwarty');
    for (const s of this.subs.splice(0)) { try { await s.remove(); } catch { /* */ } }
    this.subs.push(await p.addListener('data', (ev) => { if (this.ctrl && ev && ev.data) { try { this.ctrl.enqueue(fromB64(ev.data)); } catch { /* strumień zamknięty */ } } }));
    this.subs.push(await p.addListener('closed', () => { this.opened = false; try { if (this.ctrl) this.ctrl.close(); } catch { /* */ } this.ctrl = null; this.readable_ = null; this.writable_ = null; }));
    await p.open({ id: this.dev.id, baud: baudRate });
    this.opened = true;
  }
  async setSignals({ dataTerminalReady, requestToSend } = {}) {
    const o = {}; if (dataTerminalReady !== undefined) o.dtr = !!dataTerminalReady; if (requestToSend !== undefined) o.rts = !!requestToSend;
    await impl().setSignals(o);
  }
  async close() {
    this.opened = false;
    try { if (this.ctrl) this.ctrl.close(); } catch { /* */ }
    this.ctrl = null; this.readable_ = null; this.writable_ = null;
    for (const s of this.subs.splice(0)) { try { await s.remove(); } catch { /* */ } }
    try { await impl().close(); } catch { /* */ }
  }
}

/* czeka na urządzenie spełniające warunek (np. bootloader po restarcie w tryb DFU) */
export async function usbWait(pred, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const d = (await usbList()).find(pred);
    if (d) return d;
    if (Date.now() > end) return null;
    await new Promise((r) => setTimeout(r, 500));
  }
}
