// @vitest-environment node
// Money: amounts typed with a comma are accepted; no budget set never reads as over budget.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { basicFunctions, failingChecks, ROOT_SCOPE } from "@utopia/a2ui";
import { utopiaFunctions } from "@utopia/runtime/functions";
import { openForm } from "@utopia/runtime/newForm";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";

type Def = Record<string, unknown> & { "@checks"?: { message?: string }[] };
const pkg = parsePackage(JSON.parse(readFileSync("apps/money.utopia.json", "utf8")));
const fields = pkg.messages.flatMap((m) => ("createSurface" in m ? (m.createSurface as unknown as { components: Def[] }).components : [])).filter((c) => c["@checks"]?.[0]?.message === "Enter a number");
const refused = (text: string) => fields.filter((f) => {
  const data = (f.value as { "@path": string })["@path"].split("/").slice(1).reduceRight<unknown>((v, k) => ({ [k]: v }), text);
  return failingChecks(f["@checks"], { data, scope: ROOT_SCOPE, functions: { ...basicFunctions, ...utopiaFunctions } } as never).length > 0;
}).length;

it("every amount field takes a comma or a grouped amount, and still refuses words", async () => {
  await loadTypes(pkg); // the shell does this when an app opens
  expect(fields.length).toBeGreaterThan(4);
  expect(["12,50", "1,234.50", "1.234,50", "12.50", "12 apples", "-3"].map(refused)).toEqual([0, 0, 0, 0, fields.length, fields.length]);
});

const save = async (amount: string, budgets?: unknown[]) => {
  const said: unknown[] = [];
  const rt = new AppRuntime(pkg, undefined as never, { native: async () => undefined, toast: (t: unknown) => void said.push(t) });
  if (budgets) await rt.run([{ set: "/budgets", to: budgets }] as never, {});
  await rt.run(openForm(rt.pkg, "add") as never, {});
  await rt.run([{ set: "/draft/amount", to: amount }, { set: "/draft/name", to: "Tea" }, { set: "/draft/cat", to: ["Food"] }] as never, {});
  await rt.onAction({ action: { name: "save", context: {} } } as never);
  return { rt, said, row: (rt.data as unknown as { expenses: { name: string; amount: unknown }[] }).expenses.find((r) => r.name === "Tea") };
};

it("saves 12,50 as 12.5 and 1,234.50 as 1234.5", async () => {
  expect((await save("12,50")).row?.amount).toBe(12.5);
  expect((await save("1,234.50")).row?.amount).toBe(1234.5);
});

it("says nothing about a budget when none is set, and still warns when one is passed", async () => {
  expect(JSON.stringify((await save("12", [])).said)).not.toContain("budget");
  expect(JSON.stringify((await save("12", [{ cat: "Food", limit: 5 }])).said)).toContain("over budget");
});
