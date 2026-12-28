# ADR 0027: Thirty apps, curated

- Status: Accepted (owner); which apps are in front, and how many, superseded by [ADR 0187](0187-five-things-we-stop.md)
- Date: 2026-12-12

## Context

The catalog grew to 1,067 apps and 1,115 tools. An audit (2026-12-12) found that 943 of the apps (92%) are the same three screens, a list plus add and edit forms, differing only in field names. Only about 82 apps have a design of their own. The owner's verdict: the catalog must be heavily curated, with 30 apps that are extremely well made and well designed.

## Decision

- **Discover lists 30 apps.** Each is a flagship and covers its whole area. The near-copies it absorbs become its modes, tabs or templates:

  | # | App | Absorbs |
  |---|---|---|
  | 1 | Notes | quick pad, book notes |
  | 2 | My Day | tasks, reminders, planner day blocks |
  | 3 | Habits | streaks, goals, alcohol-free days |
  | 4 | Money | budgets, envelopes, bills, net worth |
  | 5 | Split | group expenses, trips, tips |
  | 6 | Calendar | events, day blocks |
  | 7 | Journal | mood, daily journal, gratitude |
  | 8 | Food | recipes, meal plans, nutrition |
  | 9 | Groceries & Pantry | grocery runs, pantry, stock |
  | 10 | Fitness | strength, HIIT, running, steps, yoga |
  | 11 | Sleep & Mind | sleep log, wind-down, meditation, breathwork |
  | 12 | Health | medication, vitals, symptoms, cycle |
  | 13 | Focus | pomodoro, deep work, time tracking |
  | 14 | Reading | books, reading log, read-later |
  | 15 | Learning Lab | flashcards, quizzes, courses, languages |
  | 16 | Contacts | CRM, business card, follow-ups |
  | 17 | Travel | itineraries, packing, trip budgets |
  | 18 | Household | chores, family board, home inventory, Hearth |
  | 19 | Plants & Pets | watering, care schedules |
  | 20 | Car & Bike | fuel, service, parts |
  | 21 | Studio | clients, projects, invoices, time |
  | 22 | Meetings | agendas, stand-ups, action items |
  | 23 | Job Search & Hiring | applications, interviews, pipelines |
  | 24 | Events | parties, birthdays, Secret Santa, group plans |
  | 25 | Kids | baby log, chores, pocket money |
  | 26 | Collections | gear, collections, inventory |
  | 27 | Field Notebook | inspections, surveys, nature logs |
  | 28 | Clubs | dues, attendance, volunteers, donations |
  | 29 | Workflows | automations |
  | 30 | Tracker Builder | the ~900 list-and-form apps, as templates you pick and edit |

- **Nothing is lost.**
  - Every old app id is an alias to its new app and the mode or template inside it.
  - An installed copy keeps working, keeps its data, and offers to move into its new home, with the data carried across (see [ADR 0022](0022-no-data-loss.md)).
  - Old files stay out of Discover. They live as templates (Tracker Builder) or test fixtures.
- **Design bar.**
  - Each app gets a written design first: its screens, its main moment, and phone and desktop layouts.
  - Each app is built on the renderer and theme overhaul.
  - Before it is listed, it is reviewed from screenshots at 375 px and 1440 px wide, in light and dark.
  - Showcase stays as the developer reference, outside Discover.
- **Tools** stay on their own `tools` branch, merged into tool apps (for example one Cipher app with a method picker), and listed apart from the 30 apps.
- **Permissions:** an app is authorized once. One approval covers everything it declares, with no stream of prompts. The operating system's own prompts (camera, microphone) still appear the first time, because the system requires them.

## Why

- Users want a few apps that are excellent, not thousands that look the same.
- Each flagship gets a real design budget instead of the effort being spread across thousands of generated near-copies.

## Alternatives considered

- **About 110 entries (50 flagships and 55 tool apps):** the owner chose 30.
- **Hiding the rest without merging:** keeps the duplication and the maintenance cost.

## Consequences

- A migration (aliases and data moves) is needed, tested by the data-loss suite.
- Goldens and catalog tests shrink.
- The work is sequenced: renderer and theme first, then the apps in waves of about six, each reviewed before it is listed.
