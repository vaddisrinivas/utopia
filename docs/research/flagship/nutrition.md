# Flagship research: Nutrition

Apps: A = `calorie-log.utopia.json` (Calorie Log: a diary-first counter); B = `nutri-meal-plan-week.utopia.json` (Weekly Meal Plan: planning-first, with the day's eating tracked against the plan).

Method (A7, checked 2026-12-07): each rival's own page (store listing or site; one per rival, listed below). Per feature, a page that says it counts 1, one that only implies it counts ½; a feature is common at 3 or more. Store listings leave out what every app does, so counts are a floor. A11's first pass took counts from roundups; rows it had wrong are fixed here.

## Top 10 rivals

| # | Rival | Platforms | Own page checked |
|---|---|---|---|
| 1 | MyFitnessPal | iOS, Android, web | https://apps.apple.com/us/app/myfitnesspal-calorie-counter/id341232718 |
| 2 | Cronometer | iOS, Android, web | https://cronometer.com/ |
| 3 | Lose It! | iOS, Android, web | https://apps.apple.com/us/app/-/id297368629 |
| 4 | MacroFactor | iOS, Android | https://apps.apple.com/us/app/macrofactor-macro-tracker/id1553503471 |
| 5 | Yazio | iOS, Android | https://apps.apple.com/us/app/yazio-calorie-counter-diet/id946099227 |
| 6 | Noom | iOS, Android | https://apps.apple.com/us/app/noom-healthy-weight-loss/id634598719 |
| 7 | FatSecret | iOS, Android, web | https://apps.apple.com/us/app/-/id347184248 |
| 8 | MyNetDiary | iOS, Android, web | https://www.mynetdiary.com/ |
| 9 | SnapCalorie | iOS, Android | https://www.snapcalorie.com/ |
| 10 | PlateLens | iOS, Android | https://apps.apple.com/app/id6758055385 |

## Common features (score 3+)

Marks are after A7. Has = built and working; Needs = a new block.

| Feature | Score | Rivals (says; implies) | A | B | Block if Needs |
|---|---|---|---|---|---|
| Food log by meal | 6.5 | 1,4,5,7,10; 3,6,8 | Has | Has (planned meals by slot, ticked as eaten) | |
| Daily calorie total | 5.5 | 1,10; 2,3,4,5,6,7,9 | Has | Has (planned and eaten) | |
| Calorie goal and remaining | 4.5 | 10; 1,2,3,4,5,6,7 | Has (ring, left, exercise adds) | Has | |
| Macros with targets | 9.5 | 1,2,3,4,5,7,8,9,10; 6 | Has | Has | |
| Food database search | 9 | 1-8; 9,10 | Has (Open Food Facts via fetch, scaled by grams) | Has (same, fills a meal) | |
| Barcode scanning | 8 | 1,2,3,4,5,7,8,10 | Has (scan + Open Food Facts; phones) | Has (same) | |
| Weight tracking | 8.5 | 1,2,3,4,6,7,8,10; 5 | Has (list + line) | Has (list + line) | |
| Trend charts | 6.5 | 2,3,5,8,10; 1,4,9 | Has | Has | |
| Personalised calorie target | 8 | 1,3,4,5,8,10; 2,6,7,9 | Has (Mifflin-St Jeor, activity, goal) | Has (own calculator; prefers Calorie Log's goals) | |
| Meal planning | 7.5 | 1,3,5,6,7,8,9; 10 | Has (today's plan from B, "Log it") | Has (week calendar, recipes, shopping list) | |
| Recipes / custom foods | 8 | 1,2,3,4,5,7; 6,8,9,10 | Has (My foods, one-tap log) | Has (recipe library with ingredients) | |
| Water tracking | 6.5 | 1,5,7,8,10; 2,3,6 | Has | Has | |
| Reminders | 4 | 5,7,10; 1,8 | Has (repeating meal and weigh-in) | Has (weekly plan, daily tick-off) | |
| AI logging (photo, voice, text) | 9 | 1,2,3,4,6,7,8,9,10 | Has for text and voice (ask + dictate); photo Needs | Has for text and voice; photo Needs | Vision AI (photo part) |
| Fasting timer | 5 | 1,3,5,6,10 | Has (saved end time, notify, log after reopening) | Has | |
| Logging streak | 6 | 1,3,4,7,8,10 | Has | Has | |
| Exercise and steps | 8 | 1,3,4,5,6,7,8,10 | Has (exercise kcal adds to budget; steps) | Has | |
| AI coach / insights | 6 | 1,4,5,8,9,10 | Has (ask on today's totals) | Has | |
| Sync across devices | 9 | 1-8,10 | Has (shell) | Has (shell) | |
| Watch app | 7.5 | 1,2,3,4,7,8,10; 5 | Needs | Needs | Watch app |
| Friends / community | 5 | 1,3,6,7,8 | Needs | Needs | Shared spaces |

Fixed from A11: "Sync" is a shell feature (Has). Added from own pages: meal planning, recipes/custom foods, water, reminders, AI logging, fasting, streaks, exercise/steps, AI coach, watch app, community. Food search and barcode move from Needs to Has: Open Food Facts answers through `fetch` today (A11 had them as a new block).

Seen on 3+ own pages but outside a nutrition log's job, left out: GLP-1 medication tracking (1,3,6,8; Medication category) and blood pressure/glucose logs (2,3,4,8,10; health metrics). Below 3: phone home-screen widgets (5,10; Wear OS on 1), grocery list (5,8).

## Coverage

| App | Before (A11 table) | Before (this table) | After (this table) | Buildable rows built |
|---|---|---|---|---|
| calorie-log | 30% | 5/21 = 24% | 19/21 = 90% | 19/19 = 100% |
| nutri-meal-plan-week | 10% | 4/21 = 19% | 19/21 = 90% | 19/19 = 100% |

Top missing blocks: Vision AI (photo logging), watch app, shared spaces.
