# ADR 0125: record roles restrict nothing today

- Status: Accepted by the front desk 2026-12-22, under the owner's delegation
- Date: 2026-12-22
- Related: changes ADR 0088

## Decision
- Nothing writes per-record rules and a share never sends them, so per-record roles restrict nothing today, and the guide says so.
- The front desk also decided to remove the unused check. Not done yet: two existing tests exercise it (`test/shared.test.ts` K14, `test/shared-repeated-rows.test.ts`), and removing them needs an explicit yes.
- A feature that writes rules needs a check by the receiving device.
- The owner, editor and viewer roles of a share are unchanged.
