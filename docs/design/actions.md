# Action registry: one typed list of what apps can do

An app's `utopia.actions` is a map of event name → ops the local agent runs. Some of those actions are things an
*outside* caller wants to trigger: an action link (`utopia://run/<app>/<action>`), a workflow's `run`, an iOS
Shortcuts App Intent, an Android app action, the MCP server (N5). Each of those callers needs the same facts —
which actions exist, which need no screen, what arguments they take — and each used to re-derive them.

The registry is that one list. It is **thin**: it surfaces and types what `callable()` in `packages/runtime/runlink.ts`
already finds. It adds no new runtime and no new gate.

## API

`packages/runtime/registry.ts`:

```ts
type ArgType = FieldType;                                  // text | longtext | number | choice | bool | date | image | url
type Arg     = { name: string; type: ArgType };
type Action  = { app: string; appName: string; icon?: string; action: string; name: string; args: Arg[] };

actions(app?: string): Action[]                            // every installed app's callable actions, or one app's
findAction(app, action): Action | undefined               // one by app + action
validate(app, action, input): Record<string, unknown> | null  // shape a caller's raw input into an $event, or null if not callable
```

- **Discovery** is `callable()`: per app, each action whose ops use no screen-only native (`needsScreen`), its
  name in words (`actionName`), and the `$event/<name>` fields it reads.
- **Types** are this module's only addition. Each arg is typed by the field it is written into — the object key an
  action assigns `$event/<name>` to, resolved against that app's list shapes (`shapeOf`) and scalar top-level values
  (`typeOf`). When that can't be determined the type is `text`, which is what a link delivers anyway. Best-effort,
  never wrong in a way that blocks a run: a caller may always send text.
- **`validate()`** shapes a caller's raw input into an `$event`: known args only, each run through `coerce()` so
  `"1,200"` → `1200` and `"yes"` → `true`, empty and missing args dropped. It returns `null` when the action isn't
  callable here, so a caller (MCP, Shortcuts) can refuse before running. It does not run the action and does not
  check the per-caller switch.

## What stays with the caller

The registry says *what can be run*, not *whether this caller may run it now*. Those gates live with each caller and
are unchanged:

- **Action links**: the per-app "Links can run actions" switch (`linksOn`), the once-per-action question (`asked` /
  `agree`), the one-app lock, and the headless runner's own permission gates — all in `runlink.ts` / `headless.ts`.
- **Workflows**: the per-app opt-in (Settings → Your data); `flows.ts` keeps its own `actionTargets()` because it
  filters to opted-in apps and excludes the Workflows app itself.
- **MCP (N5)** and native intents: whatever consent each surface requires, on top of this list.

So the registry is safe to expose widely: reading it reveals the shape of an app's actions, running one still passes
every gate.

## Example

For a Tasks app whose `addTask` action is `[{ "add": "/tasks", "value": { "title": "${/$event/title}", "due": { "path": "/$event/due" } } }]`
with a `tasks` list typed `{ title: "text", due: "date" }`:

```json
{ "app": "tasks", "appName": "Tasks", "action": "addTask", "name": "Add task",
  "args": [{ "name": "title", "type": "text" }, { "name": "due", "type": "date" }] }
```
