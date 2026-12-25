# ADR 0116: Member lists only move forward

- Status: Accepted by the owner 2026-12-21
- Date: 2026-12-21
- Related: ADR 0005, ADR 0044, ADR 0047, ADR 0088

## Context
A shared app's member list and a person's device ring were "latest value wins".

## Decision
Shared apps:
- Each member list carries a number that only goes up (never below the signer's clock) and the signature of the list before it, signed by the owner. A device keeps the highest number it has seen and judges every write by that list, whichever list the write carries. The chain is recorded, not enforced: a list is the whole state, and two of the owner's devices may fork it.
- After each change the owner leaves the list and the share's current code for each member in a space derived from the secret only those two share. A member reads it first, so a removal or demotion reaches a device that was offline even if the shared space was rewritten.
- Removal moves the share to a new code, as before. The removed person is told nothing.

Your own devices:
- After a removal the new ring is also left for each remaining device in a space derived from the pair's X25519 secret, and each device passes it on once per epoch. It is read before the ring under the code.
- Two keys that don't follow from each other hold sync on the device that sees both. Nothing is picked automatically, because any enrolled device may remove any other and there is no owner device.

Only signing, sealing, X25519, HKDF and HMAC already in the repo are used.

## Why
It works offline over any blind store, keeps the wire format older builds read, and needs no new library.

## Alternatives considered
MLS (RFC 9420) through a maintained library. It gives forward secrecy and post-compromise security. It also assumes a delivery service that puts commits in one order, which a set of public relays used offline doesn't give; it changes every shared write and the ring format; and it adds a dependency (ts-mls in TypeScript, or OpenMLS or mls-rs through native or wasm bindings for React Native). Library size, React Native support and audit status were not checked for this record. Not chosen now.

## Consequences
- Removal can't take back what a person or device already received.
- A relay can still withhold the notice; a device then stays where it was.
- A member who never saw a numbered list, such as one joining for the first time, can't tell an older list from the current one.
- If every owner device is lost, the list can't change again. Members keep their copies.
- A removed device running changed software can make a device that was offline hold its sync. It can't move it to its own key.
- A device only reads notices from devices it already knows: one enrolled while it was away is not heard from directly.
- Older builds ignore the number and the notices. They keep working with newer ones and get none of this protection. Their writes are accepted while the newest list still makes them an owner or editor.
- One more relay read per member per round, and one per other device for device keys.
