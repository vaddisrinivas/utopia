# Home-screen customization (U4)

A person can change how their home screen looks: the **grid size** (icon size and columns), whether **app names** show,
**larger widget tiles**, a **background** (a colour or an image), and a **cover image** per folder. Like the icon
overrides (U2) and folders, it lives in the **home layout** (`packages/device/home.ts`), on this device — never in an app file
— so an app update leaves it untouched. Everything is optional, so an old or empty value keeps the current defaults.

## Where it is stored

One localStorage key, `utopia:home-custom`, beside `utopia:folders`, `utopia:icons` and the home style:

```json
{ "size": "large",
  "labels": false,
  "bigWidgets": true,
  "bg": { "color": "#c08bff" },
  "covers": { "<folderId>": "file:///.../kept-photo.jpg" } }
```

- `size` — `"small" | "medium" | "large"`; default `medium`. Drives the grid's per-column min width, icon size and
  fewest columns.
- `labels` — `false` hides the names under grid icons; default (and anything else) shows them.
- `bigWidgets` — `true` draws the home widget tiles taller with a bigger number.
- `bg` — `{ color? , image? }`; the home background. A **colour** is also mirrored into `utopia:wallpaperAccent`, so the
  appearance "wallpaper" accent (`src/renderer/theme.ts`) can sample it on the next load. An image clears that mirror.
- `covers` — folder id → image URL; a folder's cover icon.

## API (`packages/device/home.ts`)

- `homeCustom()` — the whole object (falls back to `{}` on a missing or junk value).
- `setHomeCustom(patch)` — merges a patch; an empty `bg`/`covers` or an `undefined` key is dropped so the default returns;
  writes the wallpaper-accent mirror; notifies `onHome`.
- `gridSize()` / `gridMetrics()` — the chosen size, and its `{ min, icon, cols }`.
- `showLabels()` / `bigWidgets()` — the two flags, with their defaults.
- `homeBackground()` — the background if one is set, else `undefined`.
- `folderCover(id)` / `setFolderCover(id, uri?)` — read, set, or (no uri) clear one folder's cover.

Every write notifies `onHome`, so the grid, dock and folders redraw at once — the same path folders and icon overrides
use. (`WALLPAPER_ACCENT_KEY`'s literal is inlined rather than imported, so this data layer doesn't pull in the renderer;
the test pins the two in step.)

## Where it is applied

- **Home grid** (`src/app/index.tsx`, Springboard): `gridMetrics()` sets the columns and icon size; `showLabels()` swaps
  each tile between the labelled `Tile` and a bare icon-only `Pressable`; `bigWidgets()` enlarges the Stat and "Next"
  tiles; `homeBackground()` draws a colour `View` or an `expo-image` behind every layout.
- **Folders** (`src/shell/Folders.tsx`): `FolderIcon` draws the cover image when one is set, else the usual four
  mini-icons.

## Controls (`src/shell/settings/home.tsx`, Settings → Home screen)

Below the existing layout picker: pills for grid size, app names and larger tiles; a swatch row (none + the theme series)
plus "Use an image" / "Remove" for the background; and, when folders exist, a row per folder to set/change/clear its
cover. Image picks reuse the existing `pickImage` native (`packages/device/device.ts`), as the icon picker does. Changes take
effect live via `onHome`.

## Not done (follow-up)

Sync and restore of `utopia:icons` (U2) and `utopia:home-custom` were out of reach without editing files this task does
not own: `snapshot()`/`apply()` (`packages/device/device.ts`) read/write these localStorage keys directly and the `Snapshot`
type (`packages/sync/folder.ts`) has no field for them, and `backup.ts` builds its payload the same way. Adding the keys
there (next to `folders`) is a small change left to those owners; both keys stay this-device-only until then.

## Tests

`test/home-custom.test.tsx`: storage and fallbacks (grid size → metrics, labels, big widgets, background, covers), the
wallpaper-accent mirror, per-folder set/clear isolation, and the `onHome` notification.

## Verified

Headless Chromium, home at 390 and 1440 px, light and dark, with a large grid, labels off, larger tiles and a violet
wallpaper — no page errors.
