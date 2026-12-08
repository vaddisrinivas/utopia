---
title: Child Apps
summary: Put an app on your device's own launcher with its own name and icon, opening straight into it.
---

# Child Apps

A child app is one of your Utopia apps that sits on your phone, Dock or home screen as an app of its own. It has its own name and icon. Tapping it opens Utopia straight into that app. It uses the same library and data as Utopia itself, so nothing is copied.

Use it for the apps you open every day, such as a habit tracker or a timer.

## Pick apps

1. Open **Settings → Apps → Show as one app**.
2. Scroll to **Apps of their own**.
3. Search or tap apps to mark them. A tick means the app is a child on this device.
4. Next to each marked app, tap the add button for your device. It says **Add to this device** or **Add to Home Screen**.

The list is per device. It doesn't sync to your other devices.

Utopia opens the child in "show as one app" mode, so it fills the screen like a normal app. Its menu always has **Open Utopia** to get to everything else. See [One app](one-app.md).

## Make one on each platform

### Web browser

Tap the add button. If your browser offers an install prompt, Utopia triggers it for that app only. Otherwise it shows steps:

1. Open the browser menu, or the install icon in the address bar.
2. Choose **Install** (the app's name), or **Add to Home Screen**.

The app installs beside Utopia, not instead of it. Same device, same library.

### Mac app

The button gives these steps. Run the helper script from the Utopia project folder:

```sh
scripts/mac-child.sh "My App" my-app-id
```

It writes `My App.app` into `~/Applications`. Open it and Utopia opens straight into that app. You can add an icon as a third argument (a square PNG, 1024 px is ideal). The Dock shows it with its own name and icon while its window is open.

It makes a launcher only. It installs nothing and holds no data. Remove it by dragging it to the Trash. The first open may need right-click → Open, because it is signed only on your Mac.

### iPhone / iPad

Apple doesn't let apps add their own Home Screen icons. Pick one of these:

- Open the app's page in Safari, tap Share, then **Add to Home Screen**.
- In the Shortcuts app, make a shortcut with the app's name that opens `utopia://app/<app id>?solo=1`.

An iPhone gives each Home Screen web app its own storage. The new icon starts empty. Set up sync first (a folder or a sync code under **Settings → Storage**) so it joins your library on first open. See [Storage](storage.md).

### Android

The button pins a shortcut with the app's name and icon to your home screen. Some launchers ask you to confirm. Some add a small Utopia badge. That is Android's rule.

If your build doesn't include home-screen shortcuts, Utopia tells you so. Use **Show as one app** instead.

## Remove a child app

Tap the marked app again in **Apps of their own** to unmark it. Then remove the icon yourself from the launcher, Dock or `~/Applications`. If you uninstall the app from Utopia, the icon stays but can't open anything.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes (installs as its own web app) | Yes (via `scripts/mac-child.sh`) | Partly: Safari Add to Home Screen or a Shortcut; no automatic icon | Partly: pinned shortcut; needs a build with shortcut support |

## Limits

- The icon is drawn from the app's emoji and colour.
- On iPhone and iPad a new icon needs sync to see your data.
- The list of children never syncs between devices.
- A child app is a launcher, not a lock. For a lock, see [One app only](one-app.md).
