// A file imported twice, on one device and on two (journeyWorld.ts), with changes in between: each entry stands once, and what the person changed or typed stays.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { exportCsv, parseImport, withItems } from "@utopia/import/csvApp";
import { SOURCES, toImport } from "@utopia/import/index";
import { clock, cloud, device, on, pass, sync, type Dev } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
const pkg = parseV1({ name: "Tasks", description: "d", utopia: { v: 1, id: "tasks" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [{ id: "x", title: "Sample", note: "", done: false, due: "" }] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
type Row = { id: string; title: string; note?: string };
const rows = (d: Dev) => ((on(d).data("tasks") as { items?: Row[] } | undefined)?.items ?? []) as Row[], titles = (d: Dev) => rows(d).map((r) => r.title).sort();
const csv = (text: string) => parseImport(pkg, undefined, "items", text).items;
const source = (id: string, text: string) => { const s = SOURCES.find((x) => x.id === id)!; return toImport(pkg, undefined, "items", s.parse(text), s).items; };
const bring = (d: Dev, items: object[]) => { on(d).change("tasks", (now) => ({ items: withItems(now, "items", items as never, "append").items })); pass(1000); };
const FILES: Record<string, () => Record<string, unknown>[]> = {
  "a table with ids": () => csv("id,title,note\n1,Bread,brown\n2,Milk,\n3,Eggs,six\n"),
  "a calendar": () => source("ical", ["BEGIN:VCALENDAR", ...["Bread", "Milk", "Eggs"].flatMap((t, i) => ["BEGIN:VEVENT", `UID:u${i}@x`, "DTSTART:20261201T100000Z", `SUMMARY:${t}`, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n")),
  "contacts": () => source("vcard", ["Bread", "Milk", "Eggs"].map((t, i) => `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:c${i}\r\nFN:${t}\r\nTITLE:${t}\r\nEND:VCARD`).join("\r\n")),
};
let a: Dev, b: Dev, n = 0;
beforeEach(async () => { cloud.files.clear(); const code = `import ${++n} apple river stone`; a = await device("a", code); b = await device("b", code); on(a).install(pkg); on(a).save("tasks", { items: [] } as never); for (const d of [a, b, a]) await sync(d); }, 60_000);
const all = async () => { for (let i = 0; i < 3; i++) for (const d of [a, b]) await sync(d); };
const want = ["Bread", "Eggs", "Milk"], open = () => [a, b].flatMap((d) => on(d).conflicts().filter((c) => !c.done).map((c) => c.path));
for (const [name, read] of Object.entries(FILES)) {
  it(`${name}: twice here`, () => { bring(a, read()); bring(a, read()); expect(titles(a)).toEqual(want); });
  it(`${name}: on both devices before they sync`, async () => { bring(a, read()); bring(b, read()); await all(); expect([titles(a), titles(b), open()]).toEqual([want, want, []]); });
  it(`${name}: again on the other device after an entry was changed there and deleted here`, async () => {
    bring(a, read()); await all(); const [x, y] = rows(b); on(b).save("tasks", { items: rows(b).map((r) => (r.id === x!.id ? { ...r, title: "Mine" } : r)) } as never); pass(1000);
    on(a).save("tasks", { items: rows(a).filter((r) => r.id !== y!.id) } as never); pass(1000); await all(); bring(a, read()); await all();
    expect([titles(a), titles(b), open()]).toEqual([[...want.filter((t) => t !== x!.title), "Mine"].sort(), [...want.filter((t) => t !== x!.title), "Mine"].sort(), []]);
  });
}
// quarantine: srinivas until 2027-03-31: (packages/import/csvApp.ts, a choice to make): without an id column nothing tells the same row from a second one like it, so a file imported twice stands twice; our own table export has no ids either. Fix: say in the preview how many rows are here already, word for word, with "Leave those out"; not by itself, as two equal rows can both be meant. An `id` column in our export would settle the first.
it.fails("an app's own table, exported and imported again, adds nothing", () => {
  on(a).save("tasks", { items: [{ id: "p", title: "Bread", note: "brown" }, { id: "q", title: "Milk", note: "" }] } as never);
  bring(a, csv(exportCsv(pkg, on(a).data("tasks"), "items"))); expect(titles(a)).toEqual(["Bread", "Milk"]);
});
// quarantine: srinivas until 2027-03-31: the same choice as above: without an id column nothing tells the same row from a second one like it.
it.fails("a table without ids, imported twice, adds nothing the second time", () => { const file = "title,note\nBread,brown\nMilk,\nMilk,\n"; bring(a, csv(file)); bring(a, csv(file)); expect(titles(a)).toEqual(["Bread", "Milk", "Milk"]); });
