// Spike (docs/spikes/dom-tools.md): runs every tool's own tests in whatever engine loads this (Hermes, a WebView, Node)
// and fingerprints each output, so two engines can be compared tool by tool.
import { withWebp } from "./image-webp";
import { isBytes, type Bytes, type Out, type Tool } from "./kit";

/** FNV-1a over a string: tiny, identical in every engine. */
const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return h.toString(36); };
const bytesKey = (d: Uint8Array) => { let h = 0x811c9dc5; for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 0x01000193) >>> 0; return `${d.length}:${h.toString(36)}`; };
export const fingerprint = (o: Out): string =>
  fnv(isBytes(o) ? `B${o.name}|${o.mime}|${bytesKey(o.data)}` : Array.isArray(o) && o.every(isBytes) && o.length ? (o as Bytes[]).map((b) => `B${b.name}|${b.mime}|${bytesKey(b.data)}`).join() : JSON.stringify(o, (_, v) => (v instanceof Uint8Array ? bytesKey(v) : v)) ?? String(o));

export type SelfTest = { tools: number; cases: number; pass: number; fail: string[]; ms: number; hash: Record<string, string> };

export async function selfTest(tools: Iterable<Tool>, budgetMs = 120e3): Promise<SelfTest> {
  const t0 = Date.now(), hash: Record<string, string> = {}, fail: string[] = [];
  let n = 0, cases = 0, pass = 0;
  for (const t of tools) {
    n++;
    for (let i = 0; i < t.tests.length; i++) {
      if (Date.now() - t0 > budgetMs) { fail.push("(budget)"); return { tools: n, cases, pass, fail, ms: Date.now() - t0, hash }; }
      const input = await t.tests[i][0], want = typeof t.tests[i][1] === "function" ? t.tests[i][1] : await t.tests[i][1];
      cases++;
      try {
        const out = await withWebp(() => t.run(structuredCloneSafe(input)));
        hash[`${t.id}#${i}`] = fingerprint(out);
        const ok = typeof want === "function" ? await want(out) : same(out, want as Out);
        if (ok) pass++; else fail.push(`${t.id}#${i}`);
      } catch (e) {
        hash[`${t.id}#${i}`] = `E:${fnv(String((e as Error)?.message))}`;
        fail.push(`${t.id}#${i}`);
      }
    }
    if (n % 25 === 0) await new Promise((ok) => setTimeout(ok)); // let the UI breathe
  }
  return { tools: n, cases, pass, fail, ms: Date.now() - t0, hash };
}
// As test/toolHarness.ts: a run must not see another run's mutations; equal bytes, equal JSON, or equal trimmed text.
const structuredCloneSafe = <T,>(v: T): T => (typeof structuredClone === "function" ? structuredClone(v) : v);
const eqBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const same = (got: Out, want: Out) => (isBytes(want) ? isBytes(got) && eqBytes(got.data, want.data) : JSON.stringify(got) === JSON.stringify(want) || (typeof want === "string" && typeof got === "string" && got.trim() === want.trim()));
