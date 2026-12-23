/* Two ways to reach a device, one interface. The page only sees:
 *   link.name                      shown in the header
 *   await link.open()              connect (also used to reconnect the same device)
 *   await link.write(Uint8Array)   send
 *   await link.close()             disconnect on purpose
 *   link.onData(bytes)             bytes from the device
 *   link.onClose()                 the link dropped by itself (not after close())
 *   link.onInfo(info)              Bluetooth only: { manufacturer, model, serial, firmware, battery }
 */

import { NOTIFY_STEP, PAIRING_SECONDS } from "./help.ts";
import { consoleChannels, NoConsoleError } from "./service.ts";
import { SMP_SERVICE, SMP_CHARACTERISTIC, sameBytes, type SmpPort } from "./smp.ts";
import { LEGACY_DFU_SERVICE, LEGACY_DFU_CONTROL, LEGACY_DFU_PACKET, type LegacyPort } from "./legacydfu.ts";

const NUS_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";   // serial-over-Bluetooth console service
const NUS_RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";        // we write here
const NUS_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";        // the device notifies here
const DEVICE_INFO_SERVICE = 0x180a, MANUFACTURER_NAME = 0x2a29, MODEL_NUMBER = 0x2a24, SERIAL_NUMBER = 0x2a25, FIRMWARE_REVISION = 0x2a26;
const BATTERY_SERVICE = 0x180f, BATTERY_LEVEL = 0x2a19;
const BLE_CHUNK = 20;                                           // safe on every link; Chrome does not report the negotiated size

export interface DeviceInfo { manufacturer?: string; model?: string; serial?: string; firmware?: string; battery?: number }
export interface Link {
  name: string;
  onData: (bytes: Uint8Array) => void;
  onClose: () => void;
  onInfo: (info: DeviceInfo) => void;
  /** Plain-words progress while connecting, one line per step, so a slow step can be named. */
  onLog: (text: string) => void;
  /** Bluetooth only: signal strength in dBm when the browser reports one (it often cannot while a link is open). */
  onSignal?: (rssi: number) => void;
  /** Bluetooth only: the device offers firmware update (set once connected). */
  canUpdate?: boolean;
  /** Bluetooth only: the firmware-update channel (subscribed when an update starts). */
  smpPort?(): Promise<SmpPort>;
  /** Bluetooth only: the device is in its bootloader's update mode (legacy DFU service, no console). */
  updateMode?: boolean;
  /** Bluetooth only, in update mode: the bootloader's update channels (subscribed when an update starts). */
  legacyPort?(): Promise<LegacyPort>;
  open(): Promise<void>;
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}
export interface SerialOptions { baudRate: number; dataBits: 7 | 8; parity: "none" | "even" | "odd"; stopBits: 1 | 2 }

