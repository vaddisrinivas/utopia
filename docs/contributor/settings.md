# Settings and findability: the information-architecture map

Every setting has one home, in one group, with a scope. The whole map is data: `src/shell/settings/map.json` (groups, settings, scopes, Add actions). The landing, a group's page, the wide-screen sidebar and the one box all read it, so moving a setting is a data edit. Stored keys and ids are unchanged (backward compatibility: kept; no migration). Design background: [docs/design/settings.md](../design/settings.md).

## Choices (the owner decided nothing; these are the picks)

1. Two levels: group, then setting. A setting's page is the setting itself, not a third menu; a list or editor inside it is its own content.
2. Groups follow what the person is doing: You, Workspaces, Look and language, Accessibility, Privacy and security, Sync and backup, Apps, Assistant, About and help. Workspace settings (Workspaces, Home screen, Requests/sharing) are one group, apart from device settings.
3. Scope is a label on every row (This device, Your account, This workspace, Per app), not a separate tree.
4. Search is one: the one box (`/find`, ⌘K) lists settings and Add actions beside apps, from the same table; the Settings page keeps its own filter over the same data.
5. Apps inject themselves with `contributes.settings` and are listed in Apps under the app's name; the shell hard-codes nothing per app.

## Audit: every setting, scope, where it was, where it is

| Setting | Scope | Was | Now |
| --- | --- | --- | --- |
| You | account | /settings/g/you | /settings/g/you |
| Devices | account | /settings/g/you | /settings/g/you |
| Workspaces | workspace | /settings/g/you | /settings/g/workspaces |
| Home screen | workspace | /settings/g/look | /settings/g/workspaces |
| Requests | workspace | /settings/g/privacy | /settings/g/workspaces |
| Appearance | device | /settings/g/look | /settings/g/look |
| Language | device | /settings/g/look | /settings/g/look |
| Design | device | /settings/g/look | /settings/g/look |
| Accessibility | device | /settings/g/access | /settings/g/access |
| Keyboard shortcuts | device | /settings/g/access | /settings/g/access |
| Privacy | app | /settings/g/privacy | /settings/g/privacy |
| One app only | device | /settings/g/privacy | /settings/g/privacy |
| Storage | device | /settings/g/sync | /settings/g/sync |
| Sync | account | /settings/g/sync | /settings/g/sync |
| Backup | account | /settings/g/sync | /settings/g/sync |
| Import | workspace | /settings/g/sync | /settings/g/sync |
| Notion | account | /settings/g/sync | /settings/g/sync |
| Apps | workspace | /settings/g/apps | /settings/g/apps |
| Your data | workspace | /settings/g/sync | /settings/g/apps |
| App sources | device | /settings/g/apps | /settings/g/apps |
| Show as one app | app | /settings/g/apps | /settings/g/apps |
| Modes | device | /settings/g/apps | /settings/g/apps |
| Quick actions | device | /settings/g/apps | /settings/g/apps |
| AI | account | /settings/g/assistant | /settings/g/assistant |
| Connections | account | /settings/g/assistant | /settings/g/assistant |
| Help | device | /settings/g/about | /settings/g/about |
| What's new | device | /settings/g/about | /settings/g/about |
| Phone features | device | /settings/g/you | /settings/g/about |
| Diagnostics | device | /settings/g/about | /settings/g/about |
| Report a problem | device | new | /settings/g/about |

29 settings audited, and Report a problem added since. Moved: Workspaces (You to Workspaces), Home screen (Look to Workspaces: each workspace has its own Home), Requests (Privacy to Workspaces: sharing), Your data (Sync to Apps), Phone features (You to About). Per-app settings (`/app/<id>/settings`) stay on the app, reached from Apps; they are not repeated in Settings.

## Entry points: one canonical home each

| Thing | Canonical home | Other doors (shortcuts to it, never a second copy) |
| --- | --- | --- |
| Find an app, get an app | Add, in the one box: "Find or get an app" (`/discover`) | Home Get tile, empty-workspace "Get more apps" |
| Paste or open a link | Add: "Paste or open a link" (`/find`; pasting a code in the box joins or opens it) | |
| Scan a QR | Add: "Scan a QR code" (`/scan`) | Intro |
| Make an app | Add: "Make an app" (`/create`) | |
| Workspace settings, sharing | Settings > Workspaces | Home workspace switcher "New workspace" |
| Devices, pairing | Settings > You and devices | |
| Data, backup, limits | Settings > Sync and backup (storage, backup, import), Apps (usage, your data) | |
| Language, appearance | Settings > Look and language | |
| Version, logs | Settings > About and help | |
| An app's own options | `/app/<id>/settings` | Apps list, contributes.settings row |

## The one box

`settingsHits` (`src/shell/sys/sections.ts`) matches the typed line against every listed setting (title and keywords, whole words, accents folded) and the Add actions, and `boxHits` places them after apps under "Settings". Typing `sharing`, `limits` or `language` lands on Workspaces, Storage or Language. A word a person might type goes in a setting's `keywords` in map.json.

## Adding a setting

Add its object to `sections` in map.json (id, category, scope, icon, title, summary, keywords), its component to `COMPONENTS` in `src/shell/settings/index.ts`, and its words to `src/shell/strings/words/en.json` (`npx tsx scripts/gen-words.mts` fills the other languages). A new group needs a `cat.<id>` string in every `src/shell/strings/table/<lang>.json`, on its own line above the last `""` one.

## Tests

`test/settings-ia.test.ts` (one group per setting, two levels, scope, old routes, title found once, apps' settings screens) and `test/e2e/settingsia.spec.ts` (journeys at 390x844 and 1440x900).

## Not yet done

- No committed app under `apps/` declares `contributes.settings`; the test covers the rule with a fixture until one does.
- `contributes.settings` has no `group` field, so apps list under Apps; a group hint needs a spec change (frozen).
- Home still has several doors to Discover (Get tile, empty-state row, suggestions): they are shortcuts to Add, not removed in this lane.
