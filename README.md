# Brain Pulse

Live app: https://peterkuo.github.io/brain-pulse/
Public directory: https://peterkuo.github.io/webApps/

**Brain Pulse** (60 秒專注體溫計) is a quiet, zero-CDN, local-only daily alertness check inspired by minimalist precision instruments. In 60 seconds, it links three cognitive micro-tests with your daily habit anchors (Wake, Pre-coffee, Post-coffee, Anytime):

1. **Chimp Sequence Memory** (20s, 35%) — classic Ayumu hide-on-1 rule (optional 1.2s flash mode), optimized for single-thumb mobile grids.
2. **Visual Reaction Time** (20s, 35%) — sub-millisecond `performance.now()` timing on `pointerdown`, median ms with gentle false-start penalties.
3. **Direction Inhibition (Flanker)** (20s, 30%) — 5-arrow Eriksen task measuring center-arrow focus accuracy and interference cost.

Solo practice modes are available for all three drills, including an endless single-thumb **Chimp Rush**.

## Features & Privacy
- **14 / 30-day trend curve** (crisp inline SVG) filterable by habit anchor, plus personal bests and recent logs.
- **Transparent scoring & wellness note** — personal awareness tool only, not a medical device.
- **100% local & offline-ready** — zero accounts, zero uploads, zero external runtime CDNs. Includes downloadable single-file `offline.html` (`Ctrl+S` / `⌘S`), JSON backup export, and two-step clear history with Undo.
- **18 display languages** supported (with full UI localization starting in English and Traditional Chinese, plus automatic browser-language detection and RTL support).
- **Analytics** — when opened online at `https://peterkuo.github.io/brain-pulse/`, one anonymous page view is sent to GoatCounter (`taione.goatcounter.com`) without URL parameters, scores, or device data. Offline and local copies send nothing.

## Home Screen & Offline
- **iPhone / iPad**: Safari → Share → Add to Home Screen → Add.
- **Android**: Chrome → `⋮` → Install or Add to Home screen.
- **Single-file offline**: open `?` Help → **Download offline HTML** (or press `Ctrl+S` / `⌘S`).

## Development
```bash
node tools/icons.mjs
node tools/prepare-preview.mjs
node tools/preview.mjs
node --test tools/verify.mjs
node tools/smoke.mjs
```

## License
Created by TaiOne (sounds like Taiwan — if these little tools make your day a bit easier, I hope they bring Taiwan a little closer to your heart).
Released under the [MIT License](./LICENSE).
