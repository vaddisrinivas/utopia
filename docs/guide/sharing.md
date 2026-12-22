---
title: Sharing Apps and Data
summary: Share one app's data live with other people, choose who can edit, and let apps read each other with your consent.
---

# Sharing Apps and Data

You can share one app's data with other people so everyone sees the same thing, live. Each person gets a role. A relay carries the data, but it can't read it. Separately, apps can read each other's lists, but only if you allow it.

Sending someone an app file is different. That is covered in [Making apps](making-apps.md). Receiving things from other apps is in [Share into Utopia](share-into.md).

## What you need

- Nothing to set up: leave **Relay URL** blank and Utopia uses the public Nostr relays (end-to-end sealed; they only see ciphertext). To use your own relay (`scripts/relay.mts`), type its address instead.
- The app you want to share, already installed.

## Share an app's data

1. Open the app.
2. Open its menu → **Settings**, and go to **People**.
3. Leave the **Relay URL** blank (public relays), or enter your own.
4. Optionally type **Your name**. The others see it next to your device code. It defaults to this device's name.
5. Tap **Start sharing**.

You are now the owner. **People** shows a **QR** code and a **Copy link** button. **Copy link** and the QR give an `https://<your domain>/open#utopia-invite:...` link: tap it and Utopia joins the share. The invite sits after the `#`, which browsers never send to a server. The old `utopia-invite:` text still works when pasted. You can paste a whole message: Utopia finds the first Utopia link or code in it (invite, share, sync pairing, live play, workspace), even with words, line breaks or a trailing full stop around it. If there is none, it says "I couldn't find a Utopia link in that text" and tells you to ask the sender to copy the link again (`packages/runtime/session/findcode.ts`). Only send it to people you want to share with.

**Utopia asks first when a code would change what you have.**
- **A sync pairing code** (scanned, pasted or opened from a link) shows its relay and what will happen: your apps and data are uploaded there, and it replaces the sync code this device uses. Nothing changes until you tap **Use this code**. If you lock apps, the device checks it is you first, because their keys move to the new code.
- **A share of an app you already have** is not joined by itself. **Keep mine as a copy and join** keeps yours as a separate app (`<id>-2`, with its data and History); nothing of yours is sent to the person sharing.
- **An app that says it replaces one of yours** takes its data only when you tap **Move my data**, unless both come from the same publisher or the file is one your Utopia ships.
- **An update that changes where an app's own account signs in** asks for consent again, and the stored sign-in is not sent to the new address: reconnect it in **Settings → Connections**.

Every code kind has this one https form, on `/open#` or `/join#`: invite, share, sync pairing, live play and workspace codes. A share with no relay, or one being re-keyed after you remove someone, shows no link and a one-line reason instead of a dead **Copy link**.

To give a share to someone else, the owner hands it over to a member (`library.handOver`): the share moves to a new code that member owns, everyone follows on their next sync, and you stay on as an editor. There is no People button for it yet.

A **relay** is the server in the middle that passes sealed data between devices; it can't read it. An invite carries the relay's address, so sharing needs one. If a join says "This invite has no relay", ask the sender to set one in **People** and send a new link.

Everything about who is in lives on that one section: invite with the QR or link, see who is in and their roles, approve a join, remove someone, leave, stop sharing and **Sync now**. The menu's **Share** only sends the app itself (link, QR, file, or with your data), never your live data.

## Inside the app

A shared app shows only the faces of the people in it, under its title. Tap them to open **People**. An app that is not shared shows nothing there.

App makers: there is nothing to add. An app's own **Invite** button can run `{"native": "invite"}`, which opens **People**.

Where it fits, items have a field for who's on it: **Who's getting it** (groceries), **Assigned to** (tasks), **Who's booking it** (trip stops), **Who packs it** (packing) and **Owner** (board cards). Rows show it as 👤 and the name.

## Apps reading each other

All your apps' data flows through one channel, but each app only sees its own data and what you allowed. When an app asks to read another app's list, hear its events, or run its actions, it says so on its first screen. Nothing reaches it until you tap **Allow & open**.

