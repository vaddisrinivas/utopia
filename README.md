# Utopia

**Ask or tell your apps what to do.** Type "add oat milk to my shopping list", "what did I eat today?" or "install a habit tracker" on Home, and Utopia does it across your apps: every change can be undone, and removals ask first. It uses the AI you bring (Claude, Gemini, OpenAI, OpenRouter, or your own server such as Ollama), straight from your device, with no Utopia server in between.

**Apps you describe instead of code.** Every Utopia app is one JSON file. It runs on iPhone, Android, the Mac and the web, works offline, and anyone can open one you share as a file or link. There's no code inside, only a UI description, data and actions, so a shared app can't do more than its consent screen says.

1,000+ apps ship in this repo, plus **1,115 built-in offline tools** (PDF, images, audio, archives, data formats, crypto, dev and design), each one its own app. Make your own by describing it ("a tip splitter for trips with friends"), or write the JSON yourself.

**Get it:** [Android APK and Mac app](../../releases/latest) · [Web app](https://apps.thetechcruise.com/) (install it: Add to Home Screen, works offline) · [Demo video (1 min)](docs/demo/utopia-demo.mp4)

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
- **1,115 offline tools**: PDFs, images, audio, archives, data formats, crypto, on proven open-source libraries (CyberChef, @cantoo/pdf-lib, pdf.js, ZXing, fflate and more; all permissively licensed, except OpenPGP.js, which is LGPL and ships as a separate file loaded on first use: [third-party notices](docs/tools/THIRD-PARTY.md)), run on your device with no server. [Coverage](docs/tools/COVERAGE.md).
- **Bring-your-own AI**: Claude, Gemini, OpenAI, OpenRouter or any OpenAI-style server (LiteLLM, Ollama), or the browser's on-device model. [Making apps](docs/guide/making-apps.md).

## Quickstart

```bash
npm install
npm run web          # dev server in the browser
npm run ios          # or: npm run android (native build)
npm test             # unit tests + every app parsed and rendered
npm run check        # typecheck + tests
```

| Script | What it does |
| --- | --- |
| `npm run web` / `ios` / `android` | Run the app (Expo) |
| `npm test` | Vitest: protocol, runtime, renderer, sync, signing, and **every app in `apps/`** parsed and rendered |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run e2e` | Playwright end-to-end tests against a running web build (`scripts/os-check.mts`, `scripts/device-check.mts`). Expects the app on :8094 and the relay on :8787 |
| `npm run catalog` | Signs every app into `public/catalog/` (index + files) for the web build |
| `npm run build:web` | `catalog` + `expo export -p web` → `dist/`. The web build loads apps on demand; phones bundle them all and work offline |
| `npm run forge` | Compiles app specs (`specs/*.jsonl`) into apps |
| `npm run make` | Makes apps from descriptions with an AI model (needs a key in your environment) |
| `npm run publish:apps` | Signs and writes every app to an apps repo folder (index.json + README) |
| `npm run check-app -- <file or dir>` | Prints `check()` errors and `lint()`/schema warnings for app files (`@utopia/spec`, `utopia-check`; schema: `packages/spec/utopia-v1.schema.json`) |
| `npx tsx scripts/relay.mts 8787` | The sync relay: stores sealed (encrypted) sync content, nothing else |
| `scripts/mac.sh` | Builds the Mac app (`desktop/mac/main.swift`, a native window around the web build) → `dist-mac/Utopia.dmg` |
| `scripts/vmac.sh` | Runs a check copy of the Mac app on a virtual display (`scripts/vdisplay.swift`) for cua-driver to drive by pid, so checks never open a window on your own screen or take focus |

## An app, end to end

```json
{
  "name": "Water",
  "description": "Glasses of water today.",
  "utopia": {
    "v": 1, "id": "water", "icon": "💧", "color": "#4fc3f7",
    "actions": { "drink": [{ "inc": "/glasses", "by": 1 }, { "native": "haptic" }] }
  },
  "messages": [{
    "version": "1.0",
    "createSurface": {
      "surfaceId": "home", "catalogId": "https://utopia.dev/catalog/v1",
      "dataModel": { "glasses": 0 },
      "components": [
        { "id": "root", "component": "Column", "children": ["title", "ring", "add"] },
        { "id": "title", "component": "Text", "text": "# 💧 Water" },
        { "id": "ring", "component": "Ring", "value": { "@path": "/glasses" }, "max": 8, "label": "of 8 glasses" },
        { "id": "add", "component": "Button", "child": "add_t", "action": { "event": { "name": "drink" } } },
        { "id": "add_t", "component": "Text", "text": "Drink one" }
      ]
    }
  }]
}
```

Save it as `water.utopia.json` and open it in Utopia. That's the whole app. Data lives in the app's data model and stays on the device. Actions are a small fixed set of operations: `set`, `add`, `remove`, `patch`, `toggle`, `inc`, `reset`, `go`, `back`, `if`, `each`, `toast`, `ask` and `native`. Expressions call a fixed list of pure functions, such as `count`, `sum`, `filter`, `daily`, `formatDate` and `formatCurrency`. Dates are local time: `nextDate(date, every, from?)` steps a date by `day`, `week`, `month`, `year`, `"2 weeks"` or a weekday list (31 Jan + 1 month is the end of Feb), `startOf(date, "week"|"month"|"year")` (weeks start Monday), `weekday(date)`, and `formatDate(value, "short"|"long"|"time")` as well as patterns.

Utopia refuses a file over 512 KB, with over 200 KB of starting data, over 200 actions or ops nested over 8 deep (`KEYS` and `LIMITS` in `src/utopia/package.ts`), or with a data path whose first key is in neither the starting data nor `computed` (a list op must meet a list or nothing yet), or with computed values that read each other in a loop. It warns about likely mistakes, such as an action no button triggers, a key or category it doesn't know (with the nearest one) or a starting item that doesn't fit its list's shape (`lint()`): a newer app file still opens on an older Utopia.

An optional `lists` block names each top-level list's fields and their types (`text`, `longtext`, `number`, `choice`, `bool`, `date`, `image`, `url`), for example `"lists": { "expenses": { "name": "text", "amount": "number", "date": "date" } }`; a list without one is read from its first starting item (`shapeOf()`).

An optional `accepts` block says which field of a list takes a thing shared from another app or sent by a workflow, by role (`text`, `url`, `file`, `date`), for example `"accepts": { "links": { "text": "title", "url": "url" } }`. The share screen offers those lists first; a list without one gets fields guessed from their names. `lint()` warns about a list or field that isn't there, with the nearest name.

An optional `types` block names a shared data type for a list (`task`, `event`, `contact`, `note`, `place`), for example `"types": { "items": "task" }`. The type is DATA — a registry of common field maps in `packages/types/*.json`, loaded by `src/utopia/types.ts` — so a Task-producing app and a Task-consuming app interoperate without a private agreement: `shapeOf()` fills the list's shape from the type (with any `lists` fields over it) and `acceptsOf()` inherits its share-sheet roles (a typed list needs its own `accepts` only to override them). A shared list of a type is discoverable by type (`sharedOfType()`); an unknown type is a `lint()` warning, so a newer app still opens.

`lint()` also warns about a button that shows only an icon with no `@accessibility` label, and an `Image` with no `description` (an empty one marks it decorative). An optional whole number `needs` names the least format level an app wants (`LEVEL` in `package.ts`, 1 today, raised only when the format gains something older Utopias can't run); an older Utopia refuses a higher one with "This app needs a newer Utopia". A bad `needs` is only a warning.

An update that reshapes saved data raises an optional whole number `dataVersion` and adds `migrations`, version → data ops (`set`, `add`, `remove`, `patch`, `toggle`, `inc`, `move`, `reset`, `if`, `each`) that turn the version before's data into it, for example `"dataVersion": 2, "migrations": { "2": [{ "each": { "@path": "/items" }, "do": [{ "set": "/items/${/$event/index}/name", "to": { "@path": "/$event/item/title" } }, { "remove": "/items/${/$event/index}/title" }] }] }`. Saved data keeps its version under `$version` (none is 0), so it travels with sync and backups: on open, each migration above it up to `dataVersion` runs once, in order, before new defaults fill in, and History keeps the data as it was first. It's all or nothing: a failure leaves the data as it was, logs why and opens the app on it. A fresh install starts at `dataVersion` and runs none. `lint()` warns about a version that isn't a whole number or is above `dataVersion`, and ops that don't parse.

An optional `schedule` runs actions on their own: `"schedule": [{ "run": "resetDay", "every": "day", "at": "00:00" }]`, with `every` one of `hour` (at the minute of `at`), `day` (the default), `week` (Mondays unless `days` says) or `month` (the 1st), `at` a local time (default `00:00`) and `days` weekdays like `["mon","thu"]`. Install, the app page in Discover and Your data list each entry in words ("Runs Reset day every day at 00:00"). While Utopia is open it checks at start, on each return to the foreground and every minute, and runs each entry due since it last ran once, never a backlog after days away; an entry it sees for the first time only starts counting. While Utopia is closed nothing runs, the same on every platform. A run goes through the headless runner (`packages/runner/headless.ts`): the app's own saved data, the gates its screen has, all or nothing (a failure saves nothing). Runs are listed with workflow runs in Your data, and failures go to the inbox. `check()` refuses a `run` that isn't one of the app's actions or whose ops use a native that needs the person at the screen (pickers, `scan`, `dictate`, `record`, `unlock`, `share`, `clipboard` and the others in `SCREEN`); `lint()` warns about an `every`, `at` or `days` it can't read, which never runs.

An optional `category` files the app in Discover: `Home`, `Food`, `Money`, `Health`, `Fitness`, `Work`, `Study`, `Travel`, `Family`, `Hobbies`, `Social`, `Fun` or `Tools`. One this Utopia doesn't know yet reads as Other (`categoryOf()`).

A pack gets several apps at once: `packs/<id>.pack.json` is `{ "name", "icon", "description", "apps": [app ids], "folder": "Meetings", "rules": [Workflows rules] }` (`rules` optional, each a Workflows rule: `{ "id", "name", "when", "on": "app/list", "then": "app/list" | "notify" | "speak", "item", "text", "set", "run" }` and the trigger keys above). Get pack installs each app as one Get would, files them in that folder (yours of that name if you have one) and adds the rules to Workflows switched off; each app still asks for what it needs when first opened. `parsePack()` (`src/utopia/pack.ts`) names every problem in plain words and warns about keys it doesn't know; `publish.mts` writes the checked packs to `packs.json` beside `index.json`, skipping apps the catalog lacks.

## Components and phone features

Generated from the code, so they match this build: [components and functions](docs/reference/components.md), [native ops and permissions](docs/reference/native.md), [actions and the action registry](docs/reference/actions.md), [the app file](docs/reference/app-file.md). Component packs (custom building blocks kept as data): `docs/design/component-packs.md`. Action links, Shortcuts, Tasker and NFC tags: [the guide](docs/guide/action-links.md). Regenerate with `npm run docs` (part of `npm run catalog`).

## Using the web app (PWA): what won't work

Utopia in a browser, installed to the home screen or not, runs the same apps and keeps the same data. A browser can't reach some of the phone's features. Full table: [What works where](docs/guide/devices.md#what-works-where).

| Doesn't work on the web | Use instead |
| --- | --- |
| Anything while Utopia is closed: reminders, schedules, workflows and sync wait until you open it | The phone apps (Android about every 15 min, iPhone when the system allows) |
| Step counter, compass, health data (Apple Health, Health Connect) | The phone apps |
| Face ID or fingerprint, except through a passkey (opt-in) | The phone apps |
| NFC (only Chrome on Android), contacts (only where the browser allows) | The phone apps |
| Home-screen widgets: only the widgets inside Utopia | The phone apps |
| Drime: it lets browsers in only from its own site | The phone apps, or a folder, Google Drive, WebDAV |
| Folder sync in Safari and Firefox: picking a folder needs Chrome or Edge | Chrome or Edge, Google Drive, WebDAV, or "All your devices" |
| Sharing into Utopia from other apps in Safari | Install from Chrome or Edge, or the phone apps |
| Most MCP servers: they don't accept calls from a web page | Turn on **Send through my relay** (your relay then sees the calls), or the phone apps |
| Keeping your data if you never install it: Safari may clear a site's storage after weeks away | Install it (Add to Home Screen), or use any sync or backup |

It works the same on the web: apps, data, AI, Sign in with Google, your devices' sync, backups to Google Drive, OneDrive and Dropbox, QR scanning, printing and sharing out. Sign in with Google needs your Google web client to list the address you open Utopia at (see [Storage](docs/guide/storage.md#your-google-account)).

## Google Drive

On the web, Settings → Your folder → **Connect Google Drive** keeps your library in a `Utopia` folder in Drive, through Drive's own API (`src/utopia/drive.ts`). It asks only for `drive.file`: Utopia sees the files it made, nothing else in your Drive (so files you add to that folder on drive.google.com stay invisible to it). The access token lives in memory for an hour; a sync renews it, and after a reload the Sync button may show Google's window again. Phones sign in through the system browser (`expo-auth-session`, `src/utopia/googleNative.ts`): that needs a native rebuild. The same sign-in powers Settings → Storage → **Your Google account**: the end-to-end encrypted sync as one hidden file in Drive's app folder (`drive.appdata`), with an opt-in passkey (WebAuthn PRF) so a new device needs no code ([Storage](docs/guide/storage.md#your-google-account)).

Scope tiers: `drive.file` and `drive.appdata` are non-sensitive (no review); sensitive ones such as Calendar need Google's free verification (Utopia asks for none today); restricted scopes need a paid yearly security assessment, so Utopia never asks for them: use your own client JSON (Settings → Connections) for those.

The button stays off until the app has a Google OAuth client id. Ids are public; there is no client secret anywhere. To make them (free):

1. [console.cloud.google.com](https://console.cloud.google.com/) → project picker → **New project** (e.g. `Utopia`) → **Create**, then select it.
2. **APIs & Services → Library** → search **Google Drive API** → **Enable**.
3. **Google Auth Platform → Branding** → **Get started**: app name `Utopia`, your support email → **Audience: External** → contact email → agree → **Create**.
4. **Google Auth Platform → Data Access → Add or remove scopes** → tick `.../auth/drive.file` and `.../auth/drive.appdata` → **Update** → **Save**. Both are non-sensitive: no verification review.
5. **Google Auth Platform → Audience**: while the app is in **Testing**, add your Google account under **Test users** (only listed accounts can sign in). **Publish app** to let anyone sign in.
6. **Google Auth Platform → Clients → Create client**:
   - **Web application**, name `Utopia web`. **Authorized JavaScript origins**: `https://apps.thetechcruise.com`, plus `http://localhost` and `http://localhost:8081` for `npm run web`. No redirect URIs (the popup flow doesn't use them). **Create**, copy the **Client ID**. Ignore the client secret it shows: don't copy it anywhere.
   - **iOS**, bundle ID `dev.utopia.app`: phones sign in with it and come back on `dev.utopia.app:/oauth`. **Android**, package `dev.utopia.app` with the SHA-1 of the signing key (`keytool -list -v -keystore <your keystore>`), then **Advanced settings → Enable custom URI scheme**; or use the iOS client on Android too. Same project, so every device sees the same files.
7. Put the ids in `app.json` → `expo.extra.googleClientId` (`web`, `ios`, `android`) and rebuild. Metro caches the old app.json in the bundle, so clear it once: `npx expo export -p web --clear`, then `npm run build:web`.

The web build's content policy (`scripts/pwa.mjs`) lets in exactly one outside script, `https://accounts.google.com/gsi/client`, loaded only when someone connects Drive.

## Security model

- **No code in apps.** An app is data: A2UI components, a fixed set of actions and pure functions. Nothing in it is evaluated as JavaScript.
- **Consent first.** The consent screen lists every permission an app declares, the data it reads from other apps and the hosts it loads content from. Native calls outside what the app declared are refused at run time.
- **Declared hosts.** `fetch`, `Embed` and `Lottie` reach only `https` hosts listed in the app's `hosts`.
- **Signing and pinning.** `npm run publish:apps` signs each app with ed25519 using a local key that is never committed. Devices pin the publisher per app: an update signed by someone else, or changed after signing, is refused.
- **Private sync.** Sync is end-to-end encrypted with a key derived from your sync code, made on first start. Relays (free public Nostr relays by default, or your own) see a random id, a revision number and ciphertext. Your secrets and connected accounts travel sealed the same way, to your own devices only.
- **Regex safety.** Validation regexes are length-capped, and backreferences, lookbehinds and nested unbounded quantifiers are rejected.

See [SECURITY.md](SECURITY.md) to report a problem.

## Store-ready builds

Release builds are made on your own machine: no EAS, and nothing here uploads to a store. Every signing value is empty by default; unset, each script still builds (debug-signed, unsigned or ad-hoc) so you can check it. The owner's steps, privacy answers and store listing are in [docs/STORE-CHECKLIST.md](docs/STORE-CHECKLIST.md).

| Script | Output | Signs when you set |
| --- | --- | --- |
| `scripts/release-android.sh` | `dist-native/android/Utopia.aab` + `.apk` | `ANDROID_KEYSTORE` (path to your upload keystore, outside the repo), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (defaults to the keystore's) |
| `scripts/release-ios.sh` | `dist-native/ios/Utopia.xcarchive` + `Utopia.ipa` | `APPLE_TEAM_ID` (a paid Developer Program team Xcode is signed in to); `IOS_EXPORT` = `app-store-connect` (default), `release-testing` or `debugging` |
| `scripts/mac.sh` | `dist-mac/Utopia.dmg` | `MAC_SIGN_IDENTITY` ("Developer ID Application: … (TEAMID)", hardened runtime, `desktop/mac/Utopia.entitlements`); with `MAC_NOTARY_PROFILE` (from `xcrun notarytool store-credentials`) also notarised and stapled |

Exactly what the owner must supply: a Google Play developer account and an upload keystore with its alias and passwords; an Apple Developer Program team id with Xcode signed in to it; a Developer ID Application certificate and a notarytool keychain profile; a privacy policy URL; and the choice of bundle ids (`dev.utopia.app`, `dev.utopia.mac`) before the first upload. Raise `ios.buildNumber` and `android.versionCode` in `app.json` before each upload.

## Releasing

1. Raise `version` in `package.json` and `app.json`, and `ios.buildNumber` and `android.versionCode`.
2. On a Mac, run the device checks (they stay off your screen):
   `scripts/devices/android.sh --profile modern --build`, `scripts/devices/android.sh --profile lowmem`, `scripts/devices/ios.sh --device "iPhone 17 Pro Max" --build`, `scripts/devices/ios.sh --device "iPad Pro 13-inch (M5)"`, and `sh scripts/vmac.sh start && npx tsx scripts/devices/mac.mts --build`.
3. When all pass, push a `v*` tag. `release.yml` checks again, runs web and Windows browsers, then publishes the web app, APK, AAB and DMG. The emulators also run nightly on GitHub (`devices.yml`).

## Write your own generator

Any program can write Utopia apps: it only has to emit the JSON above. Two things keep it honest:

- `packages/spec/utopia-v1.schema.json` is a JSON Schema (draft 2020-12) for the file and its `utopia` block: every key, op, native, permission, category and connector shape, as strict as the catalog gate. Feed it to your language's validator, or to a model's structured output.
- `npm run check-app -- <file.utopia.json|dir>…` runs Utopia's own `check()` (errors: install refuses the file) and `lint()` (warnings: it installs, the catalog refuses it) and exits 1 on any error. The schema can't see everything `check()` does: component references, data paths that aren't in the starting data, computed loops, size limits and nesting depth, so run both.

`test/schema.test.ts` runs the schema and `check()` over every app in `apps/` and compares the schema's lists with the code's, so the two move together. A newer Utopia may add keys; a file that needs one says so with `needs`.

## Build your own app

A small dev kit (`scripts/`, nothing to install beyond this repo's deps) gives you the loop a generator or a person editing by hand both want:

- `npm run dev <file.utopia.json>` watches the file and, on every save, runs `check()` + `lint()` and then the file's own examples and tests against the real headless runtime (`src/utopia/runtime.ts`), printing errors, warnings and each case's result. Leave it running beside your editor.
- `npm run test:app <file.utopia.json>…` does the same once and exits non-zero on any check error or failing case, for CI. It loads the file exactly as the device does (`parsePackage` → `check()` → `lint()`).
- `npm run format:app [file]` prints the format stamp: `utopia-v1`, the format `level` this Utopia speaks (an app installs when its `needs` ≤ that level), and the file's own `needs` and `dataVersion`. `npm run format:app -- --migrate` explains how to move saved data across a format change (migrations live in the app file and run on the device; see `dataVersion`/`migrations` above).

A file may declare two optional top-level keys (siblings of `utopia`, not inside it, so they are never a lint warning, and install ignores them):

```json
{
  "examples": [
    { "name": "empty" },
    { "name": "part-way", "data": { "glasses": 5 } }
  ],
  "tests": [
    { "name": "drink adds one", "run": ["drink"], "expect": { "/glasses": 1 } },
    { "name": "from a step event", "run": [{ "action": "setGoal", "event": { "n": 10 } }], "expect": { "/goal": 10 } }
  ]
}
```

An `examples` entry opens the app on its `data` (or empty) and passes if nothing fails. A `tests` entry opens on its `data`, runs each `run` step — an action name, or `{ "action", "event" }` where `event` is the `/$event` the action reads — then checks every `expect`: a JSON pointer that must deep-equal the given value. Tests use the data and navigation ops (`set`, `inc`, `go`…); an op that needs the device or AI (`ask`, `native`) has no host here and is reported as a failure.

## Architecture

```mermaid
flowchart LR
  subgraph App file
    P[".utopia.json<br/>A2UI messages + utopia block"]
  end
  P --> V[parse + validate<br/>src/utopia/package.ts]
  V --> R[AppRuntime<br/>actions · computed · data]
  R --> S[A2UI processor<br/>src/a2ui]
  S --> UI[Renderer<br/>basic catalog + kit]
  R -- "native(kind)" --> G{gate:<br/>permission + hosts}
  G --> D[device.ts<br/>Expo modules]
  R <--> L[(local storage)]
  L <--> Y[E2E sync<br/>relay]
  L <--> F[folder sync<br/>Drive · OneDrive · WebDAV]
  L -- "on save" --> W[workflows<br/>flows.ts]
  Src[App sources<br/>index.json] --> Disc[Discover] --> V
```

| Path | What |
| --- | --- |
| `src/a2ui/` | A2UI v1.0 protocol core with no React: types, message processor, JSON Pointer, expressions, basic functions |
| `src/renderer/` | The A2UI surface, the basic catalog, the kit (`kit.tsx`) and theme |
| `src/utopia/` | Package format and validation, runtime, device bridge (`device.ts`), signing, CRDT sync (`crdt.ts`, `sync.ts`), folder sync (`folder.ts`, `store*.ts`), workflows (`flows.ts`), QR (`qr.ts`), AI client, catalog |
| `packages/tools/` | The built-in tools, optional, as glue over open-source libraries (phones run them in a hidden web view, off the UI thread): `register.ts` plugs them in through `src/utopia/toolhost.ts` (one import in `src/app/_layout.tsx`); `kit.ts` (the `Tool` shape), one file per group, `app.ts` (a tool → an app), `run.ts` (files in and out) |
| `src/utopia/agent.ts` | The chat agent: Vercel AI SDK's `ToolLoopAgent` on the same tools the MCP server offers (`packages/runner/mcp.ts`), plus search, list edits with undo, install, create and open; deletes need approval |
| `src/app/` | Shell screens (expo-router): home (three layouts, each with the Ask bar or box), app, create, chat, settings, open, scan, share, discover, inbox, data |
| `desktop/mac/` | The Mac app: `main.swift` serves the web build from inside the app (or the hosted build kept in a cache folder, `site.swift`: swapped in whole, offline falls back to the built-in copy), has the menu bar, and takes `utopia://open` links and app files; `bridge.swift` + `shim.js` give its own pages native ops (`window.utopiaMac`, `packages/native/mac.ts`: reminders through the system, print, camera and microphone for its own pages), checked by `check.swift` |
| `apps/` | Every app, one `.utopia.json` each |
| `specs/` | App specs that `npm run forge` compiles into apps |
| `scripts/` | Forge, publish, relay, e2e checks |
| `spec/` | Vendored A2UI v1.0 schemas in `a2ui-v1.0/` (Apache-2.0, a2ui-project/a2ui) |
| `packages/spec/` | `@utopia/spec`: the app file's JSON Schema, format constants and types, and the `utopia-check` CLI |

## What Utopia owns vs uses

| Utopia owns | Utopia uses |
| --- | --- |
| The shell: home, app screen, settings, consent | Expo and React Native |
| The runtime and the app format (`package.ts`) | A2UI v1.0 protocol (vendored schemas) |
| The app check and the permission gate (`check()`, `gate()`) | |
| The workflow runner (`flows.ts`) | |
| A2UI presenters: the catalog and the kit | |
| Native glue: `device.ts`, `packages/native/`, the Mac shell and its ops | `expo-widgets`, `expo-secure-store` and other Expo modules |
| Sync: what travels, edit-time stamps, sealing, transports, conflict notes | TinyBase (the CRDT merge); `@noble/*` (AES-GCM, hashes, curves) |
| Sign-in: the connector format, token refresh, consent | `expo-auth-session` (PKCE, the code trade) |
| MCP: connector ops, the tools Utopia offers, the bearer gate | `@modelcontextprotocol/sdk` (client and server) |
| Tools: the glue that registers 1,115 tools and runs them off the UI thread | CyberChef, `@cantoo/pdf-lib`, `openpgp` (LGPL, separate file), `papaparse`, and more |
| Number and text formatting in the renderer | `@formatjs/intl-pluralrules` (plural rules) |

Libraries are checked for licences on every build (`scripts/tools-licences.mts`). Versions are in `package.json`.

## Roadmap

- Shared spaces for families and small groups (today sync is per person)
- Approve-before-apply AI edits to installed apps
- OS home-screen widgets (today's widgets live on Utopia's own home), background tasks, Bluetooth, Apple Health on iOS
- Signed and notarized Mac and iOS builds
- An on-device model for chat (today: the AI you bring)

## Contributing

New apps are the best contribution. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Utopia Sustainable Use License](LICENSE) (fair-code, like n8n): free to use, change and share for personal, non-commercial and internal business use. Anyone who shares or hosts a version must publish its full source under the same terms. Only the author may sell it or offer it as a paid service; ask through [GitHub](https://github.com/vaddisrinivas) for a commercial license.
