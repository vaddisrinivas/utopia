# Core in 2,000 lines

Goal: `src/` (a2ui, renderer, shell, routes, utopia) plus connector glue at **≤2,000 lines**, every feature kept,
libraries doing the work. Measured with
`git ls-files src | grep -E '\.(ts|tsx)$' | grep -v '\.gen\.ts$' | xargs cat | wc -l`.
Start: **15,644** (2026-12-08, `01bd8e2`).

Counted elsewhere: `packages/tools`, `packages/native` (device features), `packages/runner` (runner, workflows,
schedules, webhooks, headless runs), `apps/*.json`, `apps/system/*.json`, `packages/connectors/*.json`, `scripts/`,
`desktop/`, tests.

## How

The rewrite happens on its branch in place, one module at a time, each step behind the behaviour gate
(`npm run golden`, 1,023 apps + catalog) and the unit suite, each a commit. "Next to the old one" is the branch:
`master` keeps the old core until the branch passes every check.

1. **Move what isn't core** (no behaviour change): device handlers → `packages/native`, runner pieces →
   `packages/runner`, file importers and the spec compiler → `packages/tools`, shell strings → JSON.
2. **Shell screens become system apps** (`apps/system/*.utopia.json`, plain A2UI packages). They read live state
   from a read-only `/$sys` mount and act through a `{"native":"sys.*"}` op table (`src/shell/sys.ts`) that only
   apps shipped in `apps/system` may call. Home grid, folder drag-reorder and widgets stay code if they don't fit.
3. **Renderer**: one prop-map table from catalog component → library component.
4. **Core trims**: whatever the gate allows.

## Library decisions

| Area | Plan | Outcome |
| --- | --- | --- |
| A2UI processor + expressions | `@a2ui/web_core` 0.17 behind an adapter | **Not used.** `@a2ui/web_core/v1_0` throws at load without a DOM (`class extends HTMLElement`, lit), so it can't load on Hermes. The deep subpaths (`/processing`, `/expressions`) do load (437 KB min., zod 3), but functions plug in as zod-typed `Catalog` entries on a signal-based `DataContext`: porting the ~70 catalog functions would add more glue than the 300-line evaluator it replaces, and every one of 24,677 golden expressions would need re-proving. Own expressions module kept. |
| Store + sync | TinyBase 10 MergeableStore | Installed for the sync step (see status). |
| Package check | zod v4 | Pending: `check()` is mostly cross-reference rules with ordered, user-facing messages; zod covers only the shape part. |
| UI kit | Tamagui 3 | Pending. |

## Budget (lines)

| Module | Budget |
| --- | ---: |
| a2ui: types, pointer, expressions, processor, checks | 350 |
| package format + signatures | 200 |
| runtime (AppRuntime, ops) | 200 |
| library, storage, backup | 250 |
| sync, app lock, shared data | 250 |
| connectors, OAuth, permissions, privacy log | 150 |
| AI (agent, chat) | 120 |
| renderer | 280 |
| shell host, routes, `sys.*` ops | 200 |
| **Total** | **2,000** |

## Status

Kept current as steps land; the final report (LOC per module against this table) is at the end of this file.

### System apps: visible differences left

Restored after review: permission, relay, workflow and link switches are real switches again (CheckBox `variant: "switch"`
running an op); Remove, Stop sharing / Leave and Replace are red (Button `variant: "danger"`); app icons sit on their colour
tile (Avatar `icon`/`glyph` + `color`); a failed Join shows beside Sync now and keeps the link, as before. Discover has its
icon buttons, one-line category chips and card descriptions back; the empty Inbox has its large bell and centred text; a chosen option is a filled button again (Button `variant` can be bound).

Still different:
- Discover's title no longer shows the app count (the All chip and "All apps · N" still do); chips read "Home · 0".
- Confirmations (Clear, Remove, Replace) ask inline in the card, not in a sheet; Discover's app and pack sheets are screens inside Discover.
- Whole-row taps became a trailing "Open" button (Inbox, Find, Help).
- No submit-on-Enter: WebDAV has a "Use WebDAV" button, tokens need "Connect". Connections opens one account at a time.
- Discover search also matches id and icon and isn't trimmed. A failed get shows in one banner above the list (and a toast), not under its row.
- Inbox: "Clear the inbox" is a text button, not a header icon. Settings headers show the translated title only where it matches the English one.
- iOS device script taps feature rows by name ("Test <label>") instead of a testID.

