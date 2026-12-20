"use strict";
/* Two ways to reach a device, one interface. The page only sees:
 *   link.name                      shown in the header
 *   await link.open()              connect (also used to reconnect the same device)
 *   await link.write(Uint8Array)   send
 *   await link.close()             disconnect on purpose
 *   link.onData(bytes)             bytes from the device
 *   link.onClose()                 the link dropped by itself (not after close())
 *   link.onInfo(info)              Bluetooth only: { manufacturer, model, firmware, battery }
 */

const NUS_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";   // Nordic UART Service
const NUS_RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";        // we write here
const NUS_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";        // the device notifies here
const DEVICE_INFO_SERVICE = 0x180a, MANUFACTURER_NAME = 0x2a29, MODEL_NUMBER = 0x2a24, FIRMWARE_REVISION = 0x2a26;
const BATTERY_SERVICE = 0x180f, BATTERY_LEVEL = 0x2a19;
const BLE_CHUNK = 20;                                           // safe on every link; Chrome does not report the negotiated size

class BleLink {
  constructor(device) {
    this.device = device; this.name = device.name || "Bluetooth device";
    this.closing = false; this.info = {}; this.queue = Promise.resolve();
    this.onData = this.onClose = this.onInfo = () => {};
    device.addEventListener("gattserverdisconnected", () => { if (!this.closing) this.onClose(); });
  }
  static async pick() {
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true, optionalServices: [NUS_SERVICE, DEVICE_INFO_SERVICE, BATTERY_SERVICE] });
    return new BleLink(device);
  }
  async open() {
    this.closing = false; this.info = {};
    const server = await this.device.gatt.connect();
    try {
      const nus = await server.getPrimaryService(NUS_SERVICE);
      this.rx = await nus.getCharacteristic(NUS_RX);
      this.tx = await nus.getCharacteristic(NUS_TX);
      this.tx.addEventListener("characteristicvaluechanged", e => {
        const v = e.target.value; this.onData(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
      });
      await this.tx.startNotifications();
    } catch (e) { try { this.device.gatt.disconnect(); } catch (_) {} throw e; }
    this.readInfo(server).catch(() => {});                       // optional services: never block the console
  }
  async readInfo(server) {
    const text = new TextDecoder();
    try {
      const dis = await server.getPrimaryService(DEVICE_INFO_SERVICE);
      for (const [key, uuid] of [["manufacturer", MANUFACTURER_NAME], ["model", MODEL_NUMBER], ["firmware", FIRMWARE_REVISION]]) {
        try { this.info[key] = text.decode(await (await dis.getCharacteristic(uuid)).readValue()).replace(/\0+$/, ""); } catch (_) {}
      }
    } catch (_) {}
    try {
      const bas = await server.getPrimaryService(BATTERY_SERVICE);
      const ch = await bas.getCharacteristic(BATTERY_LEVEL);
      this.info.battery = (await ch.readValue()).getUint8(0);
      ch.addEventListener("characteristicvaluechanged", e => { this.info.battery = e.target.value.getUint8(0); this.onInfo({ ...this.info }); });
      try { await ch.startNotifications(); } catch (_) {}
    } catch (_) {}
    this.onInfo({ ...this.info });
  }
  write(bytes) {                                                // one write at a time, in order
    const run = async () => {
      for (let i = 0; i < bytes.length; i += BLE_CHUNK) {
        const part = bytes.slice(i, i + BLE_CHUNK);
        if (this.rx.writeValueWithoutResponse) await this.rx.writeValueWithoutResponse(part);
        else await this.rx.writeValue(part);
      }
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }
  async close() { this.closing = true; if (this.device.gatt.connected) this.device.gatt.disconnect(); }
}

/** options: { baudRate, dataBits, parity, stopBits }. The defaults are what an nRF console uses. */
const SERIAL_DEFAULTS = { baudRate: 115200, dataBits: 8, parity: "none", stopBits: 1 };

class SerialLink {
  constructor(port, options) {
    this.port = port; this.options = { ...SERIAL_DEFAULTS, ...options };
    this.name = "USB serial " + this.options.baudRate + " " + this.options.dataBits + (this.options.parity[0] || "n").toUpperCase() + this.options.stopBits;
    this.closing = false; this.onData = this.onClose = this.onInfo = () => {};
    navigator.serial.addEventListener("disconnect", e => { if (e.target === this.port && !this.closing) this.onClose(); });
  }
  static async pick(options) { return new SerialLink(await navigator.serial.requestPort(), options); }
  async open() {
    this.closing = false;
    await this.port.open({ ...this.options, bufferSize: 65536, flowControl: "none" });
    this.writer = this.port.writable.getWriter();
    this.reader = this.port.readable.getReader();
    this.pump();
  }
  async pump() {
    try {
      for (;;) { const { value, done } = await this.reader.read(); if (done) break; if (value && value.length) this.onData(value); }
    } catch (_) { /* unplugged or cancelled */ }
    if (!this.closing) { this.closing = true; await this.release(); this.onClose(); }
  }
  write(bytes) { return this.writer.write(bytes); }
  async release() {
    try { this.reader.releaseLock(); } catch (_) {}
    try { this.writer.releaseLock(); } catch (_) {}
    try { await this.port.close(); } catch (_) {}
  }
  async close() {
    this.closing = true;
    try { await this.reader.cancel(); } catch (_) {}
    await this.release();
  }
}

if (typeof module !== "undefined") module.exports = { NUS_SERVICE, NUS_RX, NUS_TX, SERIAL_DEFAULTS, BLE_CHUNK };
