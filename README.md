<div align="center">

<img src="docs/readme/icon.png" width="96" alt="Utopia icon">

# Utopia

**Describe an app. Get one portable JSON file. Run it on your phone, the web, Mac, TV and watch, with the AI you bring.**

[![version](https://img.shields.io/badge/version-2.8.0-4f46e5)](../../releases/latest)
[![apps](https://img.shields.io/badge/apps-961-8b5cf6)](apps)
[![offline tools](https://img.shields.io/badge/offline%20tools-1%2C115-0ea5e9)](docs/tools/COVERAGE.md)
[![languages](https://img.shields.io/badge/languages-15-10b981)](docs/guide/languages.md)
[![decisions](https://img.shields.io/badge/ADRs-97-f59e0b)](docs/decisions/index.md)
[![license](https://img.shields.io/badge/license-PolyForm%20Noncommercial-64748b)](LICENSE)

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.png"><img src="docs/readme/hero-light.png" width="860" alt="Utopia on a Mac: sidebar of apps, today widgets, pinned apps and the Ask bar"></picture>

[**Get it**](#install) &nbsp;·&nbsp; [**See it**](#screenshots) &nbsp;·&nbsp; [**Use it**](#how-to-use-it) &nbsp;·&nbsp; [**Build an app**](#develop) &nbsp;·&nbsp; [**What is new in 2.7**](#whats-new-in-27)

</div>

Your data stays on your devices and syncs end-to-end encrypted. Ask in plain words ("add oat milk to my shopping list") and the AI you bring does it: Claude, Gemini, OpenAI, OpenRouter or your own server such as Ollama, called straight from your device with no Utopia server in between. Every change can be undone, and removals ask first.

<p align="center"><a href="docs/demo/utopia-demo.mp4"><img src="docs/demo/utopia-demo-poster.png" width="640" alt="Demo video: the Ask bar adds oat milk to the shopping list"></a><br><sub>1-minute demo video (<a href="docs/demo/utopia-demo.gif">GIF</a>)</sub></p>

## Why it's different

- **AI makes and runs apps in one controlled runtime.** You describe an app, the AI writes a structured app file, and an existing runtime runs it: no per-app code, build or deploy.
- **The assistant acts on your app data, with a safety net.** Risky calls wait for your yes and every change can be undone ([`packages/ai/agent.ts`](packages/ai/agent.ts)).
- **Local-first, encrypted sync.** Data lives on your devices; sync is end-to-end encrypted ([ADR 0003](docs/decisions/0003-local-first-no-server.md), [0005](docs/decisions/0005-end-to-end-encryption.md)).
- **Bring your own or self-hosted AI.** Claude, Gemini, OpenAI, OpenRouter or Ollama, called from your device.
- **Apps are portable, declarative files** you can read, share, sign and move between devices.

## Made by one person, used by many

One person who can use AI makes an app; everyone else just opens it. Recipients need no AI key, no prompts and no hosting.

```mermaid
flowchart LR
  C["One creator<br/>describes the app"] --> U["Utopia"]
  U --> A["Parent: an app"]
  U --> B["Friend: an app"]
  U --> D["Relative: an app"]
```

- A household-expenses app for a parent.
- A credit notebook for a small shop.
- Reminders, contacts and appointments for an elder, in [one-app mode](docs/guide/one-app.md) with [larger text and touch targets](docs/guide/themes-accessibility.md).

What works today: the creator sends the app as a file, link or QR ([sharing](docs/guide/sharing.md), [QR codes](docs/guide/barcodes.md)); the recipient uses it without setting up AI; the web build [installs and opens offline](docs/guide/getting-started.md). Making an app on a phone still needs a key, a server or [any chatbot](docs/guide/making-apps.md); see [known limits](docs/guide/known-limits.md).

## At a glance

| | | | |
|:-:|:-:|:-:|:-:|
| **961**<br>app files in `apps/` | **1,115**<br>offline tools | **15**<br>languages | **97**<br>decision records |
| **321**<br>capabilities | **253**<br>settings | **95**<br>shell commands | **18**<br>native ops |

<sub>The 961 app files include family variants: 27 family templates (`catalog/families/*.template.json`) with 90 variant specs (`catalog/variants/*/*.json`) plus 8 presets (`apps/presets`), so the count overstates distinct designs ([family matrices](catalog/families/README.md)). Counted from the repo: `apps/*.utopia.json`, [tool coverage](docs/tools/COVERAGE.md), [languages](docs/guide/languages.md), `docs/decisions/`, and `npx tsx scripts/features.mts --coverage` (862 catalogued features).</sub>

## Screenshots

Light and dark follow your system. These are the release's own test baselines (390 px phone layout).

<table><tr><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/home-dark.png"><img src="docs/readme/home-light.png" width="150" alt="Home: widgets, pinned apps, Ask bar"></picture><br><sub>Home</sub></td><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/discover-dark.png"><img src="docs/readme/discover-light.png" width="150" alt="Discover: packs, games, open a file, paste a link, scan"></picture><br><sub>Discover</sub></td><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/create-dark.png"><img src="docs/readme/create-light.png" width="150" alt="Create: describe an app"></picture><br><sub>Create</sub></td><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/inbox-dark.png"><img src="docs/readme/inbox-light.png" width="150" alt="Inbox"></picture><br><sub>Inbox</sub></td><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/settings-dark.png"><img src="docs/readme/settings-light.png" width="150" alt="Settings"></picture><br><sub>Settings</sub></td><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/showcase-dark.png"><img src="docs/readme/showcase-light.png" width="150" alt="Showcase: every component"></picture><br><sub>Showcase</sub></td></tr></table>

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/showcase-wide-dark.png"><img src="docs/readme/showcase-wide-light.png" width="860" alt="Showcase app on desktop: gradient header, countdown, rings, donut and line charts"></picture></p>

<p align="center">
  <img src="docs/img/consent.png" width="200" alt="Consent screen: permissions and the signing publisher">
  <img src="docs/img/clone.png" width="200" alt="An expense app: stats, bar chart, category chips, badges">
  <img src="docs/img/habits.png" width="200" alt="Habits starter app">
  <img src="docs/guide/img/chat.png" width="200" alt="Ask Utopia: ask, add, change, install or open anything">
</p>

<details><summary>More screens: Settings sections</summary>

<p align="center">
<img src="docs/guide/img/settings-ai.png" width="150" alt="Settings: AI">
<img src="docs/guide/img/settings-storage.png" width="150" alt="Settings: Storage">
<img src="docs/guide/img/settings-privacy.png" width="150" alt="Settings: Privacy">
<img src="docs/guide/img/settings-appearance.png" width="150" alt="Settings: Appearance">
<img src="docs/guide/img/settings-connections.png" width="150" alt="Settings: Connections">
<img src="docs/guide/img/settings-home.png" width="150" alt="Settings: Home screen">
<img src="docs/guide/img/your-data.png" width="150" alt="Your data">
<img src="docs/guide/img/search.png" width="150" alt="Search">
</p>

</details>

## On every device

One codebase and one app file for all of them ([ADR 0006](docs/decisions/0006-expo-single-codebase.md), [0030](docs/decisions/0030-one-file-every-device.md)). Real screenshots from the device checks:

<table><tr>
<td align="center"><img src="docs/readme/dev-iphone.png" height="360" alt="iPhone 17 Pro Max"><br><sub>iPhone</sub></td>
<td align="center"><img src="docs/readme/dev-ipad.png" height="360" alt="iPad Pro 13-inch"><br><sub>iPad</sub></td>
<td align="center"><img src="docs/readme/dev-android.png" height="360" alt="Android phone"><br><sub>Android</sub></td>
<td align="center"><img src="docs/readme/dev-mac.png" height="360" alt="The Mac app"><br><sub>Mac app</sub></td>
</tr></table>

| Device | Status | How |
|---|---|---|
| Web (any browser) | Ships in every release | [Web app](https://apps.thetechcruise.com/); Add to Home Screen, then it works offline |
| Android phone and tablet | Ships (APK) when the release's Android job is on | One 64-bit APK |
| Android TV, Google TV | Same APK | D-pad and remote ([ADR 0034](docs/decisions/0034-tv.md), [install](docs/guide/install-devices.md)) |
| Wear OS watch | Wear APK in the release when Android is on | Pairs with the phone app |
| Android Auto | Same APK | Shows in the car from the phone ([ADR 0035](docs/decisions/0035-car.md), [cars](docs/guide/cars.md)) |
| iPhone and iPad | Unsigned IPA attached by hand | Sign with SideStore, AltStore or Sideloadly, or use the web app |
| Apple Watch | Inside the iPhone app | Needs the paired iPhone ([ADR 0057](docs/decisions/0057-the-watch-on-its-own.md)) |
| Mac | Ships (DMG, ad-hoc signed) | Swift shell around the web view ([ADR 0007](docs/decisions/0007-swift-mac-shell.md)) |
| Windows and Linux | Built by a manual workflow, not attached to the release | Tauri: NSIS, MSI, deb, rpm, AppImage ([ADR 0054](docs/decisions/0054-tauri-for-windows-and-linux.md)) |
| Apple TV | Build from source | `npm run build:tv -- ios --build`; or AirPlay a phone with `?tv=1` |
| Headsets (XR) | Web build in the headset browser (WebXR) | Native headset app is proposed only ([ADR 0049](docs/decisions/0049-one-3d-ar-vr-engine.md), [0056](docs/decisions/0056-native-headsets.md)) |

Per-feature support (camera, NFC, health and more) is in the [devices guide](docs/guide/devices.md).

## Showcase apps

Ten flagship apps together exercise the whole platform; a script lists any feature none of them use (`npx tsx scripts/features.mts --coverage`). Each also ships level variants (`-simple`, `-glance`, `-pro`, `-shared`, `-ai`) next to the main file.

Screenshots are the real apps in the web build with "Try with sample data" loaded.

<table>
<tr><td align="center"><a href="apps/workspace.utopia.json"><img src="docs/readme/apps/workspace-390.png" width="200" alt="Workspace app with sample data"></a><br><sub><b>Workspace</b></sub></td><td align="center"><a href="apps/party-game.utopia.json"><img src="docs/readme/apps/party-game-390.png" width="200" alt="Odd Pack app with sample data"></a><br><sub><b>Odd Pack</b></sub></td><td align="center"><a href="apps/home-finder.utopia.json"><img src="docs/readme/apps/home-finder-390.png" width="200" alt="Home finder app with sample data"></a><br><sub><b>Home finder</b></sub></td></tr>
<tr><td align="center"><a href="apps/ar-sports.utopia.json"><img src="docs/readme/apps/ar-sports-390.png" width="200" alt="AR sports app with sample data"></a><br><sub><b>AR sports</b></sub></td><td align="center"><a href="apps/media-studio.utopia.json"><img src="docs/readme/apps/media-studio-390.png" width="200" alt="Media studio app with sample data"></a><br><sub><b>Media studio</b><br><i>Preview: render and trim wait for the next native update</i></sub></td><td align="center"><a href="apps/automations.utopia.json"><img src="docs/readme/apps/automations-390.png" width="200" alt="Automations app with sample data"></a><br><sub><b>Automations</b></sub></td></tr>
<tr><td align="center"><a href="apps/live-hub.utopia.json"><img src="docs/readme/apps/live-hub-390.png" width="200" alt="Live hub app with sample data"></a><br><sub><b>Live hub</b></sub></td><td align="center"><a href="apps/echo-game.utopia.json"><img src="docs/readme/apps/echo-game-390.png" width="200" alt="Hollowtone app with sample data"></a><br><sub><b>Hollowtone</b> (Ear lab)<br><i>Preview: spatial sound pan and position wait for the next native update</i></sub></td><td align="center"><a href="apps/tip-and-split.utopia.json"><img src="docs/readme/apps/tip-and-split-390.png" width="200" alt="Tip &amp; Split app with sample data"></a><br><sub><b>Tip &amp; Split</b></sub></td></tr>
</table>

<details><summary>Desktop (1440 px) screens</summary>

<p align="center">
<img src="docs/readme/apps/workspace-1440.png" width="400" alt="Workspace on desktop">
<img src="docs/readme/apps/party-game-1440.png" width="400" alt="Odd Pack on desktop">
<img src="docs/readme/apps/home-finder-1440.png" width="400" alt="Home finder on desktop">
<img src="docs/readme/apps/ar-sports-1440.png" width="400" alt="AR sports on desktop">
<img src="docs/readme/apps/media-studio-1440.png" width="400" alt="Media studio on desktop">
<img src="docs/readme/apps/automations-1440.png" width="400" alt="Automations on desktop">
<img src="docs/readme/apps/live-hub-1440.png" width="400" alt="Live hub on desktop">
<img src="docs/readme/apps/echo-game-1440.png" width="400" alt="Hollowtone on desktop">
<img src="docs/readme/apps/tip-and-split-1440.png" width="400" alt="Tip &amp; Split on desktop">
</p>

</details>

| App | What it does | File |
|---|---|---|
| **Workspace** | Hub, tasks board, calendar (day, 3-day, week), people with a QR card, money, share and import | [workspace](apps/workspace.utopia.json) |
| **Odd Pack** (party game) | TV board plus phones joining by code or QR over live play, six rounds, leaderboard | [party-game](apps/party-game.utopia.json) |
| **Home finder** | Find by voice or list, 3D floor map with rooms, AR pins with a fallback, QR and text tags | [home-finder](apps/home-finder.utopia.json) |
| **AR sports** | Hoop, mini putt and darts on physics, AR room screen with a 3D fallback, live score | [ar-sports](apps/ar-sports.utopia.json) |
| **Media studio** (preview: render and trim need the next native update) | Library, albums, capture and import, crop, filter and trim recipes, captions | [media-studio](apps/media-studio.utopia.json) |
| **Automations** | 11 trigger kinds, dry run, history, undo, plain-word permissions, an AI step, connectors | [automations](apps/automations.utopia.json) |
| **Live hub** | Chat with replies and reactions, calls, watch party, car read-aloud and voice | [live-hub](apps/live-hub.utopia.json) |
| **Hollowtone** (echo game; preview: spatial sound needs the next native update) | An original dark-echolocation game: pulses light the cave, breath and loud sounds | [echo-game](apps/echo-game.utopia.json) |
| **Fitness** | Flagship family | [fitness](apps/fitness.utopia.json) |
| **Food** | Flagship family | [food](apps/food.utopia.json) |

## What is new in 2.8

2.8 is in progress; the roadmap below has the status of each item. Contracts and ops are merged for calls, media, AR physics, spatial audio and game haptics (ADRs 0083, 0084, 0086, 0087); per-record roles are enforced on merge (ADR 0088).

## What is new in 2.7

<table>
<tr><td width="50%">

**Eight new showcase apps** (Workspace, Odd Pack, Home finder, AR sports, Media studio, Automations, Live hub, Hollowtone).

**Demos inside apps.** Demo tracks for every family app (12 to 84), played headlessly to the keep-or-start-fresh bar; 120 demo files in `apps/demos`.

**Describe an app.** One sentence becomes a short-form app, checked, with a demo track, from the assistant ([ADR 0077](docs/decisions/0077-yaml-short-form.md)).

**First run done right.** A welcome and real empty states; no seed rows leaking into widgets.

</td><td width="50%">

**Faster start.** Start-up download 3,379 to 2,237 KB gzipped; the editor and the shared 3D, AI and charts chunk load on first use.

**Accessibility.** Switches 48x24 with hit slop, skip-to-content link, a WCAG 2.2 AA conformance report ([docs](docs/guide/accessibility-conformance.md)).

**Fewer, better apps.** 131 near-duplicate apps retired; one flagship per family.

**Core frozen.** The renderer holds primitives only ([ADR 0079](docs/decisions/0079-core-primitives-only.md)); after 2.7.0 a freeze guard refuses core changes without an accepted ADR ([ADR 0059](docs/decisions/0059-core-freeze.md), [0075](docs/decisions/0075-engine-freeze.md)).

**Store screenshots** script: five flagship screens in 14 languages at phone and tablet sizes.

</td></tr>
</table>

## How it fits together

```mermaid
flowchart LR
  A["App file<br/>one .utopia.json<br/>(A2UI surface + utopia block)"] --> P["Parse + check<br/>no code, only data"]
  P --> R["Renderer<br/>(primitives only)"]
  R --> UI["Screen on every device"]
  P --> RT["Runtime<br/>actions, computed, data"]
  RT --> G{"Permission gate<br/>consent + declared hosts"}
  G --> HW["Hardware bridge<br/>native ops: camera, location, NFC, health..."]
  RT <--> S["Sync<br/>TinyBase CRDT, encrypted"]
  S <--> N[("Nostr relays, folder,<br/>Google Drive, Drime")]
  AI["Your AI: Claude, Gemini, OpenAI,<br/>OpenRouter, Ollama"] --> RT
  C["Catalog<br/>signed apps branch"] --> A
  T["1,115 offline tools<br/>loaded on demand"] --> RT
```

- **Core is the renderer plus the hardware bridge**, and nothing else ([ADR 0059](docs/decisions/0059-core-freeze.md), [0036](docs/decisions/0036-thin-shell.md)). Every screen, Settings included, is a JSON app.
- **Apps stay data-only**: new powers arrive only as typed, permission-checked capabilities ([ADR 0021](docs/decisions/0021-apps-stay-data-only.md), [0041](docs/decisions/0041-capabilities-as-tools.md)).
- **Local first**: no Utopia server ([ADR 0003](docs/decisions/0003-local-first-no-server.md)). Sync merges with a TinyBase CRDT over a Nostr mailbox ([ADR 0004](docs/decisions/0004-tinybase-crdt-over-nostr.md)), end-to-end encrypted ([ADR 0005](docs/decisions/0005-end-to-end-encryption.md)); the relay is never trusted ([ADR 0020](docs/decisions/0020-relay-never-trusted.md)).
- **Signed catalog** on its own branch ([ADR 0016](docs/decisions/0016-apps-on-their-own-branch.md)); tools load on demand ([ADR 0017](docs/decisions/0017-tools-on-demand-own-branch.md)).

Details: [architecture](docs/contributor/architecture.md).

## Features

- **Ask runs everything.** Reads, adds, changes and removes items in apps you allowed, runs actions, finds, installs, creates and opens apps. [Making apps](docs/guide/making-apps.md).
- **Your data, your storage.** On the device; on all your devices, end-to-end encrypted over free public Nostr relays or your own; or in a folder, Google Drive or Drime. [Storage](docs/guide/storage.md).
- **Phone features behind consent.** Camera, location, reminders, contacts, calendar, biometrics, health, NFC and more, each a permission you approve. [Native ops](docs/reference/native.md).
- **Apps that work together.** Shared data with consent, [workflows](docs/guide/workflows.md), [connectors](docs/guide/connectors.md) (any MCP server), [action links and NFC](docs/guide/action-links.md), [voice assistants](docs/guide/voice.md), [MCP](docs/guide/mcp.md).
- **Sharing and signing.** Send a file, link or QR; share live data with owner, editor and viewer roles; ed25519-signed apps pinned to their publisher. [Sharing](docs/guide/sharing.md), [publisher keys](docs/guide/publisher-keys.md).
- **AI edits you approve.** A generated change shows what it changes and asks for, waits for your approval, and keeps the old version.
- **Make it yours.** Home layouts, widgets, folders, themes, accessibility, one app only. [Home](docs/guide/home.md).
- **15 languages**, including Telugu, Hindi, Marathi, Kannada and Tamil, right-to-left for Arabic. [Languages](docs/guide/languages.md).
- **Games, watch, TV and car.** [Devices](docs/guide/devices.md).
- **1,115 offline tools** (PDF, images, audio, archives, data formats, crypto) on permissively licensed open-source libraries, run on your device with no server ([coverage](docs/tools/COVERAGE.md), [third-party notices](docs/tools/THIRD-PARTY.md)).

Full feature map, generated by `scripts/features.mts`: [docs/reference/features.md](docs/reference/features.md) and [docs/reference/first-class.md](docs/reference/first-class.md).

<details><summary>Feature counts (<code>npx tsx scripts/features.mts --coverage</code>)</summary>

| Group | Count |
|---|---:|
| Capabilities | 321 |
| Settings | 253 |
| Shell commands | 95 |
| Native ops | 18 |
| Components | 13 |
| OS surfaces | 14 |
| Voice commands | 14 |
| Keyboard shortcuts | 4 |
| Offline tools | 1,115 |

</details>

## Install

Every release page lists what that release carries and its SHA256SUMS: [latest release](../../releases/latest).

| Platform | Do this |
|---|---|
| **Web** | Open the [web app](https://apps.thetechcruise.com/), then Add to Home Screen. Works offline. |
| **Android** | Download the `.apk` from the release, allow installs from unknown sources. One APK covers phone, tablet, TV and car; `-wear.apk` is the watch app. |
| **Mac** | Download the `-mac.dmg`, drag to Applications, right-click, Open the first time (ad-hoc signed). |
| **iPhone / iPad** | Download the `-ios-unsigned.ipa` and install it with SideStore or AltStore (on the device) or Sideloadly (from a computer), signed with your free Apple ID; or use the web app (Safari, Share, Add to Home Screen). |
| **Windows / Linux** | Not in the release yet: `gh workflow run desktop.yml` builds NSIS, MSI, deb, rpm and AppImage as unsigned artifacts. |

Signed and notarized Mac and iOS builds need an Apple account and are in progress (see the [roadmap](#roadmap)). Release process and verification: [docs/maintainer/release.md](docs/maintainer/release.md).

## How to use it

1. **Open it** and use the **Ask bar** on Home: "add oat milk to my shopping list", "open Money", "make me a tip splitter".
2. **Get apps** in **Discover**: browse packs and games, **Open file**, **Paste link**, **Scan** a QR, or **Tools**. The consent screen lists permissions, outside hosts and the publisher before anything installs.
3. **Make it yours**: pin apps, add widgets, pick a theme and language in Settings.
4. **Add your AI**: Settings, AI: paste a key or point at your own server. Without one, chat uses the browser's own model where it has one.
5. **Sync**: Settings, Storage: turn on encrypted sync with a sync code, or use a folder, Google Drive or Drime. Pairs your devices; relays see only ciphertext.
6. **Stay in control**: Settings, Privacy shows what each app may use and did this week, with a switch per feature. Every change can be undone.

Guides: [getting started](docs/guide/getting-started.md), [home](docs/guide/home.md), [storage](docs/guide/storage.md), [privacy](docs/guide/privacy.md), [known limits](docs/guide/known-limits.md).

## An app, end to end

The whole app, in one file. Save it as `water.utopia.json` and open it in Utopia.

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

The UI is an [A2UI v1.0](https://github.com/a2ui-project/a2ui) surface plus a small `utopia` block. There is no code inside: only components, data and a fixed set of actions and pure functions, so a shared app can do no more than its consent screen says.

| In the file | On screen |
|---|---|
| `dataModel: {"glasses": 0}` | The state; the Ring reads it with `{"@path": "/glasses"}` |
| `Column`, `Text`, `Ring`, `Button` | The layout, top to bottom |
| `action: {"event": {"name": "drink"}}` | A tap fires the `drink` action |
| `utopia.actions.drink` | Adds 1 to `/glasses`, then a haptic buzz |

<details><summary>A real app from <code>apps/</code>: Tip &amp; Split (2.9 KB, computed fields, a share action)</summary>

Bill, tip and people go in; `computed` fields derive the total and each share; the Share button calls the device's share sheet. [`apps/tip-and-split.utopia.json`](apps/tip-and-split.utopia.json)

| In the file | On screen |
|---|---|
| `TextField` bound to `/bill` | The Bill number field |
| `Slider` bound to `/tip` and `/people` | Tip % and People sliders |
| Four `Button`s with `preset` events | 15%, 18%, 20%, 25% chips |
| `utopia.data.computed` (`/total`, `/each`) | Values the two `Stat` cards show |
| `permissions.grants: ["share"]` | The consent line; undeclared native calls are refused |

```json
{
 "$schema": "https://apps.thetechcruise.com/contracts/app.file/v2.schema.json",
 "spec": "2",
 "name": "Tip & Split",
 "description": "Bill, tip and people in, fair share out. Instantly.",
 "utopia": {
  "id": "tip-and-split",
  "icon": "abacus",
  "color": "#9b7bff",
  "category": "Money",
  "permissions": {
   "grants": [
    "share"
   ]
  },
  "data": {
   "computed": {
    "/total": {
     "@call": "round",
     "args": {
      "value": {
       "@call": "mul",
       "args": {
        "a": {
         "@path": "/bill"
        },
        "b": {
         "@call": "add",
         "args": {
          "a": 1,
          "b": {
           "@call": "div",
           "args": {
            "a": {
             "@path": "/tip"
            },
            "b": 100
           }
          }
         }
        }
       }
      },
      "digits": 2
     }
    },
    "/each": {
     "@call": "round",
     "args": {
      "value": {
       "@call": "div",
       "args": {
        "a": {
         "@call": "mul",
         "args": {
          "a": {
           "@path": "/bill"
          },
          "b": {
           "@call": "add",
           "args": {
            "a": 1,
            "b": {
             "@call": "div",
             "args": {
              "a": {
               "@path": "/tip"
              },
              "b": 100
             }
            }
           }
          }
         }
        },
        "b": {
         "@path": "/people"
        }
       }
      },
      "digits": 2
     }
    }
   }
  },
  "actions": {
   "share": [
    {
     "op": "native",
     "name": "share",
     "args": {
      "@call": "formatString",
      "args": {
       "value": "We each owe ${formatCurrency(value: ${/each}, currency: 'USD')} (total ${formatCurrency(value: ${/total}, currency: 'USD')}, ${/tip}% tip)"
      }
     }
    }
   ],
   "preset": [
    {
     "op": "add",
     "path": "/tip",
     "value": {
      "@path": "/$event/t"
     }
    },
    {
     "op": "native",
     "name": "haptic"
    }
   ]
  }
 },
 "messages": [
  {
   "version": "1.0",
   "createSurface": {
    "surfaceId": "home",
    "catalogId": "https://utopia.dev/catalog/v1",
    "dataModel": {
     "bill": 84,
     "tip": 18,
     "people": 3
    },
    "components": [
     {
      "id": "root",
      "component": "Column",
      "children": [
       "t",
       "bill",
       "tip",
       "presets",
       "people",
       "res",
       "share"
      ]
     },
     {
      "id": "t",
      "component": "Text",
      "text": "# Tip & Split"
     },
     {
      "id": "bill",
      "component": "TextField",
      "label": "Bill",
      "variant": "number",
      "value": {
       "@path": "/bill"
      }
     },
     {
      "id": "tip",
      "component": "Slider",
      "label": "Tip %",
      "min": 0,
      "max": 30,
      "steps": 30,
      "value": {
       "@path": "/tip"
      }
     },
     {
      "id": "presets",
      "component": "Row",
      "children": [
       "p15",
       "p18",
       "p20",
       "p25"
      ]
     },
     {
      "id": "p15",
      "component": "Button",
      "child": "p15_t",
      "action": {
       "event": {
        "name": "preset",
        "context": {
         "t": 15
        }
       }
      }
     },
     {
      "id": "p15_t",
      "component": "Text",
      "text": "15%"
     },
     {
      "id": "p18",
      "component": "Button",
      "child": "p18_t",
      "action": {
       "event": {
        "name": "preset",
        "context": {
         "t": 18
        }
       }
      }
     },
     {
      "id": "p18_t",
      "component": "Text",
      "text": "18%"
     },
     {
      "id": "p20",
      "component": "Button",
      "child": "p20_t",
      "action": {
       "event": {
        "name": "preset",
        "context": {
         "t": 20
        }
       }
      }
     },
     {
      "id": "p20_t",
      "component": "Text",
      "text": "20%"
     },
     {
      "id": "p25",
      "component": "Button",
      "child": "p25_t",
      "action": {
       "event": {
        "name": "preset",
        "context": {
         "t": 25
        }
       }
      }
     },
     {
      "id": "p25_t",
      "component": "Text",
      "text": "25%"
     },
     {
      "id": "people",
      "component": "Slider",
      "label": "People",
      "min": 1,
      "max": 20,
      "steps": 19,
      "value": {
       "@path": "/people"
      }
     },
     {
      "id": "res",
      "component": "Row",
      "children": [
       "s1",
       "s2"
      ]
     },
     {
      "id": "s1",
      "component": "Stat",
      "label": "Each pays",
      "value": {
       "@call": "formatCurrency",
       "args": {
        "value": {
         "@path": "/each"
        },
        "currency": "USD"
       }
      }
     },
     {
      "id": "s2",
      "component": "Stat",
      "label": "Total",
      "value": {
       "@call": "formatCurrency",
       "args": {
        "value": {
         "@path": "/total"
        },
        "currency": "USD"
       }
      }
     },
     {
      "id": "share",
      "component": "Button",
      "variant": "primary",
      "child": "share_t",
      "action": {
       "event": {
        "name": "share"
       }
      }
     },
     {
      "id": "share_t",
      "component": "Text",
      "text": "Share with the table"
     }
    ]
   }
  }
 ]
}
```

</details>

Every field, op and component is in the [developer guide](docs/developer/index.md) and the [app file guide](docs/developer/app-file-guide.md). Make your own by describing it to Ask ("a tip splitter for trips with friends"), or write the JSON yourself.

## Develop

```bash
git clone <this repo> && cd utopia-next   # or your fork
npm ci
npm run web                               # Expo web dev server
npm run dev my-app.utopia.json            # preview one app file as you edit
npm run check-app -- my-app.utopia.json   # validate (same as utopia-check); exit 1 on errors
```

- **Your own app**: [first app](docs/guide/first-app.md), [app file guide](docs/developer/app-file-guide.md), [YAML short form](docs/decisions/0077-yaml-short-form.md). New apps are the best contribution.
- **Before a change**: `npm run check` (typecheck, lint, core guard, tests); `npm run test:changed` for just what you touched; `npm run brand:check` keeps the app's identity in `brand.json`.
- **Before a release**: `npm run pregate`; the release gate is [`scripts/mirror.sh`](docs/maintainer/release.md).
- **Forking**: [fork guide](docs/guide/fork.md). Contributors: [CONTRIBUTING.md](CONTRIBUTING.md), [contributor guide](docs/contributor/index.md), [testing](docs/contributor/testing.md).

<details><summary>What is in the repo</summary>

| Path | Holds |
|---|---|
| `apps/` | The app files (and `apps/demos`, `apps/presets`, `apps/system`) |
| `src/renderer`, `src/a2ui` | The renderer and the A2UI processor |
| `packages/spec` | App file schema, format, `utopia-check` |
| `packages/tools` | The offline tools |
| `packages/native`, `modules/`, `plugins/` | Hardware bridge and native modules |
| `packages/runner` | Headless runner and MCP server |
| `desktop/mac`, `desktop/tauri` | Mac shell (Swift), Windows and Linux shell (Tauri) |
| `docs/decisions/` | 80 decision records |

</details>

## Principles

- **No data loss, ever.** Every version is kept until a person, or an AI they approve, resolves it. Conflicts show as a diff ([ADR 0022](docs/decisions/0022-no-data-loss.md)).
- **The relay is never trusted** ([ADR 0020](docs/decisions/0020-relay-never-trusted.md)).
- **Apps stay data-only** ([ADR 0021](docs/decisions/0021-apps-stay-data-only.md)).
- **Forever.** Your apps and data stay usable and recoverable even if a provider disappears or the maintainer leaves ([charter](docs/forever-utopia.md)).

## Security model

- **No code in apps.** Nothing in an app is evaluated as JavaScript.
- **Consent first.** The consent screen lists the permissions an app declares, the data it reads from other apps and the hosts it loads from. Undeclared native calls are refused at run time.
- **Declared hosts.** `fetch`, `Embed` and `Lottie` reach only the `https` hosts in the app's `hosts`.
- **Signing and pinning.** ed25519; devices pin the publisher per app and refuse an update signed by someone else or changed after signing.
- **Private sync.** AES-GCM with a key derived from your sync code (Argon2id), or from per-device keys if you turn them on. Relays see ciphertext, a random id and a revision number. Secrets and connected accounts travel sealed, to your own devices only.

Report a problem through [SECURITY.md](SECURITY.md). What is protected, and what is not: the [threat model](docs/THREAT-MODEL.md) and [known limits](docs/guide/known-limits.md).

## Docs, by layer

| You are... | Start | Quick start |
| --- | --- | --- |
| **Using Utopia** | [docs/user](docs/user/index.md) | Open the [web app](https://apps.thetechcruise.com/), then use the Ask bar |
| **Making apps** | [docs/developer](docs/developer/index.md) | `npm run dev my-app.utopia.json` ([first app](docs/guide/first-app.md)) |
| **Changing Utopia** | [docs/contributor](docs/contributor/index.md) | `npm install && npm run web`, then `npm run check` |
| **Releasing it** | [docs/maintainer](docs/maintainer/index.md) | [Release](docs/maintainer/release.md), [devices](docs/maintainer/devices.md) |

Also: [decisions](docs/decisions/index.md), [architecture](docs/contributor/architecture.md), the whole map in [docs/index.md](docs/index.md), and agent guides from [docs/skills/user.md](docs/skills/user.md).

## Status

Version 2.7.0. The app format is the stable part: apps written today keep opening, and format changes ship with migrations. See the [roadmap](#roadmap) and [known limits](docs/guide/known-limits.md). Status / known limits: unsigned apps are not pinned to a publisher, and real-model app-generation quality is not yet published (the eval runs mocked models in CI).

## Roadmap

Single source: [docs/roadmap.json](docs/roadmap.json), written here by `npx tsx scripts/roadmap.mts`.

<!-- roadmap:start -->
- A frozen, versioned app format with a published JSON Schema: *in progress*. Apps keep working across versions; each format change ships with a migration test.
- Devices working together: hand-off, second screens, mixed groups: *in progress*. The shared shapes are written as contracts; the shell does not use them yet.
- Signed and notarized Mac and iOS builds: *in progress*. Build scripts exist; signing needs the owner's Apple accounts.
- 2.8 natives: calls, media trim and render, AR physics, spatial audio, game haptics: *in progress*. Contracts and ops are merged (ADR 0083, 0084, 0086, 0087); each ships with a guide page.
- Per-record roles on merge and recipient requests: *in progress*. Roles are enforced when records merge (ADR 0088); a recipient can ask for a change instead of editing.
- Handing a shared app to another owner: *planned*. Today the person who shares an app stays its owner.
- OS home-screen widgets and Live Activities: *planned*. Today's widgets live on Utopia's own home; the watch has a tile and a complication.
- A bundled on-device model for chat: *planned*. Today: the AI you bring, or the browser's own model where it has one.
<!-- roadmap:end -->

## Contributing

New apps are the best contribution. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [contributor guide](docs/contributor/index.md). How the project is run: [governance](GOVERNANCE.md), [code of conduct](CODE_OF_CONDUCT.md), [support](SUPPORT.md).

## License

[PolyForm Noncommercial 1.0.0](LICENSE): free to use, change and share for noncommercial purposes. **Only the author may use or license Utopia commercially**, including inside a business. See [COMMERCIAL.md](COMMERCIAL.md).
