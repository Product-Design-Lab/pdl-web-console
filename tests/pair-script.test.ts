/* The Linux pairing script (src/lib/pair-linux.sh), run in a pseudo-terminal against a fake BlueZ
 * (tests/pair-script/bluetoothctl) that plays one scenario per test: a device found by the scan, one BlueZ already knew,
 * one already linked, one already paired, the browser holding the device or pairing it at the same time, a device that
 * never answers, wrong passkeys, Ctrl+C, q, no adapter, no bluetoothctl, and the key that closes the terminal.
 * Every ending must leave bluetoothctl the same way: any open question declined, the agent off, then quit (a bluetoothctl
 * that vanishes while BlueZ waits on it crashes bluetoothd 5.85). Needs Linux, bash 4 and python3 (for the terminal). */
import test from "node:test";
import assert from "node:assert";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const script = join(root, "src", "lib", "pair-linux.sh"), fake = join(root, "tests", "pair-script"), drive = join(fake, "drive.py");
const DEV = "AA:BB:CC:DD:EE:01";
type Step = { expect: string; timeout?: number } | { send: string } | { sleep: number } | { signal: "HUP" };
type Run = { exit: number | "hung"; out: string; failed: string | null; log: string[] };

function run(scenario: string, steps: Step[], how: { args?: string[]; shell?: string; command?: string[]; env?: Record<string, string> } = {}): Promise<Run> {
  const state = mkdtempSync(join(tmpdir(), "pair-test-"));
  const env = { ...process.env, PATH: fake + ":" + process.env.PATH, FAKE_SCENARIO: scenario, FAKE_STATE: state, PAIR_LINUX_WAIT: "4", LANG: "C.UTF-8", LC_ALL: "C.UTF-8", WAYLAND_DISPLAY: "", DISPLAY: ":fake", ...how.env };
  const command = how.command ?? (how.shell ? ["bash", "-c", how.shell.replace("SCRIPT", script)] : ["bash", script, ...(how.args ?? [])]);
  return new Promise((ok, bad) => execFile("python3", [drive, JSON.stringify(steps), ...command], { env, maxBuffer: 1 << 24 }, (err, stdout) => {
    const log = existsSync(join(state, "log")) ? readFileSync(join(state, "log"), "utf8").trim().split("\n") : [];
    rmSync(state, { recursive: true, force: true });
    if (err && !stdout) { bad(err); return; }
    const r = JSON.parse(stdout.trim().split("\n").pop()!) as Run;
    r.log = log;
    ok(r);
  }));
}
const passkey = (key = "123456"): Step[] => [{ expect: "Passkey for the device \\(digits\\): " }, { sleep: 1 }, { send: key + "\\r" }];   // the sleep lets the question be printed again, as bluetoothctl does
const close: Step[] = [{ expect: "Press Enter to close the terminal" }, { send: "x" }];   // keep the terminal
const count = (s: string, what: string) => s.split(what).length - 1;
/** bluetoothctl was left the safe way: the last things it got were an empty answer, agent off and quit, and it quit */
function closedCleanly(r: Run) { assert.deepEqual(r.log.slice(-4), ["[]", "[agent off]", "[quit]", "(quit)"], "bluetoothctl's last lines: " + r.log.slice(-6).join(" ")); }
function paired(r: Run) {
  assert.equal(r.failed, null, "waited in vain for: " + r.failed + "\n" + r.out.slice(-800));
  assert.equal(r.exit, 0, r.out.slice(-800));
  assert.match(r.out, /Paired in \d+\.\d s\. Go back to the browser and press Try again\./);
  assert.match(r.out, /✓ Trusting the device {2}\d+\.\d s/);
  assert.ok(r.log.includes(`[trust ${DEV}]`));
  closedCleanly(r);
}

