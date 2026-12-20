# Agent context

For the next agent or person who works on this repo. Written by hand from the working sessions; refreshed before each push with `tools/save-context`.

<!-- context-stamp: 2026-12-20 after f40ae56 -->

## What this is
A console for any device over **Bluetooth UART** or **USB serial**, in one HTML file for Chrome and Edge. It does the console and nothing else: no product names, no settings files, no lessons, no simulation, no per-product profiles, no ssh or pty shells, no Python bridge. Keep it that way; those belong in other repos.

## Decisions (and why)
- **Pure web, no Python.** A browser reaches Bluetooth and USB directly, so the page needs no server. Automation that needs a program (headless capture, ssh) is out of scope here.
- **Three Bluetooth services only:** a UART console service, Device Information, Battery. Chrome cannot list a device's services unless the page names them before connecting, so presets were chosen over a discovery list. A device without Nordic UART is refused with a message. Custom service IDs can be added later; it is a small change in `src/links.js`.
- **Serial defaults:** 115200 baud, 8 data bits, no parity, 1 stop bit, editable on the connect screen.
- **No configuration loading.** Everything is chosen on the page.
- **Saving a session** writes a timestamped recording in asciinema's asciicast v2 layout (one JSON event per line: output, input, resize, marker) so full-screen programs like `top` replay exactly and new event kinds (graphics, values) can be added without breaking old files. A plain-text export is the second, lossy view.
- **SvelteKit (Svelte 5) + TypeScript, built locally and the static site committed in `site/`** (adapter-static, `bundleStrategy: inline`, hash router, relative paths). GitHub only publishes `site/`; it never installs or builds. Release: `npm run deploy` (check, test, build, verify, `git add site`), then commit source and `site/` together. `npm run verify` catches a stale `site/`. Needs Node 24 (tests run `.ts` via type stripping; this SvelteKit uses `#lib` imports and TypeScript 7 with a content mapper). Rewritten from plain JS at the owner's request; the pure modules and their tests were kept.
- **Static hosting** on GitHub Pages is the intended delivery (Web Bluetooth and Web Serial need https, localhost or a file). Not set up yet.

## Layout
`src/lib/recording.ts` recording and text export (pure, tested) · `src/lib/help.ts` plain-words messages (pure, tested) · `src/lib/links.ts` Bluetooth and serial behind one interface · `src/lib/themes.ts` palettes and keys · `src/lib/replay.ts` .cast parsing and the replay engine (pure, tested) · `src/lib/components/ReplayBar.svelte` the player bar · `src/routes/+page.svelte` the page · `src/lib/components/` terminal and connect card · `src/app.css` · `vite.config.ts` · `tests/` node:test.

```bash
npm test        # 17 tests, no dependencies
npm run build   # SvelteKit -> site/index.html (one file), stamped
npm run deploy  # check + test + build + verify + git add site
```

## What was verified, and what was not
- Verified: unit tests; the page in a browser with a **fake** device (connect, typing, drop, reconnect, dark mode, disconnect, key bar, narrow layout, the recording and text export contents).
- **Not verified:** a real Bluetooth device (pairing, 20-byte write chunks, Device Information and Battery reads), a real USB serial port, and the Save buttons' actual file download.

## Open items
- Test on a real Bluetooth board and a real serial port.
- GitHub Pages workflow publishes the committed `site/` (no npm, no build on GitHub); live at https://product-design-lab.github.io/pdl-web-console/.
- Decide whether to support custom Bluetooth service IDs (needed for devices that do not use the standard UART console service).
- Bluetooth writes are cut at 20 bytes because Chrome does not report the negotiated size; a larger chunk would speed up pasting.

## Rules for agents here
- Keep the repo project-neutral: no product or customer names in code, tests, docs or examples.
- Commit or push only when the owner asks in that turn.
- Before a push the owner may ask for `tools/save-context`: update this note first, then run it.
