// Cross-database views, date reminders and Home widgets over Notes' databases (ADR 0073, N3). A linked view is a saved question ("every item due today, from every database")
// answered live from the notes' own databases, so it is never a copy: ticking an item there ticks it where it lives. Pure.
import type { Block, Page, PropertySchema } from "./notion";
import { dayOf, tokens } from "./notionAct";
import { setCell } from "./notionEdit";
import { rollup } from "./notionCalc";
import { isDb, mapBlocks, walk, type DbBlock, type Rec } from "./notionTree";
import { passes, plain } from "./notionView";

export type Linked = {
  id: string; name: string;
  /** Which databases: `"*"` (all), or titles / ids. */
  sources?: "*" | string[];
  /** Which dates: today, overdue (before today, not done), week (today to 7 days on), upcoming (after today), all. */
  when?: "today" | "overdue" | "week" | "upcoming" | "all";
  /** Date property names tried first in each database (else its first date property). */
  prefer?: string[];
  /** A Notion filter over each database's own properties, as well. */
  filter?: Rec;
  /** Keep ticked-off items in the list (struck out). */
  done?: boolean;
};
export type LinkRow = { id: string; title: string; day: string; time: string; done: boolean; doneable: boolean; note: string; noteTitle: string; block: string; db: string; source: string; late: boolean };
const DONE = /^(done|completed|complete|checked|finished)/i;
const dayPart = (s: string | undefined | null) => (s ? s.slice(0, 10) : "");
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return dayOf(x.getTime()); };
const titleOfRow = (db: DbBlock["child_database"]["database"], p: Page) => { const t = Object.values(db.schema.properties).find((s) => s.type === "title"); const v = t ? p.properties[t.name] : undefined; return v?.type === "title" ? plain(v.title) : ""; };
/** The property that says an item is done: a checkbox called Done (or similar), else a status (Done / Complete). */
export const doneProp = (props: Record<string, PropertySchema>): PropertySchema | undefined => Object.values(props).find((s) => s.type === "checkbox" && DONE.test(s.name)) ?? Object.values(props).find((s) => s.type === "status");
const isDone = (p: Page, s: PropertySchema | undefined) => { const v = s ? p.properties[s.name] : undefined; return v?.type === "checkbox" ? v.checkbox : v?.type === "status" ? /^(done|complete|completed)$/i.test(v.status?.name ?? "") : false; };

const matches = (b: DbBlock, id: string, sources: Linked["sources"]) => sources === undefined || sources === "*" || sources.some((s) => { const k = s.toLowerCase(); return k === b.id.toLowerCase() || k === String(b.child_database.title ?? "").toLowerCase() || k === (b.child_database.database.schema.id ?? "").toLowerCase() || k === id.toLowerCase(); });

