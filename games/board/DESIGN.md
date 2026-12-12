# Board engine, and its first game: Beacon Isles

Per ADR 0028 (an engine is code, a game is data) and ADR 0026 (sealed, bridge only). **Board** is a sealed web game that plays any `game.board` JSON file; **Beacon Isles** is the first one, and **Lantern Grid** (a square board with 8-way rays) is the second, to prove the split.

## Three concepts for the first game

1. **Beacon Isles**: territory by light on a hex archipelago. Each turn plant a beacon or raise one of yours; beacons throw light along the six axes as far as their height, and any beacon blocks it. Every tile finally belongs to whoever lights it most. No captures, no luck.
2. **Tide Wrights**: co-op reef building to keep a shared creature population alive. Charming and latency-proof, but no tension between equal players, no clean solo-versus-AI, and a threshold win leaves little depth after 20 games.
3. **Lantern Post**: a courier race on a graph. Readable, but a race on a fixed map solves quickly, and a graph reads poorly in VR and on a phone.

**Pick: Beacon Isles.**

- *Fun in 5 minutes:* one verb (tap a tile), a visible result at once, the island floods with your colour.
- *Depth after 20 games:* height trades reach for tempo; blocking, tie denial and end-game tempo.
- *Readable at a glance:* control is tile colour; no hidden information; works at arm's length in VR and on a 6-inch screen.
- *Async by nature:* a turn is one small move; the state is a short move log; no timers.
- *2 to 4 players, plus solo:* same rules at every count; a deterministic AI at three levels.

## Engine and game: where the line is

| In the JSON (`game.board`, `games/board/schema.ts`) | In the engine (code) |
| --- | --- |
| board (hex radius or square size), piece and its levels, setup, turns per player, the plant and raise moves, rays (`influence`), scoring (`control`, `pieces`, `levels`), tiebreaks, how-to text, coach hints, light and dark palettes, seat names and colours | rules compiler and state machine (`src/rules.js`), AI (`src/ai.js`), room merge (`src/room.js`), bridge adapter (`src/bridge.js`), three.js diorama (`src/scene.js`), WebXR (`src/xr.js`), UI and sound |

The schema is strict: a made-up field or a script is refused, and `boardGameProblems()` names the mistakes a schema cannot (rays missing for control scoring, hex rays on a square board, a missing turn count, a setup piece off the board, and so on). `skill.md` teaches an author or the AI to write a file.

## Rules of Beacon Isles (as the JSON says)

- 37 hex tiles (radius 3). Seats play in order; each takes 14 (2p), 10 (3p) or 8 (4p) turns.
- **Plant** a level-1 beacon on an empty tile, or **raise** one of yours by 1 (max 3). With no legal move you pass.
- A beacon of level *h* lights the next *h* tiles in each of 6 directions; any beacon stops a ray.
- A beacon's tile is its owner's. An empty tile goes to whoever's rays reach it most; ties and darkness go to nobody.
- Score is tiles controlled. Ties go to total beacon height, then are shared.

## Room state (online), far under 64 KB

```
{ v:1, id, game:{...the game file...}, seed, status:"lobby"|"play"|"done", max,
  players:[{id, name, ts, ai?}],   // seat = index, frozen when play starts
  n, turnsEach,
  moves:[[cell, by, t], ...] }     // cell index, or -1 for a pass; by = player id or "ai"
```

About 3 KB for the game copy and 60 bytes a move. The room carries its own game file so a friend can join a game they never installed, and a running game never changes under its players. Every device validates it with the same schema before it plays. The board is always derived by replaying the log.

### Conflicts

- A move is valid only as the next one, by the seat to move (or `"ai"` for an AI seat; each device computes the same AI move, so identical writes agree).
- Two different moves at one index: `mergeRooms` keeps the lower `(t, by)`, first write wins, the same on every device. The loser is told "<name> moved first. Your move was undone" and may move again.
- A longer branch extending the shared prefix beats a shorter one; moves that fail replay validation are cut along with everything after them. Lobbies merge by union of players; a started game beats a lobby.

## Input: one action on every device

`select(tile)` previews (ghost piece, rays, score change; no commit); `confirm()` commits.

