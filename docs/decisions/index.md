# Decisions

Why Utopia is the way it is. Each record gives the context, the decision, why, what else was considered and what follows. Dates come from the commit history. A record is not rewritten when a decision changes: a new record supersedes it and the old one's status changes.

Most useful to [contributors](../contributor/index.md) and [maintainers](../maintainer/index.md); everyone is welcome.

| # | Decision | Status | Date |
| --- | --- | --- | --- |
| [0001](0001-a2ui-app-format.md) | A2UI v1.0 is the app format | Accepted | 2026-12-06 |
| [0002](0002-json-apps-not-code.md) | Apps are JSON data, never code | Accepted | 2026-12-06 |
| [0003](0003-local-first-no-server.md) | Local-first: no Utopia server | Accepted | 2026-12-06 |
| [0004](0004-tinybase-crdt-over-nostr.md) | TinyBase CRDT over a Nostr mailbox for sync | Accepted | 2026-12-11 |
| [0005](0005-end-to-end-encryption.md) | End-to-end encrypted sync and storage | Accepted | 2026-12-06 |
| [0006](0006-expo-single-codebase.md) | Expo and React Native: one codebase | Accepted | 2026-12-06 |
| [0007](0007-swift-mac-shell.md) | Mac app: a Swift WKWebView shell with one op registry | Accepted | 2026-12-06 |
| [0008](0008-npm-workspaces.md) | npm workspaces for the spec and the tools | Accepted | 2026-12-11 |
| [0009](0009-libraries-over-handwritten-code.md) | Libraries over handwritten code, and no feature deletions | Accepted | 2026-12-09 |
| [0010](0010-openpgp-lgpl-asset.md) | OpenPGP as a separate LGPL asset, and a licence gate | Accepted | 2026-12-11 |
| [0011](0011-mcp-sdk.md) | MCP on the official SDK, both ways | Accepted | 2026-12-11 |
| [0012](0012-expo-auth-session-oauth.md) | OAuth through expo-auth-session | Accepted | 2026-12-11 |
| [0013](0013-no-baked-oauth-client-ids.md) | No OAuth client ids baked into builds | Accepted | 2026-12-10 |
| [0014](0014-no-passkeys-by-default.md) | Web passkeys opt-in, off by default | Accepted | 2026-12-07 |
| [0015](0015-one-release-after-device-checks.md) | One release, after every device check passes | Accepted | 2026-12-07 |
| [0016](0016-apps-on-their-own-branch.md) | Apps live on their own branch | Accepted | 2026-12-06 |
| [0017](0017-tools-on-demand-own-branch.md) | Tools load on demand, and move to their own branch | Accepted | 2026-12-07 |
| [0018](0018-a2ui-web-core-engine.md) | Adopt @a2ui/web_core as the surface engine | Deferred | 2026-12-08 |
| [0019](0019-indic-languages.md) | Indian languages built in: Intl for numbers, a small library for typing | Accepted | 2026-12-11 |
| [0020](0020-relay-never-trusted.md) | The relay is never trusted | Accepted | 2026-12-12 |
| [0021](0021-apps-stay-data-only.md) | Apps stay data-only: capabilities through typed, gated interfaces | Accepted | 2026-12-12 |
| [0022](0022-no-data-loss.md) | No data loss, ever; security is never traded | Accepted | 2026-12-12 |
| [0023](0023-3d-ar-vr-games.md) | 3D, AR, VR and games as building blocks (game rules superseded by 0028) | Accepted | 2026-12-12 |
| [0024](0024-games-on-their-own-branch.md) | Games live on their own branch | Accepted | 2026-12-12 |
| [0025](0025-capability-manifests.md) | Building blocks are manifests, and apps say where they work | Accepted | 2026-12-12 |
| [0026](0026-sealed-web-games.md) | Real games run sealed, with a narrow bridge | Accepted | 2026-12-12 |
| [0027](0027-thirty-apps.md) | Thirty apps, curated | Accepted | 2026-12-12 |
| [0028](0028-games-as-json-on-engines.md) | Games are JSON, played on a few shared engines | Accepted | 2026-12-12 |
| [0029](0029-app-settings-in-one-place.md) | Every app's settings in one place | Accepted | 2026-12-12 |
| [0030](0030-one-file-every-device.md) | One app file, a layout for every device | Accepted | 2026-12-12 |
| [0031](0031-tap-engine.md) | Tap, the engine for one-touch games | Proposed | 2026-12-12 |
| [0032](0032-play-together-live.md) | Play together live, device to device | Accepted | 2026-12-12 |
| [0033](0033-watch-companions.md) | Watch companions are controllers and heart-rate senders, through the phone | Accepted | 2026-12-12 |
| [0034](0034-tv.md) | TV: a remote drives everything, and the TV is the big screen | Accepted | 2026-12-12 |
| [0035](0035-car.md) | Utopia in cars: each platform's rules, one glance, one lock | Accepted | 2026-12-12 |
| [0036](0036-thin-shell.md) | A thin shell: every screen is an app, the shell only parses the spec and talks to the hardware | Accepted | 2026-12-12 |
| [0037](0037-spec-v2-standards.md) | Spec v2: small parts, each on the closest open standard | Accepted | 2026-12-12 |
| [0038](0038-monorepo-boundaries.md) | One repository, boundaries that make a split mechanical | Accepted | 2026-12-12 |
| [0039](0039-models-as-tools.md) | Small models ship as tools, with one runner in the shell | Accepted | 2026-12-12 |
| [0040](0040-one-collection-pattern.md) | One collection pattern: rows, actions and selection, laid out by the device | Accepted | 2026-12-13 |

## Writing a new one

Copy any record. Number it next, keep the five headings (Context, Decision, Why, Alternatives considered, Consequences), add a row above, and link it from the pages it affects. The older design notes in [docs/design](../contributor/index.md#read-next) stay as the long form behind several of these, for example [Everywhere](../design/everywhere.md), [Mac app](../design/mac.md), [MCP](../design/mcp.md) and [core in 2,000 lines](../design/core-2k.md).
