// The SQLite 3 file format, read-only: header, table & index b-trees, overflow chains, records, schema,
// rowid aliases, WITHOUT ROWID tables and UTF-16 databases; an integrity check; and a writer for new
// single-table databases (used by CSV/JSON → SQLite).
import { sqlId, sqlLit } from "./dataLib";

export type SqlValue = null | number | string | Uint8Array;
export type SchemaRow = { type: string; name: string; tbl_name: string; rootpage: number; sql: string | null };
export type Column = { name: string; type: string; pk: number; rowidAlias: boolean };

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
function varint(b: Uint8Array, o: number): [number, number] {
  let v = 0;
  for (let i = 0; i < 8; i++) { const c = b[o + i]; v = v * 128 + (c & 0x7f); if (!(c & 0x80)) return [v, i + 1]; }
  return [v * 256 + b[o + 8], 9];
}
const utf16 = (b: Uint8Array, le: boolean) => { let s = ""; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]); return s; };

export class SqliteDb {
  readonly pageSize: number; readonly usable: number; readonly pageCount: number; readonly encoding: number;
  readonly schema: SchemaRow[];
  constructor(readonly b: Uint8Array) {
    if (b.length < 100 || new TextDecoder().decode(b.subarray(0, 15)) !== "SQLite format 3") throw new Error("Not a SQLite 3 database");
    const ps = u16(b, 16);
    this.pageSize = ps === 1 ? 65536 : ps;
    if (this.pageSize < 512 || this.pageSize & (this.pageSize - 1)) throw new Error(`Bad page size ${this.pageSize}`);
    this.usable = this.pageSize - b[20];
    const hdrCount = u32(b, 28);
    this.pageCount = hdrCount && u32(b, 24) === u32(b, 92) ? hdrCount : Math.floor(b.length / this.pageSize);
    this.encoding = u32(b, 56) || 1;
    if (b.length < this.pageCount * this.pageSize) throw new Error(`File is truncated: ${b.length} bytes for ${this.pageCount} pages`);
    this.schema = [...this.rows(1)].map(({ values: v }) => ({ type: String(v[0]), name: String(v[1]), tbl_name: String(v[2]), rootpage: Number(v[3] ?? 0), sql: v[4] === null || v[4] === undefined ? null : String(v[4]) }));
  }
  page(n: number) { if (n < 1 || n > this.pageCount) throw new Error(`Page ${n} is out of range (1-${this.pageCount})`); return this.b.subarray((n - 1) * this.pageSize, n * this.pageSize); }
  text(raw: Uint8Array) { return this.encoding === 1 ? new TextDecoder().decode(raw) : utf16(raw, this.encoding === 2); }

  /** Payload of a cell (local part + overflow chain). `seen` collects overflow pages for the integrity check. */
  payload(pg: Uint8Array, at: number, size: number, index: boolean, seen?: (p: number) => void): Uint8Array {
    const U = this.usable, X = index ? Math.floor(((U - 12) * 64) / 255) - 23 : U - 35, M = Math.floor(((U - 12) * 32) / 255) - 23;
    if (size <= X) return pg.subarray(at, at + size);
    const K = M + ((size - M) % (U - 4)), local = K <= X ? K : M, out = new Uint8Array(size);
    out.set(pg.subarray(at, at + local));
    let got = local, next = u32(pg, at + local), guard = 0;
    while (got < size) {
      if (!next || ++guard > this.pageCount) throw new Error("Broken overflow chain");
      seen?.(next);
      const op = this.page(next), n = Math.min(U - 4, size - got);
      out.set(op.subarray(4, 4 + n), got);
      got += n; next = u32(op, 0);
    }
    return out;
  }

