<script lang="ts">
  import type { SerialOptions } from "#lib/links";
  import ConnectProgress from "./ConnectProgress.svelte";
  import ConnectLog from "./ConnectLog.svelte";
  let { downloads, log, failed, nowMs, lastLineAt, attempt, cancellable, busy, oncancel, canBle, canSerial, help, serial = $bindable(), onble, onrefresh, onserial, known, onknown, onforget, replayFile = $bindable(), onreplay }: { downloads: { label: string; href: string }[]; log: { at: number; text: string }[]; failed: boolean; nowMs: number; lastLineAt: number; attempt: "ble" | "serial"; cancellable: boolean; busy: boolean; oncancel: () => void; canBle: boolean; canSerial: boolean; help: string[]; serial: SerialOptions; onble: () => void; onrefresh: () => void; known: { name: string; direct: boolean }[]; onknown: (i: number) => void; onforget: (i: number) => void; onserial: () => void; replayFile: File | null; onreplay: () => void } = $props();
  let dialog: HTMLDialogElement, bleDialog: HTMLDialogElement;
  function scan() { bleDialog.close(); onble(); }          // the click is the user action the browser needs for its device list
  function useKnown(i: number) { bleDialog.close(); onknown(i); }
  function choosePort() { dialog.close(); onserial(); }   // the click is the user action the browser needs for its port list
</script>

<section class="connect">
  <div class="card">
    <h2>Connect to a device</h2>
    <p class="lead">Switch the device on, then choose how it is connected.</p>
    {#if busy}
      <ConnectProgress {log} {nowMs} {lastLineAt} {attempt} {cancellable} {oncancel} />
    {:else}
      {#if canBle}<button class="btn btn--prominent" type="button" onclick={() => { onrefresh(); bleDialog.showModal(); }}>Bluetooth</button>{/if}
      <button class="btn btn--tinted" type="button" disabled={!canSerial} onclick={() => dialog.showModal()}>USB cable</button>
    {/if}
    {#if !busy}
    <div class="replay-pick">
      <input id="replay-file" class="visually-hidden" type="file" accept=".cast,application/x-asciicast"
        onchange={e => { replayFile = e.currentTarget.files?.[0] ?? null; }} />
      <label class="btn btn--tinted" for="replay-file">{replayFile ? "Choose another recording…" : "Open a recording to replay…"}</label>
      {#if replayFile}
        <span class="file" title={replayFile.name}>{replayFile.name}</span>
        <button class="btn btn--prominent" type="button" disabled={busy} onclick={onreplay}>Replay</button>
      {/if}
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

<dialog class="usb-dialog" bind:this={bleDialog} aria-labelledby="ble-title">
  <form method="dialog">
    <h2 id="ble-title">Bluetooth devices</h2>
    <div class="known">
      <h3>Previously connected</h3>
      {#if known.length}
        {#each known as { name, direct }, i}
          <div class="known-row">
            <button class="btn btn--tinted" type="button" title={direct ? "Connects straight away" : "Opens the browser's list, showing only this device"} onclick={() => useKnown(i)}>{name}{#if !direct}<span class="via"> · pick in list</span>{/if}</button>
            <button class="btn" type="button" aria-label={"Forget " + name} title="Forget this device" onclick={() => onforget(i)}>Forget</button>
          </div>
        {/each}
      {:else}
        <p class="hint">None yet. Scan for devices to find one.</p>
      {/if}
    </div>
    <div class="row">
      <button class="btn" type="submit">Cancel</button>
      <button class="btn btn--prominent" type="button" onclick={scan}>Scan for devices…</button>
    </div>
  </form>
</dialog>
