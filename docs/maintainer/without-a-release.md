# Changing Utopia without a release

Back to the [maintainer guide](index.md). Why: [ADR 0203](../decisions/0203-what-runs-out-is-said-in-time.md). "Release" here means a new installer that a person has to put on a device.

## What can be changed, and how

Every way below needs the owner's Mac: the signing keys are only there. Nobody has to install anything.

| What | How | Who gets it |
| --- | --- | --- |
| Everything written in JavaScript or JSON: screens, texts, languages, limits, model names and prices, relay list, built-in apps, fixes | `scripts/release.sh vX.Y.Z --fast` (fixes) or `--dry`, then `--web` | Phones and tablets at the next start, the web at the next load, the Mac app at its next start |
| Apps in the catalog | `npx tsx scripts/publish.mts <folder>`, then a deploy (`pages.yml`) | Web and Mac. Phones carry the catalog inside, so they get it with the row above |
| The built-in tools, and switching off a bad tool or catalog app (`deny` in the signed tool list) | Publish the `tools` branch, then a deploy | Everybody, the next time a tool is used |
| An app from somebody else's list | The person adds the list in Settings › App sources | That person |

**Taking a bad update back:** `scripts/release.sh vX.Y.Z --rollback` sends the version before it again with today's date. It refuses when storage, sync, signing or native code differs, because older code must not meet newer data: then send a fix. A Mac also goes back by itself to its last good build. A phone does so only when the update dies before its first screen.

**A newer app on an older Utopia:** it is refused before anything is written, with "This app needs a newer Utopia" and what is missing. The app that was there and its data stay. If only the data is newer, the app opens read-only and offers "Keep mine as a copy".

## What a person can change in Settings

| If this is gone | What happens | What the person can do |
| --- | --- | --- |
| The public relays | Sync and sharing stop; all data stays on the devices | Type another relay (`https://…`, or `nostr:wss://…`) |
| An AI model or provider | The provider's own message is shown; nothing else stops | Settings › AI: another key, address or model |
| `apps.thetechcruise.com` | What is installed goes on, offline too. Tools already used stay. No updates, and **a new install on a phone or Mac can't open** | Nothing. See the domain below |
| The map pictures (OpenStreetMap) | The map has no background | Nothing; an update can change the address |
| Notion, Google Drive, OneDrive, Dropbox | That connection stops and says so | Another storage, or a backup file |

## What runs out, and when

| What | When | Then | What to do |
| --- | --- | --- | --- |
| The phones' yearly certificate | **26 January 2028** | No phone takes an update; a new install can't open; installed ones go on | Renew it (below), from November 2027 |
| The domain `thetechcruise.com` | 29 July 2029 | As in the table above. Whoever buys it can't send code: it wouldn't be signed | Keep automatic renewal on |
| The root of the phones' certificates (`updates-root.crt`) | 23 December 2049 | No update ever again on that installer | A new installer before that |
| The Mac's keys, the publisher key | No end date | | Keep the offline copies |
| The Android signing key | Not read here; the instructions make one for 10,000 days (27 years) | No new installer can go over the old one | `keytool -list -v` on the key file shows it |
| An iPhone installed with a free Apple ID | 7 days after each signing | The app doesn't open until it is signed again; the data stays | SideStore signs again by itself. A paid Apple account lifts it |
| The nightly check on GitHub | 60 days without a commit | It stops; GitHub sends an email first | Actions › Nightly quality › Enable |

The nightly run fails, and the summary of its job `live` says why, when the certificate has less than 90 days, or when the updates, the Mac's list, the tools or the catalog don't answer. It posts nothing: look at Actions › Nightly quality, or at GitHub's email about a failed run. Other parts of that run can be red too, so the calendar date below stays necessary. The same check by hand: `bash scripts/live-check.sh`, or the workflow Synthetic check, which also opens an issue.

**Renewing the yearly certificate.** Put 1 November 2027 in a calendar. With the offline keys at hand, make the next certificate (`keys.sh year`, in the owner's key notes). Then, on the commit that is online, sign the newest update again:

```bash
npx tsx scripts/update.mts --key <work folder>/year.key --out ~/Projects/utopia-updates --installer-date <date of the newest installer>
```

Commit and push that folder's `updates` branch, then `gh workflow run pages.yml --ref main`. No new version is needed.

## What still needs an installer, and why

| What | Why |
| --- | --- |
| Native code: widgets, the watch app, car screens, NFC, Bluetooth, AR, the sandbox, permissions and their texts, icons, the app's name | The systems let only an installer change it. Raise the number in `plugins/updates.js` (`ios-1`, `android-1`) with it: old installers would otherwise get JavaScript for parts they don't have. `--web` and `--fast` refuse when native code differs from the newest installers: then a release with `--go` comes first, and `--web` after it |
| A new Expo or React Native, or a native library's security fix | The same |
| A new version of Android, iOS or macOS that breaks the native part | Can't be foreseen |
| The address of the updates, `updates-root.crt`, `siteKeys` | They are what the installer trusts |
| The Windows and Linux app, whatever changes | It carries its web build and has no updater. The web app in a browser is always current |
| TV builds | Built by hand, not part of a release |
