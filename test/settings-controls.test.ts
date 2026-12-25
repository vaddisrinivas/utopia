// @no-shell
// A setting an app reads can be changed: by its settings page, a control on a screen, or an action. And the new controls do what they say.
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { initialData, optionsOf, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

type Row = Record<string, unknown>;
const pkg = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const open = (id: string, change: Row = {}) => {
  const p = pkg(id), data = initialData(p) as Row;
  return new AppRuntime(p, { ...data, settings: { ...(data.settings as Row), ...change } } as never, { save: () => undefined, toast: () => undefined, native: async () => undefined });
};
const rows = (rt: AppRuntime, path: string) => (rt.read(path) ?? []) as Row[];

/** Paths something can write: a control's own value, or an op. */
const written = (o: unknown, out: Set<string>): Set<string> => {
  if (Array.isArray(o)) for (const v of o) written(v, out);
  else if (o && typeof o === "object") {
    const r = o as Row, bound = (r.value as Row | undefined)?.["@path"];
    if (typeof r.component === "string" && typeof bound === "string") out.add(bound);
    for (const k of ["set", "toggle", "inc", "patch", "into"]) if (typeof r[k] === "string") out.add(r[k] as string);
    for (const v of Object.values(r)) written(v, out);
  }
  return out;
};
it("every setting an app reads has a control", () => {
  const dead: string[] = [];
  for (const file of readdirSync("apps").filter((f) => f.endsWith(".utopia.json"))) {
    const p = pkg(file.replace(".utopia.json", "")), can = written([p.utopia.actions, p.messages], new Set(optionsOf(p).map((f) => f.path))), all = JSON.stringify([p.utopia, p.messages]);
    if (can.has("/settings")) continue;
    for (const k of Object.keys(((initialData(p) as Row).settings as Row) ?? {})) if (all.includes(`"@path":"/settings/${k}"`) || all.includes(`\${/settings/${k}}`)) if (!can.has(`/settings/${k}`)) dead.push(`${p.utopia.id}: ${k}`);
  }
  expect(dead).toEqual([]);
});
it("Split Bills: a new name goes into new groups; you stay who you were in the old ones", async () => {
  const rt = open("split-bills", { me: "Asha", split: "percent" });
  expect(rt.read("/view/me")).toBe("Me");
  await rt.call("new");
  expect(rows(rt, "/draft/rows").reduce((n, r) => n + Number(r.w), 0)).toBeCloseTo(100, 0);
  await rt.call("group_new"); rt.write("/gdraft/name", "Hut"); await rt.call("group_save");
  expect([rt.read("/view/grp"), rt.read("/view/me")]).toEqual(["Hut", "Asha"]);
  expect(rows(rt, "/view/members").map((m) => m.value)).toEqual(["Asha"]);
});
it("Split Bills: a group's new name keeps its people", async () => {
  const rt = open("split-bills"), g = rows(rt, "/groups")[0], of = () => rows(rt, "/people").filter((p) => p.group === g.value).map((p) => p.value), was = of();
  await rt.call("group_edit", { id: g.id }); rt.write("/gdraft/name", "Another name"); await rt.call("group_save");
  expect(of()).toEqual(was);
  expect(rows(rt, "/people").filter((p) => p.group === "Another name")).toEqual([]);
});
it("My Day: the list for new tasks can be picked, and follows a new name", async () => {
  const rt = open("my-day"), [a, b] = rows(rt, "/projects").filter((p) => p.name !== rt.read("/settings/defaultList"));
  await rt.call("proj_edit", { id: a.id }); await rt.call("proj_save");
  expect(rt.read("/settings/defaultList")).toBe("Personal");
  await rt.call("proj_edit", { id: b.id }); rt.write("/ui/pdef", true); await rt.call("proj_save");
  expect(rt.read("/settings/defaultList")).toBe(b.name);
  await rt.call("proj_edit", { id: b.id }); rt.write("/pdraft/name", "Renamed"); await rt.call("proj_save");
  expect(rt.read("/settings/defaultList")).toBe("Renamed");
  await rt.call("proj_new"); rt.write("/pdraft/name", "One more"); await rt.call("proj_save");
  expect(rt.read("/settings/defaultList")).toBe("Renamed");
});
it("Learning Lab: a new name for yourself keeps your progress", async () => {
  const rt = open("learning-lab"), me = rows(rt, "/students").find((s) => s.name === rt.read("/view/me"))!, done = rows(rt, "/reviews").filter((r) => r.student === me.name).length;
  await rt.call("edit_student", { id: me.id }); rt.write("/draft/student/name", "Asha"); await rt.call("save_student");
  expect(rt.read("/view/me")).toBe("Asha");
  expect(rows(rt, "/reviews").filter((r) => r.student === "Asha")).toHaveLength(done);
});
