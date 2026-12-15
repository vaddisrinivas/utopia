# Utopia

**Apps you describe, written as one JSON file, running on your phone, the web, Mac, TV and watch.** Your data stays on your devices and syncs end-to-end encrypted. Ask in plain words ("add oat milk to my shopping list") and the AI you bring does it: Claude, Gemini, OpenAI, OpenRouter or your own server such as Ollama, called straight from your device with no Utopia server in between. Every change can be undone, and removals ask first.

**Get it:** [Android APK and Mac app](../../releases/latest) · [Web app](https://apps.thetechcruise.com/) (Add to Home Screen; it then works offline) · [Demo video (1 min)](docs/demo/utopia-demo.mp4)

<p align="center"><img src="docs/demo/utopia-demo-poster.png" width="720" alt="Home with the Ask bar, a chat that adds oat milk to the shopping list, and the list in the Food app" /></p>

## An app, end to end

This is a whole app. Save it as `water.utopia.json` and open it in Utopia.

```json
{
  "spec": "2", "name": "Water", "description": "Glasses of water today.",
  "utopia": {
    "id": "water", "icon": "💧", "color": "#4fc3f7",
    "actions": {"drink": [{"op": "increment", "path": "/glasses", "by": 1}, {"op": "native", "name": "haptic"}]}
  },
  "messages": [{
    "version": "1.0",
    "createSurface": {
      "surfaceId": "home", "catalogId": "https://utopia.dev/catalog/v1", "dataModel": {"glasses": 0},
      "components": [
        {"id": "root", "component": "Column", "children": ["title", "ring", "add"]},
        {"id": "title", "component": "Text", "text": "# 💧 Water"},
        {"id": "ring", "component": "Ring", "value": {"@path": "/glasses"}, "max": 8, "label": "of 8 glasses"},
        {"id": "add", "component": "Button", "child": "add_t", "action": {"event": {"name": "drink"}}},
        {"id": "add_t", "component": "Text", "text": "Drink one"}
      ]
    }
  }]
}
```

The UI is an [A2UI v1.0](https://github.com/a2ui-project/a2ui) surface plus a small `utopia` block. There is no code inside: only components, data and a fixed set of actions and pure functions, so a shared app can do no more than its consent screen says. Every field, op and component is in the [developer guide](docs/developer/index.md) and the [app file guide](docs/developer/app-file-guide.md). Make your own by describing it to Ask ("a tip splitter for trips with friends"), or write the JSON yourself.

## Status

Version 2.5.0. The app format is the stable part: apps written today keep opening, and format changes ship with migrations. In progress: a frozen schema at a stable URL, signed and notarized Mac and iOS builds, and devices working together. See the [roadmap](#roadmap) and [known limits](docs/guide/known-limits.md).

<p align="center">
  <img src="docs/guide/img/home.png" width="240" alt="Home: apps, widgets and the Ask bar above the dock" />
  <img src="docs/guide/img/chat.png" width="240" alt="Ask Utopia: ask, add, change, install or open anything" />
  <img src="docs/img/consent.png" width="240" alt="Consent screen: permissions and the signing publisher" />
</p>
<p align="center">
  <img src="docs/img/showcase.png" width="240" alt="Showcase: gradient header, countdown, rings, donut chart" />
  <img src="docs/img/clone.png" width="240" alt="An expense app: stats, bar chart, category chips, badges" />
  <img src="docs/img/habits.png" width="240" alt="Habits starter app" />
</p>

## What you get

Full guide: [Help](https://apps.thetechcruise.com/docs) in the web app (Settings, then Help), or [docs/guide](docs/guide/index.md). Each feature page says what works on which device.

- **Ask runs everything.** The Ask bar on Home reads, adds, changes and removes items in apps you allowed, runs actions, and finds, installs, creates and opens apps. [Making apps](docs/guide/making-apps.md).
- **Your data, your storage.** On the device; on all your devices, end-to-end encrypted over free public Nostr relays or your own; or in a folder, Google Drive or Drime. [Storage](docs/guide/storage.md).
- **Phone features behind consent.** Camera, location, reminders, contacts, calendar, biometrics, health, NFC and more, each a permission you approve. [Native ops](docs/reference/native.md).
- **Apps that work together.** Shared data with consent, [workflows](docs/guide/workflows.md), [connectors](docs/guide/connectors.md) (any MCP server), [action links and NFC](docs/guide/action-links.md), [voice assistants](docs/guide/voice.md), [MCP](docs/guide/mcp.md).
- **Sharing and signing.** Send a file, link or QR; share live data with owner, editor and viewer roles; ed25519-signed apps pinned to their publisher. [Sharing](docs/guide/sharing.md), [publisher keys](docs/guide/publisher-keys.md).
- **AI edits you approve.** A generated change to an installed app shows what it changes and asks for, waits for your approval, and keeps the old version.
- **Make it yours.** Home layouts, widgets, folders, themes, accessibility, one app only. [Home](docs/guide/home.md).
- **Games, watch, TV and car.** [Devices](docs/guide/devices.md) says what each one can do.

Depth: the repo ships 1,000+ apps and 1,115 offline tools (PDF, images, audio, archives, data formats, crypto) built on permissively licensed open-source libraries, run on your device with no server ([coverage](docs/tools/COVERAGE.md), [third-party notices](docs/tools/THIRD-PARTY.md)).

## Principles

- **No data loss, ever.** Every version is kept until a person, or an AI they approve, resolves it. Conflicts show as a diff. Security is never traded for speed or size ([ADR 0022](docs/decisions/0022-no-data-loss.md)).
- **The relay is never trusted** ([ADR 0020](docs/decisions/0020-relay-never-trusted.md)).
- **Apps stay data-only.** New capabilities come only through typed, permission-checked interfaces ([ADR 0021](docs/decisions/0021-apps-stay-data-only.md)).
- **Forever.** Your apps and data stay usable and recoverable even if a provider disappears or the maintainer leaves ([charter](docs/forever-utopia.md)).

## Security model

- **No code in apps.** Nothing in an app is evaluated as JavaScript.
- **Consent first.** The consent screen lists the permissions an app declares, the data it reads from other apps and the hosts it loads from. Undeclared native calls are refused at run time.
- **Declared hosts.** `fetch`, `Embed` and `Lottie` reach only the `https` hosts in the app's `hosts`.
- **Signing and pinning.** Apps are signed with ed25519. Devices pin the publisher per app and refuse an update signed by someone else or changed after signing.
- **Private sync.** AES-GCM with a key derived from your sync code (Argon2id), or from per-device keys if you turn them on. Relays see ciphertext, a random id and a revision number. Secrets and connected accounts travel sealed, to your own devices only.

Report a problem through [SECURITY.md](SECURITY.md). What is protected, and what is not: the [threat model](docs/THREAT-MODEL.md) and [known limits](docs/guide/known-limits.md).

## Docs, by layer

| You are... | Start | Quick start |
| --- | --- | --- |
| **Using Utopia** | [docs/user](docs/user/index.md) | Open the [web app](https://apps.thetechcruise.com/), then use the Ask bar |
| **Making apps** | [docs/developer](docs/developer/index.md) | `npm run dev my-app.utopia.json` ([first app](docs/guide/first-app.md)) |
| **Changing Utopia** | [docs/contributor](docs/contributor/index.md) | `npm install && npm run web`, then `npm run check` |
| **Releasing it** | [docs/maintainer](docs/maintainer/index.md) | [Release](docs/maintainer/release.md), [devices](docs/maintainer/devices.md) |

Also: [decisions](docs/decisions/index.md) (why it is built this way), [architecture](docs/contributor/architecture.md), and the whole map in [docs/index.md](docs/index.md). Agent guides start at [docs/skills/user.md](docs/skills/user.md).

## Roadmap

Single source: [docs/roadmap.json](docs/roadmap.json), written here by `npx tsx scripts/roadmap.mts`.

<!-- roadmap:start -->
- A frozen, versioned app format with a published JSON Schema: *in progress*. Apps keep working across versions; each format change ships with a migration test.
- Devices working together: hand-off, second screens, mixed groups: *in progress*. The shared shapes are written as contracts; the shell does not use them yet.
- Signed and notarized Mac and iOS builds: *in progress*. Build scripts exist; signing needs the owner's Apple accounts.
- Handing a shared app to another owner: *planned*. Today the person who shares an app stays its owner.
- OS home-screen widgets and Live Activities: *planned*. Today's widgets live on Utopia's own home; the watch has a tile and a complication.
- A bundled on-device model for chat: *planned*. Today: the AI you bring, or the browser's own model where it has one.
<!-- roadmap:end -->

## Contributing

New apps are the best contribution. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [contributor guide](docs/contributor/index.md). How the project is run: [governance](GOVERNANCE.md), [code of conduct](CODE_OF_CONDUCT.md), [support](SUPPORT.md).

## License

[PolyForm Noncommercial 1.0.0](LICENSE): free to use, change and share for noncommercial purposes. **Only the author may use or license Utopia commercially**, including inside a business. See [COMMERCIAL.md](COMMERCIAL.md).
