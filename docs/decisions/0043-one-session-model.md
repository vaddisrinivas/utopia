# ADR 0043: One session model for shared lists, rooms, live play, quests, hand-off and casting

- Status: Accepted (owner delegated, 2026-12-14)
- Date: 2026-12-14

## Context

Today there are three: shared spaces (`shared.ts`: members, roles, a sealed slice), resumable game sessions (`session.ts`: moves folded in total order) and live rooms (`live.ts`: a WebRTC star). Each has its own members, its own invite and its own idea of "who is here". Quests, hand-off and casting would be a fourth, fifth and sixth.

## Decision

A **session** (`session.doc`) is: `id`, `app`, `kind` (`list`, `room`, `play`, `quest`, `handoff`, `cast`), `members` (id → role, public key, name; roles `owner`, `editor`, `viewer`, `player`, `spectator`, `screen`, `controller`), a **state document**, an **event log** and a **transport** need ([ADR 0045](0045-transport-by-need.md)).

- **State document:** a TinyBase `MergeableStore` slice (what shared spaces already use), so it merges and never loses data ([ADR 0022](0022-no-data-loss.md)).
- **Event log:** append-only, one row per event `{ seq, at, by, kind, data }`, total order by `(seq, by)`. State of a turn game is a fold of the log, as `session.ts` does now. Replay and spectating are reading the log.
- **Presence is ephemeral and never stored:** who is here, on which device, cursors, are kept in memory and sent over the transport; they are not in `session.doc`, backups or sync.
- **Settings, not types:** a shared list is `kind: list` + `eventual`; a board game `play` + `turn`; a live game `play` + `realtime`; hand-off is a `handoff` session of two devices that closes when the state moves; casting is `cast` with one `screen` and a `controller`.
- **Roles' powers** stay as `ACTS` in `shared.ts`, extended for the new roles.
- **Joining** is by an invite ([ADR 0044](0044-one-invite.md)); the owner approves each member as today.

## Why

One roster, one log and one invite means a feature built for one kind works for all, and the relay learns nothing new ([ADR 0020](0020-relay-never-trusted.md)).

## Standard and library considered

Matrix rooms (members with power levels, state events, a timeline), Yjs/TinyBase CRDTs, Y-awareness for presence, boardgame.io's match model (roadmap phase 3), Nakama matches. TinyBase `MergeableStore` is already in the repo; Matrix is the model for the names.

## Why no better way

Matrix needs homeservers and its own crypto; boardgame.io covers only games; a CRDT alone has no roles or order for turns. A store plus a log plus a roster is the least that covers all six kinds, and two of its parts exist.

## Alternatives considered

- Keep three models and bridge them: the bridges outweigh a single one.
- Put presence in the CRDT: leaks who was online when, and grows forever.

## Consequences

`shareMembers` roles widen (minor). `session.ts`'s fold and `shared.ts`'s slice become the first implementations. `live.ts` messages stay (`game.live`) as the realtime wire. Nothing is migrated in this ADR.