| Device | select | confirm | view |
| --- | --- | --- | --- |
| Mouse and keys | click; arrow keys move a cursor | click again, Enter or Space | drag, wheel, `1` to `3`, `Esc` cancels, `M` mutes, `H` help |
| Touch | tap | Confirm button, or tap again | drag to orbit, pinch to zoom |
| VR (seated) | controller or hand-pinch ray + trigger | trigger again, or the panel's button | none: the board sits on a table; no locomotion, no forced camera moves |
| AR | tap to place the board on a detected surface; tap off the board to move it | as touch | walk around |

## Art direction

- A stylised low-poly diorama: a floating island of prisms on a sea at dusk (dark) or in daylight (light). Palettes come from the game's `theme`; the built-in set is used when it has none.
- Seat colours: Okabe-Ito based (orange, sky blue, reddish purple, bluish green); each seat also has its own piece crown (diamond, cube, cone, ring) and a badge in the HUD, so colour is never the only cue.
- Lighting: hemisphere light plus one warm directional light with shadows, ACES tone mapping. Controlled tiles glow in the owner's colour and rays are thin additive strips with moving dashes. Everything is instanced: about 17 draw calls.
- Sound: all WebAudio synthesis (marimba plucks for plant, a rising pair for raise, a bell for your turn, a win swell). No samples, no licences. Mute is remembered.

## Onboarding (about 30 seconds, in play)

The game's `text.coach` lines show in the first game and react to what you do: pick a tile, preview shows the rays, confirm, tiles flood with your colour, then raise on the next turn. They stop after the first finished game; "How to play" shows `text.rules` any time.

## Modes, saves, scores

- **Solo** against 1 to 3 AIs at Easy, Normal or Hard (the AI is 1-ply with noise, 1-ply, or 2-ply look-ahead; deterministic for a state). An unfinished game is saved and resumes.
- **Pass and play** for 2 to 4 people on one screen.
- **Online room**: create a room and send its invite (shown in the lobby to select and copy: a sealed game can't reach the clipboard), join by pasting an invite, add AI fillers, "Waiting for <name>", come back hours later. Standalone (the file opened on its own) uses a short code across tabs instead.
- **The real bridge** (`src/bridge.js`, the only file that knows it): `utopia.room.create` makes the invite, `room.join` takes one, `room.get` and `room.subscribe` read the one shared document, `room.set` replaces it. Every device merges what it reads with what it holds (`mergeRooms`, commutative) and writes back only when the room lacks something, so two writes at once never lose a move; a joiner's writes wait until the host lets them in. The player's id is kept in the save slot, so a reload is the same player in the same seat, and a game in play resumes by itself.
- `utopia.save` keeps the profile (games, wins, rating) and the unfinished solo game. `utopia.score` submits the rating after each finished game.
- **Your own game**: paste a file, see the checker's mistakes in words, play it.

## Accessibility

Colour-blind-safe palette plus shapes plus badges; light and dark (Auto follows the system, a toggle overrides); seated VR with no locomotion; `prefers-reduced-motion` shortens tweens and stills the particles; text at least 14 px; keyboard reachable; no time pressure anywhere.

## Phones as hands (ADR 0032)

Inside Utopia the menu offers **Phones as hands**: the laptop shows the island and every player joins from a phone (a code or QR above the board; the host lets each in). It plays like pass and play, with the seats' phones as the hands:

- The phone of the seat to move shows the island as a map (`src/hands.js`, one dot per tile in its place, owners in their colours, heights as numbers) with the legal tiles live; every other phone shows the same map dimmed and who it waits for. The layout is a `pick` area of the `game.live` contract, so nothing here is Board-specific on the wire.
- A tap on a dot is a `pick`. It is the same action as a tap on the board: the first tap shows the move on the laptop, the second tap on the same dot confirms. A tap out of turn is answered "Not your turn yet".
- The laptop can still tap the board for anyone (a player who left, a phone that died). Moves go through the same `select` and `confirm`, so rules, the AI-free log and scoring are unchanged and the room (async) mode is untouched.
- Each phone is sent only what changed, and the whole layout is under 3 KB.
