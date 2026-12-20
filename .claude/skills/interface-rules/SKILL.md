---
name: interface-rules
description: The owner's interface decisions for the web console and the accessibility rules that came with them. Use before changing the connect card, title bar, menus, terminal, fonts or any visible text, so a settled decision is not reopened.
---

# Interface rules

**Owner's preferences**
- **Less text.** Do not add explanatory sentences, notes or labels to the page. Remove words before adding them; the connect card is a heading and three buttons (Bluetooth, USB cable, Replay).
- **No pop-up windows for choices.** Bluetooth opens a list inside the same card, with "+ Add a device…" as the last row. With nothing remembered it calls Chrome's chooser straight away.
- **Theme stays on its own button** (no gear or settings menu). Save stays visible in the title bar. Battery is its own menu, greyed out when unreported.
- **Words become icons on narrow screens** (Save, status, Disconnect, the word "Battery"), never a second row of controls at 390 px.
- **Device facts come from the device** and are shown in the device-name menu, each with its label (Name, Manufacturer, Model, Firmware). Nothing about the device is built into the page.
- **Disconnect** is red with an icon and asks nothing. **Cancel** works at every moment of a connection.
- **Footer** is one small grey line: copyright, AGPL-3.0 source link, version (from `package.json`).
- **Fonts:** Geist for the interface, JetBrains Mono for the terminal, no ligatures. Font and size options are in `TODO.md`.

**Accessibility rules that must keep holding**
- Menus are `<details>`; Escape closes them and returns focus to their button; clicking elsewhere closes them.
- One polite live region for the connection; the running timer is `aria-hidden`; the status word and the Save "not saved yet" mark are spoken, not only drawn.
- Tab goes to the device, so Shift+Tab leaves the terminal. The full-screen dashboard (alternate screen) is not read out.
- Touch targets 44 px (28 px with a pointer); text and all 16 terminal colours at least 4.5:1 in every theme (`tests/themes.test.ts`).
- Nothing is conveyed by colour alone.
