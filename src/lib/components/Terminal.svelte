<script lang="ts">
  import { onMount } from "svelte";
  import { Terminal } from "@xterm/xterm";
  import { FitAddon } from "@xterm/addon-fit";
  import "@xterm/xterm/css/xterm.css";
  import { terminalReading } from "#lib/session";

  let { theme, ondata, onresize, inactive = false, dimmed = false }: { theme: Record<string, string>; ondata: (d: string) => void; onresize: (s: { cols: number; rows: number }) => void; inactive?: boolean; dimmed?: boolean } = $props();   // dimmed: the link is lost, so what is on screen is history, not a live prompt   // inactive: hidden behind the connect card, so not reachable by keyboard or screen reader
  let el: HTMLDivElement;
  let term: Terminal;
  const fitAddon = new FitAddon();

  let fixed = $state(false);   // replay: the recording's own size, scrolling if it is bigger than the window

  export function write(data: Uint8Array | string) { term.write(data); }
  /** Show a recording at its own size (cols x rows), or null to follow the window again. */
  export function setSize(s: { cols: number; rows: number } | null) {
    if (s) { fixed = true; term.resize(s.cols, s.rows); }
    else { fixed = false; fit(); }
  }
  export function reset() { term.reset(); }
  export function focus() { term.focus(); }
  export function fit() { if (fixed) return; try { fitAddon.fit(); } catch (_) {} }
  export function size() { return { cols: term.cols, rows: term.rows }; }

  onMount(() => {
    const family = () => getComputedStyle(document.documentElement).getPropertyValue("--font-console").trim();   // one font list for the whole page (app.css)
    term = new Terminal({ fontFamily: family(), fontSize: 14, lineHeight: 1.35, letterSpacing: 0, cursorBlink: true, scrollback: 10000, theme, screenReaderMode: true, windowOptions: { getWinSizeChars: true } });   // answers a shell asking for the window size (ESC [18t), so a full-screen program fits
    term.loadAddon(fitAddon);
    term.open(el);
    term.onData(d => ondata(d));
    term.onResize(s => onresize(s));
    /* Tab goes to the device (shell completion), so Shift+Tab is the way out of the console for keyboard users. */
    term.attachCustomKeyEventHandler(e => !(e.key === "Tab" && e.shiftKey && e.type === "keydown"));
    const reading = () => {
      const r = terminalReading(term.buffer.active.type === "alternate");
      term.options.screenReaderMode = r.screenReaderMode;
      term.textarea?.setAttribute("aria-label", r.label.replace(/\.$/, "") + ". Tab is sent to the device; press Shift+Tab to leave the console.");
    };
    term.buffer.onBufferChange(reading);
    reading();
    /* The cell size comes from the font, so measure again once it has loaded, or the column count would be wrong. */
    let gone = false;
    document.fonts.load("14px " + family().split(",")[0]).then(() => { if (gone) return; term.options.fontFamily = family() + " "; term.options.fontFamily = family(); fit(); });
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    return () => { gone = true; ro.disconnect(); term.dispose(); };
  });

  $effect(() => { if (term) term.options.theme = theme; });
</script>

<div id="term" class={{ fixed, dimmed }} bind:this={el} inert={inactive} aria-hidden={inactive}></div>
