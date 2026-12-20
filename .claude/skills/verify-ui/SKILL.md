---
name: verify-ui
description: How to check an interface change in the web console without a real device - the simulated device, headless Chrome, the widths and states to look at, and what cannot be checked here. Use after any change to src/ that the user can see, before saying it works.
---

# Checking an interface change

No device is needed. `scripts/screenshots/demo-device.js` replaces `navigator.bluetooth` (and `navigator.serial`) with a simulated device, and `scripts/screenshots/capture.mjs` drives the built page in headless Chrome. Reuse that pattern for ad-hoc checks instead of writing a new harness.

1. **Always build first.** `npm run deploy` stops at the first failing step, so a failing test means `site/` is stale and any screenshot shows the old page.
2. **Look at it.** `npm run screenshots` regenerates `docs/images/`; open the changed pictures. To try one state, add a step to `capture.mjs` (a page with remembered devices, a slow connect with `delay`, a typed command, a menu opened by clicking its `summary`).
3. **Widths:** 1000 px, 700 px, 390 px and 320 px, and 200 % zoom. At 390 px the title bar must stay on one row, the last terminal row must be visible above the key bar, and nothing may scroll sideways.
4. **Headless Chrome traps:** its user agent says `HeadlessChrome`, which the page does not recognise (the script overrides it); leaving a page with an unsaved session raises a "leave this page?" dialog that blocks navigation (the script accepts it); typing must be real key events (`Input.dispatchKeyEvent` with `text`), not `Input.insertText`, or xterm never sees it.
5. **Check behaviour, not only looks:** focus returns to the button after Escape or Cancel; one live region at a time; the elapsed timer is `aria-hidden`; the Bluetooth chooser call happens synchronously inside the click (a `window.__chooser`-style counter in a fake works).
6. **Not checkable here, say so in the report:** a real Bluetooth device or pairing, a real serial port, Chrome's own chooser, real screen readers, a physical Ctrl-C.
