# ADR 0032: Play together live, device to device

- Status: Accepted (owner)
- Date: 2026-12-12

## Context

Rooms ([ADR 0026](0026-sealed-web-games.md)) carry small state through the relay, which devices poll every few seconds. That is right for a board game played turn by turn ([ADR 0028](0028-games-as-json-on-engines.md)) and far too slow for a controller: a button press has to reach the screen in tens of milliseconds. The owner wants a laptop as the screen and phones as controllers, with any number of players, and later a watch that sends its own input and heart rate.

Constraints that already hold:
- The relay is never trusted ([ADR 0020](0020-relay-never-trusted.md)) and there is no Utopia server ([ADR 0003](0003-local-first-no-server.md)).
- A game runs sealed with no network ([ADR 0026](0026-sealed-web-games.md)), so it cannot open a connection itself.
- Apps stay data-only ([ADR 0021](0021-apps-stay-data-only.md)).
- Browsers have no LAN discovery.

## Decision

- **Transport: WebRTC data channels, peer to peer, in a star.**
  - The host is the screen device. Each player opens one channel to the host. Players do not talk to each other.
  - One channel per player, ordered and reliable: a button-up is never lost, and a layout or roster never lands before an older one. The mailbox only introduces: if it goes away, connected players stay and the host makes the room again.
  - Everything is end-to-end encrypted by DTLS. The relay never sees input.
  - The browser's own `RTCPeerConnection` is used. No SDK and no media server.
- **The relay only introduces the devices.**
  - A small `/signal` mailbox: `POST` and `GET /signal/<room>/<box>`, kept in memory, never written to disk.
  - A room id is short-lived (15 minutes idle, 2 hours at most) and small: at most 16 boxes, 64 messages per box and 16 KB per message, and a cap on rooms. The usual per-IP rate limit applies.
  - A read is a long poll, so a device waits for news without hammering the relay.
