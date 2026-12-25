# ADR 0117: The NFC tag filter is written by a config plugin; app.config.ts is unchanged

- Status: Accepted by the owner 2026-12-22
- Date: 2026-12-22

## Context

`scripts/core-guard.mts` ([ADR 0059](0059-core-freeze.md)) refuses two commits of the 2.8.8 range:

- `524063792` changed `app.config.ts`. Android delivers an NFC tag only to a filter with the exact action `android.nfc.action.NDEF_DISCOVERED`; Expo's `android.intentFilters` puts `android.intent.action.` in front of every name, so the filter in `app.json` never matched. The fix removed that filter and wrote the right one with `plugins/nfc.js`.
- `46c42508c` regenerated `packages/core/README.md` (`scripts/pkg-readme.mts`), a generated page under a core path.

## Options

1. Keep the edit to `app.config.ts`. It only dropped a line that gave the `run` filter the brand's scheme; with no filter left in `app.json` the line does nothing either way.
2. Put `app.config.ts` back and keep the whole fix in `plugins/nfc.js`, which reads the scheme from the config.

## Decision

Option 2. `app.config.ts` is again the same file as before 2.8.8. The resolved Expo config is byte-identical with and without the edit, and the plugin is unchanged. The README change is generated text and changes no core code.

## Consequences

- The release range changes no core code.
- The guard reads each commit, not the net result, so it still lists `524063792`, `46c42508c` and the commit that restores the file. Once this ADR is Accepted, naming it in `PR_BODY` for that range (`PR_BODY="ADR 0117"`) records all three.

2026-12-22: `PR_BODY` no longer covers any commit. The hashes above are what record `524063792` and `46c42508c` (`scripts/core-guard.mts` reads them from an Accepted record).
