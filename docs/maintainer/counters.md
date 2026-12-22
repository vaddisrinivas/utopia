# Counters shown to people

- Pending sync changes: `waiting(on, n)` in `packages/sync/syncStatus.ts`. With sync off it is 0 (nothing is queued).
- Sizes: `sizeText(n)` in the same file is the only formatter (KB, MB, GB). Storage and the Apps list both use it.
- Version: `app.json` `expo.version` is the only source. `packages/device/whatsnew.json` must have a key for it; `test/syncStatus.test.ts` fails otherwise.
