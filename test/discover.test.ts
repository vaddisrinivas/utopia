// @vitest-environment jsdom
// Discover, the system app (apps/system/discover.utopia.json, src/shell/sys/discover.ts): its order, chips, search and "New and updated" row
// over a fixture index like the published one, with entries from other sources that lack a category, a score or a date; and the app sheet's links.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Listing } from "@utopia/device/device";
import type { UtopiaPackage } from "@utopia/runtime/package";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));

const app = (id: string, name: string, extra: Record<string, unknown> = {}, description = `About ${name}`) =>
  ({ name, description, utopia: { v: 1, id, ...extra }, url: `apps/${id}.utopia.json` }) as unknown as Listing;
const INDEX = [
  app("tea", "Tea Log", { category: "Food", score: 70, updated: 1_800_000_300 }),
  app("budget", "Budget", { category: "Money", score: 90, updated: 1_800_000_100 }),
  app("bills", "Bills", { category: "Money", score: 90, updated: 1_800_000_100 }),
  app("runs", "Runs", { category: "Fitness", score: 40, updated: 1_800_000_200 }),
  app("old", "Old Notes", { category: "Work", score: 10, updated: 1_700_000_000 }),
  app("bare", "Bare", {}), // another source: no category, score or date
  app("odd", "Oddity", { category: "Gardening", score: "high", updated: "yesterday" }), // a newer Utopia's category, junk values
];
// the fixture apps are the kept ones here; the real list is checked below
vi.doMock("@utopia/device/curated.json", () => ({ default: { ids: Object.fromEntries(["tea", "budget", "bills", "runs", "old", "bare", "odd"].map((id) => [id, "a fixture"])) } }));
vi.doMock("@utopia/runtime/bundled", () => ({ catalog: async () => INDEX }));
await import("../src/shell/sys/shared"); // nav.go, which the Discover app declares, is a shared capability the shell loads once
const { discover } = await import("../src/shell/sys/discover");
const { fresh, links, rank } = await import("@utopia/native/discover");
const { common } = await import("../src/shell/sys/kit");
const { parsePackage, utopiaCatalogSpec } = await import("@utopia/runtime/package");
const { evaluate, ROOT_SCOPE } = await import("@utopia/a2ui");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { WHY } = await import("@utopia/runtime/why");

/** The app as it opens, and what typing a search or picking a chip shows. */
const open = async () => {
  await discover.warm?.();
  const rt = new AppRuntime(parsePackage(discover.app, true), undefined, {
    sys: () => ({ ...common(), discover: discover.state?.() as never }),
    native: async (kind, args) => { try { return await discover.ops![kind.split(".")[2]]((args ?? {}) as never); } finally { queueMicrotask(() => rt.relink()); } },
  });
  const set = (k: string, v: unknown) => rt.processor.setData("home", `/${k}`, v);
  const ids = () => (rt.data.found as { id: string }[]).map((r) => r.id);
  const label = (v: unknown) => String(evaluate(v, { data: rt.data, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions }));
  const chips = (q?: string) => (q !== undefined && set("q", q), Object.fromEntries((rt.data.$sys as { discover: { chips: { value: string; label: unknown }[] } }).discover.chips.map((c) => [c.value, Number(label(c.label).split(" · ")[1])])));  // a chip's count shows only while searching (ADR 0027): pass a search to read counts
  return { rt, set, ids, chips };
};

