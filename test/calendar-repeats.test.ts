// A repeating event stands in a calculated list once per day under one id. Saving must leave those ids alone, or a tap after a restart finds no event.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" } }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { AppRuntime } = await import("@utopia/runtime/runtime");

type Row = { id: string; date: string };
type Data = { events: Row[]; view: { occ: Row[] } };
const pkg = parsePackage(JSON.parse(readFileSync("apps/planner-event-calendar.utopia.json", "utf8"))) as UtopiaPackage;
const id = pkg.utopia.id;
beforeEach(() => store.clear());

it("a repeating event is still found by its id after a save and a restart", async () => {
  library.install(pkg); library.grant(id);
  const open = () => new AppRuntime(library.get(id)!, library.data(id), { save: (d) => library.save(id, d) });
  const first = open(), reload = vi.fn(), off = library.onSynced(reload);
  first.write("/ui/q", " "); first.write("/ui/q", "");
  library.save(id, first.data);
  await new Promise((r) => setTimeout(r));
  off();
  const known = new Set((first.data as unknown as Data).events.map((e) => e.id)), saved = (library.data(id) as unknown as Data).view.occ, shown = (open().data as unknown as Data).view.occ;
  expect(new Set(shown.map((o) => o.id)).size, "the app has a repeating event").toBeLessThan(shown.length);
  expect(saved.filter((o) => !known.has(o.id))).toEqual([]);
  expect(shown.filter((o) => !known.has(o.id))).toEqual([]);
  expect(reload).not.toHaveBeenCalled(); // nothing was renamed: the open screen need not load again
});
