<script lang="ts">
  let { log }: { log: { at: number; text: string }[] } = $props();
</script>

<details class="failed-log">
  <summary>Connection log</summary>
  <ol class="log">{#each log as line}<li><span class="at">+{line.at.toFixed(1)} s</span><span>{line.text}</span></li>{/each}</ol>
</details>
