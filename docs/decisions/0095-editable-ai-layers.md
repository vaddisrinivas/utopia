# ADR 0095: Editable AI instructions in two layers

- Status: Accepted (owner delegated: "fix everything, pending 2.9 items go in 2.8")
- Date: 2026-12-19

## Context
The format prompt (`SYSTEM`), assistant instructions and skills are code or generated text; a person cannot add their own guidance and an app cannot carry its own. Per-app connections and options show how app-level data already works. The shell does not prescribe what apps are.

## Options
1. Make the default itself editable: breaks the format contract, one definition and the prompt cache.
2. Append-only layers: the person's in the config doc, the app's in `utopia.assistant`. Chosen.
3. App layer only in device storage: not shareable with the app, not backed up with it. Rejected.

## Choice
Option 2. `SYSTEM` stays first and byte-identical; layers follow it (`packages/ai/layers.ts`, `withLayers`). Empty layers return the prompt unchanged.
- Person: `ai.prompt` (4000 chars) and `ai.skills` (8 x name/description/body) in `utopia:config`, which already syncs (`PREFS`). Edited in Settings > AI.
- App: optional `utopia.assistant {prompt?, skills?[]}`, app.file 2.12.0 -> 2.13.0, additive; older readers ignore it. Same limits, enforced by schema and again on read.
- A downloaded app's layer is untrusted: fenced with `asData`, OFF until accepted (consent line and grant `utopia:assistantApps`; a switch on the app's settings page takes it back). Its skills load only on request through `read_skill`, shown with the app's id.
- Enforcement stays in code (taps, `agentDeny`, grants, `utopia.permissions`, `protectedChanges`, schema checks); a layer cannot raise any of them.

## Consequences
Eval and prompt cache unchanged with empty layers. One new optional contract field and one consent line. A person can degrade their own results (clear the box to restore). An app can bias the assistant inside its own scope, not past taps, grants or schema checks. Rollback: ignore the field.

## Addendum (ASSIST2)
The app's own layer is edited on its settings page (`/app/<id>/settings`, "Assistant": notes box and skill add/remove, ops `appsettings.notes|skillAdd|skillDrop`). It writes `utopia.assistant` into the installed file through `library.install` (History keeps the version it replaces; a signed file refuses edits that break its signature). The accept switch for a downloaded app's layer stays on the same page. No new store.
