# ADR 0182: Stay with our own merge for now; Yjs is the one to move to if it falls behind again

- Status: Accepted (2026-12-27, decided by the round's coordinator, not by the owner: keep our own merge, take in `fix/S`, no move to Yjs now)
- Date: 2026-12-27
- Related: ADR 0004 (TinyBase), 0022 (no data loss), 0173 (version cutover), 0176, 0179 (the change put back before a round, on `fix/S`)

## Context

`packages/runtime/session/crdt.ts` is about 1,500 lines on top of TinyBase, and most lost-data faults were found in it or around it. Would Automerge, Yjs or Loro lose less? The rules: nothing typed is lost silently, two changes to one thing are asked about, it works offline for weeks, with a wrong clock and after an old copy is restored, and data is sealed before it leaves.

This replaces the first version of this record (commit 7ad1c4f66), which was wrong on these points:

- It said every round sends the whole store. Over the HTTP relay the shipped version already sends only the changed cells (`deltas.ts`). Shares, folders, Nostr, Google Drive and nearby send it whole.
- It compared the libraries, with help, against our code without its newest fixes, and recommended moving to Yjs on that basis.
- It listed timings taken on an overloaded computer. They are withdrawn.
- It said no library doubled a row, and that our engine answers two of the cases without a question. Both were wrong; see below.

## How it was compared

24 histories: nine from `back-forth` (seven that lost a change, two that did not), nine built from `stamp-twice` and the open cases on `fix/Q` and `fix/S`, three about counts, one about a form, two about moved entries (one made for this). They were picked because they are hard, so the numbers are **not** a loss rate. Then 40 `back-forth` seeds nobody had picked (200 to 239), because `fix/S` was made with some of the 24 in view.

**Lost** means, after the last rounds: a text or state that should stand is on no device and in no question, or a number is wrong with no question, or the devices differ. In the `back-forth` histories any open question counts as "asked", as in that test. A stricter rule, where the question must be about that very thing, gives the same totals.

**With help** means about what our engine does already: a removed entry is marked, not deleted; clashing texts are written down as a question. Ours ran as the whole app library with rounds and sealing. The libraries ran as bare documents, which is easier for them. Each library ran 5 times, as its winner is partly chance; ours ran 3 times on `round/2810` and once on `fix/S`.

## Results

| Lost silently | of the 24 | of 40 fresh seeds |
| --- | --- | --- |
| Ours, `round/2810` | 9 | 3, and one ended in an error that was not looked into |
| **Ours, `fix/S` (82b2281a4)** | **2** | **0** |
| Automerge / with help | 6 / 1 | not run / 0 |
| Yjs / with help | 17 in some run, 10 in every run / **1** | 15 / **0** |
| Loro / with help | 14 / 1 | not run / 0 |

- What `fix/S` still loses: two devices each tap a plain number once (5 becomes 6, not 7), which every library loses too; and an old text typed back after a round, while another device changes it unaware. `fix/S` cures that second one for shared workspaces, not for the road tested here.
- Counts kept as entries, as our apps do, are right everywhere. Automerge and Loro also have a counter that adds up; Yjs has none.
- Ours asks more. Records on one device, ours against Yjs with help: 4 and 0 where at most 1 is wanted; 5 and 0 where none is; 13 and 3 to 5; up to 22 and 1 when an app is removed. Screens may group them; not checked. On the fresh seeds Yjs asks in more histories (30 against 20).
- An entry moved to another list while it is edited: ours asks. With help, each library asks but can show the entry in both lists.
- Two devices move the same entry: Automerge and Yjs hold it twice in the order, which the reader must drop. Loro and ours do not.

### On the Hermes we ship (260318099.0.5, React Native 0.88.2)

- **Yjs runs.** Bundled with the repo's esbuild, all 24 histories ran 5 times, bare and with help, without an error and with the same totals as on Node. This was the macOS build of that engine, not a phone. It needs `crypto.getRandomValues`, which the app already provides (`src/shell/random.ts`); the test used a stand-in.
- **Automerge and Loro do not, as published:** `WebAssembly` is undefined there. Loro has a native package (`loro-react-native`); none was found for Automerge.
- Yjs is 91 KB minified, 29 KB zipped. All three are MIT.
- **No time was measured.** A round at 10,000 rows is still owed: the load stayed above 50.

### To-do, into Yjs and back (200 tasks, in a trial outside the app)

- There and back is equal, including an open question. After use on two devices, turning it back is equal too. Every text typed in between was in the app or in a question.
- Two devices that hold the same last round and each convert by themselves agree, and only the real clash is asked.
- **A device that was behind and converts by itself is a danger:** its old text came in as if just typed, was shown in place of the newer one, and was asked about. So one device converts, after taking everything in, and the others take its result.
- A list's order must not be kept as one text: adding and deleting at once was asked about as a clash. An entry deleted on one device and edited on the other came back with 2 of its 5 fields: the mark for removed entries is needed.

| Bytes, sealed as today | Ours | Yjs |
| --- | --- | --- |
| One title changed, only the change | 322 | 208 |
| Whole store | 138,270 | 175,480 |
| Whole store after 1,000 more changed titles | 145,244 | 296,328, or 209,928 without the old texts that finding clashes needs |

In the app itself, one changed title sends 482 bytes over the relay and rewrites 290,040 bytes in a folder. With 10,000 rows, unsealed, a whole store is 2.6 MB for ours, 0.8 MB for Yjs and Loro, 0.25 MB for Automerge.

### What 2.8.8 and 2.8.9 see during a move

The released code was run against a mailbox and a folder that a moved device had written to.

| The new form is written as | HTTP relay | Folder |
| --- | --- | --- |
| Today's envelope (`ut4`) with content version 5 | "Another of your devices uses a newer Utopia. Update this device to sync with it." | the same |
| A new envelope tag (`ut7`) | **"The relay sent an older copy. If it was reset on purpose, use a new sync code."** That is wrong and could lead someone to change their code | not applicable |

In every case the old device kept its edits, also after a restart, and left the new form untouched. So a move must keep the `ut4` envelope and raise the version inside. Shares, Nostr, Google Drive and nearby were not tried.

## Options

1. **Stay, with the fixes of `fix/S`.** No migration. The merge stays ours to maintain, and it asks too often.
2. **Stay, and send only what changed on the other roads too.** Not built. Gain: a small edit in a share, folder or cloud mailbox sends hundreds of bytes, not the whole store. Cost, an estimate: a log for each kind of road, a signed form of it for shares, a changed format with its own record, and the tests for lost and reordered pieces; several days. All of it is thrown away in a move.
3. **Move to Yjs, with help.** It gives a true history of what was written over what, and small changes on every road. It costs an adapter, a second rewrite of what `crdt.ts` knows (locks, shares, roads, questions, slow clocks), a conversion of everybody's data and a version cutover. It keeps old texts, so stores grow. Finding a clash uses Yjs' internals, not its public interface.
4. **Move to Automerge or Loro.** Needs native code on phones. No fewer losses than Yjs with help.

## If we move: the order

1. Time it on a phone; then run the whole `test/dataloss` suite, shares and locks on the adapter.
2. Convert one app behind a switch. The old store stays as a backup.
3. One device converts after a full round; the others take its result. Unsent edits go on top as that device's own.
4. Raise the content version inside `ut4`, as in ADR 0173. Older devices say "Update this device" and keep their edits.
5. Remove the old engine when no active device needs it.

## Recommendation

**Option 1: stay, and take in `fix/S`.** With those fixes ours lost nothing in 40 fresh histories, as did Yjs with help, and one more than Yjs in the 24 hard ones. That does not pay for converting everybody's data. Next, cure the text typed back after a round, and the questions too many. Leave option 2 until somebody is troubled by the size.

Look again if a wider run of fresh seeds, with shares and locks, finds ours losing where Yjs with help does not. Then it is Yjs.

## Not measured

Any time; a phone; battery; shares, locks and workspaces on a library; an app closed in the middle of a write on a library; weeks offline beyond the simulated clock; data of a real person (the To-do tasks were the app's samples and made-up ones).
