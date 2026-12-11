# Flagship research: Expense split

Apps: `apps/group-expenses.utopia.json` (a group ledger: members, expenses split equally or by shares, balances, settle-up plan, payments), `apps/split-bills.utopia.json` (shared costs as debts between people, who owes whom, settle-up plan, payments, due dates).

Method: A11 picked the rivals from roundups (first source). A7 (2026-12-07) checked each rival's features on its own site or store page (second source, one each) and recounted the table. A feature counts when that page states it; a page that is silent counts as no, so counts are a floor (several rival pages say little). Marks: Has / Can (doable with today's blocks) / Needs (a new block).

## Rivals
| Rival | Platforms (own page) | A11 source | Checked on (A7) |
|---|---|---|---|
| Splitwise | iOS, Android, web | https://apps.apple.com/app/splitwise-bill-splitter/id458023433 | https://www.splitwise.com/ |
| Tricount | iOS, Android | https://www.ionos.com/digitalguide/online-marketing/web-analytics/best-bill-splitting-apps/ | https://www.tricount.com/ |
| Settle Up | iPhone, iPad, Mac | https://www.androidcentral.com/apps-software/the-app-splitwise-is-the-best-hack-to-split-group-trip-expenses-in-2026 | https://apps.apple.com/app/id737534985 |
| Tab | iOS | https://www.finder.com/uk/digital-banking/bill-splitting-apps | https://apps.apple.com/us/app/id595068606 |
| Splitty | iOS | https://www.yahoo.com/tech/good-bill-splitting-app-recommendations-110914507.html | https://apps.apple.com/app/id1499263885 |
| Venmo | phone app | https://thedroidguy.com/split-bills-apps-1295620 | https://venmo.com/ |
| Splitser | iOS, Android, web | https://apps.apple.com/app/id1154059529 | https://www.splitser.com/ |
| Splid | iPhone | https://splid.app | https://apps.apple.com/gb/app/splid-split-group-bills/id991473495 |
| Spliit | web, iOS | https://spliit.app | https://spliit.app/ |
| Cash App | phone app | https://cash.app | https://cash.app/ |

Venmo's and Cash App's own pages say almost nothing about splitting, so they count in few rows.

## Features (3+ rivals on their own pages)
| Feature | # | Rivals | Change from A11 |
|---|---|---|---|
| Groups / trips | 7 | Splitwise, Tricount, Settle Up, Splitty, Splitser, Splid, Spliit | Tab out, Splitty in |
| Payer per expense | 3 | Tricount, Settle Up, Splid | 8 → 3 (others silent) |
| Unequal splits | 6 | Splitwise, Settle Up, Splid, Spliit, Tab, Splitty | |
| Who owes whom | 7 | Splitwise, Tricount, Settle Up, Splid, Spliit, Splitser, Splitty | |
| Debt simplification | 5 | Splitwise, Settle Up, Splid, Spliit, Splitser | |
| Multi-currency | 5 | Splitwise, Tricount, Settle Up, Splid, Splitser | |
| Settle / record payment | 4 | Splitwise, Tricount, Splitser, Splitty | 8 → 4 |
| Group shared across phones | 5 | Splitwise, Settle Up, Splid, Splitser, Tab | 7 → 5 |
| Receipt scan / itemize | 4 | Splitwise (paid), Tab, Splitty, Spliit | 3 → 4 |
| Expense categories | 4 | Splitwise, Settle Up, Splid, Spliit | 5 → 4 |
| Offline use | 4 | Splitwise, Tricount, Settle Up, Splid | new |
| Receipt photo on an expense | 4 | Tab, Splitty, Spliit, Settle Up (paid) | new |
| Spending charts | 3 | Splitwise (paid), Settle Up (paid), Spliit | new |

Dropped (under 3 on own pages): reminders (Settle Up, Splitser), export (Settle Up, Splid). Both apps keep a "Nudge" that shares a reminder text.

## Marks (before → after A7)
| Feature | group-expenses | split-bills | How (after) |
|---|---|---|---|
| Groups / trips | Can → Has | Can → Has | a group on each expense, groups list, group chips |
| Payer per expense | Has | Has | payer chips from the members / people list |
| Unequal splits | Can → Has | Can → Has | Equally, or By shares (weights or exact amounts per person); A11 marked split-bills Has, but it only split equally |
| Who owes whom | Can → Has | Has | balance per member / open debts with a balance per person |
| Debt simplification | Can → Has | Can → Has | "Settle up" plan: greedy pairing of the biggest debtor with the biggest creditor |
| Multi-currency | Can → Has | Can → Has | expense currency and rate, converted into the group currency |
| Settle / record payment | Has | Has | payments move balances; "Paid" on a plan transfer; mark a debt paid |
| Group shared across phones | Needs → Has | Needs → Has | live share with roles (S1): who's in and Invite on the home screen; everyone's expenses merge |
| Receipt scan / itemize | Needs | Needs | OCR / vision |
| Expense categories | Can → Has | Can → Has | category chips and a badge per row |
| Offline use | Has | Has | apps run on the device |
| Receipt photo | Can → Has | Can → Has | camera photo on an expense |
| Spending charts | Has | Has | by category, who paid, daily spend / open debts by person |

## Coverage (13 common)
- group-expenses: before Has 4/13 = 31% (4 of 11 reachable, 36%); after A7 Has 11/13 = 85%; after S1 Has 12/13 = 92%. Needs: OCR.
- split-bills: before Has 5/13 = 38% (45% of reachable); after A7 Has 11/13 = 85%; after S1 Has 12/13 = 92%. Needs: same.
- Links: split-bills shares `debts`; group-expenses shares `expenses` and `splits`; Money reads both ("Shared with friends").
