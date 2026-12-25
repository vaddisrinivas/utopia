---
title: Publisher Keys and Signing
summary: How apps are signed, how updates are checked, and how a publisher can move or revoke a key.
---

# Publisher Keys and Signing

A publisher key proves that two versions of an app come from the same person. The publisher signs each app with a secret key. Utopia checks the signature, remembers the key, and refuses an update signed by anyone else. This page is for people who publish apps. It also explains what you see as a user.

## For people who install apps

- An app's permission screen shows **Signed by publisher AB12·CD34** (a short fingerprint of the key), "Comes with Utopia", or "Not signed: only open apps you trust."
- The first key Utopia sees for an app id is **pinned** to it. Later versions must be signed by that key.
- If a file was edited after it was signed, it isn't installed ("was changed after it was signed").
- If another publisher sends a file with the same app id, you can't replace your app with it. You can keep it as a separate copy (the id gets a `-2` on the end).
- An update that asks for more permissions, hosts or data asks you again. A new signature does not skip this. An app that comes with Utopia keeps working meanwhile, without the new things.
- Unsigned apps still work. Nothing is pinned for them.

Discover shows the publisher on each app's details before you tap **Get**. See [Publishing](publishing.md).

## Sign your apps

The publish script signs everything for you:

```sh
npx tsx scripts/publish.mts ../my-apps
```

On first run it makes a key and saves it as `.utopia-key` in the project folder (readable only by you). Never commit it or share it. Anyone with this file can publish as you.

To sign a handful of app files into one list:

```sh
npx tsx scripts/sign.mts out/repo.json apps/*.utopia.json
```

Only files that pass the app check are signed. Each app carries its own signature. The source's `index.json` is signed too.

## How updates are checked

When you update an app, Utopia checks in order:

1. The signature on the file is valid.
2. The signer isn't a key its publisher reported stolen.
3. The signer is the pinned key, or a key the pinned key was moved to (see below).

It also checks that a download matches its listing in the source. A source index is pinned too. Once Utopia has seen a signed index from a source, it refuses one that is unsigned, signed by another key, or older than the last one it saw. In that case Utopia keeps the last good list and shows a warning ("changed its signature, so it wasn't updated").

Apps shared between your own devices through sync get the same check.

## Recovery key

A recovery key is a second key you keep **off your laptop**, for example on a USB stick. It is used only to move your signing key. Everything works without one. You just can't move your key without it.

Set one up:

```sh
UTOPIA_RECOVERY_KEY=/path/to/recovery.key npx tsx scripts/publish.mts ../my-apps --recovery-init
```

This makes the recovery key and adds a signed note, "this recovery key may move my key", to your published files. Devices that see the note remember it. Do this **before** you need it. A device only trusts a recovery key it saw announced earlier.

## Rotate a key

Use this when you want a fresh key and the old one is fine:

```sh
UTOPIA_RECOVERY_KEY=/path/to/recovery.key npx tsx scripts/publish.mts ../my-apps --rotate
```

- A new key is made. The old one is renamed `.utopia-key.old-<time>` and kept, never deleted.
- A "move" note, signed by the recovery key, says the old key now continues as the new one.
- Devices that already pinned the old key accept updates from the new one. Nobody has to reinstall.

## Revoke a key

Use this when the signing key was stolen or leaked:

```sh
UTOPIA_RECOVERY_KEY=/path/to/recovery.key npx tsx scripts/publish.mts ../my-apps --revoke
```

It moves to a new key the same way, and marks the old one as stolen.

- Devices that see the note refuse new installs signed by the old key.
- Apps already installed from the old key keep working and keep their data. Utopia warns once: "publisher key stolen". It says to update to the re-signed copy.
- When the same app comes back re-signed with the new key, Utopia trusts it again without asking.

Once a key is revoked, a device never un-revokes it.

## Tool pack: kill switch, minimum version, second signer

The tool pack's index (`public/toolpack/index.json`) carries a signed policy the app enforces:

- `scripts/index-sign.mts <index> --deny-tool id` (or `--deny-family name`, `--deny-catalog app-id`) switches that tool, family or catalog app off on every device that loads the index. `--allow-all` clears the list.
- `--min-app 2.3.0` makes older apps refuse the pack and say to update.
- A second signer: put their public key in `packages/runtime/toolcatalog.json` as `"keys": [...]` and set `"need": 2`. After the primary signs, the second person runs `UTOPIA_KEY=<their key file> npx tsx scripts/index-sign.mts <index> --cosign` on their own device. The app loads the index only when `need` distinct pinned keys signed. Any policy edit drops all signatures, so sign first, then cosign.
- Mirrors: list extra origins in `brand.json` `"mirrors"`. They serve the same files; the signature and sha256 are checked whichever origin answered.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes | Yes | Yes | Yes |

Checks run on every platform. Signing needs a computer with the project folder and Node.

## Limits

- There is no key server. A device only knows what published files tell it.
- A device that never saw your recovery note can't follow a key move. It stays pinned to the old key and refuses the new one.
- Signing proves who published an app. It doesn't say the app is good. Permissions still apply.
- The recovery key's path comes from `UTOPIA_RECOVERY_KEY`. If it's unset, `--recovery-init`, `--rotate` and `--revoke` stop with a message.
