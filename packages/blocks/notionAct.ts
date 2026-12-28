// Database buttons and daily automations (ADR 0073, N3). Both are small lists on the database block, so they sync, export and undo like the rest of the page:
//   buttons:     [{id, label, do: [step]}]                 a person presses one
//   automations: [{id, label, every?: "day"|"week"|"month", do: [step], last?}]   the existing daily job (or opening the app) runs them once per period
// A step is `{set: {Prop: value}, where?: filter}` (every row, or the ones matching), `{add: {Prop: value}}` (a new page), `{open: noteId}` or `{notify: {title, at: "20:00", repeat: "day"}}` (buttons only).
// A value is a literal, `@today`, `@now`, or `=formula` in Notion's formula syntax over the row (`=prop("Streak") + 1`). Pure; never deletes.
import type { Block, Page } from "./notion";
import { localDay, pad2, utcDay } from "@utopia/util/date";
import { step } from "@utopia/util/recur";
import { compile } from "./notionCalc";
import { newRow, setCell } from "./notionEdit";
import { isDb, mapBlocks, walk, type DbBlock, type Rec } from "./notionTree";
import { passes } from "./notionView";

export type Notice = { title?: string; body?: string; at?: string; repeat?: string };
export type Step = { set?: Rec; add?: Rec; open?: string; notify?: Notice; where?: Rec };
export type Button = { id: string; label: string; do: Step[] };
export type Auto = { id: string; label?: string; every?: "day" | "week" | "month"; do: Step[]; last?: string };
/** The person's own day (not UTC) as `2026-12-15`. */
export const dayOf = (now: number) => localDay(now);
const shiftDay = (day: string, n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return dayOf(d.getTime()); };
const gap = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
/** `@today`, `@tomorrow`, `@yesterday` (and `@now`) inside a filter or a value, as the day they mean. */
export function tokens<T>(v: T, now: number): T {
  const t = dayOf(now);
  const f = (x: unknown): unknown => (typeof x === "string" ? (x === "@today" ? t : x === "@tomorrow" ? shiftDay(t, 1) : x === "@yesterday" ? shiftDay(t, -1) : x === "@week" ? shiftDay(t, 7) : x) : Array.isArray(x) ? x.map(f) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, f(y)])) : x);
  return f(v) as T;
}

type Table = DbBlock["child_database"]["database"];
function value(raw: unknown, page: Page, schema: Table["schema"]["properties"], now: number): unknown {
  if (typeof raw !== "string") return raw;
  if (raw === "@now") return new Date(now).toISOString();
  if (raw[0] !== "=") return tokens(raw, now);
  const out = compile(raw.slice(1))({ page, schema, now });
  return out !== null && typeof out === "object" && !Array.isArray(out) ? out.d : Array.isArray(out) ? out.join(", ") : out;
}
function apply(db: Table, steps: Step[], now: number, only?: string): { db: Table; open?: string; notify?: Notice } {
  let cur = db, open: string | undefined, notify: Notice | undefined;
  for (const s of steps) {
    if (s.open) { open = s.open; continue; }
    if (s.notify) { notify = s.notify; continue; }
    if (s.set) {
      const where = s.where ? tokens(s.where, now) : undefined;
      cur = { ...cur, rows: cur.rows.map((page) => {
        if ((only && page.id !== only) || !passes(page, where)) return page;
        let p = page;
        for (const [name, raw] of Object.entries(s.set!)) { const sc = cur.schema.properties[name]; if (!sc || sc.type === "formula" || sc.type === "rollup") continue; try { p = setCell(p, sc, value(raw, p, cur.schema.properties, now), new Date(now).toISOString()); } catch { /* a formula that cannot be read changes nothing */ } }
        return p;
      }) };
    }
    if (s.add) {
      let p: Page = newRow(cur.schema, "", {}, new Date(now).toISOString());
      for (const [name, raw] of Object.entries(s.add)) { const sc = cur.schema.properties[name]; if (sc && sc.type !== "formula" && sc.type !== "rollup") { try { p = setCell(p, sc, value(raw, p, cur.schema.properties, now), new Date(now).toISOString()); } catch { /* skipped */ } } }
      cur = { ...cur, rows: [...cur.rows, p] };
    }
  }
  return { db: cur, open, notify };
}
const dbs = (children: Block[] | undefined): DbBlock[] => { const out: DbBlock[] = []; for (const b of walk(children)) if (isDb(b)) out.push(b); return out; };

