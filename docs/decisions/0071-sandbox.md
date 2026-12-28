# ADR 0071: Coded components and plugins run in a quickjs-ng sandbox

- Status: Accepted (owner, 2026-12-15: approved the 2.7 plan, "go alllanes")
- Date: 2026-12-15

## Context

Spec 3 ([ADR 0067](0067-app-spec-3.md)) allows coded components, and packages ([ADR 0068](0068-package-format.md)) include plugins. iOS forbids JIT, Hermes has no WebAssembly, and App Store Guideline 2.5.2 bans downloaded code that changes features, while 4.7 allows HTML5 and JavaScript mini apps and plug-ins not embedded in the binary. Spike (`docs/roadmap/prep/spikes-platform.md` #1) tested the options.

## Decision

1. **Native (iOS, Android, desktop)**: a thin JSI module wrapping **quickjs-ng**, our own build: a fresh realm per plugin, no globals except **injected host functions**, memory limit, time limit, interrupt handler. Interpreter only, no JIT.
2. **Per-plugin permissions**: a table from manifest `permissions` to host functions; a function not granted is not injected. Sensitive host functions (camera, health, contacts, location) also need per-use user consent.
3. **Optional WASM tier**: wasm3 via react-native-webassembly (interpreter, New Architecture) for plugins that need it. Off by default.
4. **Web**: a dedicated Worker, same host-function table over postMessage; no DOM, no network except through host functions.
5. **Output**: coded components return A2UI messages; the renderer draws them. A plugin never touches native views.
6. **Not used**: react-native-quickjs (stale, legacy bridge, no sandbox), Extism and wasmtime (no mobile hosts), a hidden WKWebView (no real boundary, no Android parity).
7. **App Store framing**: Utopia is a mini-app and plug-in host under **Guideline 4.7**. JSON apps are data read by the shipped renderer. Plugins run only in the interpreter with host functions shipped in the binary. Meet 4.7.1 (report, block, moderation, privacy), **4.7.2** (no native API exposure to plugin software without Apple's permission: sensitive host functions stay behind per-use consent, listed in review notes), 4.7.3 (no permission sharing without per-instance consent), 4.7.4 (in-app index, universal links), 4.7.5 (age ratings). No downloaded native code; no billing inside the store.

## Why

quickjs-ng is small, interpreter-only and embeddable, so it passes iOS rules and gives real isolation: nothing exists in the realm that was not injected. One host-function table serves all platforms.

## Alternatives considered

See item 6. Also: Hermes itself (no isolation per plugin), JavaScriptCore (no limits control, iOS only).

## Consequences

- Lanes and files: **L16** `packages/wasm/` (JSI wrapper, host table, WASM tier, Worker), `modules/` native glue; **L18** checks manifest `permissions` against the table; **L21** connectors use the same host functions; **L22** conformance tests the table.
- Risk: medium. 4.7.2 is reviewer discretion; add a pre-submission note.
- Fallback if the wrapper fails on a device class: the plugin shows "not supported here"; the lane does not hand-roll another runtime.
- Core untouched; the module sits outside `src/renderer` and `src/a2ui`.

## Update 2026-12-27

The Worker of decision 4 is removed (`packages/runtime/wasm/worker.ts` and its web entry): every caller ran the engine in place, so no build ever started it. On the web the engine runs on the page's own thread under the same time and memory limits; the function table and its permission check are unchanged. Phones keep the native engine.
