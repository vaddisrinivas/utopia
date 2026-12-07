// A read-only SQLite file reader: walks table b-trees (with overflow pages) to read the schema and count rows.

export type SchemaRow = { type: string; name: string; table: string; rootpage: number; sql: string };

export function isSqlite(d: Uint8Array) { return d.length >= 100 && new TextDecoder("latin1").decode(d.subarray(0, 16)) === "SQLite format 3\0"; }

function db(d: Uint8Array) {
  if (!isSqlite(d)) throw new Error("Not a SQLite database");
  const be16 = (i: number) => (d[i] << 8) | d[i + 1], be32 = (i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  const ps = be16(16) === 1 ? 65536 : be16(16), usable = ps - d[20];
  const varint = (i: number): [number, number] => {
    let v = 0;
    for (let k = 0; k < 8; k++) { const b = d[i + k]; v = v * 128 + (b & 127); if (!(b & 128)) return [v, k + 1]; }
    return [v * 256 + d[i + 8], 9];
  };
  const page = (n: number) => (n - 1) * ps;
  const payload = (p: number, len: number) => { // local part plus overflow chain
    const X = usable - 35, M = Math.floor(((usable - 12) * 32) / 255) - 23, K = M + ((len - M) % (usable - 4)), local = len <= X ? len : K <= X ? K : M;
    const out = new Uint8Array(len);
    out.set(d.subarray(p, p + local));
    for (let got = local, next = len > local ? be32(p + local) : 0; got < len && next; ) {
      const o = page(next), n = Math.min(usable - 4, len - got);
      out.set(d.subarray(o + 4, o + 4 + n), got);
      got += n; next = be32(o);
    }
    return out;
  };
  const record = (r: Uint8Array) => {
    const rv = (i: number): [number, number] => { let v = 0; for (let k = 0; k < 9; k++) { const b = r[i + k]; v = v * 128 + (b & 127); if (!(b & 128)) return [v, k + 1]; } return [v, 9]; };
    const [hs, n0] = rv(0), types: number[] = [], vals: unknown[] = [];
    for (let i = n0; i < hs; ) { const [t, n] = rv(i); types.push(t); i += n; }
    let o = hs;
    for (const t of types) {
      const ints = [0, 1, 2, 3, 4, 6, 8, 8, 0, 0][t];
      if (t >= 12) { const n = (t - (t & 1 ? 13 : 12)) >> 1; vals.push(t & 1 ? new TextDecoder().decode(r.subarray(o, o + n)) : r.subarray(o, o + n)); o += n; }
      else if (t === 8 || t === 9) vals.push(t - 8);
      else if (t === 7) { vals.push(new DataView(r.buffer, r.byteOffset + o, 8).getFloat64(0)); o += 8; }
      else { let v = 0; for (let k = 0; k < ints; k++) v = v * 256 + r[o + k]; if (ints && r[o] & 0x80) v -= 2 ** (8 * ints); vals.push(t ? v : null); o += ints; }
    }
    return vals;
  };
  /** Visits every row of the table b-tree rooted at `root`. */
  const rows = (root: number, each: (r: () => unknown[]) => void, seen = new Set<number>()) => {
    if (seen.has(root) || root < 1) return;
    seen.add(root);
    const base = page(root), h = base + (root === 1 ? 100 : 0), kind = d[h], cells = be16(h + 3);
    if (kind === 0x0d) {
      for (let c = 0; c < cells; c++) {
        let p = base + be16(h + 8 + 2 * c);
        const [len, a] = varint(p), [, b] = varint(p + a);
        p += a + b;
        const at = p;
        each(() => record(payload(at, len)));
      }
    } else if (kind === 0x05) {
      for (let c = 0; c < cells; c++) rows(be32(base + be16(h + 12 + 2 * c)), each, seen);
      rows(be32(h + 8), each, seen);
    } else throw new Error("Unexpected SQLite page type");
  };
  return { rows, pageSize: ps, pages: be32(28) || Math.floor(d.length / ps) };
}

/** Tables, indexes, views and triggers from sqlite_master. */
export function sqliteSchema(d: Uint8Array): SchemaRow[] {
  const out: SchemaRow[] = [];
  db(d).rows(1, (r) => { const [type, name, table, rootpage, sql] = r(); out.push({ type: String(type), name: String(name), table: String(table), rootpage: Number(rootpage), sql: String(sql ?? "") }); });
  return out;
}

/** Row count of each table. */
export function sqliteCounts(d: Uint8Array) {
  const x = db(d), counts: Record<string, number> = {};
  for (const t of sqliteSchema(d)) if (t.type === "table" && t.rootpage) { let n = 0; x.rows(t.rootpage, () => n++); counts[t.name] = n; }
  return { counts, pageSize: x.pageSize, pages: x.pages };
}