/** The buttons of every database on a page, for the page's own button row. */
export const buttonsOf = (children: Block[] | undefined): { block: string; button: string; label: string; db: string }[] =>
  dbs(children).flatMap((b) => ((b.child_database.buttons ?? []) as Button[]).map((x) => ({ block: b.id, button: x.id, label: x.label, db: String(b.child_database.title ?? "") })));

/** A button pressed (on one row when `row` is given): the page's blocks after it, and the note to open if it asks. */
export function press(children: Block[], block: string, button: string, row = "", now = Date.now()): { children: Block[]; open: string; notify: Rec | null } {
  let open = "", notify: Rec | null = null;
  const next = mapBlocks(children, (b) => {
    if (b.id !== block || !isDb(b)) return b;
    const btn = ((b.child_database.buttons ?? []) as Button[]).find((x) => x.id === button);
    if (!btn) return b;
    const r = apply(b.child_database.database, btn.do, now, row || undefined);
    open = r.open ?? "";
    if (r.notify) { const [h, m] = (r.notify.at ?? "09:00").split(":").map(Number), t = new Date(now); t.setHours(h || 0, m || 0, 0, 0); if (t.getTime() <= now) t.setDate(t.getDate() + 1); notify = { id: `${block}:${button}`, title: r.notify.title ?? btn.label, body: r.notify.body ?? String(b.child_database.title ?? ""), at: `${dayOf(t.getTime())}T${pad2(t.getHours())}:${pad2(t.getMinutes())}`, ...(r.notify.repeat ? { repeat: r.notify.repeat } : {}) }; }
    return { ...b, child_database: { ...b.child_database, database: r.db } } as Block;
  });
  return { children: next, open, notify };
}

/** The automations that are due today, run on every note's databases; each is stamped so a restart never repeats it. A first sight only stamps (nothing runs on a brand new page). */
export function runDaily(notes: readonly unknown[], now = Date.now()): unknown[] {
  const today = dayOf(now);
  let moved = false;
  const out = notes.map((n) => {
    const note = n as Rec & { children?: Block[] };
    if (!note || typeof note !== "object" || !Array.isArray(note.children)) return n;
    const next = mapBlocks(note.children, (b) => {
      if (!isDb(b) || !Array.isArray(b.child_database.automations) || !b.child_database.automations.length) return b;
      let db = b.child_database.database, ch = false;
      const autos = (b.child_database.automations as Auto[]).map((a) => {
        if (a.last === today) return a;
        const n0 = a.last ? gap(a.last, today) : 0, every = a.every ?? "day", due = a.last ? (every === "day" ? n0 >= 1 : every === "week" ? n0 >= 7 : today >= utcDay(step(Date.parse(a.last), "month", 1))) : false;
        if (n0 > 0 && !due) return a; // not its turn yet: the days since it last ran go on counting
        ch = true;
        if (due) for (let k = 0; k < (every === "day" ? Math.min(n0, 2) : 1); k++) db = apply(db, a.do, now).db;
        return { ...a, last: today };
      });
      return ch ? ({ ...b, child_database: { ...b.child_database, database: db, automations: autos } } as Block) : b;
    });
    if (next === note.children) return n;
    moved = true;
    return { ...note, children: next };
  });
  return moved ? out : (notes as unknown[]);
}
export type { Page };
