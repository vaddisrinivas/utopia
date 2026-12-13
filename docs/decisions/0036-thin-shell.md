# ADR 0036: A thin shell: every screen is an app, the shell only parses the spec and talks to the hardware

- Status: Accepted
- Date: 2026-12-12

## Context

The owner's rule, 2026-12-12: any UI on the shell comes from JSON; the shell parses the spec (any version it knows), holds the least code needed to run on the platform it was built for, covers that platform's hardware, and rarely needs an update. It boots with the spec, the apps, the marketplace, and a UI that is itself an app.

Today 28 system apps are JSON (`apps/system/`), but each has a TypeScript host (`src/shell/sys/*.ts`, 1,734 lines) that builds its state per screen, and the shell still draws screens of its own in React: 36 routes in `src/app` (~1,900 lines) and 22 components in `src/shell` (1,570 lines): the home, the app frame, app settings, the apps list, the games hub, back seat, live play, the car screen and more. Every change to them is a release.

## Decision

1. **No shell UI.** Every screen, the home and Discover included, is an app file. `src/app` routes only mount apps (a system app, or the app being opened).
2. **Capabilities, not hosts.** What a screen needs from the device or the library comes from one registry of *capabilities*: read-only providers (apps, games, library, sync, devices, settings, platform facts) mounted under `$sys`, and ops (install, remove, open, pin, grant, share, sync, ...). The registry is described in the spec (`capabilities`); an app lists the ones it uses, and only system apps may use the privileged ones, as with permissions today. Per-screen hosts in `src/shell/sys/` are folded into it and deleted.
3. **What stays code** is what JSON cannot be: the spec parser and runtime, the renderer of the catalog's components, hardware bridges (storage, sensors, notifications, camera, the sealed game frame, watch, TV and car hosts, a model runner), sync, and boot. A bridge may draw a frame the platform requires (a camera preview, a car template), never a screen of its own.
4. **Spec versions.** A shell declares the spec majors it reads; an older file is converted when loaded (ADR 0037), a newer one is refused with a message that says to update.
5. **Release rule.** A release is needed only for new hardware or a new spec major. Apps, the marketplace, the home, tools and model weights update as data.

## Why

- Screens as data update without a release, on every device at once, and are checked by the same tests and checker as every other app.
- One capability registry is smaller than 28 hosts and 58 React files, and it is the one place to review what a screen can reach.
- It is what the platform promises app makers: if the home can be built from the spec, so can anything.

## Alternatives considered

- **Keep React for "core" screens.** Every core screen change stays a release, and the spec never has to prove itself. Rejected by the owner.
- **Let system apps carry code (a JS host per app).** Moves the code, doesn't remove it, and breaks "apps are data" (ADR 0002).

## Consequences

- The renderer gains generic layout parts (page, section with "See all", grid/shelf, sort and filter) so screens like Discover need no code (ADR 0037's `ui` part).
- A boundary lint keeps it true: shell code imports no app, routes contain no components but the app mount, and the shell has a size budget.
- Some screens get simpler on the way: what a capability can't express is cut or turned into an op, not drawn in code.
- Plan and lanes: `docs/roadmap/THIN-SHELL.md` (local).
