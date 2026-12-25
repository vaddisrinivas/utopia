# ADR 0167: A workspace is shared as one membership, and ownership can be handed over

- Status: Accepted by the front desk 2026-12-23, with changes (stand-in 30 days, managed devices, put back, moving a share in)
- Date: 2026-12-23
- Related: ADR 0022, 0044, 0062, 0088, 0116, 0120, 0125, 0146, 0168 (keys after removal), 0172 (managed devices). Widens 0044 (what an invite carries) and 0116 (who may sign the next list).

## Context
The owner wants workspace sharing to be real in 2.8.8, and a shared app that can change hands and outlive its owner's devices. Today (fbac6e50c):
- `shareScope` (packages/device/shareScope.ts:16) makes one separate share per app and puts all invites in one short code. Nothing calls it. An app added later is not shared, a person would be approved and removed app by app, and the code holds 6,000 characters.
- A share already has a member list signed by the owner, roles checked by every receiver (`vet`, packages/runtime/session/shared.ts:144), removal by a new code (:314) and hand-over (:302), without a screen and without the new owner's yes.
- The invite contains the space code (:80). Its 24 hours are checked only by the reader's own app, so whoever holds a leaked link can read until the code changes.
- The share key exists on one device only: it is not in the sync snapshot (packages/device/device.ts:390, :916). Losing that device freezes the member list for good (test/members.test.ts:134).
- Photos and files never reach the other people: they are sealed for your own devices (packages/sync/blobs.ts:3).

## Decision
**One membership.** A shared workspace is one ordinary share of a small index app, `ws-<id>`, holding its name and list of apps. Each app keeps its own space, derived from the workspace code and the app id as the inbox is today (shared.ts:183), and is judged by the workspace's one member list. One invite, one approval, one removal.

**What goes along.** Apps put in the workspace, now and later, with their data and the app's own schedule. Never: locked apps, keys, sign-ins, permissions, home layout, History, agents, Workflows rules, unsent drafts. Personal is not shared, and the code agrees: Personal is every app no workspace claims (packages/device/workspace.ts:2), so each new app would go out unasked. Adding an app to a shared workspace asks first.

**An app already shared alone.** Its owner can move that share in, in one step, after a list of who sees it now, who will, and who won't any more. Those left out keep their copy. The old share closes; on the device of someone who is in both, that person chooses "Join it to the shared one" or "Keep mine as a copy". Someone who doesn't own that share reads: stop or leave that share first.

**Same app on both sides.** Ids are unique on a device. An arriving app never merges into one the person already has: it waits until they choose "Keep mine as a copy" (`setAside`, device.ts:227) or leave it out. Only apps this device took from, or confirmed into, the workspace are ever sent.

**Roles.** Reader: reads. Editor: also changes data, adds apps and takes them out. Owner: also invites, approves, changes roles, removes, ends the share. A reader's device refuses the save in words. The other devices ignore anything a reader signs, whatever that device claims. Owner, editor and reader mean the same here, in ADR 0168 and in ADR 0172; the stored word for reader stays `viewer`.

**Putting back.** When an editor takes an app out, or an edit from others deletes ten rows or more in one app, the owner gets a note with Put back. The state from before is kept in History for that, apart from the usual five versions.

**Joining.** Link, QR or short code carry an invite to ask, not the space code. The owner sees a name and check number and picks Reader or Editor; only then is the code sent, sealed to that person (`tell`, shared.ts:163). A leaked invite lets a stranger ask, for 24 hours or until cancelled, and shows them nothing. This holds for single shared apps too. People already in stay in. Links made before this version hold the reading key. The owner's first round with 2.8.8 moves the share to a new code, which ends them.

