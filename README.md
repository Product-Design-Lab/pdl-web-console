# PDL Web Console

A console for any device over **Bluetooth UART** or **USB serial**, in one HTML file. Open the page in Chrome or Edge (https://product-design-lab.github.io/pdl-web-console/), press **Bluetooth** or **USB cable**, and type. No install, no server, no Python. The page knows nothing about any product, and makes no network requests.

![Connecting to a device, typing a command and opening the device information](docs/images/connect.gif)

*The pictures in this file are made by `npm run screenshots` from a simulated device, so they never go out of date. See [Pictures](#pictures).*

## Connect

| | |
|---|---|
| ![The start screen: Bluetooth, USB cable, Open a recording](docs/images/start.png) | **Bluetooth** and **USB cable** connect. Below a line, **Open a recording** plays back a saved one, with no device. |
| ![Remembered devices in a list inside the card](docs/images/bluetooth-list.png) | **Remembered devices.** With none remembered, Bluetooth opens Chrome's own device list straight away (a page cannot restyle it, and devices with no name are left out). Otherwise it opens this list in the same card: × forgets a device and **Add a device** opens Chrome's list. Under each name: the serial number (when the device reports one in Device Information) and when it was last used, so devices with the same name can be told apart. One device that Chrome gave a new id is merged back into one row by its serial number; rows only the page remembers are dropped after 90 days unused. The page remembers the last 8 devices it connected to, in this browser. |
| ![The connecting screen with a spinner, the phase, the elapsed time and Cancel](docs/images/connecting.png) | **Connecting.** The phase, the elapsed time, help when a step is slow (including pairing help) and **Cancel**, which works at every moment. **Connection details** holds the timestamped log. A failed attempt gets its own card: why, in plain words, with **Try again**, **Choose another device** and **Back** (or Esc); on Linux, when pairing failed or the link would not open, it also offers the pairing script and the command that runs it. Screen readers hear phase changes only, never the timer. |

**USB cable** first opens a small settings window; the defaults are the common embedded ones (115200 baud, 8 data bits, no parity, 1 stop bit). Bluetooth needs a device with the standard UART console service; it also reads the Device Information and Battery services when the device has them. A device without the console service is refused with a message.

## Use the console

![A terminal session with the title bar: device name, battery, Save, status, Disconnect and theme](docs/images/connected.png)

A shell prints its prompt only when it receives input. If the device sends nothing by itself in the first 1.2 seconds, the page sends one Enter so the prompt appears; a device that talks on its own is left alone.

| | |
|---|---|
| ![The device name opened to show name, manufacturer, model and firmware](docs/images/device-info.png) | **Device information.** The name opens a list of what the device reports about itself (name, manufacturer, model, firmware). Only reported values are shown; a device that reports nothing gets a plain title. |
| ![The connection status panel](docs/images/status.png) | **Status.** The Bluetooth symbol or plug and "Connected". The panel shows transport, device, signal, time connected, last activity and data in (↓) and out (↑); unknown values are left out. |
| ![The Save menu with the size of each file](docs/images/save.png) | **Save** (after a connection; it stays until the next one starts). The menu shows the size of each file. Saving clears the "(not saved yet)" mark that screen readers hear and shows a short "saved" note. |
| ![The theme menu: System, Light, Dark, Aubergine](docs/images/theme-menu.png) | **Theme.** System, Light, Dark or Aubergine. |

**Disconnect** keeps the recording. When a link drops, a banner offers **Reconnect** (same device) or **New connection**, and the terminal keeps what was on screen. Escape closes any menu and puts focus back on its button.

### The two save formats
- **Recording (.cast)** is every byte received and every key typed, with its time, in asciinema's "asciicast v2" format. It replays full-screen programs such as `top` exactly, and any asciicast player can open it.
- **Plain text (.txt)** is only the device's output with colours and cursor codes removed. Use it to paste into a ticket or an email, or to search and compare. It cannot be replayed.

## Update the firmware

A device that offers the standard MCUmgr update service (SMP, used by Zephyr and MCUboot devices) gets an **Update** button next to Save. It opens a card over the terminal; the same Bluetooth link carries the update.

| | |
|---|---|
| ![The drop area, which also opens the file picker](docs/images/update-choose.png) | **Choose.** Click the drop area to pick a file, or drop the file anywhere on the page (a dashed layer shows the window is the target; the browser never opens or downloads it). The file is the `dfu_application.zip` that the nRF Connect SDK builds, or the signed MCUboot image itself. A device with two slots that runs from either (direct XIP) needs one image per slot: the SDK's zip holds both, or choose the two `.bin` files together. |
| ![The chosen file with its version and size, and Install](docs/images/update-ready.png) | **Ready.** The file, its version and size. A file that is cut off or damaged is refused here, and images of different versions are flagged, and so is a version that is the same as or older than the one the device runs (a device that boots the newest image keeps its own then). **Install** sends it. |
| ![Sending with a percentage, progress and time left](docs/images/update-sending.png) | **Sending.** Percentage, amount sent and time left. **Stop** works until the upload is complete; nothing is installed before that. On a two-slot device the page asks which slot is running and sends the image for the other one: the zip's `manifest.json` says which is which, and loose images carry their slot's address. If the device still refuses an image before taking any data, the page tries the other. |
| ![The new version is running](docs/images/update-done.png) | **Done.** The device restarts, the page connects again, confirms the new image and shows the version now running and the one before. If the device went back to the old version, the card says so; if the link dropped it says nothing was installed and offers **Try again**. After 45 s it says it is still waiting; after 3 minutes it stops, and **Try again** then only connects and checks the version, without sending the image again. |

The page cannot see the link's packet size, so it sends 192 bytes at a time and halves that when the device stops answering. The device checks the image's signature itself; the page only checks that the file is whole.

**Over USB, to a bootloader that takes Nordic's legacy serial DFU** (such as the Adafruit nRF52 bootloader): put the device into its update mode (its own command or button), connect to the port it then offers with **USB cable**, press **Update** and choose the legacy DFU package (`.zip` with `application.bin` and `application.dat`, as nrfutil and adafruit-nrfutil make it). Over USB the page cannot see whether the port is an update mode, so the Update button is there on every USB connection; on a console the first packet goes unanswered and the card says the device is not in its update mode. Chrome does not let pages use the legacy DFU service over Bluetooth, and on current Linux it refuses to save onto a bootloader's USB drive, so serial is the way in Chrome.

## Light, dark and small screens

![The same session in the light, dark and aubergine themes](docs/images/themes.png)

![A phone-sized window: icons instead of words, and touch keys for Esc, Tab, arrows and ^C](docs/images/phone.png)

On a narrow window the words in the title bar become icons, and touch keys (Esc, Tab, arrows, ^C) appear. Touch screens get them too.

## Replay

![Replaying a recording with play, a timeline and speed](docs/images/replay.png)

**Open a recording** takes a `.cast` file (one this console saved, or any asciicast v2 file) and plays it in the terminal like a video: play/pause, a draggable timeline, the time and a speed from 0.5× to 8×. Space plays and pauses, the arrows jump 5 seconds, and notes in the recording (such as "connection lost") show beside the controls. **Close replay** returns to the start screen.

**Chrome on Linux** has Web Bluetooth off by default: open `chrome://flags/#enable-web-bluetooth`, set it to Enabled, relaunch. **Edge on Linux** has no setting named for Bluetooth; `edge://flags/#enable-experimental-web-platform-features` turns it on (and other unfinished web features with it). When one is needed, clicking **Bluetooth** shows that address with **Copy** and a short clip of the steps.

**Pairing on Linux.** A device that asks for a passkey may get no passkey box on a Linux desktop (the box comes from the desktop's Bluetooth agent, and not every desktop has one), and the connection then times out. A browser cannot type the passkey, so pair the device once outside the browser; the console then connects without asking.

1. **In the Bluetooth settings** (GNOME Settings, KDE's Bluetooth panel, or Blueman): choose the device and enter its passkey there.
2. **With the pairing script**, when there is no Bluetooth settings app or it shows no passkey box. It needs only BlueZ (`bluetoothctl`). When pairing fails on Linux, the console's failure card offers **Download pairing script** and the command that runs it, with **Copy**:
   ```
   bash ~/Downloads/pair-linux.sh
   ```
   (`bash` runs it as downloaded: browsers never save a download as executable, so `./pair-linux.sh` would be refused.) The script is also served on its own as [`pair-linux.sh`](https://product-design-lab.github.io/pdl-web-console/pair-linux.sh) (source: `src/lib/pair-linux.sh`). It is the same for every device: it lists the named Bluetooth devices nearby as they are found (no waiting: pick with the arrow keys and Enter as soon as yours shows, or q to stop), pairs the one you choose and asks for the passkey in the terminal when the device wants it (or shows the number to type or compare). The console never asks for the passkey. If the computer is already paired with the device it offers to remove that pairing first, the usual reason a paired device stops answering. Give an address (`bash pair-linux.sh AA:BB:CC:DD:EE:FF`) to skip the list.

**A console service of its own.** The console looks for the Nordic UART Service. When a device does not have it, the failure card asks for the **Service UUID** of the one it uses (`ffe0`, `0xffe0` or the full form) and connects through that; Chrome shows its device list once more, because a page may only use the services it named when the device was chosen. The service must have one characteristic that notifies and one that can be written (or one that does both); the console tells them apart itself. A UUID that worked is remembered. To find it:

- **On Linux**, `bash ~/Downloads/pair-linux.sh services` lists the devices nearby, connects to the one you choose (asking for the passkey if the device wants it) and lists its services, the ones that may carry a console first. Enter copies a UUID (with `wl-copy`, `xclip` or `xsel`; without one of them, select it with the mouse).
- **On Windows and macOS**, Chrome shows a device's services at `chrome://bluetooth-internals/#devices`.

**For websites that embed the console:** give the UUID in the address, and nobody is asked. Repeat `service` when your devices differ; these are tried before the Nordic one.

```html
<iframe src="https://product-design-lab.github.io/pdl-web-console/?service=0000ffe0-0000-1000-8000-00805f9b34fb" allow="bluetooth; serial"></iframe>
```

By hand, the same pairing is `bluetoothctl`, then `agent KeyboardDisplay`, `default-agent`, `scan on`, `pair <address>`, the passkey, `quit`; `bluetoothctl remove <address>` removes an old pairing.

**Disconnect on Linux** leaves the Bluetooth link open: Chrome lets go of the device, but BlueZ keeps it connected, so the device does not notice the console has gone. After Disconnect the console shows the command that ends that link (it disconnects the device of that name only), with **Copy**.

## Pictures

`npm run screenshots` rebuilds every picture in `docs/images/` (and so this file) from the built page in `site/`. Headless Chrome runs the real page against a simulated device (`scripts/screenshots/demo-device.js`: made-up name and manufacturer, a small shell with `help`, `version`, `battery` and `uptime`), clicks through it and saves the images; Python with Pillow joins the frames into the GIF and the theme comparison. Run `npm run deploy` first so `site/` is current, then `npm run screenshots`, and commit the changed images. It needs Chrome (set `CHROME=/path/to/chrome` if it is not at `/usr/bin/google-chrome`).

## Develop, build and deploy
SvelteKit (Svelte 5) and TypeScript. **The site is built on your machine and committed with the source; GitHub only publishes it** (no `npm install` or build runs on GitHub). Needs Node 24.

```bash
npm install
npm run dev       # local development server
npm run check     # type check
npm test          # node:test on the pure modules in src/lib, and the Linux pairing script against a fake BlueZ (needs python3 for the terminal)
npm run build     # compile the static site into site/ (one index.html, script and styles inlined)
npm run preview   # serve the production build locally
npm run verify    # check site/ is complete and was built from the current sources
npm run smoke     # open a fresh dev server and the built site/ in headless Chrome: the page must start and its cards work (needs Chrome)
npm run e2e       # the connection flows of the built site/ in headless Chrome, with a simulated device that connects, needs pairing, refuses the link, stalls, ...
npm run deploy    # check + test + build + verify + smoke + e2e, then `git add site` (stages only; it never commits or pushes)
HW_ADDR=AA:BB:CC:DD:EE:FF HW_PASSKEY=123456 npm run test:hardware   # Linux: a real device, real BlueZ and a real Chrome window; it unpairs the device and pairs it again
npm run screenshots   # rebuild the pictures in docs/images/ for this README (needs Chrome and Python with Pillow)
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

## Accessibility
- Terminal output is available to screen readers (xterm's screen-reader mode). The full-screen dashboard (`top`, which uses the alternate screen) is redrawn every second, so it is not read out; the console is described as a live dashboard instead, and Q or Control C leaves it.
- Tab is sent to the device (shell completion), so **Shift+Tab** leaves the console for keyboard users.
- All 16 terminal text colours reach 4.5:1 on their background in every theme (`tests/themes.test.ts`). "Black" on dark themes and "white" on the light theme are mid grey for that reason.
- Output that the device itself lays out (the width of `help` and `top`, the wording of `probe`) comes from the device, not from this page.

## Roadmap: embed in other web apps

**Feature request.** Let another web app embed the console beside its own content (for example a tutorial on the left and the console on the right), run commands on the device, read the replies and check them, and guide the user, or with their consent take control, to complete tasks.

**Requirements**
- A plain embed works with an `<iframe allow="bluetooth; serial">` today; no changes needed.
- An embed mode (`?embed=1`): no footer, a slim header, fills its container, options for theme and read-only.
- A message API between host and console, with request ids and a version handshake: `run(cmd, { until, expect, timeout })` returns the output, `send`, `clear`, and events for connection state, output and user input.
- Guide actions: highlight a control, show a caption, prefill the command line without running it.
- Control modes the user can see and change: **Watch** (host reads), **Guide** (host highlights and prefills), **Drive** (host runs commands).
- Safety: the host's origin must be on an allowlist; Drive mode needs the user's consent each session, a visible banner with a **Stop** button, a required list of allowed commands, a click to confirm any command marked dangerous, and host-sent commands marked in recordings.
- The user always chooses the device themselves: browsers require a real click for the Bluetooth and USB choosers.
- A small `<pdl-console>` element that wraps the iframe and the messages, a guide, and a demo page (tutorial left, console right, simulated device).

**Not planned:** turning the app into a Svelte component or npm package. It relies on page-level styles and key handling, and the iframe already isolates it.

**Progress** (update the status as work lands)

| # | Step | Status |
|---|---|---|
| 1 | Plain iframe embed (`allow="bluetooth; serial"`), the console service named with `?service=UUID` | Works; tried on a bare test page on another site, over Bluetooth |
| 2 | Embed mode and options | Not started |
| 3 | Message layer: ids, origin allowlist, handshake | Not started |
| 4 | `run`, prompt detection, output events | Not started |
| 5 | Modes, consent banner, Stop, command allowlist | Not started |
| 6 | Highlight, caption, prefill | Not started |
| 7 | `<pdl-console>` element, guide, demo page | Not started |

```mermaid
flowchart LR
  A["1 Plain iframe<br/>works today"]:::done --> B["2 Embed mode"]:::todo
  B --> C["3 Message layer"]:::todo
  C --> D["4 run + output"]:::todo
  C --> F["6 Guide actions"]:::todo
  D --> E["5 Modes + safety"]:::todo
  F --> E
  E --> G["7 Element, guide, demo"]:::todo
  classDef done fill:#d1f2d9,stroke:#1a7f37,color:#0b3d1a
  classDef todo fill:#eee,stroke:#8e8e93,color:#333
```

Green is done, grey is not started. The README table and this graph are updated together.

## Fonts
Geist (interface) and JetBrains Mono (terminal, ligatures off so the device's characters show as sent), both under the SIL Open Font License (`src/fonts/OFL-*.txt`). Only the Latin letters are included, and they are built into `index.html` (no font server, the page stays one file; `npm run verify` checks this). Anything else (for example Chinese) comes from fonts on the computer; with Sarasa Mono SC installed, Chinese lines up with the terminal's cells. The terminal measures its cells again once the font has loaded.

## Licence

Copyright © Product Design Lab. Licensed under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`). You may use, study, change and share this console. If you distribute a modified version, or let people use one over a network, you must offer them the source of your changes under the same licence. For use that the AGPL does not fit (for example inside a closed commercial product), contact Product Design Lab through its website for a separate commercial licence.

The page bundles the two fonts above, [xterm.js](https://github.com/xtermjs/xterm.js) and its fit add-on (MIT) and Svelte (MIT). The build tools are MIT, Apache-2.0, MPL-2.0, ISC or BSD-3-Clause; all are compatible with the AGPL.
