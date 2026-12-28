# ADR 0173: 2.8.8 syncs and shares only with 2.8.8 or later

- Status: Superseded by 0198 (accepted by the owner, 2026-12-23)
- Date: 2026-12-23
- Replaces the condition that 2.8.7 must still read what this version writes, in ADR 0115, 0143 to 0147, 0168, 0171 and 0172
- Related: ADR 0116, 0141

## Context
Old and new versions side by side cost most of the sync code's special cases, and some losses could only be prevented by the old version.

## Decision
The version of synced content is raised once, to 4. Older versions already refuse a higher one before they write and say "Update this device".

| Route | What makes 2.8.7 stop |
| --- | --- |
| HTTP relay, Nostr, Google account | `v: 4` in the content |
| Folder, drives, readable or sealed | `v: 4` in `utopia.crdt.json` |
| Nearby | `v: 4`; this version also refuses what a 2.8.7 device offers and names that device |
| A shared app | tag `ut6`: 2.8.7 never looked at `v` there |
| The device list and requests to join | addresses of their own: 2.8.7 takes a list it can't read for damage and writes over it |

A person's data is not an old version. What 2.8.7 left on a relay or in a folder is read once, on the way over. Unsent edits, backups, recovery keys, sealed files, own apps and app files of older versions open without exception.
In a shared app the owner's device goes first; until then a member takes nothing from there and writes nothing there.

## Why
A refusal loses nothing, as the older device keeps its edits; a merge by older code can.

## Alternatives considered
- Going on side by side: every change to keys, sharing or merging would need a second form.
- New addresses for all content: 2.8.7 would sync on into a space nobody reads, without a word.

## Consequences
- A device left on 2.8.7 goes on alone. Its edits come in when it is updated, however much later.
- An inbox line names the devices that still have to be updated.
- A folder whose own copying hasn't delivered `utopia.crdt.json` yet can't stop 2.8.7: it writes its older copy, and the next round of this version puts both together.
- 2.8.7 still uploads media files, which no list names until it is updated.
- Tests: `test/cut-v287.test.ts`, `test/dataloss/from287.test.ts` (the released 2.8.7 code).
