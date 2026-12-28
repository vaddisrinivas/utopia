# ADR 0190: What waits for a removed app's lock goes with the removed copy

- Status: Accepted
- Date: 2026-12-27

## Context

A change made where an app's lock wasn't known yet waits in the sync store until the app is opened. If the app is removed first, it waits on, so that the app has it when it is put back. A new copy installed on the same id took it in: old entries appeared in a fresh app. Dropping it at the install would take it from the removed copy.

## Decision

- When a new copy is installed while a removed one is still in Recently removed, what waits moves into that entry, in a new optional field `waits`: the rows as the sync store's file keeps them, sealed under the app's key. In the store they are marked as settled. They join what the entry holds already.
- This happens before the new copy's file is written: with no room for it, nothing is installed.
- The person is told in one line, in the Inbox.
- Putting the removed app back writes them into the store again, and they are put together at the next unlock as before.
- While an app is removed, what waits for its lock is sealed in the store's file under a key of its ring. Until now it became readable there.

## Why

The entry in Recently removed is the only place that belongs to the removed copy and not to the new one.

## Alternatives considered

- Drop it at the install: loses an edit without a word.
- A mark on the waiting row that names the copy it is for: changes what syncs.

## Consequences

- Recently removed is kept on this device only. A copy put back on another device, after a new one was installed here, lacks what waited.
- An app edited here, then removed and installed anew before this device has synced: the edit stays in this device's Recently removed, and the others never hear of it unless that copy is put back. The line in the Inbox says so at that moment.
- 2.8.8 and 2.8.9 ignore the field: put back there, the app lacks what waited; its own data is complete.
