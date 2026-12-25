# ADR 0147: A large file's pieces are its own

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-23
- Related: ADR 0066, ADR 0123

## Context
A file over 25 MB goes to your storage as sealed pieces with a small sealed list. A piece was named by its bytes alone, so two files could share one, and nothing could tell whether a piece was still needed. Removing the file removed only the list: the pieces stayed in your storage for good.

## Decision
- A piece's name also carries the file it belongs to (`c-<file>-<hash>.bin`, hashed with your key as every name is).
- Removing a file removes its list first, then its pieces. The names still to remove are kept on the device until they are gone, so a round that is cut short goes on later.
- A device that sends a file looks again after it wrote the list, and sends what a removal took meanwhile. A removal that finds the file listed again stops, and takes the list back if pieces are missing: the device that holds the file sends it again.
- The removal covers the keys from before too (a file sent before device keys were turned on).

## Why
The hash is still the last part of the name, and the list names its pieces, so 2.8.7 opens such a file, and this version opens the ones 2.8.7 sent. No tag, sealed form or list format changes.

## Alternatives considered
- Count who uses a shared piece: needs a list that every device keeps in step, and a mistake deletes someone's file.
- Remove old pieces that no list names: a device can't tell a piece no one needs from one that an upload elsewhere has just sent.

## Consequences
- Two large files with the same piece store it twice. In practice files share pieces only when one is an edited copy of the other.
- Pieces sent by 2.8.7 and earlier are never removed: another file may use them.
- If a 2.8.7 device is the first to remove a file, the pieces stay, as before.
