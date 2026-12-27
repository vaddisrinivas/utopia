# Testing

Back to the [contributor guide](index.md).

## What runs where (three tiers)

| Tier | Where | Trigger | Runs |
| --- | --- | --- | --- |
| T1 fast | your Mac, lane loop | `scripts/lane.sh check`, `mirror.sh` | typecheck, lint, brand, size, contracts, knip, related tests only (`vitest related`) |
| T2 full | GitHub, Linux (`ci.yml`) | push to main/master, pull requests, manual | `static`, vitest in 4 shards, data loss, web build, Playwright e2e (Chromium + WebKit), every app (`apps`, Chromium), `pr` checks; nightly and manual runs add coverage floors and every app in WebKit |
| T3 slow | GitHub, Linux (`nightly-quality.yml`) | nightly 03:17 UTC, manual | Stryker mutation, long fuzz, 2,000-app perf, bundle budgets, custom build, knip and jscpd report (artifact `nightly-reports`) |

Rule: a lane runs only T1. The full suite, e2e and anything over a few minutes run in T2 or T3, never in a lane loop. Linux screenshot baselines are not committed (`test/baselines/linux`), so T2 writes them to the `screens` artifact instead of comparing; it never commits them. Devices stay in `devices.yml`. A release stays gated by the `Mirror-Of` trailer; requiring a green T2 run on the tagged commit is not wired (release.yml must not run or query tests, `test/repo-health.test.ts`): check the CI run for the tag's commit before tagging.

Cost (estimate, unverified on GitHub): Linux runners only, no macOS. T2 is roughly 4 x 5 min vitest shards plus ~20 min e2e and apps, about 60 to 80 runner-minutes per run. The Actions quota of the private repo's plan is unknown.

## The fast loop

| Command | What it runs |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest: `test/**/*.test.{ts,tsx}` (react-native renders through react-native-web in jsdom, native modules stubbed in `test/stubs/`) |
| `npm run check` | typecheck, lint and tests |
| `npm run knip` | unused files, exports and dependencies |
| `npm run brand:check` | the brand config is consistent (forks) |
| `npm run docs` | regenerate the reference and the in-app docs bundle (add `-- --check` to only verify) |

The default test timeout is 20 s because the tools' JavaScript sandbox starts slowly on CI runners.

## What the suite guarantees

- **Every app parses and renders.** `test/apps.<n>.test.tsx` (6 shards of `test/apps-run.tsx`, one per worker) load every file in `apps/`. Run one: `APPS=your-id npx vitest run test/apps.`.
- **Schema equals code.** `test/schema.test.ts` runs the JSON Schema and `check()` over every app and compares their lists (keys, ops, natives, permissions, categories).
- **Docs match code.** `test/docs.test.ts`: every Settings section has a Help page, every connector, native op, permission and trigger is in the reference, the generated reference and the bundle are current, links resolve, and no email addresses or phone numbers appear.
- **Goldens.** `test/golden.<n>.test.ts` (6 shards of `test/golden-run.ts`, run in parallel; `vitest list` cannot see inside them) and `test/golden/` pin rendered output; change them only on purpose (`npm run golden:update`).
- **Parity.** `test/parity.test.ts` and `test/parity/` replay recordings so the same app behaves the same on web, iOS and Android ([parity design](../design/parity.md)).
- **Tools.** `test/tools-*.test.ts` check known-correct outputs; `test/tools.test.ts` keeps `list.json` current.
- **Journeys.** `test/journeys/journeys.test.ts` runs every scenario in `test/journeys/scenarios.json` in-process against `packages/device`; a scenario that fails and is not in `test/journeys/known-red.json` fails the suite, and a listed one that starts passing must be removed from the file (the list only shrinks).
- **Sync, signing, backup, locks, workflows, connectors, accessibility** each have their own files in `test/`.

## The harness around the suite

