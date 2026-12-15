# Publishing a list's data (read-only, by consent)

Utopia can put one list's data behind a public link, read-only. The link serves up to four shapes of the same data:

- a **web page** (HTML) — a plain, no-index page listing the items;
- an **RSS feed** — one `<item>` per row;
- an **ICS calendar feed** — one `VEVENT` per row, offered **only** for lists whose shared type (`packages/blocks/types.ts`) is `event`;
- a **JSON** link — the rows as data.

Each format is turned on or off on its own. The data flows one way, outward: anyone with the link can read it, nobody can write back to your app through it, and there is no account, no sign-in, nothing collected. The UI (Your data → Publish a list, `src/app/publish.tsx`) says this plainly on the screen and on the page itself.

## Where it lives

It reuses the existing encrypted relay (`scripts/relay.mts`) — the same relay you set for sync (Settings → Storage). Nothing new to run.

- **`packages/sync/feed.ts`** — pure renderers. `Published` is the payload the device pushes: `{ title, type, updated, fields, items, formats }`. `toHtml` / `toRss` / `toIcs` / `toJson` turn it into each format; `served(pub, fmt)` says whether a format is on (and refuses ICS unless `type === "event"`). No React Native imports, so the relay can import it.
- **`packages/sync/publish.ts`** — device side. Each published list gets a **random public id** (32 hex, the relay's id shape) and a **write key** kept only on this device (localStorage, `utopia:publish:<app>/<key>`). `setFormat` toggles a format and pushes; `push` re-pushes current rows; `revoke` takes the whole link down and forgets the id and key.
- **`scripts/relay.mts`** — the `/p/<id>` routes (below).

## Relay routes

```
GET    /p/<id>            → the web page        (if the page format is on)
GET    /p/<id>.rss        → the RSS feed        (if on)
GET    /p/<id>.ics        → the ICS calendar    (if on AND the list's type is "event")
GET    /p/<id>.json       → the JSON            (if on)
PUT    /p/<id>            → create or replace. Body { lock, pub }. lock = sha256(write key) (hookbox.ts lockOf).
                            First PUT claims the id with that lock; a later PUT must send the same lock, else 409.
DELETE /p/<id>            → revoke. Header x-pub-key = the write key; the relay checks lockOf(key) == lock.
```

GET is public and unauthenticated — that is the point of a shareable link. It serves only a format the owner turned on; everything else is `404`. The relay stores the pushed `Published` payload as-is under `relay-data/pub/<id>.json`; it never reads into an app and nothing flows back to the device. `RELAY_PUB=off` turns publishing off on a relay (GET/PUT/DELETE all `403`).

## Revocation

- Turning the **last** format off, or calling **revoke**, deletes the stored file: every GET then `404`s at once.
- The public id and write key are forgotten on this device. The id is random and large, so it can't be guessed back.
- Only the holder of the write key can replace or revoke a link; a stranger who has the public id but not the key gets `403` on DELETE.

## Notes / limits

- Published data is **plaintext** on the relay (unlike sync, which is end-to-end encrypted) — because the whole purpose is a link anyone can open. A **locked** app's data is never published while locked (it's sealed to the device); publish it after unlocking.
- Fields are rendered generically from the list's shape (`shapeOf`): a text field becomes the title, a `longtext` the body, a `date` the time. ICS maps `start`/`end`/`location`/`notes` of the `event` type.
- Pushing is manual today (toggle a format, or call `push` after edits). A future change could re-push on every save for a published list, the way sync does.

## Tests

`test/publish.test.ts` runs the relay in-process on a random port and drives it through `publish.ts`: each format served and the untouched ones `404`; valid RSS/ICS/JSON and an HTML page; ICS refused for a task list even if its flag is forced on; revoke (and last-format-off) stops serving; a wrong write key can't revoke; re-publishing new data serves the fresh rows.
