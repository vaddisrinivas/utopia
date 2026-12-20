# Flagship research: fifty apps against their top-10 rivals

Method: 25 categories, two catalog apps each (50 apps). Per category: ten rivals found by web search (one source link each, in `flagship/<category>.md`), common features = shared by at least 3 of the 10.
Coverage = Has / common. Reachable = (Has + Can) / common. "Can" = doable with today's blocks (A2UI basic catalog + kit + ops + native). "Needs" = a new block.

Caveats
- Sources are mostly roundup articles and store pages; per-rival feature counts are approximate. Spot-check before quoting outside.
- Starter `showcase` is a component demo with no rival category, so it is left out; fifty is filled from the catalog.
- Recipes has 9 rivals (no tenth found). Some rivals in invoicing, project-boards and period-tracking appear only in the rival table, not in feature counts.
- Marks come from reading the app JSON; "Has" is only what the app does today.
- Correction (review): "Sync across devices" is a shell feature every app already has (encrypted relay, a synced folder, WebDAV or Google Drive), so it counts as Has for all fifty; the figures below understate coverage by about one feature per app. What is still missing is sharing a list with other people (shared spaces, roadmap Y13). CSV import and export per list is planned (Y12). Phone home-screen widgets don't exist yet (in-app home widgets do), so "Home widgets" is a Needs, not a Can.
- Feature lists are a first pass. Before building, each category's rival features are checked against the rivals' own pages (roadmap A7).

## Summary

| App | Category | Catalog file | Coverage | Reachable | Top missing blocks |
| --- | --- | --- | --- | --- | --- |
| notes (starter) | Notes | apps/notes.utopia.json | 86% | 86% | Shared spaces, meeting transcription, web clipper; 91% against Apple Notes and Keep (flagship/notes-parity.md) |
| notes-quick-pad | Notes | apps/notes-quick-pad.utopia.json | 86% | 86% | Shared spaces, meeting transcription, web clipper; 91% against Apple Notes and Keep (flagship/notes-parity.md) |
| my-day (starter) | Tasks | apps/my-day.utopia.json | 87% | 87% | Sync/accounts (shared lists), Drag reorder |
| homestretch-tasks | Tasks | apps/homestretch-tasks.utopia.json | 87% | 87% | Sync/accounts (shared lists), Drag reorder |
| habits (starter) | Habits | apps/habits.utopia.json | 85% | 85% | Recurring reminders (blocked by tests), Health data |
| alcohol-free-days | Habits | apps/alcohol-free-days.utopia.json | 92% | 92% | Shared spaces |
| money (starter) | Budget | apps/money.utopia.json | 100% | 100% | Live bank sync (paid aggregator; file import done). 91% of YNAB: flagship/budget-parity.md |
| envelope-budget | Budget | apps/envelope-budget.utopia.json | 100% | 100% | 94% of Goodbudget: flagship/budget-parity.md |
| group-expenses | Expense split | apps/group-expenses.utopia.json | 85% | 85% | Shared spaces, receipt itemizing (OCR) (A7b) |
| split-bills | Expense split | apps/split-bills.utopia.json | 85% | 85% | Shared spaces, receipt itemizing (OCR) (A7b) |
| planner-event-calendar | Calendar | apps/planner-event-calendar.utopia.json | 85% | 85% | Shared calendars and invites, Timeline view |
| planner-day-blocks | Calendar | apps/planner-day-blocks.utopia.json | 85% | 85% | Timeline view, Shared calendars |
| daily-journal | Journal | apps/daily-journal.utopia.json | 90% | 90% | Phone widgets, health data (A7a) |
| mood-journal | Journal | apps/mood-journal.utopia.json | 90% | 90% | Phone widgets, health data (A7a) |
| food (starter) | Recipes | apps/food.utopia.json | 87% | 87% | Web recipe import, OCR (A7a) |
| healthy-recipes | Recipes | apps/healthy-recipes.utopia.json | 87% | 87% | Web recipe import, OCR (A7a) |
| calorie-log | Nutrition | apps/calorie-log.utopia.json | 90% | 90% | Watch app, Shared spaces |
| nutri-meal-plan-week | Nutrition | apps/nutri-meal-plan-week.utopia.json | 90% | 90% | Watch app, Shared spaces |
| gym-lift-log | Strength workouts | apps/gym-lift-log.utopia.json | 84% | 84% | Health/wearable data, Watch app, Lock-screen live timer |
| hiit-circuits | Strength workouts | apps/hiit-circuits.utopia.json | 84% | 84% | Health/wearable data, Watch app, Lock-screen live timer |
| run-pace-log | Running | apps/run-pace-log.utopia.json | 52% | 64% | Background GPS, Health/wearable data, OS widgets, Shared spaces |
| marathon-plan | Running | apps/marathon-plan.utopia.json | 52% | 64% | Background GPS, Health/wearable data, OS widgets, Shared spaces |
| sleep-log | Sleep | apps/sleep-log.utopia.json | 63% | 63% | Background sensing, Health data, Audio library, OS widgets |
| sleep-wind-down | Sleep | apps/sleep-wind-down.utopia.json | 63% | 63% | Background sensing, Health data, Audio library, OS widgets |
| calm-sit-timer | Meditation | apps/calm-sit-timer.utopia.json | 60% | 60% | Audio library, Health data (mindful minutes), Video library |
| breathwork | Meditation | apps/breathwork.utopia.json | 60% | 60% | Audio library, Health data (mindful minutes), Video library |
| grocery-run | Grocery list | apps/grocery-run.utopia.json | 91% | 91% | Shared spaces (A7b) |
| cart-pal | Grocery list | apps/cart-pal.utopia.json | 91% | 91% | Shared spaces (A7b) |
| reading-log | Books | apps/reading-log.utopia.json | 80% | 80% | Shared spaces (book clubs), phone widgets, ebook reader (A7a) |
| book-notes | Books | apps/book-notes.utopia.json | 80% | 80% | Shared spaces (book clubs), phone widgets, ebook reader (A7a) |
| focus-pomo-rounds | Focus timer | apps/focus-pomo-rounds.utopia.json | 92% | 100% | Watch app |
| deep-focus | Focus timer | apps/deep-focus.utopia.json | 92% | 100% | Watch app |
| flashcards | Language / flashcards | apps/flashcards.utopia.json | 100% | 100% | Read aloud in the card's language (A7c) |
| lingolane-words | Language / flashcards | apps/lingolane-words.utopia.json | 100% | 100% | Read aloud in the card's language (A7c) |
| business-card (starter) | Contacts / card | apps/business-card.utopia.json | 64% | 64% | OCR of paper cards, NFC write (P11), Wallet pass, send to CRMs, profile enrichment (A7c) |
| crm-contact-book | Contacts / card | apps/crm-contact-book.utopia.json | 64% | 64% | OCR of paper cards, send to CRMs, profile enrichment (A7c) |
| planner-trip-itinerary | Travel | apps/planner-trip-itinerary.utopia.json | 75% | 75% | Shared spaces (Y13), email/booking import; map with many pins now in P28 (A7c) |
| carry-on-check | Travel | apps/carry-on-check.utopia.json | 75% | 75% | Shared spaces (Y13), email/booking import (A7c) |
| med-daily-doses | Medication | apps/med-daily-doses.utopia.json | 80% | 80% | Drug database, Persistent alarms |
| pill-organizer | Medication | apps/pill-organizer.utopia.json | 80% | 80% | Drug database, Persistent alarms |
| plant-watering | Plant care | apps/plant-watering.utopia.json | 80% | 80% | Vision AI (identify from a photo) |
| plant-care | Plant care | apps/plant-care.utopia.json | 80% | 80% | Vision AI (identify from a photo) |
| invoice-simple-bills | Invoicing | apps/invoice-simple-bills.utopia.json | 88% | 88% | Scheduled recurring invoices, payment links (A7b) |
| billable-hours | Invoicing | apps/billable-hours.utopia.json | 88% | 88% | Scheduled recurring invoices, payment links (A7b) |
| kanban-sprint-board | Project boards | apps/kanban-sprint-board.utopia.json | 75% | 75% | Drag reorder, swimlanes, change triggers, shared spaces (A7c) |
| project-task-board | Project boards | apps/project-task-board.utopia.json | 75% | 75% | Drag reorder, swimlanes, change triggers, shared spaces (A7c) |
| cycle-period-tracker | Period tracking | apps/cycle-period-tracker.utopia.json | 100% | 100% | none |
| cycle-symptom-notes | Period tracking | apps/cycle-symptom-notes.utopia.json | 100% | 100% | none |
| fuel-log | Car care | apps/fuel-log.utopia.json | 100% | 100% | none |
| car-care | Car care | apps/car-care.utopia.json | 100% | 100% | none |

