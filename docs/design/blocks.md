# Building blocks and device capability matrix (design note, P0)

Status: proposal. No code. Checked against `master` at 49d289b on 2026-12-07.
Goal (owner): every block needed to build any app, on every device. The shell behaves the same everywhere; an app may depend on the device, and says so when something won't work here (P1).

Legend for the tables: **yes** works · **part** works with limits · **no** doesn't · **?** not verified (needs a real check, E12).
Ranking note: A11 (flagship research) hasn't landed, so the gap ranking in section 5 is an estimate over common everyday app types. Re-rank when `docs/research/flagship.md` exists.

## 1. What an app can do today

| Block | Today | Where |
|---|---|---|
| Screens | One or more surfaces, a navigation stack (`go`, `back`), Tabs, Modal | `runtime.ts` |
| Components (40) | A2UI basic: Text, Image, Icon, Video, AudioPlayer, Row, Column, List, Card, Tabs, Modal, Divider, Button, TextField (short, long, number, obscured), CheckBox, ChoicePicker, Slider, DateTimeInput. Utopia: Stat, Chart, Progress. Kit: Glyph, Plot (8 chart kinds), Calendar, Heatmap, QR, Markdown, Lottie, Embed, Media, Video, Map (one pin), Gradient, Glass, Confetti, Countdown, Carousel, Avatar, Badge, Ring | `basicCatalog.tsx`, `utopiaCatalog.tsx`, `kit.tsx` |
| Ops (15) | set, add, remove, patch, toggle, inc, move, reset, go, back, if, each, toast, ask (AI), native. All-or-nothing until the first device or AI call; 5,000-step budget | `runtime.ts` |
| Native ops (46) | share, haptic, clipboard, speak, battery, play, loop, dropFile, call, sms, email, pickImage, scan, location, heading, notify, openUrl, steps, dictate, record, pickContact, addEvent, unlock, pickFile, fetch (GET JSON, declared https hosts), tool (about 550 built-in tools), shareFile, paste, print, pdf, awake, brightness, device, network, locale, navigate, settings, motion, pressure, events, address, badge, savePhoto, pickVideo, nfc, folder | `NATIVE` in `package.ts`, `native()` in `device.ts` |
| Permissions (14) | ai, share, camera, location, notify, web, motion, microphone, contacts, calendar, biometrics, files, nfc, flows | `PERMISSIONS` |
| Logic | Computed values in dependency order; about 40 formula functions (aggregates, filter, sort, group, dates: now, today, addDays, daysBetween, addSeconds; random); validation (required, regex, length, numeric, email); formatString, formatNumber | `functions.ts`, `a2ui` |
| Data shape | Top-level JSON; declared list shapes (8 field types); starting data up to 200 KB; file up to 512 KB | `lists`, `LIMITS` |
| Triggers | A tap (a component's event). Workflows: an item **added** to an opted-in app's list. Nothing by time, place, device state or in the background | `flows.ts` |
| Workflow steps | Add an item to another opted-in app's list, notify, or speak. Run log of the last 100; failures to the inbox | `flows.ts` |
| Cross-app | `shares` / `uses` (read-only, with consent), workflows, share-sheet drop into any list | `home.ts`, `flows.ts` |
| Home | Up to 3 widget numbers per app on Utopia's own home screen; "coming up" from dated lists; one inbox | `home.ts` |
| Storage | Per-app JSON. Phones: expo-sqlite's localStorage. Web: IndexedDB behind an in-memory copy. Photos and audio: files on phones, small data URLs or browser cache on web (not synced). Last 5 versions kept (History) | `storage.ts`, `device.ts` |
| Sync | End-to-end encrypted relay; or a folder (system folder on phones, folder picker in Chrome/Edge desktop, WebDAV, Google Drive on web). Three-way merge, conflicts kept 90 days | `sync.ts`, `folder.ts`, `drive.ts` |
| Secrets | Phones: Keychain/Keystore. Web and Mac app: localStorage | `secrets*.ts` |
| Distribution | Link, QR, file, catalog (1,023 apps), signed publishers | `device.ts` |

## 2. Reference platforms

What a builder of any app expects, where it comes from, and whether Utopia has it.

| Need | Tasker | Appwrite | Budibase | WordPress | Utopia | Task |
|---|---|---|---|---|---|---|
| Records, create/edit/delete | variables, arrays | databases | tables | posts, pages | yes (lists + ops) | |
| Queries, filters, aggregates | some | yes | yes | yes | yes (formulas) | D6 (search) |
| Relations between records | no | yes | yes | taxonomies | no | X5 |
| Schemas and validation | no | yes | yes | custom fields | yes (shapes, checks) | |
| Input types (email, phone, url, code) | n/a | n/a | yes | yes | part (4 variants) | P13 |
| Files and media library | files | storage | attachments | media library | part (local, not synced) | Y10 |
| Users, sign-in, teams | no | yes | yes | yes | no: the device is the owner; shared spaces next | Y13 |
| Roles and permissions per person | no | yes | yes | yes | no | P32 |
| Server functions / custom code | JavaScript | functions | JS steps | plugins (PHP) | no by design (data only); tools + AI instead | |
| External APIs | HTTP any method | n/a | REST source | HTTP API | part (GET JSON only) | P22 |
| Realtime / collaboration | no | realtime | multi-user | multi-user | no | Y13 |
| Send email, SMS, push to others | SMS | messaging | email step | email | composer only (mailto:, sms:) | won't do: needs a server |
| Time triggers, cron | yes | cron | cron | scheduled posts | no | P4, P7 |
| Record change triggers | n/a | events | row created/updated/deleted | hooks | part (added only) | P7 |
| Place triggers | yes | no | no | no | no | P9 |
| Device state (battery, network) | yes | no | no | no | no | P10 |
| NFC tag trigger | yes | no | no | no | no (read on tap only) | P8, P11 |
| Notification received trigger | yes | no | no | no | no | P12 (Android) |
| SMS / one-time code | read SMS | n/a | n/a | n/a | no | P13, P14 |
| Automation steps: condition, update, run another flow | yes | yes | yes | n/a | part (add, notify, speak) | P7 |
| Background runs | yes | server | server | server (cron) | no | P6 |
| Reminders that repeat; buttons on them | yes | push | n/a | n/a | part (one-shot, no buttons, web only while open) | P2, P5 |
| Home-screen widgets | yes | n/a | n/a | n/a | in-app home only | P17, P18 |
| Receive shares / open files | intents | n/a | n/a | n/a | part (phones only) | P19 |
| Deep links that do something | intents | n/a | URLs | URLs | install links only | P8, P27 |
| Maps with many places | yes | n/a | n/a | plugins | no (one pin) | P28 |
| Health data | plugins | n/a | n/a | n/a | part (steps only) | P29 |
| Revisions | n/a | n/a | n/a | yes | yes (History, last 5) | |
| Themes | scenes | n/a | themes | themes | yes (light, dark, app colour) | |
| Plugins / packs | plugins | n/a | plugins | plugins | yes (apps, tools); packs | A5 |
| Import / export, backup | yes | yes | CSV | XML | part | Y2, Y12 |
| Translations | yes | n/a | yes | yes | no | D10 |
| Payments | no | no | no | plugins | no | won't do (owner's call) |
| Works offline | yes | no | no | no | yes | |

