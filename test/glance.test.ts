// The glance (src/utopia/glance.ts): what the Wear OS app and Android Auto draw of today's items, numbers and quick actions.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mem = vi.hoisted(() => ({ inbox: [] as { app: string; title: string; body?: string; at: number; info?: true }[], pinned: [] as string[], data: new Map<string, Record<string, unknown>>(), apps: [] as { name: string; utopia: { id: string; icon?: string } }[] }));
vi.mock("../src/utopia/home", () => ({
  day: () => "2026-12-10",
  installed: () => mem.apps,
  lists: (p: { utopia: { id: string } }) => Object.entries(mem.data.get(p.utopia.id) ?? {}).filter(([, v]) => Array.isArray(v)),
  widget: (p: { utopia: { id: string } }) => (p.utopia.id === "water" ? { stats: [{ label: "glasses", value: "3", pct: 0.5 }] } : null),
}));
vi.mock("../src/utopia/device", () => ({ library: { pinned: () => mem.pinned, inbox: () => mem.inbox } }));
vi.mock("../src/brand", () => ({ BRAND: { name: "Utopia" } }));
vi.mock("../src/utopia/voice", () => ({
  voiceIndex: () => ({ v: 1, apps: mem.apps.filter((p) => p.utopia.id !== "vault").map((p) => ({ id: p.utopia.id, name: p.name, actions: p.utopia.id === "water" ? [{ id: "water_up", name: "Water up", args: [] }, { id: "log", name: "Log", args: ["ml"] }] : [] })) }),
}));
const { glance } = await import("../src/utopia/glance");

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
    expect(glance()).toMatchObject({ items: [{ key: "tasks/2" }, { key: "tasks/1" }], apps: [{ id: "water", name: "Water log", icon: "💧", stats: [{ label: "glasses", value: "3" }], actions: [{ id: "water_up", name: "Water up" }] }] });
    expect(glance().apps[0].stats[0]).not.toHaveProperty("pct");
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
