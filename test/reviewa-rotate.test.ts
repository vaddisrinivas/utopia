// @no-shell
// Removing someone when the network drops half way: nobody may be moved to a code the owner is not on.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Members } from "@utopia/runtime/session/session";
import { handOver, joinShare, newShare, rotate, shareText, slice, syncShare, type Share, type Slice } from "@utopia/runtime/session/shared";
import { space } from "@utopia/runtime/session/sync";

const lib = (items: { id: string; t: string }[]) => ({ order: ["g"], apps: { g: { name: "G", utopia: { id: "g" } } }, data: { g: { items } }, signers: {} });
const texts = (s: Slice) => ((s.data?.g as { items: { t: string }[] } | undefined)?.items ?? []).map((i) => i.t).sort();
let relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-reviewa-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());

async function three() {
  const owner = newShare(relay, "g"), ann = joinShare(shareText(owner)), bob = joinShare(shareText(owner));
  let base = await syncShare(owner, {}, lib([{ id: "1", t: "Milk" }]) as Slice);
  await syncShare(ann, {}, {}); await syncShare(bob, {}, {});
  base = await syncShare(owner, base, slice(base, "g"));
  const members: Members = { ...base.members, ...Object.fromEntries(Object.entries(base.asks!).map(([k, a]) => [k, { role: "editor" as const, key: a.key }])) };
  base = await syncShare(owner, base, { ...slice(base, "g"), members });
  return { owner, ann, bob, base, annBase: await syncShare(ann, {}, {}) };
}
/** Fails every write to `id`, or (with no id) the second write to any space after the first member notice. */
async function broken(match: (url: string) => boolean, f: () => Promise<unknown>) {
  const real = globalThis.fetch;
  globalThis.fetch = ((u: string, i?: RequestInit) => (i?.method === "PUT" && match(String(u)) ? Promise.reject(new Error("offline")) : real(u, i))) as typeof fetch;
  try { await expect(f()).rejects.toThrow("offline"); } finally { globalThis.fetch = real; }
}
/** Ann adds an item; the owner, as it stands, must see it. */
async function together(owner: Share, base: Slice, ann: Share, annBase: Slice) {
  const before = await syncShare(ann, annBase, slice(annBase, "g"));
  const items = [...(before.data!.g as { items: { id: string; t: string }[] }).items, { id: "2", t: "Eggs" }];
  await syncShare(ann, before, { ...slice(before, "g"), data: { g: { items } } });
  expect(texts(await syncShare(owner, base, slice(base, "g")))).toEqual(["Eggs", "Milk"]);
}

describe("a removal or hand-over that fails half way", () => {
  it("removal: the old space could not be closed", async () => {
    const { owner, ann, bob, base, annBase } = await three();
    const old = space(owner.code).id;
    await broken((u) => u.includes(old), () => rotate(owner, base, [bob.me]));
    await together(owner, base, ann, annBase);
  });
  it("hand-over: the old space could not be closed", async () => {
    const { owner, ann, bob, base, annBase } = await three();
    const old = space(owner.code).id;
    await broken((u) => u.includes(old), () => handOver(owner, base, bob.me));
    await together(owner, base, ann, annBase);
  });
  it("removal: the word to members fails after the move: the owner still moves, and tells next round", async () => {
    const { owner, ann, bob, base, annBase } = await three();
    const old = space(owner.code).id, real = globalThis.fetch;
    let closed = false;
    globalThis.fetch = ((u: string, i?: RequestInit) => {
      if (i?.method !== "PUT") return real(u, i);
      if (closed) return Promise.reject(new Error("offline"));
      closed = String(u).includes(old);
      return real(u, i);
    }) as typeof fetch;
    let moved: Awaited<ReturnType<typeof rotate>>;
    try { moved = await rotate(owner, base, [bob.me]); } finally { globalThis.fetch = real; }
    expect(moved.share.code).not.toBe(owner.code);
    expect(moved.base.head).toBeUndefined();
    await together(moved.share, moved.base, ann, annBase);
    expect((await syncShare(moved.share, moved.base, slice(moved.base, "g"))).head).toBeDefined();
  });
});
