import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

// A static site written to build/.
// Script and styles are inlined into the page, and paths are relative, so it works from a file and under any
// base path such as https://product-design-lab.github.io/pdl-web-console/.
export default defineConfig({
  plugins: [sveltekit({
    adapter: adapter({ strict: true }),
    output: { bundleStrategy: "inline" },
    paths: { relative: true },
    router: { type: "hash" },   // works from any address: a file, a sub-folder, GitHub Pages
  })],
});
