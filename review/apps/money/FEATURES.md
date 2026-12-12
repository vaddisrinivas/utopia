# Money: features against the rivals

Rivals: YNAB, Monarch, Copilot, Goodbudget, Mint-style trackers, Spendee. Money is one data-only file (`apps/money.utopia.json`), id `money`, so existing data is kept (a v2 migration fills in the new fields).

## Covered

| Feature | Money |
| --- | --- |
| Accounts (assets and debts) | Net worth tab: add, edit, balance by hand, any currency |
| Transactions with categories | Spend tab: add, edit, delete, search, filter by category and person, notes, quick-add on Home |
| Auto-categorise rules | Rules screen: a word in a name picks the category (also used by import) |
| Budgets / envelopes | Budget tab: monthly limit per category, rollover (carry, spent, available), Need / Want / Save kinds |
| Budget methods | `settings.method`: categories, envelopes, zero-based; starter templates add missing categories sized from income |
| Recurring bills + reminders | Bills tab: monthly bills, paid state, auto-log, reminders N days before (native notify) |
| Net worth over time | Monthly snapshots, chart on Net worth tab and Reports |
| Reports and charts | Category donut, daily spend bars, income vs spend, top purchases, per-person totals |
| Goals | Target, date, saved, monthly amount to put aside |
| CSV import / export | Bank-statement import (duplicate check); export is the platform's per-list export |
| Multi-currency | Per-purchase currency (original amount kept), per-account currency, manual rates, recalculate |
| Shared household | Who paid, per-person totals, people list; live sharing through Share in the app menu (end-to-end encrypted) |
| Transfers, splits, reconcile | Move money screen, split a purchase, reconcile an account |
| Widgets | Three tiles: spent this month, left, net worth |
| Offline | All data local; works with no network |
| Teaching empty states | Every list says what to do first; Home has a four-step setup card |

## Absorbed apps (nothing lost)

`budget-buckets`, `envelope-budget`, `bill-calendar`, `net-worth`, `savings-jars`, `spend-log`. Each has a "bring in" action under More that reads the old app's data and adds it once (no duplicates, the old data is untouched). Test: `test/money-flows.test.ts`.

## Not covered, and why

- Bank links (Plaid style): by design. Utopia never connects to a bank; use CSV import.
- Live exchange rates: manual rates keep Money offline and private.
- Weekly / yearly bill repeats: bills repeat monthly only.
- Bill calendar grid: the Bills tab lists by due day with day counts instead.
- Savings goal contribution history: goals hold a running saved amount only.
- Investments and holdings, credit score, subscription cancelling, AI chat: out of scope for a data-only app. No financial advice anywhere.
- In-app CSV export button: the shell already exports any list.
- Per-category color picking: categories take an emoji icon; chart colors come from the theme.

## Settings (`settings.*`, no settings screen)

`currency` (main currency, default USD), `method`, `remind` (bill reminders on), `remind_days` (3), `auto_snapshot`, `me` (who you are in a household).
