# Agent context

For the next agent or person who works on this repo. The README says what the console does and how to build it; this note keeps only what the README does not: the decisions and their reasons, what was never tested on hardware, and the rules.

## Decisions (and why)
- **Pure web, no Python.** A browser reaches Bluetooth and USB directly, so the page needs no server. Anything that needs a program (headless capture, ssh) is out of scope, except the picture script in `scripts/screenshots/`, which is a developer tool and is not shipped.
- **Four Bluetooth services only:** a UART console service, Device Information, Battery, and the standard MCUmgr SMP service for firmware update (the card is the owner's choice over a bar or title-bar progress). The page takes an nRF Connect SDK `dfu_application.zip` (its `manifest.json` names each slot), another zip, or loose `.bin` files (two slot images sorted by the fixed address in their headers). SMP is named in `optionalServices`, so a device remembered before this was added must be chosen once more before Update appears. The update is the standard MCUmgr sequence: upload, test, reset, reconnect, confirm; for two-slot XIP the page reads the running slot first and sends the image for the other. Only off-the-shelf formats: product-specific steps belong in an add-on, not here; the page invents no package of its own. Chrome cannot list a device's services unless the page names them before connecting, so presets were chosen over a discovery list.
- **No configuration loading.** Everything is chosen on the page.
- **Two save formats on purpose.** The `.cast` recording replays exactly (including full-screen programs like `top`) and can grow new event kinds; the plain-text file is for pasting into tickets and searching. Dropping the text file would lose that.
- **The site is built locally and committed in `site/`** (adapter-static, one inlined page, hash router, relative paths). GitHub only publishes it and never installs or builds. `npm run verify` checks `site/` against a fingerprint of the sources, so an old build cannot be published by mistake.
- **Fonts are built into `index.html`** (Geist for the interface, JetBrains Mono for the terminal, Latin letters only, SIL OFL, licences in `src/fonts/`), so the page stays one file with no font server. Chinese and symbols fall back to fonts on the computer.
- **The page asks before nothing:** no `confirm()` before the Bluetooth chooser, because Chrome only opens it for a call made synchronously inside the click.
- **Licence: AGPL-3.0-only.** Commercial use outside the AGPL needs a separate licence from Product Design Lab.

## Where things are
`src/lib/` pure logic with tests in `tests/` (`session.ts` status, save choices and device rows; `connect.ts` connection phases and wording; `links.ts` Bluetooth and serial; `recording.ts`, `replay.ts`, `help.ts`, `themes.ts`, `contrast.ts`, `signal.ts`, `history.ts`; firmware update: `smp.ts` CBOR, SMP frames, client and the device's error codes, `ota.ts` upload, test, reset and confirm, `update.ts` the whole flow over page hooks (send, wait for the restart, check), `zip.ts` zip reader, `updatepkg.ts` picks the images from a package, `updatecard.ts` card states and wording; `tests/sim-device.ts` a simulated MCUmgr device) · `src/lib/components/` the connect card, progress, log, terminal and replay bar · `src/routes/+page.svelte` the page and its state · `src/app.css` all styles · `src/fonts/` the fonts and their licences · `scripts/site.mjs` build stamp and verify · `scripts/pair-linux.mjs` Linux pairing helper (passkey through bluetoothctl) · `scripts/screenshots/` the picture tool · `docs/images/` the README pictures · `TODO.md` planned work (font and font-size options, star history).

## Skills in `.claude/skills/`
`release` (deploy, pictures, commit order) · `verify-ui` (checking a change with the simulated device) · `interface-rules` (the owner's settled UI decisions and the accessibility rules) · `project-neutral`.

## Not verified
- Firmware update was tried on one real two-slot direct-XIP board (Linux, Chrome; 1.0.0 to 1.0.1 from an NCS `dfu_application.zip`). Not tried: a swap-mode or single-slot device, a device that does not confirm its own image, Windows and macOS, pairing prompts when the update service is subscribed. On that Linux PC every notification arrived twice and Chrome kept delivering to the old characteristic after the restart; `links.ts` handles both.
- A real Bluetooth device (pairing, 20-byte write chunks, Device Information and Battery reads), a real USB serial port, real screen readers, and the Save buttons' actual downloads. Everything else was checked in a browser against a simulated device.
- Open: custom Bluetooth service IDs for devices that do not use the standard UART service; larger Bluetooth write chunks (Chrome does not report the negotiated size, so writes are cut at 20 bytes).

## Rules for agents here
- Keep the repo project-neutral (see the `project-neutral` skill).
- Release steps are in the `release` skill; how to check a UI change is in `verify-ui`; settled design decisions are in `interface-rules`. Read `interface-rules` before changing anything visible.
- Commit or push only when the owner asks in that turn. Never push to `master` without being told to.
