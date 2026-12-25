// The apps that moved to the Events, People and Inventory families, or got new parts there: what the app saved in 2.8.7 (its rows and what a person changed) opens in today's, and an old row can still be edited and saved without losing a field.
import { existsSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { fresh } from "./dataloss/env";
import { CATALOG_ID, parsePackage } from "@utopia/runtime/package";
import { buildSpec } from "../scripts/spec-build.mjs";
import { build, useCatalog } from "../scripts/lib/familygen.mjs";
import { parseV1 } from "./support/v1";
import { open, type Row } from "./support/families";

const { library } = await import("@utopia/device/device");
library.syncSoon = (() => undefined) as never;
type Old = { family: string; lists: Record<string, Record<string, string>>; data: Record<string, unknown>; /** fields the old app saved without declaring them */ extra: string[] };
const J = (f: string) => JSON.parse(readFileSync(f, "utf8"));
useCatalog({ part: (id) => J(`catalog/parts/${id}.json`), template: (f) => J(`catalog/families/${f}.template.json`) });
const OLD: Record<string, Old> = J("test/fixtures/family-moves-people-287.json");
const specOf = (id: string) => `specs/apps/${id}.spec.json`, variantFile = (id: string) => ["events", "people", "inventory"].map((f) => `catalog/variants/${f}/${id}.json`).find(existsSync)!;
const now = (id: string) => parsePackage(JSON.parse(existsSync(specOf(id)) ? buildSpec(J(specOf(id))) : build(J(variantFile(id))).text)); // from its source, so a stale built file can't pass
const VALUE: Record<string, unknown> = { number: 7.25, bool: true, date: "2026-11-30" }, EXTRA: Record<string, unknown> = { photo: "data:image/png;base64,AA==", code: "4006381333931", place: "Main St 1", contact: "Ann" };
beforeEach(() => void fresh());

it("all 70 are in their family", () => {
  expect(Object.keys(OLD)).toHaveLength(70);
  expect(Object.entries(OLD).filter(([id, o]) => (existsSync(specOf(id)) ? J(specOf(id)).variant : J(variantFile(id))).family !== o.family)).toEqual([]);
});
describe.each(Object.entries(OLD).map(([id, old]) => ({ id, old })))("$id", ({ id, old }) => {
  it("keeps every row, every field and a person's own change, also after an edit", async () => {
    const next = now(id), was = structuredClone(old.data) as Record<string, Row[]>, main = Object.keys(old.lists)[0], keys = Object.keys(was).filter((k) => was[k].length);
    for (const k of keys) {
      const shape = old.lists[k], text = Object.keys(shape).find((f) => shape[f] === "text")!, declared = (next.utopia.lists?.[k] ?? (k === "columns" ? shape : {})) as Record<string, string>;
      expect(Object.entries(shape).filter(([f, t]) => declared[f] !== t && !(t === "text" && declared[f] === "choice") && !(t === "id" && declared[f] === "text")), `${k}: fields the new app's own list lacks`).toEqual([]); // a pick was typed "text" in 2.8.7 and is still one string; so is a parent's name, which 2.8.7 took for an id
      was[k][0][text] = "Mine, changed";
      was[k].push({ ...Object.fromEntries(Object.entries(shape).map(([f, t]) => [f, VALUE[t] ?? `my ${f}`])), ...(k === main ? Object.fromEntries(old.extra.map((f) => [f, EXTRA[f]])) : {}), id: "own", kept_from_a_file: "x" });
    }
    const app = (description: string) => parseV1({ name: next.name, description, utopia: { v: 1, id, lists: old.lists }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: old.data, components: [{ id: "root", component: "Text", text: "old" }] } }] });
    library.install(app("as shipped"));
    library.save(id, was as never);
    library.install(app("My own words"), ""); // the person changed the app too
    library.install(next);
    const a = open(library.get(id)!, library.data(id));
    const same = (leave: string[] = []) => { for (const k of keys) { expect(a.rows(k)).toHaveLength(was[k].length); was[k].forEach((r, i) => expect(a.rows(k).find((x, n) => (r.id ? x.id === r.id : n === i)), `${k}/${r.id ?? i}`).toMatchObject(Object.fromEntries(Object.entries(r).filter(([f]) => !leave.includes(f))))); } };
    same();
    expect(library.history(id)[0]).toMatchObject({ why: "Before an update", pkg: { description: "My own words" } });
    await a.act("edit", { id: "own" });
    for (const f of old.extra) expect(JSON.stringify(next.messages), `${f} is on a screen`).toContain(`/draft/${f}`);
    const daily = Object.keys(next.utopia.lists![main]).filter((f) => `${f}On` in next.utopia.lists![main]); // a tick of an unknown day is not today's: the form shows it open and saves that
    await a.act("save"); same(daily);
    expect(a.rt.failures).toEqual([]);
  });
});
