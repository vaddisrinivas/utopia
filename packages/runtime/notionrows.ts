import type { A2uiFunction } from "@utopia/a2ui";
import type { Block } from "@utopia/blocks/notion";
import { notionDb, type RowSpec } from "@utopia/blocks/notionRows";
import { buttonsOf, press, runDaily } from "@utopia/blocks/notionAct";
import { linked, reminders, stats, tick, widgetRows, type Linked } from "@utopia/blocks/notionLink";
import { w } from "@utopia/util/say";
import { dbDerive, dbFilter, dbSorts, dbTable, dbViews } from "@utopia/blocks/dbPage";
import { newId } from "@utopia/util/id";
import { syncMake, syncPaste, syncSources } from "@utopia/blocks/notionSync";

const list = (v: unknown) => (Array.isArray(v) ? v : []);
const at = (v: unknown) => (typeof v === "string" && v ? Date.parse(v) || Date.now() : Date.now());
export const notionRowFunctions: Record<string, A2uiFunction> = {
  /** The database page's own functions (blocks/dbPage.ts): what it shows (dbDerive), and the edit each control makes (views, filter, sorts, table); uid() is a fresh id. */
  dbDerive: { returnType: "any", run: (a) => dbDerive(a as never) },
  dbViews: { returnType: "any", run: (a) => dbViews(a as never) },
  dbFilter: { returnType: "any", run: (a) => dbFilter(a as never) ?? null },
  dbSorts: { returnType: "any", run: (a) => dbSorts(a as never) },
  dbTable: { returnType: "any", run: (a) => dbTable(a as never) },
  uid: { returnType: "string", run: () => newId() },
  /** A list of flat rows as a Notion database for the Notion views: notionDb(list: /wants, spec: {id, title, props: [{name, field, type, options}]}) → {schema, rows}. The list itself is untouched. */
  notionDb: { returnType: "any", run: ({ list, spec }) => notionDb(list, spec as RowSpec) },
  /** The buttons of the databases on a page: dbButtons(children) → [{block, button, label, db}]. */
  dbButtons: { returnType: "any", run: ({ children }) => buttonsOf(list(children) as Block[]).map((b) => ({ ...b, label: w(b.label) })) },
  /** A button pressed: dbPress(children, block, button, row?) → {children, open}. `open` is a note id (or ""). */
  dbPress: { returnType: "any", run: ({ children, block, button, row, now }) => { const r = press(list(children) as Block[], String(block), String(button), String(row ?? ""), at(now)); return r.notify ? { ...r, notify: { ...r.notify, title: w(String(r.notify.title)) } } : r; } },
  /** Today's automations of every database, once each: dbDaily(pages) → the notes. */
  dbDaily: { returnType: "any", run: ({ pages, now }) => runDaily(list(pages), at(now)) },
  /** The items of a linked view from every database: dbLinked(pages, spec: {sources, when, prefer, filter, done}) → rows. */
  dbLinked: { returnType: "any", run: ({ pages, spec, now }) => linked(list(pages), (spec ?? {}) as Linked, at(now)) },
  /** Tick an item of a linked view where it lives: dbTick(children, block, row) → the note's blocks. */
  dbTick: { returnType: "any", run: ({ children, block, row, now }) => tick(list(children) as Block[], String(block), String(row), at(now)) },
  /** The reminders the databases ask for: dbReminders(pages) → [{id, title, body, at, cancel}]. */
  dbReminders: { returnType: "any", run: ({ pages, now }) => reminders(list(pages), at(now)) },
  /** The items the databases put on the Home widget: dbWidget(pages) → [{title, db, day}]. */
  dbWidget: { returnType: "any", run: ({ pages, now }) => widgetRows(list(pages), at(now)) },
  /** The totals a page shows: dbStats(children) → [{label, value, text}] from each database's `stats`. */
  dbStats: { returnType: "any", run: ({ children, now }) => stats(list(children) as Block[], at(now)).map((x) => ({ ...x, text: x.text.replace(x.label, w(x.label)), label: w(x.label) })) },
  /** Synced blocks: syncMake(children, block) makes it a synced original; syncPaste(pages, note, source) → the note's blocks with a synced copy added; syncSources(pages) lists the originals. */
  syncMake: { returnType: "any", run: ({ children, block }) => syncMake(list(children) as Block[], String(block)) },
  syncPaste: { returnType: "any", run: ({ pages, note, source }) => syncPaste(list(pages), String(note), String(source)) ?? null },
  syncSources: { returnType: "any", run: ({ pages }) => syncSources(list(pages)) },
};