## Result

Owner's call: no feature may be lost, so TinyBase, @a2ui/web_core and Tamagui were not swapped in (see the assessment:
TinyBase drops the sync conflicts list and open-merge-reseal for locked apps; web_core adds 437 KB and a second zod;
Tamagui replaces styling, not logic). zod replaced the brand check only; `check()` is cross-reference semantics.

`src/` (ts/tsx, no *.gen.ts): **15,644 → 11,641** (−4,003). Of that, **3,149 moved** to `packages/*` (listed below) and
202 became JSON strings; the rest (≈ −650) is the rewrite. The system apps add 1,804 lines of A2UI JSON in `apps/system` (25 apps).

| Module | Budget | Now | Files |
| --- | ---: | ---: | --- |
| a2ui | 350 | 770 | packages/a2ui |
| package | 200 | 1,006 | package, functions, sign, pack, registry, types, id |
| runtime | 200 | 534 | runtime, perms, log, runlink, why, shut |
| library / storage / backup | 250 | 1,473 | device, storage, backup, folder, drive, drime, search, feed, publish, csv, csvText, firstRun, starters, bundled, qr, base64, bundle |
| sync / lock / shared | 250 | 620 | sync, applock, shared |
| connectors | 150 | 540 | connector, connectors, oauth, toolhost |
| AI | 120 | 532 | ai, agent, prompt, budget, app/chat |
| renderer | 280 | 1,755 | packages/core |
| shell host, routes, sys | 200 | 4,411 | src/app (less chat), src/shell, home, solo, lock, brand |
| **Total** | **2,000** | **11,641** | |

### Moved out of `src/` (relocation, not a reduction)

| From | To | Lines |
| --- | --- | ---: |
| packages/device/device.ts (native() handlers, media, launcher/push) | packages/native/device.ts | 762 |
| src/utopia/flows.ts | packages/runner/flows.ts | 320 |
| src/utopia/forge.ts | packages/ai/forge.ts | 269 |
| src/utopia/reminders.ts | packages/native/reminders.ts | 206 |
| src/utopia/geofence.ts | packages/runner/geofence.ts | 131 |
| src/utopia/health.ts | packages/native/health.ts | 101 |
| src/utopia/schedule.ts | packages/runner/schedule.ts | 99 |
| src/shell/widget.android.tsx | packages/native/widget.android.tsx | 92 |
| src/utopia/secrets.web.ts | packages/net/secrets.web.ts | 83 |
| src/utopia/webPasskey.ts | packages/sync/webPasskey.ts | 71 |
| src/utopia/secrets.ts | packages/net/secrets.ts | 69 |
| src/shell/widget.ios.tsx | packages/native/widget.ios.tsx | 68 |
| src/utopia/import/index.ts | packages/import/index.ts | 67 |
| src/utopia/media.ts | packages/native/media.ts | 66 |
| src/utopia/store.web.ts | packages/sync/store.web.ts | 60 |
| src/utopia/webSensors.ts | packages/native/webSensors.ts | 59 |
| src/utopia/headless.ts | packages/runner/headless.ts | 56 |
| src/utopia/webhooks.ts | packages/runner/webhooks.ts | 56 |
| src/utopia/pushTaps.ts | packages/native/pushTaps.ts | 52 |
| src/utopia/import/todoist.ts | packages/import/todoist.ts | 43 |
| src/utopia/background.ts | packages/runner/background.ts | 42 |
| packages/core/ScanSheet.tsx | packages/native/ScanSheet.tsx | 38 |
| src/shell/osSearch.ts | packages/sync/osSearch.ts | 34 |
| src/utopia/store.ts | packages/sync/store.ts | 33 |
| src/utopia/persist.ts | packages/sync/persist.ts | 29 |
| src/utopia/import/notion.ts | packages/import/notion.ts | 29 |
| src/utopia/import/keep.ts | packages/import/keep.ts | 27 |
| src/utopia/hookbox.ts | packages/net/hookbox.ts | 25 |
| src/utopia/import/apple.ts | packages/import/apple.ts | 25 |
| src/utopia/share.tsx | packages/native/share.tsx | 24 |
| src/utopia/files.ts | packages/sync/files.ts | 19 |
| src/utopia/pwa.ts | packages/native/pwa.ts | 19 |
| src/utopia/share.web.tsx | packages/native/share.web.tsx | 17 |
| src/utopia/mac.ts | packages/native/mac.ts | 16 |
| packages/core/LottiePlayer.web.tsx | packages/native/LottiePlayer.web.tsx | 14 |
| src/utopia/import/csv.ts | packages/runtime/formats/csv.ts | 11 |
| src/shell/zxing.web.ts, zxing.ts | packages/native/ | 9 |
| packages/core/LottiePlayer.tsx | packages/native/LottiePlayer.tsx | 6 |
| src/shell/widget.tsx | packages/native/widget.tsx | 2 |
| **Total** | | **3,149** |

