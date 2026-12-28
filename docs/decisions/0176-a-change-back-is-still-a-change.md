# ADR 0176: a change put back before a share round is still a change

- Status: Accepted (the owner delegated the decision on 26 December 2026)
- Date: 2026-12-26
- Related: ADR 0022 (no data loss)

## Context

In a shared app two people make the same change. One puts it back before their next share round. That device's value equals what the share last held, so the round sees no edit, and the other person's value replaces it with no question. Values alone cannot tell "never touched" from "changed and put back".

## Decision

Each device keeps `utopia:shareEdits:<app>`: the cells its person changed and put back to what the share last held, with the time, until a round that took them along has landed. The next round counts each as an edit, though the value equals what the share last held. A cell that differs from the share needs no note: it reads as an edit anyway. The note is written before the data.

Not noted again: a cell whose very text still waits here for a slow clock. It would be asked about beside itself.

## Why

It records the one fact that is missing, at the one door every save passes. The merge rules then keep or ask as for any other edit.

## Alternatives considered

- Guessing from existing state: tried twice, broke 180 and 56 tests.
- Using the record on the receiving side too (not writing an unsent edit again over a later value that reads like the old one): tried, broke 22 share and data-loss tests, because it also drops the slow-clock protection of every unsent edit.
- Keeping `utopia:wat` longer: the person's own sync prunes it, and it also notes what merges wrote.
- A counter on each cell on the wire: changes the sync format, which older versions would not read.

## Consequences

Kept: the wire and sync format, and behaviour where no record exists (old data, old versions). The record is never sent. It ends with the share and with the app. A locked app keeps none, so its cell names stay off the disk; its sealed data is expected to differ at every save and so to read as an edit (not tested). A cell put back with nobody else changing it is sent again as it is.

The other side, a device whose unsent edit took a later change back for the old value it was typed over, was open here and is settled in [ADR 0179](0179-a-change-back-in-the-own-sync.md).
