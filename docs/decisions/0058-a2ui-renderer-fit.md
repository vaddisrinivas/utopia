# ADR 0058: Keep our A2UI renderer; revisit the engine only if a maintained one covers functions and Hermes

- Status: Accepted
- Date: 2026-12-14

## Context

The owner asked: "why do we need a parser, don't we use 3rd party?" [ADR 0009](0009-libraries-over-handwritten-code.md) says try a library first; [ADR 0018](0018-a2ui-web-core-engine.md) (adopt `@a2ui/web_core`, Deferred) found no win in December; [ADR 0050](0050-boardgame-io-for-board.md) and [ADR 0052](0052-arcade-engines-on-a-library.md) kept our code when the library was worse. This spike (A1) asks the question again for the whole renderer, with the newest packages (npm, 2026-12-14).

## What we own

`src/a2ui` is 819 lines (38.5 KB); `src/renderer` is 4,318 lines (346 KB, 44 files). Most of it is not "a parser":

| Part | Lines | Is it A2UI interpretation? |
| --- | --- | --- |
| `a2ui/processor.ts` (messages, surfaces, limits, validation) | 229 | yes |
| `a2ui/expressions.ts` (`@path`, `@call`, budgets, scope) | 197 | yes |
| `a2ui/functions.ts` (basic catalog functions, Intl, date-fns) | 141 | yes, but formatting is Intl and date-fns already |
| `a2ui/pointer.ts` (RFC 6901, immutable set, unsafe keys) | 77 | yes |
| `a2ui/actions.ts`, `types.ts`, `catalog.ts`, `screen.ts`, `pluralrules.ts` | 175 | yes |
| `renderer/Surface.tsx` (node tree, scope, `NodeApi`) | 189 | yes |
| `renderer/basicCatalog.tsx` (18 basic presenters, virtual pages) | 784 | presenters |
| `renderer/kit.tsx`, `ui.tsx`, `utopiaCatalog.tsx`, `richtext`, `board`, `draw`, `TimeGrid`, `Collection`, `look`, `theme`, `dtcg`, `glyph`, `motion`, 3D, AR, Skia, game | about 3,100 | our extensions and design language |

So the protocol layer is about 1,000 lines (800 + `Surface.tsx`), a fifth of the 5,137. The rest are presenters that every library asks the app to supply. Our catalog is 56 components: 18 basic, 7 `utopia` (Stat, Chart, Progress, Board, Page, Section, AppPreview) and 31 `kit`. Across the 1,080 files in `apps/`, 67,430 components are used and 89.9% are basic ones.

## Candidates

| Package | Version, licence, upkeep | Runs on RN | Components | Verdict |
| --- | --- | --- | --- | --- |
| `@a2ui/web_core` (google, now `a2ui-project/a2ui`) | 0.18.0, Apache-2.0, published 2026-12-12; repo 19.8k stars, pushed today | no (lit, DOM types). The `v1_0` entry now loads in plain Node (it did not on 2026-12-08), but still contains a `HTMLElement` subclass; 523 KB minified, 145 KB gzipped, zod 3 (we use zod 4). Not run on Hermes: no phone in this spike | none | Same as 0018: bigger than what it removes |
| `@a2ui/react` 0.17.1, `@a2ui/lit` 0.17.1, Angular | official, Apache-2.0, 12 Dec | DOM only (clsx, markdown-it, CSS). Web only | 18 basic, DOM | A second render path for the web; breaks "one code path for iOS, Android, web, Mac, TV, headset" |
| Flutter, SwiftUI, Jetpack Compose (official) | in the same repo | native languages, not RN | their own basic catalogs | Not usable by an Expo shell |
| `a2ui-react-native-renderer` (akshayjadhav4) | 2.0.0 (2026-12-05, a breaking 1.x to 2.0 in weeks), Apache-2.0, 1 maintainer, 0 stars. Peers: React 18.2, RN 0.76, zod 4.6.6 (same as ours) | yes, 58 KB minified, 18 KB gzipped (zod and RN external) | none: "no Basic Catalog or other visual catalog is bundled" | The only real candidate; prototyped below |
| `sivamrudram-eng/a2ui-react-native` | A2UI 0.8, last push 2026-01-05, 35 stars | RN | basic | Stale protocol (we are 1.0) |
| Stream Chat RN SDK `A2UIRenderer` | part of a chat SDK, 18 basic components | RN, bound to Stream | basic | Not standalone |
| Community web (`@a2ui-sdk/react`, svelte, vue, Lynx, Compose Multiplatform, terminals) | mostly 0.8 or 0.9.x, a few 1.0 | none on RN | basic | Not useful |

