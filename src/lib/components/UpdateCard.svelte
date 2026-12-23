<script lang="ts">
  import { tick } from "svelte";
  import { restartHint, versionNote, isBusy, type UpdateState } from "#lib/updatecard";
  let { view, onchoose, oninstall, onstop, onclose, onretry }: {
    view: UpdateState; onchoose: (files: File[]) => void; oninstall: () => void; onstop: () => void; onclose: () => void; onretry: () => void;
  } = $props();
  let input = $state<HTMLInputElement>(), card = $state<HTMLElement>();
  const busy = $derived(isBusy(view));
  function picked() { const f = [...(input?.files ?? [])]; if (f.length) onchoose(f); if (input) input.value = ""; }
  /* a dropped file is taken by the page (anywhere in the window), not here */
  function key(e: KeyboardEvent) { if (e.key === "Escape" && !busy) { e.stopPropagation(); onclose(); } }
  /* each state's main button takes focus; a state with no main action focuses its heading so the keyboard stays in the card */
  const note = $derived(view.kind === "ready" && !view.mixed ? versionNote(view.version, view.from) : "");   // same or older than the device's
  const kind = $derived(view.kind);   // the page redraws the card several times a second: focus moves only when the state itself changes
  $effect(() => { kind; tick().then(() => (card?.querySelector<HTMLElement>("[data-main]") ?? card?.querySelector<HTMLElement>("h2"))?.focus()); });
  const heading = $derived(view.kind === "sending" ? "Sending firmware" : view.kind === "restarting" ? "Restarting" : view.kind === "done" ? (view.version ? "Updated" : "Firmware sent") : view.kind === "error" ? view.title : "Update firmware");
  const live = $derived(view.kind === "restarting" ? (view.step === "waiting" ? "Waiting for the device to restart" : view.step === "checking" ? "Checking the new version" : "Preparing the new version") : view.kind === "done" ? (view.version ? "Updated to version " + view.version : "Firmware sent. The device checks it, then starts it") : view.kind === "error" ? view.title + ". " + view.text : "");
</script>

<svelte:window onkeydown={key} />
<section class="connect update-layer" aria-labelledby="update-title">
  <div class="card" bind:this={card}>
    <h2 id="update-title" tabindex="-1">{heading}</h2>
    <div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{live}</div>
    <input type="file" accept=".zip,.bin,.img" multiple hidden bind:this={input} onchange={picked} />

    {#if view.kind === "choose"}
      <button class="drop" type="button" data-main onclick={() => input?.click()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M7 9l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>
        <span class="drop-title">Drop the firmware here</span>
        <span class="drop-or">or choose a file</span>
      </button>
      <div class="choices"><button class="btn btn--quiet" type="button" onclick={onclose}>Cancel</button></div>
    {:else if view.kind === "ready"}
      <div class="file">
        <b>{view.name}</b>
        <span class="pair">{#if view.from}<span>{view.from}</span><span class="arrow" aria-label="to">→</span>{/if}<span class="to">{view.version}</span><span class="size">{view.size}</span></span>
      </div>
      {#if view.mixed}<p class="note">These files are different versions</p>{/if}
      {#if note}<p class="note">{note}</p>{/if}
      <div class="choices">
        <button class="btn btn--prominent" type="button" data-main onclick={oninstall}>Install</button>
        <button class="btn btn--quiet" type="button" onclick={() => input?.click()}>Choose another file</button>
        <button class="btn btn--quiet" type="button" onclick={onclose}>Cancel</button>
      </div>
    {:else if view.kind === "sending"}
      <div class="readout">
        <div class="pct" aria-hidden="true">{view.pct}<small>%</small></div>
        <div class="track" role="progressbar" aria-label="Sending firmware" aria-valuemin="0" aria-valuemax="100" aria-valuenow={view.pct}><span style="transform: scaleX({view.pct / 100})"></span></div>
        <div class="meter"><span>{view.sent} of {view.total}</span><span>{view.left}</span></div>
      </div>
      <p class="sub">{view.name}</p>
      <div class="choices"><button class="btn btn--quiet" type="button" data-main onclick={onstop}>Stop</button></div>
    {:else if view.kind === "restarting"}
      <ul class="steps">
        <li class="did"><svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Firmware sent</li>
        {#if view.step === "checking"}
          <li class="did"><svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Device restarted</li>
          <li><span class="spinner" aria-hidden="true"></span>Checking the new version</li>
        {:else}
          <li><span class="spinner" aria-hidden="true"></span>{view.step === "waiting" ? "Waiting for the device" : "Preparing the new version"}<span class="clock" aria-hidden="true">{view.seconds} s</span></li>
        {/if}
      </ul>
      {#if restartHint(view.seconds) && view.step === "waiting"}<p class="note">{restartHint(view.seconds)}</p>{/if}
      <div class="choices"><button class="btn btn--quiet" type="button" onclick={onstop}>Stop waiting</button></div>
    {:else if view.kind === "done"}
      {#if view.version}
        <div class="file">
          <span class="pair big">{#if view.before}<span>{view.before}</span><span class="arrow" aria-label="to">→</span>{/if}<span class="to">{view.version}</span></span>
          <span>Now running</span>
        </div>
      {:else}<p>The device checks it, then starts it.</p>{/if}
      <div class="choices"><button class="btn btn--prominent" type="button" data-main onclick={onclose}>Done</button></div>
    {:else}
      <p>{view.text}</p>
      <div class="choices">
        {#if view.action === "retry"}<button class="btn btn--prominent" type="button" data-main onclick={onretry}>Try again</button>{/if}
        {#if view.action === "choose"}<button class="btn btn--prominent" type="button" data-main onclick={() => input?.click()}>Choose another file</button>{/if}
        <button class="btn {view.action === 'none' ? 'btn--prominent' : 'btn--quiet'}" type="button" data-main={view.action === "none" ? "" : undefined} onclick={onclose}>Close</button>
      </div>
    {/if}
  </div>
</section>
