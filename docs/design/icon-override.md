# App icon override (your own icon for any app)

A person can give any installed app their own home icon: a glyph of the one icon set (Material Design Icons), an emoji, or an image they pick — recoloured
with a swatch. The override lives in the **home layout** (`packages/device/home.ts`), never in the app file, so an app update
— which rewrites the app package and its data — leaves it untouched. It falls back to the app's own icon and colour.

## Where it is stored

One localStorage key, `utopia:icons`, keyed by app id:

```json
{ "notes": { "glyph": "rocket-launch", "color": "#f7c948" },
  "money": { "emoji": "🪙" },
  "food":  { "image": "file:///.../kept-photo.jpg", "color": "#5fd4a0" } }
```

An override holds **one** of `image` / `glyph` / `emoji` (checked in that order) plus an optional `color`. This sits
beside `utopia:folders` and the home style — the per-device home layout — not in `utopia:pkg:<id>` or `utopia:data:<id>`,
so reinstalling or updating the app keeps the icon. Clearing an override deletes the entry (back to the app's own icon).

> The sync snapshot and backup (`packages/device/device.ts`, `packages/device/backup.ts`) are owned elsewhere and do not yet carry
> `utopia:icons`, so an override is this-device-only for now. Adding the key to `snapshot()`/`apply()` and the backup
> payload (next to `folders`) would make it sync and restore like folders — a one-line add in each, left to those owners.

## API (`packages/device/home.ts`)

- `iconOverrides()` / `iconOverride(id)` — read all, or one.
- `setIconOverride(id, { glyph? | emoji? | image?, color? })` — image beats glyph beats emoji; an empty override clears it;
  emoji is trimmed and capped.
- `clearIconOverride(id)` — remove it.
- `resolveIcon(pkg)` → `{ image? | glyph? | emoji?, color? }` — the override when set, else `pkg.utopia.icon` / `.color`.

Writes notify `onHome`, so every home surface redraws at once (same path folders use).

## Rendering (`src/shell/AppIcon.tsx`)

- `LookIcon` draws a resolved look in a rounded square: an image fills it; a glyph (the kit's `glyph`, the one icon set
  apps use) or emoji sits on the colour. Glyph foreground is white nudged to read on the tile (`readable`, theme.ts).
- `AppIcon({ app, size })` is the drop-in for the old `<Icon icon={app.utopia.icon} color={app.utopia.color} />`. It
  subscribes to `onHome`, so a change shows live. Used on the home grid, the favourites row, folders, the sidebar, search
  results, the app header, the lock screen and Your data.

## Picker (`src/shell/AppIcon.tsx` → `useIconPicker`)

Opened from the long-press menu ("Change icon", in `src/shell/AppMenu.tsx`). A sheet with a live preview, three modes
(Glyph grid / Emoji field / Image), a colour row (the theme's series plus "app's own colour"), and Save / Reset / Cancel.
Image upload reuses the existing `pickImage` native (`packages/device/device.ts`) via its current API — no new native case — so
the chosen photo is kept as a local file URL and stored as the override's `image`.

## Tests

`test/icon-override.test.tsx`: storage (glyph/emoji/image + colour, precedence, trim, clear), the fallback, `resolveIcon`,
`onHome` notification, `AppIcon` live update, and the picker's Save/Reset.

## Verified

Headless Chromium, home grid at 390 and 1440 px, light and dark, with `notes` overridden to a glyph on a yellow tile
(`review/screens/icon-*.png`).
