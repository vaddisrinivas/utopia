# ADR 0151: A row belongs to a thing by id, with its name beside it

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-23
- Related: ADR 0134

## Context
Thirteen apps tied entries, sessions, spending and the like to a client, book, person or account by its name. Two with one name shared their rows, and renaming one lost its rows.

## Decision
A row keeps the name (`client`) and gains the id (`clientId`). `packages/runtime/links.ts` has the three functions an app needs: `linkId` (the id to write), `linked` (the rows of one thing: by id, else by name) and `link` (ids for a whole list, or a new name for one thing's rows). A name is a key only where no two can share it, and then the app refuses a second one with a message.

## Why
The name stays readable for a person, a CSV, another app that reads the list, and an older Utopia. The id decides.

## Alternatives considered
- The id in the name's field: an older version and the apps that read the list would show an id.
- Guessing whose a row is when two things share a name: a wrong guess moves someone's money without a word.
- Refusing two with one name everywhere: two clients called Sam are real.

## Consequences
- Each app's data version goes up by one. Its migration writes an id only where one thing has the name; every other row stays as it was and shows under each thing with that name, as before.
- A row written by an older version after that has no id: it is found by name.
- Lists other apps share (`book-notes`, `family-chores`) are still matched by name across apps.
