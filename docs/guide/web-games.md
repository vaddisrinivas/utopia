---
title: Web games
summary: Real 2D and 3D games (three.js, Phaser, PixiJS) run sealed, away from your apps and data, with a small bridge for one save, scores and rooms with friends.
---

# Web games

A web game is real JavaScript, so it is not an app (apps stay data, ADR 0021). It is an **entry** that names the game's source, licence and pinned files, and it runs in a sealed frame (ADR 0026).

## Playing

- **Discover → Games** lists the catalog. Open one to see what it would like (its network hosts, XR, motion or full screen) and who made it, then **Add and play**.
- **Add a game of your own:** paste its JSON entry into Discover's "link or app" box and press Open. Utopia checks the entry, fetches each file once from the pinned commit (GitHub, GitLab or Codeberg raw files), checks every SHA-256, and keeps them only if all match. It is badged **Not reviewed**, and shows the same permission screen.
- A game can reach nothing of yours: no apps, data, connectors, keys, files, camera or microphone. It gets XR, motion or full screen only if it declares them and you agree. With no declared hosts it has no network at all.
- **Removing** a game deletes its files, not its saves or scores.

## The entry

`games/<id>/entry.json`, the contract `app.web-game` (see `docs/contracts/app.web-game.md`):

| Field | |
|---|---|
| `name`, `description`, `credit` | Shown on the permission screen and in the game's page. |
| `repo`, `commit`, `licence` | `https://github.com/<owner>/<repo>`, the full 40-hex commit, and an SPDX id from MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0, ISC, Zlib, CC0-1.0, CC-BY-3.0, CC-BY-4.0. Anything else is refused. |
| `entry`, `files` | The entry page and every file: `{ path, sha256, bytes }`. 64 MB in all. Paths are plain and relative. |
| `hosts` | Hosts the game may reach over https (none by default). No wildcards. |
| `inputs`, `targets`, `needs` | What it is played with, where it works, and `xr`, `motion`, `fullscreen`. |
| `category`, `thumbnail` | `2D`, `3D`, `AR` or `VR`, and a file for its card. |

Put the game's files in `games/<id>/files/`, then `npx tsx scripts/game-pin.mts games/<id>` fills in `files`. `npx tsx scripts/publish.mts <folder> --kind games` verifies every hash, signs the entry like an app, copies the files beside it and signs the index. The catalog bar is in the ADR: original open-source games, a permissive licence, a credit line, reviewed by a person, no emulators or ROMs.

## Writing a game for Utopia

Include `utopia-game.js` (a copy is in `games/demo/files/`, and `src/games/utopia-game.js` is the source). The game page is served from memory: `fetch`, images, audio, workers and stylesheets with relative paths work, and scripts are run in order before `DOMContentLoaded`. **Bundle ES modules into one file** (relative `import` between files is not rewritten), and don't use XMLHttpRequest for local files.

```js
await utopia.save({ level: 3 });          // one slot per game, 1 MB of JSON
const saved = await utopia.load();        // the slot, or null
await utopia.score(1200);                 // higher is better
await utopia.scores();                    // top 20: [{ name, value, at, me }]
const invite = await utopia.link();       // an invite to share these scores with a friend
await utopia.join(invite);                // join a friend's scores

const invite2 = await utopia.room.create();   // you host; send the invite to friends
await utopia.room.join(invite2);              // a friend joins (the host lets them in)
await utopia.room.set({ [me]: { x, y } });   // replaces the shared state (64 KB of JSON). Use one key per player so writes don't clash
const stop = utopia.room.subscribe((room) => { /* { state, people, host, waiting } or null */ });
await utopia.room.leave();
```

Every call returns a promise that rejects with a plain sentence ("That save is over 1 MB", "Too many messages: slow down", "Rooms and shared scores need a relay: set up Sync in Settings first"). Saves, scores and rooms live in hidden apps per game, so they sync, back up and show conflicts like everything else; a room is an ordinary shared space on your sync relay, end-to-end encrypted, and the host lets in up to 8 people. Messages are limited to about 30 a second.

## Playing together live

