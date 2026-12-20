#!/usr/bin/env node
// Pair a Bluetooth device on Linux when the desktop shows no passkey box (a browser cannot type one for you).
//   node scripts/pair-linux.mjs [address]     asks for the passkey, then pairs through bluetoothctl
// Without an address it lists the devices BlueZ knows. Pair once; the console then connects without asking.
import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

const rl = createInterface({ input: process.stdin, output: process.stdout });
let address = process.argv[2];
if (!address) {
  console.log(execFileSync("bluetoothctl", ["devices"], { encoding: "utf8" }));
  address = (await rl.question("Device address: ")).trim();
}
if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(address)) { console.error("That is not a Bluetooth address (like AA:BB:CC:DD:EE:FF)."); process.exit(2); }
const passkey = (await rl.question("Passkey (digits): ")).trim();
rl.close();
if (!/^\d{1,6}$/.test(passkey)) { console.error("The passkey is up to 6 digits."); process.exit(2); }

const bt = spawn("bluetoothctl", [], { stdio: ["pipe", "pipe", "inherit"] });
const send = line => bt.stdin.write(line + "\n");
let seen = "", answered = false, pairing = false;
let finished = false;
const done = code => { if (finished) return; finished = true; send("quit"); setTimeout(() => process.exit(code), 300); };
const timer = setTimeout(() => { console.error(pairing ? "No answer from the device. Switch it on, move it closer and try again." : "The device was not found. Switch it on and move it closer."); done(1); }, 40000);
bt.stdout.on("data", chunk => {
  seen += String(chunk).replace(/\x1b\[[0-9;]*m/g, "");
  if (!pairing && seen.toUpperCase().includes(address.toUpperCase())) { pairing = true; send("pair " + address); }   // found by the scan
  if (!answered && /Enter passkey/.test(seen)) { answered = true; send(passkey); }
  if (/Pairing successful|Already paired/.test(seen)) { clearTimeout(timer); console.log("Paired. Connect from the console."); done(0); }
  else if (/Failed to pair|AuthenticationFailed|AuthenticationCanceled|AuthenticationTimeout/.test(seen)) {
    clearTimeout(timer); console.error("Pairing failed. Check the passkey. If the device was paired before, remove it first: bluetoothctl remove " + address); done(1);
  }
});
send("agent KeyboardDisplay"); send("default-agent"); send("scan on");
