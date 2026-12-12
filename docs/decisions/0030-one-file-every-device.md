# ADR 0030: One app file, a layout for every device

- Status: Accepted (owner)
- Date: 2026-12-12

## Context

An app is one data-only file ([ADR 0021](0021-apps-stay-data-only.md)). Today it adapts only through two hints that follow the window width:
- `columns`: children per line;
- `stackBelow`: when a row stacks.

**What that leaves out:**
- An app can't say "on a Mac use a list beside its details, on a phone a single list", or "on TV a grid you move through with the remote".
- It can't give a watch a glance view or the car a voice-first view.
- On a Mac, the owner's review found phone layouts stretched across the window: full-width buttons and inputs, one long column.
- The TV, car and watch lanes each need a way to lay out the same app for their screens.

## Decision

- **One file per app, always.** Never one file per platform. Data, actions, permissions and sharing are defined once. Only presentation varies.
- **Good defaults first.** The renderer makes every app native on each device with no variants:
  - desktop: sensible widths, label-sized buttons, list beside detail, more columns, hover, right-click, keyboard, compact controls for a mouse;
  - phone: touch sizes and stacking;
  - TV: focus and remote, a 10-foot scale.
  - Most apps never write a variant.
- **Any property may vary.** Any component property can be an object keyed by conditions, extending the existing `columns` pattern:
  ```json
  "layout": { "compact": "list", "desktop": "split", "tv": "grid" }
  ```
  - **Window:** `compact`, `medium`, `expanded`, the existing width classes.
  - **Input:** `touch`, `pointer`, `remote`, `voice`.
  - **Device:** `phone`, `tablet`, `desktop`, `tv`, `car`, `watch`.
  - **Picking the value:** the most specific match wins, in the order device, input, window. A missing key falls back to the nearest smaller window class, then to the plain value.
  - `visible` takes the same form, so a component can be shown only on some devices.
- **Screen variants for very different devices.** A screen may carry `"variants": { "watch": {…}, "tv": {…}, "car": {…} }`.
  - Each variant is a full component tree for that device, over the same data and the same actions.
  - Without one, the device uses the main screen with the defaults above.
  - Car variants still obey the platform's driving rules (the car ADR).
- **Read-only device values.** A binding gives the current device, input and window class (for example `/$device/kind`), so text and counts can adapt.
  - It never writes, and it is never sent to other devices or into shared data.
- **Checked.** The app checker flags:
  - an unknown condition key;
  - a variant that names data or actions the app does not define;
  - a variant that would hide every action on a screen.
  - The browser checks render every variant at its device's size and save a screenshot.
- **Versioned.** This is a spec minor bump with a golden, a migration test (old files need no change) and the developer guide.

## Why

- **It keeps one source of truth:** sync, sharing, permissions and AI-made apps all keep working on one file.
- **Defaults do most of the work,** so the 30 flagship apps and the ~900 templates look right on a Mac, a TV or a phone without edits.
- **It follows a pattern authors already use** (`columns`), so there's little new to learn, and AI writes it reliably.

## Alternatives considered

- **One file per platform:** data and actions drift apart and sharing breaks. Rejected.
- **Media queries or CSS in the file:** web-only, and they don't reach native, TV or watch.
- **A full conditional language** (`if` and `else` trees): it turns layout into code and is hard to check. Keyed values and screen variants cover the need.
- **Defaults only, no variants:** enough for most apps, but a watch glance or a TV grid needs a different tree.

## Consequences

- The renderer resolves keyed values once per render from one device context. The platform lane owns it.
- The TV, car and watch lanes describe their layouts as variants, not as their own components.
- Flagship apps add variants only where the defaults fall short, and their screenshots cover every variant.
- Old app files keep working unchanged.
