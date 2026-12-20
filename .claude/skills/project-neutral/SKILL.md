---
name: project-neutral
description: The web console must stay free of product, customer and device names. Use when writing or editing code, tests, docs, README pictures, the demo device or examples in this repo.
---

# Keep the console project-neutral

The page is a general console for any device. It knows nothing about any product.

- No product, customer or device names in code, tests, docs, examples or pictures. The simulated device used for the README pictures (`scripts/screenshots/demo-device.js`) is "Demo device" from "Demo Co".
- The only company name allowed is the owner's in the footer, the licence and the README licence section.
- Behaviour that is specific to one device's firmware (the width of its `help`, the wording of its `probe`) belongs in that device's firmware, not here.
