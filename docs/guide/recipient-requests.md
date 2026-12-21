---
title: Recipient requests
summary: A person an app is shared with can ask for a change instead of editing the record.
---

# Recipient requests

A person an app is shared with can ask for a change instead of editing the record.

- `requests.ask`: makes an `open` request holding only the fields that differ, plus the record as the asker saw it (`base`). `null` asks to delete a field.
- `requests.review` (`accept: true|false`): the creator accepts or declines. Accept applies the change to the current record.
- Nothing is lost: if a field was edited after the asker looked (and is not already the asked value), the record is left untouched, the request becomes `conflict` and `clashes` lists the fields, so the creator decides.
- Declined and conflicting requests keep what was asked.

Types: `packages/sync/requests.ts`. Storing and listing requests is not wired yet (the caller keeps the request object).

## Where requests land (wired)
- Screen is the system app (mount `/$sys/requests`, no route file) `requests`, `apps/system/requests.utopia.json`) lists the creator's open requests with Accept and Decline; decided ones stay under "Decided recently", nothing is deleted.
- Stored on the device by `makeRequests` (`packages/sync/requests.ts`, key `utopia:requests`), once per request id.
- Accept applies the change to the row in the app's data unless the row moved since the ask: then the request stays open as `conflict` and the screen says so.
- Delivery (WR6): `sys.requests.ask` posts the request to the creator's inbox on the share's own relay (`sendRequest`, `packages/runtime/session/shared.ts`, same sealed inbox as join asks; no new server). The creator's next sync round returns it in `Slice.requests` and `syncShared` lists it once by id. The Inbox lists open requests with Accept and Decline.

Requests people made on what you shared are reached from the Inbox ("Requests" button) or Settings > Privacy > Requests (`/settings/requests`).
