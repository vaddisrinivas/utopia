# ADR 0122: share codes have 10 symbols and go through argon2id

- Status: Accepted by the front desk 2026-12-22, under the owner's delegation
- Date: 2026-12-22
- Related: changes ADR 0097

## Decision
- A new share code has 10 symbols (`ABCDE-FGHJK`), 50 bits.
- The relay room and the sealing key are both derived from argon2id(code, "utopia-short-v2", m=12288 KiB, t=3, p=1), then HKDF with a label each.
- An 8-symbol code made by 2.8.7 or older is still read the way it was made. 2.8.7 refuses a 10-symbol code with "it is 8 letters and numbers"; the sharer can send the link instead.

## Cost
- One derivation per code per device. Measured 2026-12-22 on the development Mac: about 75 ms in Node, about 80 ms in headless Chromium, about 480 ms in headless Chromium with the CPU slowed 6 times. Not yet measured on a phone or an Android build.
- Guessing (estimate, not measured): about 10^4 guesses a second on one high-end GPU at these parameters, so half of 2^50 codes takes on the order of a thousand GPU-years.
