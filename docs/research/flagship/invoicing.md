# Flagship research: invoicing

Apps: `apps/invoice-simple-bills.utopia.json` (isb: invoices first), `apps/billable-hours.utopia.json` (bh: time first). Both cover the same set: clients, projects with rates and budgets, time entries and a running timer, expenses with receipts, invoices and estimates with lines, tax, currency, PDF, reminders and reports.

Method: A11 picked the rivals from vendor pages and roundups (first source); rivals 7-10 were never checked. A7 (2026-12-07) checked all ten on their own site or store page (second source, one each; Bonsai's help page refused, so a Bonsai blog page) and recounted the table. A feature counts when that page states it; a page that is silent counts as no, so counts are a floor. Marks: Has / Can (doable with today's blocks) / Needs (a new block).

## Rivals
| # | Name | Platforms (own page) | A11 source | Checked on (A7) |
|---|---|---|---|---|
| 1 | FreshBooks | web, iPhone, Android | https://www.freshbooks.com/features | https://www.freshbooks.com/features |
| 2 | Harvest | browser, desktop, phone | https://www.getharvest.com/time-tracking/time-tracking-and-invoicing-software | https://www.getharvest.com/features |
| 3 | Zoho Invoice | iOS, Android, Windows, Mac | https://www.zoho.com/invoice/features/ | https://www.zoho.com/invoice/features/ |
| 4 | Wave | iPhone | https://apps.apple.com/us/app/id881629660 | https://apps.apple.com/us/app/id881629660 |
| 5 | Clockify | web, desktop, iOS, Android | https://clockify.me/blog/apps-tools/clockify-vs-toggl-vs-harvest/ | https://clockify.me/time-tracking-invoicing |
| 6 | Toggl Track | web, desktop, iOS, Android | https://toggl.com/blog/clockify-vs-toggl | https://toggl.com/features/time-tracking-invoicing |
| 7 | QuickBooks Online | web, mobile | https://www.nerdwallet.com/best/small-business/invoicing-software | https://quickbooks.intuit.com/accounting/invoicing/ |
| 8 | Xero | iPhone, iPad, Android | https://www.nerdwallet.com/best/small-business/invoicing-software | https://www.xero.com/us/explore/invoice-app/ |
| 9 | Bonsai | web | https://thedigitalprojectmanager.com/tools/best-invoicing-software-for-small-business/ | https://www.hellobonsai.com/blog/consultant-billing-software |
| 10 | Paymo | desktop, iOS, Android | https://everhour.com/blog/best-time-tracking-and-invoicing-software/ | https://www.paymoapp.com/features/ |

## Common features (3+ rivals on their own pages)
| Feature | # | Rivals | Change from A11 |
|---|---|---|---|
| Create and send/share an invoice | 10 | all | 6 → 10 |
| Paid / unpaid / overdue status | 6 | Wave, Xero; partly Harvest, Zoho, Toggl, QuickBooks | 4 → 6 (4 partial) |
| Recurring invoices | 6 | 1, 2, 3, 7, 9, 10 | 5 → 6 |
| Online payment by client | 8 | 1, 2, 3, 4, 7, 8, 9, 10 | 4 → 8 |
| Payment reminders | 7 | 1, 3, 4, 7, 8, 9, 10 | 4 → 7 |
| Time entries | 7 | 1, 2, 3, 5, 6, 9, 10 | 5 → 7 |
| Live start/stop timer | 3 | 5, 6, 10 | Harvest out (not stated), Paymo in |
| Bill from tracked time | 6 | 1, 2, 3, 5, 6, 9 | 4 → 6 |
| Billable rates | 5 | 2, 5, 6, 9, 10 | 3 → 5 |
| Expenses with receipts | 5 | 1, 2, 4, 5, 8 | 4 → 5 |
| Reports / charts | 10 | all | 4 → 10 |
| Project budgets | 5 | 2, 5, 6, 9, 10 | 3 → 5 |
| Estimates / quotes | 7 | 1, 3, 4, 7, 8, 9, 10 | new |
| Tax on invoices | 4 | 1, 3, 8, 9 | new |
| Multi-currency | 4 | 2, 8, 9, 10 | new |
| Client list | 3 | 1, 3, 9 | new |

## Marks (before → after A7)
| Feature | isb | bh | How (after) |
|---|---|---|---|
| Create and send/share an invoice | Has | Can → Has | invoices with lines, subtotal, tax and total; send as a PDF or share as text |
| Paid / unpaid / overdue status | Has | Can → Has | Draft, Sent, Paid, and Overdue once unpaid past due; filter chips |
| Recurring invoices | Needs | Needs | Scheduled records (P4) |
| Online payment by client | Needs | Needs | Payment links |
| Payment reminders | Can → Has | Can → Has | "Remind client" opens an email to the client; optional reminder to yourself on the due date |
| Time entries | Can → Has | Has | entries with client, project, hours, rate; filter Unbilled / Invoiced |
| Live start/stop timer | Can → Has | Can → Has | start time kept in the app's data (survives closing), counts up, Stop logs the time (A11 had it as Needs) |
| Bill from tracked time | Can → Has | Can → Has | unbilled entries become invoice lines at their rate; isb also pulls Billable Hours' entries |
| Billable rates | Can → Has | Can → Has | rate per client and per project |
| Expenses with receipts | Can → Has | Can → Has | expense with a camera photo, billable onto an invoice |
| Reports / charts | Has | Has | billed vs paid, by client, hours per day, hours by client |
| Project budgets | Can → Has | Can → Has | budget in hours or money per project with a progress bar |
| Estimates / quotes | Can → Has | Can → Has | an estimate converts to an invoice |
| Tax on invoices | Can → Has | Can → Has | tax % per invoice |
| Multi-currency | Can → Has | Can → Has | currency per client and invoice; totals in the default currency |
| Client list | Can → Has | Can → Has | name, email, currency, rate; amount owed and unbilled hours per client |

## Scores (16 common)
- invoice-simple-bills: before Has 3/16 = 19% (3 of 14 reachable, 21%); after Has 14/16 = 88%, 14 of 14 reachable = 100%. Needs: Recurring records, Payment links.
- billable-hours: before Has 2/16 = 13% (14% of reachable); after Has 14/16 = 88%, 100% of reachable. Needs: same.
- Links: billable-hours shares `entries`; invoice-simple-bills reads `billable-hours/entries` and turns unbilled hours into invoice lines.
