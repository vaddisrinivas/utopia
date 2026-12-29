// Notion export <-> Notes pages (ADR 0073 §8: Notion import and export land inside Notes). A Notion page becomes a note (its blocks are the note's blocks, verbatim); a Notion database becomes a
// note holding a database block (schema, rows and its views); a note goes back out as a Notion page, and each database block as a Notion database. Pure; the shell's Notion screen calls it.
import { make, plainOf } from "./editor";
import type { NotionExport, ViewSpec } from "./convert";
import type { Block, Database, Page, RichText } from "./notion";
import { mdToBlocks, blocksToMd } from "./noteMd";
import { VIEW_TYPES, type View, type ViewType } from "./notionEdit";
import { newId } from "@utopia/util/id";

type Row = Record<string, unknown> & { id: string; title?: string; icon?: string; children?: Block[]; body?: string; trashed?: boolean };
type Check = { page?: string; text?: string; done?: boolean };
const titleOf = (p: Page) => plainOf(((Object.values(p.properties).find((v) => v.type === "title") as { title?: RichText } | undefined)?.title) ?? []);
const kindOf = (t: string): ViewType => (VIEW_TYPES.find((v) => v === t.replace(/View$/, "").toLowerCase()) ?? "table");
const viewOf = (v: ViewSpec, i: number): View => ({ id: `v${i + 1}`, name: v.name, type: kindOf(v.type), ...((v.props ?? {}) as object) });
const stamp = () => new Date().toISOString();
const base = (id: string, title: string, icon: string, children: Block[], from?: Page): Row => ({ id, icon, title, body: blocksToMd(children), children, tags: [], pinned: false, locked: false, photo: "", remind: "", updated: from?.last_edited_time || stamp(), created: from?.created_time || stamp(), folder: "", color: "", sketch: "", archived: false, trashed: false, parent: "" });

/** The notes a Notion export makes: one per page, one per database. `taken` ids are not reused. */
export function notionToNotes(x: NotionExport, taken: ReadonlySet<string> = new Set()): Row[] {
  const fresh = (id: string) => (taken.has(id) ? newId() : id);
  return [
    ...x.pages.map((p) => base(fresh(p.id), titleOf(p), p.icon?.type === "emoji" ? p.icon.emoji : "", structuredClone(p.children ?? []), p)),
    ...x.databases.map(({ database, rows, views }) => {
      const b = { ...make("child_database"), child_database: { title: plainOf(database.title), views: (views ?? [{ name: "Table", type: "TableView" as const }]).map(viewOf), database: { schema: structuredClone(database), rows: structuredClone(rows) } } } as unknown as Block;
      return base(fresh(database.id), plainOf(database.title) || "Untitled", database.icon?.type === "emoji" ? database.icon.emoji : "🗄️", [b]);
    }),
  ];
}

const rt = (s: string): RichText => (s ? [{ type: "text", text: { content: s, link: null }, plain_text: s, href: null }] : []);
/** The Notion export of some notes: each note (not in the Trash, not locked) a page with its checklist (`checks`) below, each database block in it a database. */
export function notesToNotion(rows: readonly Row[], checks: readonly Check[] = []): NotionExport {
  const out: NotionExport = { databases: [], pages: [] };
  for (const r of rows.filter((x) => !x.trashed && !x.locked)) {
    const children = Array.isArray(r.children) ? (structuredClone(r.children) as Block[]) : mdToBlocks(String(r.body ?? ""));
    const dbs = children.filter((b) => (b.type as string) === "child_database");
    for (const b of dbs) {
      const c = (b as unknown as { child_database: { title: string; views: View[]; database: { schema: Database; rows: Page[] } } }).child_database;
      out.databases.push({ database: c.database.schema, rows: c.database.rows, views: c.views.map((v) => ({ name: v.name, type: `${v.type[0].toUpperCase()}${v.type.slice(1)}View` as ViewSpec["type"], props: { groupBy: v.groupBy, dateProperty: v.dateProperty } })) });
    }
    out.pages.push({ object: "page", id: r.id, ...(r.icon ? { icon: { type: "emoji", emoji: r.icon } } : {}), properties: { title: { id: "title", type: "title", title: rt(String(r.title ?? "")) } }, children: [...children.filter((b) => !dbs.includes(b)), ...checks.filter((c) => c.page === r.id).map((c) => ({ object: "block", type: "to_do", to_do: { rich_text: rt(String(c.text ?? "")), checked: c.done === true } }) as unknown as Block)] });
  }
  return out;
}
