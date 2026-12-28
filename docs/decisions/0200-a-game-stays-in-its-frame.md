# ADR 0200: a game stays in its frame

- Status: Accepted 2026-12-27
- Date: 2026-12-27
- Related: ADR 0026 (sealed games), ADR 0107 (embedded pages)

## Context
A game's own policy stops requests, not moves: a page may always send its own frame to another address. What a frame may load is decided by the page around it, and Utopia's policy allows any https page, because apps embed them. So a game a person added could go to an outside page with its save in the address, and that page was then answered as if it were the game.

## Decision
- On the web the empty page of this site (`public/game-frame.html`) no longer becomes the game. It holds the game in a frame of its own, under `frame-src 'none'`, and passes messages between Utopia and the game unchanged.
- On phones the page around the game gives itself `frame-src blob:`. The game is a blob there, so nothing else can load.

## Why
The browser refuses the move before any request is made, for every way of moving: script, link, and refresh tag. The game's page, the messages and the `allow` list stay the same, so no game changes.

## Alternatives considered
1. Stop answering after a second load: the save is already in the address by then.
2. Tighten Utopia's own `frame-src`: embeds in apps need it.

## Consequences
- Each message on the web takes one step more, inside the browser.
- A test that looks into a running game on the web looks one frame deeper.
- No stored or exchanged format changes.
