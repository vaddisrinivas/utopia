// The Nostr transport as a port (ADR 0097): runtime sits below packages/sync, so it reaches Nostr through here; device.ts registers the real one when it loads.
import type { Io } from "./sync";

/** "nostr", or "nostr:wss://a,wss://b" for your own relays. */
export const isNostr = (relay: string) => relay === "nostr" || relay.startsWith("nostr:");

type Make = (relay: string, s: { id: string; key: Uint8Array }) => Io;
let make: Make | undefined;
export const setNostrIo = (m: Make): void => { make = m; };
const unwired = Promise.reject(new Error("Nostr used before packages/device/device.ts loaded: import it first")); // error-ok: a wiring mistake, never a user path
unwired.catch(() => undefined);
export const nostrIo: Make = (relay, s) => make?.(relay, s) ?? { get: () => unwired, put: () => unwired };
