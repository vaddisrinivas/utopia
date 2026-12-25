// @no-shell
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { openForm } from "@utopia/runtime/newForm";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const load = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8")));
type Data = { draft: Record<string, unknown>; ui: Record<string, unknown>; expenses: { name: string; date: string }[] };
const open = (p: UtopiaPackage, data?: object) => new AppRuntime(p, data as never, { native: async () => undefined, toast: () => undefined });
const tap = (rt: AppRuntime, name: string) => rt.onAction({ action: { name, context: {} } } as never);
const today = () => new Date().toLocaleDateString("en-CA");

it("Money: an expense saved from the form's own address has today's date, so the month counts it", async () => {
  const rt = open(load("money.utopia.json")), data = () => rt.data as unknown as Data;
  await rt.run(openForm(rt.pkg, "add") as never, {});
  expect(rt.current).toBe("add");
  await rt.run([{ set: "/draft/amount", to: "12" }, { set: "/draft/name", to: "Tea" }, { set: "/draft/cat", to: ["Food"] }] as never, {});
  await tap(rt, "save");
  expect(data().expenses.find((r) => r.name === "Tea")?.date).toBe(today());
});

it("a form already begun, or one editing a row, keeps what it holds", async () => {
  const p = load("money.utopia.json"), rt = open(p), data = () => rt.data as unknown as Data;
  await tap(rt, "new");
  await rt.run([{ set: "/draft/amount", to: "7" }, { set: "/draft/date", to: "2026-01-02" }] as never, {});
  await rt.run(openForm(p, "add") as never, {});
  expect(data().draft).toMatchObject({ amount: "7", date: "2026-01-02" });
  await rt.run([{ set: "/ui/editing", to: "x1" }, { set: "/draft/date", to: "" }] as never, {});
  await rt.run(openForm(p, "add", rt.stack) as never, {});
  expect(data().draft.date ?? "").toBe("");
});

it("in every app the address of its + form starts a new row after an edit left with Back, and goes back to an edit it was left in", async () => {
  const wrong: string[] = [];
  let forms = 0;
  for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) {
    const p = load(f), a = (p.utopia.actions ?? {}) as Record<string, Record<string, unknown>[]>, to = a.new?.at(-1)?.go;
    if (typeof to !== "string" || !JSON.stringify(a.edit ?? 0).includes('{"set":"/ui/editing","to":{') || !JSON.stringify(a.new).includes('"/ui/editing"')) continue;
    const list = Object.entries((open(p).data ?? {}) as Record<string, { id?: string }[]>).find(([k, l]) => !/^(ui|view|draft|\$.*)$/.test(k) && Array.isArray(l) && l[0]?.id && JSON.stringify(a.save ?? 0).includes(`"/${k}"`));
    if (!list) continue;
    for (const left of ["Back", "in the edit"]) {
      const rt = open(p), row = list[1][0], d = () => rt.data as unknown as Data;
      await rt.run([{ set: "/ui/open", to: row.id }] as never, {});
      await rt.call("edit", row as never);
      if (!d().ui.editing) continue;
      if (left === "Back") await rt.run([{ back: true }], {});
      const stack = rt.stack, draft = JSON.stringify(d().draft);
      forms++;
      rt.stack = [stack[0]];
      await rt.run(openForm(p, to, left === "Back" ? [] : stack) as never, {});
      if (left === "Back" ? d().ui.editing || rt.current !== to : d().ui.editing !== row.id || rt.current !== stack.at(-1) || JSON.stringify(d().draft) !== draft) wrong.push(`${p.utopia.id} ${left}`);
    }
  }
  expect(wrong).toEqual([]);
  expect(forms).toBeGreaterThan(1700);
}, 240_000);

it("in every app a form opened by its address starts with the dates its + button gives", async () => {
  const wrong: string[] = [];
  let forms = 0;
  for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) {
    const p = load(f);
    for (const [name, ops] of Object.entries((p.utopia.actions ?? {}) as Record<string, Record<string, unknown>[]>)) {
      const dates = Array.isArray(ops) ? ops.filter((o) => typeof o.set === "string" && o.set.startsWith("/draft/") && JSON.stringify(o.to) === '{"@call":"today","args":{}}') : [];
      if (!dates.length || typeof ops.at(-1)?.go !== "string" || JSON.stringify(ops).includes("/$event")) continue;
      forms++;
      const rt = open(p), go = ops.at(-1)!.go as string;
      await rt.run(openForm(p, go) as never, {});
      for (const o of dates) if (!String(o.set).split("/").slice(1).reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], rt.data)) wrong.push(`${p.utopia.id} ${name} ${String(o.set)}`);
    }
  }
  expect(forms).toBeGreaterThan(300);
  expect(wrong).toEqual([]);
}, 240_000);
