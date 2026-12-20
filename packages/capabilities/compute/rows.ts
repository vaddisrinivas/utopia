// Row sources for long lists (ADR 0070, R3): a count and a window of rows, served off the main thread by the compute pool (ADR 0065) or by a storage adapter (ADR 0066).
// The list asks for pages as you scroll; nothing here holds more than the page asked for.
import type { Pool } from "./pool";

export type Row = Record<string, unknown>;
export type RowSource<R = Row> = { count(): Promise<number>; slice(from: number, to: number): Promise<R[]> };

/** Rows from a pool job: `job({count:true, arg})` returns the total, `job({from, to, arg})` returns rows [from, to). Worker where there is one, inline elsewhere. */
export const poolSource = <R = Row>(p: Pool, job: string, arg?: unknown): RowSource<R> => ({
  count: async () => Number(await p.run(job, { count: true, arg })),
  slice: async (from, to) => (await p.run(job, { from, to, arg })) as R[],
});

/** Rows already in memory, as a source (small lists, tests). */
export const arraySource = <R = Row>(rows: readonly R[]): RowSource<R> => ({ count: async () => rows.length, slice: async (from, to) => rows.slice(from, to) as R[] });
