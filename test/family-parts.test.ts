// The parts hundreds of apps share, held to what they promise in every app that has them: a reminder stays asked for, and a repeating item comes round.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { preloadLibs } from "@utopia/util/lazyLib";

const apps = new Map<string, any>();
beforeAll(async () => { await preloadLibs(); for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) apps.set(f.replace(".utopia.json", ""), parsePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8")))); }, 120_000);
const open = (id: string, sent: any[] = [], saved?: unknown) => new AppRuntime(apps.get(id) as UtopiaPackage, saved as never, { save: () => undefined, native: async (kind: string, args: unknown) => { if (kind === "notify" && (args as any)?.at) sent.push(args); } } as never, true);
const fill = (rt: AppRuntime, draft: Record<string, unknown>) => rt.run(Object.entries(draft).map(([k, v]) => ({ set: `/draft/${k}`, to: v })) as never, {});

it("'Remind me' is kept with the entry, and a changed date moves the reminder", async () => {
  const bad: string[] = []; let n = 0;
  for (const [id, p] of apps) {
    const a = p.utopia.actions ?? {}, all = JSON.stringify(a), at = (/"at":\{"@path":"\/draft\/((?!at")\w+)"\}/.exec(all) ?? /"at":\{"@path":"\/draft\/(\w+)"\}/.exec(all))?.[1]; // an entry's start time is often called "at" too: the date first
    if (!all.includes('"/draft/remind"') || !at || !a.save || !a.edit) continue;
    const title = /"isEmpty","args":\{"value":\{"@path":"\/draft\/(\w+)"\}/.exec(JSON.stringify(a.save))?.[1];
    const list = /"(?:add|path)":"\/([^"/]+)"/.exec(JSON.stringify(a.save))?.[1];
    if (!title || !list) { bad.push(`${id}: cannot tell its title or list`); continue; }
    n++;
    const sent: any[] = [], rt = open(id, sent), rows = () => (rt.data as any)[list] as any[];
    const name = title === at ? "2099-01-15" : "Test due"; // a streak is named by its day, so its reminder's name moves with the date (open: the old one stays)
    await fill(rt, { [title]: name, [at]: "2099-01-15", remind: true });
    await rt.run(a.save, {});
    const row = rows()?.find((r) => r[title] === name);
    if (row?.remind !== true) { bad.push(`${id}: the tick is not saved`); continue; }
    await rt.run([{ set: "/ui/open", to: row.id }] as never, {}); // some forms open from the card that is open
    await rt.run(a.edit.filter((o: any) => !o.go), { id: row.id });
    if ((rt.data as any).draft.remind !== true) { bad.push(`${id}: unticked on reopening`); continue; }
    await fill(rt, { [at]: "2099-02-20" });
    await rt.run(a.save, {});
    if (id === "plant-watering") continue; // its reminder is for the next watering, worked out from the last one, under the plant's own id
    const [first, second] = sent;
    if (sent.length !== 2 || !String(second.at).startsWith("2099-02-20") || !first.id || (title !== at && first.id !== second.id)) bad.push(`${id}: the reminder did not move ${JSON.stringify(sent.map((s) => [s.id, s.at]))}`);
  }
  expect(n).toBeGreaterThan(500);
  expect({ count: bad.length, first: bad.slice(0, 12) }).toEqual({ count: 0, first: [] });
}, 600_000);

it("an entry saved before the tick was kept can still be edited", async () => {
  for (const id of ["chore-wheel", "fit-active-minutes"]) {
    const a = apps.get(id).utopia.actions, list = /"(?:add|path)":"\/([^"/]+)"/.exec(JSON.stringify(a.save))![1];
    const title = "name", rt = open(id, [], { [list]: [{ id: "old", name: "Test old", date: "2099-01-15" }] });
    await rt.run(a.edit.filter((o: any) => !o.go), { id: "old" });
    await fill(rt, { [title]: "Test edited" });
    await rt.run(a.save, {});
    expect((rt.data as any)[list][0][title], id).toBe("Test edited");
  }
});

// a list says how often it comes round in a field: "repeat" or "freq" (a choice), or "every" (a number of months)
const every = (id: string) => {
  for (const f of [`specs/apps/${id}.spec.json`, ...readdirSync("catalog/variants").map((d) => `catalog/variants/${d}/${id}.json`)]) {
    let s: any; try { s = JSON.parse(readFileSync(f, "utf8")); } catch { continue; }
    const fields: any[] = (s.variant ?? s).fields ?? [];
    const often = fields.find((x) => (["repeat", "freq"].includes(x.key) && x.type === "choice") || (x.key === "every" && x.type === "number" && /^(day|week|month|year)s?$/.test(x.unit ?? "")));
    const date = fields.find((x) => x.type === "date"), bool = fields.find((x) => x.type === "bool"), title = fields.find((x) => x.type === "text");
    return often && date && bool && title ? { often, date: date.key, bool: bool.key, title: title.key } : undefined;
  }
};

const DUE: Record<string, string> = { Monthly: "2030-02-28", Weekly: "2030-02-07", Yearly: "2031-01-31" }; // not every app offers every month
it("ticking a repeating item puts the next one on the list, whatever the field is called", async () => {
  const bad: string[] = [], tried: string[] = [];
  for (const [id, p] of apps) {
    const r = every(id), a = p.utopia.actions ?? {};
    if (!r || !a.save || !a.toggle) continue;
    tried.push(id);
    const list = /"(?:add|path)":"\/([^"/]+)"/.exec(JSON.stringify(a.save))![1], rt = open(id);
    const number = r.often.type === "number", pick = Object.keys(DUE).find((o) => r.often.options?.includes(o))!, rows = () => (rt.data as any)[list] as any[];
    await fill(rt, { [r.title]: "Test again", [r.date]: "2030-01-31", [r.often.key]: number ? 3 : [pick] });
    await rt.run(a.save, {});
    const row = rows().find((x) => x[r.title] === "Test again");
    await rt.run(a.toggle, { id: row.id, v: false });
    const next = rows().find((x) => x[r.title] === "Test again" && x[r.bool] === false);
    const due = number ? "2030-04-30" : DUE[pick];
    if (next?.[r.date] !== due) bad.push(`${id}: next is ${next?.[r.date] ?? "missing"}, not ${due}`);
    await rt.run(a.toggle, { id: row.id, v: true }); await rt.run(a.toggle, { id: row.id, v: false });
    if (rows().filter((x) => x[r.title] === "Test again").length > 2) bad.push(`${id}: ticking again adds another`);
  }
  expect(tried).toEqual(expect.arrayContaining(["cleaning-rota", "maintenance-log", "chore-wheel"]));
  expect(bad).toEqual([]);
}, 120_000);

it("keeps every workspace template people could pick", () => {
  for (const id of ["ws-date-number-select-title", "ws-date-number-text3-title", "ws-date-title", "ws-select-text2-title", "ws-select2-title"])
    expect(existsSync(`templates/workspace/${id}.utopia.json`), id).toBe(true);
});
