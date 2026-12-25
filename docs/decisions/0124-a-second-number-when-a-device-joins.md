# ADR 0124: a second number when a device joins

- Status: Accepted by the front desk 2026-12-22, under the owner's delegation
- Date: 2026-12-22

## Decision
- After approval, both screens show a number made from the content key and the joining device's public key. The joining device uses the key only after "They match".
- If the approving device runs 2.8.7 or older it shows none: the joining screen says to update it, and offers "Join without checking" as an explicit choice.
- A headless runner confirms with `utopia-runner pair NNN-NNN` (or `unchecked`).
- No stored or sent format changes. A 2.8.7 device joins as before. Devices already enrolled are not asked.
