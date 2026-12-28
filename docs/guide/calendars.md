---
title: Calendars
summary: Day, week, month and year views, repeats, time zones, reminders, invites, and syncing with Google Calendar, CalDAV, .ics files and your phone calendar.
---

# Calendars

**Event Calendar** is the calendar app; **Day Blocks** plans each day in time blocks and shows your Event Calendar beside it. Both use the same time grid, so moving things around works the same in each.

## Views

- **Day, 3 days, Week**: hours down, days across. Tap an empty hour to add an event there. Tap an event to open it.
- **Month**: dots on every day with something on it, repeats included. Tap a day to see its list.
- **Year**: the busiest days at a glance, then the twelve months with dots. Tap a day to pick it.
- **Agenda**: the next two months, every repeat on its own date. 🖨 prints it.
- **Calendars shown**: tick the calendars (Work, Family…) to show; with none ticked, all show. Search filters too.
- The arrows step a day (‹ ›) or a week (« »); **Today** comes back.

Hours outside 9 to 5 are shaded; a red line marks now. A **second time zone** (set in ⇅ Sync & invites) adds its hours beside yours.

## Add quickly

Type it the way you'd say it in **Quick add** ("Dentist Tuesday 3pm for 45 min") and tap **✨ Add**: the AI fills in the form for you to check and save. It needs AI set up in Settings. **🎥 Add a video call** in the form puts a Jitsi Meet link on the event; guests join from it without an account.

## Move and resize

- **Move**: on a phone, press and hold an event, then drag it to another hour or day. With a mouse, drag it straight away.
- **Change its length**: drag its bottom edge.
- Moves snap to 15 minutes. Dragging one date of a repeating event moves that date only.
- With a screen reader, each event offers "15 minutes earlier", "15 minutes later", "Previous day" and "Next day" instead of dragging.

## Repeats

Pick **Daily, Weekly, Monthly** or **Yearly**, then:

- **Every …**: every 2 weeks, every 3 months.
- **On (weekly)**: the weekdays, such as Mon and Thu.
- **Monthly on**: the same date, or the 1st to 4th or last weekday (the start date's weekday: "the last Friday").
- **Ends on** a date, or **after … times**.
- **Custom repeat rule**: any iCalendar RRULE, for what the choices can't say ("the last weekday of each month"). Rules that come in from Google, CalDAV or a file are kept as they are.

The words under the choices say what you picked ("Every 2 weeks, on Mon, Thu"). Opened from one of its dates, a repeating event also offers **Save this date only**, **Skip this date** and **End repeats here**; **Save** changes every date.

## Time zones

Leave **Time zone** empty and the event happens at that time wherever you are. Type a zone (for example `Asia/Kolkata`) and it stays at that time there: the calendar shows it at your local time, marked 🌐. A flight or a call with another office are the usual cases.

## Reminders

Two reminders per event, from "At start" to "1 day before". A repeating event reminds you before each date. Phones hold at most 64 reminder times for all apps together: each reminder's next time comes first, and Utopia sets the later ones when it is opened or runs in the background. Reminders are kept up to date once a day and after every sync. They follow [what works where](devices.md): on the web only while a Utopia tab is open.

## Invites and replies

1. In **⇅ Sync & invites**, enter your email once.
2. In an event, type guests' emails, with commas between (a name before an email in `< >` works too), and save.
3. Tap **Send invite**: your share sheet opens with an `invite.ics` file. Email it; every calendar app can open it.
4. When an invite reaches you, open its `.ics` file with **Open .ics file**. It shows under **Invites**; answer **Yes, Maybe** or **No** and send the reply file back.
5. Open the replies you get the same way: each guest's answer is noted on the event.

**Share add-link** sends a link anyone can open to add the event to their own Google Calendar, no file needed.

## Sync

Everything syncs between your own devices already (see [Storage and sync](storage.md)). To share with other calendars:

| With | How | Direction |
| --- | --- | --- |
| Google Calendar | Connect your Google account in **Settings → Connections** (your own Google client, Calendar events scope), then **Sync with Google Calendar**. | Both ways, your primary calendar, from 90 days back. |
| CalDAV (Nextcloud, Fastmail, Radicale, Baïkal…) | Connect **CalDAV calendar** with the calendar's address, your user name and an app password. | Both ways. |
| A subscribed calendar | Connect **Subscribed calendar** with an `.ics` link (holidays, a club, a team). | Into Utopia only. |
| Your phone calendar | **Bring in phone calendar** (phones only). **Phone calendar** in an event adds it there. | In; out one event at a time. |
| A file | **Open .ics file** and **Export all as .ics**. | Both ways, by hand. |

How a sync decides: the newer change wins. An event changed here since the last sync is kept and sent. One deleted on the other side and untouched here goes here too; one you delete here is deleted there at the next sync, unless you bring it back with Undo first. Your categories, tasks and reminders stay yours even when a newer copy comes in. Each sync says how many came in, changed, went and were sent.

Limits:

- Google: the primary calendar only, up to 12,500 events in the window; with more, the sync stops and changes nothing. A single date you moved in a repeating event stays on this device; Google's own moved dates come in. A date moved in both places shows Google's day.
- CalDAV: changes to events made in other apps go back only where the server names each event's file after its id (Radicale and Baïkal do); otherwise that send fails and the sync stops there with the server's reason, and one you delete here comes back. A server that doesn't hand out a whole calendar at its address can't be read.
- Phone calendar: **Bring in phone calendar** reads 30 days back to a year ahead, at most 500 events; a repeating event counts once. With more than that, the later ones are not read, and nothing on those days is removed.
- Phone calendar: a change made here isn't written back by itself; use **Phone calendar** in the event.

## For app makers

The time grid is a block any app can use: `TimeGrid` in [Components](../reference/components.md). Give it a list with a date, an `"HH:MM"` time and minutes (other field names with `dateKey`, `timeKey`, `minsKey`), `days` (1 to 7), and the actions to run on a tap (`action`), an empty hour (`onSlot`, writing `{date, time}` to `slot`) and a drag (`onMove`, writing `{id, occ, date, time, mins}` to `moved`). The calendar functions (`occurrences`, `moveOne`, `skipOne`, `makeRule`, `readIcs`, `writeIcs`, `mergeSync`, `fromGoogle`, `toGoogle` and others) are listed there too; Event Calendar and Day Blocks show them at work.
