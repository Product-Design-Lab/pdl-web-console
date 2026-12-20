# PDL Web Console

A console for any device over **Bluetooth UART** or **USB serial**, in one HTML file. Open the page in Chrome or Edge (https://product-design-lab.github.io/pdl-web-console/), press **Bluetooth** or **USB cable**, and type. No install, no server, no Python. The page knows nothing about any product.

## Use it
- **Bluetooth.** Pressing **Bluetooth** opens a window with **Previously connected** devices (**Forget** removes one) and **Scan for devices…**, which opens the browser's own device list (a page cannot replace it). Devices with no name are left out of the scan. The page uses three standard services: a UART console service, Device Information and Battery. The header shows the manufacturer, model, firmware version and battery level when the device has them. A device without the console service is refused with a message. The page keeps its own short list (the last 8 devices it connected to, in this browser). A device the browser still remembers connects straight away; one that only the page remembers shows "· pick in list" and opens the browser's list narrowed to that name.
- **USB cable.** The defaults are the common embedded ones (115200 baud, 8 data bits, no parity, 1 stop bit). Pressing **USB cable** first opens a small settings window where you can change them.
- **While connecting** the start screen shows a spinner and a live log, one line per step with its time (waiting for you to choose, opening the link, finding the console service, turning on notifications), with a counter on the step in progress. After 6 seconds it adds a hint. **Cancel connection** stops a link that is being opened. If the attempt fails, the log stays under **Connection log** so you can see which step failed. The recording and replay options are hidden during an attempt.
- **Save** appears only once a device is connected (and stays after Disconnect, until the next connection starts).
- **Title bar.** On the right: the session **Save** button (a download icon; hover for its name), the connection status (a Bluetooth symbol for a Bluetooth link, a plug for USB, coloured by state; it opens a small menu with the status and, when the browser reports one, the signal strength as bars) and a red **Disconnect** button while connected (**Close replay** during a replay), then the theme button.
- **Lost or ended links.** A banner offers **Reconnect** (same device) or **New connection**. The terminal keeps what was on screen.
- **Touch keys** (Esc, Tab, arrows, ^C) appear on touch screens and narrow windows.
- **Prompt.** A shell prints its prompt only when it receives input. If the device sends nothing by itself in the first 1.2 seconds after connecting, the page sends one Enter so the prompt appears. A device that talks on its own is left alone.
- **Replay.** On the connect screen, **Open a recording to replay…** takes a `.cast` file (one this console saved, or any asciicast v2 file); **Replay** then plays it in the terminal like a video: play/pause, a draggable timeline, the time, and a speed choice (0.5× to 8×) at the bottom of the page. Space plays and pauses, the left and right arrows jump 5 seconds, and notes in the recording (such as "connection lost") show beside the controls. **Close replay** returns to the start screen.
- **Light and dark** follow the system; the button at the right edge overrides it.
- **Save.** *Recording (.cast)* is every byte received and every key typed with its time, in asciinema's "asciicast v2" text format: it replays full-screen programs such as `top` exactly, and new event kinds can be added later without breaking old files. *Plain text (.txt)* is the device's output with colours and cursor codes removed.
- Chrome on Linux has Web Bluetooth off by default: open `chrome://flags/#enable-web-bluetooth`, set it to Enabled, relaunch. The page says so when it is needed.

## Develop, build and deploy
SvelteKit (Svelte 5) and TypeScript. **The site is built on your machine and committed with the source; GitHub only publishes it** (no `npm install` or build runs on GitHub). Needs Node 24.

```bash
npm install
npm run dev       # local development server
npm run check     # type check
npm test          # node:test on the pure modules in src/lib
npm run build     # compile the static site into site/ (one index.html, script and styles inlined)
npm run preview   # serve the production build locally
npm run verify    # check site/ is complete and was built from the current sources
npm run deploy    # check + test + build + verify, then `git add site` (stages only; it never commits or pushes)
```

**Release procedure.** Edit the source, run `npm run deploy`, review `git status`, then commit the source and `site/` together and push to `master`. The *Pages* workflow publishes `site/` as it is (it triggers only when `site/` or the workflow changes).

**Directories.** `src/` and `static/` are the source (`src/lib/` the logic and its tests' subjects, `src/lib/components/` the parts of the page, `src/routes/+page.svelte` the page). `site/` is the generated website: do not edit it by hand, rebuild it. (`docs/` holds project documentation, so the site is not published from there.)

**GitHub settings (once).** Settings > Pages > Build and deployment > Source: **GitHub Actions**; tick **Enforce HTTPS**. Published at https://product-design-lab.github.io/pdl-web-console/ (HTTPS is required for Bluetooth and USB on any address except localhost).

**Base path.** All links are relative and the page routes by `#`, so the same files work from a file, from `localhost` and under `/pdl-web-console/`.

**Known limitations and troubleshooting.**
- If you change a source file and forget to rebuild, the published site is stale. `npm run verify` (also part of `npm run deploy`) fails when `site/` does not match the sources; it is a local check, GitHub does not run it.
- Merge conflicts in `site/` are resolved by rebuilding (`npm run build`), never by hand.
- Any address after `#` other than the start page shows "404 Not Found": the console has one page.
- Bluetooth and USB were not tested against hardware as part of this setup.


Not here on purpose: lessons, simulation, per-product profiles, ssh/pty shells, a Python bridge.
