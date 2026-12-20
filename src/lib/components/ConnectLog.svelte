<script lang="ts">
  /* The complete timestamped log, for diagnosis. It is not a live region. */
  let { log, nowMs = 0, lastLineAt = 0, live = false }: { log: { at: number; text: string }[]; nowMs?: number; lastLineAt?: number; live?: boolean } = $props();
</script>

<details class="failed-log">
  <summary>Connection Details</summary>
  <ol class="log">
    {#each log as line, i}
      <li class={{ now: live && i === log.length - 1 }}><span class="at">+{line.at.toFixed(1)} s</span><span>{line.text}{#if live && i === log.length - 1} <span class="wait">· waiting {Math.max(0, (nowMs - lastLineAt) / 1000).toFixed(1)} s</span>{/if}</span></li>
    {/each}
  </ol>
</details>
