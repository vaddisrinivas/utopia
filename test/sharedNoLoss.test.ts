// @no-shell
// No data loss in shared spaces (owner's rule): leaving, removing someone and re-keying never take away what any member made or holds.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Members } from "@utopia/runtime/session/session";
import { Closed, joinShare, newShare, rotate, shareText, slice, syncShare, within, type Share, type Slice } from "@utopia/runtime/session/shared";

const pkg = { name: "Groceries", utopia: { id: "groceries" } };
type Item = { id: string; t: string };
const lib = (items: Item[]) => ({ order: ["groceries"], apps: { groceries: pkg }, data: { groceries: { items } }, signers: {} });

describe("shared spaces keep everyone's data", () => {
  const dir = mkdtempSync(join(tmpdir(), "relay-share-loss-"));
  let relay = "";
  let server: { close(): void };
  beforeAll(async () => {
    process.env.RELAY_DIR = dir;
    // @ts-expect-error tsx-only script path
    const { relay: r } = await import("../scripts/relay.mts");
    await new Promise<void>((ok) => r.listen(0, ok));
    relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
    server = r;
  });
  afterAll(() => server.close());

  type P = { c: Share; base: Slice; mine: Slice };
  const person = (c: Share, items: Item[]): P => ({ c, base: {}, mine: slice(lib(items), "groceries") });
  const round = async (p: P, leave = false, members?: Members) => {
    p.base = await syncShare(p.c, p.base, { ...p.mine, ...(members && { members }) }, undefined, undefined, leave);
    p.mine = slice(within(lib([]), "groceries", p.base), "groceries");
    return p.base;
  };
  const items = (s: Slice) => (s.data?.groceries as { items: Item[] }).items.map((i) => i.t).sort();
  /** What the person has on their device: their library part (`mine`), which a round overwrites with the merge and an ended share leaves as it was. */
  const has = (p: P) => items(p.mine);
  const add = (p: P, id: string, t: string) => { (p.mine.data!.groceries as { items: Item[] }).items.unshift({ id, t }); };
  const admit = async (owner: P, who: P, role: "editor" | "viewer") => {
    await round(owner);
    await round(owner, false, { ...owner.base.members, [who.c.me]: { role, key: owner.base.asks![who.c.me].key } });
    await round(who);
  };
  const shared = async (...roles: ("editor" | "viewer")[]) => {
    const owner = person(newShare(relay, "groceries"), [{ id: "1", t: "Milk" }]);
    await round(owner);
    const rest: P[] = [];
    for (const role of roles) {
      const p = person(joinShare(shareText(owner.c)), []);
      await round(p);
      await admit(owner, p, role);
      rest.push(p);
    }
    return [owner, ...rest];
  };

  it("an editor who leaves hands in the last edits first, and keeps their copy", async () => {
    const [owner, a] = await shared("editor");
    add(a, "a1", "Bread"); // made after the last sync, then leaves
    await round(a, true);
    await round(owner);
    expect(items(owner.base)).toEqual(["Bread", "Milk"]);
    expect(Object.keys(owner.base.members!)).toEqual([owner.c.me]); // gone from the roster
    expect(has(a)).toEqual(["Bread", "Milk"]); // and still has everything
  });

  it("the owner closing the share: every member keeps the whole copy, including edits not yet synced", async () => {
    const [owner, a, b] = await shared("editor", "viewer");
    add(a, "a1", "Eggs");
    await round(a);
    await round(owner);
    await round(b);
    add(a, "a2", "Jam"); // not synced yet when the share closes
    const { close } = await import("@utopia/runtime/session/shared");
    await close(owner.c);
    await expect(round(a)).rejects.toBeInstanceOf(Closed);
    await expect(round(b)).rejects.toBeInstanceOf(Closed);
    expect(has(a)).toEqual(["Eggs", "Jam", "Milk"]);
    expect(has(b)).toEqual(["Eggs", "Milk"]);
    expect(has(owner)).toEqual(["Eggs", "Milk"]); // the owner has what was synced; Jam stays only with a
  });

  it("removing someone: what they added stays with everyone, and what they hold stays with them", async () => {
    const [owner, a, b] = await shared("editor", "editor");
    add(a, "a1", "Eggs");
    await round(a);
    await round(owner);
    add(a, "a2", "Jam"); // a's edit made after the last sync: stays on a's device only
    const moved = await rotate(owner.c, { ...owner.mine, members: owner.base.members }, [a.c.me]);
    Object.assign(owner, { c: moved.share, base: moved.base });
    expect(items(owner.base)).toEqual(["Eggs", "Milk"]); // a's synced Eggs survive the move
    expect(items(await round(b))).toEqual(["Eggs", "Milk"]);
    await expect(round(a)).rejects.toBeInstanceOf(Closed);
    expect(has(a)).toEqual(["Eggs", "Jam", "Milk"]); // a keeps everything, Jam too
    expect(Object.keys(owner.base.members!)).not.toContain(a.c.me);
  });

  it("re-keying brings nothing back for someone who was away: what was deleted stays deleted, what was changed stays changed", async () => {
    const [owner, a, b] = await shared("editor", "editor");
    add(owner, "1b", "Eggs"); add(owner, "1c", "Salt");
    for (const p of [owner, a, b]) await round(p);
    const list = owner.mine.data!.groceries as { items: Item[] };
    list.items = list.items.filter((i) => i.id !== "1b").map((i) => (i.id === "1c" ? { ...i, t: "Sea salt" } : i));
    await round(owner);
    add(a, "a1", "Bread"); // what the removed one sent last, not here yet
    await round(a);
    add(b, "b1", "Tea"); // b has been away since before the deletion
    const moved = await rotate(owner.c, { ...owner.mine, members: owner.base.members }, [a.c.me], owner.base);
    Object.assign(owner, { c: moved.share, base: moved.base, mine: slice(within(lib([]), "groceries", moved.base), "groceries") });
    expect(items(owner.base)).toEqual(["Bread", "Milk", "Sea salt"]);
    for (const p of [b, owner, b]) await round(p);
    for (const p of [owner, b]) expect(items(p.base)).toEqual(["Bread", "Milk", "Sea salt", "Tea"]);
  });

  it("re-keying keeps what the others had not synced yet, and a viewer who stays still reads", async () => {
    const [owner, b, v] = await shared("editor", "viewer");
    const [a] = await (async () => { const p = person(joinShare(shareText(owner.c)), []); await round(p); await admit(owner, p, "editor"); return [p]; })();
    add(b, "b1", "Tea"); // b is offline with an unsynced edit while the owner removes a
    add(owner, "o1", "Rice"); // so is the owner
    const moved = await rotate(owner.c, { ...owner.mine, members: owner.base.members }, [a.c.me]);
    Object.assign(owner, { c: moved.share, base: moved.base });
    expect(items(owner.base)).toEqual(["Milk", "Rice"]);
    await round(b); // follows to the new code and hands in Tea
    await round(v);
    expect(b.c.code).toBe(owner.c.code);
    expect(v.c.code).toBe(owner.c.code);
    expect(items(await round(owner))).toEqual(["Milk", "Rice", "Tea"]);
    expect(items(await round(v))).toEqual(["Milk", "Rice", "Tea"]); // viewers read on the new code
    expect(Object.values(owner.base.members!).map((m) => m.role).sort()).toEqual(["editor", "owner", "viewer"]);
  });

  it("a viewer's own edit never reaches the others and never leaves the viewer's device", async () => {
    const [owner, v] = await shared("viewer");
    add(v, "v1", "Mine");
    await round(v);
    await round(owner);
    expect(items(owner.base)).toEqual(["Milk"]);
    expect(has(v)).toContain("Milk");
  });
});