- An app can read another app's list only if that app shares it.
- An app can never change or delete another app's data. It can only run that app's own actions, if you allowed it.
- Apps can't see your settings unless allowed, and never see your keys or passwords.
- You can switch each link off later, in the reading app's settings → **Permissions**.

## Boards

Sprint Cards and Project Tasks show a board: columns of cards.

- **Move a card:** hold it, drag it to another column or between two cards, and let go. Or tap ‹ › on the card. With a screen reader, use its actions (move left, right, up, down).
- **Columns:** tap a column's name to rename it, move it ← →, set a **WIP limit**, or remove it when it's empty. The last tile, **+ Add a column**, adds one. The count turns red when a column is over its limit.
- **Several boards:** pick a board from the chips above, or type a name and tap **+ Board**. Cards made before you had boards are on the first one. A new board starts with the usual columns; once you change them, it keeps its own.
- **Automation:** moving a card to Done sets its done date; moving it out clears it. For rules across apps, use [Workflows](workflows.md).

Cards show their labels, owner, due date (red when late) and checklist progress (☑ 2/5).

## Join someone's share

Do one of these:

- Scan their QR with Utopia's scanner.
- Paste their link (it starts with `utopia-share:`) into the search box and choose **Join this shared app**.
- Or open **Settings → Storage → All your devices → More**, paste the link under "A shared app's link", and tap **Join**.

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

Anyone else can tap **Leave**. An editor's last changes are sent first, so nothing they made stays only on their phone. Their copy of the data stays on their device.

**Nobody loses data to a leave, a removal or a new code.** Each person keeps the whole copy they have. What a removed person added before they were removed stays with everyone else. What the others had not sent yet is sent on the new code by their own devices. Only the removed person's changes made after the last sync stay on their device alone.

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
- Names in a share are what each person typed. Check the device code to know who it really is.
- Open shared apps pull changes every 20 seconds, not instantly.
- Boards: dragging needs a hold first; the board doesn't scroll by itself while you drag, so drop, scroll, and drag again for far columns.

## Passes for guests, sessions and devices

A pass is a short-lived, signed permission that one of your devices hands to a guest, a live session, a job or another device: "this holder may run these actions, in this app or session, until this time". It lasts a day unless you choose otherwise and never more than seven days. A holder can pass a smaller piece of it on, never a bigger one. Withdraw a pass on one device and every device refuses it, and anything made from it, after the next sync.

What a pass does:

- Lets Utopia refuse, in plain words, a call that is expired, withdrawn, changed, meant for someone else, outside its app or session, or not signed by one of your devices. Each refusal shows in the permission log.

What it does not do:

- It is a key, not a lock on data: anyone who gets the text of a pass can use it as its named holder until it ends or you withdraw it. Send it only over a channel you trust.
- It does not undo what a call already did, and it does not replace asking you before an action that takes something away.
- It is only as safe as the device key that signed it. A lost device is handled by removing it from Your devices.
- A call that carries no pass is judged by the same rules as before; per-app permissions are unchanged.

## Shared team board (Workspace Together)
The shared Workspace board shows tasks per person and lets any member add a task. Each task's owner can edit and delete it; teammates can edit it but not delete it, and a refused delete comes back as a conflict you can review (ADR 0088).

## Share codes, links and QR codes

A share link is always a real `https://<your domain>/open#…` address, so a phone's normal camera can scan its QR, open the website, and the app (or the installed Utopia app, through its https app link) takes the share in. A QR for an app whose link is too long for a camera holds a short code link instead.

A share code is 8 letters and numbers like `ABCD-EFGH` (no 0, O, 1 or I; capitals, spaces and dashes don't matter). It stands for the invites of one app, a workspace or Personal. The invites sit on the relay sealed with a key made from the code, so the relay learns nothing; the code works once and for two hours, and a wrong or used code says so. Type it in the one box, or scan the QR or open the link: all take the same road in. It is 40 bits, which is enough because it is only guessable online, one try per request, under the relay's per-IP rate limit and the two-hour life. Codes need a relay address (Settings, Sync); the stored share format is unchanged.