describe("Discover", () => {
  it("orders by score, then name; missing or junk scores count as 0", async () => {
    expect(rank(INDEX).map((e) => e.p.utopia.id)).toEqual(["bills", "budget", "tea", "runs", "old", "bare", "odd"]);
    const { rt, ids } = await open();
    expect(rt.errors).toEqual([]);
    expect(rt.failures).toEqual([]);
    expect(ids()).toEqual(["bills", "budget", "tea", "runs", "old", "bare", "odd"]);
    expect(rt.data.heading).toBe("All apps · 7");
  });

  it("files an unknown or missing category under Other, and shows that chip only when it has apps", async () => {
    const { chips, set, ids, rt } = await open();
    expect(chips("about")).toMatchObject({ All: 7, Money: 2, Food: 1, Fitness: 1, Work: 1, Other: 2 });
    expect(Object.keys(chips()).slice(0, 3)).toEqual(["All", "Food", "Money"]);
    expect(Object.keys(chips())).toEqual(["All", "Food", "Money", "Fitness", "Work", "Other"]);
    set("q", ""); set("cat", ["Other"]);
    expect(ids()).toEqual(["bare", "odd"]);
    expect(rt.data.heading).toBe("Other · 2");
  });

  it("lists games from a games index under Games, whatever category they name; the same install path as an app", () => {
    const game = { ...app("orbit", "Orbit", { category: "Fun", score: 50 }), url: "https://games.example/games/orbit.utopia.json" } as Listing;
    const cats = Object.fromEntries(rank([...INDEX, game]).map((e) => [e.p.utopia.id, e.cat]));
    expect(cats).toMatchObject({ orbit: "Games", tea: "Food", bare: "Other" }); // an apps index entry (apps/…) stays where its category says
    expect(rank([{ ...app("dice", "Dice", { category: "Games" }), url: "https://x.example/apps/dice.utopia.json" } as Listing])[0].cat).toBe("Games"); // or names Games itself
  });

  it("the Games chip counts the games it lists (none are curated), and is not there with no games", async () => {
    const { chips } = await open();
    expect(chips()).not.toHaveProperty("Games");
    INDEX.push({ ...app("orbit", "Orbit", { category: "Fun" }), url: "https://games.example/games/orbit/entry.json" } as Listing);
    try { expect((await open()).chips("about")).toMatchObject({ Games: 1, All: 8 }); } finally { INDEX.pop(); }
  });

  it("groups by family: a second row of chips narrows the category's list, and the two combine", async () => {
    const { set, ids, rt } = await open();
    const fams = () => (rt.data.$sys as { discover: { families: { value: string; label: string }[] } }).discover.families;
    expect(fams()[0]).toEqual({ value: "", label: "All families" });
    expect(fams().map((f) => f.value)).toEqual(expect.arrayContaining(["money", "food", "health"]));
    expect(fams().find((f) => f.value === "money")?.label).toBe("Money, budget and bills · 2"); // Budget, Bills
    set("fam", ["money"]);
    expect(ids().sort()).toEqual(["bills", "budget"]);
    set("cat", ["Fitness"]); // a family and a category together: nothing is both
    expect(ids()).toEqual([]);
    set("cat", ["All"]);
    set("fam", [""]);
    expect(ids()).toHaveLength(7);
  });

  it("searches names and descriptions; the chips count what matches", async () => {
    const { set, ids, chips, rt } = await open();
    set("q", "BI");
    expect(ids()).toEqual(["bills"]);
    expect(rt.data.heading).toBe("1 match");
    expect(chips()).toMatchObject({ All: 1, Money: 1, Food: 0 });
    set("q", "about");
    expect(ids()).toHaveLength(7);
    set("cat", ["Money"]);
    expect(rt.data.heading).toBe("2 matches in Money");
    set("q", "zzz");
    expect(rt.data.heading).toBe("No apps match.");
  });

  it("fresh(): newest first, ties by score then name, capped, without the undated", async () => {
    expect(fresh(rank(INDEX)).map((e) => e.p.utopia.id)).toEqual(["tea", "runs", "bills", "budget", "old"]);
    expect(fresh(rank(INDEX), 2).map((e) => e.p.utopia.id)).toEqual(["tea", "runs"]);
  });

  it("New and updated leaves out a date most apps share (a bulk change), and is hidden when that's all there is", () => {
    const bulk = Array.from({ length: 5 }, (_, i) => app(`b${i}`, `Bulk ${i}`, { updated: 1_000, score: 99 }));
    expect(fresh(rank([...bulk, app("n", "New", { updated: 2_000 }), app("m", "Mid", { updated: 1_500 })])).map((e) => e.p.utopia.id)).toEqual(["n", "m"]);
    expect(fresh(rank(bulk))).toEqual([]);
    expect(fresh(rank([app("a", "A", { score: 50 }), app("b", "B")]))).toEqual([]);
    expect(fresh(rank([app("a", "A", { updated: 5 }), app("b", "B", { updated: 5 }), app("c", "C")]))).toEqual([]);
    expect(fresh([])).toEqual([]);
  });

  it("one results list always (All, a category or a search); you can sort it", async () => {
    const { rt, set } = await open(), results = () => (rt.data.resultRows as unknown[]).length, sorted = () => (rt.data.sorted as { id: string }[]).map((r) => r.id);
    expect(results()).toBe(1); // DISC1: no shelves, one list
    set("cat", ["Money"]);
    expect(results()).toBe(1);
    expect(sorted()).toEqual(["bills", "budget"]); // Popular is the default: score, then name
    set("cat", ["All"]);
    set("q", "a"); // a search is a results view too
    expect(results()).toBe(1);
    set("q", "");
    set("sort", ["name"]);
    expect(sorted()).toEqual(["bare", "bills", "budget", "odd", "old", "runs", "tea"]); // A–Z
    set("sort", ["updated"]);
    expect(sorted().slice(0, 5)).toEqual(["tea", "runs", "bills", "budget", "old"]); // New: newest first, ties keep Popular order
    set("sort", ["score"]);
    expect(sorted()).toEqual(["bills", "budget", "tea", "runs", "old", "bare", "odd"]);
  });

  it("never crashes on a listing without a name or description", () => {
    const odd = { utopia: { v: 1, id: "nameless" }, url: "x" } as unknown as Listing;
    expect(rank([odd, ...INDEX]).slice(-3).map((e) => e.name)).toEqual(["Bare", "nameless", "Oddity"]); // named by its id
  });

  it("a row for an app you don't have opens its sheet: what it would like and who signed it", async () => {
    const { rt } = await open();
    await rt.onAction({ version: "1.0", action: { name: "pick", surfaceId: "home", sourceComponentId: "x", timestamp: "", context: { id: "tea" } } } as never);
    expect(rt.current).toBe("app");
    const about = (discover.state?.() as { about: { name: string; sections: { title: string }[]; publisher: string }[] }).about[0];
    expect(about.name).toBe("Tea Log");
    expect(about.sections[0].title).toBe("It would like");
    expect(about.publisher).toBe("Publisher not shown");
    await rt.onAction({ version: "1.0", action: { name: "close", surfaceId: "app", sourceComponentId: "x", timestamp: "", context: {} } } as never);
    expect(rt.current).toBe("home");
  });
});

