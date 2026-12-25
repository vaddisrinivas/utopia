# ADR 0126: play-together offers and answers are sealed to the joiner

- Status: Accepted by the front desk 2026-12-22, under the owner's delegation
- Date: 2026-12-22
- Related: adds to ADR 0032

## Decision
- A joiner sends an x25519 public key with its hello. The screen seals the offer with a key from a fresh key pair of its own, the joiner's public key and the code's key; the joiner seals its answer the same way. For such a seat the screen takes no other answer.
- A joiner or screen on 2.8.7, and the watch, send no key and work as before. So does a new joiner with an older screen.
- A seat that has had a key keeps the first one: a later hello under the same id neither drops nor replaces it.
- The screen's yes is still the check on who joins.
