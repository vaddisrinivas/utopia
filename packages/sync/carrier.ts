// Transport by need (docs/decisions/0045-transport-by-need.md): an app or session declares what it needs, the shell picks the carrier.
// Callers ask carrier() and never name a protocol. Pure; what is available here is passed in. The wire (invite `transport`, session doc) is unchanged.
import type { Transport as Need } from "../../packages/spec/src/format";
import type { SessionDoc } from "./session";

export type { Need };
export type Carrier = "sync" | "mailbox" | "webrtc" | "nearby";
/** What this device can reach right now. */
export type Reach = { relay?: boolean; rtc?: boolean; nearby?: boolean };
/** `carrier` is absent when nothing honest can carry the need; `why` then says so in plain words. `via` is set when a fallback was used. `extra`: nearby could also carry it. */
export type Pick = { need: Need; carrier?: Carrier; why?: string; via?: Need; extra?: boolean };

/** What a kind of session needs when nothing is declared. A play session is turn-based unless its app says `realtime`. */
const BY_KIND: Record<SessionDoc["kind"], Need> = { list: "eventual", room: "turn", quest: "turn", play: "turn", handoff: "eventual", cast: "eventual" };
/** The declared need (`utopia.targets.transport`), else the default for the kind. */
export const needOf = (kind: SessionDoc["kind"], declared?: Need): Need => declared ?? BY_KIND[kind];

const BY_NEED: Record<Need, Carrier> = { eventual: "sync", turn: "mailbox", realtime: "webrtc", nearby: "nearby" };
const NO_RELAY = "This needs a relay: set up Sync in Settings first";
const NO_RTC = "This device can't play live: it has no WebRTC";
export const NO_NEARBY = "Nothing nearby to connect to";

/** The carrier for a need: the nearest one that works. Realtime never falls back to the relay (ADR 0032); nearby falls back to the relay mailbox, with a note. */
export function carrier(need: Need, r: Reach): Pick {
  const got = (n: Need, via?: Need, why?: string): Pick => ({ need, carrier: BY_NEED[n], ...(via && { via }), ...(why && { why }), ...(r.nearby && n !== "nearby" && { extra: true }) });
  if (need === "nearby") return r.nearby ? got("nearby") : r.relay ? got("turn", "turn", `${NO_NEARBY}; using your relay instead`) : { need, why: `${NO_NEARBY}, and no relay is set up` };
  if (need === "realtime") return !r.rtc ? { need, why: NO_RTC } : !r.relay ? { need, why: NO_RELAY } : got("realtime");
  return r.relay ? got(need) : { need, why: NO_RELAY };
}
