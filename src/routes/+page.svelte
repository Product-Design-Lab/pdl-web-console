<script lang="ts">
  import { tick } from "svelte";
  import Terminal from "#lib/components/Terminal.svelte";
  import ConnectCard from "#lib/components/ConnectCard.svelte";
  import { createRecorder } from "#lib/recording";
  import { availabilityNotes, bluetoothProblem, describeError } from "#lib/help";
  import { NoConsoleError, servicesFromAddress, loadServices, saveService, serviceAdvice } from "#lib/service";
  import { NUS_SERVICE, BleLink, SerialLink, SERIAL_DEFAULTS, type Link, type DeviceInfo } from "#lib/links";
  import { THEMES, KEYS } from "#lib/themes";
  import ReplayBar from "#lib/components/ReplayBar.svelte";
  import UpdateCard from "#lib/components/UpdateCard.svelte";
  import BluetoothTrouble from "#lib/components/BluetoothTrouble.svelte";
  import BleFailure from "#lib/components/BleFailure.svelte";
  import { readUpdate, forDevice, type UpdateImage } from "#lib/updatepkg";
  import { readLegacyPackage, legacyInstall, legacyReset, StaleSessionError, LegacyRefusedError, type LegacyPackage } from "#lib/legacydfu";
  import { serialInstall, NoBootloaderError } from "#lib/serialdfu";
  import { isBusy, takesFile, ProgressMeter, errorState, revertedState, type UpdateState } from "#lib/updatecard";
  import { SmpClient } from "#lib/smp";
  import { listImages } from "#lib/ota";
  import { send as sendUpdate, awaitReturn, check as checkUpdate, RefusedError, NoRestartError, type UpdateHooks, type Progress, type Sent } from "#lib/update";
  import { parseCast, createReplay, formatTime } from "#lib/replay";
  import { barsFor, SIGNAL_MAX_AGE_S } from "#lib/signal";
  import { failedWhilePairing, pairingText, isDesktopLinux, disconnectCommand, browserLinks, linkFailed, LINUX_LINK_TEXT } from "#lib/help";
  import pairTemplate from "../lib/pair-linux.sh?raw";
  import { statusView, SAVE_CHOICES, THEME_CHOICES, savedMessage, connectionDetails, deviceRows, formatBytes, type Status, type Transport } from "#lib/session";
  import { loadHistory, remember, forgetEntry, mergeKnown, type KnownEntry } from "#lib/history";

  const encoder = new TextEncoder();
  const rec = createRecorder();

  let term = $state() as ReturnType<typeof Terminal>;   // the Terminal component (bound once the page is mounted)
  let link = $state<Link | null>(null);                // the current link (kept after a drop so Reconnect can reuse it)
  let unsaved = $state(false);    // there is recorded data that was not saved
  let savedNote = $state(""), savedTimer: ReturnType<typeof setTimeout> | undefined;   // "Recording saved", shown for a few seconds
  let connectedAt = $state<number | null>(null), lastActivityAt = $state<number | null>(null), bytesIn = $state(0), bytesOut = $state(0);
  let pending: Link | null = null;             // the link being opened right now, so Cancel can stop it
  let attemptId = 0;                           // each attempt has a number; Cancel moves on, and whatever the browser still reports for an older attempt is ignored
  let resumeTo: Status | null = null;          // where Cancel goes back to when the attempt was a Reconnect

  let status = $state<Status>("idle");
  let upd = $state<UpdateState | null>(null);   // the firmware update card, when one is open
  let legacyDropExpected = $state(false);   // a device in update mode leaves the link when it resets or starts its new firmware
  let devName = $state("Web Console");
  let devInfo = $state("");
  let devAttrs = $state<DeviceInfo>({});   // what the connected device reports about itself
  let titleOpen = $state(false), titleMenu = $state<HTMLDetailsElement>();
  const attrRows = $derived(status === "connected" || status === "lost" ? deviceRows(devAttrs, devName) : []);
  let battery = $state<number | null>(null);
  let noticeText = $state("");
  let help = $state<string[]>([]);
  let canSave = $state(false);   // true from the moment a device is connected until the next connection starts
  let saveOpen = $state(false);
  let width = $state(innerWidth);
  let serial = $state({ ...SERIAL_DEFAULTS });
  /* the connection log: one line per step with the time since the attempt began, plus a live "waiting" counter */
  type LogLine = { at: number; text: string };
  let log = $state<LogLine[]>([]);
  let attempt = $state<"ble" | "serial">("ble");
  let cancellable = $state(false);   // an attempt is under way: Cancel is shown from the first moment, even while the browser's own list is open
  let failed = $state(false);        // the last attempt failed: keep its log visible on the start screen
  let nowMs = $state(performance.now());
  let attemptName = $state<string | null>(null);                            // the device being connected, once known
  let linger = $state<string | null>(null);   // after Disconnect on Linux: the command that ends the Bluetooth link Chrome leaves open
  let failure = $state<{ name: string | null; text: string; pairScript?: boolean; service?: string } | null>(null);   // a Bluetooth attempt that failed: shown with Try Again, or (service: what its field holds) asking for the UUID of the console service
  let retryLink = $state.raw<BleLink | null>(null);
  let startedAt = $state(0), lastLineAt = $state(0);
  let ticker: ReturnType<typeof setInterval> | undefined;
  function logStart() { cancellable = true; log = []; failed = false; failure = null; attemptName = null; startedAt = lastLineAt = performance.now(); nowMs = startedAt; clearInterval(ticker); ticker = setInterval(() => { nowMs = performance.now(); }, 200); }
  function logLine(text: string) { const t = performance.now(); log.push({ at: (t - startedAt) / 1000, text }); lastLineAt = t; }
  function logStop() { clearInterval(ticker); ticker = undefined; }

  /* signal strength: only Bluetooth, and only when the browser reports one */
  let signal = $state<{ dbm: number; at: number } | null>(null);
  let clock = $state(Date.now());
  setInterval(() => { clock = Date.now(); }, 2000);
  const signalNow = $derived(signal && (clock - signal.at) / 1000 <= SIGNAL_MAX_AGE_S ? signal.dbm : null);
  let statusOpen = $state(false), statusMenu = $state<HTMLDetailsElement>();

  /* the Bluetooth services that may carry the console: the embedding website's (?service=UUID), the usual one, then the person's */
  const hostServices = servicesFromAddress(location.search);
  let entered: string | null = null;   // the UUID given on the failure card
  function useServices() { BleLink.services = [...new Set([...hostServices.services, NUS_SERVICE, ...(entered ? [entered] : []), ...loadServices(localStorage)])]; }
  useServices();

  let known = $state<KnownEntry[]>([]);   // devices connected to before: from the browser's memory and this page's own history
  let granted = new Map<string, BleLink>();
  async function loadKnown() {
    const links = await BleLink.known();
    granted = new Map(links.map(l => [l.id, l]));
    known = mergeKnown(loadHistory(localStorage), links.map(l => ({ id: l.id, name: l.name })));
  }
  loadKnown();

  /* ---- theme: follows the system until the toggle is used ---- */
  const media = matchMedia("(prefers-color-scheme: dark)");
  let systemDark = $state(media.matches);
  media.addEventListener("change", () => { systemDark = media.matches; });
  let chosen = $state((() => { try { const t = localStorage.getItem("theme"); return THEME_CHOICES.some(c => c.id === t) ? (t as string) : "system"; } catch (_) { return "system"; } })());
  const scheme = $derived<"light" | "dark" | "aubergine">(chosen === "system" ? (systemDark ? "dark" : "light") : (chosen as "light" | "dark" | "aubergine"));   // light | dark | aubergine
  $effect(() => { if (chosen === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = chosen; });
  let themeOpen = $state(false), themeMenu = $state<HTMLDetailsElement>();
  function pickTheme(id: string) {
    chosen = id; themeOpen = false;
    try { localStorage.setItem("theme", id); } catch (_) {}
    themeMenu?.querySelector("summary")?.focus();
  }

  const transport = $derived<Transport>(status === "idle" || status === "replay" || status === "connecting" ? null : attempt === "serial" ? "usb" : "ble");
  const view = $derived(statusView(status, transport));
  const details = $derived(connectionDetails({ transport, name: devName, signalDbm: signalNow, connectedAt, lastActivityAt, bytesIn, bytesOut, now: clock }));
  const showConnect = $derived(status === "idle" || status === "connecting");
  const dropped = $derived(status === "lost" && !isBusy(upd) && !legacyDropExpected);   // a device leaving update mode to start its new firmware is not a lost connection
  const showKeys = $derived(status === "connected" && (matchMedia("(pointer: coarse)").matches || width <= 700));
  const canBle = !!navigator.bluetooth, canSerial = !!navigator.serial;

  $effect(() => { document.title = status === "idle" ? "Web Console" : devName + " – Web Console"; });

  function setStatus(s: Status) {
    status = s;
    if (s === "connected") { connectedAt = Date.now(); term.fit(); tick().then(() => { term.fit(); term.focus(); }); }   // the console becomes reachable once the connect card is gone
    if (s === "idle") { devName = "Web Console"; devInfo = ""; devAttrs = {}; battery = null; }
  }
  function note(text: string) { help = [text]; }

  /* ---- what this browser can do ---- */
  const downloads = browserLinks(navigator.userAgent);   // not empty only when the browser is not Chrome or Edge, or too old
  const bleProblem = bluetoothProblem(navigator, { ua: navigator.userAgent, secure: window.isSecureContext });   // why this browser has no Bluetooth: said only after Bluetooth is clicked
  let bleTrouble = $state(false);   // its card is open, in place of the connect card
  help = [...availabilityNotes(navigator, { ua: navigator.userAgent, platform: navigator.platform, secure: window.isSecureContext }),
    ...(hostServices.invalid ? ["The service UUID in this page's address is not valid."] : [])];

  /* ---- terminal ---- */
  function send(text: string) {
    if (!link || status !== "connected" || (updRunning && link instanceof SerialLink)) return;   // keystrokes would land in the middle of a serial update
    rec.input(text); unsaved = true; bytesOut += text.length; lastActivityAt = Date.now();
    link.write(encoder.encode(text)).catch(e => note("Could not send: " + e.message));
  }
  function onResize({ cols, rows }: { cols: number; rows: number }) { if (status !== "replay" && (rec.count || link)) rec.resize(cols, rows); }

  /* ---- connecting ---- */
  function showInfo(info: DeviceInfo) {
    devAttrs = info;
    battery = typeof info.battery === "number" ? info.battery : null;
    if (info.serial && link instanceof BleLink) remember(localStorage, { id: link.id, name: link.name, serial: info.serial });   // lets two devices of one name be told apart, and merges one device that came back under a new id
  }

  /* A shell prints its prompt only when it receives input. If the device says nothing by itself after connecting,
   * send one Enter so the prompt appears. A device that does talk on its own is left alone. */
  const QUIET_MS = 1200;
  let heard = false;
  function wakeIfSilent(l: Link) {
    heard = false;
    setTimeout(() => { if (!heard && link === l && status === "connected") send("\r"); }, QUIET_MS);
  }

  async function openLink(l: Link, resuming: boolean, id: number): Promise<boolean> {
    const previous = status;
    resumeTo = resuming ? previous : null;
    setStatus("connecting");
    help = [];
    l.onData = bytes => { heard = true; rec.out(bytes); term.write(bytes); unsaved = true; bytesIn += bytes.length; lastActivityAt = Date.now(); };
    l.onLog = logLine;
    signal = null;
    if (l instanceof BleLink) l.onSignal = dbm => { signal = { dbm, at: Date.now() }; clock = Date.now(); };
    l.onInfo = showInfo;
    l.onClose = () => {   // a USB unplug can report twice (the port event and the read loop): the second is ignored
      if (link !== l || (status !== "connected" && status !== "connecting")) return;
      rec.marker("connection lost"); noticeText = "The connection was lost. The device may be off or out of range."; setStatus("lost");   // the banner waits while an update is busy or the device was expected to leave (dropped)
    };
    pending = l; cancellable = true;
    try { await l.open(); }
    catch (e) {
      if (id !== attemptId) return false;   // Cancel already put the screen back; the failure it caused is not an error
      pending = null; cancellable = false; logStop();
      setStatus(resuming ? previous : "idle");
      throw e;
    }
    if (id !== attemptId) { try { await l.close(); } catch (_) {} return false; }   // it connected after the person cancelled: drop it
    pending = null; cancellable = false;
    if (l instanceof BleLink) remember(localStorage, { id: l.id, name: l.name, serial: l.info.serial });
    if (l instanceof BleLink && l.service && l.service === entered) { saveService(localStorage, entered); useServices(); }
    link = l;
    devName = l.name;
    if (resuming) rec.marker("reconnected");
    canSave = true;
    logLine("Connected."); logStop();
    setStatus("connected");
    if (l instanceof BleLink && l.updateMode) { if (!upd) startUpdate(); return true; }   // no console: the device waits for an update
    wakeIfSilent(l);
    return true;
  }

  /* Cancel works at every moment of an attempt. The screen goes back at once; the browser may take a while (or never)
   * to finish what it was doing, and that is ignored. Chrome's own device list cannot be closed by a page: if it is
   * still open it stays until it is closed there, and a choice made in it afterwards is ignored. */
  async function cancel() {
    if (status !== "connecting") return;
    attemptId++;
    const l = pending; pending = null; cancellable = false; logStop(); logLine("Stopped by you.");
    setStatus(resumeTo ?? "idle"); resumeTo = null;
    if (l) { try { await l.close(); } catch (_) {} }
  }

  async function begin(kind: "ble" | "serial", opts: { device?: BleLink; named?: string } = {}) {
    let l: Link;
    const id = ++attemptId;
    attempt = kind; linger = null; logStart(); setStatus("connecting"); help = [];
    if (!opts.device) logLine(kind === "ble" ? "Waiting for you to choose a device in the browser's window…" : "Waiting for you to choose a port in the browser's window…");
    try {   // no confirm() before the picker: the browser only opens it shortly after the click
      l = opts.device ?? (opts.named ? await BleLink.pickNamed(opts.named) : kind === "ble" ? await BleLink.pick() : await SerialLink.pick({ ...serial }));
    } catch (e) { if (id !== attemptId) return; logStop(); setStatus("idle"); return report(e, kind, null); }
    if (id !== attemptId) return;   // cancelled while the browser's list was open
    logLine("Chosen: " + l.name); attemptName = l.name;
    try {
      term.reset();
      const { cols, rows } = term.size();
      rec.start({ title: l.name + " – session", width: cols, height: rows });
      unsaved = false; link = null; canSave = false; bytesIn = bytesOut = 0; connectedAt = lastActivityAt = null; savedNote = "";
      await openLink(l, false, id);
    } catch (e) {
      if (id !== attemptId) return;
      link = null; failed = true;
      const step = log[log.length - 1];
      logLine("Failed: " + (e instanceof Error ? e.message : String(e)));
      if (e instanceof NoConsoleError) { const a = serviceAdvice(e, entered); fail(a.text, kind, l); if (failure) failure.service = a.value; }
      else if (kind === "ble" && failedWhilePairing(step?.text)) { fail(pairingText(navigator.userAgent), kind, l); if (failure && isDesktopLinux(navigator.userAgent)) failure.pairScript = true; }   // failing here, at once or after a wait, is almost always pairing
      else if (kind === "ble" && showConnect && isDesktopLinux(navigator.userAgent) && linkFailed(e)) { fail(LINUX_LINK_TEXT, kind, l); if (failure) failure.pairScript = true; }   // on Linux a stale pairing looks like this: offer the script here too
      else report(e, kind, l);
    }
  }

  function report(e: unknown, kind: "ble" | "serial", l: Link | null) {
    const d = describeError(e, kind); if (d.quiet) return;   // cancelling the browser's own list is not an error
    if (showConnect) fail(d.text, kind, l); else noticeText = d.text;   // connect card, or the banner after a drop
  }
  /* A Bluetooth failure gets a recovery state with Try Again; USB keeps the plain note. */
  function fail(text: string, kind: "ble" | "serial", l: Link | null) {
    if (kind === "ble") { failure = { name: l?.name ?? null, text }; retryLink = l instanceof BleLink ? l : null; }
    else note(text);
  }
  /* Back from the failure card, or from the card about Bluetooth being off, to the connect buttons; focus goes to Bluetooth */
  let focusBluetooth = $state(false);
  function backFromFailure() { failure = null; bleTrouble = false; failed = false; focusBluetooth = true; loadKnown(); tick().then(() => (focusBluetooth = false)); }
  /* The console service's UUID from the failure card. Chrome gives a page only the services it names while the device is being
     chosen, so its list opens again, narrowed to this device. Called straight from the click, as Chrome requires. */
  function connectService(uuid: string) { entered = uuid; useServices(); const name = failure?.name; begin("ble", retryLink?.device.name && name ? { named: name } : {}); }
  function retry() { if (retryLink) begin("ble", { device: retryLink }); else begin("ble"); }

  async function forget(e: KnownEntry) { await granted.get(e.id)?.forget(); forgetEntry(localStorage, e.id); await loadKnown(); }

  function discardOk() { return !unsaved || confirm("The last session was not saved. Start a new one anyway?"); }

  async function disconnect() {
    const l = link; if (!l) return;
    rec.marker("disconnected");
    if (l instanceof BleLink && isDesktopLinux(navigator.userAgent)) linger = disconnectCommand(l.name);
    link = null; term.reset(); setStatus("idle"); loadKnown();   // back to the start screen; the recording stays until the next connection, so Save still works
    try { await l.close(); } catch (_) {}
  }
  async function reconnect() {
    if (!link) return;
    attempt = link instanceof BleLink ? "ble" : "serial"; logStart();
    const id = ++attemptId;
    try { await openLink(link, true, id); } catch (e) { report(e, link instanceof BleLink ? "ble" : "serial", null); }
  }
  function newConnection() {
    if (!discardOk()) return;
    link = null; unsaved = false; canSave = false; term.reset(); rec.start({}); setStatus("idle"); loadKnown();
  }

  /* ---- firmware update (standard SMP service, same Bluetooth link) ---- */
  let updFiles: UpdateImage[] = [];
  let updAbort: AbortController | null = null;
  const canUpdate = $derived(status === "connected" && (!!link?.canUpdate || link instanceof SerialLink) && !upd);   // over USB the page cannot tell an update mode from a console: the update itself finds out
  const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
  function startUpdate() { updFiles = []; upd = { kind: "choose" }; }
  function closeUpdate() {
    if (isBusy(upd)) return;
    upd = null; updFiles = []; updLegacy = null;
    const l = link;
    if ((l instanceof BleLink && l.updateMode) || legacyDropExpected) { link = null; legacyDropExpected = false; term.reset(); setStatus("idle"); loadKnown(); l?.close().catch(() => {}); return; }   // nothing to show without a console, or the device left to start its new firmware
    term?.focus();
  }
  const sizeOf = (n: number) => formatBytes(n);
  /* A file dragged onto the page: the browser never opens or downloads it. When an update can start (or the card is asking for a file),
     the whole window is the drop target and the file goes to the card; otherwise the drop is refused. Capture phase, so no part of the
     page (the terminal, a menu) gets to the drop first. */
  let fileOver = $state(false);
  const takesDroppedFile = $derived(canUpdate || takesFile(upd));
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  $effect(() => {
    const over = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer!.dropEffect = takesDroppedFile ? "copy" : "none"; fileOver = takesDroppedFile; };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) fileOver = false; };   // left the window, not just one element
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); e.stopPropagation(); fileOver = false;
      const files = [...e.dataTransfer!.files];
      if (!files.length || !takesDroppedFile) return;
      if (!upd) startUpdate();
      chooseImage(files);
    };
    window.addEventListener("dragover", over, true); window.addEventListener("dragleave", leave, true); window.addEventListener("drop", drop, true);
    return () => { window.removeEventListener("dragover", over, true); window.removeEventListener("dragleave", leave, true); window.removeEventListener("drop", drop, true); };
  });
  async function chooseImage(files: File[]) {   // an nRF Connect SDK update package (dfu_application.zip), another zip of images, the image files themselves, or (update mode) a legacy DFU package
    const read = await Promise.all(files.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    const legacy = read.length === 1 ? await readLegacyPackage(read[0]).catch((e: Error) => e) : null;
    if (legacy instanceof Error) { upd = { kind: "error", title: "Not a firmware file", text: legacy.message, action: "choose" }; return; }
    if (link?.updateMode || link instanceof SerialLink) {
      if (!legacy) { upd = { kind: "error", title: "Not a firmware file", text: (link instanceof SerialLink ? "Over USB this page takes" : "In its update mode this device takes") + " an update package (.zip) with application.bin and application.dat.", action: "choose" }; return; }
      updLegacy = legacy;
      upd = { kind: "ready", name: legacy.name, version: "", size: sizeOf(legacy.app.length), mixed: false };
      return;
    }
    if (legacy) { upd = { kind: "error", title: "Not for this connection", text: "This package is for a device in its update mode. Put the device into its update mode, then connect to it.", action: "choose" }; return; }
    let images: UpdateImage[];
    try { images = await readUpdate(read); }
    catch (e) { upd = { kind: "error", title: "Not a firmware file", text: e instanceof Error ? e.message : "This file could not be read.", action: "choose" }; return; }
    updFiles = images;
    const versions = [...new Set(images.map(i => i.info.version))];
    upd = { kind: "ready", name: files.map(f => f.name).join(", "), version: versions.join(", "), size: sizeOf(images[0].info.size), mixed: versions.length > 1 };
    const l = link;                                      // the version now running, for the "from → to" line; the card works without it
    if (l?.smpPort) try { const from = (await listImages(new SmpClient(await l.smpPort(), 3000))).find(i => i.active && i.image === 0)?.version ?? null; if (upd?.kind === "ready") upd = { ...upd, from }; } catch (_) { /* not known */ }
  }
  function stopUpdate() { updAbort?.abort(); }
  /* the flow lives in #lib/update; the page gives it the link and draws its progress */
  let updRunning = false, updSent: Sent | null = null;   // what was sent, so Try again after the restart only reconnects and checks
  const updHooks: UpdateHooks = {
    port: () => { const l = link; if (!l?.smpPort) throw new Error("This device cannot be updated from here."); return l.smpPort(); },
    linkLost: () => status === "lost",
    connect: () => { const l = link; return l ? openLink(l, true, ++attemptId) : Promise.resolve(false); },
    abandonConnect: () => { cancel(); },
    sleep, now: Date.now,
  };
  async function retryUpdate() {
    if (updRunning) return;
    if (status !== "connected") await reconnect();
    if (status === "connected") runUpdate(updSent ? "check" : "send");
    else upd = { kind: "error", title: "Not connected", text: "Connect to the device and try again.", action: "none" };
  }
  async function runUpdate(from: "send" | "check" = "send") {
    if (link?.updateMode) return runLegacy();
    if (link instanceof SerialLink) return runSerial();
    if (updRunning || !link?.smpPort || (from === "send" && !updFiles.length)) return;
    updRunning = true;
    const abort = updAbort = new AbortController();
    let meter: ProgressMeter | null = null, meterFor = "";
    const show = (p: Progress) => {
      if (p.step !== "sending") { upd = { kind: "restarting", step: p.step, seconds: Math.round((Date.now() - p.since) / 1000) }; return; }
      if (!meter || meterFor !== p.name) { meter = new ProgressMeter(Date.now()); meterFor = p.name; }
      const m = meter.next(p.sent, p.total, Date.now());
      if (m) upd = { kind: "sending", name: p.name, pct: m.pct, sent: sizeOf(p.sent), total: sizeOf(p.total), left: m.left };
    };
    try {
      let since = Date.now();
      if (from === "send") {
        updSent = null;
        upd = { kind: "sending", name: "", pct: 0, sent: "0 KB", total: "", left: "" };   // the file is named once the device has said which slot runs
        updSent = await sendUpdate(updHooks, updFiles, show, abort.signal);
        rec.marker("firmware sent, device restarting");
        since = await awaitReturn(updHooks, show, abort.signal);
      }
      if (!updSent) return;
      const out = await checkUpdate(updHooks, updSent.hash, show, abort.signal, since);
      const before = updSent.before; updSent = null;
      if (out.state === "reverted") { upd = revertedState(out.version); return; }
      rec.marker("firmware updated to " + out.version);
      upd = { kind: "done", version: out.version, before };
    } catch (e) {
      if (e instanceof NoRestartError) updSent = null;   // nothing restarted: Try again sends again
      upd = e instanceof RefusedError ? errorState(e.cause, true)
        : abort.signal.aborted && upd?.kind === "sending" ? { kind: "error", title: "Update stopped", text: "You stopped it. Nothing was installed.", action: "retry" }
        : errorState(e, false);
    }
    finally { updAbort = null; updRunning = false; }
  }

  /* A device in its bootloader's update mode (legacy DFU): erase, send, check, then it restarts into the new firmware on its own
     and leaves the link (it comes back as a different device, with its console). A session left open by an update that broke
     off is reset once: the bootloader restarts in update mode, and the same device is connected again. */
  let updLegacy: LegacyPackage | null = null;
  async function runLegacy() {
    const l = link, pkg = updLegacy;
    if (updRunning || !(l instanceof BleLink) || !pkg) return;
    updRunning = true;
    const abort = updAbort = new AbortController();
    const meter = new ProgressMeter(Date.now());
    let phase: "erase" | "send" | "check" | "restart" = "erase", sent = 0;
    const words = () => (phase === "erase" ? "Clearing the old firmware" : phase === "check" ? "Checking" : phase === "restart" ? "Starting over on the device" : "");
    const draw = (force = false) => { const m = meter.next(sent, pkg.app.length, Date.now()); if (m || force) upd = { kind: "sending", name: pkg.name, pct: m?.pct ?? Math.floor(100 * sent / pkg.app.length), sent: sizeOf(sent), total: sizeOf(pkg.app.length), left: words() || m?.left || "" }; };
    const hooks = { progress: (d: number) => { sent = d; draw(); }, phase: (p: "erase" | "send" | "check") => { phase = p; draw(true); }, signal: abort.signal };
    try {
      for (let attempt = 0; ; attempt++) {
        const port = await l.legacyPort();
        try { await legacyInstall(port, pkg, hooks); break; }
        catch (e) {
          if (!(e instanceof StaleSessionError) || attempt) throw e;
          phase = "restart"; draw(true);
          legacyDropExpected = true;
          await legacyReset(port);
          for (let t = 0; t < 50 && l.device.gatt?.connected; t++) await sleep(100);
          await sleep(2000);
          await l.open();
          legacyDropExpected = false;
          if (link !== l) throw new Error("The device was disconnected.");
          setStatus("connected");
        }
      }
      legacyDropExpected = true;   // it restarts into the new firmware and leaves the link
      rec.marker("firmware sent, device restarting");
      upd = { kind: "done", version: "", before: null };
    } catch (e) {
      legacyDropExpected = false;
      upd = e instanceof LegacyRefusedError ? { kind: "error", title: "Update refused", text: e.message, action: "retry" }
        : abort.signal.aborted ? { kind: "error", title: "Update stopped", text: "You stopped it. The device stays in its update mode until an update is sent.", action: "retry" }
        : errorState(e, false);
    }
    finally { updAbort = null; updRunning = false; }
  }

  /* Over USB: a bootloader in its update mode on this serial port (Nordic's legacy serial DFU). The page cannot tell it from a
     console beforehand, so the first packet finds out: no answer means no update mode, and nothing more is sent. While it runs
     the port's bytes go to the update, not the terminal. When the last packet is in, the device checks the image, starts it and
     leaves the port. An update that broke off cannot go on or start over on the same bootloader run: only a restart into the
     update mode clears it, so those errors offer no Try again. */
  const RESTART_UPDATE_MODE = "Restart the device into its update mode, connect to it, then send the update again.";
  async function runSerial() {
    const l = link, pkg = updLegacy;
    if (updRunning || !(l instanceof SerialLink) || !pkg) return;
    updRunning = true;
    const abort = updAbort = new AbortController();
    const meter = new ProgressMeter(Date.now());
    let phase: "erase" | "send" | "check" = "erase", sent = 0;
    const words = () => (phase === "erase" ? "Clearing the old firmware" : phase === "check" ? "Checking" : "");
    const draw = (force = false) => { const m = meter.next(sent, pkg.app.length, Date.now()); if (m || force) upd = { kind: "sending", name: pkg.name, pct: m?.pct ?? Math.floor(100 * sent / pkg.app.length), sent: sizeOf(sent), total: sizeOf(pkg.app.length), left: words() || m?.left || "" }; };
    const toTerminal = l.onData;
    const port = { write: (b: Uint8Array) => l.write(b), onData: (_: Uint8Array) => {} };
    l.onData = b => port.onData(b);
    try {
      draw(true);
      await serialInstall(port, pkg, { progress: d => { sent = d; draw(); }, phase: p => { phase = p; draw(true); }, signal: abort.signal });
      legacyDropExpected = true;   // it starts its new firmware and leaves the port
      rec.marker("firmware sent, device restarting");
      upd = { kind: "done", version: "", before: null };
    } catch (e) {
      upd = e instanceof NoBootloaderError ? { kind: "error", title: "Not in update mode", text: e.message, action: "retry" }
        : { kind: "error", title: "Update stopped", action: "none", text: (abort.signal.aborted ? "You stopped it." : status !== "connected" ? "The USB connection dropped." : e instanceof Error ? e.message : String(e)) + " " + RESTART_UPDATE_MODE };
    }
    finally { if (link === l && !legacyDropExpected) l.onData = toTerminal; updAbort = null; updRunning = false; }
  }

  /* ---- save ---- */
  function download(name: string, text: string, type: string) {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  /* the Linux pairing script, the same for every device: it lists the named devices it finds and asks for the passkey itself */
  function downloadPairScript() { download("pair-linux.sh", pairTemplate, "text/x-shellscript"); }
  const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  /* the size of each file, worked out when the menu opens (a long session can be large) */
  const saveSizes = $derived.by((): Record<string, string> => {
    if (!saveOpen) return {};
    const size = (t: string) => formatBytes(new Blob([t]).size);
    return { cast: size(rec.toCast()), text: size(rec.toText()) };
  });
  function save(kind: "cast" | "text") {
    if (kind === "cast") download("console-" + stamp() + ".cast", rec.toCast(), "application/x-asciicast");
    else download("console-" + stamp() + ".txt", rec.toText(), "text/plain");
    unsaved = false; saveOpen = false;
    menu?.querySelector("summary")?.focus();
    savedNote = savedMessage(kind); clearTimeout(savedTimer); savedTimer = setTimeout(() => { savedNote = ""; }, 5000);   // read out by the polite live region in the title bar
  }
  /* Escape closes an open menu and returns focus to its button */
  function escapeMenus(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    for (const m of [menu, statusMenu, themeMenu, titleMenu]) {
      if (m?.open) { m.open = false; m.querySelector("summary")?.focus(); e.stopPropagation(); }
    }
  }
  /* ---- replay of a recording ---- */
  let replayFile = $state<File | null>(null);
  let player: ReturnType<typeof createReplay> | null = null;
  let playing = $state(false), position = $state(0), duration = $state(0), speed = $state(1), marker = $state("");
  let scrubbing = false, raf = 0, lastTs = 0;

  async function startReplay() {
    if (!replayFile) return;
    let cast;
    try { cast = parseCast(await replayFile.text()); }
    catch (e) { note(e instanceof Error ? e.message : "This file could not be read."); return; }
    if (!cast.events.length) { note("This recording is empty: there is nothing to replay."); return; }
    const name = replayFile.name;
    setStatus("replay");
    help = [];
    term.reset();
    term.setSize({ cols: cast.width, rows: cast.height });
    player = createReplay(cast, { write: t => term.write(t), reset: () => term.reset(), resize: (c, r) => term.setSize({ cols: c, rows: r }), marker: t => { marker = t; } });
    devName = name;
    devInfo = "Recording · " + formatTime(cast.duration) + (cast.timestamp ? " · " + new Date(cast.timestamp * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");
    duration = cast.duration; speed = 1;
    player.seek(0); position = 0;
    play();
  }
  function frame(ts: number) {
    if (!playing || !player) return;
    const dt = Math.min((ts - lastTs) / 1000, 0.25); lastTs = ts;   // a long pause (hidden tab) does not skip ahead
    if (!scrubbing) {
      const end = player.advance(dt * speed); position = player.position;
      if (end) { playing = false; return; }
    }
    raf = requestAnimationFrame(frame);
  }
  function play() {
    if (!player) return;
    if (position >= duration) { player.seek(0); position = 0; }
    playing = true; lastTs = performance.now(); raf = requestAnimationFrame(frame);
  }
  function pause() { playing = false; cancelAnimationFrame(raf); }
  function toggle() { playing ? pause() : play(); }
  function seekTo(t: number) { if (!player) return; player.seek(t); position = player.position; }
  function closeReplay() {
    pause(); player = null; replayFile = null; marker = "";
    term.setSize(null); term.reset(); setStatus("idle");
  }
  function keydown(e: KeyboardEvent) {
    escapeMenus(e);
    if (status !== "replay" || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement | null)?.closest("input, button, select, summary")) return;
    if (e.key === " ") { e.preventDefault(); toggle(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); seekTo(position - 5); }
    else if (e.key === "ArrowRight") { e.preventDefault(); seekTo(position + 5); }
  }

  let menu = $state<HTMLDetailsElement>();
  function outside(e: MouseEvent) {
    if (saveOpen && menu && !menu.contains(e.target as Node)) saveOpen = false;
    if (statusOpen && statusMenu && !statusMenu.contains(e.target as Node)) statusOpen = false;
    if (titleOpen && titleMenu && !titleMenu.contains(e.target as Node)) titleOpen = false;
    if (themeOpen && themeMenu && !themeMenu.contains(e.target as Node)) themeOpen = false;
  }
  function leaving(e: BeforeUnloadEvent) { if (unsaved || isBusy(upd)) { e.preventDefault(); e.returnValue = ""; } }
</script>

<svelte:window bind:innerWidth={width} onbeforeunload={leaving} onkeydown={keydown} />
<svelte:document onclick={outside} />

<header class="bar">
  <div class="title">
    {#if attrRows.length > 1}
      <details class="menu title-menu" bind:this={titleMenu} bind:open={titleOpen}>
        <summary><h1>{devName}</h1><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg><span class="visually-hidden">Device information</span></summary>
        <div class="pop status-pop"><dl class="details">{#each attrRows as [k, v]}<dt>{k}</dt><dd class={{ mono: /firmware|hardware|version|serial/i.test(k) }}>{v}</dd>{/each}</dl></div>
      </details>
    {:else}<h1>{devName}</h1>{/if}
    {#if devInfo}<p>{devInfo}</p>{/if}
  </div>
  <div class="actions">
    {#if status === "connected" || status === "lost"}
      {#if battery !== null}
        <span class="btn battery" role="img" aria-label="Battery {battery} %" title="Battery {battery} % (the level the device reports)">{@render batteryIcon()}<span aria-hidden="true"><span class="bat-word">Battery</span>{battery} %</span></span>
      {:else}
        <span class="btn battery-off" title="The device does not report a battery level" role="img" aria-label="Battery not reported">{@render batteryIcon()}<span aria-hidden="true" class="bat-word">Battery</span></span>
      {/if}
    {/if}
    {#if canUpdate}
      <button class="btn save" type="button" title="Update the device's firmware" onclick={startUpdate}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></svg>
        <span class="label">Update</span>
      </button>
    {/if}
    {#if canSave && status !== "replay" && status !== "connecting"}
      <details class="menu" bind:this={menu} bind:open={saveOpen}>
        <summary class="btn save" title="Save the session (recording or text)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></svg>
          <span class="label">Save</span>
          {#if unsaved}<span class="visually-hidden">(not saved yet)</span>{/if}
        </summary>
        <div class="pop">
          {#each SAVE_CHOICES as c}<button class="btn" type="button" onclick={() => save(c.kind)}><span>{c.label}</span><span class="size">{saveSizes[c.kind] ?? ""}</span></button>{/each}
        </div>
      </details>
    {/if}
    <span class="saved-note" role="status" aria-live="polite">{savedNote}</span>
    {#if status === "connected" || status === "lost"}
      <details class="menu status-menu" bind:this={statusMenu} bind:open={statusOpen}>
        <summary class="btn status" data-state={status}>
          {@render statusFace()}
        </summary>
        <div class="pop status-pop">
          <dl class="details">{#each details as [k, v]}<dt>{k}</dt><dd>{v}</dd>{/each}</dl>
        </div>
      </details>
    {:else}
      <span class="btn status static" data-state={status}>{@render statusFace()}</span>
    {/if}
    <span class="visually-hidden" role="status" aria-live="polite">{view.label}</span>
    {#if status === "connected"}<button class="btn btn--red" type="button" onclick={disconnect}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8M6.4 6.6a8 8 0 1 0 11.2 0"/></svg><span class="disc-word">Disconnect</span></button>{/if}
    {#if status === "replay"}<button class="btn" type="button" onclick={closeReplay}>Close replay</button>{/if}
    <details class="menu" bind:this={themeMenu} bind:open={themeOpen}>
      <summary class="btn icon" aria-label="Colour theme" title="Colour theme">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/></svg>
      </summary>
      <fieldset class="pop choices">
        <legend class="visually-hidden">Colour theme</legend>
        {#each THEME_CHOICES as c}
          <label class="choice"><input type="radio" name="theme" value={c.id} checked={chosen === c.id} onchange={() => pickTheme(c.id)} /><span>{c.label}</span></label>
        {/each}
      </fieldset>
    </details>
  </div>
</header>

{#snippet batteryIcon()}
  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="7" width="17" height="10" rx="2.5"/><path d="M22 10.5v3"/></svg>
{/snippet}

{#snippet statusFace()}
  {#if status === "replay"}<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z"/></svg>{:else if view.mark}<span class="mark" aria-hidden="true">{view.mark}</span>{/if}
  {#if transport === "usb"}
    <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z" /></svg>
  {:else if transport === "ble"}
    <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10-5 5V2l5 5L7 17" /></svg>
    {#if status === "connected" && signalNow !== null}
      <svg class="bars" viewBox="0 0 16 14" aria-hidden="true">
        {#each [4, 7, 10, 13] as h, i}<rect x={i * 4} y={14 - h} width="3" height={h} rx="1" class={{ on: i < barsFor(signalNow) }} />{/each}
      </svg>
    {/if}
  {/if}
  <span class="status-text">{view.label}</span>
  {#if status === "connected" && transport}<span class="visually-hidden">over {transport === "ble" ? "Bluetooth" : "USB"}</span>{/if}
{/snippet}

{#if dropped}
  <p class="notice" role="status">
    <span>{noticeText}</span>
    <span class="notice-actions">
      <button class="btn" type="button" onclick={reconnect}>Reconnect</button>
      <button class="btn" type="button" onclick={newConnection}>New connection</button>
    </span>
  </p>
{/if}

<main>
  <Terminal bind:this={term} theme={THEMES[scheme]} ondata={send} onresize={onResize} inactive={showConnect} dimmed={status === "lost"} />
  {#if showConnect}
    {#if failure && status !== "connecting"}
      <BleFailure {failure} {log} onretry={retry} onchoose={() => begin("ble")} onback={backFromFailure} onpairscript={downloadPairScript} onservice={connectService} />
    {:else if bleTrouble && bleProblem}
      <BluetoothTrouble problem={bleProblem} onback={backFromFailure} />
    {:else}
      <ConnectCard {downloads} {log} {failed} name={attemptName} {nowMs} {startedAt} {lastLineAt} attempt={attempt} cancellable={cancellable} busy={status === "connecting"} oncancel={cancel} canBle={canBle || !!bleProblem} {canSerial} {help} bind:serial bind:replayFile onreplay={startReplay} {focusBluetooth} known={known.map(k => ({ name: k.name, direct: k.direct, serial: k.serial, at: k.at }))} onknown={i => begin("ble", granted.get(known[i].id) ? { device: granted.get(known[i].id) } : { named: known[i].name })} onforget={i => forget(known[i])} onble={() => { if (bleProblem) bleTrouble = true; else begin("ble"); }} onrefresh={loadKnown} onserial={() => begin("serial")} {linger} onlingerclose={() => (linger = null)} />
    {/if}
  {/if}
  {#if fileOver}
    <div class="drop-layer" aria-hidden="true"><div>Drop to update firmware<span>An update package (.zip) or image (.bin)</span></div></div>
  {/if}
  {#if upd}
    <UpdateCard view={upd} onchoose={chooseImage} oninstall={() => runUpdate()} onstop={stopUpdate} onclose={closeUpdate} onretry={retryUpdate} />
  {/if}
</main>

{#if status === "replay"}
  <ReplayBar {position} {duration} {playing} bind:speed {marker} ontoggle={toggle} onseek={seekTo} onscrub={on => { scrubbing = on; }} />
{/if}

{#if showKeys}
  <nav class="keys" aria-label="Special keys">
    {#each [["esc", "Esc", "Escape"], ["tab", "Tab", "Tab"], ["up", "↑", "Up arrow"], ["down", "↓", "Down arrow"], ["left", "←", "Left arrow"], ["right", "→", "Right arrow"], ["ctrl-c", "^C", "Control C"]] as [k, label, aria]}
      <button class="key" type="button" aria-label={aria} onclick={() => { send(KEYS[k]); term.focus(); }}>{label}</button>
    {/each}
  </nav>
{/if}

<footer class="site-foot">© {new Date().getFullYear()} <a href="https://www.productdesignlab.com.au/" target="_blank" rel="noopener noreferrer">Product Design Lab<span class="visually-hidden"> (opens in a new tab)</span></a> · <a href="https://github.com/Product-Design-Lab/pdl-web-console" target="_blank" rel="noopener noreferrer">AGPL-3.0 source<span class="visually-hidden"> (opens in a new tab)</span></a> · v{__APP_VERSION__}</footer>
