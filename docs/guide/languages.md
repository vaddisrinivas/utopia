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

## Install a language pack

A language pack is one JSON file with the same keys as Utopia's English words:

```json
{ "code": "sw", "name": "Kiswahili", "strings": { "settings.title": "Mipangilio", "language.title": "Lugha" } }
```

Paste it under Settings → Language → **Add a language** and tap **Install and use**. Words it lacks stay English. A `{placeholder}` must match English, and a plural needs an `other` form; Utopia names what is wrong. A pack with a built-in code (`de`) adds to or fixes that language. Add `"rtl": true` for a right-to-left language. Remove a pack with its **Remove** button. Common words inside apps (Save, Cancel…) are only translated for built-in languages; use **Translate this app** for the rest.

## Words in an app

An app can carry its own words: a `strings` block in its `utopia` section, `{ "en": { "hi": "Hello {name}" }, "de": { "hi": "Hallo {name}" } }`. Show one with `${t(key: 'hi', name: 'Ann')}` anywhere an app writes a template. It uses the language Utopia is set to, English where that language has no word, and shows the key itself if English has none either. Every key of another language must also be in `en`.

## Add or fix a language

For people building Utopia: a language is two files in `src/shell/strings`, `<code>.ts` (Utopia's own words) and `words/<code>.json` (common app words), and a line in `tables.ts`. A missing string falls back to English. `npx tsx scripts/check-strings.mts` lists what each language lacks and flags a broken `{placeholder}`; the tests fail on a broken one.
