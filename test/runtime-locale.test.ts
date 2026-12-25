// RUN-6: a bank file and a typed line are read in the person's language; formulas keep counting with plain digits.
import { afterEach, expect, it } from "vitest";
import { hook } from "@utopia/util/say";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parsePackage } from "@utopia/runtime/package";
import { readFileSync } from "node:fs";

const was = hook.speechTag;
afterEach(() => void (hook.speechTag = was));
const base = parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8")));
const open = (tag: string) => {
  hook.speechTag = () => tag;
  const computed = {
    "/x/rows": { "@call": "statement", args: { text: "Date,Description,Amount\n03/04/2026,Tea,-5\n05/06/2026,Bread,-3" } },
    "/x/todo": { "@call": "parseText", args: { text: "Zahnarzt morgen", fields: ["title", "due"] } },
    "/x/day": { "@call": "formatDate", args: { value: "2026-04-03", format: "d" } },
  };
  return new AppRuntime({ ...base, utopia: { ...base.utopia, computed } } as never, undefined, {}).data.x as { rows: { date: string }[]; todo: { due?: string }; day: string };
};
it("German: day first, and 'morgen' is a date", () => {
  const x = open("de-DE");
  expect(x.rows.map((r) => r.date).sort()).toEqual(["2026-04-03", "2026-06-05"]);
  expect(x.todo.due).toMatch(/^\d{4}-/);
});
it("US English stays month first", () => expect(open("en-US").rows.map((r) => r.date).sort()).toEqual(["2026-03-04", "2026-05-06"]));
it("Marathi: a formula's day is still a plain number", () => expect(open("mr-IN").day).toBe("3"));
