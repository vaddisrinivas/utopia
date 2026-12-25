# Family coverage

Written by `npx tsx scripts/families.mts --report`. Do not edit. `test/familyFeatures.test.ts` holds each family's template coverage at or above `catalog/families/coverage.floor.json`; a part that is dropped or a template that loses one fails it.

**What a mark means.** A feature counts as wired when every part it `uses` in its `<family>.features.json` row is provided by a part the family's template lists (`provides` in `catalog/parts/<part>.json`) or by the shell for any app that declares a list. Features marked `gap` need new platform capabilities and are left out of the base. **Template** is the share of buildable features the template can switch on; **best app** and **average app** are the share an app actually carries, given its fields (a part whose fields the app lacks is left out; photo, place, scan and person parts are taken by name).

| Family | Features | Buildable | Template wires | Template | Apps | Best app | Average app |
|---|---|---|---|---|---|---|---|
| Play, stories and quests (`play`) | 59 | 58 | 35 | 60% | 1 | 47% | 47% |
| Tasks and checklists (`tasks`) | 58 | 58 | 49 | 84% | 6 | 79% | 75% |
| Notes and journal (`notes`) | 59 | 58 | 50 | 86% | 6 | 74% | 74% |
| Money, budget and bills (`money`) | 56 | 55 | 45 | 82% | 6 | 67% | 66% |
| Health and habits (`health`) | 60 | 57 | 48 | 84% | 6 | 63% | 61% |
| People and contacts (`people`) | 57 | 56 | 47 | 84% | 6 | 64% | 61% |
| Events, trips and planning (`events`) | 60 | 57 | 44 | 77% | 6 | 70% | 65% |
| Inventory and collections (`inventory`) | 59 | 58 | 50 | 86% | 6 | 74% | 69% |
| Food and cooking (`food`) | 60 | 58 | 50 | 86% | 6 | 69% | 66% |
| Home, pets and garden (`home`) | 60 | 59 | 47 | 80% | 5 | 66% | 60% |
| Study and learning (`learning`) | 60 | 59 | 50 | 85% | 6 | 68% | 62% |
| Work and projects (`work`) | 60 | 60 | 53 | 88% | 11 | 68% | 61% |
| Games, media and hobbies (`fun`) | 60 | 59 | 47 | 80% | 6 | 64% | 61% |
| Shop and sell (`shop`) | 31 | 31 | 19 | 61% | 3 | 55% | 53% |
| Care circles and caregiving (`care`) | 39 | 37 | 0 | 0% | 0 | 0% | 0% |
| Field work and crews (`field`) | 32 | 32 | 22 | 69% | 2 | 69% | 69% |
| World and maps (`world`) | 32 | 32 | 10 | 31% | 3 | 25% | 25% |
| Agents and automations (`agents`) | 30 | 30 | 12 | 40% | 0 | 0% | 0% |
| Studio: record, trim, mix (`studio`) | 32 | 32 | 24 | 75% | 3 | 56% | 56% |
| Live rooms, calls and shared boards (`rooms`) | 34 | 34 | 16 | 47% | 1 | 44% | 44% |
| **All** | | 980 | 718 | 73% | 89 | | |

## What each template does not wire yet

### Play, stories and quests (`play`): 35 of 58

- 1. Scene with text and choices (have): function:sessionBranch
- 2. Clue list with locked, found and points (have): function:sessionGate
- 4. Whose turn it is (have): function:sessionState
- 6. History of every step, view any earlier one (have): function:sessionState, doc:docs/guide/sessions.md
- 9. Story graph for the author (config): native:graphLayout, function:linksTo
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
- 34. Live activity on the lock screen during a round (have): native:liveStart
- 37. Library of stories and hunts to start from (config): function:folders
- 44. Export a session as JSON lines (have): doc:docs/guide/sessions.md
- 59. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts

### Tasks and checklists (`tasks`): 49 of 58

- 10. Notes in rich text on a task (have): component:RichText
- 25. Alarm that rings until acknowledged (have): native:alarmSet
- 38. Photos on an item, synced to your other devices (have): doc:packages/sync/blobs.ts
- 39. Files and PDFs on an item (have): doc:packages/sync/blobs.ts
- 43. Add to and read the phone calendar; Google Calendar and .ics (have): function:toGoogle, function:fromGoogle
- 44. Auto-schedule tasks into free time (config): function:freeSlots
- 54. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts
- 56. Timer on the lock screen while running (have): native:liveStart
- 58. App shortcuts for new, search and done, with a command palette (have): doc:packages/blocks/hotkeys.ts

