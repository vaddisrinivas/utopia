# SPL4
## Contract
- scripts/splash.html: inline SVG+CSS drawing, injected by scripts/pwa.mjs; no image, no request.
- Icon URLs carry ?v=<8-hex hash of favicon.ico + icon-180/192/512/512-maskable> (generated in scripts/pwa.mjs at build).
## Tests
- test/pwa.test.ts: SVG splash inline (no img/src/srcset/external url()), public/splash removed; icon + apple-touch-icon links in dist/index.html and manifest icon srcs match `?v=[0-9a-f]{8}`. 4 pass.
## Files
- scripts/splash.html (new), scripts/pwa.mjs, public/splash.js, scripts/splash-assets.sh (icons only), test/pwa.test.ts, docs/guide/brand-assets.md; public/splash/* deleted.
## Checks
- scripts/lane.sh check SPL4 ok; build:web ok.
- Frames in ~/.cache/utopia-shots/spl4/ (m-* 390x844, d-* 1440x900):
  - 200 ms: sky, stars begin, horizon line draws.
  - 800 ms: mountains filled and outlined, first towers draw.
  - 1400 ms: full skyline outlined, reflection fading in, windows start.
  - 2200 ms: windows lit, traced emblem with glow above city, UTOPIA wordmark, mirrored lake.
  - m-reduced-500: finished drawing, static.
- Bridge removed (floated mid-lake).
## Extra
- Versioned icon URLs (coordinator): favicon.ico?v=5f98f690, icon-180.png?v=5f98f690, manifest icons.
## Docs
- docs/guide/brand-assets.md updated.
## Numbers
- Splash gzip: 1232 B (old CSS+markup in pwa.mjs, plus 274405 B images fetched) -> 2728 B inline, 0 images.
- Images removed: 25 files in public/splash, 274405 B (about 268 KB).
- LOC: 6 files changed, +70/-56 excluding the deleted images; scripts/splash.html 16 lines.
## Not verified
- size-budget.json unchanged (splash outside budget); real-bundle first-session wait not timed; native splash untouched.
