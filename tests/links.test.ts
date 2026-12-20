import test from "node:test";
import assert from "node:assert";
import { NUS_SERVICE, NUS_RX, NUS_TX, SERIAL_DEFAULTS, BLE_CHUNK } from "../src/lib/links.ts";

test("console service identifiers: we write to RX and listen on TX", () => {
  assert.equal(NUS_SERVICE, "6e400001-b5a3-f393-e0a9-e50e24dcca9e");
  assert.equal(NUS_RX, "6e400002-b5a3-f393-e0a9-e50e24dcca9e");
  assert.equal(NUS_TX, "6e400003-b5a3-f393-e0a9-e50e24dcca9e");
});
test("serial defaults are 115200, 8 data bits, no parity, 1 stop bit", () => {
  assert.deepEqual(SERIAL_DEFAULTS, { baudRate: 115200, dataBits: 8, parity: "none", stopBits: 1 });
});
test("Bluetooth writes are cut at 20 bytes", () => { assert.equal(BLE_CHUNK, 20); });
