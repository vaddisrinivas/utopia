# ADR 0019: Indian languages built in, with Intl for the numbers and a small library for typing

- Status: Accepted
- Date: 2026-12-11

## Context

The owner wants complete Telugu, plus Hindi, Marathi, Kannada and Tamil, that reads like a native phone: not word for word, and not clipped or broken on screen. Utopia already had eleven languages, string tables per language and a language switch that reloaded the app.

## Decision

- Five Indian languages are built in like the others: every shell key and the common app words, and each Settings section's title and one-line summary in the words table. Wording follows how Google, Apple, WhatsApp and PhonePe phrase a phone in that language, keeps English loanwords people say (Settings, Backup, Storage, app), and is polite and short. Zero-width joiners are kept (సెట్టింగ్‌లు).
- No shipped font. Every platform Utopia runs on draws Devanagari, Telugu, Kannada and Tamil with its system font. Line height is the fix: a fixed line height grows a fifth in these scripts (`lh()`), and letter-spacing is 0 (`track()`), both read at each draw.
- Numbers, money and dates use `Intl` with the India form of the language (`te-IN`): lakh and crore grouping (1,00,000) and ₹. Digits stay 0 to 9 unless the person turns on native digits (Settings › Language), which is `-u-nu-telu` and so on. Intl drops the lakh grouping when it draws native digits, so numbers are formatted with Latin digits and mapped afterward (`native()` in `src/a2ui/functions.ts`); dates get the same mapping. Marathi has no date-fns locale, so it borrows Hindi's with month and weekday names from Intl.
- Typing Roman letters into a script is `@indic-transliteration/sanscript` (maintained, one file, no native code), as the app function `transliterate`. Rule-based, ITRANS style: it will not guess a word the way a keyboard with a dictionary does (`kannaDa`, not `kannada`).
- Switching language does not reload. `setLang` tells the screens (`onLang`) and the root layout starts them over in the new language; a reload happens only when the layout direction flips (Arabic). The language and digit style are in the synced snapshot (`prefs`), so a choice on one device shows on the others. "Match device" is still there.
- Speech (`speak`, `dictate`) uses `te-IN` and the like, and the assistant's system prompt asks for answers in the chosen language.

## Why

- Intl already knows lakh grouping, month names and plural rules for these languages on every engine Utopia runs on; handwriting them would be worse and longer.
- A reload for a language change is the slowest part of trying a language, and a quick switch is what a family sharing a phone needs.
- System fonts are always right for the platform and cost nothing to ship.

## Alternatives considered

- Bundling Noto fonts: bytes for nothing where the system already has them; revisit only if a platform lacks one.
- A transliteration IME service (Google Input Tools style): needs a network call for every word and sends what people type.
- Native digits by default: users of these languages mostly read Latin digits in apps and banks (PhonePe, Google Pay).

## Consequences

- Words the tables do not cover (an app's own text, a Settings section's body) stay English until "Translate this app"; the section bodies are not on the shell string system yet.
- The ten older languages lack the few new keys and words until someone adds them; they fall back to English.
- Wording needs a native speaker's review before release (the lists of doubtful strings are in the lane report).
