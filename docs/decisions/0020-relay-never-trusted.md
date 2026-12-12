# ADR 0020: The relay is never trusted

- Status: Accepted
- Date: 2026-12-12

## Context

Sync and storage depend on services we do not run: public Nostr relays, a user's own relay, a folder or cloud drive. Some projects in this space ship a trusted server that holds keys, authorises writes and decides who may read. Adopting such a dependency would import its trust model into Utopia. The outside review of 2026-12-12 (lesson L6) found this holds today but is not written down as a rule.

## Decision

- The relay (any transport: HTTP relay, Nostr, folder, cloud drive) is untrusted. It may delay, withhold, reorder or replay data, and it sees only ciphertext plus the metadata listed in the [threat model](../THREAT-MODEL.md).
- Any future sync or storage dependency must keep this. Before a swap, evaluate **encryption, authorisation, revocation and recovery together**, not one at a time. A design where the server decides who may write, or holds keys, is not accepted.
- Example of what not to inherit: a sync framework whose trusted server holds the authorisation and data model (Jazz v2 is the case the review named).

## Why

- Local-first with no Utopia server ([ADR 0003](0003-local-first-no-server.md)) only holds if the relay cannot be trusted with anything.
- A swap that moves trust to a server silently changes the threat model and the revocation story.

## Alternatives considered

- **Trust a hosted sync service for convenience.** Rejected: contradicts ADR 0003 and the end-to-end encryption in [ADR 0005](0005-end-to-end-encryption.md).

## Consequences

- A sync or storage change needs a threat-model update and a decision record that answers the four questions above.
- Tests that a relay sees only ciphertext stay required.
