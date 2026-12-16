// Streaming data (ADR 0065): a bounded window over an unbounded source, so a feed never grows memory.
export type Windowed<T> = { push(v: T): void; values(): T[]; size(): number };
export function window<T>(max: number): Windowed<T> {
  const cap = Math.max(1, Math.floor(max)), buf: T[] = new Array(cap);
  let n = 0;
  return { push(v) { buf[n++ % cap] = v; }, size: () => Math.min(n, cap), values: () => (n <= cap ? buf.slice(0, n) : [...buf.slice(n % cap), ...buf.slice(0, n % cap)]) };
}
/** Reads `src` into a window of the last `max` items, calling `onChange` per item (at most every `every` items). Stops on `signal`. Returns how many items were read. */
export async function consume<T>(src: AsyncIterable<T>, max: number, onChange: (w: T[]) => void, o: { every?: number; signal?: { aborted: boolean } } = {}): Promise<number> {
  const w = window<T>(max), every = Math.max(1, o.every ?? 1);
  let i = 0;
  for await (const v of src) {
    if (o.signal?.aborted) break;
    w.push(v); i++;
    if (i % every === 0) onChange(w.values());
  }
  if (i % every) onChange(w.values());
  return i;
}
/** Splits a list into chunks so a big list is handled a slice at a time. */
export function* chunks<T>(rows: readonly T[], size: number): Generator<T[]> {
  const s = Math.max(1, Math.floor(size));
  for (let i = 0; i < rows.length; i += s) yield rows.slice(i, i + s);
}
