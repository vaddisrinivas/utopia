# ADR 0145: A recovery that cannot be proven asks first

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-23
- Related: ADR 0116, ADR 0141

## Context
ADR 0141 added a second recovery note that proves itself. When that note was missing, or an unproven newer one stood beside it, recovery went on and said so afterwards. By then the new device already used what it had found.

## Decision
- A recovery key made by this version carries a mark in itself: 12 bits of a hash of it are zero. Recovering with a marked key knows that a second note was made.
- Recovery stops, and changes nothing, when that note is missing or damaged, or when a newer list cannot be shown to follow from the proven one. The screen says what was found and offers "Recover anyway".
- Settings, Devices asks for a new recovery key when a device was removed since the key was made, or when an older version made it.

## Why
The person is the only one who can tell a relay that lost data from someone who changed it, and has to be asked before the device joins, not after.

## Alternatives considered
- Refuse for good: a relay that lost one note would then cost all the data.
- A longer printed key as the mark: 2.8.7 would refuse the key.

## Consequences
- The printed key looks as before and opens on 2.8.7, which recovers as it always did, without the question.
- The mark leaves 116 of the 128 random bits.
- One key in 4,096 made by an older version carries the mark by chance: it is asked about, not refused.
- A device that was removed still holds what the older key's notes need, until a new recovery key is made.

## Addition, 2026-12-24
- A key without the mark is asked about too, before the device joins and before anything is written. This narrows the first consequence above, "without the question".
- Reason: such a key can't confirm its note, and whoever has the sync code can write one. Said only afterwards, the device already synced under a key somebody else may have chosen.
- The question comes last, once the note has opened and no removal has ended the key, so nobody is asked about a key that wouldn't work.
- "Recover anyway" stays: refusing would cost people their data. It doesn't make the note provable, so the screen says what does help: a new sync code, then a new recovery key. Under a new code the device makes its own content key, and nothing of the old one opens what it saves.
