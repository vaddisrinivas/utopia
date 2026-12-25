# Search across every app (N2)

One search over the data of every installed app, plus an offer of that data to the OS (iOS Core Spotlight,
Android on-device app search). Only apps you allowed are read; nothing leaves the device.

## The index — `packages/runtime/search.ts`

An app's data is a `JsonObject`; its list items live in top-level arrays (the same lists the home screen reads,
skipping ui state: `view`, `ui`, `draft`, `stats`, `$apps`, and any `$`-prefixed or shared-mount key).

- `indexApp(app, data?)` turns each list item into an `IndexItem`: `{ appId, appName, icon, color, key, type,
  typeLabel, id, title, fields, hay, url }`.
  - **Title**: a text-ish field (`title`/`name`/`text`/`note`/…), else the first non-date string, else the
    list's shared-type label or prettified key (number-only items keep their numbers as fields).
  - **Fields**: the item's other string/number fields, ordered by the list's shared-type / `lists` shape where
    one is declared (N1, `packages/blocks/types.ts`), each labelled by its field name made readable.
  - **url**: `utopia://app/<id>?item=<itemId>` — the app's deep link with the item id.
  - **hay**: folded (case- and accent-blind) title + field text, for matching.
- `buildIndex(apps?)` indexes every app you allowed (`library.granted`), in library order.
- `searchIndex(index, q, max?)` ranks hits: a title-prefix beats a title match beats a body match.
- `groupByApp(hits, apps)` groups hits under their app, apps in the order they first appear.

The index is small (local list items only), so the screen rebuilds it per visit rather than maintaining a
live index; home's existing `find()` (`packages/device/home.ts`) stays the inline home-screen search.

## The screen — `src/app/find.tsx`

A route (`/find`, auto-registered by expo-router) reached from the home header's new search button
(`src/app/index.tsx`). A debounced query, results grouped by app with the app's icon and a per-app count; a
tap opens the item via its deep link (`/app/[id]` with an `item` param the app may use to focus the item).

## Offering to the OS (ADR 0169)

- `packages/native/phoneSearch.ts` works out what the system's index should hold (the apps whose switch is on) and replaces the whole set
  when that changes. It runs after library, lock, access, mode and restore changes, and is loaded only while a switch is, or was, on.
- `packages/sync/osSearch.ts` is the boundary: the registered indexer (`set(items)`) and the switches.
- iPhone and iPad: `modules/utopia-device/ios/Search.swift`. Mac: `desktop/mac/ops/Spotlight.swift`. Android: none, see the record.
- `test/phone-search.test.ts` covers every way an item leaves. The native parts need a device: turn the switch on, find an item in
  Spotlight, tap it, then turn the switch off and search again.
