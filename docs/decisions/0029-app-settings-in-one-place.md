# ADR 0029: Every app's settings in one place

- Status: Accepted (owner)
- Date: 2026-12-12

## Context

What you can set for one app is spread across four places:
- **The app's ⋯ menu:** 16 or more actions in one list. Share, QR, live sharing, sync, translate, CSV, park, history, reset and remove sit side by side.
- **Settings → Privacy:** what the app may use, its outside calls, locking it, showing it as one app.
- **Settings → Data:** which other apps may read it.
- **Settings → Background runs:** its scheduled actions.

On top of that, about 22 apps draw their own settings screen, each in its own style. App pages also carry an "Only you · invite people" bar under the title.

The owner asked for every app's settings in one place, with inviting people in there too. Separately, the owner decided that an app is authorized once ([ADR 0027](0027-thirty-apps.md)).

## Decision

- **One App settings page per app.**
  - It lives at `/app/<id>/settings`.
  - It opens from the app's ⋯ menu (**Settings**), from the app's row in Settings → Apps, and from a long press on its home icon.
- **Sections, in this order.** A section with nothing in it is left out.
  1. **The app's own options.** An app declares them in its file, and the page draws them in the shell's style, so every app's options look alike. Values live in the app's data and sync like the rest of it.
  2. **People.** Invite people, see who's in, roles, approve a join, remove, leave, stop sharing. This replaces the share sheet. The in-app **Invite** button and the "Only you" bar under the title go. An app that is shared shows only its faces, and tapping them opens this section.
  3. **Permissions.**
     - Everything the app may use, approved once for all of it, with one switch each to take something back.
     - Its outside calls this week.
     - The other apps it reads, and the other apps allowed to read it.
     - The operating system still asks for its own permissions (camera, location) the first time.
  4. **Notifications and background.** Its reminders and its scheduled runs.
  5. **Data.**
     - Sync status and conflicts.
     - Export and import CSV.
     - History.
     - Reset data, which asks first and keeps a copy in History.
  6. **About.** Version, publisher or "Not reviewed", update, translate, "Other ways to use this", remix with AI.
  7. **Remove.** It asks first.
- **A short ⋯ menu.** It keeps only actions taken in the moment: **Share** (link, QR, file, with my data), **Park with a note** and **Settings**. Everything else moves to the page.
- **The app format.** Apps declare their options in a new optional `utopia.settings` field. It lists fields (switch, choice, number, text, time), each with a label, a default and the data path it writes. The field goes into `@utopia/spec` as a minor version with a golden, and an older Utopia ignores it.
  - The 22 apps that draw their own settings screen move to `utopia.settings` in the same change, and their old screens are removed.
- **App settings and shell settings are separate, and each setting has exactly one home.**
  - **App settings** hold anything that changes one app: its options, its people, its permissions, its notifications and background runs, its data, its version.
  - **Shell settings** (Settings) hold anything about Utopia itself or about all apps at once:
    - appearance, language, accessibility and themes;
    - storage, sync and backup of the whole library;
    - AI, connections and keys;
    - modes, the home screen, one-app-only, device features;
    - diagnostics and help.
  - **The test:** if a setting would mean something different for each app, it is an app setting. If it means the same for every app, it is a shell setting.
  - **No setting is in both.**
    - A shell page that lists apps (Privacy, Your data & workflows, Background runs) shows a read-only summary row per app, and each row opens that app's page.
    - An app page never changes a shell setting. Where one matters ("sync is off for your library"), it says so and links to the shell page.
- **App settings open from shell settings.** Settings gets an **Apps** section listing every installed app, and each row opens that app's settings page. Search in Settings finds an app by name and opens its page too.
- **The rule is checked.** A test lists every setting key and fails if one is reachable from both an app page and a shell page as an editable control.

## Why

- One place to look. Nothing about an app is more than one tap from the app.
- Inviting people is about the app, not the screen you're on, so it belongs with the app's other controls. Taking it off the page gives the app its space back.
- Declared options give every app the same look and the same accessibility, translation and sync, for free, with less JSON per app.
- Authorizing once is simplest to explain on a page that shows everything the app may do.

## Alternatives considered

- **Keep the ⋯ menu and tidy it:** still one long list, and still four places to look.
- **Put each app's settings inside Settings only:** too far from the app.
- **Let apps keep drawing their own settings screens:** 22 styles, each translated and fixed separately.

## Consequences

- A new route and page, a smaller ⋯ menu, a `utopia.settings` contract (spec minor bump, golden, docs, guide), and 22 apps migrated.
- Tests cover the page, the migration and the declared options, including a browser check that opens every app's settings page.
- The guides for sharing, privacy and data point to the page.
