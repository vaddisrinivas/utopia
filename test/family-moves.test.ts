// The apps that moved to a deep family: what each saved in 2.8.7 (test/fixtures/family-moves-*287*.json, one file per lane: its lists and rows) opens in today's with every row and field, and what a person changed is still there.
import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { fresh } from "./dataloss/env";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";
import { open, shipped, variantOf, type Row } from "./support/families";

const { library } = await import("@utopia/device/device");
library.syncSoon = (() => undefined) as never;
type Old = { family: string; lists: Record<string, Record<string, string>>; data: Record<string, unknown> };
const OLD: Record<string, Old> = Object.assign({}, ...readdirSync("test/fixtures").filter((f) => /^family-moves-.*287.*\.json$/.test(f)).map((f) => JSON.parse(readFileSync(`test/fixtures/${f}`, "utf8"))));
const lists = (d: Record<string, unknown>) => Object.entries(d).filter((e): e is [string, Row[]] => Array.isArray(e[1]) && e[1].length > 0 && e[1].every((r) => !!r && typeof r === "object" && "id" in r));
const VALUE: Record<string, unknown> = { number: 7.25, bool: true, date: "2026-11-30" };
beforeEach(() => void fresh());

it("every one moved", () => {
  expect(Object.entries(OLD).filter(([id, o]) => variantOf(id).family !== o.family)).toEqual([]);
});
describe.each(Object.entries(OLD).map(([id, old]) => ({ id, old })))("$id", ({ id, old }) => {
  it("keeps every row, every field and a person's own change", () => {
    const next = shipped(id), was = structuredClone(old.data), rows = lists(was);
    for (const [k, list] of rows) {
      const shape = old.lists[k], text = Object.keys(shape).find((f) => shape[f] === "text")!;
      const now = (next.utopia.lists?.[k] ?? {}) as Record<string, string>;
      expect(Object.entries(shape).filter(([f, t]) => now[f] !== t && ![t, now[f]].every((x) => ["text", "longtext", "choice", "id"].includes(x as string))), `${k}: fields the new app's own list lacks`).toEqual([]); // a line, a longer text, a pick and a name once read as an id ("parent") are all kept as one string
      list[0][text] = "Mine, changed";
      list.push({ ...Object.fromEntries(Object.entries(shape).map(([f, t]) => [f, VALUE[t] ?? `my ${f}`])), id: "own", kept_from_a_file: "x" });
    }
    const app = (description: string) => parseV1({ name: next.name, description, utopia: { v: 1, id, lists: old.lists }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: old.data, components: [{ id: "root", component: "Text", text: "old" }] } }] });
    library.install(app("as shipped"));
    library.save(id, was as never);
    library.install(app("My own words"), ""); // the person changed the app too
    library.install(next);
    const now = open(library.get(id)!, library.data(id));
    for (const [k, list] of rows) {
      expect(now.rows(k)).toHaveLength(list.length); // and no sample of the new app beside them
      for (const r of list) expect(now.rows(k).find((x) => x.id === r.id), `${k}/${r.id}`).toMatchObject(r);
    }
    expect(now.rt.failures).toEqual([]);
    expect(library.history(id)[0]).toMatchObject({ why: "Before an update", pkg: { description: "My own words" } });
  });
});
