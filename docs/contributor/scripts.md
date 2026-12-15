# Scripts

Back to the [contributor guide](index.md). Moved from the README.

| Script | What it does |
| --- | --- |
| `npm run web` / `ios` / `android` | Run the app (Expo) |
| `npm test` | Vitest: protocol, runtime, renderer, sync, signing, and **every app in `apps/`** parsed and rendered |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run e2e` | The core Playwright browser suites in `test/e2e/` (`playwright.config.ts` serves `dist/` on :8094, the debug build on :8095 and a relay on :8787). `npx playwright test --project=<name>` runs one suite |
| `npm run catalog` | Signs every app into `public/catalog/` (index + files) for the web build |
| `npm run build:web` | `catalog` + `expo export -p web` → `dist/`. The web build loads apps on demand; phones bundle them all and work offline |
| `npm run forge` | Compiles app specs (`specs/*.jsonl`) into apps |
| `npm run make` | Makes apps from descriptions with an AI model (needs a key in your environment) |
| `npm run publish:apps` | Signs and writes every app to an apps repo folder (index.json + README) |
| `npm run check-app -- <file or dir>` | Prints `check()` errors and `lint()`/schema warnings for app files (`@utopia/spec`, `utopia-check`; schema: `packages/spec/utopia-v1.schema.json`) |
| `npx tsx scripts/relay.mts 8787` | The sync relay: stores sealed (encrypted) sync content, nothing else |
| `scripts/mac.sh` | Builds the Mac app (`desktop/mac/main.swift`, a native window around the web build) → `dist-mac/Utopia.dmg` |
| `scripts/vmac.sh` | Runs a check copy of the Mac app on a virtual display (`scripts/vdisplay.swift`) for cua-driver to drive by pid, so checks never open a window on your own screen or take focus |
| `npm run docs` | Regenerates the docs: known limits, README roadmap, the reference, the Help bundle and the skill guides (`scripts/docs.mts`) |
| `npm run docs -- --check` | The same, checked only: exits 1 if any generated file is out of date |
| `npx tsx scripts/roadmap.mts` | Writes the README roadmap from `docs/roadmap.json` |
| `npx tsx scripts/known-limits.mts` | Writes `docs/guide/known-limits.md` from the threat model |
