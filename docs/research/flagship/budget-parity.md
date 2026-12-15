# Budget parity: Money vs YNAB, Envelope budget vs Goodbudget

Apps: `apps/money.utopia.json` against YNAB (https://www.ynab.com/features), `apps/envelope-budget.utopia.json` against Goodbudget (https://goodbudget.com/). Checked 2026-12-10 against each rival's own feature pages, plus general knowledge where a page is silent.

Scoring: Has = 1, Partial = ½, Missing = 0. Percent = points / items. Bank sync (live connection to a bank) is left out of both lists; see the end.

Shell features count for both apps: sync across devices, sharing an app's data live with roles (Share data live), History and undo, CSV export per list, every platform, offline.

## Money vs YNAB

| # | YNAB feature | Before | After | How (after) |
|---|---|---|---|---|
| 1 | Give every dollar a job (to assign = income − budgets) | Has | Has | budgets screen |
| 2 | Categories | Has | Has | six categories |
| 3 | Category groups | Missing | Missing | |
| 4 | Targets: monthly and by a date | Partial | Has | category limits; goals with "reach it by" say what to put aside each month (`targets`) |
| 5 | Rollover: what's left carries into next month | Missing | Has | `rollover`: "+X rolled over · Y available" on each budget row; overspending doesn't carry |
| 6 | Move money between categories | Partial | Partial | change the limits on the budgets screen; no one-tap move |
| 7 | Manual entry with memo | Has | Has | add, quick add, note |
| 8 | Split transactions | Missing | Has | ✂️ Split on an expense; QIF splits import as one line each |
| 9 | Transfers between accounts | Missing | Has | ↔️ Move on Net worth; paying a card lowers the debt |
| 10 | Scheduled / recurring transactions | Partial | Has | bills with "Log it by itself on its day", run daily by `schedule` (`post_due`) |
| 11 | File import (CSV, OFX, QFX, QIF) | Missing | Has | 🏦 Import: CSV column mapping, bank layouts, saved banks |
| 12 | Payee rules and renames | Missing | Has | 🏷️ Rules: payee words → category, optional rename |
| 13 | Auto-categorise, learned | Partial | Has | last category used for the payee; changing a category writes a rule |
| 14 | Match imports to entered transactions | Missing | Has | `dedupe`: same bank id, else same amount within 3 days |
| 15 | Reconcile an account | Missing | Has | Reconcile on each account: enter the statement balance, lines marked cleared, difference logged |
| 16 | Cleared / uncleared | Missing | Has | `cleared` on every entry; imports are cleared |
| 17 | Flags | Missing | Has | six colour flags, shown on the list, searchable |
| 18 | Spending by category report | Has | Has | home donut; Reports by period |
| 19 | Income vs expense report | Missing | Has | Reports: income by month, income less spending |
| 20 | Net worth report | Partial | Has | Net worth screen; Reports: net worth over six months |
| 21 | Age of money | Missing | Has | `ageOfMoney` on Reports |
| 22 | Multiple accounts (cash, bank, card, loan) | Has | Has | accounts, asset or debt |
| 23 | Credit card payments | Missing | Partial | a move from checking to a card lowers both; no per-card payment category |
| 24 | Loan / debt payoff planner | Missing | Missing | |
| 25 | Shared budget (YNAB Together) | Missing | Has | Share data live (shell), hint on Reports |
| 26 | Multiple budgets | Has | Has | install a second copy (Fork) |
| 27 | Search and filter | Has | Has | search, category chips |
| 28 | Overspending shown | Has | Has | over-budget status and bars |
| 29 | Home widget | Has | Has | spent / bills due / net worth |
| 30 | Undo / history | Has | Has | shell |
| 31 | Export | Has | Has | shell CSV per list |
| 32 | Every device, offline | Has | Has | shell |

Before: 12 Has + 4 Partial = 14 / 32 = **44%** (the earlier estimate was about 55%). After: 28 Has + 2 Partial = 29 / 32 = **91%**.
Missing: category groups, loan planner. Partial: one-tap move between categories, card payment categories.

## Envelope budget vs Goodbudget

| # | Goodbudget feature | Before | After | How (after) |
|---|---|---|---|---|
| 1 | Envelopes with a monthly budget | Has | Has | |
| 2 | Fill envelopes from income | Has | Has | income and per-envelope budgets |
| 3 | Unallocated (to assign) | Has | Has | |
| 4 | Annual and irregular envelopes | Missing | Partial | a Saving envelope with a goal and date does the job of an annual one |
| 5 | Envelope transfers | Missing | Has | Move budget between envelopes (on ↔️ Move) |
| 6 | Unspent money rolls over | Missing | Has | `rollover` on each envelope |
| 7 | Expenses | Has | Has | |
| 8 | Income | Partial | Has | imported money in lands in deposits; Reports count it |
| 9 | Account transfers | Missing | Has | ↔️ Move |
| 10 | Split across envelopes | Missing | Has | ✂️ Split |
| 11 | Accounts (cash, bank, card) | Has | Has | |
| 12 | Debt accounts and payoff progress | Partial | Partial | debts in net worth, paid down by moves; no payoff schedule |
| 13 | Scheduled transactions | Partial | Has | bills that log themselves |
| 14 | Sync and share with a household | Partial | Has | shell sync; Share data live |
| 15 | Spending by envelope report | Has | Has | |
| 16 | Income vs spending report | Missing | Has | Reports |
| 17 | Envelope history over months | Missing | Partial | spending by month for all envelopes, not one at a time |
| 18 | File import (CSV, OFX, QFX, QIF) | Missing | Has | 🏦 Import |
| 19 | Export | Has | Has | shell |
| 20 | Savings goals | Has | Has | with a date: monthly amount |
| 21 | Search | Has | Has | |
| 22 | Notes on transactions | Missing | Has | note field |
| 23 | Payee memory | Has | Has | learned, plus rules |
| 24 | Cleared and reconcile | Missing | Has | per account |
| 25 | Every device, history | Has | Has | shell |

Before: 12 Has + 4 Partial = 14 / 25 = **56%** (the earlier estimate was about 65%). After: 22 Has + 3 Partial = 23.5 / 25 = **94%**.
Partial: annual envelopes, debt payoff schedule, per-envelope history.

## Bank sync (not built)

YNAB, Monarch, Copilot and others connect to banks through paid aggregators (Plaid, MX, Finicity, TrueLayer, GoCardless Bank Account Data). Utopia has no server and adds no paid APIs, so it imports statement files instead. Live sync would need:

- An aggregator account and per-connection fees (Plaid charges per linked item per month; GoCardless Bank Account Data, EU/UK, has a free tier with limits), plus their app review.
- A small server to hold the aggregator's secret and exchange link tokens: aggregators forbid putting the secret in an app. That breaks "no server of ours" unless each person runs it on their own relay with their own aggregator keys.
- Webhooks for new transactions (the relay's webhook trigger could receive them) and a connector (`connectors.md`) that lists them; `statement`'s row shape, `dedupe` and `categorize` would take them as they are.
- Open banking in the UK/EU (PSD2) needs a regulated provider; in the US, CFPB 1033 access goes through the same aggregators.

Until then: export CSV/OFX/QFX/QIF from the bank's website and import it; re-importing an overlapping file is safe.

## Code

- `packages/blocks/bank.ts`: parsers (`parseBankCsv`, `parseOfx`, `parseQif`, `parseStatement`), `BANK_PRESETS`, `markDupes`, `categorize`, `payee`, `upsert`, `monthly`, `worthTrend`, `targets`, `rollover`, `ageOfMoney`. Exposed to apps as functions in `packages/runtime/functions.ts`.
- `{"native": "pickFile", "args": {"text": true}}` returns the file's text.
- Tests: `test/bank.test.ts` (parsers, dedupe, rules, reports), `test/budget-apps.test.ts` (both apps through their own actions).
