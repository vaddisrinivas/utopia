# Third-party app sources: trust policy

Back to the [maintainer guide](index.md). How publishers are pinned today: [publisher keys](../guide/publisher-keys.md), [threat model](../THREAT-MODEL.md#who-from-and-what-answers-it).

**Status: policy draft, owner decides. The add-a-source UI is not built.**

## What a source is

A source is a list of apps. It cannot grant permissions. Each app it offers goes through the same check, consent and publisher-pinning as any file.

## Policy

1. A source is added by the user, never suggested by the app or by a source.
2. Before adding, the app shows the source's address and its key fingerprint, and says that the source can offer apps but cannot grant them any permission.
3. A source with no signature shows an "unsigned" warning on every app it offers.
4. An app from a new source that asks for permissions shows the consent screen as usual. Nothing installs on its own.
5. A source's key change is refused the same way an app's publisher change is.

## Tests this needs

- A source cannot grant a permission (test on `library.refresh`).
- Fingerprint is shown and an unsigned app is labelled.

Both are open items in the audit (H067).
