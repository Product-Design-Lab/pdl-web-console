// npm test: run tests/*.test.ts on any Node.
// A Node that runs TypeScript itself (process.features.typescript) runs them as they are. Otherwise (older Node, or a Node
// built without TypeScript, as some Linux packages are) each test is bundled to plain JavaScript with rolldown, which Vite
// already brings, into .test-build/ at the repo root, so the tests' own paths (../src/..., ../static/...) still resolve.
// An agent that cannot run the tests must not report them as passed: this makes sure it can.
import { spawnSync } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const tests = readdirSync(join(root, "tests")).filter(f => f.endsWith(".test.ts")).sort();
if (!tests.length) { console.error("No tests found in tests/."); process.exit(1); }
const only = process.argv.slice(2);   // npm test -- zip help   runs just those
const chosen = only.length ? tests.filter(f => only.some(o => f.startsWith(o))) : tests;

let files;
if (process.features.typescript) files = chosen.map(f => join(root, "tests", f));
else {
  const { build } = await import("rolldown");
  const out = join(root, ".test-build");
  rmSync(out, { recursive: true, force: true });
  await build({
    input: Object.fromEntries(chosen.map(f => [f.replace(/\.ts$/, ""), join(root, "tests", f)])),
    platform: "node", external: [/^node:/], logLevel: "warn",
    output: { dir: out, format: "esm", entryFileNames: "[name].mjs", chunkFileNames: "_[name]-[hash].mjs" },
  });
  files = chosen.map(f => join(out, f.replace(/\.ts$/, ".mjs")));
  console.log(`(This Node cannot run TypeScript, so the ${files.length} test files were bundled into .test-build/ first.)`);
}
const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit", cwd: root });
process.exit(r.status ?? 1);
