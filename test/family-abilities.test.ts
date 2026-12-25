// What an app could do on the phone in 2.8.7 it still can: the home, notes and tasks apps that had lost the reminder and "Add to calendar".
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { useCatalog, type Variant } from "../scripts/lib/familygen.mjs";
import { make, open, shipped } from "./support/families";

const J = (f: string) => JSON.parse(readFileSync(f, "utf8"));
useCatalog({ part: (id) => J(`catalog/parts/${id}.json`), template: (f) => J(`catalog/families/${f}.template.json`) });
const lent = (family: string, more: Partial<Variant> = {}) => make({
  family, id: "t-app", name: "Test", icon: "home", color: "#446688", desc: "For a test.", item: "entry", items: "entries", seed: [],
  fields: [{ key: "what", label: "What", type: "text" }, { key: "back", label: "Date", type: "date" }], ...more,
} as Variant);

it.each(["home", "notes", "tasks"])("%s: leaving the reminder out does not take it away", async (family) => {
  const a = open(lent(family, { omit: ["remind"] }));
  a.set("/draft", { what: "Ladder", back: "2099-01-02", remind: true });
  await a.act("save");
  await a.act("calendar", { title: "Ladder", at: "2099-01-02" });
  expect(a.native.map(([k]) => k)).toEqual(expect.arrayContaining(["notify", "addEvent"]));
});
it.each(["key-lending", "smoke-alarms", "journal-one-line", "waiting-on"])("%s has its calendar button and its reminder box", (id) => {
  const screens = JSON.stringify(shipped(id).messages);
  expect([screens.includes('"f_cal"'), screens.includes('"f_remind"')]).toEqual([true, true]);
});
it("a fact is spoken into its own field; a book's code finds the title; the 3D views are there", async () => {
  const a = open(shipped("quizzard-facts"));
  await a.act("say_title");
  expect(a.native[0][0]).toBe("dictate");
  expect(JSON.stringify(shipped("book-quotes"))).toContain("openlibrary.org/isbn/");
  for (const id of ["home-repairs", "solar-output", "waiting-on"]) expect(JSON.stringify(shipped(id).messages)).toContain('"Scene3D"');
});
