// A first visit by a link to a starter app installs that app signed by its publisher. The start-up loop (src/app/_layout.tsx) then runs over what loadStarters gives it: it must not throw, and the other starters still arrive.
import { describe, expect, it } from "vitest";

const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const { loadStarters, startersNow, STARTER_IDS } = await import("@utopia/runtime/startersLoad");
const { library } = await import("@utopia/device/device");

describe("first run after opening a starter by link", () => {
  it("skips the copy pinned to its publisher and installs the rest", async () => {
    disk.set("utopia:signer:business-card", "dd515de7");
    for (const p of await loadStarters()) if (STARTER_IDS.includes(p.utopia.id)) library.install(p); // the loop's first-run branch
    expect(STARTER_IDS.filter((id) => id !== "business-card" && !library.get(id))).toEqual([]);
    expect(library.get("business-card")).toBeFalsy();
    expect(startersNow().map((p) => p.utopia.id)).toContain("business-card"); // still counted as shipped with Utopia
  });
});
