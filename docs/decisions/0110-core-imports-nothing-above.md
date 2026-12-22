# ADR 0110: Core imports nothing above it; everything else plugs in

- Status: Accepted
- Accepted by: owner (chat, 2026-12-21: "perfect write an adr and move")
- Date: 2026-12-21
- Related: ADR 0059 (core = renderer + hardware bridge), ADR 0075 (post-2.7 freeze), ADR 0079 (the renderer holds primitives only), ADR 0090 (core fitness), ADR 0097 (2.8.5 batch, package cycles 0), docs/roadmap/reports/CORE-AUDIT.md
- Evidence: CORE-AUDIT.md (read-only audit, 2026-12-21, rg/wc over the core paths): 136 files, CORE 56, MOVABLE 34, DATA 35, UNSURE 11; about 3,200 of 7,732 code lines (41%; 54% of packages/core) could leave core. packages/core imports upward: 14 references into src/shell (shellFrames, Collection, Replay), 13 imports of @utopia/blocks (notion, notionView, scene3d), and AppView, sysApp and utopiaCatalog import basicCatalog directly. basicCatalog.tsx has 99 commits since 2026-12-01.

## Context

Core is meant to change about once in two years (ADR 0059, 0075). In practice the catalog, kit and shell frames inside it change weekly, and core reaches up into the shell, the feature blocks and the standard catalog, so none of those can move or change without touching frozen paths. ADR 0079 already ordered the app-shaped pieces out; some are still there and new ones came in.

## Decision

1. **Dependency rule.** Code under the core paths (scripts/core-guard.mts CORE) imports only from packages that do not depend on core, directly or through other packages (today: theme, util, runtime, net, native, sync, device, scene, blocks, ui, capabilities, a2ui, spec; checked against the declared dependencies in packages/*/package.json, where core is level 10 and only kit lists it). It never imports from src/shell, packages/kit, packages/forge, packages/import, packages/tools or any app, and a package that needs core may not be imported by core (code that needs the renderer goes up into packages/kit or src/shell and registers at boot). Corrected 2026-12-21 from the first draft, which wrongly listed blocks, ui and capabilities as above core. Anything higher is handed in through an interface core defines (the `catalogs` parameter of the Surface, `defineComponent`, a registry, a prop), wired once at boot by the shell.
2. **Guard first.** A rule in scripts/pkg-graph.mjs fails when core imports upward. Today's violations are the baseline; the count may only fall, and it reaches zero at the end of this work.
3. **Moves, in this order** (each its own commit with its own focused tests, all on one branch, one gate at the end): (a) the Notion/database island (views, cells, runs, math, docPage, tree, frame, lazyEditor, richEditor, richtext) to packages/kit/components/doc (ADR 0079 already orders it); (b) the capability renderers (ar, game, GameView, plot3d, thumb3d) up to packages/kit/capabilities/<n> (not packages/capabilities, which sits below core and would make a cycle), registered at boot; (c) the shell-facing frames (shellFrames, sysApp, Replay) to src/shell, passed to core by the shell; (d) the standard catalog (basicCatalog) and kit.tsx, registered into the Surface at boot instead of imported by core; (e) ui.tsx to packages/ui; Board, TimeGrid and Timeline to packages/kit, which supersedes the "kept" list in ADR 0079 for those three files and for shellFrames; (f) src/profile.ts to scripts/ and the glyph/emoji tables to JSON.
4. A move that cannot keep the rule in one step (the renderer needs a few primitives to draw anything) leaves exactly those primitives in core and says so in the commit.

## Why

A renderer that depends on what it renders cannot be frozen. Inverting the dependency lets the layers above change at their own pace and keeps the frozen part small, which is the point of ADR 0059.

## Alternatives considered

- Keep the files in core and tighten the line ceilings: the ceilings only fall as fast as someone removes code, and every weekly change still needs a core exception.
- Move the files but keep core importing them: same layer under another name; no change to what is frozen.
- Rewrite core: no. These are moves behind an interface, not a rewrite.

## Consequences

- Backward compatibility: kept for apps and specs (component names and props unchanged); import paths change for tests and tooling, updated in the same commits. The catalog registers under its current id.
- Core line count and the core-fitness ceilings fall; ceilings are lowered with each move (lowering is allowed).
- Each move needs an owner core-allow entry and the usual trailers while the freeze is on; the owner's HANDSFREE entry covers this branch.
- Risk: a regenerated golden or screen baseline may move; the final gate runs once on the finished branch.
- Follow-ups not in this ADR: de-duplicating the three copies of relative-time and currency formatting; the core/kit dependency cycle noted by the audit (unverified).