Beyond the per-feature tests, a few checks guard the whole build. Most run in `npm test`; the slow ones run nightly (`.github/workflows/nightly-quality.yml`) or on request.

| What | Where | How to run |
| --- | --- | --- |
| **Fuzzing.** Random and mutated input to the app-file parser, `check()`, the expression engine, signatures and sync blobs. Each case has a CPU-time cap: a crafted file that hangs or crashes Utopia is a vulnerability ([SECURITY.md](../../SECURITY.md)). Anything it finds becomes a case in `test/fuzz-regressions.test.ts` and a fix. | `test/fuzz.test.ts` | `FC_RUNS=20000 npx vitest run test/fuzz.test.ts` (a failure prints the seed and the shrunk input) |
| **Mutation testing** (Stryker) on `crdt.ts`, `sync.ts`, `sign.ts` and `package.ts`: it changes the code and checks that a test notices. Slow, so nightly only; the score floor is `scripts/mutation-floor.json`. | `stryker.config.mjs` | `npm run mutation` (one file: `npm run mutation -- --mutate packages/spec/sign.ts`); the report is `review/mutation/index.html` |
| **Coverage floors** per area, just under today's numbers; raise them when coverage rises, never lower one to get a change through. | `vitest.config.mts` (`coverage.thresholds`) | `npm run test:coverage` |
| **Quarantine.** A test that fails under load can be listed, with a reason and an expiry, in `test/quarantine.json`: it is retried instead of failing the run, and CI fails after the expiry so it gets fixed. | `test/quarantine.json`, `test/setup/quarantine.ts` | automatic |
| **Bundle budgets.** The startup scripts, the whole web build and the largest chunk, gzipped, against `scripts/bundle-budgets.json`. | `scripts/bundle-check.mts` | `npm run build:web && npm run bundle:check` |
| **Perf budgets.** 1,000 apps through the storage mirror: install, save, list, search, backup, CRDT seed and edit, in CPU time against `scripts/perf-budgets.json`. | `test/perf-budget.test.ts` | `PERF_PRINT=1 npx vitest run test/perf-budget.test.ts` (`PERF_N=3000` for more apps) |
| **Golden corpus.** App files and sync blobs as past releases wrote them; they must keep opening. A release adds its own. | `test/corpus/`, `scripts/corpus-blobs.mts` | automatic |
| **Tools pack contract.** The built `tools` branch (index shape, signature, hashes, ids) against what the app expects. CI fails without it. | `test/toolcontract.test.ts` | automatic locally from `origin/tools` |
| **Docs cannot rot.** Every code block in the guides parses, whole apps pass their checks, commands name real scripts; ADR statuses match the index. | `test/docs-blocks.test.ts`, `test/adr.test.ts` | automatic |

Raising a budget is a decision: say why in the commit. Lowering one after a win belongs in the same commit as the win.

## Browser end to end

`npm run e2e` runs the core Playwright suites in `test/e2e/` against the web build. `playwright.config.ts` serves `dist/` on port 8094 and the debug build on 8095, and starts the sync relay on 8787 (it reuses any that are already up). There is one project per suite, so `npx playwright test --project=<name>` runs one, and `--grep` picks tests inside it:

```bash
npm run build:web && cp dist/index.html dist/404.html
npm run build:editor; EXPO_PUBLIC_UTOPIA_DEBUG=1 npx expo export -p web --output-dir review/web-debug   # for the parity suite
npm run e2e                           # os, device, shell, tabs, parity, screens, share, onebox
npx playwright test --project=apps    # every bundled app at two sizes, with the layout checks
npx playwright test --project=use     # the 10 core apps used by keyboard: add, reload, cross-app (USE1; not in npm run e2e yet; Daily Journal stays test.fail until the consent route refresh, USEFIX1)
npx playwright test --project=xr      # also: engines, tap, board, live, appsettings, scan, games:chromium
```

