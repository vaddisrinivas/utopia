// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import habitsFile from "../apps/habits.utopia.json";
import { compile } from "../scripts/lib/catalog";
const habits = compile(habitsFile);
// @ts-expect-error tsx-only script path
import { categorize } from "../scripts/categorize.mts";
import { forge } from "../packages/forge/forge";
import { AppView } from "../src/renderer/AppView";
import { CATEGORIES, LIMITS, categoryOf, lint as lintAll } from "../packages/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { SYSTEM } from "../packages/ai/prompt";
import { AppRuntime } from "../packages/runtime/runtime";
import { toolApps } from "../packages/tools/app";

/** Without the accessibility warnings: bundled apps still have some (fixed app by app); test/a11y.test.ts covers them. */
const lint = (p: Parameters<typeof lintAll>[0]) => lintAll(p).filter((w) => !/^(icon button|image with)/.test(w));

afterEach(cleanup);
const tick = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("utopia package", () => {
  it("habits passes static checks", () => expect(check(habits)).toEqual([]));

  it("reports broken refs, events and ops", () => {
    const bad = structuredClone(habits) as any;
    bad.messages[0].createSurface.components[0].children.push("ghost");
    bad.utopia.actions.delete = [{ explode: "/x" }];
    bad.utopia.actions.share = [{ native: "share" }, { go: "nowhere" }];
    delete bad.utopia.permissions;
    const problems = check(bad).join("\n");
    expect(problems).toMatch(/missing component "ghost"/);
    expect(problems).toMatch(/unknown op/);
    expect(problems).toMatch(/needs permission "share"/);
    expect(problems).toMatch(/unknown surface nowhere/);
  });

  it("flags unknown keys with a suggestion, without refusing the app (an older Utopia must open a newer file)", () => {
    const bad = structuredClone(habits) as any;
    bad.utopia.permision = ["share"];
    bad.utopia.actions.delete = [{ set: "/draft/x", value: 1 }, { add: "/habits", itme: {} }, { toggle: "/draft/x", by: 2 }, { remove: "/habits", all: true }];
    expect(check(bad)).toEqual([]);
    expect(lint(bad).filter((w) => /unknown key|has no/.test(w))).toEqual([
      'utopia: unknown key "permision"; did you mean permissions?',
      'action delete op 0: set has no "value"; use to',
      'action delete op 1: add has no "itme"; did you mean item?',
      'action delete op 2: toggle has no "by"; it takes no other keys',
    ]);
  });

  it("reads a category it doesn't know (a newer Utopia's) as Other, and lints it without refusing the app", () => {
    const app = structuredClone(habits) as any;
    expect(categoryOf(app)).toBe("Health");
    expect(toolApps().every((a) => categoryOf(a) === "Tools")).toBe(true);
    delete app.utopia.category;
    expect([categoryOf(app), lint(app)]).toEqual(["Other", []]);
    for (const [cat, why] of [["helth", "did you mean Health?"], ["Gardening", `use ${CATEGORIES.join(", ")}`], ["Other", `use ${CATEGORIES.join(", ")}`], [7, `use ${CATEGORIES.join(", ")}`]]) {
      app.utopia.category = cat;
      expect(check(app)).toEqual([]);
      expect(categoryOf(app)).toBe("Other");
      expect(lint(app)).toEqual([`category: unknown category ${JSON.stringify(cat)}; ${why}`]);
    }
    expect(SYSTEM).toContain(CATEGORIES.join(", "));
  });

  it("categorize.mts files an app by its words, else its suite or table; forge writes a spec's category after color", () => {
    expect(categorize("water-intake", "Water Intake", "Count glasses of water through the day.")).toMatchObject({ category: "Health", margin: 3 });
    expect(categorize("notes-quick-pad", "Quick Pad", "Jot short notes and pin the important ones.")).toMatchObject({ category: "Tools", margin: Infinity });
    expect(categorize("zz", "Zz", "Nothing to go on.").category).toBeUndefined();
    const spec = { id: "jam", name: "Jam", icon: "🍓", color: "#c33", category: "Food", desc: "Jars of jam.", item: "jar", items: "jars", fields: [{ key: "name", label: "Jam", type: "text" as const }], seed: [] };
    expect(Object.keys(forge(spec).utopia).slice(0, 6)).toEqual(["v", "id", "icon", "color", "category", "permissions"]);
    expect(lint(forge(spec) as never)).toEqual([]);
  });

  it("refuses paths to data the app doesn't have, and list ops on what isn't a list", () => {
    const bad = structuredClone(habits) as any;
    bad.utopia.actions.add_habit[0].else[0].add = "/habbits";
    bad.utopia.actions.delete = [{ remove: "/draft/name", id: { "@path": "/$event/id" } }];
    bad.utopia.actions.share[0].args.args.value = "${/stat/done} of ${/stats/total}";
    bad.utopia.widget[0].value = "/total";
    bad.utopia.shares = ["habit"];
    bad.messages[1].createSurface.components[2].value = { "@path": "/drafts/name" };
    expect(check(bad)).toEqual([
      'action add_habit op 0 else op 0: /habbits: "habbits" isn\'t in the starting data or computed; did you mean habits?',
      'action delete op 0: remove needs a list at /draft/name, but it starts as ""',
      'action share op 0: /stat/done: "stat" isn\'t in the starting data or computed; did you mean stats?',
      'widget: /total: "total" isn\'t in the starting data or computed; add it to a dataModel',
      'shares: /habit: "habit" isn\'t in the starting data or computed; did you mean habits?',
      'surface new component name: /drafts/name: "drafts" isn\'t in the starting data or computed; did you mean draft?',
    ]);
  });

  it("skips paths only known at run time: built with ${…}, the event, other apps' data, a list row's own fields", () => {
    const ok = structuredClone(habits) as any; // its List rows already bind relative paths ("name", "done")
    ok.utopia.actions.delete = [{ set: "/${/$event/list}/done", to: { "@path": "/$event/done" } }, { add: "/habits", item: { "@path": "/$apps/food/meals" } }];
    expect(check(ok)).toEqual([]);
  });

  it("holds the size limits", () => {
    const big = structuredClone(habits) as any;
    big.messages[0].createSurface.dataModel.notes = "x".repeat((LIMITS.dataKB + 1) * 1024);
    expect(check(big)).toEqual([]); // 200 KB of starting data is a normal app; only the 512 KB file limit applies
    big.messages[1].createSurface.dataModel = { more: "x".repeat(LIMITS.fileKB * 1024) };
    expect(check(big)).toEqual([expect.stringMatching(/^the file is \d+ KB; the limit is 512 KB$/)]);
    const many = structuredClone(habits) as any;
    for (let i = 0; i <= LIMITS.actions; i++) many.utopia.actions[`a${i}`] = [];
    expect(check(many)).toContain(`${LIMITS.actions + 5} actions; the limit is ${LIMITS.actions}`);
    const nest = (n: number): unknown[] => (n === 1 ? [{ toast: "deep" }] : [{ if: true, then: nest(n - 1) }]);
    const deep = structuredClone(habits) as any;
    deep.utopia.actions.delete = nest(LIMITS.depth);
    expect(check(deep)).toEqual([]);
    deep.utopia.actions.delete = nest(LIMITS.depth + 1);
    expect(check(deep)).toEqual([expect.stringMatching(/ops nested more than 8 deep$/)]);
  });

  it("lints what runs but looks wrong", () => {
    expect(lint(habits as never)).toEqual([]);
    const odd = structuredClone(habits) as any;
    odd.utopia.actions.unused = [{ if: true, then: [{ remove: "/habits" }], else: [{ remove: "/habits", all: true }, { remove: "/habits", id: "h1" }, { remove: "/draft/name" }] }];
    odd.utopia.widget = [1, 2, 3, 4].map((n) => ({ label: `n${n}`, value: "/stats/total" }));
    expect(check(odd)).toEqual([]);
    expect(lint(odd)).toEqual([
      "action unused: no button triggers it",
      'action unused op 0 then op 0: remove without "id" empties the whole list; add "all": true if that\'s meant',
      "widget: the home screen shows only the first 3 entries",
    ]);
  });
});

