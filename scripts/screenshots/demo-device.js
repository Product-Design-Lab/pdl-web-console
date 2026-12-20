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
  const services = {
    [NUS]: { [RX]: rx, [TX]: tx },
    [0x180a]: { [0x2a29]: text("Demo Co"), [0x2a24]: text("D-1"), [0x2a26]: text("1.2") },
    [0x180f]: { [0x2a19]: new Ch([87]) },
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
  const main = device("Demo device", "demo-1");
  if (!navigator.serial) Object.defineProperty(navigator, "serial", { value: { getPorts: async () => [], requestPort: async () => { throw new DOMException("No port selected.", "NotFoundError"); } } });
  Object.defineProperty(navigator, "bluetooth", { value: { requestDevice: async () => main, getDevices: async () => [] } });
})();
