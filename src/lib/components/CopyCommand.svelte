<script lang="ts">
  /* A shell command to run, with Copy. Without clipboard access the command is selected instead, so Ctrl+C copies it.
   * copied is true for 2 s after a copy, for the caller's live region. */
  import { onDestroy } from "svelte";
  let { command, what = "command", copied = $bindable(false) }: { command: string; what?: string; copied?: boolean } = $props();
  let el = $state<HTMLElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(timer));
  async function copy() {
    try { await navigator.clipboard.writeText(command); }
    catch (_) {
      const r = document.createRange(); if (el) r.selectNodeContents(el); getSelection()?.removeAllRanges(); getSelection()?.addRange(r); return;
    }
    copied = true; clearTimeout(timer); timer = setTimeout(() => (copied = false), 2000);
  }
</script>

<div class="command">
  <code bind:this={el}>{#each command.split(" ") as word, i}{#if i}{" "}{/if}<span class="word">{word}</span>{/each}</code>
  <button class="btn btn--quiet icon" type="button" aria-label={copied ? "Copied" : "Copy " + what} title={copied ? "Copied" : "Copy " + what} onclick={copy}>
    {#if copied}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
    {:else}<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>{/if}
  </button>
</div>
