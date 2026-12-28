# Hand tools (put aside)

Scripts a person ran by hand, and one part nothing called. They were taken out of the core in 2.8.10 because no check, build or release uses them.
Each is byte for byte as at `b2722b892` and works against the core as it was there. They are kept in a folder of their own because `npm run tools:dev` and CI lay `packages/`, `scripts/` and `test/` over a checkout.

The files keep their old paths below this folder. To bring one back, in a checkout of the core:

```
git fetch origin tools
git archive FETCH_HEAD handtools/scripts/fork-init.mts | tar -x --strip-components=1
```

| File | What it does | How to run it |
| --- | --- | --- |
| `scripts/fork-init.mts` | Asks for a fork's name, ids and domain and writes `brand.json` | `npx tsx scripts/fork-init.mts` (was `npm run fork:init`) |
| `scripts/perf-measure.mts` | Measures start-up of the web build on slow links; bring back `scripts/serve.mjs` too, it counts the requests | `npx tsx scripts/perf-measure.mts [--out file.md] [--only none,fast4g] [--dist dist] [--port 8196]` |
| `scripts/docs-shots.mts` | Screenshots for Help | `npx tsx scripts/docs-shots.mts [url=http://localhost:8094]` (was `npm run docs:shots`) |
| `scripts/design-shots.mts` | Screenshots for a design review; bring back `scripts/lib/system-screens.ts` too, it holds the locked and child-app states | `npx tsx scripts/design-shots.mts [url=http://localhost:8094] [--all-system] [--sizes=phone,tv] [--modes=dark]` |
| `scripts/brand-assets.sh` | Draws the emblem, the wordmark and every icon (needs `rsvg-convert` and `magick`); writes over the icons in the repo | `scripts/brand-assets.sh` |
| `scripts/metrics-report.mts` | Days active and return visits, from usage counts people sent | `npx tsx scripts/metrics-report.mts export1.json [export2.json ...]` |
| `scripts/demo-tracks.mts` | Writes the missing demo tracks in `apps/demos` | `npx tsx scripts/demo-tracks.mts [--check]` |
| `scripts/devices/wild.mts` | Kills the app while it saves, locks, backs up or updates (20), and restores an old backup on a new phone (24). Emulator or simulator only, and not yet run on one | `npx tsx scripts/devices/wild.mts 20\|24 (--apk f --serial emulator-5582 \| --ios Utopia.app --sim <udid>)` |
| `packages/tools/pins.ts`, `test/tool-pins.test.ts` | Remembers the newest package registry index and refuses an older one (ADR 0068). Never connected: a registry client would call `acceptIndex` | `npx vitest run test/tool-pins.test.ts`, after putting `!/packages/tools/pins.ts` back in `.gitignore` |