## 3. Capability matrix

Columns: **Android** = native app · **iOS** = native app on iPhone · **iPadOS** = native app on iPad · **macOS** = the Mac app (`desktop/mac`: the web build in a WKWebView) · **Web** = the web app in a phone or desktop browser · **Windows** = Chrome or Edge on Windows.

### Native ops

| Op | Android | iOS | iPadOS | macOS | Web | Windows | Why not everywhere |
|---|---|---|---|---|---|---|---|
| share | yes | yes | yes | ? | part | yes | Web Share missing in some desktop browsers: copies instead |
| haptic | yes | yes | no | no | part | no | iPad has no haptic engine; web vibrate only in Android browsers; silent elsewhere |
| clipboard | yes | yes | yes | ? | yes | yes | Mac app: custom scheme may not count as a secure context |
| speak | yes | yes | yes | ? | yes | yes | |
| battery | yes | yes | yes | no | part | yes | Battery API in Chromium only |
| play | yes | yes | yes | yes | yes | yes | |
| loop | yes | yes | yes | part | part | part | No lock-screen controls on web; timers may sleep in a background tab |
| dropFile | yes | yes | yes | yes | yes | yes | |
| call | yes | yes | part | part | part | part | iPad and desktops need a paired phone or a tel: handler |
| sms | yes | yes | part | part | part | part | Opens a composer only; iPad via iMessage |
| email | yes | yes | yes | yes | yes | yes | Needs a mail app |
| pickImage | yes | yes | yes | part | yes | yes | Web: file chooser; photo shrunk to 800 px in the data. Mac app: files only, no camera |
| scan | yes | yes | yes | no | no | no | Op refuses on every browser (P20) |
| location | yes | yes | yes | ? | yes | yes | Mac app has no location usage string; desktops locate by Wi-Fi |
| heading | yes | yes | yes | no | no | no | Web path throws (P30) |
| address | yes | yes | yes | no | no | no | Reverse geocoding is native only |
| notify | yes | yes | yes | part | part | part | Web: only while the tab is open; Android Chrome refuses `new Notification` so nothing shows; Safari tab and Mac app fall back to an alert (P2, P24) |
| badge | yes | yes | yes | no | part | part | Badging API: installed Chromium desktop apps and iOS Home Screen web apps only |
| openUrl | yes | yes | yes | yes | yes | yes | |
| navigate | yes | yes | yes | yes | yes | yes | Opens a maps site or app |
| steps | yes | yes | no | no | no | no | Android: Health Connect (install from Play on 11–13). iPad reports no step counting |
| motion | yes | yes | yes | no | part | no | iOS Safari needs a motion permission the op doesn't ask for; with no sensor the tilt reading waits forever (P30) |
| pressure | part | yes | yes | no | no | no | Needs a barometer: many mid and low-end Android phones lack one |
| dictate | yes | yes | yes | ? | part | yes | Chrome, Edge, Safari; not Firefox. Android needs a speech service |
| record | yes | yes | yes | no | yes | yes | Mac app has no microphone usage string |
| pickContact | yes | yes | yes | no | part | no | Contact Picker API: Android Chrome only |
| addEvent | yes | yes | yes | part | part | part | Web downloads an .ics file |
| events | yes | yes | yes | no | no | no | No calendar access in browsers |
| unlock | yes | yes | yes | no | no | no | Web could use a platform passkey (P21) |
| pickFile | yes | yes | yes | yes | yes | yes | |
| pickVideo | yes | yes | yes | part | yes | yes | Mac app: files only |
| savePhoto | yes | yes | yes | part | part | part | Web downloads the file |
| fetch | yes | yes | yes | part | part | part | Browsers enforce CORS: hosts without it fail on web, work on phones (P22) |
| tool | yes | yes | yes | yes | yes | yes | Heavy tools slow on low-memory phones |
| shareFile | yes | yes | yes | yes | yes | yes | Web and Mac download |
| paste | yes | yes | yes | ? | part | part | Browsers ask first; Firefox shows a paste button |
| print | yes | yes | yes | ? | yes | yes | Mac app: WKWebView may ignore `window.print()` (P24) |
| pdf | yes | yes | yes | ? | part | part | Web opens print; Save as PDF is one more tap |
| awake | yes | yes | yes | ? | yes | yes | Wake Lock API |
| brightness | yes | yes | yes | no | no | no | No browser API |
| device | yes | yes | yes | part | part | part | Browsers give no model or brand |
| network | yes | yes | yes | part | part | part | Browsers give online/offline; type only on Android Chrome |
| locale | yes | yes | yes | yes | yes | yes | |
| settings | yes | yes | yes | no | no | no | Nothing to open; web gives an unclear error (P30) |
| nfc | part | yes | no | no | part | no | Android: hardware varies. iPhone: reader sheet, foreground. Web NFC: Android Chrome only |
| folder | yes | yes | yes | part | part | yes | Folder picker: Chromium desktop only; Safari, Firefox, Android Chrome, Mac app: WebDAV or Drive |
| ask (op) | yes | yes | yes | yes | yes | yes | Needs the person's AI key and a network |

