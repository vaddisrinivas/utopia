---
title: Conflicts
summary: When two of your devices change the same thing, Utopia keeps both versions until you choose. Compare them, keep one, combine them, or ask your AI.
---

# Conflicts

Sync never throws a version away. If two of your devices change the same thing before they meet (you edit a note on your phone and on your Mac, or one device deletes what the other edited), the newer change stays in place and Utopia keeps the other version beside it. It stays there, on every device, until you choose.

**Counts:** if two devices change the same number apart and end on different numbers (one tapped **+1** once, the other twice), that is a conflict too: you see both and pick one. If both end on the same number (each tapped **+1** once, 5 became 6 on both), Utopia sees one value and doesn't ask: the count is 6, not 7. Put the number right by hand if both should count. Nearly every app that comes with Utopia avoids this: its **+1** is an entry of its own, so both taps count and nobody is asked.

## Where to find them

- **Home**: the Inbox badge counts every conflict still open.
- **Inbox**: a card at the top says how many things were changed on two devices. **Review** opens the list.
- **An app's menu**: **Conflicts (n)** shows only that app's.

## Compare and choose

Tap **Compare and choose** on a conflict. You see both versions with the device that made each and when, then the fields that differ, one by one. On a wide screen the versions sit side by side; on a phone they stack. In text, the words only one version has are **bold**, so nothing depends on colour. Numbers, dates and yes/no values are shown as they are.

- **Keep this one**: the version now in use stays.
- **Keep that one**: the other version comes back.
- **Combine**: **Fill with both versions** starts you from both (every field from each; for two texts, one under the other). Edit it and tap **Keep this combination**.
- **Ask AI to propose a merge**: only if you tap it. It sends only these two versions of this one record to the AI you set up in Settings → AI, and shows what it proposes. Nothing changes until you tap **Use this merge** (or **Edit it first**). It is not offered for a locked app.

Your choice is a normal edit: it syncs to all your devices. **Settled recently** lists what you chose, each with **Undo**, which puts things back and reopens the conflict.

**Many at once:** when two of your devices changed two or more entries of one app, the list also offers **Keep all from** each of them. It answers up to 100 entries in one tap, puts the other versions in that app's History first, and has one **Undo** until Utopia is closed or you use it again. Deleted entries, locked apps and shared apps are left for you to answer one by one.

## Locked apps

An app with its own lock is put together when you unlock it: what each device added or changed stays, and only a field both changed is asked. Until then its data stays sealed, and Utopia shows no names from it. If you turn the lock off on one device while another still uses it, the app is locked again; unlock it and turn the lock off once more. Utopia never shows or sends a locked app's data to an AI.

## Shared rows with their own roles

In a shared app the owner can give a row its own roles: owner, editor or viewer per person. A viewer's change to that row does not apply on any device; it is kept here as a conflict (the refused version beside the one in use) so the owner can compare and choose. Editors change a row but only its owner deletes it. Rows with no roles follow the app's roles.

## Backups and imports

When you merge a backup into data you already have, your values stay and the backup's different values are kept as conflicts, so you can choose.

## What is kept, and for how long

An open conflict is never dropped: not by age, not by size, not by compaction. Once you settle one, Utopia keeps its record for a year (200 at most) so you can undo. Devices on an older Utopia cannot sync with this version until updated, so they cannot lose an open conflict by mistake.
