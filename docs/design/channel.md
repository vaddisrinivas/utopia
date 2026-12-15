# The data channel

Every app's data, the settings apps may see, and events all pour into one channel. Each app fishes out its own data and what it was granted. The shell enforces the walls; an app can't step around them. Code: `packages/sync/channel.ts`. Hostile-app test: `test/channel.test.ts`.

The channel is not a second store. It is a permission-checked layer in front of `library.data` / `library.save`. Every save is published, one message per list that changed. Storage, sync and history are unchanged.

## Topics

| Topic | What | Who owns it |
| --- | --- | --- |
| `<app>.<list>` | one top-level list (or value) of an app's data | the app |
| `<app>.<event>` | an event the app published (`{"native": "publish", "args": {"event": "done", "data": …}}`) | the app |
| `settings.<key>` | a look or language choice: `theme`, `accent`, `density`, `font`, `textScale`, `highContrast`, `reduceMotion`, `lang` | the shell |
| `command.<id>` | a shell command ran; data is `{ok}`, never its params | the shell |
| `secret.<name>` | an opaque handle `{handle: "secret:<name>"}`, never the value | the shell |

`settings`, `command`, `secret`, `shell`, `webhook` and `mcp` are never app ids on the channel.

## The manifest

```json
"utopia": {
  "shares": ["meals"],
  "reads": ["habits.habits", "settings.theme"],
  "writes": ["tasks.add"],
  "subscribes": ["timer.done", "command.reset_app"]
}
```

- `reads`: topics besides its own. Another app's list also needs that app to `shares` it. `food.*` means everything food shares.
- `writes`: other apps' **actions** it may run (`tasks.add`), or a setting it may change. Never another app's data directly.
- `subscribes`: topics it hears. A granted read also lets it hear that list change.
- The older `uses: ["food/meals"]` is a read of `food.meals`. Existing grants keep working with no migration step.

The consent screen (first open, and an install that asks for more) lists each ask in words. **Allow & open** grants them. An update that asks for more asks again. Each grant can be switched off per app in Settings (the same switches as `uses` links).

## Walls

`can(app, verb, topic)` is the one check. Each app reaches the channel only through `open(app)`; the app screen (`src/app/app/[id].tsx`), headless runs (`headless.ts`) and widgets (`home.ts`) go through it.

| Verb | Allowed when |
| --- | --- |
| read | its own topic, or granted in `reads` and offered (shared list, or a listed setting) |
| write / remove | its own topic only; a setting only if granted in `writes` |
| publish | under its own id only |
| subscribe | its own topic, or granted in `subscribes`, or a granted read |
| call | another app's action granted in `writes`, and that action exists; runs headless with all its gates |
| secret | a handle only, and only if granted; values never travel the channel |

The shell (`USER`) acts as the person: it may do everything but read a secret's value. The AI acts through shell commands, which confirm destructive ones (`commands.ts`). A grant revoked, or a link switched off, stops reads, subscriptions and calls at once.

Outside sources publish only into event topics of apps that let them in (`inbound`): MCP's `publish` tool needs the app shared over MCP; a webhook post that names a `topic` needs the app switched on for workflows. Neither may publish over a list.

## Workflows on the channel

The workflow engine (`flows.ts`) subscribes as the shell to every topic. A rule is a subscription:

```json
{ "topic": "tasks.tasks", "when": "changed", "if": {"@call": "eq", "args": {"a": {"@path": "/item/done"}, "b": true}},
  "steps": [{"run": "journal/add", "args": {"text": "Done: {title}"}}, {"delay": "10m"}, {"then": "notify", "text": "Logged {steps.1.text}"}],
  "device": "<this device>" }
```

- Conditions use the apps' own expression language (`@call`, `@path`), over `{item, before}`. (`json-logic-js` was planned; its install was refused, and the existing evaluator does the same job with no new dependency.)
- Steps run in order. Each step's output is `{steps.N}`: the item added or changed, or a run's `{ok, text}`. Kinds: `run` an app action from the registry, `command` a shell command that takes nothing away, `then` / `set` / `item` / `text` as older rules, `delay`, and `if` with `do` / `else`.
- `delay` stores the rest in `utopia:flowLater` (this device) and runs it on the next check after it's due. No delay inside an `if`.
- `when: "event"` fires on any other topic (an app's event, `command.*`, a webhook topic), the message's data as the item.
- `device`: a rule runs on one device only. A rule with none is claimed by the first device that starts with it; the claim syncs.
- Older rules (`on: "app/list"`, `then`, `set`, `run`) keep working unchanged; `topic` is the same as `on`.
- **Ask AI**: `draft_flow` turns a sentence into a rule plus its test run, and saves nothing. `add_flow` saves it, confirmed like a destructive command.
- **Recipes**: `suggest_flows` (and `/$apps/$recipes` in Workflows) pairs each list that takes text with each other app's list that takes it.

## Not done

- The Workflows app's editor doesn't yet build `steps`, `if` or `device`; rules with them come from Ask AI, recipes or JSON.
- No bus library: the bus is a dozen lines (`mitt` was refused at install).