No maintained renderer ships component coverage beyond the 18 basic ones, theming beyond "your own CSS or styles", or list virtualisation. Accessibility is `@accessibility` passed through to the presenter (the RN library) or ARIA in the DOM ones. Our 38 non-basic components, design tokens, glyphs, motion, Collection, Rows virtualisation and TileGrid stay ours with any choice.

## Spike

Code under `the archived tag archive/a1-a2ui-spike (spike/)` (throwaway, not wired into any build; `npx vitest run --config spike/vitest.config.mts`). For three real apps (`apps/system/start`, `apps/habits` a list app, `apps/envelope-budget` a money app) it takes the screen our runtime already built (blocks expanded, data filled), feeds it as `createSurface` plus `updateDataModel` to `a2ui-react-native-renderer` 2.0.0 with every one of our 143 catalog functions wrapped as a library function, and renders it on react-native-web with generic presenters, next to our own `AppView`.

What was learned:

- **The engine works.** After two schema fixes, all three apps (154, 50 and 69 components) load with 0 errors and `@path` and `@call` resolve, including `if`, `filter`, money functions and templates.
- **Two of our conventions are rejected as written.** (1) `children: {path}` plus `item: {view}` (the Collection shorthand) is not the spec's `{componentId, path}`: 1,422 uses in `apps/` (641 use the spec form). It would need expanding by our blocks code first. (2) `@checks` is rejected unless the component is declared `checkable`: 2,123 uses.
- **Every component and function needs a zod schema.** The library resolves a property only when its schema says it is dynamic. 56 component schemas and 143 function argument schemas (`z.looseObject` was the only way to pass an open object). They could be generated from `packages/spec/v2/*.catalog.json` (about 60 lines of codegen), not written by hand.
- **Functions get arguments only, not the data model or scope.** Ours read both: `formatString` with `${/path}`, and every app function defined in `utopia.functions` (they run with `$arg` and the whole data). The spike cheated by closing over the data, which is not live. A real port has to resolve those first or fork the library.
- **Presenters receive resolved props, not raw definitions.** Ours (`basicCatalog.tsx`, `kit.tsx` and 20 more files) call `node.resolve(value, row)`, `node.rows()`, `node.def()`, `node.kind()` and `node.write()`, with per-row scope for virtual lists. The library has none of that ("not a virtualization system"). Rewriting the presenter layer onto resolved props is about 2,900 lines touched. Keeping them needs a `NodeApi` bridge of about 150 lines that re-implements what the library hides.
- **Text recall is weak evidence.** With generic presenters, text found by our renderer was also found by the library path for 3 of 5 (Home, which needs `$sys` data), 14 of 27 (habits) and 16 of 71 (money). The misses are our `Collection` item views, tabs, and the Stat money formatting, all presenters; I did not compare per-property resolution, so "engine fidelity" rests on the 0 errors and the resolved bindings, not a golden diff. Our 24,677 golden expressions (`docs/design/core-2k.md`) would all need proving again.
- **Defaults.** 500 components per surface and 1 MiB of data per surface (ours: 400 and unlimited, with a 100,000-row list tested). Both are options; the library tests nothing at that size.
- **Gains if adopted.** It implements `callRendererFunction`, `agentFunctionResponse` and capability negotiation, which our processor rejects today (`UNSUPPORTED_KEYS`); it follows spec changes; error diagnostics are structured.

Bundles (esbuild, minified): our `src/a2ui` 254 KB (60 KB gzipped, mostly date-fns and plural-rules locale data, which stay either way), the library 58 KB (18 KB gzipped) (zod 4 is shared with the app), `@a2ui/web_core/v1_0` 523 KB (145 KB gzipped).

## Interpretation glue we could also hand to libraries

