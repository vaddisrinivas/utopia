# ADR 0146: What a merge joins, moves and keeps whole

- Status: Proposed, for the merge session
- Date: 2026-12-23
- Related: ADR 0022, ADR 0062, ADR 0135 (this widens it)

## Context
Three kinds of edit could disappear in a merge without a word: two changes to different parts of one workspace, an edit an older app version writes into a list that was renamed or moved, and a value under a name the row form uses itself (`""`, `__proto__`, NUL and `o`).

## Decision
- **Workspaces are joined.** When both sides changed a workspace since they last synced, its fields and lists are joined against the copy both had. The joined copy is written as an ordinary edit, one millisecond after the later one. Where both changed the same field the later one stands, and the joined copy with the earlier one's is an open conflict.
- **Moved values follow.** ADR 0135's rule holds for every `rename`, `move` and `split` step: a field that changes its parent, and a whole list or object with all its rows.
- **Odd names stay whole.** An object that holds such a name is one cell, its JSON text, as an array always was.

## Why
All three write cells of the kind that exist today. 2.8.7 reads them and merges them as it does any edit, and nothing is stored under a new form.

## Alternatives considered
- One cell per workspace field: an older device writes the whole record back into one cell, and one side's change is lost.
- A second key with the fields, which older versions ignore: it cannot tell an older device's undo from its ignorance of the change.
- Refusing odd names everywhere: data that is already stored would still lose them.

## Consequences
- The join happens on a device with this version. If a 2.8.7 device is the first to see both workspace edits, it keeps the later copy whole, as before.
- Taking a person or an app out of a workspace on one device stands, also when the other device changed something else.
- Two devices that change the same odd-named object keep the later one whole, with the other as an open conflict.
- Not covered: migrations written as op lists or named functions, whose effect can't be worked out backwards, an old name the app still uses, and a shared space that does not carry the app file. What an older device writes there stays in the data under its old name.

## Added after the review of 2.8.8 (REVIEWDATA)
Random histories on two to four devices (`test/dataloss/mergeModel.test.ts`) found edits that still went without a word. What follows was decided for them:
- **An edit made over a value the store has and the screen never showed** (a round took it in, or the app closed before showing the merge) is a conflict with that value; two edits of a workspace are joined.
- **A value held back for a fast clock** stays out of the library: the device's own value stays shown, and an edit made meanwhile is a conflict with the held one.
- **A text on one device and an object or a list of records on another, at the same place:** the later stands, the other is an open conflict. Only the rows showed before.
- A workspace whose last common copy is gone is not joined: the later copy stands whole and the other is an open conflict, because a join would bring back what one of them took out.

- Two edits under one device id count as two people's: a phone restored from this one's backup has the same id.

- **An edit is stored before it is sent.** `utopia:unsent`, on this device only, holds the cells no finished round has carried, each with what it replaced, and the last 1,000 times this device stamped an edit with. It is written with the store when a round is about to send, never at a save, and at most 5,000 cells; nothing of a locked app is in it. A round without an answer sends the same edit again, not a newer one, and what is typed during a round is still to be sent.
- **This device's own workspace edit missing from a later copy** made by a version before this one is an open conflict: that version keeps the later copy whole.

- **What was typed in the clear next to a lock stays rows of its own** until a device opens the app and seals it in; it is no longer packed into the sealed value by a merge, where turning the lock off dropped it. What the sealed data held at the same field is then kept in History ("Before a sync").
- **A lock turned off against an edit under the lock:** the app stays locked with everything in it, and the person is asked. Before, the app opened without the edit.
- **Settling a conflict over a third value** it didn't show, made elsewhere since, is a new conflict with that value.

### The extra field in each sync row, for acceptance
1. Each device's row in the sync content (`d`: its name) also holds `t`: the time and device id of the newest of its own edits in what it sends.
2. It is there so a merge can tell "made after seeing your edit" from "made without it"; without it an edit goes without a word when two devices sync by two routes.
3. 2.8.7 and 2.6.0 read past it, keep it and send it on, with the same data and conflicts as before (`test/dataloss/older.test.ts`, their code from git). No format number changes; a device that never sends it is merged by the old rule.
4. It says nothing an edit did not say already: every edit carries this same time and device id. What is new is that the last one stays known after that edit was replaced. It goes only where the edits go, sealed the same way, and a shared app's row speaks of that app alone.
5. It can be taken out again at any time: later versions would then miss the conflicts it finds, and lose nothing else.

### Known to remain
- Together with a device on 2.8.7 or older that does the merge, one of two workspace edits can still go: that device drops it before this one sees it.
- An app update that renames fields, taken in by one device under a lock while another types in the clear in the old version: what was typed is kept, under the old name.
- A person can still be asked about a field nobody else changed, after a clock was put right by hours or days. Nothing goes.
- The random histories are run in greater number on the frozen version.
