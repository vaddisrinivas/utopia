// The glance (src/utopia/glance.ts): what the Wear OS app and Android Auto draw of today's items, numbers and quick actions.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mem = vi.hoisted(() => ({ pinned: [] as string[], data: new Map<string, Record<string, unknown>>(), apps: [] as { name: string; utopia: { id: string; icon?: string } }[] }));
vi.mock("../src/utopia/home", () => ({
  day: () => "2026-12-10",
  installed: () => mem.apps,
  lists: (p: { utopia: { id: string } }) => Object.entries(mem.data.get(p.utopia.id) ?? {}).filter(([, v]) => Array.isArray(v)),
  widget: (p: { utopia: { id: string } }) => (p.utopia.id === "water" ? { stats: [{ label: "glasses", value: "3", pct: 0.5 }] } : null),
}));
vi.mock("../src/utopia/device", () => ({ library: { pinned: () => mem.pinned } }));
vi.mock("../src/utopia/voice", () => ({
  voiceIndex: () => ({ v: 1, apps: mem.apps.filter((p) => p.utopia.id !== "vault").map((p) => ({ id: p.utopia.id, name: p.name, actions: p.utopia.id === "water" ? [{ id: "water_up", name: "Water up", args: [] }, { id: "log", name: "Log", args: ["ml"] }] : [] })) }),
}));
const { glance } = await import("../src/utopia/glance");

beforeEach(() => {
  mem.pinned = [];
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
    expect(glance()).toMatchObject({ items: [{ key: "tasks/2" }, { key: "tasks/1" }], apps: [{ id: "water", name: "Water log", icon: "💧", stats: [{ label: "glasses", value: "3" }], actions: [{ id: "water_up", name: "Water up" }] }] });
    expect(glance().apps[0].stats[0]).not.toHaveProperty("pct");
  });
  it("without pins, shows the apps that have something today", () => {
    expect(glance().apps.map((a) => a.id)).toEqual(["tasks"]);
  });
});
