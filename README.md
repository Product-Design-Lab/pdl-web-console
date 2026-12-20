# PDL Web Console

A console for any device over **Bluetooth UART** or **USB serial**, in one HTML file. Open `web-console.html` in Chrome or Edge, press **Bluetooth** or **USB cable**, and type. No install, no server, no Python. The page knows nothing about any product.

## Use it
- **Bluetooth.** Pick any device from the browser's list. The page uses three services: Nordic UART (the console), Device Information and Battery. The header shows the manufacturer, model, firmware version and battery level when the device has them. A device without Nordic UART is refused with a message.
- **USB cable.** The defaults are the nRF ones (115200 baud, 8 data bits, no parity, 1 stop bit). Change them under **USB settings** on the connect screen.
- **Lost or ended links.** A banner offers **Reconnect** (same device) or **New connection**. The terminal keeps what was on screen.
- **Touch keys** (Esc, Tab, arrows, ^C) appear on touch screens and narrow windows.
- **Light and dark** follow the system; the button at the right edge overrides it.
- **Save.** *Recording (.cast)* is every byte received and every key typed with its time, in asciinema's "asciicast v2" text format: it replays full-screen programs such as `top` exactly, and new event kinds can be added later without breaking old files. *Plain text (.txt)* is the device's output with colours and cursor codes removed.
- Chrome on Linux has Web Bluetooth off by default: open `chrome://flags/#enable-web-bluetooth`, set it to Enabled, relaunch. The page says so when it is needed.

## Develop
```bash
npm test        # node:test, no dependencies
npm run build   # src/ + vendor/ -> web-console.html
```
`src/recording.js` (recording and text export), `src/help.js` (messages), `src/links.js` (Bluetooth and serial behind one interface), `src/app.js` (page). xterm.js is vendored in `vendor/`, so the file works offline.

Not here on purpose: lessons, simulation, per-product profiles, ssh/pty shells, a Python bridge.
