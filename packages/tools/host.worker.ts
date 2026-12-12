// The web's tool engine: runs a family's signed script in a Worker so a tool that hangs can be terminated (host.tsx).
// The page has already checked the script against the signed index (toolload.ts checkFamily); the Worker loads that same URL. Files are read and written through the page.
import type { Loaded } from "../../src/utopia/toolload";

declare function importScripts(...urls: string[]): void;
let seq = 0;
const asks = new Map<number, { ok(v: never): void; no(e: Error): void }>(), have = new Set<string>();
const ask = <T>(m: Record<string, unknown>) => new Promise<T>((ok, no) => { const rid = ++seq; asks.set(rid, { ok, no } as never); postMessage({ ...m, rid }); });

onmessage = async ({ data }: MessageEvent) => {
  if (data.rid) { const a = asks.get(data.rid); asks.delete(data.rid); return void (data.error !== undefined ? a?.no(new Error(data.error)) : a?.ok(data.value as never)); } // the page's answer to a read or write
  const { id, tool, form, fam, url } = data as { id: number; tool: string; form: Record<string, unknown>; fam: string; url: string };
  try {
    if (!have.has(url)) importScripts(url), have.add(url);
    const family = (globalThis as { __utopiaTools?: Record<string, Loaded> }).__utopiaTools?.[fam];
    if (!family) throw new Error(`The ${fam} tools didn't start`);
    postMessage({ id, shown: await family.run(tool, form, { read: (uri) => ask({ read: uri }), write: (f) => ask({ write: f }) }) });
  } catch (e) {
    postMessage({ id, error: (e as Error)?.message ?? String(e), boot: !have.has(url) });
  }
};
