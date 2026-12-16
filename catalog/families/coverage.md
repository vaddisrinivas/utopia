# Family coverage

Written by `npx tsx scripts/families.mts --report`. Do not edit. `test/familyFeatures.test.ts` holds each family's template coverage at or above `catalog/families/coverage.floor.json`; a part that is dropped or a template that loses one fails it.

**What a mark means.** A feature counts as wired when every part it `uses` in its `<family>.features.json` row is provided by a part the family's template lists (`provides` in `catalog/parts/<part>.json`) or by the shell for any app that declares a list. Features marked `gap` need new platform capabilities and are left out of the base. **Template** is the share of buildable features the template can switch on; **best app** and **average app** are the share an app actually carries, given its fields (a part whose fields the app lacks is left out; photo, place, scan and person parts are taken by name).

| Family | Features | Buildable | Template wires | Template | Apps | Best app | Average app |
|---|---|---|---|---|---|---|---|
| Play, stories and quests (`play`) | 59 | 56 | 36 | 64% | 3 | 59% | 51% |
| Tasks and checklists (`tasks`) | 58 | 56 | 53 | 95% | 7 | 91% | 84% |
| Notes and journal (`notes`) | 59 | 55 | 54 | 98% | 7 | 85% | 85% |
| Money, budget and bills (`money`) | 56 | 55 | 47 | 85% | 7 | 73% | 71% |
| Health and habits (`health`) | 60 | 53 | 47 | 89% | 7 | 72% | 69% |
| People and contacts (`people`) | 57 | 53 | 47 | 89% | 7 | 70% | 65% |
| Events, trips and planning (`events`) | 60 | 54 | 45 | 83% | 7 | 74% | 67% |
| Inventory and collections (`inventory`) | 59 | 55 | 53 | 96% | 7 | 78% | 76% |
| Food and cooking (`food`) | 60 | 55 | 50 | 91% | 7 | 80% | 75% |
| Home, pets and garden (`home`) | 60 | 54 | 49 | 91% | 7 | 67% | 63% |
| Study and learning (`learning`) | 60 | 57 | 54 | 95% | 7 | 75% | 69% |
| Work and projects (`work`) | 60 | 58 | 55 | 95% | 7 | 79% | 72% |
| Games, media and hobbies (`fun`) | 60 | 58 | 50 | 86% | 7 | 72% | 66% |
| **All** | | 719 | 640 | 89% | 87 | | |

## What each template does not wire yet

### Play, stories and quests (`play`): 36 of 56

- 1. Scene with text and choices (have): function:sessionBranch
- 2. Clue list with locked, found and points (have): function:sessionGate
- 4. Whose turn it is (have): function:sessionState
- 6. History of every step, view any earlier one (have): function:sessionState, doc:docs/guide/sessions.md
- 11. Scenes, choices, flags and conditions (have): function:sessionBranch, function:sessionGate, doc:docs/guide/sessions.md
- 12. Story state: inventory, stats, relationship (config): function:sessionState, function:sessionMove
- 13. Dice, cards and shuffles from a seed (have): function:sessionShuffle, function:sessionRoll
- 14. Clue by QR, typed code or photo (have): doc:docs/guide/sessions.md
- 18. Rich text and images in scenes (have): component:Media
- 19. Write or change the story inside the app (have): doc:docs/guide/sessions.md
- 20. Branch from an earlier step (have): function:sessionBranch, doc:docs/guide/sessions.md
- 21. Pass and play on one device (have): doc:docs/guide/sessions.md
- 27. Shared session, each step kept, merged between devices (have): doc:docs/guide/sessions.md
- 28. Live play with a join code or QR (have): doc:docs/guide/web-games.md
- 29. Teams and per-person contributions (have): doc:docs/guide/sessions.md
- 31. Game engine for real-time rules (have): component:Game, doc:docs/guide/games.md
- 32. 3D and AR scenes (have): component:Scene3D, component:ARScene
- 33. Gamepad, tilt and keyboard input (have): component:Game
- 37. Library of stories and hunts to start from (config): function:folders
- 44. Export a session as JSON lines (have): doc:docs/guide/sessions.md

### Tasks and checklists (`tasks`): 53 of 56

- 10. Notes in rich text on a task (have): component:RichText
- 43. Add to and read the phone calendar; Google Calendar and .ics (have): function:toGoogle, function:fromGoogle
- 44. Auto-schedule tasks into free time (config): function:freeSlots

### Notes and journal (`notes`): 54 of 55

- 41. Search inside photos and scans (OCR text) (have): native:mediaSearch

