# ADR 0123: with device keys on, new media is sealed under the content key

- Status: Accepted by the front desk 2026-12-22, under the owner's delegation
- Date: 2026-12-22

## Decision
- A media file sent by a sync round is sealed (bytes and name) under the key of the content space: the content key with device keys on, the code's key otherwise (unchanged).
- A file already in the storage under any key this device knows is not sent again. Nothing already there is re-sealed or removed because of this change.
- Reading tries every content key the device knows, current first, then the code's keys. A file that does not open says to update both devices.

## Older versions
- 2.8.7 fetches with the content space's key, so new files open there. Files it sends itself are still under the code's key and open here.
