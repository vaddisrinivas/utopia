# ADR 0026: Real games run sealed, with a narrow bridge

- Status: Accepted (owner)
- Date: 2026-12-12

## Context

The games built from data-only rules ([ADR 0023](0023-3d-ar-vr-games.md)) were not good enough, and were removed. The owner wants real 2D, 3D, AR and VR games, the kind built on three.js, Phaser, PixiJS or Babylon.js, chosen from a catalog, and lets people add their own with a JSON entry. Games should be able to share things: scores, saves and rooms with friends. Such games are JavaScript, and [ADR 0021](0021-apps-stay-data-only.md) keeps code out of apps. That rule stays for apps. Games are a separate kind.

## Decision

- **A game is an entry, not an app.** A JSON entry names the game, its source and licence, a credit line, its pinned files, and what it needs:
  - Source and licence: the repository, the exact commit, and an SPDX licence that must be on the permissive list (MIT, BSD, Apache-2.0, ISC, Zlib, CC0, CC-BY).
  - Files: the entry HTML, and every file with its SHA-256.
  - Needs: its network hosts (none by default), its inputs, `targets` as in ADR 0025, and whether it uses XR or motion.
- **Files are pinned and mirrored.**
  - Catalog games are copied, unchanged, onto the `games` branch, which is signed as in [ADR 0024](0024-games-on-their-own-branch.md). They run offline and cannot change underneath anyone.
  - A game a person adds is fetched once at its pinned commit and checked against the hashes. A file that doesn't match is refused.
- **Sealed runtime.**
  - On the web, a game runs in an `<iframe sandbox="allow-scripts">` with no same-origin, from a blob.
  - On phones and the Mac it runs in a WebView. Like tool packs, it uses a DOM component.
  - A Content-Security-Policy limits `connect-src` to the declared hosts, and to nothing when there are none.
  - It has no access to apps, data, connectors, keys, files, the camera or the microphone. XR, motion and fullscreen are granted only when declared, through the permission screen.
- **The bridge is the only way out.** It runs over `postMessage`. Every message is checked against a schema and rate-limited. It offers:
  - `save` and `load`: the game's own slot, at most 1 MB.
  - `score`: submit a score, and read the best scores among the people this game is shared with.
  - `room`: join a room, then share small JSON state through it. A room is an ordinary shared space ([sync](../design/everywhere.md)) over the same relay, end-to-end encrypted, with roles and a size cap.

  Saves, scores and rooms live in a hidden system app per game, so sync, backup and conflict handling ([ADR 0022](0022-no-data-loss.md)) apply unchanged.
- **Catalog bar.**
  - Only original open-source games with a permissive licence, credited in the game and on its page.
  - Each one is reviewed by a person before it is listed.
  - No emulators, no ROMs, and no games that reuse another game's name or art.
- **A game a person adds** shows "Not reviewed" and the same permission screen.

## Why

- Real games are far better than anything data-only rules can produce, and libraries like three.js and Phaser already run everywhere a browser engine runs.
- A sandbox with a narrow, typed bridge keeps games away from your data: a hostile game can only waste its own 1 MB.
- Mirroring at a pinned commit removes supply-chain drift and works offline.

## Alternatives considered

- **Games with full access, like apps:** most power, but any game could read your data. Rejected.
- **No network at all:** safest, but many games load assets from a CDN. Declared hosts are allowed instead.
- **Keep building games from data-only rules:** not good enough to ship.

## Consequences

- A new runtime with its bridge, a JSON entry contract, mirroring in `scripts/publish.mts --kind games`, and a Games screen in Discover.
- Scene3D, Plot3D and Thumb3D stay for now. Whether to keep them is decided after the 3D bug review.
- Games are code, so the bridge and the sandbox are security-critical. They get their own tests and a place in the threat model.