describe("Get is the one yes (W0001-017)", () => {
  const full = (id: string, extra: object = {}) => parsePackage({ spec: "2", name: id, description: "A fixture", utopia: { id, permissions: { grants: ["camera"], reads: ["money.rows"] }, ...extra }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text: "hi" }] } }] }, true);
  const press = async (load: boolean, id: string) => {
    const { library } = await import("@utopia/device/device");
    const spy = vi.spyOn(library, "fetchApp").mockResolvedValue(full(id));
    await discover.warm?.();
    expect(await discover.ops!.pick({ id })).toBe("app");
    if (load) await discover.ops!.load({});
    const about = (discover.state!() as { about: { get: string; sections: { title: string; lines: { text: string }[] }[] }[] }).about[0];
    await discover.ops!.get({});
    spy.mockRestore();
    return { library, about };
  };
  it("the sheet lists everything that Get then allows, and a later ask is asked again", async () => {
    const { asked } = await import("../src/shell/Consent");
    const { library, about } = await press(true, "tea");
    expect(about.sections[0].lines.map((l) => l.text)).toEqual(asked(library.get("tea")!).map((l) => `• ${l}`));
    expect(about.get).toBe("Allow & open");
    expect(library.granted("tea")).toBe(true);
    library.install(full("tea", { permissions: { grants: ["camera", "microphone"], reads: ["money.rows"] } }));
    expect(library.addedAsks("tea")?.permissions).toEqual(["microphone"]);
  });
  it("grants nothing to another file that arrived under the listed revision while the sheet was open", async () => {
    const { library } = await import("@utopia/device/device");
    const listed = INDEX.find((p) => p.utopia.id === "budget")!;
    listed.utopia.rev = "abc";
    const spy = vi.spyOn(library, "fetchApp").mockResolvedValue(full("budget", { rev: "abc" }));
    await discover.warm?.();
    expect(await discover.ops!.pick({ id: "budget" })).toBe("app");
    await discover.ops!.load({});
    library.install(full("budget", { rev: "abc", permissions: { grants: ["camera", "microphone"] } })); // it arrives while the sheet is open
    await discover.ops!.get({});
    spy.mockRestore();
    delete listed.utopia.rev;
    expect(library.granted("budget")).toBe(false);
  });
  it("grants nothing when the full list had not loaded", async () => {
    const { library, about } = await press(false, "runs");
    expect(about.get).toBe("Get");
    expect(library.granted("runs")).toBe(false);
  });
});

