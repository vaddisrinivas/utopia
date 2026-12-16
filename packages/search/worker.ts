// ADR 0066: run the index off the main thread where a Worker exists. `serve` runs inside the worker; `remote` is the same `Search` on the main side.
// Both sides only need a message port (Worker, MessagePort, or a test double), so the worker file is just `serve(self, new ShardedSearch(...))`.
import type { Search } from "../../spec/v3/storage";
export type Port = { postMessage(m: unknown): void; onmessage: ((e: { data: any }) => void) | null };
type Call = { id: number; m: string; a: unknown[] };

export function serve(port: Port, s: Search & { flush?: () => Promise<number> }) {
  port.onmessage = async (e) => {
    const { id, m, a } = e.data as Call;
    try { port.postMessage({ id, r: m === "flush" ? await s.flush?.() : await (s as any)[m](...a) }); } catch (x) { port.postMessage({ id, e: String(x) }); }
  };
}

export function remote(port: Port): Search & { flush(): Promise<number> } {
  let n = 0; const wait = new Map<number, [(v: any) => void, (e: Error) => void]>();
  port.onmessage = (e) => { const { id, r, e: err } = e.data; const w = wait.get(id); wait.delete(id); if (w) err ? w[1](new Error(err)) : w[0](r); };
  const call = (m: string, ...a: unknown[]) => new Promise<any>((res, rej) => { const id = ++n; wait.set(id, [res, rej]); port.postMessage({ id, m, a }); });
  return { index: (c, d, f) => call("index", c, d, f), remove: (c, i) => call("remove", c, i), query: (q, o) => call("query", q, o), flush: () => call("flush") };
}
