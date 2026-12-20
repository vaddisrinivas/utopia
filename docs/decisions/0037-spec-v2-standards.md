# ADR 0037: Spec v2: small parts, each on the closest open standard

- Status: Accepted
- Date: 2026-12-12

## Context

An app is one JSON file: A2UI v1.0 messages plus a `utopia` block (ADR 0001). Measured over the 1,027 apps on 2026-12-12: the screens use A2UI's own components, `@path` bindings and `@call` function calls (already the standard); everything else is ours: list field types, 17 action ops, schedule and accepts triggers, uses and shares, permissions, widget, settings. One schema, `packages/spec/utopia-v1.schema.json`. The owner wants each part aligned with its closest standard, a spec that rarely changes, and no reinvented wheels.

No single open standard covers screens, data, actions and workflows together. Low-code configs such as Lowdefy cover similar ground but are a product's format tied to its own server, not a standard.

## Decision

Spec v2 is a folder of small parts, `packages/spec/v2/`, composed by one `app.schema.json`. The file stays one JSON file per app (`"spec": "2"`), with the same shape: `messages` + `utopia`. Each part:

| Part | Covers | Standard |
| --- | --- | --- |
| `ui` | components, bindings, function calls | **A2UI v1.0** as is; our components are a catalog extension, as A2UI provides |
| `functions` | the 133 functions in `@call` | A2UI catalog functions (name, args schema, return type) |
| `data` | `lists` and settings fields | **JSON Schema 2020-12** (`type`, `format: date/uri`, `enum` for choices); Utopia-only hints as `x-utopia-*` keywords |
| `actions` | what a button does | data changes as **JSON Patch** (RFC 6902) on **JSON Pointer** paths; side effects (notify, share, open, fetch, native) as named ops listed in the part |
| `tools` | actions callable from outside (agents, other apps) | **MCP tool definition** (`name`, `description`, `inputSchema`, `outputSchema`) |
| `triggers` | schedules and incoming events | repeats as **RFC 5545 RRULE**; events named in the part |
| `permissions` | what an app may reach | **W3C Permissions API** names where one exists, ours otherwise |
| `capabilities` | what a system app may use from the shell (ADR 0036) | ours, listed like permissions |
| `theme` | colours, sizes, spacing, radii | **W3C Design Tokens (DTCG) format** |

Versions: a shell reads the majors it was built for. v1 files keep working: a pure converter in `packages/spec` turns v1 into v2 when loaded, and the catalog is republished as v2. The parts are copied to the published catalog (the apps branch) at `/spec/v2/` so anyone can validate an app without our code.

## Why

- Each part is checkable by tools that already exist (JSON Schema validators, MCP clients, RRULE and token libraries) and is learnable without reading our code.
- Screens, the biggest part, need no change: A2UI's own syntax is what we already write.
- Small parts change independently and rarely; the composed schema is what `utopia-check` and editors use.

## Alternatives considered

- **Lowdefy's config format.** Closest in spirit (pages, blocks, actions, operators, requests), but it is one framework's YAML tied to its Node server and request types: swapping one owner's format for another's.
- **JSON Logic or CEL for expressions.** A2UI already defines function calls; a second expression language would split the spec.
- **CNCF Serverless Workflow for triggers.** Built for server orchestration; far more than schedules and events need. Revisit if apps need multi-step durable flows.
- **Adaptive Cards for screens.** Mature, but narrower components and actions than A2UI, and we are already on A2UI.

## Consequences

- One migration over 1,027 files, done by the converter; the golden and parity tests must stay identical.
- `utopia-check`, the docs reference and the LSP read the v2 parts; `language.yaml` becomes the source of the `actions` part.
- New fields need a part and a standard mapping before they are added (ADR 0036's boundary lint covers the shell side).

## Fidelity rules (2026-12-13, after an outside audit)

A conversion never changes what an app means; what a standard cannot say is kept or refused, never bent.

- **Signatures and revs are over the exact file.** A signature holds on the file as published (spec 1 or 2), checked before anything converts it; the compiled app remembers its file (`fileOf`) so an installed copy verifies on the same bytes. The published catalog may stay spec 1 while it is signed: a spec 1 file compiles only when its signature holds (`catalogFile`); pasted or imported spec 1 stays refused. A rev is `revOf(file)`, never a conversion's.
- **`set` is RFC 6902 `add` only where `add` sets.** `add` on an array index inserts; v1 `set` replaces. A path whose last part is a number, `-` or a `${...}` part is the named step `set`. An `add` at such a path (a standard consumer's insert) has no v1 meaning and is refused.
- **RRULE:** only FREQ, BYDAY (daily, weekly), BYHOUR with BYMINUTE and `BYMONTHDAY=1` (monthly runs on the 1st) compile. Any other part (BYMONTHDAY=15, INTERVAL, COUNT...) leaves the entry as written and `check()` refuses the app.
- **JSON Schema:** a v1 field type holds a name only, so a constraint on a list field or setting that v1 has no field for (minimum on a list field, pattern, enum, maxLength, required...) is refused by `check()`, not dropped. Settings keep `minimum`, `maximum`, `multipleOf`, `enum`/`oneOf` and the time pattern.
- **Theme tokens** use DTCG 2025.10 value shapes: a color is `{colorSpace, components, alpha?, hex?}`, a dimension is `{value, unit}`; `theme.schema.json` checks them and the reader still takes the older string form.

## Update (NATIVE2, ADR 0083)
Phones bundle the spec 2 files and list them without a `url`; `library.fetchApp` now compiles such a listing with `catalogFile` (same as a download) so `computed`, `functions` and the rest reach the runtime. Before, native apps with computed values failed to open.

- R87 (ADR 0085): an app saved as a raw spec 2 file before compile-on-install is compiled once when the library reads it (library.get), keeping its data.