describe("The kept apps in front (ADR 0187)", () => {
  type State = { more: { label: string }[]; about: { untested: { text: string }[] }[]; rows: { id: string }[] };
  const state = () => discover.state?.() as unknown as State, more = (rt: { data: Record<string, unknown> }) => rt.data.moreRows as { label: string }[];
  const extras = async (run: () => Promise<void>) => {
    INDEX.push(app("extra", "A Zebra Budget", { category: "Money", score: 99 }), app("tool-hash", "Hash", { category: "Tools" }));
    try { await run(); } finally { INDEX.length -= 2; }
  };
  it("the real list ships whole, and Discover has a row for each of it", () => {
    const list = new Set(Object.keys(JSON.parse(readFileSync("packages/device/curated.json", "utf8")).ids));
    const all = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => JSON.parse(readFileSync(`apps/${f}`, "utf8")) as Listing);
    expect(rank(all).filter((e) => list.has(e.p.utopia.id) && !e.p.utopia.id.startsWith("tool-"))).toHaveLength(list.size);
  });
  it("another app is under one entry at the end, not in the list or on a shelf; tools stay listed apart", () => extras(async () => {
    const { ids, set, chips, rt } = await open();
    expect(ids()).not.toContain("extra");
    expect(state().rows.map((r) => r.id)).not.toContain("More");
    expect(Object.keys(chips())).not.toContain("More");
    expect(more(rt)).toEqual([{ label: "More apps, not tested" }]);
    await rt.onAction({ version: "1.0", action: { name: "seeAll", surfaceId: "home", sourceComponentId: "x", timestamp: "", context: { id: "More" } } } as never);
    expect(ids()).toEqual(["extra"]);
    expect(rt.data.heading).toBe("More apps, not tested · 1");
    expect(more(rt)).toEqual([]);
    set("cat", ["Money"]);
    expect(more(rt)).toEqual([]);
  }));
  it("a search finds it, after the kept ones, however it is sorted", () => extras(async () => {
    const { ids, set, chips, rt } = await open(), sorted = () => (rt.data.sorted as { id: string }[]).map((r) => r.id);
    expect(chips("about").All).toBe(8); // a search counts every app it finds
    set("q", "budget");
    expect(sorted()).toEqual(["budget", "extra"]); // though it scores higher
    set("sort", ["name"]);
    expect(sorted()).toEqual(["budget", "extra"]);
    expect(more(rt)).toEqual([]);
    set("q", "zebra");
    expect(ids()).toEqual(["extra"]);
    expect(chips().All).toBe(1);
  }));
  it("its page says it is not tested; a kept app's does not", () => extras(async () => {
    await open();
    await discover.ops!.pick({ id: "extra" });
    expect(state().about[0].untested).toEqual([{ text: "We don't test this app, so parts of it may not work." }]);
    await discover.ops!.close({});
    await discover.ops!.pick({ id: "bills" }); // the earlier tests got the others
    expect(state().about[0].untested).toEqual([]);
    await discover.ops!.close({});
  }));
  it("with every app kept there is no such entry", async () => expect(more((await open()).rt)).toEqual([]));
});

