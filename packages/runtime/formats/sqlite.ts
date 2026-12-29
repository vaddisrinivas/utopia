// A read-only SQLite 3 file reader: tables as rows, straight off the bytes (https://www.sqlite.org/fileformat2.html). No wasm, no copy of the file, one row at a time, so an Anki collection of 100 MB reads on a phone and in a browser alike.
// It reads table b-trees only (no indexes, no WAL, no views): enough for the export files other apps hand out. A column that is the table's INTEGER PRIMARY KEY is stored as NULL, so `table` puts the rowid in column 0 when `ipk` says so.
export type Cell = number | string | Uint8Array | null;

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
/** A varint (1 to 9 bytes, big endian, 7 bits each; the ninth byte has 8): [value, bytes used]. */
function varint(b: Uint8Array, o: number): [number, number] {
  let v = 0;
  for (let i = 0; i < 8; i++) { v = v * 128 + (b[o + i] & 0x7f); if (b[o + i] < 0x80) return [v, i + 1]; }
  return [v * 256 + b[o + 8], 9];
}
/** A big-endian two's complement integer of `n` bytes. */
function signed(b: Uint8Array, o: number, n: number): number {
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 256 + b[o + i];
  return b[o] & 0x80 ? v - 2 ** (8 * n) : v;
}

export class SqliteFile {
  readonly size: number;
  private readonly usable: number;
  private readonly utf16: "utf-16le" | "utf-16be" | null;
  constructor(private readonly b: Uint8Array) {
    if (b.length < 100 || new TextDecoder().decode(b.subarray(0, 15)) !== "SQLite format 3") throw new Error("Not a SQLite file");
    this.size = u16(b, 16) === 1 ? 65536 : u16(b, 16);
    this.usable = this.size - b[20];
    const enc = u32(b, 56);
    this.utf16 = enc === 2 ? "utf-16le" : enc === 3 ? "utf-16be" : null;
  }

  private page(n: number) { return this.b.subarray((n - 1) * this.size, n * this.size); }

  /** One record's cells, from a payload that may continue on overflow pages. */
  private payload(page: Uint8Array, at: number, total: number): Uint8Array {
    const u = this.usable, max = u - 35;
    if (total <= max) return page.subarray(at, at + total);
    const min = Math.floor(((u - 12) * 32) / 255) - 23, k = min + ((total - min) % (u - 4)), local = k <= max ? k : min;
    const out = new Uint8Array(total);
    out.set(page.subarray(at, at + local));
    let got = local, next = u32(page, at + local);
    while (got < total && next) {
      const p = this.page(next), take = Math.min(u - 4, total - got);
      out.set(p.subarray(4, 4 + take), got);
      got += take; next = u32(p, 0);
    }
    return out;
  }

  private text(b: Uint8Array) { return new TextDecoder(this.utf16 ?? "utf-8").decode(b); }

  private record(p: Uint8Array): Cell[] {
    const [hdr, h] = varint(p, 0), types: number[] = [];
    for (let o = h; o < hdr;) { const [t, n] = varint(p, o); types.push(t); o += n; }
    const out: Cell[] = [];
    let o = hdr;
    for (const t of types) {
      if (t === 0) out.push(null);
      else if (t >= 1 && t <= 6) { const n = [0, 1, 2, 3, 4, 6, 8][t]; out.push(signed(p, o, n)); o += n; }
      else if (t === 7) { out.push(new DataView(p.buffer, p.byteOffset + o, 8).getFloat64(0)); o += 8; }
      else if (t === 8 || t === 9) out.push(t - 8);
      else if (t >= 12 && t % 2 === 0) { const n = (t - 12) / 2; out.push(p.slice(o, o + n)); o += n; }
      else if (t >= 13) { const n = (t - 13) / 2; out.push(this.text(p.subarray(o, o + n))); o += n; }
      else out.push(null);
    }
    return out;
  }

  /** Every row of the table b-tree at `root`, in rowid order: [rowid, cells]. */
  private *walk(root: number): Generator<[number, Cell[]]> {
    const stack = [root], seen = new Set<number>();
    while (stack.length) {
      const n = stack.pop()!, p = this.page(n), base = n === 1 ? 100 : 0, kind = seen.has(n) ? 0 /* a damaged file whose pages point round */ : p[base], cells = u16(p, base + 3);
      seen.add(n);
      if (kind === 0x0d) {
        for (let i = 0; i < cells; i++) {
          let o = u16(p, base + 8 + i * 2);
          const [len, a] = varint(p, o); o += a;
          const [rowid, c] = varint(p, o); o += c;
          yield [rowid, this.record(this.payload(p, o, len))];
        }
      } else if (kind === 0x05) {
        const kids = Array.from({ length: cells }, (_, i) => u32(p, u16(p, base + 12 + i * 2)));
        stack.push(u32(p, base + 8));
        for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
      } else throw new Error("Unsupported SQLite page");
    }
  }

  /** The names of the tables in the file. */
  tables(): string[] { return [...this.walk(1)].filter(([, c]) => c[0] === "table").map(([, c]) => String(c[1])); }

  /** A table's rows as arrays of cells; with `ipk` the rowid fills column 0 (the INTEGER PRIMARY KEY), as SQL would show it. A missing table is no rows. */
  *table(name: string, ipk = false): Generator<Cell[]> {
    const root = [...this.walk(1)].find(([, c]) => c[0] === "table" && c[1] === name)?.[1][3];
    if (typeof root !== "number") return;
    for (const [rowid, cells] of this.walk(root)) { if (ipk) cells[0] = rowid; yield cells; }
  }
}
