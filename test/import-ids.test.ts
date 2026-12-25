// @vitest-environment node
// 2.8.8 NUMBERS (audit item 9): rows whose ids are in any script stay separate, and re-importing does not duplicate rows imported under the old ids.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseV1 as parsePackage } from "./support/v1";
import { itemId, parseImport, withItems } from "@utopia/import/csvApp";
import { toImport } from "@utopia/import/index"; // not the bare name: from a lane worktree that resolves to the main checkout

const pkg = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const imp = (text: string) => parseImport(pkg, undefined, "habits", text).items;
const rows = (d: Record<string, unknown>) => (d.habits as { id: string; name: string }[]).map((r) => [r.id, r.name]);
const HINDI = "id,name\nकिराना,Grocery\nकपड़े,Clothes\nदूध,Milk\n";

describe("imported ids", () => {
  it("one per row in any script, the same on a second import", () => {
    const items = imp("id,name\nकिराना,a\nकपड़े,b\nदूध,c\na b,d\na_b,e\nä1,f\nö1,g\n***,h\n+++,i\nका,j\nकी,k\nx,l\nx,m\n");
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(items.map((i) => i.id)).toEqual(imp("id,name\nकिराना,a\nकपड़े,b\nदूध,c\na b,d\na_b,e\nä1,f\nö1,g\n***,h\n+++,i\nका,j\nकी,k\nx,l\nx,m\n").map((i) => i.id));
    expect(items[4].id).toBe("csv-a_b"); // a key with no unusual characters keeps the id it always had
    expect(items[0].id).toContain("किराना");
  });
  it("a second import adds nothing", () => {
    const once = withItems({}, "habits", imp(HINDI), "append");
    expect(rows(once).map((r) => r[1])).toEqual(["Grocery", "Clothes", "Milk"]);
    expect(withItems(once, "habits", imp(HINDI), "append")).toEqual(once);
    expect(JSON.stringify(once)).not.toContain("$was");
  });
  it("rows imported under the old ids are recognised, not duplicated or removed", () => {
    const old = { habits: [{ id: "csv-a_b", name: "Kept", done: true }, { id: "csv-_", name: "Grocery" }, { id: "csv-_", name: "Clothes" }, { id: "csv-_", name: "Milk" }, { id: "mine", name: "Own" }] } as never;
    const after = withItems(old, "habits", [...imp("id,name\na b,Kept\n"), ...imp(HINDI)], "append");
    expect(rows(after).map((r) => r[1])).toEqual(["Kept", "Grocery", "Clothes", "Milk", "Own"]);
    expect(rows(after)[0][0]).toBe("csv-a_b"); // the only row with that id keeps it
    expect(new Set(rows(after).map((r) => r[0])).size).toBe(5); // rows that shared one id no longer do
  });
  it("an unrelated row under the old id is left alone", () => {
    const old = { habits: [{ id: "csv-_", name: "Grocery" }] } as never;
    expect(rows(withItems(old, "habits", imp("id,name\nदूध,Milk\n"), "append")).map((r) => r[1])).toEqual(["Grocery", "Milk"]);
  });
  it("a named source does the same", () => {
    const r = toImport(pkg, undefined, "habits", [{ externalId: "एक", name: "a" }, { externalId: "दो", name: "b" }], { id: "todoist", lost: [] } as never);
    expect(new Set(r.items.map((i) => i.id)).size).toBe(2);
    expect(itemId("todoist", "12")).toBe("todoist-12");
  });
});
