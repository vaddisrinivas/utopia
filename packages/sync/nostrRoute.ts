// The cheap half of Nostr sync: the relay-name test and an Io that fetches nostr.ts (nostr-tools, secp256k1) on its first call, so the entry JS does not carry them.
import type { Io } from "@utopia/runtime/session/sync";

export { isNostr } from "@utopia/runtime/session/nostrPort";

export function nostrIo(relay: string, s: { id: string; key: Uint8Array }): Io {
  let io: Promise<Io> | undefined;
  const real = () => (io ??= import("./nostr").then((m) => m.nostrIo(relay, s)));
  return { forgets: true, get: async () => (await real()).get(), put: async (rev, blob) => (await real()).put(rev, blob) };
}
