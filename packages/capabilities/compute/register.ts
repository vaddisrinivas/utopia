// Offers the compute capabilities through the one engine (ADR 0065): compute.run and compute.gpu. No permission: they touch no data, only the numbers passed in.
// Both run on the CPU, here: no build ever passed in a worker or a GPU, so compute.gpu always answers `on: "cpu"`.
import { z } from "zod";

/** The named functions allowed to run (nothing else is callable: no code from outside runs on the device). */
const JOBS = { sum: (v: number[]) => v.reduce((a, b) => a + b, 0), sort: (v: number[]) => [...v].sort((a, b) => a - b) };
const OPS = { double: (x: number) => x * 2, square: (x: number) => x * x, negate: (x: number) => -x, abs: Math.abs, sqrt: Math.sqrt };
const names = <T extends object>(o: T) => z.enum(Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]), numbers = z.array(z.number()).max(5_000_000);
/** `offer` is runtime/capabilities.ts `offer`, passed in so this package stays below runtime (ADR 0097). */
export function registerCompute(offer: <A extends z.ZodType>(c: { id: string; perm: null; args: A; run: (args: z.infer<A>) => unknown }) => void): void {
  offer({ id: "compute.run", perm: null, args: z.object({ job: names(JOBS), input: numbers }), run: (a) => JOBS[a.job](a.input) });
  offer({ id: "compute.gpu", perm: null, args: z.object({ op: names(OPS), data: numbers }), run: (a) => ({ on: "cpu", out: Array.from(Float32Array.from(a.data, (x) => OPS[a.op](Math.fround(x)))) }) });
}
