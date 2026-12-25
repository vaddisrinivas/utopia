// What a share brings replaces an app's entries in one's own store, never the forms half filled in here: those are on neither road, so whatever puts the app in place has to leave them alone.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { cellsOf, withoutApp } from "@utopia/runtime/session/roads";
import { parseV1 } from "./support/v1";

const pkg = parseV1(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const app = (unit: string, name: string) => ({ apps: { habits: pkg }, data: { habits: { habits: [{ id: name, name }], new: { days: [], goal: 0, unit }, draft: { name: `${unit}-draft` } } } });
const content = (unit: string, name: string) => crdt.seed(app(unit, name) as never).getMergeableContent() as crdt.Content;

describe("an app put in place by a share's round", () => {
  it("its entries go and its half-filled forms stay", () => {
    const left = JSON.stringify(withoutApp(content("typed-here", "old-entry"), "habits", pkg));
    expect(left).toContain("typed-here"); expect(left).toContain("typed-here-draft"); expect(left).not.toContain("old-entry");
  });
  it("what comes brings its entries and nobody's form", () => {
    const came = JSON.stringify(cellsOf(content("typed-there", "new-entry"), "habits", pkg, true));
    expect(came).toContain("new-entry"); expect(came).not.toContain("typed-there");
  });
  it("the two halves together are the whole app: no cell is in both, and none is lost", () => {
    const c = content("typed-here", "entry"), rows = (x: crdt.Content) => { const all: string[] = []; crdt.without(x, (t, r, k) => (t === crdt.ROWS && all.push(`${r} ${k}`), false)); return all; };
    const its = rows(cellsOf(c, "habits", pkg)), rest = rows(withoutApp(c, "habits", pkg));
    expect([...its, ...rest].sort()).toEqual(rows(c).sort()); expect(its.length).toBeGreaterThan(0); expect(rest.length).toBeGreaterThan(0);
  });
});
