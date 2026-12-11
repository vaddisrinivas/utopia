# Grocery list: flagship research

Apps: `apps/grocery-run.utopia.json` (A1: aisle-sorted run with progress and a meal planner), `apps/cart-pal.utopia.json` (A2: store-first list with a ring, confetti and "Usuals").

Method: A11 took the top 10 from ranking articles (first source). A7 (2026-12-07) checked each rival on its own site or store page (second source, one each) and recounted the table. A feature counts when that page states it; a page that is silent counts as no, so counts are a floor. Marks: Has / Can (doable with today's blocks) / Needs (a new block).

## App notes (after A7)

- A1 grocery-run: items (name, qty, aisle, store, note, got, photo, code) sorted by aisle; aisle guessed from 47 staples and what you used before; suggestions while typing; meals with ingredients on dates; voice, photo, barcode with Open Food Facts lookup.
- A2 cart-pal: the same item shape, sorted by store then aisle; "Where are you shopping?" drives the list, ring and confetti; Usuals learned from what you add, with "Restock my regulars"; meals; voice, photo, barcode.

## 10 rivals

| # | Rival | Platforms (own page) | A11 source | Checked on (A7) |
|---|---|---|---|---|
| 1 | AnyList | iOS, Android, web, Mac | https://www.nerdwallet.com/article/finance/best-grocery-list-apps | https://anylist.com/features |
| 2 | Bring! | iPhone, iPad, Apple Watch, web | https://www.nerdwallet.com/finance/learn/best-grocery-list-apps | https://apps.apple.com/us/app/-/id580669177 |
| 3 | OurGroceries | iOS, Android | https://apps.apple.com/us/app/-/id325851015 | https://apps.apple.com/us/app/-/id325851015 |
| 4 | Out of Milk | iOS, Android, web | https://www.lilachbullock.com/best-grocery-list-app/ | https://outofmilk.com |
| 5 | Listonic | iOS, Android, web | https://listonic.com/best-grocery-list-apps | https://listonic.com |
| 6 | Cozi | iPhone, Android, web | https://www.itechguides.com/best/shopping-list-apps/ | https://www.cozi.com/shopping-lists/ |
| 7 | Google Keep | web, iOS, Android | https://www.techbloat.com/the-best-grocery-list-apps.html | https://workspace.google.com/intl/en_ie/products/keep |
| 8 | Apple Reminders | iPhone, iPad, Mac | https://www.yahoo.com/lifestyle/5-best-grocery-list-apps-153000285.html | https://support.apple.com/guide/ipad/make-a-grocery-list-ipada1cbe305/17/ipados |
| 9 | Paprika | iOS, Android, Mac, Windows | https://windowsreport.com/grocery-list-software/ | https://paprikaapp.com/ |
| 10 | Instacart | iPhone, iPad | https://www.foodrepublic.com/2210974/grocery-shopping-apps-customers-love/ | https://apps.apple.com/us/app/-/id545599256 |

## Common features (3+ rivals on their own pages)

| Feature | #rivals | Which | Change from A11 |
|---|---|---|---|
| Shared real-time lists | 7 | 2,3,4,5,6,7,8 | 8 → 7 |
| Auto aisle/category grouping | 5 | 2,3,5,8,9 | 6 → 5 (Cozi's sections are typed by hand) |
| Check off items | 10 | basic; 3,5,6,7,9 say so | kept as basic |
| Quantities / notes per item | 6 | qty 2,3,4; notes only 5,7,8 | 5 → 6 |
| Recipe to list | 3 | 2,6; 3 adds a recipe's ingredients | 4 → 3 |
| Meal planning | 3 | 6,9; 5 partly | |
| Suggestions as you type | 4 | 2,3,4,5 | 5 → 4 |
| Multiple lists / stores | 7 | 2,3,4,6,7,8,9 | 8 → 7 |
| Voice add | 5 | 1,2,3,5,8 | |
| Photos on items | 6 | 2,3,4,5,7,8 | new |
| Barcode scan to add | 3 | 3,4,9 | new |

Dropped (under 3 on own pages): price / budget tracking (Listonic only), location reminders (none), offline use (Cozi, Keep; every Utopia app is offline anyway), favourites / repeat staples (Listonic, Instacart).

## Marks (before → after A7)

| Feature | A1 | A2 | How (after) |
|---|---|---|---|
| Shared real-time lists | Needs → Has | Needs → Has | live share with roles (shared.ts): who's in and Invite on the list, "Who's getting it" on each item; S1 |
| Auto aisle grouping | Has | Has | aisle guessed from staples and past items; list sorted by aisle, aisle chips |
| Check off items | Has | Has | tick, a done section, clear ticked |
| Quantities / notes | Has | Has | qty with −/+ and a note per item |
| Recipe to list | Can → Has | Can → Has | meals with ingredients; "Add ingredients" skips what's already listed |
| Meal planning | Can → Has | Can → Has | meals on dates, "This week", add the week's ingredients |
| Suggestions as you type | Can → Has | Can → Has | chips under the name field from staples (and Usuals in A2); A11 had it as Needs |
| Multiple lists / stores | Can → Has | Can → Has | store per item, store chips |
| Voice add | Can → Has | Can → Has | dictate into the item name |
| Photos on items | Has | Has | camera photo per item |
| Barcode scan to add | Has | Can → Has | scan, name looked up on Open Food Facts |

## Coverage (11 common)

- grocery-run: before Has 5/11 = 45% (5 of 10 reachable, 50%); after A7 Has 10/11 = 91%; after S1 (sharing) Has 11/11 = 100%.
- cart-pal: before Has 4/11 = 36% (40% of reachable); after A7 Has 10/11 = 91%; after S1 Has 11/11 = 100%.
- Links: both share `items` {name, qty, aisle, store, note, got, photo, code}. A recipe app's workflow can add to grocery-run's `items`; it should write `got: false`.

## Top missing blocks (feature count)

- None of the 11. Shared spaces landed in S1 (live share, roles, who's in, assignee); sharing needs your own relay, and changes arrive within about 20 s, not instantly.