| Function or file | Candidate | Verdict |
| --- | --- | --- |
| `json-logic-js` | already used in `packages/runtime/views.ts` and `packages/runner/flows.ts` | Cannot replace `evaluate()`: the wire format is fixed by A2UI (`@call` with named args), not json-logic |
| `pointer.ts` `parsePointer`, `getAt` | `jsonpointer` or `json-pointer` | about −25 lines, one dependency; `setAt` must stay immutable and structure-sharing, `resolvePath` is scope-relative, `isUnsafeKey` is ours. Not worth it |
| `processor.ts` `checkValueTree`, `checkTree`, `reject`, envelope key checks (about 60 lines) | zod 4 envelope schema (zod is already a dependency) | about −40 net; error codes and paths stay ours. Worth doing alone |
| TinyBase for the surface data model | `MergeableStore` | No: it holds flat values; surface data is nested JSON with immutable snapshots for `useSyncExternalStore`. The sync layer already uses it where it fits ([ADR 0004](0004-tinybase-crdt-over-nostr.md)) |
| `functions.ts` `formatNumber`, `formatCurrency`, `formatDate`, `pluralize` | `Intl`, date-fns, `@formatjs/intl-pluralrules` | already delegated; nothing left to delete |
| `functions.ts` `required`, `email`, `numeric`, `regex` | a validator library | about −20 lines; the regex-dialect safety check is spec behaviour. No |
| `packages/runtime/functions.ts` data helpers (`sum`, `avg`, `sort`, `pluck`, `take`, `dedupe`, `groupSum`, `range`, `shuffle`, `round`) | remeda or lodash-es | each is a one-liner now; about −40 lines, more bytes. No |

## Decision

- **Keep our renderer and our message and data layer.** No package replaces more than it adds. The nearest, `a2ui-react-native-renderer`, would delete about 540 lines (`processor.ts` 229, `pointer.ts` 77, the evaluator core of `expressions.ts` about 120, `actions.ts` 58, `types.ts` 55) and add about 340 (codegen of schemas 60, function wrapper 80, `NodeApi` bridge 150, engine host 50): net about −200 lines (4% of the 5,137) in exchange for re-proving the golden set, forking around its context-free functions, and depending on a nine-day-old, single-maintainer 2.0.0.
- **Do the small win:** replace the hand-written envelope checks in `processor.ts` with a zod 4 schema (about −40 lines, no behaviour change).
- **Say it plainly in the docs:** our "parser" is about 1,000 lines; the 3,300 other lines are presenters, which no library supplies for React Native.

## Why

- ADR 0009's test is fewer lines with no feature lost. Net −200 lines with several losses (function context, shorthand lists, virtual rows) fails it, as 0018 and 0050 did.
- One code path for every device ([ADR 0006](0006-expo-single-codebase.md)) rules out the official DOM renderers.
- Our non-basic components, one design language ([ADR 0053](0053-one-design-language.md)) and virtualised Collection are what the apps depend on, and nothing upstream has them.

## Alternatives considered

- **Adopt `a2ui-react-native-renderer` whole** (message and data layer, bridge presenters): net about −200 lines, high risk. See above.
- **Hybrid, adopt the engine and rewrite presenters on resolved props:** deletes about 540 and touches 2,900; no line saving, a long freeze on renderer work.
- **`@a2ui/web_core` 0.18 behind an adapter:** 523 KB (zod 3), still `HTMLElement` code, no Hermes run; 0018's conclusion holds.
- **Official `@a2ui/react` for the web only:** two render paths; apps would look different per device.

## Consequences

If this is accepted:

1. Replace the envelope checks in `src/a2ui/processor.ts` with a zod 4 schema (−40 lines).
2. Mark [ADR 0018](0018-a2ui-web-core-engine.md) Superseded by this record.
3. Add the three triggers below to the roadmap; nothing else changes on master.

Revisit when any one is true: (a) Google ships a React Native renderer or a `web_core` that runs on Hermes under 150 KB gzipped with function calls that see scope and data; (b) `a2ui-react-native-renderer` has a second maintainer and a release cycle of months, and gives functions the data context; (c) our own protocol layer grows past 1,500 lines. If (b) happens first, the migration order is: 1. generate zod schemas from `packages/spec/v2/*.catalog.json` (+60); 2. expand `children: {path}` and `item` to the spec form in the blocks code (+40); 3. wrap the 143 functions with the data context (+80); 4. swap `MessageProcessor` for the engine behind `NodeApi` (−540, +150); 5. re-run the 24,677 golden expressions and all 1,080 apps through `test/apps.test.tsx`; 6. delete `pointer.ts`, `actions.ts` and the evaluator core. Expected net about −200 lines.

The spike is kept in `the archived tag archive/a1-a2ui-spike (spike/)` on `lane/a1-a2ui-spike` as a record, outside every build; its `node_modules/` is not committed.

[All decisions](index.md)
