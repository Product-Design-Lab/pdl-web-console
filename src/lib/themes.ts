/* Terminal palettes. "light" and "dark" use the classic colours of the macOS terminal (Basic and Pro profiles),
 * "aubergine" the colours of the default Ubuntu terminal (background #300a24, Tango-style palette). They are matched
 * to those terminals on purpose, so a few combinations (blue on black) are below 4.5:1 contrast, as in the originals. */
export const THEMES: Record<"light" | "dark" | "aubergine", Record<string, string>> = {
  light: { background: "#ffffff", foreground: "#000000", cursor: "#7f7f7f", cursorAccent: "#ffffff", selectionBackground: "rgba(0,98,255,.25)",
    black: "#000000", red: "#990000", green: "#00a600", yellow: "#999900", blue: "#0000b2", magenta: "#b200b2", cyan: "#00a6b2", white: "#bfbfbf",
    brightBlack: "#666666", brightRed: "#e50000", brightGreen: "#00d900", brightYellow: "#e5e500", brightBlue: "#0000ff", brightMagenta: "#e500e5", brightCyan: "#00e5e5", brightWhite: "#e5e5e5" },
  dark: { background: "#000000", foreground: "#f2f2f2", cursor: "#f2f2f2", cursorAccent: "#000000", selectionBackground: "rgba(255,255,255,.25)",
    black: "#000000", red: "#990000", green: "#00a600", yellow: "#999900", blue: "#0000b2", magenta: "#b200b2", cyan: "#00a6b2", white: "#bfbfbf",
    brightBlack: "#666666", brightRed: "#e50000", brightGreen: "#00d900", brightYellow: "#e5e500", brightBlue: "#0000ff", brightMagenta: "#e500e5", brightCyan: "#00e5e5", brightWhite: "#e5e5e5" },
  aubergine: { background: "#300a24", foreground: "#ffffff", cursor: "#ffffff", cursorAccent: "#300a24", selectionBackground: "rgba(255,255,255,.25)",
    black: "#2e3436", red: "#cc0000", green: "#4e9a06", yellow: "#c4a000", blue: "#3465a4", magenta: "#75507b", cyan: "#06989a", white: "#d3d7cf",
    brightBlack: "#555753", brightRed: "#ef2929", brightGreen: "#8ae234", brightYellow: "#fce94f", brightBlue: "#729fcf", brightMagenta: "#ad7fa8", brightCyan: "#34e2e2", brightWhite: "#eeeeec" },
};
export const KEYS: Record<string, string> = { esc: "\x1b", tab: "\t", up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", left: "\x1b[D", "ctrl-c": "\x03" };