The engine suites (`board`, `engines`, `tap`) serve their own game pages, so they need no `dist/`; after a change to `games/shared/bridge.js` or an engine's source, re-pin its page with `npx tsx scripts/game-pin.mts games/<engine>` (the `board` suite does it for itself).

Sharing, the one box and the apps also run in WebKit (`share:webkit`, ...) except on macOS, whose WebKit build asks the keychain for an item; `E2E_FIREFOX=1` adds Firefox. Screenshot baselines are rewritten with `E2E_UPDATE=1 npx playwright test --project=screens`. Shared helpers (a browser context per person, soft checks) are in `test/e2e/fixtures.ts`. A check that needs a phone or the network says why with `test.skip`.

**Settle tests (flicker guard).** A screen that keeps repainting is tested by counting, not by eye: `test/render-settle.test.tsx` mounts a screen under a React `Profiler` and asserts the commit count stops growing over 5 s of fake timers; `test/useApp-settle.test.tsx` fires a sync that changed nothing and asserts the app route's `gen`/`tick` and render count stay put; `npx playwright test --project=settle` opens Home, an app and Settings at 390x844 and 1440x900 and asserts the DOM is quiet (a MutationObserver count) once loaded. Every reported flicker or loop gets a case here.

**The crawler** (`--project=crawl`, never in `npm run e2e`) clicks every control of every app, no model involved: `npx tsx scripts/crawl-bundle.mts --apps fuel-log --sizes phone,desktop --themes light [--zip] [--compare <run-id>]` (also `--family`, `--steps`, `--depth`, `--shard 1/4`, `--no-axe`; `E2E_URL=http://localhost:8194` serves this tree on another port; set `E2E_DEBUG_URL=http://localhost:8195` too, or parity replays whatever build another tree serves on 8095). Per step it records the action, the a11y-tree and app-data diffs, a screenshot, console errors, network egress, timing and flags (error, crash, dead control, unlabeled, axe, overflow, clipped text, layout shift). The review page is `review/bundle/<run-id>/index.html`; the fixed clock, locale, reduced motion and typed sample values make two runs diff cleanly.

**Element tree and screen-reader audit** (not in the gate): `npm run snap -- notes [--size 390x844] [--out dir] [--url http://localhost:8111]` writes a PNG and `<app>-<size>.tree.json` (role, accessible name, text, bounds, focusable, checked/expanded; format `scripts/schemas/a11y-tree.schema.json`, `"v":1`) from the served web build (`node scripts/serve.mjs dist 8111`). The crawler writes the same tree next to every step screenshot (`shots/NNN.tree.json`) and raises an `a11y` flag once per new screen: control with no name, duplicate names, no tab stop, touch target under 44x44 (48 at TV size). `npm run a11y:audit` runs it over the 10 core apps at 390x844 and prints findings by type. Tests: `test/a11yTree.test.ts`.

A debug build (`EXPO_PUBLIC_UTOPIA_DEBUG=1`) carries the hidden `/debug` parity screen; the Pages build must never contain it, and CI checks that.

## Device checks

Phones and the Mac app are checked by scripts that stay off your screen:

- `scripts/devices/android.sh --profile modern|lowmem` boots an emulator, replays parity recordings, shoots the shell screens (dark and light) and tests Settings, Phone features with hardware faked through adb.
- `scripts/devices/ios.sh --device "<simulator name>"` does the same on iOS simulators.
- `sh scripts/vmac.sh start` runs the Mac app on a virtual display so a driver can use it without taking your window or focus.
- Screenshots are compared to per-platform baselines in `test/baselines/<platform>`. New baselines land under `review/screens/new/<platform>`; commit them only after looking.

These are the maintainers' pre-release gate: [device matrix](../maintainer/devices.md).

## Matrix

The matrix answers one question per cell: did a test run prove this feature row on this device class? Rows are the feature map ([features](../reference/features.md), `npx tsx scripts/features.mts`), columns are its nine device classes (`phoneIos`, `phoneAndroid`, `tablet`, `mac`, `windows`, `web`, `watch`, `androidTv`, `car`). Each cell of `docs/reference/features.json` carries `proof` next to the first-class cell (added fields; no existing field changed): `covered`, `n/a` or `pending`.

