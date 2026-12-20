<script lang="ts">
  import "../app.css";
  let { children } = $props();
</script>

<svelte:head><title>Web Console</title></svelte:head>
{@render children()}