### Notes and journal (`notes`): 50 of 58

- 9. Graph of linked notes (config): native:graphLayout
- 33. Record and transcribe a meeting or voice memo (have): native:transcribe
- 35. Photos on an item, synced to your other devices (have): doc:packages/sync/blobs.ts
- 36. Files and PDFs on an item (have): doc:packages/sync/blobs.ts
- 38. Open and mark up a PDF inside the app (have): native:docOpen
- 41. Search inside photos and scans (OCR text) (have): native:mediaSearch
- 55. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts
- 57. App shortcuts for new, search and done, with a command palette (have): doc:packages/blocks/hotkeys.ts

### Money, budget and bills (`money`): 45 of 55

- 2. Budget by category with spent, left and a bar (have): function:rollover
- 3. Net worth over time (have): function:worthTrend
- 14. Attach a receipt photo (have): doc:packages/sync/blobs.ts
- 17. Envelope or zero-based budgeting with rollover (have): function:rollover, function:targets
- 18. Category targets and savings goals (have): function:targets
- 19. Age of money (have): function:ageOfMoney
- 34. Live bank feed through your own aggregator account (config): native:connector, doc:docs/guide/connectors.md
- 40. Split costs and settle up by simplest payments (have): function:targets
- 48. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts
- 56. App shortcuts for new, search and done, with a command palette (have): doc:packages/blocks/hotkeys.ts

### Health and habits (`health`): 48 of 57

- 13. One-rep-max, volume and plate maths (config): function:mul, function:unitConvert
- 14. Units: kg and lb, km and mi, kcal (have): function:unitConvert, function:unitFormat
- 16. Dose, unit, with food, pills left (config): function:sub
- 19. Food search in an offline nutrition dataset (config): native:packInstall, native:packRead, native:mediaSearch
- 25. Alarm that rings until acknowledged (have): native:alarmSet
- 30. Timer on the lock screen while running (have): native:liveStart
- 37. Record a GPS route in the background (have): native:trackStart, native:trackStop
- 39. Guided audio: sleep sounds, breathing, meditation (config): component:Media
- 55. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts

### People and contacts (`people`): 47 of 56

- 8. Family tree or relationship graph (config): native:graphLayout
- 10. Phone, email, address, social handles (config): function:phoneParse, function:email
- 11. Phone numbers checked and formatted per country (have): function:phoneValid, function:phoneCheck
- 12. Birthday, anniversary and partial dates (have): function:dateKind
- 15. Notes, gift ideas, things to remember (config): component:RichText
- 27. Import the whole address book, find duplicates, write back (have): native:contactsImport, native:contactsMerge
- 30. Write an NFC tag with my card (have): native:nfcWrite
- 42. Push to another CRM through a connector (config): native:connector, doc:docs/guide/connectors.md
- 55. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts

### Events, trips and planning (`events`): 44 of 57

- 8. Offline map of a trip (have): native:mapRegionAdd
- 13. Start, end and time zone per event (have): function:dateAt
- 15. Cost, booking reference, confirmation (config): function:moneySum
- 17. Budget and spending per trip with split (config): function:moneySum
- 18. Weather for the days and place (config): native:fetch, doc:docs/guide/connectors.md
- 19. Flight or train status by number (config): native:fetch, native:connector
- 24. Travel-time and leave-now alert (config): native:fetch
- 25. Alarm that rings until acknowledged (have): native:alarmSet
- 28. Add to and read the phone calendar; Google Calendar and .ics (have): function:toGoogle, function:fromGoogle
- 35. Find a free time that fits (have): function:freeSlots
- 52. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts
- 54. Timer on the lock screen while running (have): native:liveStart
- 60. App shortcuts for new, search and done, with a command palette (have): doc:packages/blocks/hotkeys.ts

### Inventory and collections (`inventory`): 50 of 58

- 3. Folders: rooms, boxes, shelves (config): function:folders, function:inFolder
- 15. Photos of an item and its receipt (have): doc:packages/sync/blobs.ts
- 18. Manual or warranty PDF kept with the item (have): doc:packages/sync/blobs.ts
- 19. Open and mark up a PDF inside the app (have): native:docOpen
- 23. Look up a product in an open database (config): doc:docs/guide/connectors.md
- 24. Product from an offline reference dataset (config): native:packInstall, native:packRead, native:mediaSearch
- 31. Write an NFC tag for a shelf (have): native:nfcWrite
- 55. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts

### Food and cooking (`food`): 50 of 58

- 14. Rating, tried, notes and changes (config): component:RichText
- 16. Nutrition from an open food database (config): doc:docs/guide/connectors.md
- 17. Nutrition and ingredient search offline (config): native:packInstall, native:packRead, native:mediaSearch
- 27. Photos on an item, synced to your other devices (have): doc:packages/sync/blobs.ts
- 33. Merge duplicates and total quantities on the list (config): function:dedupe
- 39. Timer on the lock screen while running (have): native:liveStart
- 40. Alarm that rings until acknowledged (have): native:alarmSet
- 56. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts

### Home, pets and garden (`home`): 47 of 59

- 10. Vehicle: odometer, plate, VIN, insurance (config): function:idCheck
- 11. Fill-up: litres, price, full tank, economy (config): function:sub
- 17. Photos before and after (have): doc:packages/sync/blobs.ts
- 18. Warranty and receipt kept with the item (have): doc:packages/sync/blobs.ts
- 19. Open and mark up a PDF inside the app (have): native:docOpen
- 21. Plant care facts from a reference dataset (config): native:packInstall, native:packRead, native:mediaSearch
- 30. Alarm that rings until acknowledged (have): native:alarmSet
- 34. Write an NFC tag on the plant pot or fuse box (have): native:nfcWrite
- 35. Log a trip's distance in the background (have): native:trackStart, native:trackStop
- 48. Calendar feed of care tasks (have): function:writeIcs
- 50. Cost per km, per month, per room (have): function:div
- 57. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts

### Study and learning (`learning`): 50 of 59

- 10. Cloze deletions (fill in the blank) (config): function:regex
- 14. Pronunciation read aloud in the language (config): native:locale
- 24. Remind me when I arrive or leave a place (have): trigger:place
- 29. Transcribe a lecture recording (have): native:transcribe
- 43. Open and mark up a PDF inside the app (have): native:docOpen
- 44. Photos on an item, synced to your other devices (have): doc:packages/sync/blobs.ts
- 45. Files and PDFs on an item (have): doc:packages/sync/blobs.ts
- 55. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts
- 60. App shortcuts for new, search and done, with a command palette (have): doc:packages/blocks/hotkeys.ts

### Work and projects (`work`): 53 of 60

- 16. Rich description with images (have): component:RichText
- 20. Timer on the lock screen while running (have): native:liveStart
- 25. Record and transcribe a meeting (have): native:transcribe
- 50. Push to a CRM or tracker through a connector (config): native:connector, doc:docs/guide/connectors.md
- 51. Calendar sync and meeting invites (have): function:toGoogle
- 57. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts
- 60. App shortcuts for new, search and done, with a command palette (have): doc:packages/blocks/hotkeys.ts

### Games, media and hobbies (`fun`): 47 of 59

- 9. Rating in stars, half stars and notes (config): component:RichText
- 13. Review and spoiler text (config): component:RichText
- 14. ISBN checked (have): function:idCheck
- 16. Look up a title in an open database (config): doc:docs/guide/connectors.md
- 26. Photos on an item, synced to your other devices (have): doc:packages/sync/blobs.ts
- 27. Play audio, video and links in the app (have): component:Video
- 30. Download for offline listening (config): doc:packages/sync/blobs.ts
- 31. Read an ebook or PDF in the app (have): native:docOpen
- 34. Small games from a rules file with scores (have): component:Game, doc:docs/guide/games.md
- 35. Turn-based and party games on one device (have): function:sessionState, function:sessionMove, doc:docs/guide/sessions.md
- 36. Live games with friends on their own phones (have): doc:docs/guide/web-games.md
- 59. Home-screen numbers and widgets (phone and Utopia home) (have): doc:packages/runtime/contributes.ts

### Shop and sell (`shop`): 19 of 31

