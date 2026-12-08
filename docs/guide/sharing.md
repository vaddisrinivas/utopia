---
title: Sharing Apps and Data
summary: Share one app's data live with other people, choose who can edit, and let apps read each other with your consent.
---

# Sharing Apps and Data

You can share one app's data with other people so everyone sees the same thing, live. Each person gets a role. A relay carries the data, but it can't read it. Separately, apps can read each other's lists, but only if you allow it.

Sending someone an app file is different. That is covered in [Making apps](making-apps.md). Receiving things from other apps is in [Share into Utopia](share-into.md).

## What you need

- A relay: a small server you run (`scripts/relay.mts`). You type its address when you start sharing.
- The app you want to share, already installed.

## Share an app's data

1. Open the app.
2. Open its menu → **Share data live**.
3. Enter the **Relay URL**.
4. Tap **Start sharing**.

You are now the owner. The sheet shows a **QR** code and a **Copy link** button. The link starts with `utopia-share:`. Only send it to people you want to share with.

The menu item changes to **Shared data** once the app is shared.

## Join someone's share

Do one of these:

- Scan their QR with Utopia's scanner.
- Open **Settings → Storage → Advanced → Encrypted relay**, paste the link under "A shared app's link", and tap **Join**.

A joined device starts as a viewer. It shows a short device code and "Waiting for the owner to add this device". It can only look until the owner adds it.

## Add people

When a device asks to join, the owner sees "Device … asks to join" with a short code. Check the code matches the one on the other person's screen. Then tap **Editor** or **Viewer**.

## Roles

| Role | Can see the data | Can change the data | Decides who is in |
| --- | --- | --- | --- |
| Owner | Yes | Yes | Yes |
| Editor | Yes | Yes | No |
| Viewer | Yes | No | No |

Roles are enforced, not just hidden in the screen. Every change is signed by the device that made it. Other devices ignore a change unless it comes from an owner or editor on the list the owner signed.

The owner can:

- **Make editor** or **Make viewer** to change someone's role.
- **Remove** someone. The share moves to a new code that only the remaining people receive. Nobody needs a new link.
- **Stop sharing**. The share closes for everyone. Each person keeps their own copy of the data.

Anyone else can tap **Leave**. Their data stays on their device.

**Sync now** forces an update. It also happens on its own.

If two people edit the same thing at once, both edits are kept where possible. Clashes on the same field keep your own version.

## What the relay sees

- The relay stores one scrambled blob per share, plus a random id and a revision number.
- The key comes from the share code. It never goes to the relay.
- It can't read your data, and it can't forge changes, because changes are signed on the devices.

It can see when you sync and roughly how big the data is. The share link contains the code that unlocks the data, so treat it like a key. See [Privacy](privacy.md).

This is separate from syncing your own devices. For that, use one sync code on each of your own devices under **Settings → Storage**. See [Storage](storage.md).

## Apps reading each other

An app can offer a named list to other apps (it "shares" it). Another app can ask to read that list (it "uses" it). The reader sees nothing until you allow it.

- When you first open an app that reads another app's data, its permission screen lists it, for example "It lets other apps you approve read…". Tap **Allow & open**.
- Reads are read-only. The reading app never changes the other app's data.
- A locked app (see [One app only](one-app.md)) shares nothing.
- If the other app isn't installed, the permission screen says "install it to connect".

To review or turn off a link later, open **Settings → Data → Your data & workflows**. Each app lists what it shares and what it reads. Turn a switch off to stop that one read. The switch on the right of each app controls whether [workflows](workflows.md) can use it.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes (QR scanning needs a camera; you can paste the link instead) | Yes | Yes | Yes |

## Limits

- Live sharing is per app, not for your whole library.
- You need a relay. There is no hosted one.
- A share has one owner.
- A removed person keeps the copy they already have.