const linux = process.platform === "linux";
test("the Linux pairing script", { skip: linux ? false : "the pairing script is for Linux", concurrency: 8 }, async t => {
  await Promise.all([
    t.test("lists the named devices as they are found, leaves the unnamed one out, and pairs with the passkey asked once", async () => {
      const r = await run("found", [{ expect: "Other device" }, { expect: "Test device" }, { send: "\\x1b[B\\r" }, ...passkey(), ...close]);
      paired(r);
      assert.doesNotMatch(r.out, /AA-BB-CC-DD-EE-03|AA:BB:CC:DD:EE:03/, "a device with no name is not listed");
      assert.equal(count(r.out, "Passkey for the device"), 1, "bluetoothctl prints the question again; it is answered once");
      assert.match(r.out, /Passkey for the device \(digits\): \*{6}/);
      assert.doesNotMatch(r.out, /123456/, "the passkey is never shown");
      assert.match(r.out, /✓ Asking the device to pair {2}\d+\.\d s\n/);
      assert.match(r.out, /✓ Waiting for the device to accept the passkey {2}\d+\.\d s\n/);
      assert.match(r.out, /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Asking the device to pair… {2}\d+\.\d s/, "a spinner with the time while it waits");
    }),
    t.test("moves with j and k as well as the arrows", async () => {
      const r = await run("found", [{ expect: "Test device" }, { send: "j" }, { send: "k" }, { send: "j" }, { send: "\\r" }, { expect: "Test device \\(AA:BB:CC:DD:EE:01\\)" }, ...passkey(), ...close]);
      paired(r);
    }),
    t.test("lists a device BlueZ already knew, which sends no [NEW] line", async () => {
      paired(await run("cached", [{ expect: "Test device" }, { send: "\\r" }, ...passkey(), ...close]));
    }),
    t.test("lists a device that is linked already (it no longer advertises), closes that link, then pairs", async () => {
      const r = await run("connected", [{ expect: "Test device" }, { send: "\\r" }, { expect: "Device busy \\(the browser\\?\\): closing its connection" }, ...passkey(), ...close]);
      paired(r);
      assert.ok(r.log.indexOf(`[disconnect ${DEV}]`) < r.log.indexOf(`[pair ${DEV}]`), "the link is closed before pairing");
    }),
    t.test("the browser pairing at the same time: stops that pairing and asks again, and still asks for the passkey once", async () => {
      const r = await run("busy-pair", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "stopping its pairing" }, { expect: "Asking the device to pair again" }, ...passkey(), ...close]);
      paired(r);
      assert.equal(count(r.out, "Passkey for the device"), 1);
      const order = [`[pair ${DEV}]`, `[cancel-pairing ${DEV}]`, `[pair ${DEV}]`].map((l, i, a) => r.log.indexOf(l, i ? r.log.indexOf(a[i - 1]) + 1 : 0));
      assert.ok(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), "pair, cancel-pairing, pair again: " + r.log.join(" "));
    }),
    t.test("the browser holding a link: closes it before pairing", async () => {
      const r = await run("busy-link", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "closing its connection" }, ...passkey(), ...close]);
      paired(r);
    }),
    t.test("a device BlueZ pairs without this bluetoothctl saying so (the browser started it) still counts as paired", async () => {
      paired(await run("paired-quietly", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, ...passkey(), ...close]));
    }),
    t.test("a bluetoothctl that prints no 'Request passkey' line: the question is still answered once", async () => {
      const r = await run("no-request-line", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, ...passkey(), ...close]);
      paired(r);
      assert.equal(count(r.out, "Passkey for the device"), 1);
    }),
    t.test("a wrong passkey fails with a cross, says so, and exits 1", async () => {
      const r = await run("found", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, ...passkey("111111"), ...close]);
      assert.equal(r.exit, 1);
      assert.match(r.out, /✗ Waiting for the device to accept the passkey/);
      assert.match(r.out, /Pairing failed\. Check the passkey/);
      closedCleanly(r);
    }),
    t.test("a device that shows a code to confirm: y answers yes", async () => {
      const r = await run("confirm", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "Does the device show 123456\\? \\[y/n\\]" }, { send: "y\\r" }, ...close]);
      paired(r);
      assert.ok(r.log.includes("[yes]"), "bluetoothctl takes yes, not y");
    }),
    t.test("a device that shows a code to confirm: n answers no, and pairing fails", async () => {
      const r = await run("confirm", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "Does the device show" }, { send: "n\\r" }, ...close]);
      assert.equal(r.exit, 1); assert.ok(r.log.includes("[no]")); closedCleanly(r);
    }),
    t.test("a passkey the computer shows: says which to type on the device", async () => {
      const r = await run("display", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "Type 123456 on the device\\." }, ...close]);
      paired(r);
      assert.equal(count(r.out, "Passkey for the device"), 0);
    }),
    t.test("already paired, answered n: leaves it as it is", async () => {
      const r = await run("paired", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "already paired with AA:BB:CC:DD:EE:01" }, { send: "n\\r" }, ...close]);
      assert.equal(r.exit, 0); assert.match(r.out, /Left as it is/); closedCleanly(r);
    }),
    t.test("already paired, answered y: removes the old pairing, waits until the scan finds it again, pairs", async () => {
      const r = await run("paired", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "already paired" }, { send: "y\\r" }, { expect: "✓ Removing the old pairing" }, ...passkey(), ...close]);
      paired(r);
    }),
    t.test("a device that never answers: a hint while it waits, then 'No answer from the device' and exit 1", async () => {
      const r = await run("never", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "No answer yet\\. Keep the device on and close" }, { expect: "No answer from the device", timeout: 10 }, ...close]);
      assert.equal(r.exit, 1); assert.match(r.out, /✗ Asking the device to pair/); closedCleanly(r);
    }),
    t.test("an address that is never found: says so and exits 1", async () => {
      const r = await run("not-found", [{ expect: "Waiting for AA:BB:CC:DD:EE:01 to show up" }, { expect: "The device was not found", timeout: 10 }, ...close], { args: [DEV.toLowerCase()] });
      assert.equal(r.exit, 1); closedCleanly(r);
    }),
    t.test("something that is not an address: says so and exits 1 before starting bluetoothctl", async () => {
      const r = await run("found", [{ expect: "That is not a Bluetooth address" }, ...close], { args: ["nope"] });
      assert.equal(r.exit, 1); assert.deepEqual(r.log, []);
    }),
    t.test("q in the list stops it: nothing paired, exit 0", async () => {
      const r = await run("found", [{ expect: "Test device" }, { send: "q" }, { expect: "Stopped\\. Nothing was paired\\." }, ...close]);
      assert.equal(r.exit, 0); closedCleanly(r);
    }),
    t.test("Ctrl+C while the passkey is asked: exit 130, asks nothing more, and bluetoothctl is still closed the safe way", async () => {
      const r = await run("found", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "Passkey for the device" }, { send: "12\\x03" }]);
      assert.equal(r.exit, 130); assert.doesNotMatch(r.out, /Press Enter/); closedCleanly(r);
    }),
    t.test("the terminal window closed while the passkey is asked: bluetoothctl outlives the hangup and is closed the safe way", async () => {
      const r = await run("found", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "Passkey for the device" }, { sleep: 0.5 }, { signal: "HUP" }]);
      assert.equal(r.exit, 130); closedCleanly(r);
    }),
    t.test("a passkey that is not digits is asked again", async () => {
      const r = await run("found", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "Passkey for the device \\(digits\\): " }, { sleep: 1 }, { send: "12ab\\r" },
        { expect: "Digits only, up to 6\\." }, { expect: "Passkey for the device \\(digits\\): " }, { send: "123456\\r" }, ...close]);
      paired(r);
    }),
    t.test("Enter at the end does not stop a program that ran the script (only the terminal's own shell is closed)", async () => {
      const r = await run("display", [{ expect: "Press Enter to close the terminal" }, { send: "\\r" }, { expect: "WRAPPER GOES ON" }], { shell: `sh -c 'bash SCRIPT ${DEV}; echo WRAPPER GOES ON'; true` });
      assert.equal(r.failed, null, r.out.slice(-400));
    }),
    t.test("services: connects without pairing, puts the likely console first, copies the UUID, and lets go of the device", async () => {
      const r = await run("found", [{ expect: "Test device" }, { send: "\\x1b[B\\r" }, { expect: "Services: " }, { expect: "Generic Attribute Profile" }, { send: "\\r" }, { expect: "Copied 0000ffe0-0000-1000-8000-00805f9b34fb\\. Paste it into the web console" },
        { send: "j" }, { send: "\\r" }, { expect: "Copied " }, { send: "q" }, { expect: "Service UUID: " }, ...close], { args: ["services"] });
      assert.equal(r.failed, null, r.out.slice(-800)); assert.equal(r.exit, 0);
      const list = r.out.slice(r.out.indexOf("Services: ")).split("\n").slice(1, 5).map(l => l.replace(/^[> ]+/, "").trim());
      assert.equal(list[0], "Unknown (console?)  0000ffe0-0000-1000-8000-00805f9b34fb");
      assert.deepEqual(list.slice(1).sort(), ["Firmware update  8d53dc1d-1db7-4cd3-868b-8a527460aa84", "Generic Attribute Profile  00001801-0000-1000-8000-00805f9b34fb", "Vendor specific  3f1c0010-7a52-4c1e-8d3b-5b0e6a9d2c41"], "every service is listed, and only one is called likely");
      assert.ok(r.log.includes("(copied 0000ffe0-0000-1000-8000-00805f9b34fb)"));
      assert.ok(!r.log.some(l => /^\[(pair|remove|trust) /.test(l)), "it pairs nothing: " + r.log.join(" "));
      assert.ok(r.log.includes(`[disconnect ${DEV}]`)); closedCleanly(r);
    }),
    t.test("services: a device already linked is read as it is, and stays linked", async () => {
      const r = await run("connected", [{ expect: "Test device" }, { send: "\\r" }, { expect: "Generic Attribute Profile" }, { send: "q" }, ...close], { args: ["services"] });
      assert.equal(r.failed, null, r.out.slice(-800));
      assert.ok(!r.log.some(l => /^\[(dis)?connect /.test(l)), r.log.join(" ")); closedCleanly(r);
    }),
    t.test("services: a device that asks for its passkey gets it, and a first connection that breaks off is tried again", async () => {
      const [a, b] = await Promise.all([run("connect-passkey", [...passkey(), { expect: "Generic Attribute Profile" }, { send: "q" }, ...close], { args: ["services", DEV] }),
        run("connect-retry", [{ expect: "Generic Attribute Profile" }, { send: "q" }, ...close], { args: ["services", DEV] })]);
      for (const r of [a, b]) { assert.equal(r.failed, null, r.out.slice(-800)); assert.equal(r.exit, 0); closedCleanly(r); }
      assert.doesNotMatch(a.out, /123456/);
    }),
    t.test("services: no clipboard tool, no connection, no services, Ctrl+C: each says what to do and leaves cleanly", async () => {
      const [a, b, c, d] = await Promise.all([
        run("found", [{ expect: "Generic Attribute Profile" }, { send: "\\r" }, { expect: "Select the UUID with the mouse and copy it with Ctrl\\+Shift\\+C" }, { send: "q" }, ...close], { args: ["services", DEV], env: { DISPLAY: "" } }),
        run("connect-fails", [{ expect: "Could not connect\\. Switch the device on" }, ...close], { args: ["services", DEV] }),
        run("no-services", [{ expect: "The device shows no services", timeout: 20 }, ...close], { args: ["services", DEV] }),
        run("found", [{ expect: "Generic Attribute Profile" }, { send: "\\x03" }], { args: ["services", DEV] })]);
      for (const r of [a, b, c, d]) { assert.equal(r.failed, null, r.out.slice(-800)); closedCleanly(r); }
      assert.deepEqual([a.exit, b.exit, c.exit, d.exit], [0, 1, 1, 130]);
      assert.ok(d.log.includes(`[disconnect ${DEV}]`), "Ctrl+C lets go of the device too");
    }),
    t.test("services: into a file, one plain line each", async () => {
      const r = await run("found", [{ expect: "Generic Attribute Profile" }], { shell: `bash SCRIPT services ${DEV} | cat` });
      assert.equal(r.failed, null, r.out); assert.match(r.out, /^0000ffe0-0000-1000-8000-00805f9b34fb {2}Unknown \(console\?\)$/m);
    }),
    t.test("Bluetooth switched off: turns it on and carries on", async () => {
      const r = await run("powered-off", [{ expect: "Turning Bluetooth on…" }, { expect: "Test device" }, { send: "q" }, ...close]);
      assert.equal(r.exit, 0);
    }),
    t.test("no Bluetooth adapter: says so and exits 1", async () => {
      const r = await run("no-adapter", [{ expect: "No Bluetooth adapter was found" }, ...close]);
      assert.equal(r.exit, 1);
    }),
    t.test("no bluetoothctl at all: says how to install BlueZ", async () => {
      const r = await run("found", [{ expect: "bluetoothctl is missing\\. Install BlueZ" }, ...close], { command: ["/usr/bin/env", "PATH=/nonexistent", "/bin/bash", script] });
      assert.equal(r.exit, 1);
    }),
    t.test("output that is not a terminal: plain stage lines, no spinner, no closing question", async () => {
      const r = await run("display", [{ expect: "Paired in" }], { shell: `bash SCRIPT ${DEV} | cat` });
      assert.equal(r.failed, null, r.out);
      assert.match(r.out, /✓ Asking the device to pair \(\d+\.\d s\)/);
      assert.doesNotMatch(r.out, /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/);
      assert.doesNotMatch(r.out, /Press Enter/);
      assert.doesNotMatch(r.out, /No answer yet/, "the hint is for a pairing that stalls, not for a device still being looked for");
    }),
    ...([["Enter", "\\r", false], ["Esc", "\\x1b", false], ["x", "x", true], ["an arrow key", "\\x1b[A", true]] as const).map(([name, key, stays]) =>
      t.test(`at the end, ${name} ${stays ? "keeps" : "closes"} the terminal (the shell it was started from)`, async () => {
        const r = await run("found", [{ expect: "Test device" }, { send: "q" }, { expect: "Press Enter to close the terminal" }, { send: key }, { sleep: 0.5 }],
          { shell: "bash SCRIPT; echo SHELL STILL HERE" });
        assert.equal(r.out.includes("SHELL STILL HERE"), stays, r.out.slice(-300));
      })),
  ]);
});
