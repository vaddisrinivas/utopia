// @no-shell
// Start sharing with no relay typed (DEFAULT_RELAY "nostr") must go through the Nostr transport, never fetch a relative "nostr/s/<id>" URL (the live-site share error).
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Io } from "@utopia/runtime/session/sync";

const boxes = new Map<string, { rev: number; blob?: string }>();
import { setNostrIo } from "@utopia/runtime/session/nostrPort";
import { newShare, syncShare } from "@utopia/runtime/session/shared";
beforeAll(() => setNostrIo((_r: string, s: { id: string }): Io => ({ // after the shared setup, which loads the device layer and installs the real Nostr transport
    get: async () => boxes.get(s.id) ?? { rev: 0 },
    put: async (rev, blob) => { if ((boxes.get(s.id)?.rev ?? 0) !== rev) return false; boxes.set(s.id, { rev: rev + 1, blob }); return true; },
})));

afterEach(() => vi.unstubAllGlobals());
describe("share on the default relay", () => {
  it("an owner's first round uses the Nostr transport and sends no HTTP request", async () => {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (u: unknown) => { fetched.push(String(u)); throw new Error(`unexpected fetch ${String(u)}`); });
    const c = newShare("", "groceries");
    expect(c.relay).toBe("nostr");
    const mine = { order: ["groceries"], apps: { groceries: { name: "G" } }, data: { groceries: { items: [] } }, signers: {} };
    await syncShare(c, {}, mine);
    expect(fetched).toEqual([]);
    expect(boxes.size).toBeGreaterThan(0);
  });
});
