# Sleep: flagship research

Apps: A1 = `apps/sleep-log.utopia.json` (Sleep Log: a morning sleep diary with score, debt, tags and consistency); A2 = `apps/sleep-wind-down.utopia.json` (Wind-down Routine: an evening checklist that logs each evening and the next morning's rating).

Method (A7, checked 2026-12-07): each rival's own page (store listing or site; one per rival, listed below). Per feature, a page that says it counts 1, one that only implies it counts ½; a feature is common at 3 or more. Store listings leave out what every app does, so counts are a floor. A11's first pass took counts from roundups; rows it had wrong are fixed here.

## 10 rivals

| # | Rival | Platforms | Own page checked |
|---|---|---|---|
| 1 | Sleep Cycle | iOS, Android | https://apps.apple.com/us/app/sleep-cycle-tracker-sounds/id320606217 |
| 2 | Pillow | iOS, Android | https://apps.apple.com/us/app/pillow-sleep-tracker/id878691772 |
| 3 | AutoSleep | iOS, Apple Watch | https://apps.apple.com/us/app/autosleep-watch-sleep-tracker/id1164801111 |
| 4 | Rise Science | iOS, Android | https://apps.apple.com/us/app/rise-sleep-tracker/id1453884781 |
| 5 | Calm | iOS, Android, web | https://apps.apple.com/us/app/calm/id571800810 |
| 6 | Headspace | iOS, Android, web | https://apps.apple.com/us/app/headspace-sleep-meditation/id493145008 |
| 7 | BetterSleep | iOS, Android | https://apps.apple.com/us/app/bettersleep-relax-and-sleep/id314498713 |
| 8 | Sleep as Android | Android | https://sleep.urbandroid.org/ |
| 9 | Oura | iOS, Android, ring | https://apps.apple.com/us/app/oura/id1043837948 |
| 10 | Google Health (Fitbit) | iOS, Android | https://apps.apple.com/us/app/google-health-fitbit/id462638897 |

## Common features (score 3+)

Marks are after A7. Has = built and working; Needs = a new block.

| Feature | Score | Rivals (says; implies) | A1 | A2 | Block if Needs |
|---|---|---|---|---|---|
| Automatic sleep tracking | 6 | 1,2,3,4,8; 7,10 | Needs | Needs | Background sensing / wearable |
| Sleep duration history | 3 | 2,3; 1,9 | Has | Has (evenings with morning hours) | |
| Sleep score / quality | 4 | 1,2,3,9 | Has (hours vs goal and rating) | Has | |
| Trend charts and stats | 5 | 1,2,3,9,10 | Has | Has (full vs partial routine) | |
| Smart alarm | 5 | 1,2,3,4,8 | Needs | Needs | Alarm + sensing |
| Sleep sounds | 7 | 1,2,4,5,6,7,8 | Has (own sound looped on a sleep timer; YouTube soundscapes) | Has | |
| Guided sleep stories / meditations | 5 | 1,2,5,6,7 | Needs | Needs | Audio library |
| Bedtime / wind-down reminders | 4 | 7,8,10; 3,4 | Has (repeating) | Has (bedtime minus routine length) | |
| Sleep goal and sleep debt | 5.5 | 1,2,3,4,8; 10 | Has (7-night debt) | Has | |
| Snore / sleep-talk recording | 4.5 | 1,2,7,8; 3 | Needs | Needs | Background recording |
| Health platform integration | 8 | 1,2,4,5,7,8,10; 3,6 | Needs | Needs | Health/wearable data |
| Insights and coaching (incl. AI) | 6.5 | 1,2,4,9,10; 3,7,8 | Has (tag effects, tips, AI coach) | Has | |
| Notes and tags | 5.5 | 1,2,3,8,9; 10 | Has (caffeine, alcohol, screen, exercise, stress) | Has | |
| Wind-down breathing / relaxation | 5 | 1,4,5,6,7 | Has (paced 4-7-8, box) | Has | |
| Naps | 3 | 1,2,4 | Has (nap timer + log) | Has | |
| Circadian / chronotype insights | 3 | 2,4,7 | Has (average bed, wake, midpoint; label) | Has | |
| Data export | 3 | 1,2,3 | Has (shell CSV export) | Has (shell) | |
| Widgets / watch complications | 3 | 2,3,4 | Needs | Needs | OS widgets |
| Smart-home lights | 3 | 1,3,8 | Needs | Needs | Smart-home integration |

Fixed from A11: a bedtime routine checklist (implied on 2 own pages) is below 3, so it is not a common feature, though A2 is built around one. Sleep sounds are Has with your own sounds or a soundscape link; a built-in sound library belongs with the audio-library Needs. Added from own pages: notes/tags, breathing, naps, circadian insights, data export, widgets, smart-home.

## Coverage

| App | Before (A11 table) | Before (this table) | After (this table) | Buildable rows built |
|---|---|---|---|---|
| sleep-log | 33% | 5/19 = 26% | 12/19 = 63% | 12/12 = 100% |
| sleep-wind-down | 0% | 1/19 = 5% | 12/19 = 63% | 12/12 = 100% |

Top missing blocks: background sensing and wearable data, alarm, audio library, background recording.