Mean coverage across the 50 is about 31%; mean reachable about 74%. Most of the gap between the two needs no new block, only more use of today's blocks.

## Ranked missing building blocks (all fifty)

Counted by how many of the 25 categories name the block as Needs (approximate, from the category files).

1. Sync/accounts (shared and multi-device data): about 18 categories. Biggest gap; for shared lists, trips, expenses and boards it is "Shared spaces".
2. Recurring reminders (repeat, cancel, follow edits; `notify` is one-shot): tasks, habits, budget, medication, plant care, invoicing, period, car, calendar. About 9.
3. Import/export CSV (and ICS, deck files): budget, journal, contacts, books, flashcards, car, calendar. About 7.
4. Health / wearable data (heart rate, sleep, workouts): habits, running, sleep, meditation. 4.
5. Interval / phase timer that keeps running (rest timers, paced breathing, billable timer): strength, meditation, invoicing. 3.
6. Audio library with offline cache (guided sessions, sleep sounds): sleep, meditation. 2.
7. Drag reorder: tasks, project boards. 2.
8. Barcode food database (search + scan lookup): nutrition, grocery. 2.
9. Background GPS and background tasks (live run tracking, audio cues, sleep sensing): running, sleep. 2.
10. Web / email import (recipe pages, booking confirmations): recipes, travel. 2.

Next: Rich text editor, Timeline (time-grid) view, Autocomplete, Geofence reminders, Vision AI (photo to text), Persistent alarms, Change triggers (flows on edit), OCR, Wallet pass, Payment links, Drug database, Wiki links, Canvas/draw.

Per-category files: `docs/research/flagship/<category>.md` (notes, tasks, habits, budget, expense-split, calendar, journal, recipes, nutrition, strength-workouts, running, sleep, meditation, grocery-list, books, focus-timer, language-flashcards, contacts-business-card, travel, medication, plant-care, invoicing, project-boards, period-tracking, car-care).

## Flagship rubric scorer (K05)

`npx tsx scripts/flagship-score.mts` scores each showcase app against its family's rival matrix (`catalog/families/<family>.features.json`); result in `flagship/scores.md`. Score = features not marked gap whose cited parts (`function:`, `component:`, ...) the app JSON uses, over all family features. Previews sort last. Advisory: the owner can veto the picks. Fixed-by-script mapping app to family is `SHOWCASE_FAMILY` in the script.
