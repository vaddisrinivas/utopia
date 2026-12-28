# Developer guide

**Layer 2 of 4.** Making apps. Outside you: the [user guide](../user/index.md). Further in: [contributor](../contributor/index.md), for changing Utopia itself. Back to the [map](../index.md).

## Who this is for

People or programs that write Utopia apps. An app is one JSON file, so "developer" includes someone editing by hand, a script generating files, and an AI model writing them.

## What you can do

Write an app, check it, test it, open it, share it, publish it. You never write code the app runs: an app is data ([why](../decisions/0002-json-apps-not-code.md)).

## Start in five minutes

1. Read [Your first app](../guide/first-app.md): a hand-written counter, checked, opened and grown.
2. Save it as `counter.utopia.json` (or let `npm run new -- counter` write it).
3. Check it: `npm run check-app -- counter.utopia.json` (errors refuse install; warnings still install).
4. Develop it: `npm run dev -- counter.utopia.json` re-checks on every save and runs the file's own `examples` and `tests` against the real headless runtime.
5. Open it in Utopia (file, link or QR).

The README and the [app file guide](app-file-guide.md) go on to a water app.

## The pieces

| Topic | Read |
| --- | --- |
| The app file: every field, limits, categories | [App file](../reference/app-file.md) |
| Components: what screens are made of, plus functions | [Components](../reference/components.md) |
| Actions and ops: what a button or schedule can do | [Actions](../reference/actions.md), [App logic](../guide/app-logic.md) |
| Data: lists, types, migrations, sharing between apps | [Types](../reference/types.md), [Sharing](../guide/sharing.md), [Types design](../design/types.md) |
| Device features and permissions | [Native ops](../reference/native.md), [What works where](../guide/devices.md) |
| Connectors and MCP | [Connectors reference](../reference/connectors.md), [Connectors](../guide/connectors.md), [MCP](../guide/mcp.md), [MCP design](../design/mcp.md) |
| Rules across apps | [Triggers](../reference/triggers.md), [Workflows](../guide/workflows.md) |
| What an app can add to the shell | [Apps that add to Utopia](../guide/shell-contributions.md) |
| Links that run actions | [Action links and NFC](../guide/action-links.md) |
| Layout and input | [Layout and input hints](layout-and-input.md) |
| Look and feel | [Themes](../guide/themes-accessibility.md), [Drawing and charts](../guide/drawing.md), [Games](../guide/games.md), [Component packs](../design/component-packs.md) |
| Publishing and signing | [Publishing](../guide/publishing.md), [Publisher keys](../guide/publisher-keys.md) |
| The app file, end to end; generators; dev kit | [App file guide](app-file-guide.md) |
| Google Drive and your own OAuth client | [Setup](google-drive-setup.md) |
| Your own build of Utopia | [Make your own Utopia](../guide/fork.md) |

## Tools you have

- **`utopia-check`** (workspace `@utopia/spec`, `packages/spec/`): `npm run check-app -- <file or dir>` runs `check()` and `lint()`. The JSON Schema `packages/spec/utopia-v1.schema.json` (draft 2020-12) lets any language validate a file.
- **`npm run dev`, `npm run test:app`**: watch and CI forms of the same loop; files may carry top-level `examples` and `tests`.
- **`npm run format:app`**: the format stamp (`utopia-v1`, the `level` this build speaks, the file's `needs` and `dataVersion`).
- **`npm run forge -- specs/<file>.jsonl`**: compile one-line specs into new apps (quickest for list and tracker apps).
- **`npm run make`**: make apps from descriptions with an AI model (needs a key in your environment).
- **`npm run publish:apps`**: sign and write apps for a source (index plus files). Keys never go in the repo.

## Rules your app lives by

- Limits: 512 KB per file, 200 KB of starting data, 200 actions, ops nested 8 deep (see [App file](../reference/app-file.md#limits)).
- Declare every permission and every `https` host. The consent screen shows them; calls outside them are refused at run time.
- A newer Utopia may add keys; an older one still opens a file that needs them only if `needs` allows.
- No personal data in seed data. Use `example.com`.

## AI at this layer

- **Make an app by describing it**: [Make an app](../guide/making-apps.md). Any chatbot can do it too: give it the schema and the reference.
- **Check what the AI made**: `npm run check-app` and the schema catch what a model gets wrong before install.
- **Reach apps from outside**: Utopia is an [MCP server](../guide/mcp.md) for agents such as Claude, behind a bearer gate and your consent.
- **Agent guide for this layer**: [skills/developer.md](../skills/developer.md).

## Layers

- Outside: [User](../user/index.md). Inside: [Contributor](../contributor/index.md), which says how components, ops and natives are added when your app needs something the format lacks ([how to add one](../contributor/adding.md)).
- Why: [A2UI as the format](../decisions/0001-a2ui-app-format.md), [JSON apps, not code](../decisions/0002-json-apps-not-code.md).
