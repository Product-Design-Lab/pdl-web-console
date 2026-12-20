import test from "node:test";
import assert from "node:assert";
import { THEMES } from "../src/lib/themes.ts";
import { contrast } from "../src/lib/contrast.ts";

const COLOURS = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const;
for (const [name, t] of Object.entries(THEMES)) {
  test(`${name}: every text colour reaches 4.5:1 on the background`, () => {
    const bad: string[] = [];
    for (const c of ["foreground", ...COLOURS, ...COLOURS.map(c => "bright" + c[0].toUpperCase() + c.slice(1))]) {
      const r = contrast(t[c], t.background);
      if (r < 4.5) bad.push(`${c} ${t[c]} ${r.toFixed(2)}`);
    }
    assert.deepEqual(bad, []);
  });
  test(`${name}: normal and bright variants stay distinct`, () => {
    for (const c of COLOURS) assert.notEqual(t[c].toLowerCase(), t["bright" + c[0].toUpperCase() + c.slice(1)].toLowerCase(), c);
  });
}
test("contrast helper matches known values", () => {
  assert.equal(contrast("#000000", "#ffffff").toFixed(1), "21.0");
  assert.equal(contrast("#777777", "#777777"), 1);
});
