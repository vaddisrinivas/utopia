# ADR 0169: An app's items in the system search, one switch per app

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-23
- Related: ADR 0066, ADR 0119, ADR 0161

## Context
A person wants to find what is in their apps with the phone's own search. Core Spotlight does this on iPhone, iPad and Mac. The Mac app already handed every allowed app's items to Spotlight once Find was opened, with no switch; phones handed over nothing.

Android has no documented place where a normal app's rows show in the search box. AppSearch (androidx.appsearch 1.1.0, Apache-2.0) lets system screens read an app's documents from Android 12, but Google names no launcher that lists them. App shortcuts can show in launcher search, but a launcher takes about 15 per app, Utopia uses them for apps and quick actions, and they would put row titles on the long-press menu.

## Decision
- A switch in an app's settings, off until turned on, kept on this device. It says that titles go into the system's search.
- One pass decides what the index should hold, from the library as it is, and replaces the whole set when that differs from last time. It runs after every change to the library, locks, access and modes. So switching off, deleting a row, resetting, locking, revoking, removing, restoring and syncing need no code of their own.
- Never in it: an app that is locked (open or not), not allowed, a game, or hidden by the mode that is on; drafts and screen state; fields named like a password, code, token, key or card number. Secrets and accounts are not app data (ADR 0108) and are never read.
- At most 1,000 rows of an app, the newest, and 5,000 in all: title and one short line.
- A locked-to-one-app phone offers only that app.
- A result opens `utopia://app/<id>` through the ordinary link route, so a locked or removed app is handled there.
- Our own few lines of Core Spotlight in `modules/utopia-device`, the same shape as the Mac's.
- Android gets no switch and no rows. Each app's existing launcher shortcut stays.

## Why
One pass cannot forget a way out. A switch that shows nothing on Android would mislead.

## Alternatives considered
- expo-core-spotlight 3.0.0 (MIT, October 2026, one maintainer): fits iOS, but it is a new dependency and lock change for what the Mac already does in 20 lines.
- react-native-spotlight-search 2.2.0 (MIT, last release March 2023): not maintained.
- Indexing row by row on each change: less to write to the system, but every way out needs its own code.
- AppSearch on Android now: nothing shows it that we can name.

## Consequences
- On the Mac the items appear only after the switch is turned on.
- Upgrading: earlier Mac builds put rows there with no switch. At the first start of 2.8.8 the shell asks for the Mac bridge and takes them all out, once; a flag then keeps later starts from doing anything. If the system refuses, the next start tries again. Phones never had an indexer before 2.8.8, so there is nothing to remove there.
- The switch's text says that titles become visible in the system's search to anyone using the unlocked device.
- Mac results were not tappable before; they are now.
- With every switch off nothing is loaded at start; while one is on, the set is handed over again at each start, since the system drops old entries.
- A stale result opens the app's screen, not the row.
- Removing Utopia removes the entries (the system does that).