  record(p: Uint8Array): SqlValue[] {
    const [hs, n0] = varint(p, 0), types: number[] = [];
    for (let o = n0; o < hs; ) { const [t, n] = varint(p, o); types.push(t); o += n; }
    let o = hs;
    const dv = new DataView(p.buffer, p.byteOffset, p.byteLength);
    return types.map((t): SqlValue => {
      if (t === 0) return null;
      if (t === 8) return 0;
      if (t === 9) return 1;
      if (t === 7) { const v = dv.getFloat64(o); o += 8; return v; }
      if (t >= 1 && t <= 6) {
        const len = [0, 1, 2, 3, 4, 6, 8][t];
        if (t === 6) { const hi = dv.getInt32(o), lo = dv.getUint32(o + 4), v = hi * 4294967296 + lo; o += 8; return Number.isSafeInteger(v) ? v : (BigInt(hi) * 4294967296n + BigInt(lo)).toString(); }
        let u = 0; // big-endian two's complement
        for (let i = 0; i < len; i++) u = u * 256 + p[o + i];
        const v = p[o] & 0x80 ? u - 2 ** (8 * len) : u;
        o += len; return v;
      }
      if (t >= 12) { const len = (t - (t % 2 ? 13 : 12)) / 2, raw = p.subarray(o, o + len); o += len; return t % 2 ? this.text(raw) : raw.slice(); }
      throw new Error(`Bad serial type ${t}`);
    });
  }

  /** Every entry of a b-tree in key order: table trees give rowid + values, index trees just values. */
  *rows(root: number): Generator<{ rowid: number; values: SqlValue[] }> {
    const depth = new Set<number>();
    const walk = function* (this: SqliteDb, n: number): Generator<{ rowid: number; values: SqlValue[] }> {
      if (depth.has(n)) throw new Error(`B-tree loop at page ${n}`);
      depth.add(n);
      const pg = this.page(n), h = n === 1 ? 100 : 0, type = pg[h], count = u16(pg, h + 3), interior = type === 2 || type === 5;
      if (![2, 5, 10, 13].includes(type)) throw new Error(`Page ${n} isn't a b-tree page (type ${type})`);
      const ptrs = h + (interior ? 12 : 8);
      for (let i = 0; i < count; i++) {
        let at = u16(pg, ptrs + i * 2);
        if (type === 13) { const [sz, a] = varint(pg, at); const [rowid, r] = varint(pg, at + a); at += a + r; yield { rowid, values: this.record(this.payload(pg, at, sz, false)) }; }
        else if (type === 10) { const [sz, a] = varint(pg, at); yield { rowid: 0, values: this.record(this.payload(pg, at + a, sz, true)) }; }
        else {
          yield* walk.call(this, u32(pg, at));
          if (type === 2) { const [sz, a] = varint(pg, at + 4); yield { rowid: 0, values: this.record(this.payload(pg, at + 4 + a, sz, true)) }; }
        }
      }
      if (interior) yield* walk.call(this, u32(pg, h + 8));
      depth.delete(n);
    };
    yield* walk.call(this, root);
  }

