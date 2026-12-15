# ADR 0025: Building blocks are manifests, and apps say where they work

- Status: Accepted
- Date: 2026-12-12

## Context

Adding one building block (`Game`, `ARScene`, `Scene3D`) meant editing about ten places by hand: `language.yaml`, the generated `language.gen.ts`, the assistant's prompt, the renderer catalog spread, the `CANVAS` list, `PERMISSIONS`, the consent `NAME` and `WHY` maps, the build profile's natives, the `SCREEN` natives, the developer skill and the catalog golden. Each lane that added one conflicted in 9 to 15 files when merged. [ADR 0021](0021-apps-stay-data-only.md) already allows an extension that declares its capabilities in a manifest the consent screen shows; this is that manifest.

## Decision

- One folder per block: `packages/capabilities/<name>/manifest.ts` (name, components with their doc and prompt line and checks, renderer module, permissions with consent name and reason, screen natives, gate, build-profile entry, skill file, fallback note, targets), its `skill.md`, and its own code if it has any.
- `npx tsx scripts/language.mts` (the existing language generator, also run by `npm run docs`) reads the manifests and writes the lists: the components and permissions and screen natives in `language.gen.ts`, the permission list in the app schema, `packages/capabilities/registry.gen.ts` and `src/renderer/capabilities.gen.ts`. `scripts/skills.mts` puts each block's skill section into the developer skill. A manifest is merged with the older lists, so blocks that are not migrated keep working unchanged.
- Apps get an optional `utopia.targets` (`devices`, `input`, `orientation`, `bestOn`). Left out, it is worked out from the blocks the app uses (each block's `targets`); what the app sets wins, field by field. It only ever produces a note: Discover shows "Best on phone" or "Works everywhere" and can filter to what works on this device, and install and open say plainly what won't work here. Nothing blocks an install.
- Spec 1.13.0 (a new optional field).

## Why

- A new block is one folder and a regenerate, so lanes no longer collide in shared lists.
- The manifest is the one place the consent screen, the prompt, the build profile and the docs read, so they cannot drift.
- Apps must say what won't work on this device (owner rule); deriving it from the blocks keeps that true without every author maintaining it.

## Alternatives considered

- **Keep the lists and add a checklist.** Rejected: that is the state that produced the conflicts.
- **Load manifests at run time.** Rejected: apps stay data, and a build must know its natives and permissions up front ([ADR 0021](0021-apps-stay-data-only.md)).

## Consequences

- Still by hand for a new block: the native op's own module (`packages/native/<name>.ts` and its line in `packages/native/catalog.ts`), the Expo plugin entry in `app.json`, the reference text for its native and permission (`docs/reference-text.yaml`), and a contract if it has one. A renderer that lives in an older file (`draw.tsx`) needs no `renderer` entry.
- `Game`, `ARScene` and `Scene3D` are migrated. The other kit components stay in `language.yaml`, `prompt.ts` and their renderers until someone moves them; nothing about them changes.
