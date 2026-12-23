<script lang="ts">
  import { rowDetail } from "#lib/history";
  import { tick } from "svelte";
  import type { SerialOptions } from "#lib/links";
  import ConnectProgress from "./ConnectProgress.svelte";
  import ConnectLog from "./ConnectLog.svelte";
  import CopyCommand from "./CopyCommand.svelte";
  import { LINGER_TEXT } from "#lib/help";
  import { bluetoothClick, phaseOf, waitHint, liveMessage } from "#lib/connect";
  let { downloads, log, failed, name, nowMs, startedAt, lastLineAt, attempt, cancellable, busy, oncancel, canBle, canSerial, help, serial = $bindable(), onble, onrefresh, onserial, known, onknown, onforget, replayFile = $bindable(), onreplay, focusBluetooth = false, linger = null, onlingerclose = () => {} }: {
    downloads: { label: string; href: string }[]; log: { at: number; text: string }[]; failed: boolean;
    name: string | null; nowMs: number; startedAt: number; lastLineAt: number;
    attempt: "ble" | "serial"; cancellable: boolean; busy: boolean; oncancel: () => void; canBle: boolean; canSerial: boolean; help: string[];
    serial: SerialOptions; onble: () => void; onrefresh: () => void; known: { name: string; direct: boolean; serial?: string; at: number }[];
    onknown: (i: number) => void; onforget: (i: number) => void; onserial: () => void; replayFile: File | null; onreplay: () => void; focusBluetooth?: boolean;
    /** linger: after Disconnect on Linux, the command that ends the link Chrome leaves open (null: nothing to show) */
    linger?: string | null; onlingerclose?: () => void;
  } = $props();
  let dialog: HTMLDialogElement, listOpen = $state(false), bleButton = $state<HTMLButtonElement>(), usbButton = $state<HTMLButtonElement>();

  /* Bluetooth: with nothing remembered, the click goes straight to Chrome's own chooser. That has to happen inside the
   * click itself (Web Bluetooth needs a user gesture), so nothing is awaited first. With remembered devices the click
   * opens a list in the same card; the list is refreshed after it is open and updates by itself. */
  function startBluetooth() {
    if (bluetoothClick(known.length) === "chooser") { onble(); return; }
    listOpen = !listOpen;
    if (listOpen) onrefresh();
  }
  function addDevice() { listOpen = false; onble(); }     // the click is the user action the browser needs for its device list
  function useKnown(i: number) { listOpen = false; onknown(i); }
  function closeList(e: KeyboardEvent) { if (e.key === "Escape" && listOpen) { listOpen = false; e.stopPropagation(); bleButton?.focus(); } }
  function choosePort() { dialog.close(); onserial(); }   // the click is the user action the browser needs for its port list

  /* The connect buttons are replaced by progress while connecting; when it ends without a connection, focus goes back
   * to the control that started it. */
  let wasBusy = false;
  $effect(() => {
    if (busy) { wasBusy = true; return; }
    if (!wasBusy) return;
    wasBusy = false;
    tick().then(() => (attempt === "ble" ? bleButton ?? usbButton : usbButton)?.focus());
  });

  /* back from a failed Bluetooth attempt (its own card): focus returns to Bluetooth */
  $effect(() => { if (focusBluetooth) tick().then(() => (bleButton ?? usbButton)?.focus()); });

  const lastLine = $derived(log.length ? log[log.length - 1].text : "");
  const phase = $derived(phaseOf(lastLine));
  const hint = $derived(waitHint(Math.max(0, (nowMs - lastLineAt) / 1000), lastLine, attempt));
  let copied = $state(false);
  const live = $derived(copied ? "Command copied" : !busy && linger ? LINGER_TEXT + " " + linger : liveMessage({ busy, phase, name, hint, failure: null }));   // a failed Bluetooth attempt has its own card
</script>

<svelte:window onkeydown={closeList} />

