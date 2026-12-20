<script lang="ts">
  import { formatTime } from "#lib/replay";

  let { position, duration, playing, speed = $bindable(), marker, ontoggle, onseek, onscrub }: {
    position: number; duration: number; playing: boolean; speed: number; marker: string;
    ontoggle: () => void; onseek: (t: number) => void; onscrub: (on: boolean) => void;
  } = $props();
  const atEnd = $derived(duration > 0 && position >= duration);
</script>

<div class="replay" role="group" aria-label="Replay controls">
  <button class="btn play" type="button" onclick={ontoggle} aria-label={playing ? "Pause" : atEnd ? "Replay from the start" : "Play"}>
    {#if playing}
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg>
    {:else if atEnd}
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4" /></svg>
    {:else}
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z" class="fill" /></svg>
    {/if}
  </button>
  <span class="time" aria-hidden="true">{formatTime(position)} / {formatTime(duration)}</span>
  <input class="scrub" type="range" min="0" max={duration} step="0.01" value={position} disabled={duration === 0}
    aria-label="Position in the recording" aria-valuetext={formatTime(position) + " of " + formatTime(duration)}
    oninput={e => onseek(+e.currentTarget.value)}
    onpointerdown={() => onscrub(true)} onpointerup={() => onscrub(false)} onpointercancel={() => onscrub(false)}
    onkeydown={() => onscrub(false)} />
  <label class="speed">Speed
    <select bind:value={speed}>
      {#each [0.5, 1, 2, 4, 8] as s}<option value={s}>{s}×</option>{/each}
    </select>
  </label>
  {#if marker}<span class="marker" title="Latest note in the recording">{marker}</span>{/if}
</div>
