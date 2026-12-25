---
title: Languages
summary: Utopia in fifteen languages including Telugu, Hindi, Marathi, Kannada and Tamil, one-tap switching, right-to-left for Arabic, dates and money your way, and Translate this app for the rest.
---

# Languages

Utopia speaks English, Español, Français, Deutsch, Português, हिन्दी, తెలుగు, मराठी, ಕನ್ನಡ, தமிழ், 中文, 日本語, العربية, Русский and Bahasa Indonesia.

## Choose a language

The quickest way: tap the language button (it shows the current language) next to the search box in Settings, or at the bottom of the sidebar on a wide screen, and pick one. Or Settings → Language: **Match device** (the first of your device's languages that Utopia has, else English), or pick one.

The change shows at once, with no reload, and is remembered on this device and synced to your other devices with the rest of your library (Match device syncs too). Only a switch to or from a right-to-left language restarts Utopia on a phone.

- Utopia's own screens change: home, the launcher, Settings, the welcome, menus and error screens.
- Apps change too: their most common words (Save, Cancel, Search, Date, Reminder set and about 340 more) come translated with Utopia. Their sample data and what you type stay as written.
- Arabic turns the layout right to left. On a phone this takes effect the next time Utopia opens.
- Dates, numbers and money follow the language and your device's region: `formatDate`, `formatNumber`, `formatCurrency` and `pluralize` in any app.
- The assistant answers in your language. Dictating and reading aloud use it too (`te-IN` for Telugu and so on).

## Indian languages

Telugu, Hindi, Marathi, Kannada and Tamil are written the way a phone in that language reads (Settings, Backup, app and the like stay as people say them), in the script's own letters, with room for the vowel signs above and below the line.

- Numbers and money group the Indian way: 12,34,567 and ₹1,00,000. `formatNumber` also takes `compact: true` (12 lakh, 1.2 crore).
- Digits are 0 to 9. Settings → Language → **Numerals** turns on the language's own digits (౧౨౩ in Telugu, १२३ in Hindi and Marathi, ೧೨೩ in Kannada, ௧௨௩ in Tamil) for dates, numbers and money; the Command `set_digits` does the same.
- Dates carry the language's month and day names.
- `transliterate(text: "namaste", to: "hi")` turns Roman letters typed as they sound into the script: नमस्ते, `telugu` to తెలుగు. It follows the ITRANS way of typing (aa, ii, uu for long vowels; capital T, D, N for the retroflex ones; M for the dot), `to` is hi, mr, te, kn or ta, and without `to` it uses Utopia's language. It converts by rule, so a word needing a dictionary (kannada to ಕನ್ನಡ) needs `kannaDa`.

## Translate this app

An app's own words (its name, tips, empty states) may still be in English. Open the app, then its menu → **Translate this app**. Utopia sends just those words, never your data, to the AI you set up in Settings → AI (your key, your server or the on-device model), and keeps the answer on this device. Nothing is sent until you ask. **Show the original wording** puts them back.

Without an AI set up, the menu says so; the common words are translated anyway.

## Install a language pack

A language pack is one JSON file with the same keys as Utopia's English words (Utopia's built-in ones are the same files):

```json
{ "code": "sw", "name": "Kiswahili", "strings": { "settings.title": "Mipangilio", "language.title": "Lugha" } }
```

Paste it under Settings → Language → **Add a language** and tap **Install and use**. Words it lacks stay English, and a key this version no longer has is ignored. A `{placeholder}` must match English, and a plural needs an `other` form; Utopia names what is wrong. A pack with a built-in code (`de`) adds to or fixes that language. Add `"rtl": true` for a right-to-left language. Remove a pack with its **Remove** button. Common words inside apps (Save, Cancel…) are only translated for built-in languages; use **Translate this app** for the rest.

## Words in an app

An app can carry its own words: a `strings` block in its `utopia` section, `{ "en": { "hi": "Hello {name}" }, "de": { "hi": "Hallo {name}" } }`. Show one with `${t(key: 'hi', name: 'Ann')}` anywhere an app writes a template. It uses the language Utopia is set to, English where that language has no word, and shows the key itself if English has none either. Every key of another language must also be in `en`.

## Nothing left in English

In Telugu, Hindi, Marathi, Kannada and Tamil every screen, setting, dialog, toast, system app and starter app (My Day, Food, Habits, Business Card, Money, Notes, Showcase) speaks the language, except proper nouns (Utopia, Google, Face ID) and your own data. Clock, dates and relative times ("5 minutes ago") follow the language's locale. The other languages show English where they have no word yet.

For people building Utopia: write a shell string in English at the place it is shown, `w("Saved to {app}", { app })` (from `src/shell/strings/localize.ts`), and add its English to `words/more.json` plus a translation in each `words/<code>.json`. Shell code under `src/utopia` and `packages` says it through `packages/util/say.ts`, which the app wires to the same tables. `npx vitest run test/untranslated.test.ts` fails on a bare English literal in a screen and on a system or starter app string with no word in an Indian language.

## Add or fix a language

For people building Utopia: a language is two files in `src/shell/strings`, `<code>.ts` (Utopia's own words) and `words/<code>.json` (common app words), and a line in `tables.ts`. A missing string falls back to English. `npx tsx scripts/check-strings.mts` lists what each language lacks and flags a broken `{placeholder}`; the tests fail on a broken one.

## Does making an app work in your language?

For people building Utopia: `eval/langs/prompts.json` holds three tier-1 app requests (houseplants, reading list, runs) said in each of the fifteen languages; each reuses the checklist of its English prompt. `npx tsx scripts/eval-langs.mts --dry-run` runs them through the app-maker with mocked models (no network; `test/eval-langs.test.ts` does the same in CI). A real run, `npx tsx scripts/eval-langs.mts --model gpt-6-luna --provider azure [--lang te,ta]` (keys as in `eval/README.md`), writes `eval/results/langs/<model>/langs.{md,json}`: passed, success and checklist met per language, and a gap list, any language more than 10 points under English. `LANGQA_OUT=<dir>` makes `test/e2e/langqa.spec.ts` keep its screenshots and report in `<dir>`.