- **covered**: a run record exists. The latest record of a journey that lists the row and the column passed, on HEAD or an ancestor of it, within 30 days. `proofBy` names the journeys. Nothing in a journey file or the generator can mark a cell covered.
- **n/a**: first-class says the device has no such surface. `naWhy` holds the reason. The app must also say so at runtime (a journey step `assertNotice`; that step is not enforced yet).
- **pending**: everything else, counted. `test/journeys/matrix-baseline.json` holds the pending count (total and per column); `test/matrix.test.ts` fails when it grows. After a lower count run `npx tsx scripts/features.mts --write-matrix-baseline` and commit the file.

`npx tsx scripts/features.mts --matrix` prints rows, columns, covered, n/a and pending (total and per column). A native or web cell no journey declares for its column is reported as undeclared.

**Add a journey.** One JSON file in `test/journeys/<id>.json`, validated by `test/journeys/journey.schema.json`: `id`, `rows`, `columns`, `steps` (`do`: `open`, `tap`, `scan`, `type`, `expect`, `assertNotice`), optional `twoDevice`. `target` is a deep link for `open` and `scan` (`utopia://home`, `utopia://app/notes`) and the start of a control's name for `tap` and `type`. `{{section-title}}` runs the steps once per Settings section; `{{shared-url}}` is what the last share copied, opened by a second person when `twoDevice` is set. A row is `kind:id` as in `features.json` (`command:share_app`), `kind:<kind>` for all rows of a kind, `feature:<Name>`, `app:<showcase id>`, or a bare id. Adding a feature to a journey is one more entry in `rows`, no code.

**Record a run.** A runner appends one line per journey and column to `test-results/matrix/<column>.jsonl` (git-ignored, local to the machine that ran it):

```json
{"journey":"add-app","column":"phoneAndroid:emu","commit":"3015e1c3f","date":"2026-12-20T10:00:00Z","pass":true,"device-id":"emulator-5554"}
```

`column` may carry a suffix (`:emu`, `:real`); only the part before the colon picks the column. An emulator run is recorded as `:emu`; real-device columns stay pending until a `:real` record exists.

**Report only.** `npx vitest run test/matrix.test.ts` prints the summary and fails only on what is never legitimate: a covered cell without a record, an n/a cell without a reason, a journey row that matches no feature row, a bad journey file, pending above the baseline. `UTOPIA_MATRIX_STRICT=1` also fails on undeclared cells.
Journeys are data (`test/journeys/*.json`, type in `test/journeys/journey.ts`). `npm run matrix:web` runs them through one interpreter (`test/e2e/journeys.spec.ts`) on the web columns `web-phone` (390x844), `web-tablet` (820x1180) and `web-desktop` (1200x900), in Chromium and, off macOS, WebKit. Each run appends a record to `test-results/matrix/<column>.jsonl` under its split column and under `web`, pass or fail.

## Writing a good test

- Test behaviour a person would notice, with a known-correct expected value.
- Use `examples` and `tests` inside an app file for app logic ([developer guide](../developer/index.md)).
- A change to behaviour needs a test change in the same commit. A change to a golden needs a sentence saying why.

## Skipped tests

A test that is skipped on purpose (`it.skip`, `describe.skip`, `it.todo`, `test.fails`) needs a line directly above it:

```ts
// quarantine: <owner> until YYYY-MM-DD: <why>
it.skip("…", () => { /* … */ });
```

`test/quarantine.test.ts` fails if a quarantined test has no such line, or if its date has passed. Conditional skips (`skipIf`, for example on CI-only or platform-only runs) are not quarantine and need no line. The list of quarantined tests is what the test finds; there should be none without a reason.

