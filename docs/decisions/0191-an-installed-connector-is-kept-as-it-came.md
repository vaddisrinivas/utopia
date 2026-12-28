# ADR 0191: an installed connector is kept as it came, and its key stays with its address

- Status: Accepted (the owner delegated the decision on 27 December 2026)
- Date: 2026-12-27
- Related: ADR 0068 (one package format)

## Context

A connector added from a signed package lived in memory: after a restart it was gone, but the key you had given it stayed. Any other signed package could then take the same id, or take it at once from one in use, with its own address. The next call sent the key there.

## Decision

`utopia:connectors` keeps each installed package by connector id: its manifest and files as they came (`{ m, files }`, `dev` for an unsigned local one). At every start each is checked again like a new one; one that fails stays stored and out of use.

An id belongs to the publisher who has it. For an entry marked `dev` that is only the name its file gives: nothing is signed, so another local package that gives the same name can take the id. A package of another publisher is refused, as is an id that starts with `mcp-` or is a server you added. When the same publisher moves a connector to another address, or a key lies here from before this record, the key is bound (`to`, as for an app's own connector) so that it isn't sent until you connect again.

## Why

Keeping the signed text, not the definition taken from it, means that a changed store can't point a key elsewhere. The binding and its message exist already.

## Alternatives considered

- Binding every key when it is given: the screen that does it belongs to other work under way, and an id could still be taken over.
- Asking the person about a second publisher: the id is a name, and nobody can compare two keys.

## Consequences

An older Utopia doesn't read `utopia:connectors` and behaves as before; nothing else changed its form. The key is on this device only: not in sync, not in a backup. Somebody who adds a package again after the update connects once more: Settings says "Reconnect", and the apps you had switched off stay off. No screen removes an installed connector yet; `removeConnector` does it.