### Money, budget and bills (`money`): 47 of 55

- 2. Budget by category with spent, left and a bar (have): function:rollover
- 3. Net worth over time (have): function:worthTrend
- 10. Many currencies with live exchange rates (config): native:fetch
- 17. Envelope or zero-based budgeting with rollover (have): function:rollover, function:targets
- 18. Category targets and savings goals (have): function:targets
- 19. Age of money (have): function:ageOfMoney
- 34. Live bank feed through your own aggregator account (config): native:connector, doc:docs/guide/connectors.md
- 40. Split costs and settle up by simplest payments (have): function:targets

### Health and habits (`health`): 47 of 53

- 13. One-rep-max, volume and plate maths (config): function:mul, function:unitConvert
- 14. Units: kg and lb, km and mi, kcal (have): function:unitConvert, function:unitFormat
- 16. Dose, unit, with food, pills left (config): function:sub
- 18. Food from a scanned barcode (config): native:scan, native:fetch, doc:docs/guide/barcodes.md
- 20. Drug interaction check (config): native:fetch
- 39. Guided audio: sleep sounds, breathing, meditation (config): component:Media

### People and contacts (`people`): 47 of 53

- 10. Phone, email, address, social handles (config): function:phoneParse, function:email
- 11. Phone numbers checked and formatted per country (have): function:phoneValid, function:phoneCheck
- 12. Birthday, anniversary and partial dates (have): function:dateKind
- 15. Notes, gift ideas, things to remember (config): component:RichText
- 19. Deal value and stage (config): function:moneySum
- 42. Push to another CRM through a connector (config): native:connector, doc:docs/guide/connectors.md

### Events, trips and planning (`events`): 45 of 54

- 13. Start, end and time zone per event (have): function:dateAt
- 15. Cost, booking reference, confirmation (config): function:moneySum
- 17. Budget and spending per trip with split (config): function:moneySum
- 18. Weather for the days and place (config): native:fetch, doc:docs/guide/connectors.md
- 19. Flight or train status by number (config): native:fetch, native:connector
- 23. Reminder before an event, per event (have): function:nextStart
- 24. Travel-time and leave-now alert (config): native:fetch
- 28. Add to and read the phone calendar; Google Calendar and .ics (have): function:toGoogle, function:fromGoogle
- 35. Find a free time that fits (have): function:freeSlots

### Inventory and collections (`inventory`): 53 of 55

- 3. Folders: rooms, boxes, shelves (config): function:folders, function:inFolder
- 23. Look up a product in an open database (config): doc:docs/guide/connectors.md

### Food and cooking (`food`): 50 of 55

- 14. Rating, tried, notes and changes (config): component:RichText
- 16. Nutrition from an open food database (config): doc:docs/guide/connectors.md
- 32. Add a recipe's ingredients to the grocery list (config): step:each
- 33. Merge duplicates and total quantities on the list (config): function:dedupe
- 52. Weekly plan fills the grocery list (config): step:each

### Home, pets and garden (`home`): 49 of 54

- 10. Vehicle: odometer, plate, VIN, insurance (config): function:idCheck
- 11. Fill-up: litres, price, full tank, economy (config): function:sub
- 31. Weather-aware watering and frost alerts (config): native:fetch
- 48. Calendar feed of care tasks (have): function:writeIcs
- 50. Cost per km, per month, per room (have): function:div

### Study and learning (`learning`): 54 of 57

- 10. Cloze deletions (fill in the blank) (config): function:regex
- 14. Pronunciation read aloud in the language (config): native:locale
- 24. Remind me when I arrive or leave a place (have): trigger:place

### Work and projects (`work`): 55 of 58

- 16. Rich description with images (have): component:RichText
- 50. Push to a CRM or tracker through a connector (config): native:connector, doc:docs/guide/connectors.md
- 51. Calendar sync and meeting invites (have): function:toGoogle

### Games, media and hobbies (`fun`): 50 of 58

- 9. Rating in stars, half stars and notes (config): component:RichText
- 13. Review and spoiler text (config): component:RichText
- 14. ISBN checked (have): function:idCheck
- 16. Look up a title in an open database (config): doc:docs/guide/connectors.md
- 27. Play audio, video and links in the app (have): component:Video
- 34. Small games from a rules file with scores (have): component:Game, doc:docs/guide/games.md
- 35. Turn-based and party games on one device (have): function:sessionState, function:sessionMove, doc:docs/guide/sessions.md
- 36. Live games with friends on their own phones (have): doc:docs/guide/web-games.md