- 5. Order total and currency (config): permission:share
- 9. Saved views: open, mine, overdue (config): doc:docs/guide/index.md
- 15. Remind when a ticket is due (have): permission:notifications
- 16. Daily digest of open tickets (have): permission:notifications
- 17. Share a ticket list with the team (have): permission:share
- 18. Per-record roles: only the owner edits a ticket (config): doc:docs/decisions/0088-per-record-roles-on-merge.md
- 19. Customer sees only their own order (viewer role) (config): doc:docs/decisions/0088-per-record-roles-on-merge.md
- 20. Export orders as CSV (have): permission:share
- 24. Edit history per row (have): doc:docs/decisions/0088-per-record-roles-on-merge.md
- 28. Works offline and syncs later (have): doc:docs/guide/index.md
- 30. Always-on automation: notify when an urgent ticket arrives (have): doc:docs/decisions/0020-relay-never-trusted.md
- 31. Start from a shop or desk template (have): doc:catalog/families/shop.template.json

### Care circles and caregiving (`care`): 0 of 37

- 1. Circle home: who is cared for, who helps (have): component:List, component:Card
- 2. Person page: needs, contacts, notes (have): component:Card, component:Markdown
- 3. Shared care calendar by person (have): component:Calendar
- 4. Today view: what is due now (config): component:List, function:count
- 5. Handover note between shifts (have): component:Markdown
- 6. Care team member list with roles (have): component:List
- 7. Dependent profile: age, allergies, conditions (have): component:TextField
- 8. Emergency contacts with one-tap call (config): component:Button
- 9. Medication list with dose and schedule (have): component:List
- 10. Doctor and appointment details (config): component:Calendar
- 11. Insurance and ID numbers kept private (config): component:TextField
- 12. Quick log: meal, mood, bathroom, walk (have): component:Button
- 13. Photo attached to a log entry (have): component:Image
- 14. Voice note on a visit (have): native:transcribe
- 16. Dose reminder at a set time (have): trigger:time
- 17. Reminder that keeps ringing until acknowledged (have): native:alarmSet
- 18. Missed dose alert to the circle (config): trigger:time
- 19. Refill reminder from pill count (config): function:count
- 20. Recurring shifts and visits (config): component:Calendar
- 21. Invite a family member or paid carer (have): step:native
- 22. Per-person view rights (read, log, admin) (config): component:ChoicePicker
- 23. Share a summary with a doctor (config): component:Markdown
- 24. Bulk import contacts into the circle (have): native:contactsImport, native:contactsMerge
- 25. Timeline of everything logged for a person (have): component:List
- 26. Who changed what, and when (config): component:List
- 27. Mood and sleep trend chart (config): component:Chart
- 28. Adherence rate per medication (config): component:Ring, function:count
- 29. Vitals chart (blood pressure, weight) (config): component:Chart
- 31. Home-screen widget: next dose or visit (config): component:Stat
- 32. Live status on the lock screen during a visit (have): native:liveStart
- 33. Works on phone, tablet and watch (config): component:GridLayout
- 34. Logs kept offline and merged later (have): step:append
- 35. Health data stays on the device and circle (have): component:Badge
- 36. Lock the app behind device auth (config): component:Badge
- 37. Summarize the week for the family (config): component:Markdown
- 38. Export a care report (config): step:native
- 39. Start from a care template (elder, child, pet) (have): doc:catalog/families/README.md

### Field work and crews (`field`): 22 of 32

- 1. Offline forms that fill with no signal (have): doc:docs/decisions/0074-independent-devices.md
- 8. Skip logic: show a field only when another has an answer (config): step:if
- 9. Calculated fields (totals, scores) (config): function:add
- 11. Work for days with no network, nothing lost (have): doc:docs/decisions/0074-independent-devices.md
- 14. Offline map tiles for a survey region (have): native:mapRegionAdd
- 15. Record a GPS route while walking a site (have): native:trackStart, native:trackStop
- 22. Per-record roles: collectors edit own, lead sees all (have): doc:docs/decisions/0088-per-record-roles-on-merge.md
- 24. Export results as GeoJSON or CSV (config): step:native
- 25. Import a list of sites to visit (config): step:native
- 26. Print or PDF a finished inspection (config): step:native

### World and maps (`world`): 10 of 32

