// Incremental compute (ADR 0065): a derived value over keyed rows that redoes work only for rows that changed.
export type Row = Record<string, unknown>;
export type Incremental<R, T> = { update(rows: ReadonlyMap<string, R>): { value: T; recomputed: number }; reset(): void };

/** `per` maps one row to a part (cached while the row is the same object); `fold` combines the parts. Re-folds only when a part changed, added or removed. */
export function incremental<R, P, T>(per: (row: R, key: string) => P, fold: (parts: ReadonlyMap<string, P>) => T): Incremental<R, T> {
  let rows = new Map<string, R>(), parts = new Map<string, P>(), last: { value: T } | undefined;
  return {
    update(next) {
      let n = 0, dirty = !last || next.size !== rows.size;
      const np = new Map<string, P>();
      for (const [k, r] of next) {
        if (rows.get(k) === r && parts.has(k)) np.set(k, parts.get(k) as P);
        else { np.set(k, per(r, k)); n++; dirty = true; }
      }
      rows = new Map(next); parts = np;
      if (dirty) last = { value: fold(parts) };
      return { value: (last as { value: T }).value, recomputed: n };
    },
    reset() { rows = new Map(); parts = new Map(); last = undefined; },
  };
}
