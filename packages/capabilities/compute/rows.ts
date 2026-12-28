// Row sources for long lists (ADR 0070, R3): a count and a window of rows.
// The list asks for pages as you scroll; nothing here holds more than the page asked for.
export type Row = Record<string, unknown>;
export type RowSource<R = Row> = { count(): Promise<number>; slice(from: number, to: number): Promise<R[]> };

/** Rows already in memory, as a source (small lists, tests). */
export const arraySource = <R = Row>(rows: readonly R[]): RowSource<R> => ({ count: async () => rows.length, slice: async (from, to) => rows.slice(from, to) as R[] });
