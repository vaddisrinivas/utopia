# ADR 0144: A shared copy nobody can read is put back by its owner's device

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-23
- Related: ADR 0022, ADR 0115, ADR 0116

## Context
Your own library recovers when the public relays lose parts of it (ADR 0115). A shared app did not: every round failed, edits reached nobody and a new member got nothing. A shared copy that arrives but does not open was written over at the next round, and nothing of it was kept.

## Decision
- When the relays have held no readable copy for three tries at least 30 seconds apart, the owner's device writes the shared app again, from what it holds, as the next revision. This is ADR 0115's rule for your own library, by itself and without a question.
- An editor's device writes nothing there. It says that the owner's device puts the copy back, and keeps its edits, which arrive as usual afterwards.
- A shared copy that arrives and does not open is kept on this device (Settings, Backup, set aside) before it is written over. If it can't be stored, nothing is written.
- The space from before the key upgrade no longer stops your library's sync when it can't be put together. It is asked for again every round.

## Why
Fixed rules come first, and every member still holds the data. Only the owner's device writes, because only it knows whether the share moved: a copy put back at an address that was left would be readable by someone who was removed.

## Alternatives considered
- Any editor may write: works while the owner is away, but has the risk above.
- The owner taps Repair: the same result, later, and every edit waits for it.
- Let an AI choose between copies: nothing has to be chosen here. Edits of the same field become an ordinary conflict, where a person can ask an AI.

## Consequences
- No stored or sent format changes, and 2.8.7 reads the copy as any other.
- While the owner is away, a broken share stays broken for everyone.
- A second device of the owner that has not heard of a move could write at the old address, if the notice of the move can't be read either.
- Nearby sync and the Node runner never write a space again; another device does.
