// What a mailbox can answer when it can't be read. On its own, so that a transport (nostr.ts) doesn't bring the whole of sync with it.
/** A read that failed (a 429, a 5xx, no network): worth another try later. It says nothing about what the space holds, so it is never taken for an empty one. */
export class Retryable extends Error {}
/** Relays answered, but what stands at revision `rev` can't be put together. `stuck`: it has stayed so over a few spaced tries (nostr.ts). */
export class Unreadable extends Retryable {
  constructor(message: string, readonly rev: number, readonly stuck: boolean) { super(message); }
}