/** A deleted or locked note's rows show only in the note. */
const shows = (n: Rec | undefined) => !!n && Array.isArray(n.children) && !n.trashed && !n.locked;
/** The items a linked view shows, soonest first, undone before done. */
export function linked(notes: readonly unknown[], spec: Linked, now = Date.now()): LinkRow[] {
  const today = dayOf(now), week = addDays(today, 7), out: LinkRow[] = [];
  for (const n of notes) {
    const note = n as Rec & { id?: string; title?: string; children?: Block[] };
    if (!shows(note)) continue;
    for (const b of walk(note.children)) {
      if (!isDb(b) || !matches(b, String(note.id ?? ""), spec.sources)) continue;
      const db = b.child_database.database, props = Object.values(db.schema.properties), dateP = (spec.prefer ?? []).map((k) => db.schema.properties[k]).find((s) => s?.type === "date") ?? props.find((s) => s.type === "date");
      if (!dateP) continue;
      const dp = doneProp(db.schema.properties);
      for (const p of db.rows) {
        const dv = p.properties[dateP.name];
        if (!dv || dv.type !== "date" || !dv.date) continue;
        const start = dayPart(dv.date.start), end = dayPart(dv.date.end) || start, done = isDone(p, dp);
        const ok = spec.when === "today" ? start <= today && today <= end : spec.when === "overdue" ? end < today && !done : spec.when === "week" ? end >= today && start <= week : spec.when === "upcoming" ? start > today : true;
        if (!ok || (done && !spec.done) || !passes(p, spec.filter)) continue;
        out.push({ id: p.id, title: titleOfRow(db, p), day: start, time: dv.date.start.length > 10 ? dv.date.start.slice(11, 16) : "", done, doneable: !!dp, note: String(note.id ?? ""), noteTitle: String(note.title ?? ""), block: b.id, db: String(b.child_database.title ?? ""), source: `${String(note.title ?? "")}${b.child_database.title && b.child_database.title !== note.title ? ` · ${String(b.child_database.title)}` : ""}`, late: end < today && !done });
      }
    }
  }
  return out.sort((a, b) => Number(a.done) - Number(b.done) || (a.day + a.time < b.day + b.time ? -1 : a.day + a.time > b.day + b.time ? 1 : a.title < b.title ? -1 : 1));
}
/** Ticking an item in a linked view: its row, in the database it lives in, becomes done (or not done again). */
export function tick(children: Block[], block: string, row: string, now = Date.now()): Block[] {
  return mapBlocks(children, (b) => {
    if (b.id !== block || !isDb(b)) return b;
    const db = b.child_database.database, dp = doneProp(db.schema.properties);
    if (!dp) return b;
    const rows = db.rows.map((p) => {
      if (p.id !== row) return p;
      const v = p.properties[dp.name], now_ = new Date(now).toISOString();
      if (dp.type === "checkbox") return setCell(p, dp, !(v?.type === "checkbox" && v.checkbox), now_);
      const opts = (dp as unknown as { status: { options: { name: string }[] } }).status.options.map((o) => o.name), isD = isDone(p, dp);
      return setCell(p, dp, isD ? (opts.find((o) => !/^(done|complete|completed)$/i.test(o)) ?? "") : (opts.find((o) => /^(done|complete|completed)$/i.test(o)) ?? "Done"), now_);
    });
    return { ...b, child_database: { ...b.child_database, database: { ...db, rows } } } as Block;
  });
}

// ---------- reminders on date properties ----------
/** `reminders: [{property: "Due", at: "09:00", lead: 1}]` on a database block: a notification at `at` on that date (`lead` days before). */
export type Remind = { property: string; at?: string; lead?: number };
/** `id`: a list when it cancels (all at once: a call each would run into the 10 notifications a minute). */
export type Due = { id: string | string[]; title: string; body: string; at: string; cancel: boolean; note: string };
type RemindNote = Rec & { id?: string; title?: string; children?: Block[]; trashed?: boolean; locked?: boolean; demo?: boolean };
/** Kept off the lock screen: a locked note's rows, the Trash, and demo rows (R6). */
const quiet = (n: RemindNote) => !!n.trashed || !!n.locked || n.demo === true;
const whenOf = (start: string, r: Remind) => ({ day: addDays(dayPart(start), -(r.lead ?? 0)), time: start.length > 10 && !r.lead ? start.slice(11, 16) : (r.at ?? "09:00") });
/** One row's reminder: none for a day gone by; to cancel when it is done, has no date (cleared, or the property is gone), or its note is quiet. */
function dueOf(note: RemindNote, b: DbBlock, r: Remind, p: Page, dp: ReturnType<typeof doneProp>, today: string): (Due & { id: string }) | undefined {
  const dv = p.properties[r.property], start = dv?.type === "date" ? dv.date?.start : undefined, base = { id: `${b.id}:${p.id}:${r.property}`, note: String(note.id ?? "") };
  if (!start) return { ...base, title: "", body: "", at: "", cancel: true };
  const { day, time } = whenOf(start, r), cancel = isDone(p, dp) || quiet(note);
  if (day < today) return undefined;
  return { ...base, title: titleOfRow(b.child_database.database, p) || "Untitled", body: String(b.child_database.title ?? note.title ?? ""), at: cancel ? "" : `${day}T${time}`, cancel };
}
/** The 8 soonest reminders the notes' databases ask for, after one entry that cancels every one no longer wanted. The same id always replaces the same reminder. */
export function reminders(notes: readonly unknown[], now = Date.now()): Due[] {
  const out: Due[] = [], off: string[] = [], today = dayOf(now);
  for (const n of notes) {
    const note = n as RemindNote;
    if (!note || !Array.isArray(note.children)) continue;
    for (const b of walk(note.children)) {
      const rem = isDb(b) ? (b.child_database.reminders as Remind[] | undefined) : undefined;
      if (!isDb(b) || !Array.isArray(rem)) continue;
      const db = b.child_database.database, dp = doneProp(db.schema.properties);
      for (const r of rem) for (const p of db.rows) {
        const due = dueOf(note, b, r, p, dp, today);
        if (due?.cancel) off.push(due.id); else if (due) out.push(due);
      }
    }
  }
  const gone: Due[] = off.length ? [{ id: off, title: "", body: "", at: "", cancel: true, note: "" }] : [];
  return [...gone, ...out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(0, 8)];
}

