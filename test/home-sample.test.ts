// ADR 0077: sample rows are never counted as the person's own. Home's figures, Coming up and Money's set-up ticks leave them out; Clear removes them with Undo.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JsonObject } from "@utopia/a2ui";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

const undos: (() => void)[] = [];
vi.mock("@utopia/core/ui", async (orig) => ({ ...(await orig<typeof import("@utopia/core/ui")>()), toast: (_: string, undo?: () => void) => void (undo && undos.push(undo)) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { comingUp, installed, hasSamples } = await import("@utopia/device/home");
const { dataFor, findWidget, offers } = await import("@utopia/device/widgets");
const { clearSamples } = await import("../src/shell/demo");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { prepare, withSample } = await import("@utopia/runtime/demoData");

const load = (id: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const app = (id: string) => installed().find((p) => p.utopia.id === id)!;
const rows = (k: string) => (library.data("money")?.[k] ?? []) as JsonObject[];
const today = () => new Date().toLocaleDateString("en-CA");
/** What Home's Money widget computes. */
const spent = () => String((dataFor(findWidget(app("money"), offers([app("money")])[0].widget.id)!, app("money")) as { view: { s: { month: number } } }).view.s.month);
beforeEach(() => (store.clear(), undos.splice(0), library.install(load("money")), library.save("money", withSample(load("money"), undefined))));

describe("sample rows on Home", () => {
  it("are not counted in a figure or listed as due, and the person's own rows are", () => {
    const nothing = spent();
    expect(Number(nothing.replace(/[^\d.]/g, "") || 0)).toBe(0);
    expect(comingUp(installed())).toEqual([]);
    const d = prepare(app("money"), library.data("money"))!;
    library.save("money", { ...d, expenses: [{ id: "mine", amount: 12, date: today(), category: "Food", note: "tea" }, ...(d.expenses as JsonObject[])] });
    expect(spent()).toContain("12");
    expect(comingUp(installed()).map((x) => x.text)).toEqual(["Food"]);
  });

  it("tick no set-up step", () => {
    const d = prepare(app("money"), library.data("money"));
    const view = AppRuntime.values(app("money"), d, () => ({})) as unknown as { view: { setup: Record<string, boolean> } };
    expect([view.view.setup.budget, view.view.setup.bill, view.view.setup.account]).toEqual([false, false, false]);
    const mine = AppRuntime.values(app("money"), { ...d, bills: [...(d!.bills as JsonObject[]), { id: "mine", name: "Rent", amount: 1, due: today() }] }, () => ({})) as unknown as typeof view;
    expect(mine.view.setup.bill).toBe(true);
  });

  it("go with Clear, keeping what the person added, and come back with Undo", () => {
    const d = prepare(app("money"), library.data("money"))!;
    library.save("money", { ...d, expenses: [{ id: "mine", amount: 12, date: today(), category: "Food", note: "tea" }, ...(d.expenses as JsonObject[])] });
    const before = rows("expenses").length;
    expect(hasSamples()).toBe(true);
    clearSamples();
    expect(rows("expenses").map((r) => r.id)).toEqual(["mine"]);
    expect(rows("bills")).toEqual([]);
    expect(hasSamples()).toBe(false);
    library.save("money", { ...library.data("money"), expenses: [...rows("expenses"), { id: "later", amount: 3, date: today() }] });
    undos.at(-1)!();
    expect(rows("expenses")).toHaveLength(before + 1); // the sample rows are back, and what was added since stays
    expect(rows("expenses").map((r) => r.id)).toEqual(expect.arrayContaining(["mine", "later"]));
  });
});

describe("the sample command", () => {
  it("clears the sample rows and brings them back, leaving the person's own", async () => {
    const { commandOf } = await import("../src/shell/commands");
    const cmd = commandOf("sample_data")!;
    expect(cmd).toBeTruthy();
    library.save("money", { ...prepare(app("money"), undefined), expenses: [...(prepare(app("money"), undefined)!.expenses as JsonObject[]), { id: "mine", name: "Mine", amount: 1, date: today() }] });
    await cmd.run({ on: false });
    expect(rows("expenses").map((r) => r.id)).toEqual(["mine"]);
    await cmd.run({ on: true });
    expect(rows("expenses").length).toBeGreaterThan(1);
    expect(rows("expenses").filter((r) => !r.$demo).map((r) => r.id)).toEqual(["mine"]);
  });
});

it("Clear that the device refuses is not told as removed", () => {
  const set = localStorage.setItem, full = vi.spyOn(localStorage, "setItem").mockImplementation((k: string, v: string) => { if (k.startsWith("utopia:data:")) throw new Error("quota"); store.set(k, v); });
  try { clearSamples(); } finally { full.mockRestore(); localStorage.setItem = set; }
  expect(undos).toEqual([]);
});

it("Clear that the device refuses for one app only can still be undone for the others", () => {
  library.install(load("habits"));
  library.save("habits", withSample(load("habits"), undefined));
  const before = rows("expenses").length, set = localStorage.setItem;
  const full = vi.spyOn(localStorage, "setItem").mockImplementation((k: string, v: string) => { if (k === "utopia:data:habits") throw new Error("quota"); store.set(k, v); });
  try { clearSamples(); } finally { full.mockRestore(); localStorage.setItem = set; }
  expect(rows("expenses")).toHaveLength(0);
  undos.at(-1)!();
  expect(rows("expenses")).toHaveLength(before);
});
