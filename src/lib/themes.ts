/* Terminal palettes. Every one of the 16 text colours reaches 4.5:1 against its own background (tests/themes.test.ts
 * checks it), so a colour is never chosen for its look in a historic terminal at the cost of being unreadable. The
 * hues follow the familiar terminal palettes: "light" and "dark" the macOS Basic and Pro profiles, "aubergine" the
 * Ubuntu terminal (background #300a24). Where the original was too dim, the colour was moved along its own hue only as
 * far as needed; normal and bright variants stay distinct. "black" on a dark background and "white" on a light one are
 * the two colours that cannot be what they are named and stay readable, so they are mid grey. */
export const THEMES: Record<"light" | "dark" | "aubergine", Record<string, string>> = {
  light: { background: "#ffffff", foreground: "#000000", cursor: "#7f7f7f", cursorAccent: "#ffffff", selectionBackground: "rgba(0,98,255,.25)",
    black: "#000000", red: "#a50000", green: "#006e00", yellow: "#6b6b00", blue: "#0000b2", magenta: "#a000a0", cyan: "#007078", white: "#6e6e6e",
    brightBlack: "#595959", brightRed: "#d10000", brightGreen: "#008a00", brightYellow: "#857700", brightBlue: "#3535ff", brightMagenta: "#c400c4", brightCyan: "#007f88", brightWhite: "#4d4d4d" },
  dark: { background: "#000000", foreground: "#f2f2f2", cursor: "#f2f2f2", cursorAccent: "#000000", selectionBackground: "rgba(255,255,255,.25)",
    black: "#777777", red: "#ff3b3b", green: "#00a600", yellow: "#999900", blue: "#6666ff", magenta: "#d100d1", cyan: "#00a6b2", white: "#bfbfbf",
    brightBlack: "#969696", brightRed: "#ff7070", brightGreen: "#00d900", brightYellow: "#e5e500", brightBlue: "#8f8fff", brightMagenta: "#ff4dff", brightCyan: "#00e5e5", brightWhite: "#e5e5e5" },
  aubergine: { background: "#300a24", foreground: "#ffffff", cursor: "#ffffff", cursorAccent: "#300a24", selectionBackground: "rgba(255,255,255,.25)",
    black: "#858a8c", red: "#ff4a4a", green: "#4e9a06", yellow: "#c4a000", blue: "#5f8fd0", magenta: "#a47aab", cyan: "#06989a", white: "#d3d7cf",
    brightBlack: "#a0a4a5", brightRed: "#ff7a7a", brightGreen: "#8ae234", brightYellow: "#fce94f", brightBlue: "#8cb4e8", brightMagenta: "#c79bcf", brightCyan: "#34e2e2", brightWhite: "#eeeeec" },
};
export const KEYS: Record<string, string> = { esc: "\x1b", tab: "\t", up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", left: "\x1b[D", "ctrl-c": "\x03" };
