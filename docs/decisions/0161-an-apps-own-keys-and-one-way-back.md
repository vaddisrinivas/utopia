# ADR 0161: An app's own keys are in one table, and there is one way back

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-22
- Related: ADR 0093, ADR 0119

## Context
An app has about twenty stored keys of its own. What happens to each when the app is removed, replaced, copied or brought back was written in separate lists: the removal, the undo of a failed return, the takeover by a successor, the permission switches, the list of keys kept in IndexedDB. There were four ways to take an app away and put it back, each keeping a different part.

The gaps were real. An app brought back from Recently removed got its consent back but not the permissions the person had switched off, so a refused location was allowed again. The same happened to a successor app and to the copy made beside a share. A different app on a removed app's id found the old one's note, place and background runs.

## Decision
- `packages/util/keys.ts` has one line per key: whether it lives in IndexedDB, goes with the app, waits in Recently removed, moves to a successor, or limits what the app may do. A limit goes wherever the consent goes, and is written first. A test reads the code and refuses a key that is not in the table.
- `library.remove` returns what it took, and `library.bringBack` is the only way to put it back. Undo and Recently removed both use it. Undo then restores the place on Home; Recently removed puts the app in front, as before.

## Why
A new key cannot be added without saying what happens to it, and a way back cannot forget a part.

## Alternatives considered
- One table for all of the 200 or so keys: the rest belong to the device, not to an app, and nothing reads such a list.
- Fixing the three gaps in place: the lists would drift again.

## Consequences
- No key changes its name. An entry in Recently removed has two more fields; entries from before still open, and an older version ignores the new fields.
- History is not a way back for a removed app: it keeps versions of an app that is here, and stays as it is.
- An entry made before this version does not say which permissions were switched off. The app comes back with its data and History but without the consent, so the person is asked again. What tells the two apart is whether the field is there, not whether it is empty: it is always written now. The workflow switch was stored in older entries too, so it comes back as it was.
