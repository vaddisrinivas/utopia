# ADR 0063: Fast start: first paint never waits for the network, and heavy libraries load when used

- Status: Accepted (owner, 2026-12-14: "page load takes a lifetime, think of sync, network, offline access, cross network, network delays, latency, slower networks all that")
- Date: 2026-12-14

## Context

Measured on the production web build (`review/perf/before.md`): the entry script is 9.9 MB raw (2.4 MB gzip) and `__common` another 2.3 MB, all loaded before Home draws. About a third of the entry is libraries one screen uses (bwip-js barcodes 2.2 MB, FIT, chrono-node, XML). The service worker asks the network first for the page, so on a slow or flaky link a returning visitor waits for the network before seeing the copy already on the device. Start-up also begins the catalog download, the tool-pack check and the chat chunk while Home is still drawing, and the service worker installs (about 5 MB) in parallel with the first load.

## Decision

1. **Render from what is on the device.** Start-up reads the local store and draws Home. Sync, the catalog, the tool pack, update checks and the service worker's own install run after Home is interactive (`afterHome` in `packages/util/lazyLib.ts`), skip the heavy ones on a saving or 2G/3G link, and use `netFetch`'s timeout and retry.
2. **The page is stale-while-revalidate.** The service worker answers a navigation from its cache at once and refreshes the copy behind it; offline it is the only answer. Amended 2.8.8: a page of another release is not kept by the old worker, and an install whose page or scripts did not all arrive is refused, so the copy on the device is always one complete release. A build installs every built file, so the whole app works offline after the first visit.
3. **One door, resilient.** `netFetch` (ADR 0047) gets a timeout until headers arrive, retry with jitter for idempotent requests, and de-duplication of identical in-flight GETs. Nothing else changes about it: policy and the egress log run first.
4. **Libraries load when used.** A library only one feature needs is imported through `packages/util/lazyLib.ts`: loaded in the background after Home, or at first use. A sync caller (an app formula) that meets it before it has loaded gets the function's own "empty" answer once, never a crash.
5. **A surface fills its host's height** (`flexGrow` on the arriving screen), so a weighted root (the sidebar) can pin its last row to the bottom with no navigation-specific code.

## Core changes (this ADR is the permission)

- `src/renderer/AppView.tsx`: `Arrive` takes `flexGrow: 1`; `src/renderer/Surface.tsx`: a root with `weight` grows to its host (`flexGrow`).
- `src/app/_layout.tsx`, `src/app/index.tsx`: the tool-pack preload and Home's first sync run after Home (`afterHome`).
- `src/renderer/kit.tsx`: the barcode kinds of `QR` draw once their library has loaded.
- `app.config.ts` is untouched; start-up work lives in packages.

## Why

The shell is thin; the weight is in libraries that run one feature. Loading them on use keeps first paint small without removing a feature, and a returning visitor sees Home from disk at once.

## Alternatives considered

- **Async routes on the web.** Already tried (535a6afb): React's 300 ms Suspense throttle made it slower. Routes stay one bundle.
- **Server-rendered Home.** The data is on the device, not the server.

## Consequences

- `scripts/bundle-budgets.json` falls to the new sizes; `scripts/perf-measure.mts` (in `handtools/` of the `tools` branch since 2.8.10) measures the matrix; a spec (`test/e2e/offline.spec.ts`) checks offline use and a later sync.
- A lazy library's first sync call can answer empty; the feature works on the next call.
- BLAZE2 (ADR 0089): ical.js (`packages/blocks/ical.ts`, a Proxy over `lazyLib`) and the built-in tools (`src/app/_layout.tsx` loads `packages/tools/register` with `import()`; it redraws the sidebar when it lands) joined the lazy set; entry 2117 → 2006 KB gzip. The starters were already lazy (PERF2).
