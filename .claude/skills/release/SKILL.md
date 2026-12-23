---
name: release
description: How to prepare a change for publishing in the web console repo - rebuild and verify site/, refresh the README pictures, check, commit. Use whenever the user asks to deploy, publish, release, rebuild the site or update the screenshots.
---

# Releasing the console

GitHub only publishes the committed `site/`; it never builds. A change that is not rebuilt is not published.

1. `npm run deploy` - type check, tests, build, verify, smoke (the dev page and the built page opened in headless Chrome), e2e (the connection flows with a simulated device), clip:check (the installed Chrome and Edge still work the way the Bluetooth clips show; if not, correct the words and run `npm run clip -- --window`, which takes the keyboard focus: ask first), then `git add site`. It stops at the first failure, so a failing test means `site/` was **not** rebuilt, and a failing smoke means the page does not start: fix it, never skip it.
2. If the interface changed, run `npm run screenshots` (needs Chrome and Python with Pillow) so the pictures in `docs/images/` and the README match. Look at a few of them.
3. Commit the source, `site/` and the images **together** (only the last commit of a series has a current `site/`; `npm run verify` fails on earlier ones).
4. Do not commit or push unless the owner asks in that turn. Never push to `master` without being told.

A rebuild changes `site/index.html` and `site/_app/version.json` even when the code did not (SvelteKit stamps each build); that is expected.
