import test from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { bluetoothClick, phaseOf, phaseText, waitHint, elapsedText, recoveryHeading, RECOVERY_ACTIONS, liveMessage } from "../src/lib/connect.ts";
import { NOTIFY_STEP, browserLinks, availabilityNotes } from "../src/lib/help.ts";

test("no remembered device: the click goes straight to Chrome's chooser; otherwise the window opens", () => {
  assert.equal(bluetoothClick(0), "chooser");
  assert.equal(bluetoothClick(1), "list");
});
test("the card calls the chooser inside the click, with nothing awaited before it", () => {
  const card = readFileSync(new URL("../src/lib/components/ConnectCard.svelte", import.meta.url), "utf8");
  const fn = /function startBluetooth\(\) \{([\s\S]*?)\n  \}/.exec(card)![1];
  assert.doesNotMatch(fn, /await|setTimeout|then\(|Promise|requestAnimationFrame|tick\(/);
  assert.ok(fn.indexOf('onble()') < fn.indexOf("listOpen = !listOpen"), "the chooser branch comes first");
  assert.ok(fn.indexOf("listOpen = !listOpen") < fn.indexOf("onrefresh()"), "the refresh runs only after the list is open");
});
test("phases follow the log", () => {
  assert.equal(phaseOf(""), "waiting");
  assert.equal(phaseOf("Waiting for you to choose a device in the browser's window…"), "waiting");
  assert.equal(phaseOf("Chosen: X"), "connecting");
  assert.equal(phaseOf("Link is up. Looking for the console service…"), "connecting");
  assert.equal(phaseOf(NOTIFY_STEP + " so the device can send text…"), "preparing");
  assert.equal(phaseOf("Connected."), "connected");
  assert.equal(phaseText("waiting", null), "Waiting for device selection…");
  assert.equal(phaseText("connecting", "Probe 7"), "Connecting to Probe 7…");
  assert.equal(phaseText("preparing", "x"), "Preparing the console…");
  assert.equal(phaseText("connected", "x"), "Connected");
});
test("failure recovery offers Try again first, then Choose another device", () => {
  assert.equal(recoveryHeading("Probe 7"), "Couldn't connect to Probe 7");
  assert.equal(recoveryHeading(null), "Couldn't connect over Bluetooth");
  assert.deepEqual(RECOVERY_ACTIONS, { primary: "Try again", secondary: "Choose another device" });
});
test("the live message does not depend on the timer and changes only with phase, help or outcome", () => {
  const base = { busy: true, phase: "preparing" as const, name: "Probe 7", hint: "", failure: null };
  const a = liveMessage(base);
  assert.equal(a, "Preparing the console…");
  assert.equal(liveMessage(base), a);   // same inputs, same text; there is no time input at all
  assert.ok(!/\d+:\d\d|\d+(\.\d)? ?s\b/.test(a));
  assert.match(liveMessage({ ...base, hint: waitHint(4.2, NOTIFY_STEP, "ble") }), /pair/);
  assert.equal(waitHint(4.2, NOTIFY_STEP, "ble"), waitHint(5.9, NOTIFY_STEP, "ble"));   // the same words for every tick between thresholds
  assert.equal(liveMessage({ ...base, phase: "connected" }), "");   // success is announced once, by the title bar
  assert.equal(liveMessage({ ...base, busy: false, failure: { name: "Probe 7", text: "Could not connect." } }), "Couldn't connect to Probe 7. Could not connect.");
  assert.equal(liveMessage({ ...base, busy: false }), "");
});
test("the elapsed text counts minutes and seconds", () => { assert.equal(elapsedText(7.9), "0:07"); assert.equal(elapsedText(75), "1:15"); assert.equal(elapsedText(-1), "0:00"); });
test("the progress view hides the timer from assistive technology and holds no live region of its own", () => {
  const p = readFileSync(new URL("../src/lib/components/ConnectProgress.svelte", import.meta.url), "utf8");
  assert.match(p, /<span class="elapsed" aria-hidden="true">/);
  assert.doesNotMatch(p, /aria-live|role="status"/);
  assert.match(p, />Cancel</);
  const log = readFileSync(new URL("../src/lib/components/ConnectLog.svelte", import.meta.url), "utf8");
  assert.match(log, /<summary>Connection details<\/summary>/);
  assert.doesNotMatch(log, /aria-live|role="status"/);
  const card = readFileSync(new URL("../src/lib/components/ConnectCard.svelte", import.meta.url), "utf8");
  assert.equal((card.match(/aria-live="polite"/g) ?? []).length, 1);
  assert.match(card, /role="status" aria-live="polite" aria-atomic="true">\{live\}/);
});
test("cancelling the browser's chooser is quiet; focus returns to the starting control", () => {
  const card = readFileSync(new URL("../src/lib/components/ConnectCard.svelte", import.meta.url), "utf8");
  assert.ok(card.includes('(attempt === "ble" ? bleButton ?? usbButton : usbButton)?.focus()'));
  const failed = readFileSync(new URL("../src/lib/components/BleFailure.svelte", import.meta.url), "utf8");
  assert.ok(failed.includes("tick().then(() => (field ?? retryButton)?.focus())"));   // a failed Bluetooth attempt has its own card, and focus goes to Try again, or to the UUID field when it asks for one
  assert.match(failed, /e\.key === "Escape"\) \{ e\.stopPropagation\(\); onback\(\); \}/);   // Escape goes back to the connect card
  assert.match(card, /e\.key === "Escape" && listOpen\) \{ listOpen = false; e\.stopPropagation\(\); bleButton\?\.focus\(\)/);
});
test("the unsupported-browser help and Chrome and Edge links remain", () => {
  const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0";
  assert.deepEqual(browserLinks(firefox).map(l => l.label), ["Chrome", "Edge"]);
  assert.match(availabilityNotes({}, { ua: firefox, platform: "Linux", secure: true })[0], /Chrome or Edge/);
  const card = readFileSync(new URL("../src/lib/components/ConnectCard.svelte", import.meta.url), "utf8");
  assert.match(card, /\{#if downloads\.length\}/);
  assert.match(card, /Download a supported browser/);
});
test("the connect card has two connections, Bluetooth and USB cable, a recording apart below them, and the Bluetooth list opens in the card", () => {
  const card = readFileSync(new URL("../src/lib/components/ConnectCard.svelte", import.meta.url), "utf8");
  assert.match(card, /<\/svg>Bluetooth<\/button>/);
  assert.match(card, /<\/svg>USB cable<\/button>/);
  assert.match(card, /class="btn btn--quiet" for="replay-file"><svg[^]*?<\/svg>Open a recording<\/label>/);
  assert.match(card, /<\/svg>Add a device<\/button>/);
  assert.doesNotMatch(card, /bleDialog|aria-labelledby="ble-title"|pick in list|Scan for/);
  const items = card.slice(card.indexOf('<ul class="devices"'), card.indexOf("</ul>"));
  assert.ok(items.lastIndexOf("add") > items.lastIndexOf("onforget"), "the add row is last");
});
test("Cancel works at every moment: it is shown from the start, puts the screen back at once, and ignores late answers", () => {
  const page = readFileSync(new URL("../src/routes/+page.svelte", import.meta.url), "utf8");
  assert.match(page, /function logStart\(\) \{ cancellable = true;/);
  const cancel = /async function cancel\(\) \{([\s\S]*?)\n  \}/.exec(page)![1];
  assert.ok(cancel.indexOf("setStatus(resumeTo ?? \"idle\")") < cancel.indexOf("await l.close()"), "the screen goes back before waiting for the browser");
  assert.match(page, /if \(id !== attemptId\) return;   \/\/ cancelled while the browser's list was open/);
  assert.match(page, /it connected after the person cancelled: drop it/);
});
test("the pairing hint while connecting can be closed, and the pairing card leaves Try again to the person, so it never competes with the pairing script", () => {
  const progress = readFileSync(new URL("../src/lib/components/ConnectProgress.svelte", import.meta.url), "utf8");
  assert.match(progress, /class="help closable"[^]*aria-label="Close"/);
  const card = readFileSync(new URL("../src/lib/components/BleFailure.svelte", import.meta.url), "utf8");
  assert.doesNotMatch(card, /onblur|onfocus/);   // leaving the window must not close the card: the command may still be copied
  const page = readFileSync(new URL("../src/routes/+page.svelte", import.meta.url), "utf8");
  assert.doesNotMatch(page, /probe\(/);
  assert.match(page, /isDesktopLinux\(navigator\.userAgent\) && linkFailed\(e\)\) \{ fail\(LINUX_LINK_TEXT, kind, l\); if \(failure\) failure\.pairScript = true; \}/);   // the script also when the link will not open   // no checks of its own while the script pairs: the person presses Try again
});
