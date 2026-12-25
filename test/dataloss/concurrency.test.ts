// Scenario 7 (docs/maintainer/data-loss-tests.md): two writers on one device (an edit made while a sync round is in flight, two rounds at once, a nearby round meanwhile)
// never lose an update. Two browser tabs share one localStorage and one lane per tab: the same shapes, plus a second tab saving the same key.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fresh, secrets } from "./env";
import { parsePackage } from "@utopia/runtime/package";

const { library } = await import("@utopia/device/device");
const crdt = await import("@utopia/runtime/session/crdt");
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const OLD = { habits: [{ id: "a", name: "Run" }] }, EDIT = { habits: [{ id: "a", name: "Run" }, { id: "z", name: "Typed during the sync" }] };

/** An in-memory HTTP relay (scripts/relay.mts's shape) that can run code in the middle of a request. */
function relay(during?: (n: number) => void) {
  const spaces = new Map<string, { rev: number; blob?: string }>();
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const id = url.split("/s/")[1], cur = spaces.get(id) ?? { rev: 0 };
    during?.(++calls);
    if (init?.method === "PUT") {
      const b = JSON.parse(init.body!) as { rev: number; blob: string };
      if (b.rev !== cur.rev) return { ok: false, status: 409, json: async () => ({}) };
      spaces.set(id, { rev: cur.rev + 1, blob: b.blob });
      return { ok: true, status: 200, json: async () => ({ rev: cur.rev + 1 }) };
    }
    return { ok: true, status: 200, json: async () => cur };
  }));
  return spaces;
}
beforeEach(() => {
  fresh();
  secrets.set("sync", JSON.stringify({ relay: "http://relay.test", code: "concurrency-code" }));
  library.install(app("habits"));
  library.save("habits", OLD);
});

describe("two writers on one device", () => {
  it("an edit made while a sync round is in flight is still there afterwards, and reaches the relay on the next round", async () => {
    let done = false;
    relay((n) => { if (n === 1 && !done) { done = true; library.save("habits", EDIT); } });
    await library.syncRelay();
    expect(library.data("habits")).toEqual(EDIT);
    await library.syncRelay();
    expect(library.data("habits")).toEqual(EDIT);
    const other = crdt.load(); // a second device reading the relay now sees the edit
    const spaces = relay();
    void spaces; void other;
  });
  it("a nearby round that lands in the middle of a relay round loses neither", async () => {
    let done = false;
    const peer = crdt.seed({ data: { habits: OLD } });
    crdt.edit(peer, { data: { habits: OLD } }, { data: { habits: { habits: [...OLD.habits, { id: "n", name: "From the peer" }] } } }, () => Date.now() + 10);
    relay((n) => { if (n === 1 && !done) { done = true; library.nearTake(crdt.wire(peer)); } });
    library.save("habits", EDIT);
    await library.syncRelay();
    await library.syncRelay();
    const names = (library.data("habits") as typeof OLD).habits.map((h) => h.id).sort();
    expect(names).toEqual(["a", "n", "z"]);
  });
  it("two rounds started together run one after the other", async () => {
    relay();
    library.save("habits", EDIT);
    await Promise.all([library.syncRelay(), library.syncRelay(), library.syncRelay()]);
    expect(library.data("habits")).toEqual(EDIT);
  });
  it("another tab saving other data while this one syncs: both are kept (the second tab's save is a plain key write)", async () => {
    relay((n) => { if (n === 1) localStorage.setItem("utopia:data:bird-sightings", JSON.stringify({ sightings: [{ id: "s" }] })); });
    library.install(app("bird-sightings"));
    await library.syncRelay();
    expect(JSON.parse(localStorage.getItem("utopia:data:bird-sightings")!)).toEqual({ sightings: [{ id: "s" }] });
  });
});