<section class="connect">
  <div class="card">
    <h2>Connect to a device</h2>
    <!-- the one live region of this screen: it changes only with the phase, the help or the outcome, never with the timer -->
    <div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{live}</div>
    {#if busy}
      <ConnectProgress {log} {nowMs} {startedAt} {lastLineAt} {phase} {name} {hint} {cancellable} {oncancel} />
    {:else}
      {#if canBle}
        <div class="ble">
          <button class="btn btn--prominent" type="button" bind:this={bleButton} aria-expanded={known.length ? listOpen : undefined} aria-controls="ble-list" onclick={startBluetooth}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10-5 5V2l5 5L7 17"/></svg>Bluetooth</button>
          {#if listOpen && known.length}
            <ul class="devices" id="ble-list">
              {#each known as d, i}
                <li>
                  <button class="btn device" type="button" onclick={() => useKnown(i)}><span class="device-name">{d.name}</span>{#if rowDetail(d)}<span class="device-meta">{rowDetail(d)}</span>{/if}</button>
                  <button class="btn btn--quiet" type="button" aria-label={"Forget " + d.name} title="Forget" onclick={() => onforget(i)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
                </li>
              {/each}
              <li><button class="btn device add" type="button" onclick={addDevice}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Add a device</button></li>
            </ul>
          {/if}
        </div>
      {/if}
      <button class="btn btn--tinted" type="button" bind:this={usbButton} disabled={!canSerial} onclick={() => dialog.showModal()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V4M9.5 6.5L12 4l2.5 2.5M12 16l-5-3V10M12 14l5-3V8"/><circle cx="12" cy="20" r="1.5"/><circle cx="7" cy="9" r="1.5"/><path d="M16 6.5h2v2h-2z"/></svg>USB cable</button>
      {#if linger}
        <div class="linger">
          <p>{LINGER_TEXT}</p>
          <button class="btn btn--quiet icon" type="button" aria-label="Close" title="Close" onclick={onlingerclose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          <CopyCommand command={linger} bind:copied />
        </div>
      {/if}
    {/if}
    {#if !busy}
    <!-- not a connection: a recording plays back without a device, so it sits apart, below a line -->
    <div class="replay-pick">
      <input id="replay-file" class="visually-hidden" type="file" accept=".cast,application/x-asciicast"
        onchange={async e => { const f = e.currentTarget.files?.[0] ?? null; e.currentTarget.value = ""; if (!f) return; replayFile = f; await tick(); onreplay(); }} />
      <label class="btn btn--quiet" for="replay-file"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>Open a recording</label>
    </div>
    {/if}
    {#if help.length}
      <div class="help">{#each help as line}<p>{line}</p>{/each}</div>
    {/if}
    {#if downloads.length}
      <p class="downloads">Download a supported browser:
        {#each downloads as d, i}{#if i}<span aria-hidden="true"> · </span>{/if}<a href={d.href} target="_blank" rel="noopener noreferrer">{d.label}</a>{/each}</p>
    {/if}
    {#if failed && !busy && log.length}<ConnectLog {log} />{/if}
  </div>
</section>

<dialog class="usb-dialog" bind:this={dialog} aria-labelledby="usb-title">
  <form method="dialog">
    <h2 id="usb-title">USB settings</h2>
    <div class="grid">
      <label>Speed (baud)
        <select bind:value={serial.baudRate}>
          {#each [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600] as b}<option value={b}>{b}</option>{/each}
        </select></label>
      <label>Data bits
        <select bind:value={serial.dataBits}><option value={7}>7</option><option value={8}>8</option></select></label>
      <label>Parity
        <select bind:value={serial.parity}><option value="none">None</option><option value="even">Even</option><option value="odd">Odd</option></select></label>
      <label>Stop bits
        <select bind:value={serial.stopBits}><option value={1}>1</option><option value={2}>2</option></select></label>
    </div>
    <p class="hint">The defaults suit most embedded boards.</p>
    <div class="row">
      <button class="btn" type="submit">Cancel</button>
      <button class="btn btn--prominent" type="button" onclick={choosePort}>Choose port…</button>
    </div>
  </form>
</dialog>
