# Component packs — custom building blocks as data (N14)

Status: implemented. `src/renderer/blocks.ts`, wired through `packages/runtime/package.ts` and `packages/runtime/runtime.ts`.

## The problem

Today an app can only use the built-in renderer pieces (`basicCatalog.tsx`, `utopiaCatalog.tsx`, `kit.tsx`). A new UI building block means new renderer code and a new release. We want the kit to grow **without core changes**, and apps stay **data only** — nothing in an app file is ever evaluated as code.

## The shape of the answer

A **component pack** describes new UI blocks the same declarative way a connector describes an outside service: as data. A block is a **template** of components the catalog already has, with named holes. It is never JavaScript.

```jsonc
{
  "id": "cards",
  "name": "Card blocks",
  "icon": "🧩",
  "blocks": {
    "Section": {
      "root": "c",
      "props": ["title"],
      "slots": ["body"],
      "components": [
        { "id": "c", "component": "Card", "child": "col" },
        { "id": "col", "component": "Column", "children": ["h", "b"] },
        { "id": "h", "component": "Text", "text": { "$prop": "title" } },
        { "id": "b", "component": "Column", "children": [{ "$slot": "body" }] }
      ]
    }
  }
}
```

- `{"$prop": "name"}` is filled with the value the app passes to the block as `name`. The value can be anything — a literal, a `{"@path"}` binding, even an action name — so bindings and events pass straight through.
- `{"$slot": "name"}` is filled with a component id the app provides in the instance's `slots`, so an app can drop its own content inside a block.
- A hole with nothing behind it drops its key, exactly like a connector's `{arg}`.

## How an app uses it

An app lists the packs it uses in `utopia.blocks`, like `utopia.connectors`: a built-in pack's id, or its own pack inline.

```jsonc
"utopia": { "blocks": ["layout", { "id": "cards", "name": "Card blocks", "blocks": { … } }] }
```

Then it writes a block like any other component, passing props as plain keys and slots in a `slots` map:

```jsonc
{ "id": "today", "component": "Section", "title": "Today", "slots": { "body": "today_list" } }
```

## Resolution

Blocks are resolved and expanded **before anything renders or is checked**, so the rest of the system only ever sees built-in components:

- `blockMap(utopia.blocks)` → `{ BlockName: template }` (built-in packs by id from `BUILTIN_PACKS`, the app's own inline; a bad inline pack is left out).
- `expandMessages(messages, blocks)` rewrites every `createSurface` / `updateComponents`. Each block instance becomes the plain components of its template: template ids are made unique (`<instanceId>__<templateId>`), the **root takes the instance's own id** (so other components still reference it), and the instance's `weight` and `@accessibility` ride on the root. Internal references (`child`, `trigger`, `content`, `children`, `tabs[].child`) are remapped; a slot value points at a real surface component and is left alone.
- `packages/runtime/runtime.ts` expands once, when it builds the surface (`this.processor.process(expandMessages(…))`).
- `check()` (`package.ts`) expands the same way before `MessageProcessor.process`, so a dangling template reference or an unknown component surfaces as an ordinary A2UI error against the expanded screen.

## Validation

`blocksProblems(list, knownComponents)` names every problem in plain words (`blockProblems` per pack):

- a pack needs a lowercase `id`, a `name`, and at least one block;
- a block name must be letters and digits and **may not shadow a built-in component**;
- every template component needs a word `id` (unique in its block) and a `component` that is a **built-in** component — blocks can't nest blocks;
- `root` must name one of the block's components.

The JSON Schema (`packages/spec/utopia-v1.schema.json`) mirrors this with `$defs/componentPack` and `$defs/block`.

## Why this stays safe and thin

- **Data only.** A template is built-in components and holes; expansion is a pure rewrite. No code runs.
- **No new grants.** Blocks are pure layout. They need no permission and ask for nothing at install, so `extraAsks` and the install screen are untouched.
- **No core renderer change.** `Surface.tsx` and the catalogs are unchanged; expansion feeds them only components they already know.
- **Old files keep working.** `blocks` is optional and additive. An app that *uses* a custom block won't render on an older Utopia (it would meet an unknown component), so such an app should set `utopia.needs` once `LEVEL` rises; this change leaves `LEVEL` at 1.

## Gotcha: `align` is alignSelf

On any component `align` places the component itself in its parent (like CSS align-self), not its children. A Row inside a Button with `"align": "center"` is centred in the button; use `"align": "stretch"` so rows left-align (the sidebar rows in `apps/system/nav.utopia.json`).

Guard (R100): `scripts/align-audit.mts` lists every `align:"center"` in `apps/system` and fails (`test/alignGuard.test.ts`) on a centred Row in a non-primary Button; an intended one goes in `scripts/align-allow.json` as `file#id`. A fixed-width tile Button pads and centres its child, so give the tile Column `"tile": true` (kit layout `packages/kit/components/columnFlags.tsx`) to put its left edge on the shelf's.

Home (R99): the same fix applies to every button-body Row on Home and to the Today widget ring row (`widgets.ts` `stat()`): `"stretch"`, so labels share one left edge and the ring sits at the right.
