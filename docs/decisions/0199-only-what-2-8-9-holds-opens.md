# ADR 0199: only what a device on 2.8.9 holds must open

- Status: Accepted (the owner on 27 December 2026: "drop all old version support and remove that code as well", and "Dude no old support needed")
- Date: 2026-12-27
- Related: ADR 0022 (no data loss), ADR 0168 (keys), ADR 0173 (only 2.8.8 and later sync with each other)

## Context

Utopia kept readers for forms that only versions before 2.8.9 wrote. Each is code to test and to keep right, for data that few people can still have.

## Decision

2.8.10 opens and goes on with what a device running 2.8.9 holds today. What only an earlier version wrote is no longer read or repaired:

- A sealed backup without `k: 2` (sealed under the first key) says that an older Utopia made it, and is not opened. A backup that is not sealed opens as before.
- The one-time repair at the first start of 2.8.8 is gone: the note about starter apps that 2.8.7 left out, and giving back a yes that 2.8.7 lost.

What 2.8.10 can't read is never overwritten or deleted. It stays where it is, and the app says that it comes from an older version.

These older forms stay readable, because a device on 2.8.9 can still hold them and losing them would shut a person out or lose data:

- A screen lock's code as 2.8.7 stored it (`device/lock.ts`): it is only written anew when the person sets a new code.
- Keys that are still in the browser's or the app's plain storage (`net/secrets.ts`, `net/secrets.web.ts`): they stay there as long as a move to the Keychain fails.
- Rules without steps (`runner/flows.ts`): they are stored as the person made them.
- A starter app without a data number (`runtime/startersKept.ts`): it may be the person's own edited copy.

These look like old support but are not. `spec/src/v1to2.ts` turns every app file (spec 2) into the shape Utopia runs. `spec/src/deprecated.ts` opens spec 3 files, which the SDK writes today.

## Why

The owner asked for it. Less code reads people's data, and the forms that are left are the ones that are tested.

## Alternatives considered

- Keep the readers for one more release: they would stay for ever, as nothing says when the last old file is gone.
- Remove the older forms that a 2.8.9 device can hold too: a person could be locked out of their own device.

## Consequences

Someone with a backup sealed by a much older Utopia needs that version to open it. They can restore it there and back up again. Someone who updates from 2.8.7 straight to 2.8.10 gets no note about missing starter apps (they are in Discover) and is asked again for permissions that 2.8.7 lost.
