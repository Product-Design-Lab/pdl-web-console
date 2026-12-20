<script lang="ts">
  import Terminal from "#lib/components/Terminal.svelte";
  import ConnectCard from "#lib/components/ConnectCard.svelte";
  import { createRecorder } from "#lib/recording";
  import { availabilityNotes, describeError } from "#lib/help";
  import { BleLink, SerialLink, SERIAL_DEFAULTS, type Link, type DeviceInfo } from "#lib/links";
  import { THEMES, KEYS } from "#lib/themes";
  import ReplayBar from "#lib/components/ReplayBar.svelte";
  import { parseCast, createReplay, formatTime } from "#lib/replay";
  import { barsFor, describeSignal, SIGNAL_MAX_AGE_S } from "#lib/signal";
  import { NOTIFY_STEP, PAIRING_TEXT, browserLinks } from "#lib/help";
  import { loadHistory, remember, forgetEntry, mergeKnown, type KnownEntry } from "#lib/history";

  type Status = "idle" | "connecting" | "connected" | "lost" | "replay";
  const STATUS_TEXT: Record<Status, string> = { idle: "Not connected", connecting: "Connecting…", connected: "Connected", lost: "Connection lost", replay: "Replay" };
  const encoder = new TextEncoder();
  const rec = createRecorder();

  let term = $state() as ReturnType<typeof Terminal>;   // the Terminal component (bound once the page is mounted)
  let link = $state<Link | null>(null);                // the current link (kept after a drop so Reconnect can reuse it)
  let unsaved = false;            // there is recorded data that was not saved
  let pending: Link | null = null;             // the link being opened right now, so Cancel can stop it
  let cancelled = false;

  let status = $state<Status>("idle");
  let devName = $state("Web Console");
  let devInfo = $state("");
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
  let cancellable = $state(false);   // a link exists that Cancel can stop (the browser's own list has its own Cancel)
  let failed = $state(false);        // the last attempt failed: keep its log visible on the start screen
  let nowMs = $state(performance.now());
  let startedAt = 0, lastLineAt = $state(0);
  let ticker: ReturnType<typeof setInterval> | undefined;
  function logStart() { log = []; failed = false; startedAt = lastLineAt = performance.now(); nowMs = startedAt; clearInterval(ticker); ticker = setInterval(() => { nowMs = performance.now(); }, 200); }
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
  const CHOICES = [["system", "System"], ["light", "Light"], ["dark", "Dark"], ["aubergine", "Aubergine"]];
  let chosen = $state((() => { try { const t = localStorage.getItem("theme"); return CHOICES.some(c => c[0] === t) ? (t as string) : "system"; } catch (_) { return "system"; } })());
  const scheme = $derived<"light" | "dark" | "aubergine">(chosen === "system" ? (systemDark ? "dark" : "light") : (chosen as "light" | "dark" | "aubergine"));   // light | dark | aubergine
  $effect(() => { if (chosen === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = chosen; });
  let themeOpen = $state(false), themeMenu = $state<HTMLDetailsElement>();
  function pickTheme(id: string) {
    chosen = id; themeOpen = false;
    try { localStorage.setItem("theme", id); } catch (_) {}
  }

  const transport = $derived<"ble" | "usb" | null>(status === "idle" || status === "replay" ? null : attempt === "serial" ? "usb" : "ble");
  const statusTitle = $derived((transport === "usb" ? "USB connection: " : transport === "ble" ? "Bluetooth connection: " : "") + STATUS_TEXT[status]);
  const showConnect = $derived(status === "idle" || status === "connecting");
  const dropped = $derived(status === "lost");
  const showKeys = $derived(status === "connected" && (matchMedia("(pointer: coarse)").matches || width <= 700));
  const canBle = !!navigator.bluetooth, canSerial = !!navigator.serial;

  $effect(() => { document.title = status === "idle" ? "Web Console" : devName + " – Web Console"; });

  function setStatus(s: Status) {
    status = s;
    if (s === "connected") { term.fit(); term.focus(); }
    if (s === "idle") { devName = "Web Console"; devInfo = ""; battery = null; }
  }
  function note(text: string) { help = [text]; }

  /* ---- what this browser can do ---- */
  const downloads = browserLinks(navigator.userAgent);   // not empty only when the browser is not Chrome or Edge, or too old
  help = availabilityNotes(navigator, { ua: navigator.userAgent, platform: navigator.platform, secure: window.isSecureContext });

  /* ---- terminal ---- */
  function send(text: string) {
    if (!link || status !== "connected") return;
    rec.input(text); unsaved = true;
    link.write(encoder.encode(text)).catch(e => note("Could not send: " + e.message));
  }
  function onResize({ cols, rows }: { cols: number; rows: number }) { if (status !== "replay" && (rec.count || link)) rec.resize(cols, rows); }

  /* ---- connecting ---- */
  function showInfo(info: DeviceInfo) {
    devInfo = [info.manufacturer, info.model, info.firmware && "firmware " + info.firmware].filter(Boolean).join(" · ");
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

  async function openLink(l: Link, resuming: boolean): Promise<boolean> {
    const previous = status;
    setStatus("connecting");
    help = [];
    l.onData = bytes => { heard = true; rec.out(bytes); term.write(bytes); unsaved = true; };
    l.onLog = logLine;
    signal = null;
    if (l instanceof BleLink) l.onSignal = dbm => { signal = { dbm, at: Date.now() }; clock = Date.now(); };
    l.onInfo = showInfo;
    l.onClose = () => {   // a USB unplug can report twice (the port event and the read loop): the second is ignored
      if (link !== l || (status !== "connected" && status !== "connecting")) return;
      rec.marker("connection lost"); noticeText = "The connection was lost. The device may be off or out of range."; setStatus("lost");
    };
    pending = l; cancelled = false; cancellable = true;
    try { await l.open(); }
    catch (e) {
      pending = null; cancellable = false; logStop();
      setStatus(resuming ? previous : "idle");
      if (cancelled) { cancelled = false; logLine("Stopped by you."); return false; }   // the person stopped it: no error
      throw e;
    }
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

  async function cancel() {
    const l = pending; if (!l) return;
    cancelled = true;
    try { await l.close(); } catch (_) {}
  }

  async function begin(kind: "ble" | "serial", opts: { device?: BleLink; named?: string } = {}) {
    let l: Link;
    attempt = kind; logStart(); setStatus("connecting"); help = [];
    if (!opts.device) logLine(kind === "ble" ? "Waiting for you to choose a device in the browser's window…" : "Waiting for you to choose a port in the browser's window…");
    try {   // no confirm() before the picker: the browser only opens it shortly after the click
      l = opts.device ?? (opts.named ? await BleLink.pickNamed(opts.named) : kind === "ble" ? await BleLink.pick() : await SerialLink.pick({ ...serial }));
    } catch (e) { logStop(); setStatus("idle"); return report(e, kind); }
    logLine("Chosen: " + l.name);
    try {
      term.reset();
      const { cols, rows } = term.size();
      rec.start({ title: l.name + " – session", width: cols, height: rows });
      unsaved = false; link = null; canSave = false;
      await openLink(l, false);
    } catch (e) {
      link = null; failed = true;
      const step = log[log.length - 1], waited = (performance.now() - lastLineAt) / 1000;
      logLine("Failed: " + (e instanceof Error ? e.message : String(e)));
      if (step?.text.startsWith(NOTIFY_STEP) && waited > 5) note(PAIRING_TEXT); else report(e, kind);   // a long stall here is almost always pairing
    }
  }

  function report(e: unknown, kind: "ble" | "serial") {
    const d = describeError(e, kind); if (d.quiet) return;
    if (showConnect) note(d.text); else noticeText = d.text;   // connect card, or the banner after a drop
  }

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
    try { await openLink(link, true); } catch (e) { report(e, link instanceof BleLink ? "ble" : "serial"); }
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
  function save(kind: "cast" | "text") {
    if (kind === "cast") download("console-" + stamp() + ".cast", rec.toCast(), "application/x-asciicast");
    else download("console-" + stamp() + ".txt", rec.toText(), "text/plain");
    unsaved = false; saveOpen = false;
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
    if (themeOpen && themeMenu && !themeMenu.contains(e.target as Node)) themeOpen = false;
  }
  function leaving(e: BeforeUnloadEvent) { if (unsaved) { e.preventDefault(); e.returnValue = ""; } }
</script>

<svelte:window bind:innerWidth={width} onbeforeunload={leaving} onkeydown={keydown} />
<svelte:document onclick={outside} />

<header class="bar">
  <div class="title"><h1>{devName}</h1><p>{devInfo}</p></div>
  <div class="actions">
    {#if battery !== null}<span class="chip">Battery {battery} %</span>{/if}
    {#if canSave && status !== "replay" && status !== "connecting"}
      <details class="menu" bind:this={menu} bind:open={saveOpen}>
        <summary class="btn icon" aria-label="Save the session" title="Save the session (recording or text)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></svg>
        </summary>
        <div class="pop">
          <button class="btn" type="button" onclick={() => save("cast")}>Recording (.cast)</button>
          <button class="btn" type="button" onclick={() => save("text")}>Plain text (.txt)</button>
        </div>
      </details>
    {/if}
    <details class="menu status-menu" bind:this={statusMenu} bind:open={statusOpen}>
      <summary class="btn icon status" data-state={status} title={statusTitle} aria-label={statusTitle}>
        {#if transport === "usb"}
          <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z" /></svg>
        {:else if transport === "ble"}
          <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10-5 5V2l5 5L7 17" /></svg>
          {#if status === "connected" && signalNow !== null}
            <svg class="bars" viewBox="0 0 16 14" aria-hidden="true">
              {#each [4, 7, 10, 13] as h, i}<rect x={i * 4} y={14 - h} width="3" height={h} rx="1" class={{ on: i < barsFor(signalNow) }} />{/each}
            </svg>
          {/if}
        {:else}
          <span class="dot" aria-hidden="true"></span>
        {/if}
        <span class="status-text" role="status" aria-live="polite">{STATUS_TEXT[status]}</span>
      </summary>
      <div class="pop status-pop">
        <p class="status-line"><strong>{STATUS_TEXT[status]}</strong>{#if status === "connected" || status === "replay"}<span>&nbsp;·&nbsp;{devName}</span>{/if}</p>
        {#if status === "connected" && link instanceof BleLink && signalNow !== null}
          <p class="status-line muted">Signal: {describeSignal(signalNow)}</p>
        {/if}
      </div>
    </details>
    {#if status === "connected"}<button class="btn btn--danger" type="button" onclick={disconnect}>Disconnect</button>{/if}
    {#if status === "replay"}<button class="btn" type="button" onclick={closeReplay}>Close replay</button>{/if}
    <details class="menu" bind:this={themeMenu} bind:open={themeOpen}>
      <summary class="btn icon" aria-label="Colour theme" title="Colour theme">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/></svg>
      </summary>
      <div class="pop">
        {#each CHOICES as [id, label]}
          <button class="btn" type="button" aria-pressed={chosen === id} onclick={() => pickTheme(id)}>{label}{chosen === id ? "  ✓" : ""}</button>
        {/each}
      </div>
    </details>
  </div>
</header>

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
  <Terminal bind:this={term} theme={THEMES[scheme]} ondata={send} onresize={onResize} />
  {#if showConnect}
    <ConnectCard {downloads} {log} {failed} {nowMs} {lastLineAt} attempt={attempt} cancellable={cancellable} busy={status === "connecting"} oncancel={cancel} {canBle} {canSerial} {help} bind:serial bind:replayFile onreplay={startReplay} known={known.map(k => ({ name: k.name, direct: k.direct }))} onknown={i => begin("ble", granted.get(known[i].id) ? { device: granted.get(known[i].id) } : { named: known[i].name })} onforget={i => forget(known[i])} onble={() => begin("ble")} onrefresh={loadKnown} onserial={() => begin("serial")} />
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