describe("runtime + renderer", () => {
  it("runs habits end to end: computed, patch, navigate, add, remove, share", async () => {
    const shared: unknown[] = [];
    let saved: unknown;
    const rt = new AppRuntime(parsePackage(habits), undefined, { save: (d) => (saved = d), native: async (k, a) => void shared.push([k, a]) });
    render(<AppView runtime={rt} />);
    await waitFor(() => expect(screen.getAllByText("Drink water").length).toBe(2)); // the chart has the label too, once it loads (the first time one shows)
    expect(rt.data.stats).toEqual({ done: 1, total: 2 });

    fireEvent.click(screen.getByText("⬜️"));
    await tick();
    expect(rt.data.stats).toEqual({ done: 2, total: 2 });
    expect(screen.getByText("3") /* the 🔥 mark is drawn as an icon (baec2c0a) */).toBeTruthy();

    fireEvent.click(screen.getByText("New habit"));
    await tick();
    fireEvent.click(screen.getByText("Add habit"));
    await tick();
    expect(rt.current).toBe("new"); // empty name → toast, stays
    fireEvent.change(screen.getByPlaceholderText("e.g. Walk 10 minutes"), { target: { value: "Stretch" } });
    fireEvent.click(screen.getByText("Add habit"));
    await tick();
    expect(rt.current).toBe("home");
    expect(screen.getAllByText("Stretch").length).toBe(2);
    expect(rt.data.draft).toEqual({ name: "" });
    expect((saved as any).habits).toHaveLength(3);

    fireEvent.click(screen.getAllByLabelText("delete")[0]);
    await tick();
    expect(rt.data.stats).toEqual({ done: 1, total: 2 });

    fireEvent.click(screen.getByText("Share"));
    await tick();
    expect(shared).toEqual([["haptic", undefined], ["share", "I've done 1 of 2 habits today 🔥"]]);
  });

  it("Add habit saves the list in the same turn as the action, with no timer between (the e2e 'text inside an app' loss was the browser's storage hand-off, not a late app write)", async () => {
    const writes: { habits: unknown[]; draft: { name: string } }[] = [];
    const rt = new AppRuntime(parsePackage(habits), { habits: [] }, { save: (d) => void writes.push(structuredClone(d) as never) });
    rt.write("/draft/name", "Zyxwv stretch");
    expect(writes.at(-1)).toMatchObject({ habits: [], draft: { name: "Zyxwv stretch" } }); // typing saves the draft
    await rt.onAction({ action: { name: "add_habit", context: {} } } as never);
    expect(writes.at(-1)).toMatchObject({ habits: [{ name: "Zyxwv stretch" }], draft: { name: "" } }); // one save has the new list and the cleared draft: never the list lost with the draft kept
  });
  it("restores saved data over the package defaults", () => {
    const rt = new AppRuntime(parsePackage(habits), { habits: [] });
    expect(rt.data.stats).toEqual({ done: 0, total: 0 });
  });
});
