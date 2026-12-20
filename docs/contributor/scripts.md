# Scripts

Back to the [contributor guide](index.md). Moved from the README.

| Script | What it does |
| --- | --- |
| `npm run web` / `ios` / `android` | Run the app (Expo) |
| `npm test` | Vitest: protocol, runtime, renderer, sync, signing, and **every app in `apps/`** parsed and rendered |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run e2e` | The core Playwright browser suites in `test/e2e/` (`playwright.config.ts` serves `dist/` on :8094, the debug build on :8095 and a relay on :8787). `npx playwright test --project=<name>` runs one suite |
| `npm run catalog` | Signs every app into `public/catalog/` (index + files) for the web build |
| `npm run build:web` | `catalog` + `build:editor` + `expo export -p web` → `dist/`. The web build loads apps on demand; phones bundle them all and work offline |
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
| `scripts/lane.sh check <ID>` | Inside a release lane: first merges current master into the lane (conflict: aborted, files listed), then forbidden files, JSON, conflict markers, then the lane report must have Contract, Tests, Extra, Docs and Checks sections (read from the main checkout's `docs/roadmap/reports/<ID>.md`) and a change under `src/`, `packages/` or `scripts/` needs a docs or README `.md` change in the same lane; then the generators in `--check` mode (to-templates, docs-ref, features, first-class, spec-docs, gen-words, contracts:check, size:code, families; all run, each failure prints the command to fix it), typecheck, brand check and related tests. Quiet: one `ok`/`FAIL` line per step, full output in `~/.cache/utopia-lane-logs/<ID>/<step>.log` |
| `scripts/lane.sh merge <ID> "<title>"` | Squashes and regenerates in a temporary worktree cut from master, then fast-forwards master: a squash conflict or a failing regen step aborts with its message and leaves the main checkout untouched. Same lock as before |
| `node scripts/pregate.mjs --fast` | Static checks + vitest only (no build, no e2e). pregate refuses to start while gradle, xcodebuild or qemu is running |
| `scripts/lane.sh report <ID>` | Prefills the lane report: rewrites Files (diff stat, commits) and Checks (last check result); adds Contract, Tests, Extra, Docs, Not verified, Handoff only when missing, so worker text is kept |

Words: a new app string goes into `src/shell/strings/words/en.json` first (not only into a language file); run `npx tsx scripts/gen-words.mts`, then `test/strings.test.ts` and `gen-words.mts --check`.
