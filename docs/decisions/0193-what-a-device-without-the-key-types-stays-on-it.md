# ADR 0193: what is typed in a locked app on a device without its key stays on that device

- Status: Accepted
- Date: 2026-12-27
- Related: ADR 0022 (no data loss), ADR 0143 (a locked app's conflict rows are sealed in the device's file), ADR 0168 (keys that wrap app locks)

## Context

One device turns an app's lock on. Another, without the lock's key (a browser, say), had something typed there before it heard of the lock. That text is set aside in a row of the merge store (`$clear`), so that it can be put together with the sealed data after an unlock.

The merge store is what sync sends. So the row is readable, inside sync's encryption, on every other device of the person, those without the key too, and in a folder with "Keep files readable" it is readable by anybody who can open the folder. Sealing the whole folder file with the sender's sync code was tried and stops folder sync between devices with different codes.

After the app is removed the row stays, and nothing seals it any more: its app is no longer known to be locked.

## Decision

One way for the relay, nearby and the folder: only the waiting rows are treated differently, and they are left out of everything that leaves the device while it can't seal them (`outgoing` in `packages/runtime/session/crdt.ts`, used for the whole content and for a relay round's difference).

- They stay where they are, in the store's own file on this device. Each gets a mark there that keeps it from going out later too.
- Once the device has the key and the app is opened, they are put together with the sealed data, as after any unlock. Only the sealed result is sent.
- Until then the app stays open and readable on that device, and the inbox says that it isn't syncing there for want of the key, and how to get it (as before). Removing the app doesn't drop the rows.
- Only what was typed on this device without the key is held back. A row of this kind that came from another device, and one typed where the key is, are read, sent and put together as today.

Nothing new is sent, so other devices need not learn anything.

## Why

The text was typed in an app that is now locked, and its owner expects that only an unlocked device shows it. No key both ends have can seal it: the device that typed it has only the sync code, which every device has.

## Alternatives considered

- **A file of their own for the rows.** It would need its own reading, writing and erasing, for the same result.
- **Seal the row to the devices that have the key** (their public keys are in the device list). The text would reach them at once, but device keys are off for most people. The best later step.
- **Seal the whole folder file.** Stops folder sync between devices with different sync codes, and does nothing for other devices.
- **Leave it, and say so.** Nothing is lost, but a locked app's text stays readable where the lock should have hidden it.

## Consequences

- What was typed on a device that never gets the key reaches no other device. Before, it did. That is the price, and the inbox says it.
- If such a device is lost before it gets the key, that text is lost with it.
- Rows already sent by an earlier version stay readable where they are, until they are put together.
- On a device that has the key but where the app is locked, the row still goes along as before, readable inside sync's encryption until it is put together.
- Tests: `test/lock-nokey.test.ts`.
