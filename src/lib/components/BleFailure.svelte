<script lang="ts">
  /* A Bluetooth attempt that failed: its own card in place of the connect card, with why, Try again and Choose another
   * device. When pairing failed on desktop Linux it also hands out the pairing script (the same for every device: it lists
   * the named devices it finds) and the command that runs it, with Copy. The script asks for the passkey itself; this card never does.
   * Back (or Escape) returns to the connect card. The card has its one live region; the connect card is not shown. */
  import { onMount, tick } from "svelte";
  import ConnectLog from "./ConnectLog.svelte";
  import { recoveryHeading, RECOVERY_ACTIONS } from "#lib/connect";
  import { PAIRING_COMMAND } from "#lib/help";
  let { failure, log, onretry, onchoose, onback, onpairscript }: {
    failure: { name: string | null; text: string; pairScript?: boolean }; log: { at: number; text: string }[];
    onretry: () => void; onchoose: () => void; onback: () => void; onpairscript: () => void;
  } = $props();
  // spoken: the live region starts empty and is filled a moment later, since many screen readers skip what a new region holds at first
  let retryButton = $state<HTMLButtonElement>(), copied = $state(false), commandEl = $state<HTMLElement>(), spoken = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  onMount(() => {
    tick().then(() => retryButton?.focus());
    const t = setTimeout(() => (spoken = true), 150);
    return () => { clearTimeout(copiedTimer); clearTimeout(t); };
  });

  async function copy() {
    try { await navigator.clipboard.writeText(PAIRING_COMMAND); }
    catch (_) {   // no clipboard access: select the command so Ctrl+C copies it
      const r = document.createRange(); if (commandEl) r.selectNodeContents(commandEl); getSelection()?.removeAllRanges(); getSelection()?.addRange(r); return;
    }
    copied = true; clearTimeout(copiedTimer); copiedTimer = setTimeout(() => (copied = false), 2000);
  }
  function key(e: KeyboardEvent) { if (e.key === "Escape") { e.stopPropagation(); onback(); } }
  const heading = $derived(recoveryHeading(failure.name));
</script>

<svelte:window onkeydown={key} />

<section class="connect" aria-labelledby="ble-failure-title">
  <div class="card ble-failure">
    <h2 id="ble-failure-title">{heading}</h2>
    <!-- the one live region of this screen: the outcome once, then "Copied" -->
    <div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{copied ? "Command copied" : !spoken ? "" : heading + ". " + failure.text + (failure.pairScript ? " " + PAIRING_COMMAND : "")}</div>
    <p id="ble-failure-why">{failure.text}</p>
    {#if failure.pairScript}
      <div class="pair-script">
        <button class="btn btn--tinted" type="button" onclick={onpairscript}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M4 19h16"/></svg>Download pairing script</button>
        <div class="command">
          <code bind:this={commandEl}>{#each PAIRING_COMMAND.split(" ") as word, i}{#if i}{" "}{/if}<span class="word">{word}</span>{/each}</code>
          <button class="btn btn--quiet icon" type="button" aria-label={copied ? "Copied" : "Copy command"} title={copied ? "Copied" : "Copy command"} onclick={copy}>
            {#if copied}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
            {:else}<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>{/if}
          </button>
        </div>
      </div>
    {/if}
    <div class="choices">
      <button class="btn btn--prominent" type="button" bind:this={retryButton} aria-describedby="ble-failure-why" onclick={onretry}>{RECOVERY_ACTIONS.primary}</button>
      <button class="btn btn--tinted" type="button" onclick={onchoose}>{RECOVERY_ACTIONS.secondary}</button>
      <button class="btn btn--quiet" type="button" onclick={onback}>Back</button>
    </div>
    {#if log.length}<ConnectLog {log} />{/if}
  </div>
</section>
