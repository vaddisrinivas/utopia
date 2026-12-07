# Utopia

**Apps you describe instead of code.** Every Utopia app is one JSON file. It runs on iPhone, Android and the web, works offline, and anyone can open one you share as a file or link. There's no code inside, only a UI description, data and actions, so a shared app can't do more than its consent screen says.

1,000+ apps ship in this repo, plus **1,115 built-in offline tools** (PDF, images, audio, archives, data formats, crypto, dev and design), each one its own app. Make your own by describing it ("a tip splitter for trips with friends"), or write the JSON yourself.

**Get it:** [Android APK and Mac app](../../releases/latest) · [Web app](https://apps.thetechcruise.com/) (install it: Add to Home Screen, works offline) · [Demo video (2 min)](docs/demo/utopia-demo.mp4)

<p align="center"><img src="docs/demo/utopia-demo-poster.png" width="720" alt="The three home screens: Springboard, Index and Command" /></p>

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

- **One file runs everywhere.** It's an [A2UI v1.0](https://github.com/a2ui-project/a2ui) surface plus a small `utopia` block of actions, computed values and permissions. The same file renders natively on iOS and Android (React Native) and in the browser (react-native-web).
- **A real component kit.** You get charts, calendars, heatmaps, maps, Lottie, video, embeds, QR codes, markdown, confetti and 20k icons. Each one is a thin adapter over a maintained library.
- **Phone features behind consent.** Apps can use the camera, location, notifications, contacts, calendar, Face ID or fingerprint, the microphone, files and steps. Each needs a declared permission that you approve once.
- **Sharing.** Send the `.utopia.json` file or an `/open#…` link. Add app sources (an `index.json` URL) to see their apps in Discover; newer versions show up as updates.
- **Signed apps.** Publishers sign with ed25519. Each device pins the first publisher key it sees per app and refuses tampered or re-signed copies.
- **Apps that work together.** An app can share named data (`shares`), and another can read it (`uses`) after you consent. *My Day*, for example, shows live data from Habits and Food. The home screen's *Coming up* collects dated items from all your apps.
- **End-to-end encrypted sync.** Devices that use the same sync code share one encrypted snapshot on a relay. The relay sees only ciphertext. Merges are three-way, so edits made on two devices both survive.
- **Your library is a folder.** Point Utopia at a folder in Google Drive, OneDrive, Dropbox or iCloud (or any WebDAV address, e.g. `rclone serve webdav`). Every app and its data becomes a plain JSON file there, merged both ways, so any device that opens the folder has everything. Apps with the `files` permission can also show your own photos, videos and documents from it.
- **QR for everything.** Any app, with or without its data, becomes a QR code. Big ones become an animated multi-frame QR that the scanner stitches back together. Pair devices the same way.
- **Workflows across apps.** The *Workflows* app holds rules like "when a recipe lands in Food, add its ingredients to Shopping". The shell runs them, only between apps you opted in (Settings → Your data). Results land in the shared inbox.
- **Three home screens, your pick.** *Springboard* (clock, widgets, pages of icons, a dock), *Index* (a quiet page of lists: coming up, pinned with their numbers, all apps) or *Command* (search first). Settings → Home screen. Long-press any app to pin it to the dock.
- **Widgets.** Apps declare a number for the home screen (`utopia.widget`), like money spent this month or habits done today, with optional progress toward a goal.
- **1,115 offline tools.** Merge and sign PDFs, resize and convert images, trim audio, open archives, run jq, query SQLite, hash and encrypt, make QR codes, and much more. Every tool is our own TypeScript that runs on the device: no API, no server, no upload. Each becomes an app with a form, a Run button and Copy/Share for the result; generated apps can call them too. Coverage and what was skipped: [docs/tools/COVERAGE.md](docs/tools/COVERAGE.md).
- **One app only.** Settings → One app only: Utopia opens straight into one app and hides the rest; ⚙ in the app leads back to Settings to change it. Add an exit code and that takes Face ID, the phone's passcode or the code, and Android pins the screen too (on iPhone pair it with Guided Access). Good for kids, a kitchen timer or a shared tablet.
- **A desktop layout on big screens.** In a browser, the Mac app or a tablet on its side, your apps sit in a sidebar with the open app beside it, and the home grid uses the width.
- **Share into Utopia.** Share text, a link or a photo from any app on your phone; *Save to…* drops it into the right Utopia app.
- **A home that knows you.** Pinned apps, recent apps, apps ranked by use, one inbox for reminders and workflow results across apps.
- **Media.** Images, GIFs, video, audio, YouTube and links render inline; markdown with working links everywhere.
- **Bring-your-own AI.** Add a Claude, Gemini, OpenAI or OpenRouter key to build apps in a multi-turn chat, remix them, or ask questions across your apps. The key stays on the device and goes only to its provider.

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
| `npx tsx scripts/relay.mts 8787` | The sync relay: stores encrypted snapshots, nothing else |
| `scripts/mac.sh` | Builds the Mac app (`desktop/mac/main.swift`, a native window around the web build) → `dist-mac/Utopia.dmg` |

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

Save it as `water.utopia.json` and open it in Utopia. That's the whole app. Data lives in the app's data model and stays on the device. Actions are a small fixed set of operations: `set`, `add`, `remove`, `patch`, `toggle`, `inc`, `reset`, `go`, `back`, `if`, `each`, `toast`, `ask` and `native`. Expressions call a fixed list of pure functions, such as `count`, `sum`, `filter`, `daily`, `formatDate` and `formatCurrency`.

## Components

Basic A2UI catalog: `Text` (markdown), `Image`, `Icon`, `Video`, `AudioPlayer`, `Row`, `Column`, `List`, `Card`, `Tabs`, `Modal`, `Divider`, `Button`, `TextField`, `CheckBox`, `ChoicePicker`, `Slider`, `DateTimeInput`. Utopia adds `Stat`, `Chart` and `Progress`.

The kit:

| Component | Backed by | What it's for |
| --- | --- | --- |
| `Glyph` | @expo/vector-icons | Any of ~20k icons: `"mdi:rocket-launch"`, `"ion:heart"`, `"fa6:github"` |
| `Plot` | react-native-gifted-charts | `line`, `area`, `bar`, `stacked`, `pie`, `donut`, `radar` and `pyramid` charts |
| `Calendar` | react-native-calendars | A month view with dots on dated items; tapping a day selects it |
| `Heatmap` | — | Contribution-style grid of activity per day |
| `QR` | react-native-qrcode-svg | A QR code of any text |
| `Markdown` | react-native-markdown-display | Rich text |
| `Lottie` | lottie-react-native | Animations, from declared hosts only |
| `Embed` | react-native-webview / iframe | YouTube, maps, forms…, from declared hosts only |
| `Video` | expo-video | A video player |
| `Map` | OpenStreetMap tiles | A map with a pin; tapping it opens the full map |
| `Gradient` / `Glass` | expo-linear-gradient / expo-blur | Gradient and frosted-glass containers |
| `Confetti` | react-native-confetti-cannon | A burst whenever a condition becomes true |
| `Countdown`, `Carousel`, `Avatar`, `Badge`, `Ring` | — | Countdown timer, carousel, avatars, badges and progress rings |

## Phone features

Each call goes through one gate. The app must declare the permission, and you approve it on the consent screen before the app opens.

| Native op | Permission | Notes |
| --- | --- | --- |
| `pickImage`, `scan` | `camera` | Photo or camera; QR and barcode scanning (phone only) |
| `location`, `heading` | `location` | GPS fix; compass (phone only) |
| `notify` | `notify` | Local reminders |
| `steps` | `motion` | Today's steps: Core Motion on iOS, Health Connect on Android |
| `dictate`, `record` | `microphone` | Speech to text; voice notes |
| `pickContact` | `contacts` | Pick one contact (read-only) |
| `addEvent` | `calendar` | Add an event through the system editor (.ics on web) |
| `unlock` | `biometrics` | Face ID or fingerprint (phone only) |
| `pickFile` | `files` | Pick a file |
| `share` | `share` | System share sheet |
| `openUrl`, `fetch` | `web` | `fetch` reaches only `https` hosts the app declares |
| `haptic`, `clipboard`, `speak`, `battery`, `play`, `call`, `sms`, `email` | — | No permission. Call, text and email only open the dialer or composer |

## Security model

- **No code in apps.** An app is data: A2UI components, a fixed set of actions and pure functions. Nothing in it is evaluated as JavaScript.
- **Consent first.** The consent screen lists every permission an app declares, the data it reads from other apps and the hosts it loads content from. Native calls outside what the app declared are refused at run time.
- **Declared hosts.** `fetch`, `Embed` and `Lottie` reach only `https` hosts listed in the app's `hosts`.
- **Signing and pinning.** `npm run publish:apps` signs each app with ed25519 using a local key that is never committed. Devices pin the publisher per app: an update signed by someone else, or changed after signing, is refused.
- **Private sync.** Sync is end-to-end encrypted with a key derived from your sync code. The relay sees a random space id, a revision number and ciphertext.
- **Regex safety.** Validation regexes are length-capped, and backreferences, lookbehinds and nested unbounded quantifiers are rejected.

See [SECURITY.md](SECURITY.md) to report a problem.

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
| `src/utopia/` | Package format and validation, runtime, device bridge (`device.ts`), signing, relay sync (`sync.ts`), folder sync (`folder.ts`, `store*.ts`), workflows (`flows.ts`), QR (`qr.ts`), AI client, catalog |
| `src/utopia/tools/` | The built-in tools: `kit.ts` (the `Tool` shape), one file per group, `app.ts` (a tool → an app), `run.ts` (files in and out) |
| `src/app/` | Shell screens (expo-router): home (three layouts), app, create, chat, settings, open, scan, share, discover, inbox, data |
| `desktop/mac/` | The Mac app: one Swift file serving the web build from inside the app |
| `apps/` | Every app, one `.utopia.json` each |
| `specs/` | App specs that `npm run forge` compiles into apps |
| `scripts/` | Forge, publish, relay, e2e checks |
| `spec/a2ui-v1.0/` | Vendored A2UI v1.0 schemas (Apache-2.0, a2ui-project/a2ui) |

## Roadmap

- Shared spaces for families and small groups (today sync is per person)
- Approve-before-apply AI edits to installed apps
- OS home-screen widgets (today's widgets live on Utopia's own home), background tasks, Bluetooth, Apple Health on iOS
- Run heavy tools (big photos, bcrypt, RSA keys) off the UI thread
- Signed and notarized Mac and iOS builds
- An MCP endpoint so agents can read and drive your apps

## Contributing

New apps are the best contribution. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Utopia Sustainable Use License](LICENSE) (fair-code, like n8n): free to use, change and share for personal, non-commercial and internal business use. Anyone who shares or hosts a version must publish its full source under the same terms. Only the author may sell it or offer it as a paid service; ask through [GitHub](https://github.com/vaddisrinivas) for a commercial license.
