// Call signalling (K11): the messages two peers trade over the relay to set up a WebRTC link. The relay only carries opaque, end-to-end encrypted frames (ADR 0003), so this is the plaintext inside.
import { z } from "zod";
import { tryParse } from "@utopia/util/json";

/** A call is a full mesh: at most this many people (each holds MAX_PEERS - 1 links). */
export const MAX_PEERS = 4;

const base = { v: z.literal(1), room: z.string().min(1).max(64), from: z.string().min(1).max(64), to: z.string().min(1).max(64) };
export const SignalMsg = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("offer"), sdp: z.string() }),
  z.object({ ...base, kind: z.literal("answer"), sdp: z.string() }),
  z.object({ ...base, kind: z.literal("ice"), candidate: z.unknown() }),
  z.object({ ...base, kind: z.literal("bye") }),
]);
export type SignalMsg = z.infer<typeof SignalMsg>;

/** Parse an incoming frame; null when it is not a v1 signal. */
export const parseSignal = (raw: unknown): SignalMsg | null => {
  const r = SignalMsg.safeParse(typeof raw === "string" ? (() => { return tryParse(raw, null); })() : raw);
  return r.success ? r.data : null;
};
