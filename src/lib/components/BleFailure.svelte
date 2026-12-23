<script lang="ts">
  /* A Bluetooth attempt that failed: its own card in place of the connect card, with why, Try again and Choose another
   * device. When pairing failed on desktop Linux it also hands out the pairing script (the same for every device: it lists
   * the named devices it finds) and the command that runs it, with Copy. The script asks for the passkey itself; this card never does.
   * When the device has no console service the page knows (failure.service), it asks for the UUID instead of offering Try again,
   * and says where to find it: the script's services list on Linux, Chrome's own Bluetooth page elsewhere.
   * Back (or Escape) returns to the connect card. The card has its one live region; the connect card is not shown. */
  import { onMount, tick, untrack } from "svelte";
  import ConnectLog from "./ConnectLog.svelte";
  import CopyCommand from "./CopyCommand.svelte";
  import { recoveryHeading, RECOVERY_ACTIONS } from "#lib/connect";
  import { PAIRING_COMMAND, SERVICES_COMMAND, BLUETOOTH_PAGE, isDesktopLinux } from "#lib/help";
  import { parseUuid } from "#lib/service";
  let { failure, log, onretry, onchoose, onback, onpairscript, onservice }: {
    failure: { name: string | null; text: string; pairScript?: boolean; service?: string }; log: { at: number; text: string }[];
    onretry: () => void; onchoose: () => void; onback: () => void; onpairscript: () => void; onservice: (uuid: string) => void;
  } = $props();
  // spoken: the live region starts empty and is filled a moment later, since many screen readers skip what a new region holds at first
  let retryButton = $state<HTMLButtonElement>(), copied = $state(false), spoken = $state(false);
  onMount(() => {
    tick().then(() => (field ?? retryButton)?.focus());
    const t = setTimeout(() => (spoken = true), 150);
    return () => clearTimeout(t);
  });

  // the UUID of the console service, when the page could not find one by itself
  const asks = $derived(failure.service !== undefined), linux = isDesktopLinux(navigator.userAgent), where = linux ? SERVICES_COMMAND : BLUETOOTH_PAGE;
  let field = $state<HTMLInputElement>(), uuid = $state(untrack(() => failure.service ?? "")), wrong = $state("");
  function submit(e: SubmitEvent) {
    e.preventDefault();
    const u = parseUuid(uuid);
    if (u) onservice(u); else { wrong = "This is not a UUID. It looks like ffe0 or 0000ffe0-0000-1000-8000-00805f9b34fb."; field?.focus(); }
  }

  function key(e: KeyboardEvent) { if (e.key === "Escape") { e.stopPropagation(); onback(); } }
  const heading = $derived(recoveryHeading(failure.name));
</script>

<svelte:window onkeydown={key} />

<section class="connect" aria-labelledby="ble-failure-title">
  <div class="card ble-failure">
    <h2 id="ble-failure-title">{heading}</h2>
    <!-- the one live region of this screen: the outcome once, then "Copied" -->
    <div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{copied ? (asks && !linux ? "Address copied" : "Command copied") : wrong ? wrong : !spoken ? "" : heading + ". " + failure.text + (failure.pairScript ? " " + PAIRING_COMMAND : "")}</div>
    <p id="ble-failure-why">{failure.text}</p>
    {#if failure.pairScript}
      <div class="pair-script">
        <button class="btn btn--tinted" type="button" onclick={onpairscript}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M4 19h16"/></svg>Download pairing script</button>
        <CopyCommand command={PAIRING_COMMAND} bind:copied />
      </div>
    {/if}
    {#if asks}
      <form id="service-form" class="service-form" onsubmit={submit} novalidate>
        <label for="service-uuid">Service UUID</label>
        <input id="service-uuid" type="text" bind:this={field} bind:value={uuid} oninput={() => (wrong = "")} autocomplete="off" autocapitalize="off" spellcheck="false" aria-invalid={!!wrong} aria-describedby={wrong ? "service-wrong" : "ble-failure-why"} />
        {#if wrong}<p id="service-wrong" class="wrong">{wrong}</p>{/if}
      </form>
      <div class="pair-script">
        <p class="where">{linux ? "This script lists the device's services:" : "Chrome lists the device's services here:"}</p>
        {#if linux}<button class="btn btn--tinted" type="button" onclick={onpairscript}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M4 19h16"/></svg>Download script</button>{/if}
        <CopyCommand command={where} what={linux ? "command" : "address"} bind:copied />
      </div>
    {/if}
    <div class="choices">
      {#if asks}<button class="btn btn--prominent" type="submit" form="service-form">Connect</button>
      {:else}<button class="btn btn--prominent" type="button" bind:this={retryButton} aria-describedby="ble-failure-why" onclick={onretry}>{RECOVERY_ACTIONS.primary}</button>{/if}
      <button class="btn btn--tinted" type="button" onclick={onchoose}>{RECOVERY_ACTIONS.secondary}</button>
      <button class="btn btn--quiet" type="button" onclick={onback}>Back</button>
    </div>
    {#if log.length}<ConnectLog {log} />{/if}
  </div>
</section>