describe("App sheet", () => {
  const pkg = (id: string, name: string, uses?: string[]) => ({ name, description: "", utopia: { v: 1, id, ...(uses ? { uses } : {}) }, screens: {} }) as unknown as UtopiaPackage;
  const mine = [pkg("food", "Food Log"), pkg("pantry", "Pantry", ["recipes/saved"]), pkg("other", "Other")];

  it("names installed apps it reads, once each, and skips ones you don't have", () => {
    expect(links(pkg("recipes", "Recipes", ["food/meals", "food/days", "gone/x"]), mine)).toEqual({ reads: ["Food Log"], readBy: ["Pantry"] });
  });
  it("has none when nothing links", () => expect(links(pkg("solo", "Solo"), mine)).toEqual({ reads: [], readBy: [] }));
  it("never lists the app itself as reading itself", () => expect(links(pkg("pantry", "Pantry", ["pantry/x"]), mine).readBy).toEqual([]));
  it("has plain words for every permission", () => {
    expect(WHY.camera).toBe("Camera & photos");
    expect(Object.keys(WHY).length).toBeGreaterThanOrEqual(14);
  });
});

describe("searching a word that is also a category or family", () => {
  it("matches names and descriptions only, never the category or family a row carries", async () => {
    const { set, ids } = await open();
    set("q", "Money");
    expect(ids()).toEqual([]); // Budget and Bills sit in Money, but neither says so in its name or description
    set("q", "Bills");
    expect(ids()).toEqual(["bills"]);
  });
});

it("a Get that failed is said above the list, not under thirty rows where nobody sees it", () => {
  const screen = JSON.parse(readFileSync("apps/system/discover.utopia.json", "utf8")) as { messages: { updateComponents?: { components: { id: string; children?: unknown }[] }; createSurface?: { components?: { id: string; children?: unknown }[] } }[] };
  const root = screen.messages.flatMap((m) => m.createSurface?.components ?? m.updateComponents?.components ?? []).find((c) => c.id === "root")!.children as string[];
  expect(root.indexOf("appFail")).toBeGreaterThanOrEqual(0);
  expect(root.indexOf("appFail")).toBeLessThan(root.indexOf("results"));
});

it("a link that is no app says why, not only that it is not one (AUDIT285-2)", async () => {
  const { rt } = await open();
  await rt.native("sys.discover.paste", { link: '{"name":"x"}' });
  const [said] = (discover.state!() as { fail: { link: { msg: string }[] } }).fail.link;
  expect(said?.msg).toContain("This app file has problems");
});
it("a refused link offers the page that explains it", async () => {
  const { doctor } = await import("../src/shell/sys/doctor"), { rt } = await open();
  await rt.native("sys.discover.paste", { link: '{"name":"x"}' });
  expect((doctor.state!() as { some: unknown[] }).some).toHaveLength(1);
  const text = readFileSync("apps/system/discover.utopia.json", "utf8"), app = JSON.parse(text) as { utopia: { actions: Record<string, unknown> } };
  expect(text).toContain('"children": {"componentId": "linkWhy", "path": "/$sys/discover/fail/link"}');
  expect(app.utopia.actions.why).toEqual([{ op: "native", name: "sys.nav.go", args: { to: "/doctor" } }]);
});