class BleLink implements Link {
  name: string; device: BluetoothDevice; closing = false; info: DeviceInfo = {}; queue: Promise<void> = Promise.resolve();
  rx!: BluetoothRemoteGATTCharacteristic; tx!: BluetoothRemoteGATTCharacteristic;
  onData: (bytes: Uint8Array) => void = () => {}; onClose: () => void = () => {}; onInfo: (info: DeviceInfo) => void = () => {}; onLog: (text: string) => void = () => {};
  onSignal: (rssi: number) => void = () => {};
  /** True when the device offers the standard firmware-update service (found while connecting). */
  canUpdate = false; smpChar?: BluetoothRemoteGATTCharacteristic; smpHandler?: (e: Event) => void;
  /* every update-channel object this link has had: after the device restarts, Chrome hands out a new one but may keep
     delivering replies to the old one, so the handler listens on all of them */
  smpChars: BluetoothRemoteGATTCharacteristic[] = []; smpLast: { bytes: Uint8Array; at: number } | null = null;
  adAbort?: AbortController;
  /** The services that may carry the console, in the order they are tried. The page adds those a website or the person names. */
  static services: string[] = [NUS_SERVICE];
  /** The one this device's console was found in. */
  service: string | null = null;
  updateMode = false; dfuControl?: BluetoothRemoteGATTCharacteristic; dfuPacket?: BluetoothRemoteGATTCharacteristic; dfuHandler?: (e: Event) => void;
  constructor(device: BluetoothDevice) {
    this.device = device; this.name = device.name || "Bluetooth device";
    device.addEventListener("gattserverdisconnected", () => { if (!this.closing) this.onClose(); });
  }
  /** Scan: the browser shows its own list of nearby devices. A page cannot ask for "only devices with a name", so the
   *  request lists every printable first character as a name prefix: a device with no name matches none and is left out. */
  static async pick(): Promise<BleLink> {
    const filters = Array.from({ length: 95 }, (_, k) => ({ namePrefix: String.fromCharCode(32 + k) }));
    const device = await navigator.bluetooth!.requestDevice({ filters, optionalServices: [...BleLink.services, DEVICE_INFO_SERVICE, BATTERY_SERVICE, SMP_SERVICE, LEGACY_DFU_SERVICE] });
    return new BleLink(device);
  }
  get id(): string { return this.device.id; }
  /** Scan, but narrowed to one name: the browser's list then shows just that device (when it is nearby). */
  static async pickNamed(name: string): Promise<BleLink> {
    const device = await navigator.bluetooth!.requestDevice({ filters: [{ name }], optionalServices: [...BleLink.services, DEVICE_INFO_SERVICE, BATTERY_SERVICE, SMP_SERVICE, LEGACY_DFU_SERVICE] });
    return new BleLink(device);
  }
  /** Devices this page was already given permission for: they connect without the browser's list. Empty when the browser cannot say. */
  static async known(): Promise<BleLink[]> {
    try {
      if (!navigator.bluetooth?.getDevices) return [];
      return (await navigator.bluetooth.getDevices()).filter(d => d.name).map(d => new BleLink(d));
    } catch (_) { return []; }
  }
  /** Take this device off the list of devices the page may use again. */
  async forget(): Promise<void> {
    try { await (this.device as BluetoothDevice & { forget?: () => Promise<void> }).forget?.(); } catch (_) {}
  }
  async open(): Promise<void> {
    this.closing = false; this.info = {};
    this.onLog("Opening a Bluetooth link to " + this.name + "…");
    const server = await this.device.gatt!.connect();
    this.onLog("Link is up. Looking for the console service…");
    this.updateMode = false;
    this.service = null;
    const denied: string[] = [], unusable: string[] = [];
    for (const uuid of BleLink.services) {
      try {
        const service = await server.getPrimaryService(uuid);
        this.onLog("Found the console service. Getting its send and receive channels…");
        const channels = uuid === NUS_SERVICE ? { rx: await service.getCharacteristic(NUS_RX), tx: await service.getCharacteristic(NUS_TX) } : consoleChannels(await service.getCharacteristics());
        if (channels) { this.rx = channels.rx; this.tx = channels.tx; this.service = uuid; break; }
        unusable.push(uuid);
      } catch (e) {
        const name = (e as DOMException)?.name;
        if (name === "SecurityError") denied.push(uuid);   // not named when the device was chosen
        else if (name !== "NotFoundError") { try { this.device.gatt!.disconnect(); } catch (_) {} throw e; }
      }
    }
    if (!this.service) {   // no console: a device in its bootloader's update mode offers only the update service
      const dfu = await server.getPrimaryService(LEGACY_DFU_SERVICE).catch(() => null);
      if (!dfu) { try { this.device.gatt!.disconnect(); } catch (_) {} throw new NoConsoleError(denied, unusable); }
      try { this.dfuControl = await dfu.getCharacteristic(LEGACY_DFU_CONTROL); this.dfuPacket = await dfu.getCharacteristic(LEGACY_DFU_PACKET); }
      catch (e2) { try { this.device.gatt!.disconnect(); } catch (_) {} throw e2; }
      this.updateMode = true; this.canUpdate = true;
      this.onLog("No console: the device is in its firmware update mode.");
      this.readInfo(server).catch(() => {});
      return;
    }
    try {
      this.tx.addEventListener("characteristicvaluechanged", e => {
        const v = (e.target as BluetoothRemoteGATTCharacteristic).value!; this.onData(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
      });
      this.onLog(NOTIFY_STEP + " so the device can send text (a device that needs pairing waits here)…");
      // A device that needs pairing makes this wait for the person to answer; never leave them waiting longer than that.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tooLong = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("No answer within " + PAIRING_SECONDS + " seconds")), PAIRING_SECONDS * 1000); });
      try { await Promise.race([this.tx.startNotifications(), tooLong]); } finally { clearTimeout(timer); }
      this.onLog("Console is ready.");
    } catch (e) { try { this.device.gatt!.disconnect(); } catch (_) {} throw e; }
    try { this.smpChar = await (await server.getPrimaryService(SMP_SERVICE)).getCharacteristic(SMP_CHARACTERISTIC); if (!this.smpChars.includes(this.smpChar)) this.smpChars.push(this.smpChar); this.canUpdate = true; } catch (_) { this.canUpdate = false; }   // optional: only a device that can update itself has it
    this.readInfo(server).catch(() => {});                       // optional services: never block the console
    this.watchSignal().catch(() => {});
  }
  /** In update mode: the bootloader's control point (notifications subscribed here) and packet channel. */
  async legacyPort(): Promise<LegacyPort> {
    const control = this.dfuControl, packet = this.dfuPacket;
    if (!control || !packet) throw new Error("This device cannot be updated from here.");
    const port: LegacyPort = {
      onNotify: () => {},
      control: bytes => control.writeValueWithResponse(bytes as BufferSource),
      packet: bytes => packet.writeValueWithoutResponse(bytes as BufferSource),
    };
    if (this.dfuHandler) control.removeEventListener("characteristicvaluechanged", this.dfuHandler);
    this.dfuHandler = e => { const v = (e.target as BluetoothRemoteGATTCharacteristic).value!; port.onNotify(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice()); };
    control.addEventListener("characteristicvaluechanged", this.dfuHandler);
    await control.startNotifications();
    return port;
  }
  /** The firmware-update channel: subscribed only when an update starts (a device that needs pairing asks then, not at connect). */
  async smpPort(): Promise<SmpPort> {
    const ch = this.smpChar; if (!ch) throw new Error("This device cannot be updated from here.");
    const port: SmpPort = {
      onNotify: () => {},
      write: bytes => ch.writeValueWithoutResponse(bytes as BufferSource),
    };
    for (const c of this.smpChars) if (this.smpHandler) c.removeEventListener("characteristicvaluechanged", this.smpHandler);
    this.smpHandler = e => {
      const v = (e.target as BluetoothRemoteGATTCharacteristic).value!, bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice(), now = Date.now();
      if (this.smpLast && now - this.smpLast.at < 200 && sameBytes(this.smpLast.bytes, bytes)) return;   // the same piece delivered twice (seen on Linux): a repeat would break a reply sent in pieces
      this.smpLast = { bytes, at: now }; port.onNotify(bytes);
    };
    for (const c of this.smpChars) c.addEventListener("characteristicvaluechanged", this.smpHandler);
    await ch.startNotifications();
    return port;
  }
  /** Ask the browser for advertising reports from this device; each carries a signal strength. Many devices stop advertising
   *  while connected, so this may report nothing; the page then shows "signal not available". */
  async watchSignal(): Promise<void> {
    type Adverts = BluetoothDevice & { watchAdvertisements?: (o?: { signal?: AbortSignal }) => Promise<void> };
    const d = this.device as Adverts;
    if (!d.watchAdvertisements) return;
    this.adAbort?.abort(); this.adAbort = new AbortController();
    d.addEventListener("advertisementreceived", e => { const r = (e as unknown as { rssi?: number }).rssi; if (typeof r === "number") this.onSignal(r); });
    await d.watchAdvertisements({ signal: this.adAbort.signal });
  }
  async readInfo(server: BluetoothRemoteGATTServer): Promise<void> {
    const text = new TextDecoder();
    try {
      const dis = await server.getPrimaryService(DEVICE_INFO_SERVICE);
      for (const [key, uuid] of [["manufacturer", MANUFACTURER_NAME], ["model", MODEL_NUMBER], ["serial", SERIAL_NUMBER], ["firmware", FIRMWARE_REVISION]] as const) {
        try { this.info[key] = text.decode(await (await dis.getCharacteristic(uuid)).readValue()).replace(/\0+$/, ""); } catch (_) {}
      }
    } catch (_) {}
    try {
      const bas = await server.getPrimaryService(BATTERY_SERVICE);
      const ch = await bas.getCharacteristic(BATTERY_LEVEL);
      this.info.battery = (await ch.readValue()).getUint8(0);
      ch.addEventListener("characteristicvaluechanged", e => { this.info.battery = (e.target as BluetoothRemoteGATTCharacteristic).value!.getUint8(0); this.onInfo({ ...this.info }); });
      try { await ch.startNotifications(); } catch (_) {}
    } catch (_) {}
    this.onInfo({ ...this.info });
  }
  write(bytes: Uint8Array): Promise<void> {                                                // one write at a time, in order
    if (this.updateMode) return Promise.resolve();                                        // no console to type into
    const run = async (): Promise<void> => {
      for (let i = 0; i < bytes.length; i += BLE_CHUNK) {
        const part = bytes.slice(i, i + BLE_CHUNK);
        if (this.rx.properties?.writeWithoutResponse === false) await this.rx.writeValueWithResponse(part as BufferSource);   // some services take only confirmed writes
        else await this.rx.writeValueWithoutResponse(part as BufferSource);
      }
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }
  async close(): Promise<void> { this.closing = true; this.adAbort?.abort(); this.device.gatt!.disconnect(); }   // also aborts a connection attempt that is still in progress
}

/** options: { baudRate, dataBits, parity, stopBits }. The defaults suit most embedded consoles. */
const SERIAL_DEFAULTS: SerialOptions = { baudRate: 115200, dataBits: 8, parity: "none", stopBits: 1 };

class SerialLink implements Link {
  name: string; port: SerialPort; options: SerialOptions; closing = false;
  writer!: WritableStreamDefaultWriter<Uint8Array>; reader!: ReadableStreamDefaultReader<Uint8Array>;
  onData: (bytes: Uint8Array) => void = () => {}; onClose: () => void = () => {}; onInfo: (info: DeviceInfo) => void = () => {}; onLog: (text: string) => void = () => {};
  constructor(port: SerialPort, options?: Partial<SerialOptions>) {
    this.port = port; this.options = { ...SERIAL_DEFAULTS, ...options };
    this.name = "USB serial " + this.options.baudRate + " " + this.options.dataBits + (this.options.parity[0] || "n").toUpperCase() + this.options.stopBits;
    navigator.serial.addEventListener("disconnect", e => { if (e.target === this.port && !this.closing) this.onClose(); });
  }
  static async pick(options?: Partial<SerialOptions>): Promise<SerialLink> { return new SerialLink(await navigator.serial.requestPort(), options); }
  async open(): Promise<void> {
    this.closing = false;
    this.onLog("Opening the port at " + this.options.baudRate + " baud, " + this.options.dataBits + " data bits, parity " + this.options.parity + ", " + this.options.stopBits + " stop bit" + (this.options.stopBits === 1 ? "" : "s") + "…");
    await this.port.open({ ...this.options, bufferSize: 65536, flowControl: "none" });
    this.onLog("Port is open. Starting to read…");
    this.writer = this.port.writable!.getWriter();
    this.reader = this.port.readable!.getReader();
    this.pump();
  }
  async pump(): Promise<void> {
    try {
      for (;;) { const { value, done } = await this.reader.read(); if (done) break; if (value && value.length) this.onData(value); }
    } catch (_) { /* unplugged or cancelled */ }
    if (!this.closing) { this.closing = true; await this.release(); this.onClose(); }
  }
  write(bytes: Uint8Array): Promise<void> { return this.writer.write(bytes); }
  async release(): Promise<void> {
    try { this.reader.releaseLock(); } catch (_) {}
    try { this.writer.releaseLock(); } catch (_) {}
    try { await this.port.close(); } catch (_) {}
  }
  async close(): Promise<void> {
    this.closing = true;
    try { await this.reader.cancel(); } catch (_) {}
    await this.release();
  }
}

export { NUS_SERVICE, NUS_RX, NUS_TX, SERIAL_DEFAULTS, BLE_CHUNK, BleLink, SerialLink };
