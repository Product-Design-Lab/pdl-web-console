<script lang="ts">
  import { NOTIFY_STEP } from "#lib/help";
  /* Live view of a connection attempt: a spinner, one line per step with the time it happened, and a counter on the
   * step in progress, so a long wait can be named. */
  let { log, nowMs, lastLineAt, attempt, cancellable, oncancel }: {
    log: { at: number; text: string }[]; nowMs: number; lastLineAt: number; attempt: "ble" | "serial";
    cancellable: boolean; oncancel: () => void;
  } = $props();
  const waited = $derived(Math.max(0, (nowMs - lastLineAt) / 1000));
  const lastText = $derived(log.length ? log[log.length - 1].text : "");
  const hint = $derived(waited >= 4 && lastText.startsWith(NOTIFY_STEP)
    ? "The device may be asking to pair. Watch for a pairing request from your computer's Bluetooth (a notification or a small window) and enter the passkey for the device."
    : waited < 6 ? "" : attempt === "ble"
    ? "Still waiting. Check that the device is on and close to the computer, and that no other app or computer is connected to it."
    : "Still waiting. Check that no other program or browser tab is using the port.");
</script>

<div class="progress" role="status" aria-live="polite">
  <div class="progress-head"><span class="spinner" aria-hidden="true"></span><strong>Connecting…</strong></div>
  <ol class="log">
    {#each log as line, i}
      <li class={{ now: i === log.length - 1 }}>
        <span class="at">+{line.at.toFixed(1)} s</span>
        <span>{line.text}{#if i === log.length - 1} <span class="wait">· waiting {waited.toFixed(1)} s</span>{/if}</span>
      </li>
    {/each}
  </ol>
  {#if hint}<p class="help">{hint}</p>{/if}
  {#if cancellable}<button class="btn btn--tinted" type="button" onclick={oncancel}>Cancel connection</button>{/if}
</div>
