---
title: One App Only
summary: Make Utopia show a single app, with or without an exit code, or lock one app's data behind your device check.
---

# One App Only

Utopia can show just one app and hide everything else. Use it for a kid's tablet, a kitchen timer, sleep sounds or a shared device. There are two related switches. **One app only** is a kiosk lock. **Show as one app** only changes how Utopia looks. There is also a per-app **Lock this app** for private data.

## One app only (the kiosk lock)

### Turn it on

1. Open **Settings → Privacy & security → One app only**.
2. Search and tap the app.
3. Optional: type an **Exit code**, 4 to 12 digits.
4. Tap **Show only (app name)**.

Utopia opens straight into that app. Home, Discover and other apps are hidden. Links to other apps lead back to the locked one.

### Get back to Settings

Open the gear in the locked app. Settings opens only after a check:

- **No exit code:** Settings opens straight away.
- **With an exit code:** you need Face ID or your fingerprint (or your phone's passcode), or the code itself.

### Turn it off

Open **Settings → Privacy & security → One app only** and tap **Show all apps**. To change the app or the code, pick again and tap the button. Leave the code field empty to keep your current code.

### Device check on the web

On the web, the check uses a passkey, so Touch ID or Windows Hello. This is off by default. Turn on **Touch ID or Windows Hello instead of the code** under **More** in the same section. The first time you enter the code, Utopia saves a passkey for the site in your device's passwords. Until you turn it on, the web uses only the code.

### Extra protection on phones

The same tips show under **More** in One app only.

- **Android:** with an exit code, Utopia also pins the screen so the phone stays in Utopia. In Android Settings → Security → App pinning, turn on locking the phone before unpinning. Otherwise someone can unpin by holding Back and Overview. Pinning ends when the phone restarts. It starts again when you open Utopia.
- **iPhone:** turn on Guided Access (Settings → Accessibility → Guided Access) and triple-click the side button in Utopia.
- **Web:** the lock can't stop someone closing the window.

This setting belongs to the device. It never syncs. The exit code is stored scrambled, not as plain digits.

## Show as one app

This is not a lock. Utopia opens into one app and takes its name, colour and icon. There is no code, and the app's ⋯ menu always has **Open Utopia** and **Stop showing as one app**.

1. Open **Settings → Apps → Show as one app**.
2. Pick an app.
3. Tap **Show as (app name)**.

To undo, tap **Stop** in that section, or use the app's menu. If **One app only** is on, it comes first until you turn it off.

On the web, it changes the browser tab's title, bar colour and what **Install** or **Add to Home Screen** gives you. A Utopia icon already on your home screen keeps its name and picture. On phones the home-screen icon and name stay Utopia's, because iOS and Android don't let an installed app rename itself. For a separate icon per app, see [Child apps](child-apps.md).

Also per device. It doesn't sync.

## Lock one app's data

This is separate from the kiosk. In the app list's long-press menu, choose **Lock this app**.

- The app's data is encrypted wherever it goes: on the device, in History, in sync and in backups.
- It opens with your device's own check: Face ID, Touch ID or the phone passcode.
- It locks again after Utopia has been in the background for a while. Change this under **Settings → Privacy → Locked apps lock again after**. The default is 5 minutes.
- Other apps, workflows, search and the AI can't read a locked app's data.
- Home, its widgets and search never show what is in it, also while it is unlocked: only its name.
- Your other devices get the key through your sync code.
- **There is no recovery.** If every device that holds the key is lost, the data is gone for good.
- **Turn off lock** (in the same menu) stores the data in the clear again.

On the web you can lock an app only if Touch ID or Windows Hello is on, or you use the Mac app. A locked app opens on a phone or Mac. A browser without that says "This app is locked. Open it on your phone or Mac." A phone or tablet without a screen lock says "This app is locked. Set a screen lock on this device to open it here."

Some apps also have a lock of their own (**Ask for Face ID or fingerprint** in the app's settings, or its Lock button): it hides what is in the app, on its screens, in voice and from the assistant, until you unlock it (on Home, in search, widgets and notifications it stays hidden even then), and shuts again when you leave the app or Utopia goes to the background (what you were typing is still there once you unlock). Turning it on takes the check once, so a browser that can't check can't turn it on, and shows an app you locked elsewhere as locked: open that one on your phone or Mac. The lock doesn't encrypt anything, so readable sync files, backups, the copies this device sets aside (Settings → Backup), and the apps and workflows you allowed still carry the data (**Lock this app** protects those too).

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes. Can't stop the window being closed; device check only with passkeys on | Yes | Yes; Guided Access recommended | Yes, with screen pinning when an exit code is set |

## Limits

- Settings stays open after you pass the check, until you go back to the app.
- The exit code is a quick check, not strong security. Anyone who can reach your device's storage on the web is not stopped.
