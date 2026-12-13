# Utopia

**Ask or tell your apps what to do.** Type "add oat milk to my shopping list", "what did I eat today?" or "install a habit tracker" on Home, and Utopia does it across your apps: every change can be undone, and removals ask first. It uses the AI you bring (Claude, Gemini, OpenAI, OpenRouter, or your own server such as Ollama), straight from your device, with no Utopia server in between.

**Apps you describe instead of code.** Every Utopia app is one JSON file. It runs on iPhone, Android, the Mac and the web. The app works offline once it has opened, and anyone can open one you share as a file or link. There's no code inside, only a UI description, data and actions, so a shared app can't do more than its consent screen says.

1,000+ apps ship in this repo, plus **1,115 built-in tools** (PDF, images, audio, archives, data formats, crypto, dev and design), each one its own app; a tool family downloads the first time you use one (one online first use), then works offline. Make your own by describing it ("a tip splitter for trips with friends"), or write the JSON yourself.

**Get it:** [Android APK and Mac app](../../releases/latest) · [Web app](https://apps.thetechcruise.com/) (install it: Add to Home Screen; the app then works offline) · [Demo video (1 min)](docs/demo/utopia-demo.mp4)

<p align="center"><img src="docs/demo/utopia-demo-poster.png" width="720" alt="Home with the Ask bar, a chat that adds oat milk to the shopping list, and the list in the Food app" /></p>

<p align="center">
  <img src="docs/guide/img/home.png" width="240" alt="Home: apps, widgets and the Ask bar above the dock" />
  <img src="docs/guide/img/chat.png" width="240" alt="Ask Utopia: ask, add, change, install or open anything" />
</p>
<p align="center">
  <img src="docs/img/showcase.png" width="240" alt="Showcase: gradient header, countdown, rings, donut chart" />
  <img src="docs/img/clone.png" width="240" alt="An expense app: stats, bar chart, category chips, badges" />
</p>
<p align="center">
  <img src="docs/img/consent.png" width="240" alt="Consent screen: permissions and the signing publisher" />
  <img src="docs/img/showcase-2.png" width="240" alt="Showcase: charts and calendar" />
  <img src="docs/img/habits.png" width="240" alt="Habits starter app" />
</p>

## What you get

Full guide: **[Help](https://apps.thetechcruise.com/docs)** in the web app (Settings → Help), or [docs/guide](docs/guide/index.md) here. Each feature has a page that says what works on which device.

- **Chat runs everything**: the Ask bar on Home (or the search box: press Enter when no app matches) hands your words to an agent that can read, add, change and remove items in any app you allowed, run app actions, find, install, create and open apps. Each change shows an Undo; anything that deletes waits for your Allow. [Making apps](docs/guide/making-apps.md).
- **One file runs everywhere**: an [A2UI v1.0](https://github.com/a2ui-project/a2ui) surface plus a small `utopia` block, native on iOS and Android, and in the browser.
- **A real component kit**: charts, calendars, maps, video, QR, markdown and 20k icons. [Components](docs/reference/components.md).
- **Phone features behind consent**: camera, location, reminders, contacts, calendar, biometrics, health, NFC and more, each behind a permission you approve. [Native ops](docs/reference/native.md).
- **Your data, your storage**: on the device, on all your devices (end-to-end encrypted, with your connected accounts and keys; free public Nostr relays or your own), or a folder, Google Drive or Drime. [Storage](docs/guide/storage.md).
- **Apps that work together**: shared data with consent, [workflows](docs/guide/workflows.md) on items, time, battery, network, place and outside services, [connectors](docs/guide/connectors.md) (any MCP servers: your own, Composio, Pipedream, Nango), [action links and NFC](docs/guide/action-links.md), [Siri, Assistant and Gemini](docs/guide/voice.md), [MCP](docs/guide/mcp.md).
- **Sharing and signing**: send a file, link or QR; live shared data with roles; ed25519-signed apps pinned to their publisher. [Sharing](docs/guide/sharing.md), [publisher keys](docs/guide/publisher-keys.md).
- **Make it yours**: three home screens, widgets, folders, themes, accessibility, one app only. [Home](docs/guide/home.md), [themes](docs/guide/themes-accessibility.md).
- **1,115 tools that work offline after first use**: PDFs, images, audio, archives, data formats, crypto, on proven open-source libraries (CyberChef, @cantoo/pdf-lib, pdf.js, ZXing, fflate and more; all permissively licensed, except OpenPGP.js, which is LGPL and ships as a separate file loaded on first use: [third-party notices](docs/tools/THIRD-PARTY.md)), run on your device with no server. [Coverage](docs/tools/COVERAGE.md).
- **Bring-your-own AI**: Claude, Gemini, OpenAI, OpenRouter or any OpenAI-style server (LiteLLM, Ollama), or the browser's on-device model. [Making apps](docs/guide/making-apps.md).

## The docs, layered like an onion

Start at your layer. Each one has a landing page that says who it is for, what you can do, and what sits above and below it.

| Layer | You are... | Start | Quick start |
| --- | --- | --- | --- |
| **[User](docs/user/index.md)** | Using Utopia | [docs/user](docs/user/index.md) | Open the [web app](https://apps.thetechcruise.com/) or install the APK or Mac app, then use the Ask bar on Home |
| **[Developer](docs/developer/index.md)** | Making apps | [docs/developer](docs/developer/index.md) | `npm install`, then `npm run dev my-app.utopia.json` ([your first app](docs/guide/first-app.md)) |
| **[Contributor](docs/contributor/index.md)** | Changing Utopia | [docs/contributor](docs/contributor/index.md) | `npm install && npm run web`, then `npm run check` |
| **[Maintainer](docs/maintainer/index.md)** | Releasing and securing it | [docs/maintainer](docs/maintainer/index.md) | [Release gate](docs/maintainer/release.md) and [device matrix](docs/maintainer/devices.md) |

Plus [**decisions**](docs/decisions/index.md): short records of why it is built this way (A2UI, JSON apps not code, no server, CRDT sync over Nostr, end-to-end encryption, and more). The whole map is [docs/index.md](docs/index.md).

AI is on every layer: Ask Utopia for users, app generation and MCP for developers, agent guidance for contributors, scripted gates for maintainers. Agent guides, one per layer, start at [docs/skills/user.md](docs/skills/user.md).

## Quick start

```bash
npm install
npm run web          # dev server in the browser
npm run ios          # or: npm run android (native build)
npm run check        # typecheck + every test, every app parsed and rendered
npm run check-app -- apps/water.utopia.json   # check one app file
```

All scripts: [scripts](docs/contributor/scripts.md). Using it in a browser: [what won't work on the web](docs/user/web-app.md), [browser support](docs/user/browsers.md).

## An app, end to end

```json
{
  "spec": "2",
  "name": "Water",
  "description": "Glasses of water today.",
  "utopia": {
    "id": "water",
    "icon": "💧",
    "color": "#4fc3f7",
    "actions": {
      "drink": [
        {"op": "increment", "path": "/glasses", "by": 1},
        {"op": "native", "name": "haptic"}
      ]
    }
  },
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "home",
        "catalogId": "https://utopia.dev/catalog/v1",
        "dataModel": {"glasses": 0},
        "components": [
          {"id": "root", "component": "Column", "children": ["title", "ring", "add"]},
          {"id": "title", "component": "Text", "text": "# 💧 Water"},
          {
            "id": "ring",
            "component": "Ring",
            "value": {"@path": "/glasses"},
            "max": 8,
            "label": "of 8 glasses"
          },
          {
            "id": "add",
            "component": "Button",
            "child": "add_t",
            "action": {"event": {"name": "drink"}}
          },
          {"id": "add_t", "component": "Text", "text": "Drink one"}
        ]
      }
    }
  ]
}
```

Save it as `water.utopia.json` and open it in Utopia. That's the whole app. Data lives in the app's data model and stays on the device. Actions are a small fixed set of operations: `set`, `add`, `remove`, `patch`, `toggle`, `inc`, `reset`, `go`, `back`, `if`, `each`, `toast`, `ask` and `native`. Expressions call a fixed list of pure functions, such as `count`, `sum`, `filter`, `daily`, `formatDate` and `formatCurrency`. Dates are local time: `nextDate(date, every, from?)` steps a date by `day`, `week`, `month`, `year`, `"2 weeks"` or a weekday list (31 Jan + 1 month is the end of Feb), `startOf(date, "week"|"month"|"year")` (weeks start Monday), `weekday(date)`, and `formatDate(value, "short"|"long"|"time")` as well as patterns.

Save it as `water.utopia.json` and open it in Utopia. That is the whole app: data in its data model, actions from a small fixed set of operations. Every field, limit, component, op and generator hook is in the [developer guide](docs/developer/index.md) and the [app file guide](docs/developer/app-file-guide.md).

Forever: the promise that your apps and data stay usable, understandable and recoverable, even if a provider disappears, an update fails or the maintainer leaves. [The charter](docs/forever-utopia.md).

## Principles

- **No data loss, ever.** Every version is kept until a person, or an AI they approve, resolves it. Conflicts are shown as a friendly diff. Security is never traded for speed, size or convenience ([ADR 0022](docs/decisions/0022-no-data-loss.md)).
- **The relay is never trusted.** Any sync or storage design must weigh encryption, authorisation, revocation and recovery together ([ADR 0020](docs/decisions/0020-relay-never-trusted.md)).
- **Apps stay data-only.** New capabilities come only through typed, permission-checked interfaces, never generated or executable code ([ADR 0021](docs/decisions/0021-apps-stay-data-only.md)).

## Architecture

```mermaid
flowchart LR
  P[".utopia.json<br/>A2UI messages + utopia block"] --> V[parse + check]
  V --> R[AppRuntime<br/>actions, computed, data]
  R --> S[A2UI processor] --> UI[Renderer<br/>catalog + kit]
  R -- "native(kind)" --> G{gate:<br/>permission + hosts}
  G --> D[device ops<br/>Expo, Mac Swift]
  R <--> L[(local storage)]
  L <--> Y[E2E sync<br/>Nostr, relay, folder, Drive]
  L -- "on save" --> W[workflows]
```

Full diagram, layers and folders: [architecture](docs/contributor/architecture.md), [packages and folders](docs/contributor/packages.md), [what Utopia owns vs uses](docs/contributor/ownership.md).

## Security model

- **No code in apps.** An app is data: A2UI components, a fixed set of actions and pure functions. Nothing in it is evaluated as JavaScript.
- **Consent first.** The consent screen lists every permission an app declares, the data it reads from other apps and the hosts it loads content from. Native calls outside what the app declared are refused at run time.
- **Declared hosts.** `fetch`, `Embed` and `Lottie` reach only `https` hosts listed in the app's `hosts`.
- **Signing and pinning.** `npm run publish:apps` signs each app with ed25519 using a local key that is never committed. Devices pin the publisher per app: an update signed by someone else, or changed after signing, is refused.
- **Private sync.** Sync is end-to-end encrypted with a key derived from your sync code, made on first start. Relays (free public Nostr relays by default, or your own) see a random id, a revision number and ciphertext. Your secrets and connected accounts travel sealed the same way, to your own devices only.
- **Regex safety.** Validation regexes are length-capped, and backreferences, lookbehinds and nested unbounded quantifiers are rejected.

See [SECURITY.md](SECURITY.md) to report a problem, with the [disclosure timeline](SECURITY.md#disclosure-timeline). What is not protected, and what is not yet built: [known limits](docs/guide/known-limits.md).

## Releasing and store builds

One tested release after every device passes: [release process](docs/maintainer/release.md), [device matrix](docs/maintainer/devices.md), [store builds](docs/maintainer/store-builds.md), [CI workflows](docs/maintainer/ci.md). Google Drive and your own OAuth client: [setup](docs/developer/google-drive-setup.md).

## Roadmap

Single source: [docs/roadmap.json](docs/roadmap.json), written here by `npx tsx scripts/roadmap.mts`.

<!-- roadmap:start -->
- Shared spaces for families and small groups: *planned*. Today sync is per person.
- Approve-before-apply AI edits to installed apps: *planned*
- OS home-screen widgets, background tasks, Bluetooth, Apple Health on iOS: *planned*. Today's widgets live on Utopia's own home.
- Signed and notarized Mac and iOS builds: *in progress*. Build scripts exist; signing needs the owner's Apple accounts.
- An on-device model for chat: *planned*. Today: the AI you bring.
<!-- roadmap:end -->

## Contributing

New apps are the best contribution. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [contributor guide](docs/contributor/index.md). How the project is run: [governance](GOVERNANCE.md), [code of conduct](CODE_OF_CONDUCT.md), [support](SUPPORT.md).

## License

[Utopia Sustainable Use License](LICENSE) (fair-code, like n8n): free to use, change and share for personal, non-commercial and internal business use. Anyone who shares or hosts a version must publish its full source under the same terms. Only the author may sell it or offer it as a paid service; ask through [GitHub](https://github.com/vaddisrinivas) for a commercial license.
