# Agent notes

For the next agent or person who works on this repo; AI coding tools read this file at the start of a session (Claude Code through `CLAUDE.md`). The README says what the console does and how to build it; this keeps only what the README does not: the decisions and their reasons, where things are, what was never tested on hardware, and the rules.

## Rules
- Keep the repo project-neutral: no product, customer or device names (the `project-neutral` skill).
- Read the `interface-rules` skill before changing anything visible; check a change with the `verify-ui` skill; publish with the `release` skill.
- Commit or push only when the owner asks in that turn. Never push to `master` without being told to.
- The Stop hook (`scripts/agent-gate.sh`, set in `.claude/settings.json`) runs build, check, test, smoke and e2e before a Claude Code turn may end, when `src/`, `static/`, `scripts/` or `tests/` changed. Another tool should run `npm run deploy`'s checks itself before saying a change works.

## Skills
One copy, in `.claude/skills/`; `.agents/skills` is a link to it for tools that look there. Edit only `.claude/skills/`.
- `release`: deploy, pictures, commit order.
- `verify-ui`: checking a change with the simulated device, the test suites, real hardware by hand.
- `interface-rules`: the owner's settled interface decisions and the accessibility rules.
- `project-neutral`: what may not be named here.

## Decisions (and why)
- **Pure web, no Python.** A browser reaches Bluetooth and USB directly, so the page needs no server. Anything that needs a program (headless capture, ssh) is out of scope, except developer tools in `scripts/` and `tests/`, which are not shipped.
- **Four Bluetooth services only:** a UART console service, Device Information, Battery, and the standard MCUmgr SMP service for firmware update (the card is the owner's choice over a bar or title-bar progress). The page takes an nRF Connect SDK `dfu_application.zip` (its `manifest.json` names each slot), another zip, or loose `.bin` files (two slot images sorted by the fixed address in their headers). SMP is named in `optionalServices`, so a device remembered before this was added must be chosen once more before Update appears. The update is the standard MCUmgr sequence: upload, test, reset, reconnect, confirm; for two-slot XIP the page reads the running slot first and sends the image for the other. Only off-the-shelf formats: product-specific steps belong in an add-on, not here; the page invents no package of its own. Chrome cannot list a device's services unless the page names them before connecting, so presets were chosen over a discovery list.
- **No configuration loading.** Everything is chosen on the page.
- **Two save formats on purpose.** The `.cast` recording replays exactly (including full-screen programs like `top`) and can grow new event kinds; the plain-text file is for pasting into tickets and searching. Dropping the text file would lose that.
- **The site is built locally and committed in `site/`** (adapter-static, one inlined page, hash router, relative paths). GitHub only publishes it and never installs or builds. `npm run verify` checks `site/` against a fingerprint of the sources, so an old build cannot be published by mistake.
- **Fonts are built into `index.html`** (Geist for the interface, JetBrains Mono for the terminal, Latin letters only, SIL OFL, licences in `src/fonts/`), so the page stays one file with no font server. Chinese and symbols fall back to fonts on the computer.
- **The page asks before nothing:** no `confirm()` before the Bluetooth chooser, because Chrome only opens it for a call made synchronously inside the click.
- **Linux pairing is a script the person runs, not the page.** A web page cannot type a passkey, and many Linux desktops show no passkey box. The script and the page cannot talk to each other (the page is static), so the page never retries by itself: two pairings at once both stall. The script always leaves `bluetoothctl` by declining any open question, switching the agent off and quitting, because a `bluetoothctl` that vanishes while BlueZ waits on it crashes bluetoothd 5.85; `bluetoothctl` ignores the hangup when the terminal window is closed so the script can do this. It is killed only if it has not quit 2 s after being told to. The script answers authorization questions only for the device it is pairing.
- **Licence: AGPL-3.0-only.** Commercial use outside the AGPL needs a separate licence from Product Design Lab.

## Where things are
- `src/routes/+page.svelte` the page and its state · `src/app.css` all styles · `src/fonts/` fonts and licences.
- `src/lib/components/` the connect card, the Bluetooth failure card (`BleFailure.svelte`), progress, log, terminal, update card, replay bar.
- `src/lib/` pure logic, tested in `tests/`: `session.ts` status, save choices, device rows · `connect.ts` connection phases and wording · `help.ts` error and pairing wording · `links.ts` Bluetooth and serial · `recording.ts`, `replay.ts`, `themes.ts`, `contrast.ts`, `signal.ts`, `history.ts`.
- Firmware update: `smp.ts` CBOR, SMP frames, client, error codes · `ota.ts` upload, test, reset, confirm · `update.ts` the whole flow · `zip.ts`, `updatepkg.ts` packages · `updatecard.ts` card states · `tests/sim-device.ts` a simulated MCUmgr device.
- `src/lib/pair-linux.sh` the Linux pairing script (bash and `bluetoothctl` only); `scripts/site.mjs` copies it to `site/pair-linux.sh`, and the failure card hands it out unchanged.
- Checks: `scripts/test.mjs` runs `tests/` on any Node · `scripts/smoke.mjs` the dev page and the built page start · `scripts/e2e.mjs` the connection flows with a simulated device · `tests/pair-script.test.ts` the pairing script against a fake BlueZ (`tests/pair-script/bluetoothctl`, in a pseudo-terminal from `drive.py`) · `scripts/hardware-test.mjs` real device, real BlueZ, real Chrome (`HW_ADDR`, `HW_PASSKEY`; by hand) · `scripts/agent-gate.sh` the Stop hook.
- `scripts/screenshots/` the picture tool and the simulated device (`demo-device.js`) · `docs/images/` the README pictures · `TODO.md` planned work.

## Not verified
- Firmware update was tried on one real two-slot direct-XIP board (Linux, Chrome; 1.0.0 to 1.0.1 from an NCS `dfu_application.zip`). Not tried: a swap-mode or single-slot device, a device that does not confirm its own image, Windows and macOS, pairing prompts when the update service is subscribed. On that Linux PC every notification arrived twice and Chrome kept delivering to the old characteristic after the restart; `links.ts` handles both.
- Bluetooth pairing was checked on Linux with one real device by `npm run test:hardware` (2026-12-22: unpaired failure card, the script pairing, connecting, reconnecting, the page and the script at once, Ctrl+C; bluetoothd never restarted). Not checked: pairing on Windows and macOS, a device that still holds an old pairing, Device Information and Battery reads, 20-byte write chunks, a real USB serial port, real screen readers, the Save buttons' actual downloads.
- Chrome 159 on Ubuntu 26.04 (Wayland) crashed 3 times in about 10 hardware runs (2026-12-22), always in the browser process just as a page connected, never in the page; it could not be made to happen on purpose (6 tries with BlueZ's link up or down all passed). The test stops with "Chrome ended" and prints Chrome's last error lines; run it again. Users may meet the same crash: Chrome then offers to reopen.
- Open: custom Bluetooth service IDs for devices that do not use the standard UART service; larger Bluetooth write chunks (Chrome does not report the negotiated size, so writes are cut at 20 bytes).