**Losing the right to edit.** Whoever is made a reader or removed: what they sent before that stays in the share. What they had not sent stays in the app on their device, is not sent, and they read one sentence with the number. (Changed twice on 23 December 2026: before, it was dropped, then moved to History. It is the person's own text, and often from their own second device.) Where others changed the same text, theirs stands and the person is asked. If they may edit again, they are asked before any of it goes out. Never from doubt:
- Only the newest list the owner signed ends a right. It has to be seen twice: a first round hears it and changes nothing on the device; a later round acts on it, and only when the share itself carries that same list. A missing answer, an older or damaged list, or a relay that shows two different things: everything waits.
- Editor again before the device heard of it: the changes are sent as usual. Once it has heard it, even once, they are asked first. An app that can still be edited another way (another share or workspace): nothing is held back there.
- The sentence is written down first, so a crash doesn't swallow it.
- Whoever may still edit after a move keeps everything; it is sent to the new place. When the owner ends a share for everyone, nobody loses a right: the copy is theirs, with all changes.

**Two people change the same text (added 23 December 2026).** The later one stands and the other is kept, as between one's own devices (ADR 0022). Everybody in the share who may edit is asked, and one answer settles it for all. The answer counts from when it was given: a line changed after it stays. If two answers differ, the later one stands and the other text stays with the answered question, with Undo. No new question comes up about two texts somebody has already chosen between. Readers and people taken out can't answer.

**A shared app in one's own sync (added 23 December 2026).** A text keeps the time and the device it was made with, whether it travels through the share or between one's own devices (`packages/runtime/session/roads.ts`). Passing it on is no edit. Stamped anew, it could win over something newer, and a person would be asked about their own text.

**Leaving and removal.** A removed person keeps the copy they have, with what they had typed and not sent, in Personal, and gets nothing written later. Taking an app out leaves everyone their copy. A device managed for a workspace (ADR 0172) is the exception: leaving or removal takes that workspace's data off it, after showing what was not sent yet.

**Permissions and automations.** Consent stays per device (device.ts:698). An unsigned app whose file an editor changed asks again (:695); a signed one asks when it wants more. An app's schedule runs on one device, the owner's unless an editor chooses "Run on this device" there; nobody can choose another person's device. Changes that arrive do not start Workflows rules (:567).

**Handing over** (one shared app or a workspace, same steps). The owner offers it to one member; that member accepts; the owner's device then moves the share (`handOver`). Until accepted nothing changes; an offer ends after 7 days or when withdrawn. The first signed move wins: a close first reads whether the share has already moved. Another device of the old owner that comes back becomes an editor. Every member sees the owner's name and a note when it changes.

**Owner's devices lost.** The owner can name a stand-in in advance: a person among the members. Utopia suggests it when the first person joins. The stand-in can ask to take over. Everyone is told, every device of the owner gets a notice, and any of them can refuse for 30 days; work goes on meanwhile. After that each member chooses Follow or Stay on their own device. An owner who comes back later reads who took over and when, keeps their full copy, and can ask to join. Without a stand-in nobody can take over: people keep working under the last list, and anyone can start a new workspace from their copy.

**The owner's own other devices** are named by themselves, as heirs. An heir takes over at once, without the 30 days. Only a device on the owner's own device list can be named: it proves that with its key, and the owner's device checks it before signing the name into the list.

**Older versions.** 2.8.8 shares only with 2.8.8 or later (ADR 0173). An older invite or an older member gets one sentence: update that device. A share that already runs goes on once both sides have updated: the owner's first round moves it to a new code with its people, rows and deletions, and what a device had not sent goes on top. The new code is computed from the owner's secret key, the old code and the people who stay, so a move that was cut off ends on the same one. If two devices that hold the owner's key move at once, the first to close the old space decides; the other follows, or moves once more if somebody it removed is in there. A member whose owner never updates, or is lost with no stand-in, is told and can share their own copy anew as its owner; nobody else follows by itself.

## Added after the second attack was planned (23 December; H-numbers from its plan)
**What a removed device still holds (H1).** The owner's key of a share exists on one device and never travels, not even to the owner's other devices. So there are two cases.

*The removed device is not the one that owns the share.* It is in the share as a person, as heir or as stand-in. Removing it from the device list takes it out of every share and workspace where it was named as one's own device: each device that owns a share looks at the device list in its next round and moves the share without it. Heir and stand-in end with that. This costs one move per share; members follow by themselves.

*The removed device owns the share.* It has the only key, and a thief with it signs exactly like the owner. No number, date or later signature can tell the two apart, so none of them wins anybody over. The same principle as for the device list: as long as nothing contradicts, go on; where two words stand against each other, a person decides.
- Every other device of the owner is an heir in each of their shares, named by itself and checked against the device list. A removed device is no heir any more. So one of them has the code, the people and the data.
- An heir takes over at once, with a new owner key and a new code. Members follow and get a note saying who owns the share now and from which device.
- First it hears the current word of the share; without a connection it waits. If the removed device had already handed the share to somebody, that can have been the owner or the thief, and nothing tells them apart. So the heir neither takes over nor goes along by itself: it keeps its changes, says who has the share now, when it was handed on and from which device, and asks "Did you hand it to Cara?". Yes: it goes along. No: it takes over, and the members are asked whom they follow.
- If the old key says something else, before or afterwards, or a member sees both words, it is asked: both sides with names and dates, one choice. Until it answers, its changes wait on its device. Each member answers for itself.
- An offline member keeps reading and collecting changes, and meets the same rule in its first round.

The limit: until a member answers, the thief reads what that member sent before, and can write as the owner to those who haven't heard of the take-over. If none of the owner's devices was in the share yet, nobody can take it over; members share their copy anew.

The recovery key plays no part here: it lets one new device in and signs nothing else.

**A stand-in who was taken back (H7).** Only the owner's newest list says who is stand-in or heir. Before a member believes "I took over", it reads the owner's word and the share itself in the same round, and both have to answer. If the newest list doesn't name that person any more, it counts for nothing. No answer: it waits. A stand-in's take-over is never followed without the member's own yes. If a relay hides the owner's newest list, no device can know that. So the take-over names the list it rests on: when a later one from the owner arrives, the member is told, and asked again, whatever they chose before. An heir is followed without a yes, but only while nothing contradicts it.

**Where these words lie.** The answer to an offer, a stand-in's claim and "I took over" each lie in a place that only its writer and its reader can work out from their two keys, whatever code the share is on. So another member can neither read, forge nor delete one. A device looks at one such place per round, in turn.
- The 30 days count from when each device itself first saw the claim. A date in the claim proves nothing. Somebody who was away starts counting on their return.
- A person's yes or no about an heir is the last word. After a stand-in, a later word of the owner before asks once more.
- If the old key ends the share before an heir's word is there, the member's round ends it too: the copy stays as their own, and they need a new invitation.

**How one's own devices know.** The device that owns a share, and each one that wants to be its heir, leaves a note in the library's snapshot (`notes`), signed with its device key. An heir first has no code; the owner's device checks the note against the device list, signs the heir into the member list and leaves the code for it. While the device list can't be read, or doesn't hold this device, nothing is concluded from it.

**The answer of a removed device (H6).** The removal takes effect at once: new code, nothing new to read. Orders stay readable for it. Its answer goes to a place only that device and the owner can work out, one for each order and independent of any code. The owner looks there until the answer has come or the owner drops the order: every round in the first hour, then less and less, at most one question per round and at least one a day. Only an answer to exactly that order, signed with that person's key, counts. Whatever else a removed device writes, there or in the old space, is ignored.

**Every word has a number (H9).** Each word of the owner to a member carries a number (`no`) that rises with every write, whatever changed: list, orders, rules. A device remembers the highest it has read. An older genuine word shown again counts as nothing new; what the device knows stays in force. The member list keeps its own number. A claim gets one in the same way.

**The last two weeks of a removed device.** The removal comes first and waits for nothing. Afterwards the review lists what that device did in the last 14 days, counted from when another of one's devices first saw it, not by the time it claims: shares and workspaces made, people let in, pages published.
- Each device writes these acts into the list one's own devices share, signed with its key. A changed Utopia can leave them out. So the review also shows what the others can see for themselves: people in a share that no such entry explains. It says that it may not be complete.
- Undo works without the removed device. Somebody let in: out again, by a move. A share made there: taken over by an heir, then ended; members who are asked first see that too. A page: taken down with the key that published it; if only the lost device had that key, the row says so instead of offering a button.
- Undo looks at how things are now and changes only what still is that way. Twice does no harm, and one that failed can be tried again.

## Why
Everything rests on the existing signed list, sealed notices and spaces. One list means a removal cannot succeed for ten apps and fail for the eleventh.

## Alternatives considered
- `shareScope` as it is, one share per app: see Context.
- One space for the whole workspace: shared spaces are sent whole at every edit (packages/runtime/session/sync.ts, "Shared apps stay whole"), and the relay stops at 8 MB.
- MLS (RFC 9420): rejected in ADR 0116 for reasons that still hold.
- Recovery code for share keys: it would send secrets through the relay, which the owner refused (ADR 0120).
- Several owners at once: two could remove each other with no way to say who is right.

## Consequences
- New stored and exchanged fields: index app, `offer` and `standIn` on a member, a take-over claim. Existing shares keep working.
- An editor can still delete shared data; History on each device is the way back.
- Photos and files stay behind, whatever the relay: they are sealed for your own devices, and the screen says so before every yes.
- `shareScope`'s Personal and many-invite forms go, and so do the `utopia-ws:` invites: no screen of 2.8.7 or 2.6.0 made either.
- The member list and the owner's notices have optional fields for groups, rules and orders (ADR 0172). The owner's device signs the list again at least weekly, as a sign of life. A relay can withhold notices; the guide says so.

[All decisions](index.md)
