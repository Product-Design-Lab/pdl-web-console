/* A simulated Bluetooth device for the README pictures. It replaces navigator.bluetooth before the page loads, so the
 * real console runs unchanged. Nothing here talks to hardware. */
(() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const NUS = "6e400001-b5a3-f393-e0a9-e50e24dcca9e", RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e", TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
  class Ch extends EventTarget {
    constructor(bytes) { super(); this.bytes = bytes; this.value = null; }
    async readValue() { return new DataView(new Uint8Array(this.bytes).buffer); }
    async startNotifications() {}
    async writeValueWithoutResponse(b) { onInput(dec.decode(b)); }
    async writeValue(b) { onInput(dec.decode(b)); }
  }
  const text = s => new Ch([...enc.encode(s)]);
  const rx = new Ch([]), tx = new Ch([]);
  const PROMPT = "demo> ";
  const send = s => { const b = enc.encode(s); tx.value = new DataView(b.buffer); tx.dispatchEvent(new Event("characteristicvaluechanged")); };
  const COMMANDS = {
    help: "Commands:\r\n  help      this list\r\n  version   firmware and build\r\n  battery   charge level\r\n  uptime    time since power-on",
    version: "demo-shell 1.2 (simulated device)",
    battery: "Battery: 87 %",
    uptime: "up 00:12:41",
  };
  let line = "";
  function onInput(s) {
    for (const ch of s) {
      if (ch === "\r" || ch === "\n") {
        const out = COMMANDS[line.trim()] ?? (line.trim() ? "Unknown command: " + line.trim() : null);
        send("\r\n" + (out ? out + "\r\n" : "") + PROMPT); line = "";
      } else if (ch === "\x7f") { if (line) { line = line.slice(0, -1); send("\b \b"); } }
      else { line += ch; send(ch); }
    }
  }

  /* firmware update: the standard SMP service, enough of it to take an image, restart and confirm (CBOR is hand-rolled here: this file runs before the page) */
  const SMP = "8d53dc1d-1db7-4cd3-868b-8a527460aa84", SMP_CH = "da2e7828-fbce-4e01-ae9e-261174997c48";
  const cbor = {
    enc(v) { const o = []; const head = (m, n) => { m <<= 5; if (n < 24) o.push(m | n); else if (n < 256) o.push(m | 24, n); else if (n < 65536) o.push(m | 25, n >> 8, n & 255); else o.push(m | 26, n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255); };
      const put = x => { if (typeof x === "boolean") o.push(x ? 245 : 244); else if (typeof x === "number") head(0, x); else if (typeof x === "string") { const b = enc.encode(x); head(3, b.length); o.push(...b); }
        else if (x instanceof Uint8Array) { head(2, x.length); o.push(...x); } else if (Array.isArray(x)) { head(4, x.length); x.forEach(put); } else { const k = Object.keys(x); head(5, k.length); k.forEach(a => { put(a); put(x[a]); }); } };
      put(v); return Uint8Array.from(o); },
    dec(b) { let p = 0; const get = () => { const t = b[p++], m = t >> 5, i = t & 31; if (m === 7) return i === 21 ? true : i === 20 ? false : null;
        let n = i; if (i === 24) n = b[p++]; else if (i === 25) { n = b[p] * 256 + b[p + 1]; p += 2; } else if (i === 26) { n = ((b[p] * 256 + b[p + 1]) * 256 + b[p + 2]) * 256 + b[p + 3]; p += 4; }
        if (m === 0) return n; if (m === 2) { const r = b.slice(p, p + n); p += n; return r; } if (m === 3) { const r = dec.decode(b.slice(p, p + n)); p += n; return r; }
        if (m === 4) return Array.from({ length: n }, get); if (m === 5) { const r = {}; for (let k = 0; k < n; k++) { const key = get(); r[key] = get(); } return r; } };
      return get(); },
  };
  const smpState = { slots: [{ slot: 0, image: 0, version: "1.2.0", hash: new Uint8Array(32).fill(1), active: true, confirmed: true, pending: false, permanent: false, bootable: true }], got: 0, total: 0 };
  const smp = new Ch([]);
  smp.writeValueWithoutResponse = async raw => {
    const b = new Uint8Array(raw.buffer ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength) : raw), group = (b[4] << 8) | b[5], id = b[7], seq = b[6], body = cbor.dec(b.slice(8));
    const reply = rb => setTimeout(() => { const d = cbor.enc(rb), f = new Uint8Array(8 + d.length); f.set([b[0] + 1, 0, d.length >> 8, d.length & 255, b[4], b[5], seq, id]); f.set(d, 8); smp.value = new DataView(f.buffer); smp.dispatchEvent(new Event("characteristicvaluechanged")); }, window.__smpDelay ?? 15);
    const st = smpState;
    if (group === 1 && id === 1) {
      if (body.len !== undefined) { st.total = body.len; st.got = 0; }
      if (body.off === st.got) { st.got += body.data.length; if (st.got === st.total) st.slots[1] = { slot: 1, image: 0, version: "1.3.0", hash: new Uint8Array(32).fill(2), active: false, confirmed: false, pending: false, permanent: false, bootable: true }; }
      reply({ rc: 0, off: st.got });
    } else if (group === 1 && id === 0 && b[0] === 0) reply({ images: st.slots });
    else if (group === 1 && id === 0) { if (body.confirm) st.slots.forEach(x => { if (x.active) x.confirmed = true; }); else st.slots[1].pending = true; reply({ images: st.slots }); }
    else if (group === 0 && id === 5) { reply({ rc: 0 }); setTimeout(() => { const d = window.__device; const [a, c] = st.slots; if (c) { a.active = false; c.active = true; c.pending = false; st.slots = [c, a]; } d.gatt.disconnect(); }, 400); }
  };
  const services = {
    [NUS]: { [RX]: rx, [TX]: tx },
    [0x180a]: { [0x2a29]: text("Demo Co"), [0x2a24]: text("D-1"), [0x2a26]: text("1.2") },
    [0x180f]: { [0x2a19]: new Ch([87]) },
    [SMP]: { [SMP_CH]: smp },
  };
  const device = (name, id) => {
    const d = new EventTarget(); d.name = name; d.id = id;
    d.gatt = {
      connected: false,
      async connect() {
        await new Promise(r => setTimeout(r, window.__connectDelay ?? 400));
        this.connected = true;
        setTimeout(() => send("Demo shell. Type help.\r\n" + PROMPT), 300);
        return { getPrimaryService: async u => { if (!services[u]) throw new Error("not found"); return { getCharacteristic: async c => services[u][c] }; } };
      },
      disconnect() { if (this.connected) { this.connected = false; d.dispatchEvent(new Event("gattserverdisconnected")); } },
    };
    return d;
  };
  const main = device("Demo device", "demo-1"); window.__device = main;
  if (!navigator.serial) Object.defineProperty(navigator, "serial", { value: { getPorts: async () => [], requestPort: async () => { throw new DOMException("No port selected.", "NotFoundError"); } } });
  Object.defineProperty(navigator, "bluetooth", { value: { requestDevice: async () => main, getDevices: async () => [] } });
})();
