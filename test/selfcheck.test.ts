import { describe, expect, it } from "vitest";
import { dropped, editNotes, EDIT_RULES } from "@utopia/ai/selfcheck";
import { userPrompt } from "@utopia/ai/extract";

const app = (u: Record<string, unknown>) => ({ name: "A", messages: [], utopia: { id: "a", lists: {}, actions: {}, ...u } }) as never;
const base = app({ lists: { rides: { who: "text" }, drivers: { name: "text" } }, actions: { add: {}, book: {} }, model: { rides: { relations: { driver: { to: "drivers" } } } }, schedule: [{ at: "08:00" }] });

describe("edit self-check", () => {
  it("names what an edit silently dropped", () => {
    const next = app({ lists: { rides: { who: "text" } }, actions: { add: {} } });
    expect(dropped(base, next).sort()).toEqual(["action book", "list drivers", "relation rides.driver", "schedule 1"]);
  });
  it("nothing dropped, nothing said", () => { expect(editNotes(base, base, "add a seat count")[0]).toMatch(/unchanged/i); expect(dropped(base, base)).toEqual([]); });
  it("a removal the person asked for is not a regression", () => {
    const next = app({ lists: { rides: { who: "text" }, drivers: { name: "text" } }, actions: { add: {} }, model: (base as any).utopia.model, schedule: (base as any).utopia.schedule });
    expect(editNotes(base, next, "remove the book button")).toEqual([]);
    expect(editNotes(base, next, "make it nicer").join(" ")).toMatch(/action book/);
  });
  it("the edit prompt carries the rules and the file", () => {
    expect(userPrompt("x", base)).toContain(EDIT_RULES);
    expect(userPrompt("x")).not.toContain(EDIT_RULES);
  });
});

import { blocksFor } from "@utopia/ai/guide";
describe("block guide on a follow-up", () => {
  it("a follow-up that does not say 'game' still gets the game guide when the app is one", () => {
    expect(blocksFor("count my turns", undefined).map((m) => m.name ?? "")).not.toContain("game");
    const ids = (r: string, b?: unknown) => blocksFor(r, b).map((m) => JSON.stringify(Object.keys(m.components)));
    expect(ids("count my turns", { name: "Memory game", description: "flip cards", utopia: {} }).join()).toBe(ids("a game").join());
    expect(ids("count my turns", { name: "Groceries", utopia: {} })).toEqual([]);
  });
});

import { readFileSync } from "node:fs";
import { generate } from "@utopia/ai/ai";
import { upgrade, type UtopiaPackage } from "@utopia/runtime/package";
describe("generate() on an existing app", () => {
  it("an edit that changed nothing gets a repair round that says so", async () => {
    const base = upgrade(JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8"))) as UtopiaPackage, seen: string[] = [];
    const changed = structuredClone(base); changed.description = "changed";
    const replies = [JSON.stringify(base), JSON.stringify(changed)];
    const ai = { name: "mock", reply: async (m: { content: string }[]) => { seen.push(m.at(-1)!.content); return replies.shift() ?? JSON.stringify(changed); } };
    const out = await generate(ai as never, "make it better", base, undefined, { specFirst: false });
    expect(out.description).toBe("changed");
    expect(seen.at(-1)).toMatch(/the app is unchanged/);
  });
});

import { modelGuide } from "@utopia/ai/guide";
describe("intent hints and the data-model guide", () => {
  const plain = app({ lists: { rides: { who: "text" } }, actions: { add: {} } });
  const withModel = app({ lists: { rides: { who: "text" } }, actions: { add: {} }, model: { rides: { relations: { driver: { to: "drivers" } }, checks: [{ x: 1 }], states: { field: "s" } } }, schedule: [{ at: "08:00" }], shares: ["rides"], permissions: ["notify"] });
  const hint = (req: string, next: any = plain) => editNotes(plain, { ...next, description: "edited" }, req).join(" ");
  it("names the structure a request needs when the edited app has none of it", () => {
    expect(hint("remind me the evening before")).toMatch(/schedule/);
    expect(hint("a class must not take more than its capacity")).toMatch(/model/);
    expect(hint("link each ride to a driver")).toMatch(/relations/);
    expect(hint("share it with the other parents")).toMatch(/shares/);
    expect(hint("move cards between columns")).toMatch(/states/);
  });
  it("says nothing once the app has the structure, or the request is unrelated", () => {
    for (const r of ["remind me the evening before", "a class must not take more than its capacity", "link each ride to a driver", "share it", "move cards between columns"]) expect(hint(r, withModel)).toBe("");
    expect(hint("make the title bigger")).toBe("");
  });
  it("the data-model section of the developer skill is available for edits", () => { expect(modelGuide()).toMatch(/relations/); expect(modelGuide()).not.toMatch(/## Tools and your own keys/); });
});

import { staticScore } from "@utopia/ai/appEval";
import { loadTypes } from "@utopia/runtime/typefns";
describe("scripted add on an app that validates its form", () => {
  it("fills draft fields with a value of the field's type, so a numeric check does not read as 'changed no data'", async () => {
    await loadTypes();
    const st = await staticScore(JSON.parse(readFileSync("test/fixtures/validated-add.utopia.json", "utf8")));
    expect(st.valid).toBe(true);
    expect(st.notes.join(" ")).not.toMatch(/ran but changed no data/);
    expect(st.add).toBe("pass");
  });
});

import { feedback } from "@utopia/ai/feedback";
import "@utopia/device/device"; // registers the library the generator reads through the port (ADR 0097)
describe("repair feedback", () => {
  it("a no-sandbox note says what to write instead", () => {
    expect(feedback([], ["add: scripts aren't available here: this Utopia has no sandbox"])).toMatch(/ops \(add, patch, set, if\)/);
    expect(feedback([], ["go ran but changed no data"])).not.toMatch(/ops \(add/);
  });
});
