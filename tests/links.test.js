const test = require("node:test"), assert = require("node:assert");
const { NUS_SERVICE, NUS_RX, NUS_TX, SERIAL_DEFAULTS, BLE_CHUNK } = require("../src/links.js");

test("Nordic UART identifiers: we write to RX and listen on TX", () => {
  assert.equal(NUS_SERVICE, "6e400001-b5a3-f393-e0a9-e50e24dcca9e");
  assert.equal(NUS_RX, "6e400002-b5a3-f393-e0a9-e50e24dcca9e");
  assert.equal(NUS_TX, "6e400003-b5a3-f393-e0a9-e50e24dcca9e");
});
test("serial defaults are the nRF console settings", () => {
  assert.deepEqual(SERIAL_DEFAULTS, { baudRate: 115200, dataBits: 8, parity: "none", stopBits: 1 });
});
test("Bluetooth writes are cut at 20 bytes", () => { assert.equal(BLE_CHUNK, 20); });
