# ADR 0111: Basic helpers live once in packages/util

- Status: Accepted
- Accepted by: owner (chat, 2026-12-21: "fuck duplication ... go for it do now also expand utils so basic things for other layers move there")
- Date: 2026-12-21
- Related: ADR 0110 (core imports nothing above it), docs/roadmap/reports/DUP-AUDIT.md (the counted audit)

## Context
The audit counted about 290 hand-written copies of basic helpers in about 190 files: object guards (55), localStorage accessors (34), day keys (40), sha-hex (23), JSON same/canon/clone (46), base64 (7 copies, 21 sideways imports of blocks/base64), ids, text folds, sleeps. A copy-paste detector (jscpd) finds almost nothing (0.73% at 4 lines) because the copies are the same job written separately.

## Decision
1. Each basic helper (object guard, bytes/base64/hex, hashing, dates and day keys, ids, JSON same/clone/canon/tryParse, text fold/slug/cap/escape, sleep, clamp, storage accessor, URL trim/join) is defined once in packages/util, a level-1 package that depends on no other @utopia package, and imported downward.
2. Where apps or the assistant need one, it is also registered by name in the function registry on top of the util copy.
3. No behaviour change: the util copy is the audit's named best copy; the old definitions are deleted in the same change. Persisted hash algorithms stay byte-identical (golden vectors). UTC day keys stay UTC (`utcDay`); `localDay` is a different, named function. Currency, relative time and retry policies are not merged (their outputs differ).
4. A rule in scripts/pkg-graph.mjs fails when a package defines an exported helper whose name exists in util or imports a util-family helper from a sibling package; today's violations are the baseline and may only fall.

## Why
One implementation per job, no sideways imports, and a guard that keeps it so. Level 1 is the only place every layer can import from.

## Alternatives considered
- Leave copies and add jscpd: it cannot see them.
- A shared package per family: more manifests for 15-line functions.

## Consequences
Many files change import lines; each lane is one family and carries golden-vector tests. Backward compatibility: exported names and behaviour are kept; only import paths change. Merge conflicts in packages/runtime/functions.ts are resolved by registering names once per wave.
