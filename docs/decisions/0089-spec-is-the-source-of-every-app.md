# ADR 0089: Spec is the source of every app

- Status: Accepted (owner, chat 2026-12-17: "all apps we have must be spec backed, and more families as needed"; "use scripts to convert everything to spec based")
- Date: 2026-12-17

## Context

Model-made apps pass the reference eval at 10% as full JSON (EV2), 38% without spec-first (EV3 nospec), 55% with spec-first (EV3 spec), at $0.09 per run against $0.57 (docs/scorecards/claude-haiku-5-5.md). Only 90 of the 1,166 `*.utopia.json` files are made from a spec (`x-utopia-generated`); the rest are hand-written and cannot be checked, regenerated or improved by changing a part.

## Decision

A spec (`specs/<id>.spec.json`: a family variant, the shape `compose()` reads) is the source; `apps/<id>.utopia.json` is compiled output, marked `x-utopia-generated`, rebuilt by script with a `--check` drift test. A decompiler (`packages/ai/decompile.ts`) turns an existing app into a spec; an app converts only when compose(decompile(app)) keeps its id, list and field names and types, seed, permissions, action names and screens. Others stay hand-written (full-JSON escape hatch) and are listed in `docs/roadmap/reports/SPEC1-coverage.md`. New families and parts are data in `catalog/`.

## Why

Deterministic, cheaper to make, one place to fix a family; matches ADR 0083 (spec-first).

## Alternatives considered

1. Keep hand-written JSON as source: no checks, 10% model pass rate.
2. Rewrite all apps by hand/LLM: cost, churn, risk to saved data.

## Consequences

- Data compatibility: app ids, data paths, list/field types, permissions and stored shapes stay identical; a conversion that would change them is refused (no user data loss).
- Backward compatibility kept for hand-written apps: they stay as is, per screen escape hatch is full JSON.
- Lanes edit specs or catalog parts, never a generated app.
- Preset bases (apps/presets, apps/retired/presets) and every seed row id stay as they were; the coverage script and test/spec-coverage.test.ts enforce it.

## SPEC3 update: every app is spec-backed

- The escape hatch is now data in the spec: `extras` carries what a family does not make (UI props and pieces, field types, seed rows, schedule/keys/settings, device actions) and drops what the app never had (permissions, actions, computed paths).
- An app no parts family fits yet belongs to a shell family (`singleton`, `turns`, `calendar`, `listed`; `catalog/families/*.template.json` with `shell: true`, members of turns/calendar in `specs/shell.json`). compose() gives the bare app; the spec's extras carry its pieces (lists, actions, computed, screens, key order), so the output is the same file as before. There is no whole-app carry (`extras.whole` is gone); `test/spec-coverage.test.ts` fails if a spec carries one. `scripts/spec-coverage.mts` reports the shell apps and what parts family each could move to.
- A preset base is built unstamped by its shell family: its presets patch the same file by path.

## CHIP2 update: no date-chip guess

- Quick date chips (Today, Tomorrow, Next week) show only when a DateTimeInput sets `quick: true`; the label regex is gone. Parity golden for `notes` refreshed.
