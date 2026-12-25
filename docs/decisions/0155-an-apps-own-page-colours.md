# ADR 0155: An app may bring its own page colours, for light and for dark

- Status: Accepted by the front desk 2026-12-23; core entry by the owner, c8e90c3e4
- Condition: it counts once it has been looked at on a real screen in light and in dark
- Date: 2026-12-23
- Related: [ADR 0154](0154-device-features-loaded-when-used.md) (app.file 2.17.0)

## Context
An app has one colour of its own (`color`), used as its accent. A reading app or a night app cannot set its page. The page and the colour of its words come from `AppLookProvider` (packages/core/look.tsx), which `AppView` renders; nothing outside core sees every app's root.

## Decision
`utopia.look = {light?: {bg, text, muted?, accent?}, dark?: {…}}`, each `#rrggbb`. Only the colours for the mode the person is in are used. They are ignored when the words are under 4.5:1 on the page or on a card, and when the person has high contrast, e-ink or a theme pack on. Muted words and the accent are nudged until they read.

## Alternatives considered
- A whole theme pack per app: needs the palette in context in about 30 files.
- Only a second accent: does not give an app its page.
- Card colours too, as the older branch had them: nothing drew them, so an app could pass its check and show words that vanish on a card.

## Consequences
- Core: `look.tsx`, `AppView.tsx` and `chrome.tsx`, no net lines. The page itself is painted by the app's screen: `useApp` hands the colour to the navigator (`contentStyle`), so it reaches every edge and a short page is filled too. The app route (src/app) is unchanged.
- The main action in the header and the sections take `look.accent`, handed up with the action. List rows take the page's colour.
- app.file 2.17.0 gains the field `look`, an addition. An app that uses it needs no entry in `utopia.needs`. 2.8.7 was tried on its own code: the app installs, is drawn with the usual colours, and the field is kept when the app is saved or shared again. Only 2.8.7's app check warns of an unknown key.
- Cards, borders and fields keep the person's look, because their colours are read once at start. The header keeps the person's.
