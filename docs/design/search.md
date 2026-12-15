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

## Offering to the OS — `packages/runtime/search.ts` (`osItems`) + `packages/native/osSearch.ts`

- `osItems(index)` is a **pure** function → `OSItem[]` (`{ id, app, appName, title, subtitle, url, keywords }`),
  so the payload is unit-tested without any native module.
- `packages/native/osSearch.ts` is the native boundary: `registerOSIndexer(fn)`, `osSearchAvailable()`,
  `publishOSIndex(items)`, `clearOSIndex()`. It is a no-op until a native build registers an indexer, so it
  compiles and runs everywhere (web, tests, and a worktree with no `android/`/`ios/`). The screen calls
  `publishOSIndex(osItems(index))` on focus. `publishOSIndex` never throws — a native failure returns 0.
- **iOS**: register an indexer that writes `CSSearchableItem`s to `CSSearchableIndex.default` (title →
  `contentDescription`, `url` → `relatedUniqueIdentifier` / the item's `uniqueIdentifier`); the
  `continueUserActivity`/`CSSearchableItemActionType` handler routes the URL through expo-router.
- **Android**: register an indexer backed by AppSearch (or Firebase App Indexing) using the same `OSItem`s.

The native modules belong to P17 (iOS widget/app) and P18 (Android); they register the indexer at startup.
This task adds no native code and does not touch `device.ts` for the OS hook.

## To run after landing (needs a device/simulator build; cannot run in a worktree)

- Add a bit of data to two apps, allow them, open `/find`, confirm results group by app and a tap opens the app.
- iOS: register a Core Spotlight indexer, build, then search the item's title in the system Spotlight and
  confirm the result deep-links back into the app.
- Android: register the AppSearch indexer, build, confirm the item surfaces in the system/app search.
