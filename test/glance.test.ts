// The glance (packages/device/glance.ts): what the Wear OS app and Android Auto draw of today's items, numbers and quick actions.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mem = vi.hoisted(() => ({ inbox: [] as { app: string; title: string; body?: string; at: number; info?: true }[], pinned: [] as string[], data: new Map<string, Record<string, unknown>>(), apps: [] as { name: string; utopia: { id: string; icon?: string } }[] }));
vi.mock("@utopia/device/home", () => ({
  day: () => "2026-12-10",
  installed: () => mem.apps,
  onlySamples: () => false,
  lists: (p: { utopia: { id: string } }) => Object.entries(mem.data.get(p.utopia.id) ?? {}).filter(([, v]) => Array.isArray(v)),
  widget: (p: { utopia: { id: string } }) => (p.utopia.id === "water" ? { stats: [{ label: "glasses", value: "3", pct: 0.5 }] } : null),
}));
const library = vi.hoisted(() => ({ pinned: () => mem.pinned, inbox: () => mem.inbox, get: (id: string) => mem.apps.find((a) => a.utopia.id === id) ?? null }));
vi.mock("@utopia/device/device", () => ({ library }));
vi.mock("@utopia/util/libraryPort", async (orig) => ({ ...(await orig<object>()), library }));
vi.mock("@utopia/runtime/registry", () => ({ risky: (a: string) => /^(delete|remove|clear)/.test(a) }));
vi.mock("@utopia/util/brand", () => ({ BRAND: { name: "Utopia" }, schemaUrl: () => "https://example.com/contracts/app.file/v2.schema.json" }));
vi.mock("@utopia/device/voice", () => ({
  voiceIndex: () => ({ v: 1, apps: mem.apps.filter((p) => p.utopia.id !== "vault").map((p) => ({ id: p.utopia.id, name: p.name, actions: p.utopia.id === "water" ? [{ id: "water_up", name: "Water up", args: [] }, { id: "log", name: "Log", args: ["ml"] }, { id: "clear_log", name: "Clear log", args: [] }] : [] })) }),
}));
const { glance } = await import("@utopia/device/glance");

beforeEach(() => {
  mem.pinned = [];
  mem.inbox = [];
  mem.apps = [{ name: "Tasks", utopia: { id: "tasks", icon: "✅" } }, { name: "Water log", utopia: { id: "water", icon: "💧" } }, { name: "Vault", utopia: { id: "vault" } }];
  mem.data = new Map([
    ["tasks", { tasks: [
      { id: 1, list: "Home", title: "Buy milk", done: false },
      { id: 2, title: "Old thing", due: "2026-12-01" },
      { id: 3, title: "Next week", due: "2026-12-17" },
      { id: 4, title: "Finished", done: true, due: "2026-12-10" },
      { id: 5, title: "Someday" },
    ] }],
    ["vault", { items: [{ id: 1, title: "secret", done: false }] }],
  ]);
});

describe("glance", () => {
  it("lists open items due today or before, late first, from apps a voice can reach", () => {
    expect(glance().items).toEqual([
      { key: "tasks/2", app: "tasks", icon: "✅", text: "Old thing", late: true },
      { key: "tasks/1", app: "tasks", icon: "✅", text: "Buy milk" },
    ]);
  });
  it("shows the pinned apps' numbers and screen-free actions that need no value", () => {
    mem.pinned = ["water"];
    expect(glance()).toMatchObject({ items: [{ key: "tasks/2" }, { key: "tasks/1" }], apps: [{ id: "water", name: "Water log", icon: "💧", stats: [{ label: "glasses", value: "3" }], actions: [{ id: "water_up", name: "Water up" }, { id: "clear_log", name: "Clear log" }] }] });
    expect(glance().apps[0].stats[0]).not.toHaveProperty("pct");
  });
  it("gives every app a glance view from its own data: text, ring, stats, a short list and buttons that run its actions", () => {
    mem.pinned = ["water", "tasks"];
    const [water, tasks] = glance().apps;
    expect(water.view).toEqual([
      { t: "text", text: "Water log" },
      { t: "ring", pct: 0.5, label: "glasses" },
      { t: "stat", label: "glasses", value: "3" },
      { t: "input", label: "Log", app: "water", action: "log" },
      { t: "button", label: "Water up", app: "water", action: "water_up" },
      { t: "button", label: "Clear log", app: "water", action: "clear_log", risky: true }, // a car holds this one for the phone (ADR 0035)
    ]);
    expect(tasks.view).toEqual([{ t: "text", text: "Tasks" }, { t: "list", items: ["Old thing", "Buy milk"], keys: ["tasks/2", "tasks/1"] }]);
  });
  it("gives a wrist more than reading: a chart of the first number series, the first saved place, and one-value actions as a stepper (numbers) or an input (text)", () => {
    mem.pinned = ["water", "tasks"];
    mem.data.set("water", { log: [{ id: 1, ml: 200 }, { id: 2, ml: 250 }, { id: 3, ml: 300 }] });
    mem.data.set("tasks", { tasks: [], spots: [{ id: 1, name: "Cafe", lat: 12.5, lon: 77 }] });
    const [water, tasks] = glance().apps;
    expect(water.view).toContainEqual({ t: "chart", label: "log · ml", points: [200, 250, 300] });
    expect(water.view).toContainEqual({ t: "stepper", label: "Log", value: 300, step: 1, app: "water", action: "log" });
    mem.data.set("water", { log: [{ id: 1, note: "a" }] });
    expect(glance().apps[0].view).toContainEqual({ t: "input", label: "Log", app: "water", action: "log" });
    expect(tasks.view).toContainEqual({ t: "map", name: "Cafe", lat: 12.5, lon: 77 });
  });
  it("names the one number the tile and complication show: the first pinned app's, else what is open today", () => {
    expect(glance().stat).toEqual({ label: "today", value: "2" });
    mem.pinned = ["water"];
    expect(glance().stat).toEqual({ label: "glasses", value: "3", pct: 0.5 });
  });
  it("without pins, shows the apps that have something today", () => {
    expect(glance().apps.map((a) => a.id)).toEqual(["tasks"]);
  });
  it("lists audio links and saved places by what the rows hold, and the inbox as messages (cars, ADR 0035)", () => {
    mem.data.set("tasks", { tasks: [], tracks: [{ id: 1, title: "Intro", file: "https://x.test/a.mp3?t=1" }, { id: 2, title: "Page", file: "https://x.test/a.html" }], spots: [{ id: 1, name: "Cafe", lat: 12.5, lon: 77 }, { id: 2, name: "No pin" }, { id: 3, title: "Alt", lat: 1, lng: 2 }] });
    mem.inbox = [{ app: "tasks", title: "Due", body: "Buy milk", at: 5 }, { app: "tasks", title: "FYI", at: 4, info: true }];
    const g = glance();
    expect(g.media).toEqual([{ key: "tracks/1", app: "tasks", title: "Intro", url: "https://x.test/a.mp3?t=1" }]);
    expect(g.places).toEqual([{ key: "spots/1", app: "tasks", name: "Cafe", lat: 12.5, lon: 77 }, { key: "spots/3", app: "tasks", name: "Alt", lat: 1, lon: 2 }]);
    expect(g.messages).toEqual([{ id: "5", app: "tasks", from: "Tasks", title: "Due", text: "Buy milk" }]);
  });
});
