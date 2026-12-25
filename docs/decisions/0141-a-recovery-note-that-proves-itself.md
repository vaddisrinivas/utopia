# ADR 0141: a recovery note that proves itself

- Status: Accepted. Decided by the front desk on 2026-12-22, under the owner's delegation, on a mixed test with 2.8.7 showing no lost recovery. Adds to ADR 0116.
- Date: 2026-12-22
- Replaced on 2026-12-23 by ADR 0168, section 11: 2.8.7 never wrote `recovery2` and 2.8.8 writes its own note, so it is neither read nor written. A key 2.8.7 made still recovers, with the warning.

## Decision
- The note at the first recovery address stays as 2.8.7 writes it. A new version also writes one at a second address (`recovery2`) with a MAC that needs the recovery key or a ring member to make. 2.8.7 never writes there.
- The MAC key is kept in the ring's recovery entry, sealed under the content key; a 2.8.7 removal keeps it.
- Recovering starts from the proven note. The other note is taken over it only when it is newer. A key that can't be shown to follow from the proven one is still recovered, with a plain warning.
- A recovery key made by 2.8.7 has no second note: recovery works as before, with the warning.

## Limits
- Making a new recovery key is what gives an old one a second note.
