<script lang="ts">
  import { tick } from "svelte";
  import Terminal from "#lib/components/Terminal.svelte";
  import ConnectCard from "#lib/components/ConnectCard.svelte";
  import { createRecorder } from "#lib/recording";
  import { availabilityNotes, describeError } from "#lib/help";
  import { BleLink, SerialLink, SERIAL_DEFAULTS, type Link, type DeviceInfo } from "#lib/links";
  import { THEMES, KEYS } from "#lib/themes";
  import ReplayBar from "#lib/components/ReplayBar.svelte";
  import { parseCast, createReplay, formatTime } from "#lib/replay";
  import { barsFor, SIGNAL_MAX_AGE_S } from "#lib/signal";
  import { NOTIFY_STEP, pairingText, browserLinks } from "#lib/help";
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
  let devName = $state("Web Console");
  let devInfo = $state("");
  let devAttrs = $state<DeviceInfo>({});   // what the connected device reports about itself
  let batteryOpen = $state(false), batteryMenu = $state<HTMLDetailsElement>();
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
  let failure = $state<{ name: string | null; text: string } | null>(null);   // a Bluetooth attempt that failed: shown with Try Again
  let retryLink: BleLink | null = null;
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
  const dropped = $derived(status === "lost");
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
  help = availabilityNotes(navigator, { ua: navigator.userAgent, platform: navigator.platform, secure: window.isSecureContext });

  /* ---- terminal ---- */
  function send(text: string) {
    if (!link || status !== "connected") return;
    rec.input(text); unsaved = true; bytesOut += text.length; lastActivityAt = Date.now();
    link.write(encoder.encode(text)).catch(e => note("Could not send: " + e.message));
  }
  function onResize({ cols, rows }: { cols: number; rows: number }) { if (status !== "replay" && (rec.count || link)) rec.resize(cols, rows); }

  /* ---- connecting ---- */
  function showInfo(info: DeviceInfo) {
    devAttrs = info;
    battery = typeof info.battery === "number" ? info.battery : null;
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
      rec.marker("connection lost"); noticeText = "The connection was lost. The device may be off or out of range."; setStatus("lost");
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
    if (l instanceof BleLink) remember(localStorage, { id: l.id, name: l.name });
    link = l;
    devName = l.name;
    if (resuming) rec.marker("reconnected");
    canSave = true;
    logLine("Connected."); logStop();
    setStatus("connected");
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
    attempt = kind; logStart(); setStatus("connecting"); help = [];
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
      const step = log[log.length - 1], waited = (performance.now() - lastLineAt) / 1000;
      logLine("Failed: " + (e instanceof Error ? e.message : String(e)));
      if (step?.text.startsWith(NOTIFY_STEP) && waited > 5) fail(pairingText(navigator.userAgent), kind, l); else report(e, kind, l);   // a long stall here is almost always pairing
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
  function retry() { if (retryLink) begin("ble", { device: retryLink }); else begin("ble"); }

  async function forget(e: KnownEntry) { await granted.get(e.id)?.forget(); forgetEntry(localStorage, e.id); await loadKnown(); }

  function discardOk() { return !unsaved || confirm("The last session was not saved. Start a new one anyway?"); }

  async function disconnect() {
    const l = link; if (!l) return;
    rec.marker("disconnected");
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

  /* ---- save ---- */
  function download(name: string, text: string, type: string) {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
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
    for (const m of [menu, statusMenu, themeMenu, titleMenu, batteryMenu]) {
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
    devInfo = "Recording · " + formatTime(cast.duration) + (cast.timestamp ? " · " + new Date(cast.timestamp * 1000).toLocaleString() : "");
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
    if (batteryOpen && batteryMenu && !batteryMenu.contains(e.target as Node)) batteryOpen = false;
    if (titleOpen && titleMenu && !titleMenu.contains(e.target as Node)) titleOpen = false;
    if (themeOpen && themeMenu && !themeMenu.contains(e.target as Node)) themeOpen = false;
  }
  function leaving(e: BeforeUnloadEvent) { if (unsaved) { e.preventDefault(); e.returnValue = ""; } }
</script>

<svelte:window bind:innerWidth={width} onbeforeunload={leaving} onkeydown={keydown} />
<svelte:document onclick={outside} />

<header class="bar">
  <div class="title">
    {#if attrRows.length > 1}
      <details class="menu title-menu" bind:this={titleMenu} bind:open={titleOpen}>
        <summary><h1>{devName}</h1><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg><span class="visually-hidden">Device information</span></summary>
        <div class="pop status-pop"><dl class="details">{#each attrRows as [k, v]}<dt>{k}</dt><dd>{v}</dd>{/each}</dl></div>
      </details>
    {:else}<h1>{devName}</h1>{/if}
    {#if devInfo}<p>{devInfo}</p>{/if}
  </div>
  <div class="actions">
    {#if status === "connected" || status === "lost"}
      {#if battery !== null}
        <details class="menu battery-menu" bind:this={batteryMenu} bind:open={batteryOpen}>
          <summary class="btn">{@render batteryIcon()}<span><span class="bat-word">Battery</span>{battery} %</span></summary>
          <div class="pop status-pop"><dl class="details"><dt>Battery</dt><dd>{battery} %</dd></dl></div>
        </details>
      {:else}
        <span class="btn battery-off" title="The device does not report a battery level" role="img" aria-label="Battery not reported">{@render batteryIcon()}<span aria-hidden="true" class="bat-word">Battery</span></span>
      {/if}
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
    {#if status === "connected"}<button class="btn btn--neutral btn--red" type="button" onclick={disconnect}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8M6.4 6.6a8 8 0 1 0 11.2 0"/></svg><span class="disc-word">Disconnect</span></button>{/if}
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
  {#if view.mark}<span class="mark" aria-hidden="true">{view.mark}</span>{/if}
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
  <Terminal bind:this={term} theme={THEMES[scheme]} ondata={send} onresize={onResize} inactive={showConnect} />
  {#if showConnect}
    <ConnectCard {downloads} {log} {failed} {failure} name={attemptName} {nowMs} {startedAt} {lastLineAt} onretry={retry} attempt={attempt} cancellable={cancellable} busy={status === "connecting"} oncancel={cancel} {canBle} {canSerial} {help} bind:serial bind:replayFile onreplay={startReplay} known={known.map(k => ({ name: k.name, direct: k.direct }))} onknown={i => begin("ble", granted.get(known[i].id) ? { device: granted.get(known[i].id) } : { named: known[i].name })} onforget={i => forget(known[i])} onble={() => begin("ble")} onrefresh={loadKnown} onserial={() => begin("serial")} />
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