  tables() { return this.schema.filter((s) => s.type === "table"); }
  table(name: string) {
    const t = this.schema.find((s) => s.type === "table" && s.name.toLowerCase() === String(name ?? "").trim().replace(/^["[`]|["\]`]$/g, "").toLowerCase());
    if (!t) throw new Error(`No table "${name}". Tables: ${this.tables().map((x) => x.name).join(", ") || "(none)"}`);
    return t;
  }

  /** Rows of a table as column→value objects (rowid aliases filled in, WITHOUT ROWID column order restored). */
  *tableRows(name: string): Generator<Record<string, SqlValue>> {
    const t = this.table(name), cols = columns(t.sql ?? ""), withoutRowid = /\)\s*without\s+rowid\s*;?\s*$/i.test(t.sql ?? "");
    if (!t.rootpage) return; // virtual table
    const order = withoutRowid ? [...cols.filter((c) => c.pk).sort((a, b) => a.pk - b.pk), ...cols.filter((c) => !c.pk)] : cols;
    for (const { rowid, values } of this.rows(t.rootpage)) {
      const o: Record<string, SqlValue> = {};
      order.forEach((c, i) => (o[c.name] = c.rowidAlias ? rowid : values[i] ?? null));
      yield Object.fromEntries(cols.map((c) => [c.name, o[c.name]]));
    }
  }
  count(name: string) { const t = this.table(name); let n = 0; if (t.rootpage) for (const _ of this.rows(t.rootpage)) n++; return n; }
}

/** Column definitions from a CREATE TABLE statement. */
export function columns(sql: string): Column[] {
  const open = sql.indexOf("(");
  if (open < 0) return [];
  const body = sql.slice(open + 1, sql.lastIndexOf(")")), parts: string[] = [];
  let depth = 0, cur = "", q = "";
  for (const c of body) {
    if (q) { cur += c; if (c === q) q = ""; continue; }
    if (c === "'" || c === '"' || c === "`" || c === "[") { q = c === "[" ? "]" : c; cur += c; continue; }
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && !depth) { parts.push(cur.trim()); cur = ""; } else cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  const unq = (s: string) => s.replace(/^(["`[])(.*)(["`\]])$/s, "$2").replace(/""/g, '"');
  const cols: Column[] = [];
  let tablePk: string[] = [];
  for (const p of parts) {
    const kw = /^(constraint|primary\s+key|unique|check|foreign\s+key)\b/i.exec(p);
    if (kw) { const m = /primary\s+key\s*\(([^)]*)\)/i.exec(p); if (m) tablePk = m[1].split(",").map((x) => unq(x.trim().split(/\s+/)[0])); continue; }
    const m = /^("(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|'[^']*'|\S+)\s*(.*)$/s.exec(p)!;
    const rest = m[2], type = (/^((?:(?!\b(?:constraint|primary|not|null|unique|check|default|collate|references|generated|as)\b)[^,])*)/i.exec(rest)?.[1] ?? "").trim();
    const pk = /\bprimary\s+key\b/i.test(rest);
    cols.push({ name: unq(m[1]), type, pk: pk ? 1 : 0, rowidAlias: pk && /^integer$/i.test(type) && !/\bprimary\s+key\s+desc\b/i.test(rest) });
  }
  tablePk.forEach((n, i) => { const c = cols.find((x) => x.name.toLowerCase() === n.toLowerCase()); if (c) { c.pk = i + 1; if (tablePk.length === 1 && /^integer$/i.test(c.type)) c.rowidAlias = true; } });
  if (/\)\s*without\s+rowid\s*;?\s*$/i.test(sql)) cols.forEach((c) => (c.rowidAlias = false));
  return cols;
}

/** `.dump`-style SQL for the whole database. */
export function dumpSql(db: SqliteDb): string {
  const out = ["PRAGMA foreign_keys=OFF;", "BEGIN TRANSACTION;"];
  for (const t of db.tables()) {
    if (t.name.startsWith("sqlite_")) { if (t.name === "sqlite_sequence") { out.push("DELETE FROM sqlite_sequence;"); for (const r of db.tableRows(t.name)) out.push(`INSERT INTO sqlite_sequence VALUES(${Object.values(r).map(sqlLit).join(",")});`); } continue; }
    out.push(`${t.sql};`);
    const real = columns(t.sql ?? "").map((c) => /REAL|FLOA|DOUB/i.test(c.type)); // REAL columns print 7 as 7.0, like sqlite3
    for (const r of db.tableRows(t.name)) out.push(`INSERT INTO ${sqlId(t.name)} VALUES(${Object.values(r).map((v, k) => (real[k] && typeof v === "number" && Number.isInteger(v) ? `${v}.0` : sqlLit(v))).join(",")});`);
  }
  for (const s of db.schema.filter((x) => x.type !== "table" && x.sql).sort((a, b) => b.type.localeCompare(a.type))) out.push(`${s.sql};`);
  out.push("COMMIT;");
  return out.join("\n");
}

/** Structural check in the spirit of PRAGMA integrity_check. Returns ["ok"] when sound. */
export function integrity(bytes: Uint8Array): string[] {
  let db: SqliteDb;
  try { db = new SqliteDb(bytes); } catch (e) { return [(e as Error).message]; }
  const errs: string[] = [], owner = new Map<number, string>();
  const claim = (n: number, what: string) => {
    if (n < 1 || n > db.pageCount) { errs.push(`${what}: page ${n} is out of range`); return false; }
    if (owner.has(n)) { errs.push(`Page ${n} is used by ${owner.get(n)} and ${what}`); return false; }
    owner.set(n, what); return true;
  };
  const U = db.usable;
  const tree = (root: number, what: string, isTable: boolean) => {
    let entries = 0, last = -Infinity;
    const walk = (n: number, lo: number, hi: number, depth: number) => {
      if (depth > 64 || !claim(n, what)) return;
      const pg = db.page(n), h = n === 1 ? 100 : 0, type = pg[h];
      if (![2, 5, 10, 13].includes(type)) { errs.push(`${what}: page ${n} has invalid b-tree type ${type}`); return; }
      if ((type === 5 || type === 13) !== isTable) { errs.push(`${what}: page ${n} has the wrong kind of b-tree page`); return; }
      const interior = type === 2 || type === 5, count = u16(pg, h + 3), ptrs = h + (interior ? 12 : 8), start = u16(pg, h + 5) || 65536;
      if (ptrs + count * 2 > start || start > U) { errs.push(`${what}: page ${n} cell pointer array overlaps cell content`); return; }
      for (let i = 0; i < count; i++) {
        const at = u16(pg, ptrs + i * 2);
        if (at < start || at >= U) { errs.push(`${what}: page ${n} cell ${i} offset ${at} is out of bounds`); continue; }
        try {
          if (type === 13) {
            const [sz, a] = varint(pg, at), [rowid, r] = varint(pg, at + a);
            if (rowid <= last) errs.push(`${what}: rowid ${rowid} out of order on page ${n}`);
            if (rowid < lo || rowid > hi) errs.push(`${what}: rowid ${rowid} on page ${n} is outside its parent's range`);
            last = rowid; entries++;
            db.record(db.payload(pg, at + a + r, sz, false, (p) => claim(p, `${what} overflow`)));
          } else if (type === 10) { const [sz, a] = varint(pg, at); entries++; db.record(db.payload(pg, at + a, sz, true, (p) => claim(p, `${what} overflow`))); }
          else {
            const child = u32(pg, at);
            if (type === 5) { const [key] = varint(pg, at + 4); walk(child, lo, key, depth + 1); lo = key + 1; }
            else { walk(child, lo, hi, depth + 1); const [sz, a] = varint(pg, at + 4); entries++; db.record(db.payload(pg, at + 4 + a, sz, true, (p) => claim(p, `${what} overflow`))); }
          }
        } catch (e) { errs.push(`${what}: page ${n} cell ${i}: ${(e as Error).message}`); }
      }
      if (interior) walk(u32(pg, h + 8), lo, hi, depth + 1);
    };
    walk(root, -Infinity, Infinity, 0);
    return entries;
  };
  tree(1, "sqlite_schema", true);
  const counts = new Map<string, number>();
  for (const s of db.schema) {
    if (!s.rootpage) continue;
    const isTable = s.type === "table" && !/without\s+rowid\s*;?\s*$/i.test(s.sql ?? "");
    counts.set(s.name, tree(s.rootpage, `${s.type} ${s.name}`, isTable));
  }
  for (const s of db.schema) if (s.type === "index" && s.rootpage && !/\bwhere\b/i.test(s.sql ?? "") && counts.has(s.tbl_name) && counts.get(s.name) !== counts.get(s.tbl_name)) errs.push(`wrong # of entries in index ${s.name}`);
  // freelist
  let trunk = u32(bytes, 32), free = 0, guard = 0;
  while (trunk && guard++ < db.pageCount) {
    if (!claim(trunk, "freelist trunk")) break;
    const pg = db.page(trunk), n = u32(pg, 4);
    if (n > U / 4 - 2) { errs.push(`freelist trunk page ${trunk} claims ${n} leaves`); break; }
    for (let i = 0; i < n; i++) claim(u32(pg, 8 + i * 4), "freelist leaf");
    free += n + 1; trunk = u32(pg, 0);
  }
  if (free !== u32(bytes, 36)) errs.push(`freelist count is ${u32(bytes, 36)} but ${free} pages were found`);
  // pointer-map pages exist in auto-vacuum databases
  if (u32(bytes, 52)) for (let p = 2; p <= db.pageCount; p += Math.floor(U / 5) + 1) if (!owner.has(p)) owner.set(p, "pointer map");
  const lockPage = Math.floor(0x40000000 / db.pageSize) + 1;
  for (let p = 1; p <= db.pageCount; p++) if (!owner.has(p) && p !== lockPage) errs.push(`Page ${p} is never used`);
  return errs.length ? errs : ["ok"];
}

// ---- writer ----
const putVarint = (v: number, out: number[]) => {
  if (v < 0 || v > 2 ** 53) throw new Error("varint out of range");
  if (v > 0x00ffffffffffffff) throw new Error("varint too large");
  const bytes: number[] = [];
  do { bytes.unshift(v % 128); v = Math.floor(v / 128); } while (v > 0);
  for (let i = 0; i < bytes.length - 1; i++) bytes[i] |= 0x80;
  out.push(...bytes);
};
const varintLen = (v: number) => { const a: number[] = []; putVarint(v, a); return a.length; };

/** Encode one record. Integers pick the smallest serial type; strings are UTF-8. */
function encodeRecord(values: SqlValue[]): Uint8Array {
  const types: number[] = [], body: number[] = [];
  for (const v of values) {
    if (v === null) types.push(0);
    else if (typeof v === "number" && Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER) {
      if (v === 0) types.push(8); else if (v === 1) types.push(9);
      else {
        const [t, n] = v >= -128 && v < 128 ? [1, 1] : v >= -32768 && v < 32768 ? [2, 2] : v >= -8388608 && v < 8388608 ? [3, 3] : v >= -2147483648 && v < 2147483648 ? [4, 4] : v >= -(2 ** 47) && v < 2 ** 47 ? [5, 6] : [6, 8];
        types.push(t);
        const bytes: number[] = []; // big-endian two's complement
        for (let x = v < 0 ? -v - 1 : v, i = 0; i < n; i++, x = Math.floor(x / 256)) bytes.unshift(v < 0 ? 255 - (x % 256) : x % 256);
        body.push(...bytes);
      }
    } else if (typeof v === "number") { types.push(7); const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); body.push(...b); }
    else if (typeof v === "string") { const b = new TextEncoder().encode(v); types.push(b.length * 2 + 13); for (const x of b) body.push(x); }
    else { types.push(v.length * 2 + 12); for (const x of v) body.push(x); }
  }
  const head: number[] = [];
  types.forEach((t) => putVarint(t, head));
  let hs = head.length + 1;
  if (varintLen(hs) > 1) hs = head.length + varintLen(head.length + 2);
  const out: number[] = [];
  putVarint(hs, out);
  return Uint8Array.from([...out, ...head, ...body]);
}