- 1. Place a virtual object on a real surface (have): component:ARScene, native:arStart
- 2. Anchor stays put when you walk around (have): component:ARScene
- 3. Scale and rotate a placed object with two fingers (config): component:ARScene
- 4. Save a placement and reopen it later (config): component:ARScene, doc:docs/guide/ar.md
- 5. Measure a distance between two points (config): component:ARScene
- 6. Place several objects in one scene (have): component:ARScene
- 7. Share a placed scene with another person (config): component:ARScene
- 9. Drop a toy and watch it fall and bounce (have): component:Game
- 10. Gravity follows the tilt of the phone (have): native:motion, component:Game
- 11. Push and fling a toy with a finger (have): component:Game
- 12. Stack blocks that topple (have): component:Game
- 13. Choose toy material (bouncy, heavy, floaty) (config): component:Game
- 14. Reset the toy box in one tap (config): component:Game
- 15. Toys collide with real surfaces in AR (config): component:ARScene, component:Game
- 16. Slow motion and pause (config): component:Game
- 17. Score or goal for a toy challenge (config): component:Game, doc:docs/guide/games.md
- 18. Tap on collision (have): component:Game
- 23. Haptic cue when a placement snaps to a surface (config): component:ARScene
- 26. Record a short clip of the scene (config): component:ARScene
- 28. Works on phone, tablet and headset (config): doc:docs/guide/ar.md
- 29. Falls back to a flat 2D view without AR (config): component:ARScene, component:Game
- 30. Works offline (have): doc:docs/guide/ar.md

### Agents and automations (`agents`): 12 of 30

- 1. Name, goal, grants and daily call budget per agent (have): permission:notifications
- 3. Pause, resume and revoke one grant (have): doc:docs/guide/calls.md
- 5. Custom logic written as a JSON action list (config): step:if
- 8. Trigger when a webhook arrives (have): trigger:webhook
- 9. Trigger on arriving at or leaving a place (have): trigger:place
- 10. Trigger on battery or network change (have): trigger:battery, trigger:network
- 11. Branch with if/else steps (have): step:if
- 12. Loop over a list of items (have): step:each
- 13. Ask the AI inside a step (have): step:ask
- 14. Call a connector or another app (have): step:call
- 15. Notify with Done and Snooze buttons (have): trigger:notify
- 16. Speak a result aloud (config): trigger:speak
- 17. Edit an agent as a JSON list, with preview (config): step:script
- 18. Daily call budget stops a runaway agent (have): doc:docs/guide/calls.md
- 19. Grants limited to named hosts and permissions (have): permission:notifications
- 22. Fork a shared agent and change it (config): doc:docs/guide/fork.md
- 28. Undo the last change an agent made (config): step:set
- 30. Export an agent and its history (config): step:native

### Studio: record, trim, mix (`studio`): 24 of 32

- 2. Record video from the camera (have): permission:camera, component:Video
- 5. Timeline of clips (config): component:TimeGrid
- 23. Share a take with a link (have): permission:share
- 25. Keep takes on the device (have): doc:packages/sync/blobs.ts
- 26. Undo and redo edits (config): doc:docs/guide/data-model.md
- 27. Spatial placement of a track in 3D (config): component:Scene3D, permission:ar
- 28. Head-tracked listening preview (config): permission:accelerometer
- 29. Presets: podcast, voice memo, music (config): doc:docs/guide/child-apps.md

### Live rooms, calls and shared boards (`rooms`): 16 of 34

- 1. Start a voice or video call from a room (have): permission:rtc
- 2. Join a room by link or code (have): step:native, doc:docs/reference/native.md
- 3. Video tiles for each person in the call (have): component:Video, permission:rtc
- 4. Shared whiteboard everyone draws on (have): component:Sketch
- 6. Live cursors and who is online (have): doc:docs/reference/app-file.md
- 7. Share a screen or a file into the room (have): native:dropFile
- 8. Watch a video together, play and pause in sync (have): component:Video, component:Media
- 13. Repeat a room every week (config): step:add
- 15. Photo of the whiteboard kept in the room (have): native:pickImage
- 19. Notes and action items per room (config): component:RichText
- 21. Undo and version history of the board (have): doc:docs/reference/features.md
- 26. Open the room at its start time (config): native:openUrl
- 27. Next room on a widget and watch (have): doc:docs/reference/features.md
- 28. Same room on phone, desktop, TV and watch (have): native:device
- 29. Notes and boards work offline, calls need a network (have): native:network
- 31. Media goes device to device, not through a server (have): permission:rtc
- 32. Keyboard shortcuts for mute, camera and hand (have): doc:docs/reference/features.md
- 34. Start a room from a preset (family call, study, film) (config): doc:catalog/families/rooms.template.json
