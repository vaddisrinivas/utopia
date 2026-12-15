// Moving big things without holding them: chunked, resumable, cancellable, and honest about what was done when it stops.
import { netFetch } from "./fetch";
const fetch = netFetch("transfer");
export type Source = { size: number; read(from: number, to: number): Promise<Uint8Array> };
export type Sink = { have(): Promise<number>; write(chunk: Uint8Array): Promise<void> };
/** The result every long action reports (U066/U050): `done` bytes are really written, so a cancelled or failed run says what it left. */
export type Outcome = { status: "ok" | "partial" | "cancelled"; done: number; total: number; error?: string };

/**
 * Copy `source` to `sink` in `chunk`-byte pieces, from wherever the sink already is (resumable after a drop or a restart), never holding more than one piece.
 * `signal` cancels between pieces; progress is reported after each.
 */
export async function copy(source: Source, sink: Sink, o: { chunk?: number; signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}): Promise<Outcome> {
  const chunk = o.chunk ?? 1 << 20, total = source.size;
  let done = Math.min(await sink.have(), total);
  try {
    while (done < total) {
      if (o.signal?.aborted) return { status: "cancelled", done, total };
      const to = Math.min(done + chunk, total), part = await source.read(done, to);
      if (part.length !== to - done) throw new Error(`short read at ${done}`);
      await sink.write(part);
      done = to;
      o.onProgress?.(done, total);
    }
    return { status: "ok", done, total };
  } catch (e) {
    return { status: "partial", done, total, error: (e as Error).message };
  }
}

/** A source over an HTTP(S) resource that honours Range requests (resumable); `size` comes from the caller's HEAD. */
export const httpSource = (url: string, size: number, get: typeof fetch = fetch): Source => ({
  size,
  async read(from, to) {
    const r = await get(url, { headers: { Range: `bytes=${from}-${to - 1}` } });
    if (r.status !== 206) throw new Error(r.status === 200 ? "server ignores Range: cannot resume" : `HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  },
});

/** Cancel with a summary: abort now, and the summary says how much finished. */
export const canceller = () => { const c = new AbortController(); return { signal: c.signal, cancel: () => c.abort() }; };
