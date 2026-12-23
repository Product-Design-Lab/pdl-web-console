---
name: interface-rules
description: The owner's interface decisions for the web console and the accessibility rules that came with them. Use before changing the connect card, title bar, menus, terminal, update card, fonts or any visible text, so a settled decision is not reopened.
---

# Interface rules

**Owner's preferences**
- **Less text.** Do not add explanatory sentences, notes or labels to the page. Remove words before adding them; the connect card is a heading, two connection buttons with icons (Bluetooth, USB cable) and, below a line, a quiet **Open a recording** (play icon): a recording is not a connection, so it is kept apart.
- **Sentence case** on buttons and links: "Cancel", "Try again", "Choose another device", "Connection details", "Add a device".
- **No pop-up windows for choices.** Bluetooth opens a list inside the same card, with "Add a device" (a plus icon, no "…") as the last row. Under each name: the serial number when the device reports one, and when it was last used, so two devices of one name can be told apart. With nothing remembered it calls Chrome's chooser straight away.
- **Theme stays on its own button** (no gear or settings menu). Save stays visible in the title bar. **Battery is a reading, not a menu** (icon and percentage), greyed out when unreported.
- **Words become icons on narrow screens** (Save, Update, status, Disconnect, the word "Battery"), never a second row of controls at 390 px.
- **Device facts come from the device** and are shown in the device-name menu, each with its label (Name, Manufacturer, Model, Serial number, Firmware). Nothing about the device is built into the page.
- **Disconnect** is red with an icon and asks nothing. **Cancel** works at every moment of a connection.
- **A lost link greys the terminal** (what is on screen is history, not a live prompt; no cursor). The status shows the red symbol and "Connection lost", with no "!".
- **Firmware update is a card over the terminal**, the owner's choice over a progress bar or progress in the title bar. Its Update button sits next to Save and appears only when the device offers the update service; over USB serial, where the page cannot tell, it appears on every connection and the update's first packet finds out (the owner's choice, 2026-12-22). While it sends or waits for the restart it cannot be closed, only stopped (Stop, Stop waiting). A file can be dropped anywhere on the page.
- **The first screen is always the same**: Bluetooth, USB cable, Open a recording (the owner, 2026-12-24). That Bluetooth is off or missing is said only after **Bluetooth** is clicked, on a card of its own with a title and **Back** (Escape too), like the failure card. Only what stops everything (wrong or old browser, page not secure, no USB serial) is said at once.
- **Bluetooth off in Chrome or Edge on Linux** (each its own setting, words and clip) gets a short silent clip of the setting being turned on (the owner's idea, 2026-12-24) under one line of words and the address with Copy, since a page cannot open `chrome://` or `edge://`. Only there: anywhere else the clip would show the wrong fix. It can be paused, and with reduced motion it does not start by itself and rests on its last step. It is a video (H.264), not a GIF: the owner compared both (2026-12-24).
- **A failed Bluetooth attempt has its own card** in place of the connect card (not inside it): why, **Try again**, **Choose another device**, **Back** (Escape too). On desktop Linux, when pairing failed or the link would not open (a stale pairing on one side looks like that), it also offers **Download pairing script** and the command that runs it (`bash ~/Downloads/pair-linux.sh`) with **Copy**. The pairing hint shown while connecting can be closed (×). The script is the same for every device (a live list of the named devices nearby, arrows and Enter, no fixed wait) and asks for the passkey itself, never the page. The page never tries again by itself while that card is open (not on a timer, not on returning to the window), so it never competes with the script for the device: the person presses **Try again**.
- **After Disconnect on desktop Linux** the connect card shows one line ("Linux keeps the Bluetooth link open. To close it:"), the command that disconnects that device by name, **Copy**, and a × to close it (owner's choice, 2026-12-22): Chrome leaves the link up there, so the device would not see the page leave. Gone on the next connection.
- **No known console service** (the owner's idea, 2026-12-24): the failure card asks for the **Service UUID** with **Connect** in place of Try again, which could not help, and says where to find it: the script's `services` list on Linux, Chrome's Bluetooth page elsewhere. A website that embeds the console gives it in the address, so its users never see this.
- **Footer** is one small grey line: copyright, AGPL-3.0 source link, version (from `package.json`).
- **Fonts:** Geist for the interface, JetBrains Mono for the terminal, no ligatures. Font and size options are in `TODO.md`.

**Accessibility rules that must keep holding**
- Menus are `<details>`; Escape closes them and returns focus to their button; clicking elsewhere closes them.
- One polite live region for the connection; the running timer is `aria-hidden`; the status word and the Save "not saved yet" mark are spoken, not only drawn. The update card has its own polite region, and only one of the two may speak at a time.
- The update card moves focus to each state's main button (or its heading) only when the state changes, not on every redraw; Escape closes it when it is not busy.
- Tab goes to the device, so Shift+Tab leaves the terminal. The full-screen dashboard (alternate screen) is not read out.
- Touch targets 44 px (28 px with a pointer); text and all 16 terminal colours at least 4.5:1, status symbols 3:1, in every theme (`tests/themes.test.ts`, `tests/contrast.test.ts`).
- Nothing is conveyed by colour alone.
