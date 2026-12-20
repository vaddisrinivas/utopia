# Session protocol

Length: 45 minutes, one participant, one facilitator, one observer if possible.

## Before
1. Confirm consent (`consent.md`). Record the code (P01 to P10) and the date in `tracking.md`.
2. Start a screen recording only with the participant's spoken yes.
3. Have a blank device with Utopia installed at the version under test. Note the version in `tracking.md`.
4. Print or open `handout.md`. Do not show any other doc.

## Script
| Minute | Step | Facilitator says | Facilitator does not |
|---|---|---|---|
| 0-3 | Intro | "We are testing the product, not you. Say what is confusing." | Explain features |
| 3-10 | Task #1 start | "Make a counter app that goes up when tapped." | Point at buttons |
| 10-40 | Task #1 work | Only read the handout aloud on request | Type or tap for them |
| 40-45 | Debrief | "What was hardest? What would you change?" | Defend the design |

Task #6 (only if #1 is passed, otherwise skip and record "not attempted"):
"Make one for someone you know, with a different name on it."

## Recording
For each step write one line in `tracking.md`: time, step, result (passed / needed hint / failed / not attempted),
and the exact words of any blocker. Hints are counted; a hint is any sentence the facilitator says beyond the handout.

## Stop rules
- Stop the task after 30 minutes with no running app: record "failed", go to debrief.
- Stop the session if the participant asks to stop. Record "withdrew", keep any data already gathered only if consent covers it.

## After
1. Count results from `tracking.md` into `sister-tally.md`.
2. Delete any recording the participant did not agree to keep.
3. Note the version tested and any app-breaking bug as a separate issue, not inside this kit.
