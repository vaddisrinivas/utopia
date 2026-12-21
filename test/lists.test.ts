import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import habits from "../apps/habits.utopia.json";
import { forge } from "@utopia/ai/forge";
import { lint, shapeOf, typeOf, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";

const make = (dataModel: Record<string, unknown>, lists?: unknown) =>
  ({
    name: "L", description: "",
    utopia: { v: 1, id: "l", sample: Object.keys(dataModel), // these fixtures test list shapes, not the real-content warning
      ...(lists === undefined ? {} : { lists }) },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel, components: [{ id: "root", component: "Text", text: "x" }] } }],
  }) as unknown as UtopiaPackage;
const items = [
  { id: "a1", at: "2026-12-01T09:00:00Z", name: "Rent", amount: 900, paid: true, due: "2026-12-05", link: "https://example.com/bill", pic: "https://example.com/r.png", tags: ["home"], where: { lat: 1 } },
  { id: "a2", name: "Gym", amount: 30, paid: false, due: "", link: "", pic: "" },
];

describe("list shapes", () => {
  it("reads a value's type: a string is a date, image or url only when it plainly is one", () => {
    expect(["2026-12-07", "2026-12-07T10:30:00Z", "2026-12-07T10:30", "2026-12-010", "07:30", "Dec 7", "", "https://example.com/a.JPG?w=2", "data:image/png;base64,AA", "https://example.com", "file:///a.png", 3, true, null, [], {}].map(typeOf))
      .toEqual(["date", "date", "date", "text", "text", "text", "text", "image", "image", "url", "text", "number", "bool", undefined, undefined, undefined]);
  });

  it("uses the declared shape when there is one", () => {
    expect(shapeOf(habits as never, "habits")).toEqual({ name: "text", done: "bool", streak: "number" });
    const declared = { name: "longtext", amount: "number", kind: "choice" };
    expect(shapeOf(make({ bills: items }, { bills: declared }), "bills")).toEqual(declared);
    expect(shapeOf(make({ bills: [] }, { bills: declared }), "bills")).toEqual(declared); // empty at start: only the declaration knows
  });

  it("else infers one from the first starting item, without id, at and fields no type holds", () => {
    const pkg = make({ bills: items, none: [], words: ["a"], draft: { name: "" } }, { other: { x: "text" } });
    expect(shapeOf(pkg, "bills")).toEqual({ name: "text", amount: "number", paid: "bool", due: "date", link: "url", pic: "image" });
    for (const key of ["none", "words", "draft", "missing", "__proto__"]) expect(shapeOf(pkg, key), key).toBeUndefined();
  });

  it("lints starting items that don't fit, without refusing the app", () => {
    const shape = { name: "text", amount: "number", paid: "bool", due: "date", link: "url", pic: "image", tags: "choice" };
    expect(lint(make({ bills: items }, { bills: { ...shape, where: "text" } }))).toEqual(['lists bills: item 0 where is {"lat":1}, not text']);
    const bad = make({ bills: [{ name: 5, amount: "9", paid: "yes", due: "2026-12-010", link: "see it", pic: "x y", tags: [1], extra: 1, amout: 2 }, { name: 6, extra: 2 }, 7] }, {
      bills: { ...shape, when: "datetime", cost: "nummber" }, bils: {}, notes: "text",
    });
    expect(check(bad)).toEqual([]);
    expect(lint(bad)).toEqual([
      'lists bills: when has an unknown type "datetime"; use text, longtext, number, choice, bool, date, image, url, id',
      'lists bills: cost has an unknown type "nummber"; did you mean number?',
      "lists bills: item 0 name is 5, not text",
      'lists bills: item 0 amount is "9", not number',
      'lists bills: item 0 paid is "yes", not bool',
      'lists bills: item 0 due is "2026-12-010", not date',
      'lists bills: item 0 link is "see it", not url',
      'lists bills: item 0 pic is "x y", not image',
      "lists bills: item 0 tags is [1], not choice",
      `lists bills: item 0 has "extra", which isn't in its shape; use name, amount, paid, due, link, pic, tags, when, cost`,
      `lists bills: item 0 has "amout", which isn't in its shape; did you mean amount?`,
      "lists bills: item 2 isn't an object",
      'lists bils: the starting data has no list "bils"; did you mean bills?',
      'lists notes: must look like {"<field>": "<type>"}',
    ]);
    expect(lint(make({ bills: items }, ["bills"]))).toEqual(['lists: must look like {"<list key>": {"<field>": "<type>"}}']);
  });

  it("forge declares the spec's fields, plus the photo it adds", () => {
    const pkg = forge({ id: "coin-pocket", name: "Coin Pocket", icon: "🪙", color: "#2e9e6b", desc: "Spending.", item: "expense", items: "expenses", kind: "log",
      fields: [{ key: "name", label: "Expense", type: "text" }, { key: "date", label: "Date", type: "date" }, { key: "amount", label: "Amount", type: "number" }, { key: "cat", label: "Category", type: "choice", options: ["Food", "Fun"] }, { key: "note", label: "Note", type: "longtext" }],
      seed: [{ name: "Lunch", date: "2026-12-01", amount: 14, cat: "Food", note: "" }] }) as unknown as UtopiaPackage;
    expect(pkg.utopia.lists).toEqual({ expenses: { name: "text", date: "date", amount: "number", cat: "choice", note: "longtext", photo: "image" } });
    expect([check(pkg), lint(pkg)]).toEqual([[], []]);
  });

  it("forge leaves out a device feature whose key the spec already uses", () => {
    const pkg = forge({ id: "bird-list", name: "Bird List", icon: "🐦", color: "#2a9d8f", desc: "Birds seen.", item: "bird", items: "birds",
      fields: [{ key: "species", label: "Species", type: "text" }, { key: "place", label: "Place", type: "text" }, { key: "photo", label: "Photographed", type: "bool" }],
      seed: [{ species: "Barn owl", place: "Wetland trail", photo: false }] }) as unknown as UtopiaPackage;
    expect(pkg.utopia.lists).toEqual({ birds: { species: "text", place: "text", photo: "bool" } });
    expect([pkg.utopia.permissions, Object.keys(pkg.utopia.actions ?? {}).filter((a) => ["photo", "here", "map"].includes(a)), lint(pkg)]).toEqual([["share"], [], []]);
  });

  it("every spec's starting items fit its own fields", () => {
    const bad = readdirSync("specs").filter((f) => f.endsWith(".jsonl")).flatMap((f) => readFileSync(`specs/${f}`, "utf8").split("\n").filter(Boolean).flatMap((line) => {
      const spec = JSON.parse(line);
      if (spec.play) return []; // play specs are forged by packages/forge/play.ts (test/play.test.ts)
      return lint(forge(spec, f.includes("clones-")) as unknown as UtopiaPackage).filter((w) => w.startsWith("lists ")).map((w) => `${spec.id}: ${w}`);
    }));
    expect(bad).toEqual([]);
  });
});
