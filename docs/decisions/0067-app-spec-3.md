# ADR 0067: App spec 3: modules, a JSON logic layer, app components, slots, tools and demos

- Status: Accepted (owner, 2026-12-15: approved the 2.7 plan, "go alllanes")
- Date: 2026-12-15

## Context

Spec 2 apps are one JSON file: data, screens, flows. Apps cannot share code, hold logic beyond flows, define their own components, or say how to demo themselves. Specs 1 and 2 live in `packages/spec` ([ADR 0059](0059-core-freeze.md): core stays frozen, so spec 3 is packages and JSON). The 2.7 plan (L13 to L17, L23) needs one new top level for all of it.

## Decision

Spec 3 adds seven top-level fields to an app; the JSON stays the contract.

1. **modules, imports.** `modules`: named, reusable parts (components, logic, data shapes). `imports`: `{ from, version }` ranges (semver) on shared libraries, which are packages ([ADR 0068](0068-package-format.md)). Resolution is by lockfile-free exact match of the highest version in range; a missing or out-of-range import fails `utopia-check`, not the open.
2. **logic.** xstate machine definitions as pure JSON: states, transitions, `invoke` for async, guards, actions and actors referenced by **name only**. Implementations are registered by the runtime or a module (named ops and natives), never inlined. Transactions wrap data writes; errors are states. json-logic stays for predicates. Spike: definition 397 B JSON, xstate 14.6 KB gz, runs on Hermes.
3. **components.** App-defined components: **declarative** (a tree of existing components plus props and slots, no code) or **coded** (JS run in the sandbox, [ADR 0071](0071-sandbox.md)). A coded component declares its permissions; the renderer draws it from A2UI output only.
4. **slots.** Extension slots an app exposes (and `contributes` into others') so plugins and other apps add to it, with a schema per slot.
5. **uses.** `utopia.uses`: tool ids (L23) the app calls; the checker verifies ids exist and versions match; tools install on demand and free when unused.
6. **demo.** A track: ordered steps, each `{ component, action, sample, caption }` referencing component ids and sample data, with a `still` static fallback per step used under reduced motion (and for store shots).
7. **TypeScript SDK.** `packages/sdk` compiles typed TS to this JSON. Compiled output is the artifact; hand-written JSON stays valid. No code runs at open time outside the sandbox.
   - Taken out of the core in 2.8.10: nothing in the repo used it. It is on the `tools` branch in `sdk/`, whole and with its tests; `sdk/README.md` there says how to bring it back.

**Migration.** `spec` bumps to 3. A converter (`packages/spec`, like `v1to2.ts`) maps spec 2 to 3 (adds no fields; flows become `logic` machines when asked). Every shipped app has a golden pair (before, after); the converter must be idempotent and lossless, checked in CI.

## Why

One xstate-shaped JSON gives logic that diffs, validates, is editable by AI and humans, and replays in the state inspector. Declarative first keeps most apps code-free; the sandbox is the escape hatch. Demos beside the spec keep help, store shots and onboarding in sync with the app.

## Alternatives considered

- json-logic only: predicates only; would need a custom state and async interpreter.
- Inline JS logic in the JSON: breaks diffing, auditing and the store framing.
- SDK as the contract: ties apps to one toolchain; JSON is portable.
- Flat specs with copy-paste sharing: no versions, no fixes propagate.

## Consequences

- Lanes and files: **L13** `packages/spec/src/` (modules, imports, converter), `packages/runtime/modules.ts`; **L14** `packages/runtime/logic/`; **L15** `packages/sdk/`; **L16** `packages/wasm/` (coded components); **L17** `packages/runtime/contributes.ts` slots, `packages/obs/`; **L23** `packages/tools/` (`uses`); **L20** editor schemas from `spec/v3/`; **L22** conformance suite; **L37, L38** demos. W0 owns `spec/v3/`.
- W0 dep: xstate, installed once.
- Fallback if xstate fails on a target: lane stops and files an ADR amendment; no hand-rolled interpreter.
- Core untouched; renderer sees only A2UI output.