/** A new database file holding one table. Values must already be typed (number / string / null). */
export function writeSqlite(table: string, cols: { name: string; type: string }[], rows: SqlValue[][]): Uint8Array {
  const PS = 4096, U = PS, X = U - 35, M = Math.floor(((U - 12) * 32) / 255) - 23;
  type Cell = { rowid: number; payload: Uint8Array; local: number; size: number };
  const mkCell = (rowid: number, payload: Uint8Array): Cell => {
    const P = payload.length, K = M + ((P - M) % (U - 4)), local = P <= X ? P : K <= X ? K : M;
    return { rowid, payload, local, size: varintLen(P) + varintLen(rowid) + local + (local < P ? 4 : 0) };
  };
  const sql = `CREATE TABLE ${sqlId(table)} (${cols.map((c) => `${sqlId(c.name)} ${c.type}`).join(", ")})`;
  const cells = rows.map((r, i) => mkCell(i + 1, encodeRecord(r)));
  // lay out leaves, then interior levels, each page holding as many cells as fit
  type Node = { leaf: boolean; cells: Cell[]; kids: Node[]; keys: number[]; no: number; max: number };
  const leaves: Node[] = [];
  let cur: Node = { leaf: true, cells: [], kids: [], keys: [], no: 0, max: 0 }, used = 8;
  for (const c of cells) {
    if (used + c.size + 2 > U && cur.cells.length) { leaves.push(cur); cur = { leaf: true, cells: [], kids: [], keys: [], no: 0, max: 0 }; used = 8; }
    cur.cells.push(c); cur.max = c.rowid; used += c.size + 2;
  }
  leaves.push(cur);
  let level = leaves;
  while (level.length > 1) {
    const up: Node[] = [];
    let node: Node = { leaf: false, cells: [], kids: [], keys: [], no: 0, max: 0 }, sz = 12;
    for (const k of level) {
      const need = 4 + varintLen(k.max) + 2;
      if (node.kids.length && sz + need > U) { up.push(node); node = { leaf: false, cells: [], kids: [], keys: [], no: 0, max: 0 }; sz = 12; }
      node.kids.push(k); node.max = k.max; sz += need;
    }
    up.push(node);
    level = up;
  }
  // number pages: 1 schema, 2 root, then the rest breadth-first, then overflow pages
  const order: Node[] = [];
  for (let q = [level[0]]; q.length; q = q.flatMap((n) => n.kids)) order.push(...q);
  order.forEach((n, i) => (n.no = i + 2));
  let nextPage = order.length + 2;
  const pages = new Map<number, Uint8Array>(), overflowOf = (c: Cell) => {
    if (c.local === c.payload.length) return 0;
    const first = nextPage;
    for (let off = c.local; off < c.payload.length; off += U - 4) {
      const pg = new Uint8Array(PS), no = nextPage++, n = Math.min(U - 4, c.payload.length - off);
      pg.set(c.payload.subarray(off, off + n), 4);
      if (off + n < c.payload.length) new DataView(pg.buffer).setUint32(0, nextPage);
      pages.set(no, pg);
    }
    return first;
  };
  const writePage = (pg: Uint8Array, h: number, n: Node | null, leafCells: Cell[]) => {
    const dv = new DataView(pg.buffer, pg.byteOffset);
    let end = U;
    const bodies: number[][] = [];
    if (!n || n.leaf) for (const c of leafCells) { const b: number[] = []; putVarint(c.payload.length, b); putVarint(c.rowid, b); b.push(...c.payload.subarray(0, c.local)); const ov = overflowOf(c); if (ov) b.push(ov >>> 24, (ov >> 16) & 255, (ov >> 8) & 255, ov & 255); bodies.push(b); }
    else n.kids.slice(0, -1).forEach((k) => { const b = [k.no >>> 24, (k.no >> 16) & 255, (k.no >> 8) & 255, k.no & 255]; putVarint(k.max, b); bodies.push(b); });
    const leaf = !n || n.leaf, ptrs = h + (leaf ? 8 : 12);
    pg[h] = leaf ? 13 : 5;
    dv.setUint16(h + 3, bodies.length);
    bodies.forEach((b, i) => { end -= b.length; pg.set(b, end); dv.setUint16(ptrs + i * 2, end); });
    dv.setUint16(h + 5, end === 65536 ? 0 : end);
    if (!leaf) dv.setUint32(h + 8, n!.kids[n!.kids.length - 1].no);
  };
  for (const n of order) { const pg = new Uint8Array(PS); writePage(pg, 0, n, n.cells); pages.set(n.no, pg); }
  const p1 = new Uint8Array(PS);
  const master = mkCell(1, encodeRecord(["table", table, table, 2, sql]));
  if (100 + 8 + 2 + master.size > U) throw new Error("Too many columns for one schema page");
  writePage(p1, 100, null, [master]);
  pages.set(1, p1);
  const total = nextPage - 1, out = new Uint8Array(total * PS), dv = new DataView(out.buffer);
  for (const [no, pg] of pages) out.set(pg, (no - 1) * PS);
  out.set(new TextEncoder().encode("SQLite format 3\0"), 0);
  dv.setUint16(16, PS); out[18] = 1; out[19] = 1; out[20] = 0; out[21] = 64; out[22] = 32; out[23] = 32;
  dv.setUint32(24, 1); dv.setUint32(28, total); dv.setUint32(40, 1); dv.setUint32(44, 4); dv.setUint32(56, 1); dv.setUint32(92, 1); dv.setUint32(96, 3045000);
  return out;
}
