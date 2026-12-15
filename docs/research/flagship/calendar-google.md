# Parity checklist: Event Calendar vs Google Calendar

App: `apps/planner-event-calendar.utopia.json` (Day Blocks, `apps/planner-day-blocks.utopia.json`, shares the time grid, repeats and drag). Rival: Google Calendar on the web, Android and iOS, as of Dec 2026. Has = 1, Partial = ½, Needs = 0. Guide: [Calendars](../../guide/calendars.md).

## Score

- Before: 13.5/48 = 28% (the brief's estimate was about 45%, counting fewer rows).
- After: 43.5/48 = 91%.
- Left: appointment booking pages (needs a public server), birthdays from contacts, and the partial rows below (invites you send yourself, your own free time only, CalDAV but not Exchange, sharing through Google or CalDAV, working hours without out-of-office or focus time).

## Checklist

| # | Feature | Before | After | Notes |
|---|---|---|---|---|
| 1 | Day view (time grid) | Needs | Has | TimeGrid, 1 day |
| 2 | Week view (time grid) | Needs | Has | TimeGrid, 7 days |
| 3 | 3-day / custom number of days | Needs | Has | TimeGrid days 1–7 |
| 4 | Month view | Has | Has |  |
| 5 | Year view | Needs | Has | twelve month grids with dots, plus a busy-days heatmap |
| 6 | Schedule / agenda list | Has | Has |  |
| 7 | Drag to move an event | Needs | Has | long-press on phones; whole days and snapped minutes |
| 8 | Drag to change length | Needs | Has | bottom edge |
| 9 | Tap an empty hour to create | Needs | Has | prefills date and time |
| 10 | All-day events | Partial | Has | row above the grid |
| 11 | Multi-day events | Needs | Has | `end` date, shown on each day |
| 12 | Repeats: daily, weekly, monthly, yearly | Has | Has |  |
| 13 | Custom repeats (every N, weekdays, nth weekday, last day, until, count, RRULE) | Needs | Has | RFC 5545 subset |
| 14 | Repeats on the calendar (every date shown) | Partial | Has | was first date only |
| 15 | Change one date / this and later / all | Needs | Has | moved, end_here, save |
| 16 | Skip one date | Needs | Has | EXDATE |
| 17 | Event time zone | Needs | Has | IANA zone per event |
| 18 | Second time zone in the grid | Needs | Has | zone2 |
| 19 | Reminders | Has | Has |  |
| 20 | More than one reminder | Needs | Has | two |
| 21 | Colour per calendar | Has | Has |  |
| 22 | Show / hide calendars | Partial | Has | multi-select chips |
| 23 | Search | Has | Has |  |
| 24 | Place and directions | Has | Has |  |
| 25 | Video call link | Needs | Has | Jitsi room, no account; not Meet |
| 26 | Attachments | Needs | Has | file picker |
| 27 | Notes | Has | Has |  |
| 28 | Guests | Needs | Has | names and emails |
| 29 | Send invites | Needs | Partial | .ics REQUEST you send (email/share); no server mail |
| 30 | Answer invites (RSVP) | Needs | Has | Invites tab, REPLY .ics |
| 31 | See guests' answers | Needs | Has | importing a REPLY updates them |
| 32 | Find a time / free slots | Needs | Partial | your own free time only, not guests' |
| 33 | Tasks beside events | Has | Has |  |
| 34 | Import .ics | Needs | Has |  |
| 35 | Export .ics | Needs | Has |  |
| 36 | Subscribe to a calendar URL (holidays, teams) | Needs | Has | read only |
| 37 | Two-way sync with Google Calendar | Needs | Has | your own Google sign-in, calendar.events scope |
| 38 | Other accounts (iCloud, Fastmail, Nextcloud, Exchange) | Needs | Partial | CalDAV yes; Exchange no |
| 39 | Phone calendar | Partial | Has | two-way-safe import (read only), add to it, repeats and zones kept |
| 40 | Share an event | Partial | Has | text plus Google add-link |
| 41 | Shared calendars and permissions | Needs | Partial | through Google or CalDAV sharing, not in-app |
| 42 | Quick add in plain words | Needs | Has | AI reads it into the add form to check; needs AI set up in Settings |
| 43 | Print | Needs | Has | agenda |
| 44 | Working hours | Needs | Partial | shaded in the grid; no out-of-office or focus time |
| 45 | Home-screen widget | Has | Has |  |
| 46 | Works offline, syncs your devices | Has | Has | Utopia sync |
| 47 | Appointment booking pages | Needs | Needs | needs a public server |
| 48 | Birthdays from contacts | Needs | Needs |  |

## How it's built

- One new block, `TimeGrid` (src/renderer/TimeGrid.tsx), for day, 3-day and week views in any app: overlap columns, drag to move or resize, tap an hour, second zone, working hours, now line.
- Calendar math in `packages/blocks/calendar.ts`, exposed as functions: occurrences, moveOne, skipOne, freeSlots, readIcs/writeIcs/importIcs, fromGoogle/toGoogle/fromDevice, mergeSync, addLink, agendaText, pickIn.
- Reminders, schedule, connectors (Google, CalDAV, feed), files, share, print and AI are existing Utopia pieces, used from the app's JSON.