// ---------- Home widgets from a database ----------
/** `widget: {label?, when?}` on a database block puts its items due today (or `when`) on the Home widget. */
export type Widget = { label?: string; when?: Linked["when"]; /** list the items not done yet, whatever their date (a habit list has no dates) */ pending?: boolean };
export function widgetRows(notes: readonly unknown[], now = Date.now()): { title: string; db: string; day: string }[] {
  const out: { title: string; db: string; day: string }[] = [];
  for (const n of notes) {
    const note = n as Rec & { children?: Block[] };
    if (!shows(note)) continue;
    for (const b of walk(note.children)) {
      const w = isDb(b) ? (b.child_database.widget as Widget | undefined) : undefined;
      if (!isDb(b) || !w) continue;
      if (w.pending) { const db = b.child_database.database, dp = doneProp(db.schema.properties); out.push(...db.rows.filter((p) => !isDone(p, dp)).map((p) => ({ title: titleOfRow(db, p), db: String(b.child_database.title ?? ""), day: "" }))); }
      else out.push(...linked([{ ...note, children: [b] }], { id: b.id, name: w.label ?? "", when: w.when ?? "today", sources: "*" }, now).map((r) => ({ title: r.title, db: r.db, day: r.day })));
    }
  }
  return out;
}

// ---------- numbers on a page ----------
/** `stats: [{label: "Spent", fn: "sum", property: "Cost", where?}]` on a database block: the totals a page shows above itself. `fn` is any rollup function (count, sum, average, min, max, percent_checked...) or `streak` (days in a row, up to today, with a date in `property`). */
export type Stat = { label: string; fn: string; property?: string; where?: Rec };
const PERCENT = /^percent_/;
export function stats(children: Block[] | undefined, now = Date.now()): { label: string; value: number | null; text: string }[] {
  const out: { label: string; value: number | null; text: string }[] = [];
  for (const b of walk(children)) {
    const list = isDb(b) ? (b.child_database.stats as Stat[] | undefined) : undefined;
    if (!isDb(b) || !Array.isArray(list)) continue;
    const db = b.child_database.database;
    for (const st of list) {
      const rows = db.rows.filter((p) => passes(p, st.where ? tokens(st.where, now) : undefined)), vals = rows.map((p) => p.properties[st.property ?? ""]).filter((v): v is NonNullable<typeof v> => !!v);
      let value: number | null;
      if (st.fn === "streak") {
        const days = new Set(vals.flatMap((v) => (v.type === "date" && v.date ? [dayPart(v.date.start)] : []))); let day = dayOf(now), n = 0;
        if (!days.has(day)) day = addDays(day, -1);
        while (days.has(day)) { n++; day = addDays(day, -1); }
        value = n;
      } else { const r = rollup(st.fn, st.property ? vals : rows.map(() => ({ type: "checkbox", checkbox: true }) as never), rows.length); value = r && r.type === "number" ? r.number : null; }
      const shown = value === null ? "–" : PERCENT.test(st.fn) || st.fn === "percent_checked" ? `${Math.round(value * 100)}%` : String(Math.round(value * 100) / 100);
      out.push({ label: st.label, value, text: `${st.label} ${shown}` });
    }
  }
  return out;
}
