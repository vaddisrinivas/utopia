# Flagship research: Budget

Apps: `apps/money.utopia.json` (starter: monthly category budgets, quick add, charts, heatmap, receipts; plan screens for income, bills, goals and net worth), `apps/envelope-budget.utopia.json` (envelopes with spending and what's left, income to assign, bills, saving goals, net worth).

Method: A11 picked the rivals from roundups (first source). A7 (2026-12-07) checked each rival's features on its own site or store page (second source, one each) and recounted the table. A feature counts when that page states it; a page that is silent counts as no, so counts are a floor. Marks: Has / Can (doable with today's blocks) / Needs (a new block).

## Rivals
| Rival | Platforms (own page) | A11 source | Checked on (A7) |
|---|---|---|---|
| YNAB | web, iPhone, iPad, Android, Apple Watch | https://www.nerdwallet.com/finance/learn/best-budget-apps | https://www.ynab.com/features |
| Monarch Money | web, iOS, Android | https://www.nerdwallet.com/finance/learn/best-budget-apps | https://www.monarch.com/ |
| Goodbudget | web, iPhone, Android | https://www.nerdwallet.com/finance/learn/best-budget-apps | https://goodbudget.com/ |
| Rocket Money | web, mobile app | https://www.kiplinger.com/personal-finance/how-to-save-money/best-budgeting-apps | https://www.rocketmoney.com/ |
| Quicken Simplifi | web, iOS, Android | https://www.nerdwallet.com/finance/learn/best-budget-apps | https://www.quicken.com/personal-finance/quicken-simplifi/ |
| PocketGuard | web, iPhone, Android, Apple Watch | https://www.nerdwallet.com/finance/learn/best-budget-apps | https://pocketguard.com/ |
| Copilot Money | iPhone, iPad, Mac, web | https://www.nerdwallet.com/finance/learn/best-budget-apps | https://www.copilot.money/ |
| EveryDollar | iOS, Android, browser | https://www.engadget.com/best-budgeting-apps-120036303.html | https://www.ramseysolutions.com/money/everydollar |
| Actual Budget | web, self-hosted, offline app | https://actualbudget.org | https://actualbudget.org/ |
| Spendee | iPhone, iPad, Android, web | https://www.spendee.com | https://www.spendee.com/ |

## Features (3+ rivals on their own pages)
| Feature | # | Rivals | Change from A11 |
|---|---|---|---|
| Bank import/linking | 9 | YNAB, Monarch, Rocket, Simplifi, PocketGuard, Copilot, EveryDollar, Actual, Spendee (paid) | 8 → 9 |
| Manual entry | 10 | basic; only EveryDollar and Spendee say so | kept as basic |
| Categories | 10 | all | |
| Category limits | 8 | YNAB, Monarch, Rocket, Simplifi, PocketGuard, Copilot, EveryDollar, Spendee | 10 → 8 |
| Envelope / zero-based | 4 | Goodbudget, PocketGuard, EveryDollar, Actual | YNAB out, PocketGuard in |
| Recurring bills / subscriptions | 5 | Rocket, Monarch, Simplifi, PocketGuard, Copilot | 6 → 5 |
| Spending charts | 8 | YNAB, Monarch, Goodbudget, Simplifi, PocketGuard, EveryDollar, Actual, Copilot | |
| Savings goals | 7 | YNAB, Monarch, Goodbudget, Rocket, Simplifi, PocketGuard, EveryDollar | |
| Multi-device sync | 5 | Goodbudget, Monarch, PocketGuard, Actual, Spendee | 9 → 5 (Actual does sync) |
| Shared household | 8 | YNAB, Monarch, Goodbudget, Rocket, Simplifi, Copilot, EveryDollar, Spendee | 3 → 8 |
| Net worth / investments | 7 | Monarch, Rocket, Simplifi, PocketGuard, Copilot, YNAB, Actual | 4 → 7 |
| CSV import / export | 3 | Actual, Spendee, EveryDollar | 4 → 3 |
| Auto-categorize | 5 | Monarch, Simplifi, Copilot, PocketGuard, Spendee | 6 → 5 |

Dropped: bill reminders (only Simplifi states it; A11 had 5).

## Marks (before → after A7)
| Feature | money | envelope-budget | How (after) |
|---|---|---|---|
| Bank import/linking | Needs → Has (file) | Needs → Has (file) | 🏦 Import: CSV with column map and saved banks, OFX/QFX, QIF, duplicates skipped (2026-12-10). Live bank sync needs a paid aggregator: see budget-parity.md |
| Manual entry | Has | Can → Has | money: add, quick add, edit; envelope: a transactions list, "+" on each envelope |
| Categories | Has | Has | six categories / envelopes by Need, Want, Saving |
| Category limits | Has | Has | per-category budget with spent this month and a progress bar |
| Envelope / zero-based | Can → Has | Has | monthly income and "to assign" = income − budgets |
| Recurring bills / subscriptions | Can → Has | Can → Has | bills list (amount, day, paid this month); Pay marks it and logs the spending |
| Spending charts | Has | Has | donut by category, daily bars, heatmap / spending by envelope |
| Savings goals | Can → Has | Can → Has | goals with target, saved and "+ Add" / Saving envelopes with a goal |
| Multi-device sync | Has | Has | shell (relay, folder, Drive) |
| Shared household | Needs → Has | Needs → Has | Share data live (shell): roles, encrypted relay; hint on Reports |
| Net worth / investments | Can → Has | Can → Has | accounts (asset or debt, balance) → net worth |
| CSV import / export | Has | Has | shell, from the app menu; every list declared |
| Auto-categorize | Can → Has | Can → Has | a name used before gets its last category / envelope; payee rules, learned from edits |

## Coverage (13 common)
- 2026-12-10: money and envelope-budget Has 13/13 = 100% (bank import by file; bank sync out of scope). Per-rival checklists: [budget-parity.md](budget-parity.md) (Money 91% of YNAB, Envelope budget 94% of Goodbudget).
- money: before Has 6/13 = 46% (6 of 11 reachable, 55%); after Has 11/13 = 85%, 11 of 11 reachable = 100%. Needs: Bank import, Shared spaces.
- envelope-budget: before Has 6/13 = 46% (55% of reachable); after Has 11/13 = 85%, 100% of reachable. Needs: same.
- Links: money shares `expenses` and reads `split-bills/debts` and `group-expenses/splits` (a "Shared with friends" card); envelope-budget shares `envelopes`.
