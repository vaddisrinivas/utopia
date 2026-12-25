# ADR 0115: Nostr sync parts are named by what they hold

- Status: Accepted by the owner 2026-12-21
- Date: 2026-12-21
- Related: ADR 0004, docs/maintainer/sync-format.md, docs/roadmap/reports/RELAY.md

## Context
A blob over 32 000 base64 characters is split into parts on the Nostr relays. Parts were named `id:rev:i`, so two writers of one revision shared names. Head and parts are replaced one by one, so a mix could stand that no device can read, and every device reads before it writes.

## Decision
A split head is `{ v: 2, rev, h, n, p }`, its parts `id:rev:h:i`, `p` the hash of each part. A head without `v: 2` is read with the old names. A blob that fits one event is unchanged.

Compatibility: 2.8.8 reads what older builds wrote. Older builds can't read a split space written by 2.8.8: they ask for the old names, fail the hash check with "The newest sync hasn't reached every relay yet" and, since they read before writing, publish nothing over it. Sealing is unchanged; the relay learns only hashes of ciphertext it already holds.

A relay counts as answering only on end-of-stored-events. With none, nothing is read as empty or published, and writes go only to the relays that answered. A space found unreadable three times, 30 s apart or more, is written again by a device that has seen it, finished a round before and holds something; a new or empty one never does. With no head left, the revision is the clock's seconds.

## Alternatives considered
- Name parts by a random write id: also unique, but a wrong copy can't be told from a right one.
- A lock or compare-and-swap: public relays offer neither.

## Consequences
- Every device in a sync group needs 2.8.8 once one of them writes a split space.
- A losing writer's parts stay on the relays unread, as parts of past revisions already do.