Ops other than `native` and `ask` are plain TypeScript: the same on every platform, apart from engine differences in dates and number formats (see `docs/design/parity.md`).

### Components

Every component renders on every platform (React Native, react-native-web on web and the Mac app). Only these differ:

| Component | Android | iOS | iPadOS | macOS | Web | Windows | Why |
|---|---|---|---|---|---|---|---|
| DateTimeInput (date and time) | part | yes | yes | yes | yes | yes | Android picks the date only; the time can't be changed (P13) |
| Glass | part | yes | yes | yes | yes | yes | Android: tint, no blur (expo-blur's default method is none) |
| Embed | yes | yes | yes | part | part | part | Browsers can't frame sites that forbid it; phones' WebView can |
| Video, AudioPlayer, Media (HLS `.m3u8`) | yes | yes | yes | yes | ? | ? | HLS in Chrome/Edge desktop unverified |
| TextField | part | part | part | part | part | part | No email, phone, url or one-time-code keyboards and autofill anywhere (P13) |
| Map | part | part | part | part | part | part | One pin only, everywhere (P28) |

### Per device class

| Device class | Runs as | Works | Limited or missing |
|---|---|---|---|
| Flagship Android (Android 15) | native app; Chrome | Every op. NFC, barometer, compass. Health Connect built in. Screen pinning | Exact alarms off by default for new installs (Android 14+); notification permission asked (13+); one-time codes hidden from notification listeners (15); background work at most every 15 min |
| Mid Android (Android 15) | native app; Chrome | Same software as flagship | NFC and barometer depend on model and region: `nfc` and `pressure` must be detected, never assumed. Less RAM for big lists, Embed and heavy tools |
| Low-memory Android 11/12 | native app; Chrome | Most ops. Notifications on without asking; exact alarms allowed | `steps` needs Health Connect installed from Play. Older WebView for Embed. Vendor battery savers kill background work. Large lists and heavy tools slow (E8). NFC and barometer often absent |
| iPhone (iOS 26) | native app; Safari | Every op except below. NFC read (sheet, foreground). Barometer, Face ID. Shortcuts automations (time, arrive, NFC tag, battery level) can open links (P8) | Apps can't read SMS (autofill only) or other apps' notifications; no pinning API (Guided Access by hand); background only when iOS chooses; at most 64 pending notifications and 20 geofences. In Safari: no Web NFC, BarcodeDetector, Contact Picker, Battery, vibrate or folder picker; push only for Home Screen web apps; tab data may be deleted after 7 days unused |
| iPad Pro | native app; Safari | As iPhone, plus the desktop layout. Face ID, barometer, compass | No NFC, no step counting, no haptics; calls only through a paired iPhone; GPS only on cellular models |
| Apple Silicon Mac | Mac app; Safari; Chrome | Web ops, downloads, open panel | Mac app: no Notification API, folder picker, Drive sign-in, camera/microphone/location strings, `utopia://` scheme or file type (P24–P26). Chrome on Mac adds the folder picker and BarcodeDetector. No NFC, compass, barometer, steps, contacts or calendar reading. The iPad build may run here natively (P25) |
| Windows PC | Chrome or Edge (installable) | Web ops; folder picker; Drive; Web Share; badges, share target and file handling once installed | Notifications only while open; no NFC, BarcodeDetector (P20), contacts, calendar, compass, barometer or steps; Windows Hello only through P21 |

## 4. Shell features that differ by platform (they must not)

| Shell feature | How it differs today | Fix |
|---|---|---|
| Google Drive | Connect works on web only. Phones say "web for now". In the Mac app, Google's window opens in the browser and never returns | P15, P16, P26 |
| Folder | Phones: system picker or WebDAV. Chromium desktop: folder picker. Safari, Firefox, Android Chrome, Mac app: WebDAV or Drive only, and the message names only Chrome and Edge | P26 (Mac); label the rest (P1) |
| Reminders and the inbox | Phones: the OS schedules. Web: only while the tab is open; Android Chrome shows nothing; Safari tab and Mac app show an alert. Missed reminders never reach the inbox | P2, P24 |
| Receiving shares | Phones only; JSON files ignored | P19 |
| Scan screen | Phones: native. Chrome on Android and Mac: BarcodeDetector. Windows, Safari, Firefox: a polyfill whose wasm comes from a CDN the content policy likely blocks (no `'wasm-unsafe-eval'`), and never offline. Mac app: no camera string | P20, P24 |
| App `scan` vs shell Scan | The shell scans in some browsers; an app's `scan` refuses in all | P20 |
| One app only | Exit: Face ID or code on phones, code only on web. Pinning: Android pins; iPhone and iPad need Guided Access by hand; web and Mac can't stop closing | P21; pinning stays an OS limit, said plainly |
| Secrets | Keychain/Keystore on phones; plain localStorage on web and Mac | P31 narrows it |
| Data durability | Phones keep it. Browsers may evict; Safari tabs delete after 7 days unused. `persist()` is asked only for audio | P23 |
| Links | `utopia://` opens the phone app; https links always open the web app (its own separate data). The Mac app registers neither | P27, P24 |
| `.utopia.json` files | Install from a picker only; no double-click or "Open in" anywhere | P19, P24 |
| Photos and recordings | Phones: full files in the app folder. Web: photos shrunk into the data, audio in browser cache. Neither syncs | Y10 |
| Date-and-time fields | Android sets the date only | P13 |

## 5. Gaps, ranked by value to "build any app"

"Needed by" estimates how many common app types need it (most, many, some, few). Effort: S about an hour, M half a day, L a day or more.

| # | Gap | Needed by | Effort | Task |
|---|---|---|---|---|
| 1 | Reminders that repeat, cancel and arrive on every platform | most (tasks, habits, calendar, bills, medicine, workouts) | M | P2 |
| 2 | Recurring dates in formulas | many (tasks, bills, subscriptions, chores) | S | P3 |
| 3 | App schedules (daily reset, weekly rollover) | many (habits, budgets, streaks, chores) | M | P4 |
| 4 | Data that survives on the web | all apps used in a browser | S | P23 |
| 5 | Notification buttons (Done, Snooze) | many (tasks, habits, medicine) | M | P5 |
| 6 | Home-screen widgets on phones | many (habits, budget, countdowns, tasks) | L + M | P17, P18 |
| 7 | Input variants; Android date-time | many forms (contacts, bookings, CRM) | S | P13 |
| 8 | Media that syncs | many (journal, recipes, inventory) | L | Y10 (planned) |
| 9 | Drive on phones and Mac | everyone on the folder model | M + M + L | P15, P16, P26 |
| 10 | Share into Utopia everywhere; open app files | some (reading list, notes, recipes, bookmarks) | M | P19 |
| 11 | Barcode scan in browsers | some (inventory, books, pantry, shopping) | M | P20 |
| 12 | HTTP beyond GET, per-app keys | some (integrations, trackers, logging to a service) | M | P22 |
| 13 | Workflow triggers and steps | some (cross-app automation) | M | P7 |
| 14 | Action links (Shortcuts, Tasker, NFC) | few apps, but gives iPhone every Shortcuts trigger at no background cost | M | P8 |
| 15 | Mac app parity | everyone on a Mac | S + M | P25, P24 |
| 16 | Map with many pins | some (travel, places, field visits) | M | P28 |
| 17 | Links open the installed app | everyone who shares on phones | M | P27 |
| 18 | Background runs on phones | few (exact times come from P2) | L | P6 |
| 19 | Health beyond steps | some (workouts, sleep, weight) | L | P29 |
| 20 | Web biometric unlock | few (journals, one-app lock) | S | P21 |
| 21 | Web sensor fixes | few | S | P30 |
| 22 | Web secrets wrapped | everyone with a key on web | S | P31 |
| 23 | Place triggers | few | L | P9 |
| 24 | Battery and network triggers | few | M | P10 |
| 25 | NFC write and tag trigger | few | M | P11 |
| 26 | One-time codes from SMS | few (no Utopia accounts; apps that collect codes) | M | P14 |
| 27 | Notification-received trigger | few, Android only | L | P12 |
| 28 | Roles in shared spaces | some team apps | L | P32 (after Y13) |

Won't do: sending email, SMS or push to other people (needs a server), payments, SQL sources, server-side code, reading SMS on iOS, a notification listener on iOS.

## 6. Proposed tasks

Native modules also touch `app.json`, `package.json` and the lock file: every such task is in the device lane, so they never run together. Each needs O5 (rebuild) before it can be checked on a phone.

Board lines for TASKS.md:

```text
- [ ] **P2** Reminders that repeat, cancel and always arrive · device · M
- [ ] **P3** Recurring dates in formulas · package · S
- [ ] **P4** App schedules and one headless runner · package + flows · M
- [ ] **P5** Notification buttons that run an app action · device + shell · M · after P2, P4
- [ ] **P6** Background runs on phones · device + flows · L · after P4
- [ ] **P7** Workflow triggers and steps · flows + apps · M · after P4
- [ ] **P8** Action links for Shortcuts, Tasker and NFC tags · device + flows · M · after P4
- [ ] **P9** Place triggers: arrive and leave · device + flows · L · after P6, P7
- [ ] **P10** Battery, charging and network triggers · flows · M · after P7
- [ ] **P11** NFC: write tags; a tag runs an action on Android · device · M · after P8
- [ ] **P12** Notification-received trigger (Android only) · device + flows · L · after P7
- [ ] **P13** Inputs and renderer parity · renderer + package · S
- [ ] **P14** One-time codes from SMS on Android · device + package · M · after P13
- [ ] **P15** Google Drive on iPhone and iPad · sync + settings + device + storage · M · needs O1
- [ ] **P16** Google Drive on Android · sync + device · M · after P15 · needs O1
- [ ] **P17** Home-screen widget on iPhone and iPad · device + flows · L
- [ ] **P18** Home-screen widget on Android · device + flows · M · after P17
- [ ] **P19** Share into Utopia from anywhere; open app files · ci-docs + shell + device · M
- [ ] **P20** Barcode and QR scanning in the browser · device + renderer + ci-docs · M
- [ ] **P21** Face ID, Touch ID and Windows Hello on the web · device + settings · S
- [ ] **P22** HTTP beyond GET, with per-app keys · package + device + storage · M
- [ ] **P23** Web storage the browser won't delete · storage + shell · S
- [ ] **P24** Mac app: permissions, links, files, notifications, print · ci-docs · M · after P2
- [ ] **P25** Mac app: the iPad build or the web wrapper · research · S
- [ ] **P26** Mac app: Google Drive and a real folder · ci-docs + sync · L · after P25 · needs O1
- [ ] **P27** Links open the installed app · ci-docs + device · M · needs O3
- [ ] **P28** Map with many pins · renderer + package · M
- [ ] **P29** Health data beyond steps · package + device · L
- [ ] **P30** Web sensor fixes: motion, compass, settings · device · S
- [ ] **P31** Web secrets under a non-extractable key · storage · S
- [ ] **P32** Roles in shared spaces · sync + package · L · after Y13 · needs O2
```

### P2 · Reminders that repeat, cancel and always arrive
Wave 5 · Lane device · Size M · Needs O5 to check on phones
- **Do:**
  - `notify` args gain `id` (the same id replaces), `repeat` (`day`, `week`, `month`, `year`, or weekdays like `["mon","thu"]`) and `cancel: "<id>"`; it returns the id. Phones: expo-notifications daily, weekly and calendar triggers. iOS keeps only the soonest 64 pending: keep the full list in `utopia:reminders`, schedule the soonest, top up on open.
  - A repeating reminder keeps its clock time wherever the device goes (09:00 stays 09:00 after a flight). An app ties one to a zone, such as a meeting, with `"zone": "Asia/Kolkata"`. One-time reminders and snoozes are moments ([ADR 0133](../decisions/0133-a-reminder-keeps-its-wall-time.md)).
  - Android 13+: ask for notifications at the first `notify`. Android 14+: if exact alarms aren't allowed, schedule anyway (may be late) and say so once, with a button to the system switch.
  - Web: show through the service worker's `showNotification` (Android Chrome refuses `new Notification`); timers while the tab is open; on open, anything missed goes to the inbox with its time. Every fired reminder lands in the inbox on every platform.
  - The Features page row tests a repeat and a cancel.
- **Done when:** tests (mocked expo-notifications, fake timers) for replace by id, each repeat kind, cancel, the 64 cap and web catch-up; a repeat fires on the Android emulator.

### P3 · Recurring dates in formulas
Wave 5 · Lane package (with `packages/runtime/functions.ts`) · Size S
- **Do:** `nextDate(date, every, from?)` (`every`: day, week, month, year, `"2 weeks"`, or a weekday list), `startOf(date, "week"|"month"|"year", weekStart?)` (a week starts on the person's first day, Sunday unless chosen; `weekStart: "Mon"` pins it), `weekday(date)`, `formatDate(date, "short"|"long"|"time")`, all in local time; month ends clamp (31 Jan + 1 month = end of Feb). A line each in the `SYSTEM` prompt and the README.
- **Done when:** tests under three time zones, across a daylight-saving change and a leap day.

### P4 · App schedules and one headless runner
Wave 5 · Lanes package + flows · Size M
- **Do:**
  - Optional `utopia.schedule`: `[{"run": "<action>", "every": "hour"|"day"|"week"|"month", "at": "HH:MM", "days": ["mon"]}]`, with the full new-field set (type, check, allowed keys, prompt line, README, test). `check()` refuses a `run` that isn't an action or that calls a native op needing a screen (pickers, scan, dictate, unlock).
  - Install and the app page list each entry in words ("Runs Reset day every day at 00:00").
  - `packages/runner/headless.ts`: runs one action of an installed, consented app without its screen: `AppRuntime` over saved data, saves through `library.save`, natives through `gate()`, refusing ones that need a screen. P5–P8 reuse it.
  - `packages/runner/schedule.ts`: at start and on each return to the foreground, runs each entry due since its last run once (never a backlog); runs go to the workflow run list, failures to the inbox. Started from `startFlows()`. Same on every platform; while Utopia is closed nothing runs until P6.
- **Done when:** tests for due and not due, one catch-up after days away, daylight saving, a refused native, and a failing action that leaves data as it was.

### P5 · Notification buttons that run an app action
Wave 5 · Lanes device + shell · Size M · After P2, P4 · Needs O5
- **Do:** `notify` args `buttons: [{"label": "Done", "run": "<action>"}]` (up to 3) and `data` (becomes `$event`); `run` must be an action of the same app. Phones: one expo-notifications category per button set; the response listener in `_layout.tsx` runs the action through P4's runner and opens the app only when the button says `open: true`. Web: the service worker shows `actions` where supported (Chromium); elsewhere a tap opens the app. The inbox entry carries the same buttons on every platform.
- **Done when:** tests for routing (right app, right action, once; an unknown action refused and logged); simulator and emulator screenshots of the buttons.

### P6 · Background runs on phones
Wave 5 · Lanes device + flows · Size L · After P4 · Needs O5
- **Do:** add `expo-background-task` and `expo-task-manager` (`npx expo install`). One task, defined at module top level, that loads storage and runs due schedules (P4) and time workflows (P7). Ask for 15 minutes: Android runs it at least that far apart; iOS runs it when the system chooses (often hours, never after the app is swiped away). Settings says this plainly and points to reminders (P2) for exact times. Web, Mac and Windows: catch-up on open only, said the same way.
- **Done when:** a unit test of the task body; a forced run on the Android emulator (`adb shell cmd jobscheduler run -f`); iOS listed as manual (simulators have no background tasks).

### P7 · Workflow triggers and steps
Wave 5 · Lanes flows + apps (`apps/workflows.utopia.json`) · Size M · After P4
- **Do:** a rule may say `when`: `added` (today's `on`, the default), `changed` (optional `field` and `is`), `removed`, or `time` (`every`, `at`, as P4). `then` may also be `run: "<app>/<action>"` (opted-in apps only, through P4's runner) or `set: {"field": "value"}` on the triggering item. Old rules keep working unchanged. The Workflows app's editor offers the new choices.
- **Done when:** a test per trigger and step; the existing flow tests pass unchanged; a synced change still fires nothing.

### P8 · Action links for Shortcuts, Tasker and NFC tags
Wave 5 · Lanes device + flows · Size M · After P4
- **Do:** `utopia://run/<app>/<action>?k=v` and `<web host>/run/<app>/<action>?k=v` (query becomes `$event`), in a new `src/app/run.tsx`. A per-app switch "Links can run actions", off by default, beside the workflow switch in Your data; the first run of each action asks once. Runs through P4's runner and shows a toast; never from inside an Embed. README: calling it from iOS Shortcuts automations (time of day, arrive or leave, NFC tag, battery level) and from Tasker or MacroDroid.
- **Done when:** tests for parsing, the switch, the first-run question and a refused unknown action; a link opened on the Android emulator (`adb shell am start -d`) and the iOS simulator (`xcrun simctl openurl`).

### P9 · Place triggers: arrive and leave
Wave 5 · Lanes device + flows · Size L · After P6, P7 · Needs O5
- **Do:** workflow `when: "place"` with `lat`, `lng`, `radius` (100 m or more) and `on: "arrive"|"leave"`. expo-location geofencing with a top-level TaskManager task; background location asked only when the first place rule is saved, in plain words; the app.json background-location flags. iOS watches at most 20 places: refuse the 21st with a message. Web, Mac, Windows: no (P1 label); on iPhone the README offers P8 with Shortcuts' Arrive.
- **Done when:** tests for the place list (add, remove, cap); simulated moves on the iOS simulator (`xcrun simctl location`) and the Android emulator (`adb emu geo fix`) fire the rule.

### P10 · Battery, charging and network triggers
Wave 5 · Lane flows · Size M · After P7
- **Do:** `when: "battery"` (`below` or `above` a percent, or `charging: true|false`) and `when: "network"` (`online`, `offline`, `wifi`). Listeners while Utopia runs (expo-battery, expo-network; web: online and offline events, Battery API in Chromium only), checked again on each background run (P6) and on open. Fires on crossing, not on every reading.
- **Done when:** tests with mocked listeners for crossing, no repeat while it stays below, and a browser without the Battery API.

### P11 · NFC: write tags; a tag runs an action on Android
Wave 5 · Lane device · Size M · After P8 · Needs O5
- **Do:** `nfc` args `write: "<text or url>"` (Android, iPhone; web: Android Chrome's `NDEFReader.write`). An Android intent filter for NDEF `utopia://run/...` URIs, so a tag written that way opens Utopia and runs the action through P8 (same consent), even when Utopia is closed. iPhone reads such tags only in the foreground: the README offers Shortcuts' NFC automation with P8's link. iPad, Mac, Windows: no.
- **Done when:** tests for the write args and the intent URI; real-tag checks listed as manual (no emulator fakes NFC).

### P12 · Notification-received trigger (Android only)
Wave 5 · Lanes device + flows · Size L · After P7 · Needs O5
- **Do:** a local Expo module `modules/utopia-notices` (like `modules/utopia-pin`) with a NotificationListenerService. Workflow `when: "notification"` with `from` (one app) and `contains`; the item carries `title` and `text` only, kept no longer than the run. The person grants access in Android's special-access settings; Utopia links there. Android 15 hides one-time codes from such listeners: say so. iOS, web, Mac, Windows: no such API.
- **Done when:** tests for matching and per-source opt-in; an emulator check with `adb shell cmd notification post`.

### P13 · Inputs and renderer parity
Wave 5 · Lanes renderer + package (prompt line) · Size S
- **Do:** TextField variants `email`, `phone`, `url`, `code`, with the matching keyboard and autofill hint (`one-time-code` on iOS and web, `sms-otp` on Android, so the system offers codes it sees; iOS apps can't read SMS). DateTimeInput on Android: date, then time, for date-and-time fields. Glass on Android: real blur where expo-blur supports it, else the tint, documented. Prompt and README lines.
- **Done when:** renderer tests for each variant's props and the Android date-then-time sequence; screenshots on web and an Android emulator.

### P14 · One-time codes from SMS on Android
Wave 5 · Lanes device + package · Size M · After P13 · Needs O5
- **Do:** native op `smsCode` under a new permission `sms` (full new-field set), through a local module `modules/utopia-sms` on Google's SMS User Consent API: the person approves one incoming message and the op returns its 4–10 character code. No READ_SMS. Waits up to 5 minutes; a message that arrived earlier isn't seen; senders in contacts are skipped (Google's rules). A `code` field may offer it. iOS: no (P13's autofill). Web: no (WebOTP only takes codes bound to Utopia's own domain). Mac, Windows: no.
- **Done when:** tests with the module mocked; on the Android emulator, `adb emu sms send` delivers a code and the op returns it after the consent tap.

### P15 · Google Drive on iPhone and iPad
Wave 5 · Lanes sync + settings + device (app.json) + storage · Size M · Needs O1 (iOS client id), O5
- **Do:** `expo-auth-session` (`npx expo install`) with PKCE and the iOS client id, redirecting on its reversed-client-id scheme (an app.json URL type). Scope `drive.file` only. Access token in memory; refresh token in the Keychain (`secrets.ts`, new name `drive`), never synced. On phones `openFolder` uses `driveStore` when Drive is on, as on web. Settings shows Connect on iPhone and iPad.
- **Done when:** tests with a mocked token endpoint (first connect, silent renew, revoked token); with no client id Settings says what's needed; the live check is listed for after O1.

### P16 · Google Drive on Android
Wave 5 · Lanes sync + device · Size M · After P15 · Needs O1 (Android client id with the APK's signing fingerprint), O5
- **Do:** Google turns off custom-scheme redirects for new Android OAuth clients, so use Google's AuthorizationClient for `drive.file` through a local module `modules/utopia-google`; it returns an access token and renews without a window once granted. Same `driveStore`, same Settings control.
- **Done when:** tests with the module mocked; the emulator check with a Google account listed as manual until O1.

### P17 · Home-screen widget on iPhone and iPad
Wave 5 · Lanes device + flows · Size L · Needs O5
- **Do:** `expo-widgets` (`npx expo install`). One widget showing pinned apps' numbers from `widget()` in `home.ts`: small one app, medium two, large four; a tap opens `utopia://app/<id>`. Each save of a pinned app with a widget calls `updateSnapshot` with plain props (debounced). No app code runs in the widget.
- **Done when:** a test that the snapshot matches `widget()`; simulator screenshots of the three sizes in light and dark.

### P18 · Home-screen widget on Android
Wave 5 · Lanes device + flows · Size M · After P17 · Needs O5
- **Do:** turn on expo-widgets' Android support (`enableAndroid`, Jetpack Compose) with P17's props. If it isn't usable in SDK 58, stop and report.
- **Done when:** emulator screenshots, the low-memory profile included.

### P19 · Share into Utopia from anywhere; open app files
Wave 5 · Lanes ci-docs + shell + device (app.json) · Size M · Needs O5 for phones
- **Do:** web manifest (`scripts/pwa.mjs`): `share_target` to `/share` (text and links by GET; files by POST, kept by the service worker and passed on) and `file_handlers` for `.utopia.json` (installed Chromium desktop). Phones: expo-share-intent also accepts `application/json` (Android) and files (iOS activation rule). A `.utopia.json` goes to the install screen, anything else to `/share`. Safari has no share target: label it.
- **Done when:** a test for the manifest and the routing; Playwright drives the GET share path; an emulator check shares a file.

### P20 · Barcode and QR scanning in the browser
Wave 5 · Lanes device + renderer + ci-docs · Size M
- **Do:** `scan` on web opens an in-page camera sheet (expo-camera's `CameraView`, as the shell's Scan screen does). Where BarcodeDetector is missing (Windows, Safari, Firefox), bundle the polyfill's wasm with the build instead of the CDN and allow `'wasm-unsafe-eval'` in the content policy, so it works offline. The Mac app follows after P24's camera permission.
- **Done when:** Playwright with a fake camera (Chromium `--use-file-for-fake-video-capture`, a QR clip) scans a code, once with the native detector and once with it removed.

### P21 · Face ID, Touch ID and Windows Hello on the web
Wave 5 · Lanes device + settings · Size S
- **Do:** on the web, `unlock` and the one-app exit check use a platform passkey made on first use (WebAuthn, `userVerification: "required"`, no server: it proves presence on this device and nothing more). Where there is none (the Mac app's web view, browsers without a platform authenticator), the code works as today.
- **Done when:** tests with a mocked `navigator.credentials`; manual checks in Safari on a Mac and Edge on Windows listed.

### P22 · HTTP beyond GET, with per-app keys
Wave 5 · Lanes package + device + storage · Size M
- **Do:** `fetch` args `method` (GET, POST, PUT, PATCH, DELETE), `body` (JSON), `headers` (only `accept` and `content-type`) and `key: "<name>"`, sent as a bearer token. The person types keys in the app's menu; they're kept per app through `secrets.ts`, never in the file, data, history, snapshot or log. Install says "can send data to <host>" for any app that uses a method other than GET. Browsers enforce CORS: a host that doesn't allow it fails on web and the Mac app with a plain message; P1 labels it.
- **Done when:** tests for the gate per method, key injection, keys absent from snapshots, and the CORS message.

### P23 · Web storage the browser won't delete
Wave 5 · Lanes storage + shell · Size S
- **Do:** ask `navigator.storage.persist()` at the first save; Settings shows whether storage is persistent and the space used (`estimate()`). In a Safari tab (not a Home Screen app), a one-time banner: Safari may delete Utopia's data after 7 days without a visit; add it to the Home Screen or connect a folder.
- **Done when:** tests for when the banner shows; a WebKit run through Playwright.

### P24 · Mac app: permissions, links, files, notifications, print
Wave 5 · Lane ci-docs (`scripts/mac.sh`, `desktop/mac/`) · Size M · After P2
- **Do:** Info.plist usage strings for camera, microphone, location and speech; media capture granted to the app's own pages only. Register `utopia://` and `.utopia.json` and hand both to the open screen. A small script bridge: scheduled notifications through the system's notification centre (P2's web path uses it when present, so reminders fire with the window closed) and `window.print()` through the web view's print operation.
- **Done when:** `scripts/mac.sh` builds; manual checks listed (camera prompt, a link, a double-clicked file, a reminder after quitting).

### P25 · Mac app: the iPad build or the web wrapper
Wave 5 · Lane research (writes only `docs/design/`) · Size S
- **Do:** check whether the iPad build runs on Apple Silicon Macs ("Designed for iPad") from a local Xcode build, what signing it needs, and which native ops work there (camera, location, notifications, files, Keychain; not NFC or health). Compare with the wrapper plus P24 and P26. Recommend one.
- **Output:** `docs/design/mac.md`. No code.

### P26 · Mac app: Google Drive and a real folder
Wave 5 · Lanes ci-docs + sync · Size L · After P25, only if the wrapper stays · Needs O1
- **Do:** Drive sign-in through the system's web authentication session (PKCE, a client id the owner makes for it), the token handed to the page in memory. A folder chosen with the open panel and kept as a security-scoped bookmark, offered to `store.web.ts` as a `Store` over the script bridge when present.
- **Done when:** a test of the bridge `Store` with a fake bridge; manual checks listed.

### P27 · Links open the installed app
Wave 5 · Lanes ci-docs + device (app.json) · Size M · Needs O3 (Apple team id), O5
- **Do:** Android App Links (`intentFilters` with `autoVerify` for `/open` and `/app/*` on the web host; `assetlinks.json` written by the Pages build from a configured signing fingerprint) and iOS Universal Links (`associatedDomains`; `apple-app-site-association` with a configured team id). With the values empty, nothing changes.
- **Done when:** tests for the generated files; `adb shell pm get-app-links` shows the host verified on the emulator after O5.

### P28 · Map with many pins
Wave 5 · Lanes renderer + package (prompt line) · Size M
- **Do:** Map takes `data` (a list) with `latKey`, `lngKey` and `titleKey`, fits every pin, and a tap on a pin sends an action with its item. Same OpenStreetMap tiles under the app's hosts; attribution kept.
- **Done when:** renderer tests for the bounds and the tap event; screenshots at 390 and 1440 px.

### P29 · Health data beyond steps
Wave 5 · Lanes package + device · Size L · Needs O5
- **Do:** permission `health` and native op `health` (`type`: steps, distance, sleep, heartRate, weight, workouts, activeEnergy; `days`). Android: Health Connect record types (on Android 11–13 installed from Play; say so). iPhone: HealthKit through `@kingstinct/react-native-healthkit` (check SDK 58 support first; else stop and report). iPad: only where iPadOS has HealthKit; check. Web, Mac, Windows: no. `steps` stays as is.
- **Done when:** tests with both modules mocked; checks with sample data on the iOS simulator and the Android emulator.

### P30 · Web sensor fixes: motion, compass, settings
Wave 5 · Lane device · Size S
- **Do:** `motion` on web asks for motion access first (iOS Safari needs it) and gives up after 3 s with "no motion sensor here" (today the tilt reading waits forever on a desktop). `heading` on web from `deviceorientationabsolute` (Android Chrome) or `webkitCompassHeading` (iOS Safari). `settings` on web says plainly there's nothing to open.
- **Done when:** tests with mocked events for each case, no events included.

### P31 · Web secrets under a non-extractable key
Wave 5 · Lane storage · Size S
- **Do:** on the web, secrets are encrypted with an AES-GCM key created non-extractable and kept in IndexedDB, decrypted into memory at start (boot already waits for storage). A copied localStorage or export no longer shows them; code running in the page still could, and Settings says so. Plain values move over once.
- **Done when:** tests for the move, a round trip, and cleared site data giving empty secrets with a clear message.

### P32 · Roles in shared spaces
Wave 5 · Lanes sync + package · Size L · After Y13 · Needs O2
- **Do:** a shared space has members with a role: owner, editor or viewer. Editors sign their changes with a per-device key the owner added; every device ignores changes without a valid editor signature; viewers get the read key only. The app page shows who can change what.
- **Done when:** tests for an accepted edit, a refused viewer edit and a removed editor.

## Sources

Platform limits checked on 2026-12-07; items marked ? above still need a device check.

- SMS User Consent and SMS Retriever: [Google, SMS User Consent overview](https://developers.google.com/identity/sms-retriever/user-consent/overview), [choose an API](https://developers.google.com/identity/sms-retriever/choose-an-api)
- iOS one-time codes (the system offers the code; the app sets the field type): [Apple, one-time codes](https://developer.apple.com/documentation/security/one-time-codes), [UITextContentType.oneTimeCode](https://developer.apple.com/documentation/uikit/uitextcontenttype/onetimecode)
- WebOTP, Chromium on Android only: [MDN, WebOTP API](https://developer.mozilla.org/en-US/docs/Web/API/WebOTP_API)
- Background tasks (Android 15 min; iOS system-chosen, stops after swipe-away, not on simulators): [Expo SDK 58 background-task](https://docs.expo.dev/versions/v58.0.0/sdk/background-task/)
- Widgets (iOS stable; Android opt-in): [Expo SDK 58 widgets](https://docs.expo.dev/versions/v58.0.0/sdk/widgets/)
- Google OAuth on Android (custom schemes off by default; AuthorizationClient for Drive): [Google Developers Blog](https://developers.googleblog.com/en/improving-user-safety-in-oauth-flows-through-new-oauth-custom-uri-scheme-restrictions/), [Android, authorize access to Google user data](https://developer.android.com/identity/authorization)
- Exact alarms denied by default on Android 14: [Android 14 behaviour changes](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms)
- Android 15 hides one-time codes from notification listeners: [Android Authority](https://androidauthority.com/android-15-sensitive-notifications-3416414)
- Web Share Target (installed apps; Chrome Android 76+, desktop 89+): [Chrome for Developers](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target)
- Web push only for Home Screen web apps on iOS: [WebKit, Web Push for Web Apps on iOS and iPadOS](https://webkit.org/?p=13878); notification buttons not shown on iOS (developer reports): [Apple Developer Forums](https://developer.apple.com/forums/thread/726793)
- Safari's 7-day limit on script-written storage and the Home Screen exception (partly community-reported): [web.dev, storage for the web](https://web.dev/articles/storage-for-the-web), [Apple Developer Forums](https://developer.apple.com/forums/thread/710157)
- Notification API missing in WKWebView (developer reports): [Apple Developer Forums](https://developer.apple.com/forums/thread/728537), [WebKit bug 247315](https://bugs.webkit.org/show_bug.cgi?id=247315)
- BarcodeDetector (Chrome on macOS, Android, ChromeOS; not Windows; Safari behind a flag): [MDN, Barcode Detection API](https://developer.mozilla.org/docs/Web/API/Barcode_Detection_API)
- Web NFC (Chromium on Android only): [MDN, NDEFReader](https://developer.mozilla.org/en-US/docs/Web/API/NDEFReader)
- Geofencing (iOS 20 regions, Always permission): [Expo SDK 58 location](https://docs.expo.dev/versions/v58.0.0/sdk/location/)
- Shortcuts automations (time of day, arrive, NFC, battery level): [Apple, Shortcuts user guide](https://support.apple.com/guide/shortcuts/apdfbdbd7123/)
- Step counting reported unavailable on iPad: [Apple Developer Forums](https://developer.apple.com/forums/thread/113666)
- From the code (no web check needed): web barcode polyfill fetches its wasm from a CDN (`zxing-wasm`), the content policy in `scripts/pwa.mjs`, expo-blur's Android default (`none`), expo-audio's background playback default (on).

## Add/edit forms

A screen with surfaceId `add` or `edit` whose root Column holds a `save` Button is drawn as a form (`src/renderer/form.tsx`): one centred column (max 680), sentence-case labels, Save and Cancel in one row (sticky on a phone), a mic on dictate-able long text, markdown long text through the shared RichText editor, and "Remove ..." buttons hidden while there is nothing to remove. No app needs its own layout; `DateTimeInput.quick` controls the Today/Tomorrow/Next week chips.

Platform checks in the form go through `isWeb()` (packages/device/platform), never a new `Platform.OS`.
