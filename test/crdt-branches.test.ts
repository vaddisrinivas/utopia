// A workspace changed here, then written whole by an older Utopia that never saw the change: today the later copy stands and the person is shown both.
import { describe, expect, it } from "vitest";
import { createMergeableStore } from "tinybase";
import * as crdt from "@utopia/runtime/session/crdt";

type O = Record<string, any>;
const lib = (workspaces: O): O => ({ order: [], apps: {}, grants: {}, data: {}, workspaces });
const home = { name: "Home", apps: ["notes"] };
const WORK = '["workspaces"]';

/** An older device's store: it takes `content` in, writes a workspace whole, later than any edit here, and says nothing about what it has seen. */
const older = (content: O, id: string, value: O) => {
  const s = createMergeableStore("old-phone", () => Date.now() + 60_000);
  s.setMergeableContent(structuredClone(content) as never);
  for (const who of s.getRowIds("d")) s.delCell("d", who, "t"); // 2.8.7 names a device and does not say what it has seen of it
  s.setCell("j", WORK, id, JSON.stringify(value));
  return s.getMergeableContent();
};
const met = (from: O, to: O, theirs: (content: O) => O, id: string) => {
  crdt.identify("here", "This laptop", { made: new Set(), ws: {} });
  const first = crdt.seed(lib(from));
  const mine = crdt.load(first.getMergeableContent());
  crdt.edit(mine, lib(from), lib(to));
  const sent = crdt.wire(mine).crdt as never;
  const synced = crdt.load(sent);
  crdt.take(synced, { v: 2, crdt: theirs(sent) });
  return { shown: (crdt.snapshot(synced) as O).workspaces[id], open: crdt.open(synced).map((c) => [c.other, c.keep]) };
};

describe("a workspace an older device writes over", () => {
  it("a rename here that it never saw is kept as a conflict, beside its added app", () => {
    const out = met({ w: home }, { w: { ...home, name: "Flat" } }, (c) => older(c, "w", { name: "Home", apps: ["notes", "todo"] }), "w");
    expect(out).toMatchSnapshot();
  });
  it("so is a workspace that was new here", () => {
    const out = met({ w: home }, { w: home, x: { name: "Trip", apps: ["map"] } }, (c) => older(c, "x", { name: "Trip", apps: ["photos"] }), "x");
    expect(out).toMatchSnapshot();
  });
  it("nor for a new workspace whose older copy has everything this one has", () => {
    const out = met({ w: home }, { w: home, x: { name: "Trip", apps: ["map"] } }, (c) => older(c, "x", { name: "Trip", apps: ["map", "photos"] }), "x");
    expect(out).toEqual({ shown: { name: "Trip", apps: ["map", "photos"] }, open: [] });
  });
  it("nothing is raised when its copy already holds the change", () => {
    const out = met({ w: home }, { w: { ...home, name: "Flat" } }, (c) => older(c, "w", { name: "Flat", apps: ["notes", "todo"] }), "w");
    expect(out).toEqual({ shown: { name: "Flat", apps: ["notes", "todo"] }, open: [] });
  });
});
