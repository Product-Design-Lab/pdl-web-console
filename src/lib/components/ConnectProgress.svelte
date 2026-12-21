<script lang="ts">
  import ConnectLog from "./ConnectLog.svelte";
  import { phaseText, elapsedText, type Phase } from "#lib/connect";
  /* A connection attempt: a spinner, what is happening now, how long it has taken, help when it is slow, and Cancel.
   * The full log is behind "Connection details". Nothing here is a live region: the screen reader is told about the
   * phase by the one region in the connect card, so the running timer is never read out. */
  let { log, nowMs, startedAt, lastLineAt, phase, name, hint, cancellable, oncancel }: {
    log: { at: number; text: string }[]; nowMs: number; startedAt: number; lastLineAt: number; phase: Phase; name: string | null;
    hint: string; cancellable: boolean; oncancel: () => void;
  } = $props();
  /* the hint can be closed; it stays closed for this attempt until a different hint comes */
  let closed = $state("");
  const hintKey = $derived(startedAt + " " + hint);
</script>

<div class="progress">
  <div class="progress-head">
    <span class="spinner" aria-hidden="true"></span>
    <div class="progress-text">
      <strong>{name ? "Connecting to " + name + "…" : "Connecting…"}</strong>
      <span class="phase">{phase === "connecting" ? "Opening the connection…" : phaseText(phase, name)}</span>
    </div>
    <span class="elapsed" aria-hidden="true">{elapsedText((nowMs - startedAt) / 1000)}</span>
  </div>
  {#if hint && closed !== hintKey}
    <div class="help closable"><p>{hint}</p><button class="btn btn--quiet icon" type="button" aria-label="Close" title="Close" onclick={() => (closed = hintKey)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
  {/if}
  {#if cancellable}<button class="btn btn--tinted" type="button" onclick={oncancel}>Cancel</button>{/if}
  <ConnectLog {log} {nowMs} {lastLineAt} live />
</div>
