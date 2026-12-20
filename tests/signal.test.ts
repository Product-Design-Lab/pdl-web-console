import test from "node:test";
import assert from "node:assert";
import { barsFor, describeSignal } from "../src/lib/signal.ts";

test("bars follow the usual dBm steps", () => {
  assert.deepEqual([-40, -60, -61, -70, -71, -80, -81, -90, -91, -100].map(barsFor), [4, 4, 3, 3, 2, 2, 1, 1, 0, 0]);
});
test("the description names the level and the number", () => {
  assert.equal(describeSignal(-55), "excellent (-55 dBm)");
  assert.equal(describeSignal(-95), "very weak (-95 dBm)");
});
