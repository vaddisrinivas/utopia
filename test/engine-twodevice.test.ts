// @no-shell
// Two devices, two app versions, two real CRDT merge rounds: what a row from the older one looks like on the newer one.
import { describe, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const app = (field: string, more: Record<string, unknown> = {}) => parsePackage({
  name: "T", description: "d",
  utopia: { v: 1, id: "t", actions: { add: [{ add: "/items", item: { id: { "@path": "/$event/id" }, [field]: { "@path": "/$event/v" } } }] }, ...more },
  messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [], people: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }],
}, false, true);
const older = app("title");
const newer = app("name", { dataVersion: 2, migrations: { "2": [{ do: "rename", from: "/items/*/title", to: "/items/*/name" }, { do: "default", path: "/items/*/done", value: false }] } });
type S = { data: { t: Record<string, unknown> } };

/** B adds a row with the old version after A upgraded; returns what A is left holding. */
async function mixed(): Promise<Record<string, unknown>> {
  const base = { data: { t: { items: [{ id: "a", title: "Milk" }] } } };
  const a = crdt.seed(base), b = crdt.seed(base);
  // round 1: A opens the new version (its data is upgraded) and B receives it
  const upgraded = new AppRuntime(newer, base.data.t, {});
  crdt.edit(a, base, { data: { t: { items: upgraded.read("/items"), $version: 2 } } });
  crdt.take(b, crdt.wire(a));
  // round 2: B, still old, adds a row and syncs back
  const got = crdt.snapshot(b) as S;
  let saved = got.data.t;
  await new AppRuntime(older, got.data.t as never, { save: (d) => { saved = d as S["data"]["t"]; } }).call("add", { id: "b", v: "Eggs" });
  crdt.edit(b, got, { data: { t: saved } });
  crdt.take(a, crdt.wire(b));
  return (crdt.snapshot(a) as S).data.t;
}

describe("rows from an older device in already upgraded data", () => {
  it("show under the new field names", async () => {
    const data = await mixed();
    expect(data.$version).toBe(2);
    const open = new AppRuntime(newer, data as never, {});
    expect(open.read("/items")).toEqual([{ id: "a", name: "Milk", done: false }, expect.objectContaining({ id: "b", name: "Eggs" })]);
  });
  it("upgrading twice changes nothing more", async () => {
    const once = new AppRuntime(newer, (await mixed()) as never, {}).read("/items");
    expect(new AppRuntime(newer, { items: once, $version: 2 } as never, {}).read("/items")).toEqual(once);
  });
  it("a field the new version still has is left alone", () => {
    const keeps = app("title", { dataVersion: 2, lists: { items: { title: "text" } }, migrations: { "2": [{ do: "rename", from: "/items/*/title", to: "/items/*/old" }] } });
    expect(new AppRuntime(keeps, { $version: 2, items: [{ id: "n", title: "new meaning" }] }, {}).read("/items")).toEqual([{ id: "n", title: "new meaning" }]);
  });
});

describe("running a rename again never moves new data", () => {
  const rows = (p: ReturnType<typeof app>, data: Record<string, unknown>, at = "/people") => new AppRuntime(p, data as never, {}).read(at);
  const rename = (from: string, to: string) => [{ do: "rename", from, to }];
  it("an old field name an add form saves again (no lists declared)", () => {
    const p = app("x", { dataVersion: 2, migrations: { "2": rename("/people/*/title", "/people/*/name") }, actions: { hire: [{ add: "/people", item: { title: { "@path": "/$event/v" } } }] } });
    expect(rows(p, { $version: 2, people: [{ id: "n", title: "Engineer" }] })).toEqual([{ id: "n", title: "Engineer" }]);
  });
  it("an old list name in use again", () => {
    const p = app("x", { dataVersion: 2, migrations: { "2": rename("/people", "/team") }, actions: { hire: [{ add: "/people", item: { n: 1 } }] } });
    expect(rows(p, { $version: 2, people: [{ id: "n" }] })).toEqual([{ id: "n" }]);
  });
  it("a name used only inside a ${} text", () => {
    const p = app("x", { dataVersion: 2, migrations: { "2": rename("/people/*/title", "/people/*/name") }, computed: { "/t": { "@call": "formatString", args: { value: "${/people/0/title}" } } } });
    expect(rows(p, { $version: 2, people: [{ id: "n", title: "Engineer" }] })).toEqual([{ id: "n", title: "Engineer" }]);
  });
  it("a field renamed twice ends at the last name", () => {
    const p = app("x", { dataVersion: 3, migrations: { "2": rename("/people/*/a", "/people/*/b"), "3": rename("/people/*/b", "/people/*/c") } });
    expect(rows(p, { $version: 3, people: [{ id: "n", a: 1 }] })).toEqual([{ id: "n", c: 1 }]);
  });
  it("a cleared field stays cleared: empty text, null, or no key", () => {
    const p = app("x", { dataVersion: 2, migrations: { "2": [{ do: "default", path: "/people/*/note", value: "none" }] } });
    const cleared = [{ id: "a", note: "" }, { id: "b", note: null }, { id: "c" }];
    expect(rows(p, { $version: 2, people: cleared })).toEqual(cleared);
  });
});
