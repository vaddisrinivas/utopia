// ADR 0069: sync protocol v1. Types only; L47 (net), L49 (text), L50 (blobs) implement.
import { z } from "zod";

export const PROTOCOL = { current: 1, min: 1 } as const;

/** First frame both ways. Pick the highest version both sides list; none shared -> say so in plain words. */
export const Hello = z.object({
  t: z.literal("hello"),
  versions: z.array(z.number().int().min(1)).min(1),
  features: z.array(z.string()).default([]),
  device: z.string(),
  workspace: z.string(),
});
export const Welcome = z.object({ t: z.literal("welcome"), version: z.number().int().min(1), features: z.array(z.string()).default([]) });
export type Hello = z.infer<typeof Hello>;
export type Welcome = z.infer<typeof Welcome>;

/** Envelope: unknown `t` or extra fields are ignored, never an error (forward compat). `v` = sender's protocol version. */
export const Envelope = z.object({ v: z.number().int(), t: z.string(), id: z.string(), ts: z.number(), body: z.unknown() }).passthrough();
export type Envelope = z.infer<typeof Envelope>;

/** Pure: the version both support, or undefined. */
export type Negotiate = (ours: readonly number[], theirs: readonly number[]) => number | undefined;

/** Deprecation policy: a version is supported for `minReleases` releases after its replacement ships, announced in `notice` first. */
export type Deprecation = { version: number; replacedBy: number; announced: string; dropAfterRelease: string; notice: string };
export const DEPRECATION_MIN_RELEASES = 2;

/** Routes (L47): race all, first good answer wins, others cancelled. */
export type RouteKind = "nearby" | "relay" | "nostr" | "cloud" | "runner";
export type Route = { kind: RouteKind; id: string; send(e: Envelope): Promise<void>; onMessage(fn: (e: Envelope) => void): () => void; rttMs?: number; close(): void };
export type Race = <T>(routes: Route[], attempt: (r: Route, signal: AbortSignal) => Promise<T>, opts?: { timeoutMs?: number }) => Promise<{ route: Route; value: T }>;

/** Live text (L49): Yjs updates, sealed with the workspace key. Cursors/comments ride awareness, never stored. */
export const TextUpdate = z.object({ t: z.literal("text"), doc: z.string(), update: z.string() /* base64 yjs update */, sv: z.string().optional() });
export const Awareness = z.object({ t: z.literal("aware"), doc: z.string(), user: z.string(), cursor: z.object({ anchor: z.number(), head: z.number() }).optional(), name: z.string().optional() });
export type TextUpdate = z.infer<typeof TextUpdate>;

/** Blobs (L50): id = sha256 of plaintext (hex); chunks sealed with a per-blob key under the workspace key; dedup by id; ranges by chunk. */
export const BlobRef = z.object({ id: z.string().regex(/^[0-9a-f]{64}$/), size: z.number().int().min(0), chunk: z.number().int().positive(), mime: z.string().optional() });
export type BlobRef = z.infer<typeof BlobRef>;
export interface BlobStore {
  put(bytes: Uint8Array | AsyncIterable<Uint8Array>): Promise<BlobRef>;
  has(id: string): Promise<boolean>;
  get(id: string, range?: [number, number]): Promise<Uint8Array>;
  missing(ids: string[]): Promise<string[]>;
}