Also within `src/`: shell strings en.ts/es.ts → en.json/es.json (202 lines, no longer counted).

### Libraries

| Library | Version | Licence | Use |
| --- | --- | --- | --- |
| zod | 4.6.7 (already a dependency) | MIT | brand.json check (packages/util/brandErrors.ts) |
| tinybase | 10.1.0 | MIT | tried for sync, not swapped in (owner: no feature loss); uninstalled again |

### Goldens and baselines

No golden changed: `npm run golden` passes 1,024 (1,023 apps + catalog) with the existing goldens.
Screen baselines (test/baselines/darwin) updated: discover-{390,1440}-{dark,light} (system app: no count in the title, chips
and cards drawn by the A2UI renderer) and inbox-{390,1440}-{dark,light} (empty state a few points higher). Help screenshots
of the system apps re-shot (docs/guide/img).

### Second review (all fixed, test/review-fixes.test.tsx unless noted)

- **Markdown from data.** Text renders markdown only where an app means it: inside system apps (`PlainText` context, set by
  `SysApp`) text is plain unless the component says `markdown: true` (their own ten headings). Other apps' names and
  descriptions show as written: no links, `_*#` kept. Ordinary apps keep auto-markdown (1,023 apps rely on it); `markdown:
  false` turns it off. A source's listing with a `url` is checked against `LISTING` (zod) before it is shown (device.ts).
- **Screen state per visit.** `Sys.reset` forgets a visit's state (backup file and confirm, import progress, Apps/Privacy
  pending confirm, Find's index, Discover's sheets and failures, Connections' open account, AI's test line); `SysApp`
  calls it on entering and leaving. Find never indexes a locked app (search.ts `buildIndex`, also the OS index) and drops one
  locked since the index was built (test/search.test.ts).
- **/$sys by path.** `check` walks the real paths (`@path`, `${…}` in formatString, op targets, list paths) instead of
  searching the JSON for the string; `reads()` now also sees `${/$sys/…}`. `persist()` drops `$sys` only for a system app, so
  an ordinary app's own top-level `$sys` key is saved.
- **Reserved id.** No package may have id `utopia` (system apps run natives as it), so nothing installed, imported, synced or
  restored can share it.
- **Restored from the old screens.** Lock: starts on the current app, the chosen app is highlighted, "New exit code (empty
  keeps yours)", digits-only hidden number pad (TextField `variant: "pin"`), Touch ID/Windows Hello is a switch. Solo: starts
  on the current app, highlighted. History: the publisher pin's refusal is a banner that stays. Storage: a failed Drime or
  Drive sign-in keeps what was typed. Restore, import, solo stop and relay sync tell every open screen (`undo.tell`).
  Discover: a new search goes back to All and scrolls the chips back; search and category survive getting an app elsewhere
  (no remount). Home and Appearance swatches are radios with a checked state for screen readers (`@accessibility.checked`).
  Phone features: a ✗ result is red (Text `color` tone). Help icons are muted and hidden from screen readers; an Inbox note
  without a body has no empty line.

