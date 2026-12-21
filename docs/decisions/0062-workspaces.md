# ADR 0062: Workspaces: people, groups, devices, apps and shared resources in one model

- Status: Accepted (owner, 2026-12-14: "call them workspaces then lets go with workspaces")
- Date: 2026-12-14

## Context

Utopia runs apps, games and 3D/AR/VR experiences on many devices, for many people and groups. The pieces exist but each has its own model and screens: the device ring (devices that trust each other), runners as compute nodes (`scripts/runner.mts pair`), share members, guest passes and invites, one roster and log per shared session (`packages/runtime/session/session.ts`), game rooms, and the relay / Nostr network. There is no single answer to "who can use what", and Settings and Home are not organised around it. Similar products converge on the same two ideas: a container you can be in several of (Notion and Slack workspaces, Apple Family Sharing, Google Home homes, Tailscale tailnets) and one permission model (Tailscale's grants, Apple's family roles).

## Decision

1. **A workspace** holds people, groups of people, devices, apps (apps, games, experiences) with their data, and shared resources: the sync network (relay, Nostr), compute (runner nodes) and storage. Everyone starts with **Personal**; Family, Team, Friends and others are workspaces a person creates or joins by invite. A person can be in many.
2. **One grant model** for all of it: who (a person, a group, a device) may do what (open, edit, share, embed a widget of, run jobs on, relay through) on which thing (an app, a dataset, a device, a compute node). Roles (owner, admin, member, guest, child) are named bundles of grants. The widget read grants of ADR 0060 (widgets), share members, guest passes and room seats become grants; nothing else decides access.
3. **Home** stays the person's page of widgets and blocks, with a workspace switcher at the top. Each workspace has its own Home, apps and widgets; Personal may show widgets from the person's other workspaces.
4. **Settings** top level becomes: You → Workspaces (people, groups, shared apps, compute, network, storage) → This device → Apps → Look. Today's groups fold into these.
5. A shared app or game room belongs to a workspace: a family shopping list is an app in the Family workspace.
6. Local-first and end-to-end encrypted as today: a workspace is a set of keys and a membership log synced like any shared session; conflicts never lose data ([ADR 0022](0022-history-and-conflicts.md)).

## Why

One model replaces five, so access is explainable in one screen and one test. It matches what people already know from Notion, Slack, Apple and Google, and it gives shared compute and network a home.

## Alternatives considered

- Keep separate models per feature: each new feature (widgets, rooms, runners) adds another permission screen.
- Groups without workspaces: no place for shared devices, compute and per-group Home.
- Organise Home as a people × groups × devices × apps matrix: too much for a home screen; a switcher keeps Home simple.

## Consequences

- Built after v2.6.0, as packages + JSON system apps (the core stays frozen, [ADR 0059](0059-core-freeze.md)); a migration script moves today's device ring, shares, guest passes, rooms and runners into Personal or the workspace they belong to, with no data loss.
- The contracts gain a workspace and grant schema; sync gains a membership log per workspace.
- Settings is regrouped once more, under the 3-level rule.

## Settings screen (R97)
- Create runs on Enter or Create only; names are unique (a taken name gets " 2"); the owner and only person of a workspace can Delete it (confirm; its apps go back to Personal, data is never moved or deleted); others Leave. Personal cannot be renamed or deleted. Stored workspace records are unchanged.
- The shared toast clears the home indicator via the native safe-area inset (web: none; `isWeb()`).
