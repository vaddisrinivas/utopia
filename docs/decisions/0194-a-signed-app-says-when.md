# ADR 0194: a signed app says when it was signed

- Status: Accepted 2026-12-27
- Date: 2026-12-27
- Related: ADR 0174 (updates of the shell are dated too)

## Context
An app file carries no order. A genuine but older copy, offered by a source or sent as a link, looked like an update unless that very copy had been on this device before (its last versions are kept). So an old fault could be put back unasked.

## Decision
`signature` may hold `at` (milliseconds) and `atSig`: the same key's signature over the app's signature and that date. The publishing scripts write both: the moment of signing, or the commit's time where that is later (a publisher's clock that is behind). A device asks, as for any app on a taken id, when a file's date is earlier than that of the app it has, or when it has no valid date and the app here has one.

## Why
The date stands beside the app, not in it: the app's own signature and its rev stay what they were, so every version since 2.8.8 takes the file as before and passes over the two fields.

## Alternatives considered
1. A version number in the app file: every app's rev changes, and people would have to raise it by hand.
2. Refusing the older copy: a publisher's wrong clock would then shut out every real update. Asking costs one tap.

## Consequences
- Files published before this have no date; between two of those nothing changes.
- Two files with the same date, or an app whose publisher stops writing dates, are treated as said above: an update, and a question.
- Nothing already stored is rewritten.
