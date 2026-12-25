# ADR 0140: a held device list is settled by its person

- Status: Accepted. Decided by the front desk on 2026-12-22, under the owner's delegation. Adds to ADR 0116.
- Date: 2026-12-22

## Decision
- While two of your devices have made lists that don't follow from each other, Settings, Devices shows since when, who made each and whom it leaves out. Nothing is taken until you choose.
- "Accept this list" takes that list. "Keep mine" takes neither and does not ask about them again. "Leave" drops this device's key; "Check for approval" asks to join afresh. None removes data.
- A device that joins cannot tell how recent a list is, and the joining screen says so.
- Kept only on this device (its `devices` secret): `held`, `no`, `left`. Nothing on the relay changes.

## Older versions
- 2.8.7 writes and reads no notices; it follows the accepted list as it follows any.
