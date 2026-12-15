# ADR 0045: Transport by need: the app declares, the shell picks

- Status: Accepted (owner delegated, 2026-12-14)
- Date: 2026-12-14

## Context

Apps should not know WebRTC, relays or Bluetooth. Today a shared list uses relay polling, a board room polls a mailbox, live play uses WebRTC with a relay `/signal` mailbox ([ADR 0032](0032-play-together-live.md)), and `utopia-nearby` has its own path. The roadmap suggests replacing the mailbox with Trystero over Nostr.

## Decision

An app (or a session) declares one need; the shell picks the carrier:

| need | meaning | carrier |
|---|---|---|
| `eventual` | merge whenever; seconds to hours | CRDT sync over the relay (sealed) |
| `turn` | ordered events, a few seconds | event-log rows through the relay mailbox (sealed) |
| `realtime` | tens of milliseconds | WebRTC data channels in a star |
| `nearby` | no internet | `utopia-nearby` (BLE / Wi-Fi) |

- A need is never silently downgraded across a trust line: `realtime` never falls back to the relay (as 0032), it says why. `nearby` may be offered as an extra for any need.
- **One `Transport` interface** (`open(session)`, `send`, `on`, `close`); signalling is one slot in it.
- **Trystero vs the relay mailbox, honestly:**
  - Trystero (Nostr strategy): less code (a maintained library replaces our `/signal`), no relay needed for introductions, strategies swap (Nostr, MQTT, BitTorrent). Against: public Nostr relays see room hashes, timing and IPs and can drop or rate-limit; it adds third-party servers that 0032 and the admin `relays` policy forbid by default; our STUN-off choice means it works only where it already works; a second dependency on someone else's uptime; we would pin and audit it.
  - The relay mailbox: ours (the person's own relay, ADR 0003), in memory, allow-listed by policy, about 100 lines, known behaviour. Against: needs a relay and we maintain it.
  - **Decision:** keep the mailbox as the default signalling implementation. Trystero is a second implementation of the same slot, off until the person pastes their own Nostr relay list (no baked relays), and only after a spike proves a sealed handshake over it. If the spike passes and it is smaller, it replaces the mailbox in phase 3; if not, it is dropped. No third way.
- The shell prefers the nearest working carrier of the declared need: same device group → nearby → LAN WebRTC → relay.

## Why

Apps stay simple and the privacy rules live in one place.

## Standard and library considered

WebRTC data channels, WebSocket, MQTT, Trystero, libp2p, PartyKit, Yjs providers (y-webrtc, y-websocket), Nostr (NIP-44 sealed events).

## Why no better way

libp2p is large and gives no introductions on the web. PartyKit and hosted WebSockets need servers we do not run. y-webrtc is the Yjs form of the same mailbox idea and binds us to Yjs (we use TinyBase). So: standards-based WebRTC, one small signalling slot, a library only where it earns its place.

## Alternatives considered

- Apps choose the carrier: leaks protocol into every app.
- Trystero now: breaks the "relay is the only server" promise before a spike.

## Consequences

`targets.transport` (optional, ignored today). `live.ts` and `shared.ts` become implementations of `Transport` later. The mailbox limits of 0032 stay.