Rooms are slow on purpose (turn by turn, through the relay). For a screen with phones as controllers, a game hosts a **live** room (ADR 0032): the connections are made by Utopia beside the frame, device to device, so the game still has no network and the relay never sees a button press.

```js
const { code, link } = await utopia.live.host({
  layout: { title: "Steer", dpad: true, buttons: [{ id: "a", label: "Jump" }], tilt: true }, // what each controller shows
  max: 8,                                                    // players, at most 32 (default 16)
});
utopia.live.on("join",  ({ player }) => {});                 // { id, name, seat }: the person let them in
utopia.live.on("leave", ({ player, why }) => {});
utopia.live.on("input", ({ from, m }) => {                   // m is a game.live message: { k: "btn", id: "left", d: 1, ms }
  if (m.k === "btn") press(from.seat, m.id, m.d === 1);
});
await utopia.live.layout({ title: "Your move", pick: tiles }, playerId);  // change one player's controller (or everyone's)
await utopia.live.send({ hand: [3, 5] }, playerId);          // private JSON (8 KB) to a player; they read it as text on their screen
await utopia.live.players();                                 // [{ id, name, seat }]
await utopia.live.close();
```

- **Pairing.** A bar above the game shows a QR code and a code like `ABCD-EFGH-JKMN`. A phone scans it with Utopia's scanner or pastes the link or the code in the one box, asks for a name, and **you** let it in. The game cannot admit anyone.
- **Controllers** (`/play/<code>`): a d-pad (buttons `up`, `down`, `left`, `right`), up to six buttons, a tap zone (`tap` with x and y from 0 to 1), a pick area (`pick` of an id: tiles with positions are drawn as a map, which is how phones are hands in the Board engine), tilt (`DeviceOrientation`), motion (`DeviceMotion`) and heart rate (`hr`, Web Bluetooth where the browser has it: Chrome on Android, Mac and Windows; an iPhone browser has none and says so). iPhone asks permission for motion when the person taps "Turn on tilt".
- **Input outside the layout is dropped**, and each message is checked, size-capped (8 KB) and rate-limited. Every input carries `ms`, the sender's clock, so a game can measure latency.
- **Joining asks first.** For `live.join`, `room.join` and `join`, a bar above the game names the relay and asks "Join a game through …?". Nothing is sent before **Join**; after **No** the call fails with "Not joined". A relay in a live code is an address only: one with a path or a query is refused, unless it is your own relay.
- **As a player.** `utopia.live.join(codeOrLink)` makes the game a player in another screen's room; `utopia.live.input({ k: "btn", id: "a", d: 1 })` sends, and `on('layout' | 'tell' | 'players' | 'open' | 'end')` receives.
- **Where it works.** Both devices on the same Wi-Fi, the same machine, or the same Tailscale network. There is no hosted fallback: with no direct route both sides say "Couldn't connect directly". A person can add their own STUN server (the `utopia:livestun` setting); none is built in. It needs a relay for the introduction only (Sync in Settings), and WebRTC in the browser.
- **The message format** (`game.live`, contract (`docs/contracts/game.live.md`)) is the same one a later Apple Watch or Wear OS companion sends through the phone: `{ "v": 1, "k": "hr", "ms": 1765540800123, "bpm": 72, "src": "watch" }`. Those apps are a follow-up.

[Demo: `games/demo`](https://github.com/vaddisrinivas/utopia/tree/master/games/demo), a WebGL game under 200 lines that saves, posts a score and shares a room.

[Board](https://github.com/vaddisrinivas/utopia/tree/master/games/board) is an engine (ADR 0028) shipped the same way: `games/board/entry.json`, with its built single page in `games/board/files/` (`node games/board/build.mjs`, then `npx tsx scripts/game-pin.mts games/board`). Its `src/bridge.js` is the one file that talks to `utopia`, and it falls back to localStorage and BroadcastChannel when the page is opened on its own.

**Real-browser check:** `npx playwright test --project=games:chromium` (also `games:webkit`, `games:firefox`) plays both games against a build with the games catalog; the config starts the static server and the relay (the commands that build the catalog are at the top of `test/e2e/games.spec.ts`).
