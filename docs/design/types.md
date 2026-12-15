# Shared data types: apps that speak the same shapes

Utopia already moves data between apps: `shares`/`uses` (one app reads another's named list, with consent) and
Workflows (`packages/runner/flows.ts`). But both rely on a *private agreement*: the consumer names the exact producer
(`uses: ["todo/items"]`) and must know its field names. Shared types remove that agreement. A to-do app and a
calendar app that both speak `task` interoperate without either naming the other.

## A type is data

The types are a registry, not code: one JSON file per shape in `packages/types/`, loaded by `packages/blocks/types.ts`
(the same pattern as `packages/connectors/`). No app code ever runs.

```json
{
  "id": "task", "label": "Task",
  "fields": { "title": "text", "notes": "longtext", "done": "bool", "due": "date", "priority": "choice" },
  "accepts": { "text": "title", "date": "due" }
}
```

- `fields`: a `Shape` (field → one of `text`, `longtext`, `number`, `choice`, `bool`, `date`, `image`, `url`), the
  common vocabulary every app of this type reads and writes.
- `accepts`: the share-sheet / workflow roles (`text`, `url`, `file`, `date`) a consuming list inherits, so a shared
  task lands in the right field without the app declaring anything.

The five shapes this build ships: **task**, **event**, **contact**, **note**, **place** (see the JSON files for fields).

## A list declares its type

In an app file, a top-level list names its type in `utopia.types`:

```json
"utopia": { "v": 1, "id": "todo", "shares": ["items"], "types": { "items": "task" }, "lists": { "items": { "tags": "choice" } } }
```

- `shapeOf()` fills the list's shape from the type, with any `lists` fields laid over it (above, `items` is a task
  plus a `tags` field). A list may carry extra fields; the type is the shared floor, not a ceiling.
- `acceptsOf()` returns the type's roles when the list declares none of its own, so a typed list needs an explicit
  `accepts` block only to override them.

## Interoperating without a private agreement

A list that is both `shared` and typed is discoverable by type. `sharedOfType(installedApps, "task")` returns every
`{ app, key }` that shares a `task` list, so a consumer (a search, a workflow, a combined view) reads *any* producer's
tasks without naming it. Because both ends draw their field names from the registry, the data already lines up.

## Compatibility

- Everything is optional; apps without `types` are unchanged, and `shapeOf`/`acceptsOf` behave exactly as before.
- An unknown type name (a type a newer Utopia knows) is a `lint()` warning, never an install error — an older Utopia
  still opens the file, it just doesn't resolve the common shape. This matches the format's rule that unknown keys
  never block install.
- Adding a type: drop a JSON file in `packages/types/` and list it in `packages/blocks/types.ts`. Keep field names stable;
  they are the contract every app of that type relies on.
