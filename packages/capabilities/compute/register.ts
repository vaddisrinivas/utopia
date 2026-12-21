// Offers the compute capabilities through the one engine (ADR 0065): compute.map (worker or inline) and compute.gpu. No permission: they touch no data, only the numbers passed in.
import { z } from "zod";
import { gpuMap, OPS, type Gpu } from "./gpu";
import { pool, type Job, type Pool, type Spawn } from "./pool";

const JOBS: Record<string, Job> = { sum: (v) => (v as number[]).reduce((a, b) => a + b, 0), sort: (v) => [...(v as number[])].sort((a, b) => a - b) };
/** `offer` is runtime/capabilities.ts `offer`, passed in so this package stays below runtime (ADR 0097). */
export function registerCompute(offer: <A extends z.ZodType>(c: { id: string; perm: null; args: A; run: (args: z.infer<A>) => unknown }) => void, o: { spawn?: Spawn; gpu?: Gpu } = {}): Pool {
  const p = pool(JOBS, o.spawn ?? (() => undefined));
  offer({ id: "compute.run", perm: null, args: z.object({ job: z.enum(Object.keys(JOBS) as [string, ...string[]]), input: z.array(z.number()).max(5_000_000) }), run: (a) => p.run(a.job, a.input) });
  offer({ id: "compute.gpu", perm: null, args: z.object({ op: z.enum(Object.keys(OPS) as [string, ...string[]]), data: z.array(z.number()).max(5_000_000) }), run: async (a) => { const r = await gpuMap(a.op as keyof typeof OPS, Float32Array.from(a.data), o.gpu); return { on: r.on, out: Array.from(r.out) }; } });
  return p;
}
