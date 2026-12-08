# Running: flagship research

Apps: A1 = `apps/run-pace-log.utopia.json` (Pace Log: a run diary with pace, goals, records and an interval runner); A2 = `apps/marathon-plan.utopia.json` (Marathon Plan: a dated plan to race day, checked against logged runs).

Method (A7, checked 2026-12-07): each rival's own page (store listing; one per rival, listed below). Per feature, a page that says it counts 1, one that only implies it counts ½; a feature is common at 3 or more. Store listings leave out what every app does, so counts are a floor. A11's first pass took counts from roundups; rows it had wrong are fixed here.

## 10 rivals

| # | Rival | Platforms | Own page checked |
|---|---|---|---|
| 1 | Strava | iOS, Android, web | https://apps.apple.com/us/app/strava-run-bike-hike/id426826309 |
| 2 | Nike Run Club | iOS, Android | https://apps.apple.com/us/app/nike-run-club-running-coach/id387771637 |
| 3 | Runna | iOS, Android | https://apps.apple.com/app/id1594204443 |
| 4 | Runkeeper | iOS, Android | https://apps.apple.com/us/app/runkeeper-run-walk-tracker/id300235330 |
| 5 | Garmin Connect | iOS, Android, web | https://apps.apple.com/us/app/garmin-connect/id583446403 |
| 6 | adidas Running | iOS, Android | https://apps.apple.com/om/app/id336599882 |
| 7 | MapMyRun | iOS, Android, web | https://apps.apple.com/us/app/mapmyrun-gps-running-tracker/id291890420 |
| 8 | C25K (Zen Labs) | iOS, Android | https://apps.apple.com/us/app/id485971733 |
| 9 | TrainingPeaks | iOS, Android, web | https://apps.apple.com/us/app/trainingpeaks-plan-train-lift/id408047715 |
| 10 | Coopah | iOS, Android | https://apps.apple.com/gb/app/coopah-the-run-coaching-app/id1587165314 |

## Common features (score 3+)

Marks are after A7. Has = built and working; Needs = a new block.

| Feature | Score | Rivals (says; implies) | A1 | A2 | Block if Needs |
|---|---|---|---|---|---|
| Live GPS run tracking | 6.5 | 1,2,4,6,7; 3,5,8 | Needs | Needs | Background GPS |
| Pace, distance, time per run | 6.5 | 2,4,6,7; 1,3,5,9,10 | Has (pace m:ss /km) | Has (target and actual pace) | |
| Activity history | 6.5 | 1,2,4,5,6,7; 9 | Has | Has | |
| Weekly/monthly totals and trends | 3.5 | 1,2,4,5,7,9,10 (all implied) | Has | Has (planned vs done per week) | |
| Goals and challenges | 8 | 1,2,3,4,5,6,7,10; 8 | Has (weekly goals, monthly distance challenge) | Has | |
| Training plans (dated sessions) | 9 | 2-10 | Has (today's session from A2, "Log this run") | Has (plan built from race date) | |
| Structured interval workouts | 6.5 | 2,7,8,9; 3,4,5,6,10 | Has (foreground runner, notify per phase) | Has | |
| Audio coaching cues | 5 | 2,4,6,7,8 | Has while the app is open (speak, screen awake) | Has while open | Background tasks (cues with the app closed) |
| Share a run | 8 | 1,2,3,6,8,9; 4,5,7,10 | Has | Has | |
| Personal records | 3 | 2,5; 1,3 | Has (fastest 5K/10K pace, longest run) | Has | |
| Badges and streaks | 7 | 1-7 | Has | Has (week streak) | |
| Cross-training sessions | 6 | 1,3,5,6,9,10 | Has | Has | |
| AI coach | 3 | 1,3,10 | Has (ask on recent weeks) | Has | |
| Social feed / friends | 6.5 | 1,2,5,7; 3,4,6,8,9 | Needs | Needs | Shared spaces |
| Route map of a run | 5.5 | 1,2,5,7,8; 4 | Needs | Needs | Background GPS |
| Watch / Health sync | 10 | all | Needs | Needs | Health/wearable data |
| Heart rate, cadence, elevation | 6 | 1,2,4,5,6,7 | Needs | Needs | Health/wearable data |
| Live location sharing | 5 | 1,2,3,4,7 | Needs | Needs | Background GPS |
| Race finder | 4 | 2,3,4,8 | Needs | Needs | An events data source |
| Phone widgets / lock screen | 5 | 1,4,5,6,8 | Needs | Needs | OS widgets |
| Music app control | 3 | 2,4,8 | Needs | Needs | Media control of other apps |
| Siri / voice assistant | 3 | 2,6,7 | Needs | Needs | Assistant integration |
| Upload to Strava and others | 3 | 3,5,10 | Needs | Needs | Third-party account sync |

Fixed from A11: shoe/gear tracking (1,2 on own pages), plan reminders (implied on 3) and race-time prediction (implied on 1) fall below 3 and are left out (A2 still has repeating training-day reminders). Added from own pages: PRs, badges/streaks, cross-training, AI coach, heart rate, live location, race finder, widgets, music, Siri, Strava upload. C25K is the Zen Labs app.

## Coverage

| App | Before (A11 table) | Before (this table) | After (this table) | Buildable rows built |
|---|---|---|---|---|
| run-pace-log | 29% | 3/23 = 13% | 12/23 = 52% | 12/12 = 100% |
| marathon-plan | 43% | 5/23 = 22% | 12/23 = 52% | 12/12 = 100% |

Top missing blocks: background GPS, health/wearable data, background tasks, shared spaces.
