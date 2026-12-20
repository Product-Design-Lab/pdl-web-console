import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// A static site written to site/ and committed with the source: GitHub only publishes it, it never builds it.
// Script and styles are inlined into the page, and paths are relative, so it works from a file and under any
// base path such as https://product-design-lab.github.io/pdl-web-console/.
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },   // shown in the settings menu
  plugins: [sveltekit({
    adapter: adapter({ pages: "site", assets: "site", precompress: false, strict: true }),   // committed output, published as is
    output: { bundleStrategy: "inline" },
    paths: { relative: true },
    router: { type: "hash" },   // works from any address: a file, a sub-folder, GitHub Pages
  })],
});