### Core invariants and the tests that prove them

The rewrite left the security modules alone: `sign.ts`, `sync.ts`, `shared.ts`, `perms.ts` and `connector.ts` are unchanged;
`applock.ts`, `backup.ts` and `connectors.ts` changed only their import paths (moved device modules).

| Invariant | Proved by |
| --- | --- |
| App lock: sealed data is never stored or synced in the clear | test/applock.test.ts:54 "is sealed where it's stored…", :70 "stays sealed when the check fails…", :106 "…the folder holds only ciphertext", :133 "comes back from a backup: sealed in the file…"; test/sync.test.ts:84 (the relay holds nothing readable) |
| Signing and the publisher pin | test/sign.test.ts:18 "pins the first publisher; refuses tampered apps and other publishers' updates", :42 "a stolen key is refused once revoked…"; test/backup.test.ts "Replace can't move an app to another publisher…"; test/history.test.ts "…the publisher pin refuses an older file…" |
| Sync merges keep both sides, nothing silently lost | test/sync.test.ts:10 "keeps adds from both sides", :30 "a deletion and a removed app survive a device that lost its base", :55 (the losing value is kept in `conflicts`), :84 "two devices edit offline, sync, and both see everything", :116 "a clash resolves to the newer change whichever device syncs first"; applock :106 (locked apps merge field by field and list the clash) |
| Undo, History and backup round-trip | test/backup.test.ts "round-trips byte for byte…" (new), :37 "export, wipe, import (replace): the same library", "never holds a secret…"; test/history.test.ts:105 "can be undone…"; test/undo.test.tsx:23 "Remove: the app, its data, consent, publisher pin…" |
| Native, connector and MCP gates | test/perms.test.ts:17 "a denied permission refuses…"; test/connectors.test.ts:104 "an app reaches a connector only once it is connected and that app is allowed…", :147 "lint and gate…"; test/mcp.test.ts:152 "list_apps and read_app read, gated by consent", :161 "tools/call … refuses one on an app not opted in" |
| System apps gain no hidden powers: `sys.*` and `/$sys` are unreachable from installed apps | test/system-apps.test.tsx "a non-system app" (new): install refuses a `sys.*` native (also nested in `if`), reading `/$sys` and writing it; `gate()`, which the app screen and the background runner both call, refuses every `sys.<app>.<op>`; an ordinary app's runtime has no `/$sys`; a system package installed as an ordinary app is refused. Enforced by `check(input, system)`: only `SysApp` passes `system` |
| Migrations: `$version` behaviour | test/migrations.test.ts:47 "a skipped version…", :56 "a failing migration leaves the data untouched…", :85 "synced data another device already migrated runs nothing here" |

### Checks

tsc 0 errors; expo lint 0 errors (33 warnings, as before); brand:check ok; vitest 14,170 passed; golden 1,024 passed;
expo export web, ios, android ok; os-check (with scripts/relay.mts), device-check, shell-check, tabs-check, parity-web
(debug export on :8095), screens, docs-shots ok on the web export; iOS simulator harness PASS (10 passed, 3 not checkable on a
simulator: camera, motion, SMS). Android harness on the `lowmem` emulator, own Release build of 228a199 (the `modern` AVD was in use by another session):
parity 21/21 in each zone, screens shot (no baselines exist for that profile), battery, notification, fingerprint, motion
and SMS pass; camera unverified: the emulator's camera app opened from Utopia's "Take photo" but its shutter never fired.

After the second review (47bdedd): tsc 0; lint 0 errors (33 warnings, unchanged); brand:check ok; vitest 14,191 passed
(test/secrets.web.test.ts "fresh IV" failed once under emulator-build load, then passed 3 of 3 alone); golden 1,024 passed;
os-check, device-check, shell-check, tabs-check, parity-web, screens and docs-shots ok on a fresh web export; iOS harness
PASS on a fresh Release build (10 passed, 3 not checkable on a simulator); Android `lowmem` on a fresh build: 11 passed,
parity 21/21 in each zone, camera unverified as before (the emulator's shutter never fires).
