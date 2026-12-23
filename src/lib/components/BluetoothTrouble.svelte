<script lang="ts">
  /* Bluetooth was clicked in a browser that has none: its own card in place of the connect card, with what is wrong, what to
   * do and Back (or Escape). Chrome and Edge on Linux keep Web Bluetooth behind a setting (problem.setting). A page cannot open
   * their settings, so the card gives the address with Copy and a short silent clip of the setting being turned on. The
   * words say all the clip shows, so the clip is hidden from screen readers. With reduced motion it does not start by itself
   * and rests on its last step. Focus goes to the title, described by the words, so the card opens at its top on a small
   * screen and both are read out; the live region says only "Address copied". */
  import { onMount } from "svelte";
  import CopyCommand from "./CopyCommand.svelte";
  import { BLUETOOTH_SETTINGS, type BluetoothProblem } from "#lib/help";
  // built into the page, which stays one file; made and checked against each browser by scripts/bluetooth-clip.mjs
  import chrome from "../bluetooth-on.mp4?inline";
  import edge from "../bluetooth-on-edge.mp4?inline";
  const clips = { chrome, edge };
  let { problem, onback }: { problem: BluetoothProblem; onback: () => void } = $props();
  let title: HTMLHeadingElement, video = $state<HTMLVideoElement>(), paused = $state(true), copied = $state(false);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const play = () => { video?.play().catch(() => {}); };
  onMount(() => { title.focus(); if (!still) play(); });
  function toggle() { if (video?.paused) play(); else video?.pause(); }
  function key(e: KeyboardEvent) { if (e.key === "Escape") { e.stopPropagation(); onback(); } }
</script>

<svelte:window onkeydown={key} />

<section class="connect" aria-labelledby="ble-trouble-title">
  <div class="card ble-trouble">
    <h2 id="ble-trouble-title" tabindex="-1" bind:this={title} aria-describedby="ble-trouble-text">{problem.title}</h2>
    <div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{copied ? "Address copied" : ""}</div>
    <p id="ble-trouble-text">{problem.text}</p>
    {#if problem.setting}
      <CopyCommand command={BLUETOOTH_SETTINGS[problem.setting].address} what="address" bind:copied />
      <div class="clip">
        <video bind:this={video} bind:paused src={clips[problem.setting]} width="640" height="506" muted loop playsinline preload="auto" aria-hidden="true" tabindex="-1"
          onloadedmetadata={() => { if (still && video) video.currentTime = 7; }}></video>
        <button class="btn icon" type="button" aria-label={paused ? "Play the clip" : "Pause the clip"} title={paused ? "Play" : "Pause"} onclick={toggle}>
          {#if paused}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>{:else}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>{/if}
        </button>
      </div>
    {/if}
    <button class="btn btn--tinted" type="button" onclick={onback}>Back</button>
  </div>
</section>
