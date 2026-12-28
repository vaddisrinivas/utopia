# ADR 0174: the shell downloads the rest, signed

- Status: Proposed (the owner asked for the shell's update part in 2.8.8 and approved the `expo-updates` 58.0.25 download on 2026-12-24; keys, hosting and the run below are open)
- Date: 2026-12-24
- Related: ADR 0017 (signed tool index), 0076 (bootstrap), 0090 (core freeze), 0172 (held devices), 0173 (only 2.8.8 and later sync)
- Labels: **run** = shown by a command; **read** = in source or documents; **guess** = neither

## Promise

1. A new version arrives by itself and is used at the next start. A new install is needed only for new native code.
2. The first start after an install needs a connection once: it fetches the newest signed version before anything opens the person's data. From then on Utopia opens without a network or a server, with the last good version. Every shell carries a whole copy.
3. Only code signed by the publisher runs. A half or changed download is never used.
4. No server can bring a device back to an older version than the one it runs. A **new install** can be given an older signed version, as long as it is newer than its built-in copy and its certificate is valid.
5. Code that is too old for the data on the device writes nothing, says so and looks for an update.
6. A bad update is cured by a newer one, never by going back over a changed format.
7. An expired certificate stops updates, never the app. Updates go on once it is renewed.
8. Our service sets no id and logs none. What Expo's client sends by itself is listed under Privacy.

**Not promised in this version:** a page of its own when Utopia dies at every start, a notice when updates are held back. Both can come by update, but a page against dying at start helps only if it arrived **before** the bad update: it takes the same download as the fix.

**Who could break it:** the holder of a signing key; the owner, by losing the root key or by writing a new form one release too early; Expo, by changing its client; Apple or Google, by their rules.
**Months offline:** nothing expires on the device. It opens, works, and takes the newest update once online. The last good update of each shell number stays online for good, so a device that was off for two years still finds one.
**Growth:** about 115 to 135 lines in the shell, 120 in a script, and one more key to look after. Nothing grows per update on the device: Expo keeps the running update and by default two older ones (read).

## First start after an install

Decided by the owner, 2026-12-24.

- **Gate, not a second program.** The shell carries the whole copy. While Utopia runs that copy and no signed update has drawn a screen on this device, the start draws one screen and runs nothing: the screen for a held device (`src/shell/held.ts`), with one more state. A separate small download page was weighed: it needs a second entry point and build, and every later failure of an update would fall back to that page instead of an app.
- **The store keeps the promise, not only the screen.** While the gate is on, the store refuses every write of a value, by the same bolt as for too-new data, so no background run, widget, reminder or native module's handler changes anything. Removing and the marks of a lock or an erase pass. Background runs ask the same question and do nothing.
- **What opens the gate:** a signed version for this shell, downloaded, started and drawn. The mark is `utopia:fetched`, the shell's number. A first update that dies before its screen leaves the gate on. After the mark, a failed update falls back as Expo does, and the gate never returns for this shell. A new shell number asks again.
- **No network, no server, no space, a broken download, an unsigned or wrong answer:** the same screen, one sentence that the data is safe on the device, and "Try again". Closing and opening again shows it again. Expo keeps the files that arrived whole; a file cut in the middle starts from zero.
- **So every shell is published.** A shell with no update of its own for its number stays on the gate: publishing the same commit is part of releasing it.
- **Updates off** (a fork, or today's build without an address and a certificate): no gate.
- Nothing deletes, resets or overwrites data that can't be opened: it stays and the screen says so.
- The web is fetched from the network anyway.
- **The Mac has its own gate** (bfd56bdbd), for a build with site keys. It differs from the phones:
  - It opens when the signed build is fetched and verified, not after that build has drawn a screen.
  - A new signed build has to draw a screen and stay up 10 seconds. One that doesn't within a minute, whose page dies twice, or that ends two launches before that, is not used again: the last good build, kept beside it, runs until a newer one is published. A launch the person ends counts as one of the two unless something had been drawn, and a newer build is fetched only once the one on screen has proved itself or given way (changed 27 December; before, the Mac kept starting the bad one). Only the build this Mac remembers as good may be older than the newest taken; a server can't offer it. The data guard below holds for it too.
  - Every release must publish a signed `site.json` dated after the app's commit, or new installs stay on the gate.

## Release steps

In this order, from one commit:
1. Build the shells.
2. Phones: publish a signed update for each shell number (`ios-1`, `android-1`).
3. Mac, when site keys are set: sign and publish `site.json`, dated after the app's commit.
4. Try a new install of each before giving it out: it must pass the first start.
5. Before any update is published: it has been started to its first screen as a finished build on Android and on iPhone, coming from the version before it. The release script refuses otherwise (**to write**: before the first update, not needed for launch).

## Known limit

Accepted 2026-12-24. After a download that was interrupted, an update that crashes before its first screen makes Expo fail to start the last good one: Utopia closes once or twice, then opens the copy it was installed with (seen on the Android emulator). The data stays, the guard below still holds for that copy, and the next good update puts it right. Without an interrupted download before it, the last good version opens.

## Context

Each change to Utopia needs a new install today, apart from tools and catalog apps. The Mac app does fetch its web part, but checks no signature.

## Decision

### Phones
`expo-updates` 58.0.25 (MIT), our address, checked at start, used at the next start, unsigned updates refused. `runtimeVersion` is set by hand per platform (`ios-1`, `android-1`) and goes up only for native code. A test compares a stored hash of the native inputs and fails if they change without a new number.

The address comes from `brand.json` through `plugins/updates.js`. Only if that fails: `app.config.ts`, with the owner's entry in `core-allow.yaml`. A fork without its own certificate has updates off.

### Only what changed
Decided by the owner, 2026-12-24: updates are all-or-nothing, simple and send only the difference.

- **All or nothing:** expo-updates runs a version only when every file is there and matches its signed hash. A broken-off fetch leaves the running version as it is.
- **Files already on the device aren't fetched again.** They are named by their hash.
- **The code bundle may come as a patch** (bsdiff, built into expo-updates; the setting is on for both platforms). The patched file must match the hash in the signed manifest. A patch that doesn't fit, or for another starting version, is dropped and the whole file is fetched.
- A server that serves only whole files stays correct: the patch server can follow after launch.

### Mac and web
The Mac gets one signed list, `site.json`, built by MACSIGN (row 426), which lands on its own. We agreed on one form:

- `{"body": "<base64 JSON>", "signature": {...}}`, signed with `packages/spec/sign.ts`, no RSA. CryptoKit accepts this signature and refuses a changed one (**run**, throwaway key).
- The body holds `v`, `at`, `version`, `build`, `shell` (the app shell it needs) and a SHA-256 and size per file. `at` only goes up.
- The app holds two public keys: a web key of its own and an offline spare that can retire it (keys.md).
- Any later Mac feature here (small group, stop) is a field in this list, not a second list.
- The site is built in CI, where the key never is (**read**). How the list gets signed is in keys.md. Until a signed list is online, Macs stay on their built-in copy.

The web needs no updater. The two guards below run there too.

### The data guard: one number, and one rule for releases

There are guards already (**read**): sync content `v` 4 (`crdt.Newer`), backups `v` 1, and `dataVersion` for each app's data. None covers this device's own store as a whole.

**The rule: read first, write one release later.** One release learns to read a new form, a later one starts to write it. So the copy from the release before can read what is there.

- `utopia:floor` in the store is the form the data has. The constant `READS` in the code is the newest form that code can read.
- **Missing** means 1. **Damaged**, or anything that isn't a whole number, counts as too new: nothing is written and the screen says that the number can't be read.
- 2.8.8 only: data written by older versions gets no runs of its own before this release (owner, 2026-12-24). Nothing removes it.
- It lives with the data. On the web that is IndexedDB, not localStorage, so one can't be lost without the other.
- **Raising:** floor first, then the change. After a kill in between, the floor is 2 and the data still in form 1. New code therefore recognises the form from the data itself, never from the floor. A test kills it at each step.
- **After several skipped releases** the copy Expo falls back to can be much older than the release before. So an update raises the floor only once it has drawn its first screen in an **earlier** start; from then on Expo no longer goes back from it (read). Until then it reads the old form and writes it.
- **If `floor > READS`** the start runs nothing and one screen shows: "Your data here comes from a newer Utopia. It is safe. Utopia is looking for the update." with Try again.
- **Where:** one more state in `src/shell/held.ts`, which already makes a start run nothing and draw one screen for a locked or erased device. The layout asks it already, so no frozen file changes and no conditional load is needed. A lock or an erase comes first, so this screen never goes around them.
- **A second bolt in the store:** with `floor > READS` it refuses every write of a value. Two things pass: removing keys, and the marks a lock or an erase writes (the orders and progress kept by `packages/native/erase.ts` and `packages/device/orderRounds.ts`; the code gets one named list, and a test erases a device with floor 99).
- **Work without a screen** (`backgroundRun`, place rules) asks only `heldBy()` today (`packages/runner/background.ts`, `geofence.ts`). With writes refused, "already ran" can't be saved, so a schedule could send the same message at every wake-up. Both therefore ask one shared question: locked, erased or too new. The test with floor 99 must also show that nothing goes **out**.
- **Not covered by the bolt:** secrets, which live in the Keychain or Keystore (`packages/net/secrets.ts`), and the web's copying of old keys at start, which changes no form.
- **Browser tabs:** each save already runs under one Web Lock (`packages/sync/storage/kv.ts`, `later` and `land`). The floor is raised under that lock and `land` reads it there. An older tab with this guard can't write afterwards. A tab older than 2.8.8 has no guard; it goes on until it is reloaded.
- If the store can't be opened, today's behaviour stays: the start reports it. The guard adds nothing there.

**One check for all:** the release check compares `READS` and the form written with the last release. It refuses a lower `READS`, and a written form the last release can't read. Phones, web, Mac and store builds are made from the same commit, so one check covers them.

**No update may change a stored or synced form** until both open cases below (a shared app that still sends the old form, and edits made before a device meets the newer form) are closed and tested. The forms are `READS`, the sync content and protocol numbers, the backup number and each shipped app's `dataVersion`. A test keeps them in one list and fails on any change, and the script that publishes an update runs it first.

**It must be in this version.** The built-in copy stays in the shell for good and can't be taught it later.

### Two devices, and backups

| Case | What happens |
| --- | --- |
| A changed the sync format, B is older | B refuses A's content before writing and says "Update this device" (read) |
| An app here is older than its data | Read-only, with one sentence. A way on: "Keep mine as a copy" (**run**, test/older-app.test.ts) |
| Others send data with a number above its app (share, link, file) | Refused at the door (**run**, test/older-app.test.ts, "nobody else can shut an app") |
| A **shared** app whose newer copy was refused | It still sends edits in the old form. **Open** |
| Someone writes 999 as the number into a shared space | Refused here, own data stays usable. That share's rounds are then probably refused until the number is written back or the owner shares it anew (**guess**). **Open** |
| A member of a shared Money still on 2.8.7 | Each start there puts the older file back; this side refuses it, so that share waits until they update. Nothing is lost here (**read**). **Open** |
| An edit's answer has a step that won't run: its number is lower than the app's, missing, or the same with a step changed or added | The edit goes in, the step is dropped or never runs, without a word. Counting it on could run a reworded old step twice. Next small change: one sentence in Create before Install, not blocking (**read**). **Open** |
| A pasted whole file with update steps nobody here knows, at the data's own number | Refused with "don't fit together": nothing tells whether those steps already ran. An app without a number only. So without an AI key, a chatbot's first number at or below the data's is refused, where the assistant's own edit goes in (**read**) |
| An app without a number over data that has one | Works on and writes, as in 2.8.7. **Open** |
| A sync brings a newer app that B refuses | The same: read-only on B until it is taken, so nothing more in the old form reaches A (**run**, test/older-app.test.ts) |
| Edits made on B before that round | They still go out. Renames, moves and splits are repaired on A (ADR 0135, 0146). What a migration written as a list of ops changed is **not**. Open, see below |
| A start brings an older starter | It doesn't any more: a copy with a higher `dataVersion` stays (**run**, test/shipped.test.ts, test/older-app.test.ts) |
| Old backup into newer code | Merge brings back rows in the old form, Replace the old app too (**run**, red test). Between 2.8.7 and 2.8.8 no shipped app renames, moves or drops a field (**run**, count over 1086 apps), so the cure comes with the first update, on BACKUPFORM |
| New backup into older code | Refused by `v`, if that was raised with the form (read) |

**Open: edits made before a device meets the newer form.** A round reads before it sends (`packages/runtime/session/sync.ts`, read), so B knows A's newer app before anything goes out. The remedy belongs there: B brings its own unsent edits into the new form first; if it can't take that app, it keeps them here and shows them. That changes sync and needs its own record.

### An older device that syncs with a newer one
It takes nothing it can't read, keeps its own changes, and says "Update this device". One tap there fetches the newest signed version (this needs a connection) and starts it; its changes go out after.

### After a crash

| When | Who acts | What happens |
| --- | --- | --- |
| JavaScript error before the first screen, first start of that update | Expo (read) | Marked bad; waits up to 5 s for a newer one, else starts the older copy. By the rule above that copy can read the data |
| After the first screen, or in an update that worked before | Expo (read) | Waits up to 5 s for a fix, doesn't go back |
| Native crash, out of memory, blank screen | nobody | The check at each start still runs. The fix is used at the start after it has arrived |

**No crash counter and no page of its own in the first version.** The counter in the first draft would have locked people out in several ways: it still stood at three after the fix had arrived, missed a crash after 20 seconds, counted three browser tabs as crashes, and went around a locked device. It could come by update only as a precaution, not as the cure for the bad update itself.

**What that costs:** if an update passes its first screen and then dies at every start, the person has no Utopia until the fix is there, and without a network not even then. Their data stays.

**The slow line decides.** The main code is one file: 48.8 MB on iPhone (17.5 MB compressed), 41.3 MB on Android (14.9 MB) (**run**, release files; iPhone from Dec 22, Android from Dec 17). Neither platform continues a broken file; it starts from zero. Files that arrived whole are kept (read). So an app that dies within a few seconds probably never finishes it on a slow line (**guess**, from these two facts). The run must show it, on iPhone and Android:

- an update draws its first screen and dies 1, 3 and 10 seconds after every start, on a fast line and on one where the download lasts longer than the app lives;
- **the fault of 722049ceb** (packages/sync/applock.ts asks for `crypto.getRandomValues` while loading, before `_layout.tsx` has set it up; dead about 3 seconds after every start, before any screen), prepared, not run (`early.sh`, by `late.sh ios|android early`, then `born`):
  - as an update over a good version, with and without a server. Expected: the first start shows the start picture for the 3 seconds and up to 5 more, then the last good version opens by itself in the same start (read, `ErrorRecovery`); later starts open that version at once (**guess**: the code that skips an update marked bad wasn't read); the next good update runs without reinstalling, and the data is the same;
  - as the installed app itself, put over a good one, as it happened now. There is probably no older version to go back to (**guess**), so the app closes after 3 to 8 seconds at every start. A good update must arrive in that time. Expected: it runs on a fast line; on a slow one only with the waiting screen (**guess**). Before any update is there, the app stays unusable; the data stays. The waiting screen itself counts as a first screen, so Expo no longer goes back from that version afterwards (read);
- the next good update must arrive and start in each case, and the number of starts is written here;
- a cure for the slow one is in the shell at launch: the waiting screen (1), if the run confirms it. Patches (2) are an offer for later and no condition.

**1. Wait before the code runs.** "Didn't end cleanly" means: this very update was in front of the person when it ended, within 60 seconds of its start. Leaving the app, by home, the switcher or a call, takes the mark away; so a swipe away or the system closing it in the background doesn't count. What does count besides a crash: the battery running out, a restart of the phone or the system stopping the app for memory while it is in front, in the first minute. Then the person sees "Getting an update" with "Start anyway" and one line why, while the download lasts. The question whether there is an update may take 3 seconds at most; without one, or without an answer, the app goes on by itself. After "Start anyway" nothing restarts under their work. No count and no page. The attacker reads this part before it goes in.

*Written 27 December, `packages/native/updates.ts`:* it uses the screen of the first start and has no "Start anyway", which would need a new button in the frozen start file. In its place nobody waits longer than 3 seconds for the answer and 3 minutes for the download; after that the app goes on, and the next start asks again. Expo downloads by itself at every start and answers the app only after that, so a download already under way when the 3 seconds are up is waited for, within the same 3 minutes. **Run** on an Android emulator (API 31) with a version that breaks 3 seconds after its first screen and a download of 40 seconds: without that wait the broken version ran again (2 of 2), with it the cure opened in the same start (2 of 2); with a line that went dead the start went on after about 10 seconds. **Not run:** an iPhone, and a real phone.

**2. Later: send only the difference.** Expo's client takes a patch for the main file on both platforms, on by default, also from our own server (read). It names the update it runs in a request header; the answer carries the patch and names the same update. The phone builds the whole file and compares it with the hash in the signed manifest, so a wrong patch can't bring anything in. A patch that doesn't fit makes it load the whole file. A purely static host can't choose by header, so a small function (about 20 lines) stands in front of the main file. If that function answers with an error, the phone does **not** ask for the whole file: it tries again at the next start (read). Patches are kept for the last five updates and each built-in copy still in use; anyone else gets the whole file. The client's side is in every shell by default: the setting is on when nothing is said (read, both systems), so a server can learn patches later without a new shell. The run shows it from the built-in copy and from an update that came whole.

Data files of their own (languages, help, editor pages) don't solve it: compressed they are about 2.3 of 14.9 MB (sources measured one by one, so an estimate of their share). Most of the file is libraries.

**The way out without an update:** the newer version installed over the old one keeps the data. The run shows this on both platforms. The installed version must be newer by date than the bad update, or Expo goes on starting the bad one (**guess**); the run tests that too. Help and the screen for too-new data both say: **never delete Utopia to repair it, because that deletes the data on this device.**

**Never the built-in copy** as a way back: Expo's JavaScript functions can't start it (read), and it may be too old for the data. The way out is the last good code, published again with a new date.

**No "Save a copy" in the first version either.** The screen above writes nothing, and the way out is an update or a new install over the old one. A raw copy raised its own questions: secrets, app locks, files left out, and nothing that reads it back.

### Keys

On phones nothing can revoke a stolen yearly key; on the Mac the spare key does. The owner should know this difference.

Phones accept only RSA with SHA-256 and an X.509 certificate (read), so there is a second key beside our Ed25519 one. The plan for all keys is in keys.md.

| | A: one certificate in the shell | B: offline root in the shell, yearly certificate with each response |
| --- | --- | --- |
| Used for each update | the only key | the yearly key; the root stays offline |
| Yearly key stolen | does not apply | Useful to the thief until it expires, at most a year. There is no way to revoke it sooner |
| Key in the shell stolen | new install for everyone | the same, but it is used once a year |
| Key in the shell lost | no more updates; new install | the same, after the yearly one runs out |
| Nobody renews for 5 years | nothing, if valid that long | Updates stop after at most a year; the app goes on. One renewal with the root and the newest update, signed again, and all go on |
| Phone off for 2 years | takes the newest update | the same: the valid certificate comes with the response |
| Root or only certificate expired | updates stop for good | the same. Valid until 2049 |
| Phone's clock far off | updates refused until it is right | the same |
| Effort | none | one renewal a year; one setting Expo's config doesn't have, set by our plugin |

**Recommended: B**, if the run shows that the client takes it. The owner decides. The root needs two offline copies.

- The yearly certificate starts a week before the day it is made, so a phone whose clock runs behind takes it.
- `scripts/update.mts` refuses to sign with a date that differs from the server's by more than five minutes: a wrong clock when publishing would block every later update.
- The key image is opened only after the build is finished, because a build runs a lot of foreign code.
- Certificate dates are checked when an answer arrives, not when choosing what to start (Android **read**, iOS partly read). The run must show an app with an expired certificate opening.
- Reminder: the release check warns from 90 days before expiry and fails from 30. The person sees nothing.
- **A thief with a valid key and control of the server or network** can also date an update far in the future. Every real one then counts as older, and only a new install helps. B shortens this risk to a year, it doesn't remove it.
- If iOS can't read the signing settings, it either drops them without a word (I read a `try?` in `UpdatesConfig.swift`, branch `sdk-58`) or stops (the attacker read a `require` after it on `main`). Either way, each release build must therefore be shown refusing an unsigned update.

### Old, wrong and held-back updates
- **Older one served to a running device:** refused by date (read). One hole: `expo-manifest-filters` is unsigned, and a running update that fails the filter makes room for an older signed one. With empty `metadata` no filter can fail; `scripts/update.mts` enforces that.
- **Older one served to a new install:** taken, if newer than its built-in copy and its certificate is still valid. The data guard covers the data.
- **Wrong platform served:** never started, because `runtimeVersion` names the platform.
- **Held back:** Expo has no expiry, and in this version nobody notices. A notice through the signed tool index can come by update.
- **Stop a bad update:** the last good code, published again as new.

### Where updates live
A static host with one address per shell number, for example `/ios-1`. No code of ours runs there. It has to let us set the content type and two headers (**guess** which hosts do). 

**The owner's devices first, a must for every update.** They use a test shell with its own number. `scripts/update.mts` refuses to send an update to everybody before it has run there.
- **How it knows, without telemetry:** the device keeps a receipt: hash of the code, system, number of starts, first and last time, and whether it began over data from the last release. The script reads it from the owner's own synced data on the Mac, or takes a short code typed in. Nothing goes to a service.
- **The same thing:** the test shell's number differs, so the script compares the hashes of code, assets and native inputs, not the update's id.
- **Enough:** iPhone and Android, three cold starts over a day each, one device coming from the last release. The feared failure shows from the second start on.
- **A cure doesn't wait a day:** the last good code, published again, has already run and goes out at once. A new fix needs one start on each system.
- It proves that the update ran, not that it is good. It guards against forgetting; the owner could fake the receipt.

### At the switch
- A half download is not used: every file is checked by SHA-256 and the update counts only once whole (read).
- The switch comes at the next cold start, never under open work. Unsent edits are in the store. Half-typed text survives as it does any restart today: what the app saves in its draft stays, a field not saved yet is lost.
- An update that breaks the updater: the updater is native and doesn't change with an update. The address, certificate and check at start are in the shell. An update can't break it.

### Privacy
With each check Expo's client sends (read):
- a per-install id (`EAS-Client-ID`) and the text of the last crash (`Expo-Fatal-Error`). Our fixed `requestHeaders` overwrite both; they are set after them on both platforms (**read**, to be shown in the run);
- the ids of the running, the built-in and recently failed updates. These name versions, not people, but together with the internet address they narrow a device down.

A server may also set `expo-server-defined-headers`, which the client stores and sends back each time. They aren't signed, so whoever controls the server could give each device an id. Ours sets none.

For the privacy page: "Utopia asks our server for updates. It sends your system, the version you have, the one it came with and any that failed to start. Our service sets no id. Like any server, it sees your internet address; it doesn't store it."

### Store rules
- **Apple**, licence agreement 3.3.1(B): interpreted code may be downloaded if it keeps the app's main purpose, bypasses no security feature and, in the App Store, makes no store for other apps. [Agreement](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/)
- **Apple**, review guideline 2.5.2 is stricter: no downloaded code that adds or changes features. 4.7 allows mini apps under conditions. [Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- **Google Play**: an app may not update itself outside Play or load native code. JavaScript in an interpreter with limited access is excepted. [Policy](https://support.google.com/googleplay/android-developer/answer/16559646)
- My reading: fixes are fine; large new features by update are a risk in review. The catalog may touch the "store" clause already, without this record. Installs outside the stores are not bound by the review rules.

## Why
Expo's client already does the download, hashes, signature and change at start natively. What it lacks is a guard for data, which this record adds. Each part that runs before the app is a new way to lock somebody out, so there is only one.

## Alternatives considered
- A new install for every format change: safe, but against the goal. It remains for native code only.
- Our own updater on phones: a native loader to write and keep.
- Our Ed25519 signature on top of Expo's: checked only by JavaScript, so it doesn't protect the first start.
- A crash counter with its own page, and a first file `index.ts` with a conditional load: see After a crash. Only as a precaution can it come by update.
- A worker, groups of users, a number from 0 to 99, a held-back notice: not needed for the promise; each can come by update.

## Consequences

| Part (lines are a guess) | Lines | In the first version? |
| --- | --- | --- |
| The guard: state and screen in `held.ts`, the bolt in the store | 45 | **must** |
| `plugins/updates.js`: address, root, certificate setting, privacy headers | 30 | **must** (in the shell) |
| Release check for `READS`, and the test for native inputs | 15 | **must** |
| The shared question for background work, the receipt, the line in Help | 25 | **must** |
| The waiting screen, if the run confirms it | 25 | **must** |
| Patches: function 20, making them in the script 25 | 45 | later, not in the shell |
| `scripts/update.mts`: build, sign, checks, the owner's devices first | 120 | before the first update, not in the shell |
| Read-only for an app older than its data; no older starter | 106 | separate, already written |

- The bolt goes into `packages/`, which is over its line limit already (54,295 of 50,000, **run** on the INTEG288 worktree). The owner has to settle that limit anyway.
- Watches, widgets and other native parts change only with a new install (**guess** for widgets).

## Order
1. **First run, when main starts it:** Expo's signing against a server on 127.0.0.1, in a tiny separate Expo app in the scratch folder, not Utopia, so the build is small. Expo's page limits code signing to its Production and Enterprise accounts and doesn't mention own servers; the client code I read has no such check. **If it doesn't work without a paid plan: stop and tell main. No way around it.**
2. The same run answers: root plus yearly certificate accepted; changed and unsigned refused; expired refused while the app opens; older one refused, also with a filter; privacy headers overwritten; the cases under "The slow line decides"; a newer install over the old one keeps the data. Both platforms.
3. No third reading before the run: the run decides about the slow line.
4. Then the parts marked "must", with tests; then the rest. One test starts everything, also without a screen, with a floor of 99: no data key is written and nothing goes out.

## For the owner
1. Keys: B (recommended) or A.
2. The `packages/` line limit.
3. Later: where updates are hosted, the real keys, the `updates` branch.
