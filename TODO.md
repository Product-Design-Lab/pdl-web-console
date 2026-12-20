# TODO

## Font and font-size options
A menu like the theme menu (an "Aa" button next to the theme button, a labelled radio group, the choice kept in `localStorage`).
- Terminal font: JetBrains Mono (default) or the system monospace font. More choices (for example Geist Mono) each need their font downloaded and built into `index.html` (about 30 to 40 KB each); Sarasa Mono SC is too large to bundle.
- Interface font: Geist (default) or the system font.
- Terminal font size: 12, 14 (default), 16, 18 px. Useful on phones and when sharing a screen.
- After any terminal change: measure the cells again and call `fit()` (as Terminal.svelte already does once the font has loaded).
- On a narrow window the button shows only its icon, beside the theme button.
- Add tests (menu markup, saved choice, applied font stack) and regenerate the pictures (`npm run screenshots`).