- **Pairing: one code, shown as a QR and as a short code.**
  - The code is 12 characters from an unambiguous alphabet (60 bits), shown as `ABCD-EFGH-JKMN`. The QR holds `utopia-live:<relay>#<code>`.
  - A phone scans it with the existing scanner, or pastes the link or the code in the one box. A bare code uses the phone's own relay.
  - The relay never learns the code. The room id is a hash of it, and everything put in a mailbox (the offer, the answer, the ICE candidates, the player's name) is sealed with a key derived from it. A relay that swaps the connection details for its own cannot, because it cannot seal them.
  - The host approves every player, as with shares. A request shows the player's name and a short check id. Nothing connects until the host taps Let in.
  - Any number of players: the host sets a cap (16 by default, 32 at most) and a full room says so.
- **No third-party servers, no baked keys.**
  - STUN is off. Candidates are the devices' own addresses, so it works on one machine, on the same Wi-Fi, and over Tailscale wherever the browser offers its tailnet address.
  - A person may add their own STUN server, kept on the device. Nothing is baked in.
  - When there is no route within 15 seconds, both sides say so plainly: "Couldn't connect directly. Both devices need to be on the same Wi-Fi or the same Tailscale network." There is no relayed fallback, because that would put input on a server.
- **The shell does the networking, the game does not.**
  - The game keeps its sealed frame. `window.utopia.live` talks to the shell over the same bridge, so a game gets no network and no address.
  - The host screen shows the QR, the code, the player list and the approval prompt as shell UI beside the game. A game cannot draw over it, and cannot admit anyone.
  - The pairing runs where the frame runs (the page on the web, the DOM component on phones), so input goes from the data channel to the game with no extra hops.
- **The game side: `window.utopia.live`.**
  - `live.host({ layout, max })` starts a room and resolves to `{ code, link }`.
  - Events: `live.on('join' | 'leave' | 'input', fn)`. A controller's free message arrives as input of kind `say`.
  - `live.join(code)` and `live.input(m)` let a game be a player in another screen's room.
  - `live.send(data, to?)` sends private JSON to one player or all. `live.layout(layout)` changes what controllers show. `live.players()` lists them. `live.close()` ends the room.
  - The existing `room` API is unchanged. Rooms stay for turn-based play across accounts; live is for being in the same place.
- **The controller page: `/play/<code>`.**
  - It asks for a name, waits to be let in, and then becomes a controller. It is a DOM component, so the same page runs in a phone browser, in the Mac app and in the phone apps' web view.
  - The game asks for a layout, a list of parts it may combine: a d-pad, up to six buttons, a tap zone, a pick area, tilt and motion, and heart rate.
  - The pick area shows a list of choices, as dots on a map when they have positions. That is how phones act as hands in the Board engine.
  - Tilt and motion use `DeviceOrientation` and `DeviceMotion`. iPhone needs a permission prompt that only a tap can raise, so the page shows "Turn on tilt" and asks then. Motion is sent at 30 Hz at most.
- **Heart rate: Web Bluetooth where it exists.**
  - The Heart Rate service (`0x180D`, characteristic `0x2A37`) on Chrome for Android, Mac, Windows and ChromeOS.
  - Where the browser has no Bluetooth (every iPhone browser, Firefox, Safari), the button is replaced by one plain sentence saying why. It is never an error.
  - The strap is chosen by the person in the browser's own picker. The reading is sent as input; the game never sees a device id.
- **The wire format: one small JSON protocol, versioned as a contract.**
  - `game.live` 1.0.0 in `contracts/` defines every message, so a later Apple Watch or Wear OS companion can send through the phone using it.
  - A message is one JSON object under 8 KB with `v: 1` and a kind `k`:
    - From a controller: `btn`, `tap`, `pick`, `tilt`, `motion`, `hr`, `say` (free JSON) and `ping`.
    - From the host: `layout`, `players`, `tell` (private JSON), `bye` and `pong`.
  - Every input carries `ms`, the sender's clock in milliseconds, and may carry `src: "watch"` so a game can tell a watch from the phone. A watch is not paired separately: it sends through its phone's channel.
  - A newer protocol adds a type or field and bumps the minor; an older reader drops what it does not know.
  - The watch apps themselves are a follow-up lane.
- **Security.**
  - Room ids and codes are unguessable (60 bits), short-lived, and held by a relay that can read none of it.
  - The host approves every player. Names are shown as plain text, at most 24 characters, with control characters removed.
  - Every message from a peer is parsed against the schema, size-capped and rate-limited per peer (120 a second, a burst of 240). Twenty bad messages in a row drop the peer.
  - A bridge call from the game is checked the same way, so a hostile game can neither flood the controllers nor reach the network.
  - The host, not the controller, says what a controller may send: input outside the declared layout is dropped.
- **Where it works.**
  - Hosting and joining need WebRTC: browsers, the Mac app and the phone apps' web views. A device without it says so plainly.
  - Each game's manifest states what a device can't do, as in [ADR 0025](0025-capability-manifests.md).

## Why

- **Peer to peer is the way to get tens of milliseconds** without running a game server, and it keeps input off every server.
- **Sealing the introduction takes the relay off the trust list.** With a plain id, a relay could sit between host and player. With a 60-bit code it can't, and neither can a stranger.
- **Keeping the networking in the shell keeps the game sealed.** The game gets events and a send call, and nothing more.
- **One channel and one JSON message type** are enough for a gamepad, motion and a heart-rate strap, and a watch can speak the same thing.
- **The browser already has all of it** (WebRTC, DOM motion events, Web Bluetooth), so there is little to write.

## Alternatives considered

- **Input through the relay** (fast polling or WebSockets): the relay would see every press, and there is no always-on relay to hold a socket.
- **A hosted TURN or STUN server by default:** a third party for every game, and keys to bake in. Rejected; STUN is opt-in and TURN is not offered.
- **A library on top of WebRTC** (PeerJS, simple-peer): they cover what the browser already does in about a hundred lines, and PeerJS brings its own signalling server. Trystero and similar signal over public trackers and relays. All rejected.
- **A full mesh:** needless for a screen and its controllers, and it grows with the square of the players.
- **WebTransport or a LAN WebSocket server:** a browser can't listen, so there is no host.
- **Bonjour or NSD discovery:** useful in the native apps, impossible on the web. Left for later.
- **A code the relay can read:** simpler, but then the relay could join, or swap the connection details.

## Consequences

- A `/signal` route on the relay, and one small module (`packages/sync/live.ts`) with the code, the sealing, the protocol and the host and player sides. The browser's WebRTC is passed in, so tests run without one.
- The bridge gains `live.*` messages, the `window.utopia` shim gains `live`, and the sealed frame gains a host bar. Nothing else about a game changes.
- A new contract, `game.live`, with goldens. The shim is not itself a contract, but its guide is updated.
- The Board engine uses it first: the laptop shows the board and each phone plays a seat.
- Two things are left for later: the Apple Watch and Wear OS companion apps (a follow-up lane) and Bonjour/NSD discovery in the native apps.
- Over Tailscale it depends on the browser offering the tailnet address. Where it doesn't, the plain failure message is shown, and a person can add their own STUN server.
