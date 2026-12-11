---
title: Languages
summary: Utopia in eleven languages, right-to-left for Arabic, dates and money your way, and Translate this app for the rest.
---

# Languages

Utopia speaks English, Español, Français, Deutsch, Português, हिन्दी, 中文, 日本語, العربية, Русский and Bahasa Indonesia.

## Choose a language

Settings → Language: **Match device** (the first of your device's languages that Utopia has, else English), or pick one. Changing it reloads Utopia.

- Utopia's own screens change: home, the launcher, Settings, the welcome, menus and error screens.
- Apps change too: their most common words (Save, Cancel, Search, Date, Reminder set and about 340 more) come translated with Utopia. Their sample data and what you type stay as written.
- Arabic turns the layout right to left. On a phone this takes effect the next time Utopia opens.
- Dates, numbers and money follow the language and your device's region: `formatDate`, `formatNumber`, `formatCurrency` and `pluralize` in any app.

## Translate this app

An app's own words (its name, tips, empty states) may still be in English. Open the app, then its menu → **Translate this app**. Utopia sends just those words, never your data, to the AI you set up in Settings → AI (your key, your server or the on-device model), and keeps the answer on this device. Nothing is sent until you ask. **Show the original words** puts them back.

Without an AI set up, the menu says so; the common words are translated anyway.

## Add or fix a language

For people building Utopia: a language is two files in `src/shell/strings`, `<code>.ts` (Utopia's own words) and `words/<code>.json` (common app words), and a line in `tables.ts`. A missing string falls back to English. `npx tsx scripts/check-strings.mts` lists what each language lacks and flags a broken `{placeholder}`; the tests fail on a broken one.