Every `skipIf` in `test/` is listed in `test/skip-baseline.json` with a class (`env`, `lane` or `must-run`) and a reason. `test/skip-guard.test.ts` fails on a new or removed one until the list matches; the list may only shrink. `test/startup-bundle.test.ts` is not a skip: it throws without `dist/` (run `npm run build:web` first). The shards exclude it; the coverage job and the nightly build dist and run it.

## Keeping docs and scripts in step

- Every `npm run <script>` named in the docs must exist in `package.json` (`test/docs-governance.test.ts`).
- `npm run docs -- --check` must pass: it checks the generated reference, the Help bundle, and the known-limits page and roadmap.


Pregate runs `e2e` and `e2e-apps` as two stages (both serve `dist` on 8094/8095, so in parallel the second dies with EADDRINUSE).
The pregate build stage also builds `review/web-debug` via `gate_web_debug_build` (scripts/gate-steps.sh), so parity and e2e replay a fresh debug build.

## Fast PR checks

- `npm run check:pr` (`scripts/check-pr.mjs`): typecheck (`tsgo`, the faster native compiler), ESLint on the changed files, `vitest related` on the diff vs the merge-base with `origin/main`, contracts and docs current, `size:code`. It prints wall time per step.
- A docs-only diff runs nothing heavy. `npm run check:pr -- A..B` times a past diff. An apps-only diff also skips the project typecheck (`scripts/affected.mjs`: changed file to owning package to dependents; an unknown path such as a root config, lockfile, `package.json` or `scripts/` selects everything). `npm run check:pr -- --explain` or `node scripts/affected.mjs --explain A..B` prints why each package is in scope; `vitest related` stays the test selector.
- The full suite, e2e, apps and builds stay in the release gate and run on main, tags and nightly; a pull request runs the `pr-fast` job.
- Path gating lives inside the script, not in `paths:` filters, so the always-running `ci` summary job is the one required check and never waits on a skipped workflow.
- `npm run test:durations` runs vitest once with the json reporter and caches per-file times in `.cache/test-durations.json` (git-ignored), then lists the slowest 30 files.

## Ratchets

`test/ratchets.json` holds baseline counts (pattern, scope, excludes, why); `test/ratchets.test.ts` fails when a count goes up (use the one mechanism) or down (lower the baseline). Product source only: tests, `*.gen.*`, fixtures, apps and build output are excluded. `RATCHETS_PRINT=1` prints live counts.

| Ratchet | Count | Lowered by |
|---|---|---|
| bare `fetch(` outside packages/net | 60 | NET-C |
| `console.log/warn/error` | 34 | DIAG1 |
| `Math.random(` | 17 | DIAG1 |
| `randomUUID(` | 2 | DIAG1 |
| `toLocale*(` | 19 | FMT-C |
| `process.env` outside runner/config.ts | 25 | ENV-C |
| `localStorage` | 208 | STO-C |
| byte-cap literals | 9 | LIMITS2 |
| `throw new Error(` in shell/device/sync/runtime | 271 | ERR2 |

## Check queue (pueue group `checks`)

- `scripts/lane.sh check <ID>`, `npm run check:pr` and any heavy run (`scripts/check-slot.sh npx vitest run`) go through `scripts/check-slot.sh`: pueue group `checks`, 2 at a time, run in your current directory. It exits with the command's own code.
- It prints the job id, how many checks run ahead and the 1-minute load. While load is 20 or more and a check is running, a new one waits before queuing (`CHECK_LOAD`, `CHECK_SLOTS`, `CHECK_GROUP` override).
- Read the queue: `pueue status -g checks`; output: `pueue log <id>`.
- Cancel only your own job: `pueue kill <id>` (the id it printed). Never kill others'.
- Cold route: `test/e2e/firstrun.spec.ts` opens `/app/daily-journal` straight on a fresh profile (no Home first, unlike `use.spec.ts`); a blank screen there fails it (ADR 0097).
