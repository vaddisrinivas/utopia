// Live shared data: one app's slice on its own share code, merged like a library; editors sign, viewers only read, removal moves the code.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, hexToBytes } from "@noble/curves/utils.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { can, type Members } from "@utopia/runtime/session/session";
import { Closed, handOver, joinShare, newShare, people, rotate, sendRequest, shareText, slice, syncShare, within, type Share, type Slice } from "@utopia/runtime/session/shared";
import { moveCard } from "@utopia/blocks/board";
import { seal, space } from "@utopia/runtime/session/sync";
import { keyOf } from "@utopia/spec/sign";

const pkg = { name: "Groceries", utopia: { id: "groceries" } };
const lib = (items: { id: string; t: string }[], extra = {}) => ({
  order: ["groceries", "notes"], apps: { groceries: pkg, notes: { name: "Notes" } },
  data: { groceries: { items }, notes: { pages: [{ id: "p", t: "private" }] } }, signers: {}, gone: { "notes/pages/x": 1 }, conflicts: [], ...extra,
});

describe("slices", () => {
  it("takes one app out of a library and puts a merged one back, leaving the rest", () => {
    const s = slice(lib([{ id: "1", t: "Milk" }]), "groceries");
    expect(s).toMatchObject({ order: ["groceries"], apps: { groceries: pkg }, data: { groceries: { items: [{ id: "1", t: "Milk" }] } } });
    expect(JSON.stringify(s)).not.toContain("private");
    const back = within(lib([]), "groceries", { ...s, data: { groceries: { items: [{ id: "2", t: "Eggs" }] } } });
    expect(back.data).toEqual({ groceries: { items: [{ id: "2", t: "Eggs" }] }, notes: { pages: [{ id: "p", t: "private" }] } });
    expect(within(lib([]), "groceries", {})).toEqual(lib([])); // a fresh space changes nothing
  });
  it("link text carries the owner's public key, never a signing key; joiners are viewers until added", () => {
    const c = newShare("http://relay", "groceries"), j = joinShare(shareText(c));
    expect([c.role, j.role, j.code, j.app, j.owner]).toEqual(["owner", "viewer", c.code, "groceries", c.owner]);
    expect(shareText(c)).not.toContain(c.key);
    expect([j.me, j.key]).not.toContain(c.me);
    expect(() => joinShare("utopia-sync:{}")).toThrow("share link");
    expect(() => joinShare(`utopia-share:${JSON.stringify({ relay: "r", code: "c", app: "a" })}`)).toThrow("share link"); // no owner key
    expect([can("owner", "manage"), can("editor", "manage"), can("editor", "write"), can("viewer", "write"), can("viewer", "read")]).toEqual([true, false, true, false, true]);
  });
});

describe("through the relay", () => {
  const dir = mkdtempSync(join(tmpdir(), "relay-share-"));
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

  /** A person's device: its library slice, its share and its last shared base. */
  type P = { c: Share; base: Slice; mine: Slice };
  const person = (c: Share, items: { id: string; t: string }[]): P => ({ c, base: {}, mine: slice(lib(items), "groceries") });
  const round = async (p: P, leave = false, members?: Members) => {
    p.base = await syncShare(p.c, p.base, { ...p.mine, ...(members && { members }) }, undefined, undefined, leave);
    p.mine = slice(within(lib([]), "groceries", p.base), "groceries");
    return p.base;
  };
  const items = (s: Slice) => (s.data?.groceries as { items: { t: string }[] }).items.map((i) => i.t);
  /** Owner adds whoever asked, with that role. */
  const admit = async (owner: P, who: P, role: "editor" | "viewer") => {
    await round(owner);
    const ask = owner.base.asks![who.c.me];
    expect(ask).toBeTruthy();
    await round(owner, false, { ...owner.base.members, [who.c.me]: { role, key: ask.key } });
    await round(who);
  };
  const shared = async (...roles: ("editor" | "viewer")[]) => {
    const owner = person(newShare(relay, "groceries"), [{ id: "1", t: "Milk" }]);
    await round(owner);
    const rest: P[] = [];
    for (const role of roles) {
      const p = person(joinShare(shareText(owner.c)), []);
      await round(p); // reads, and asks to be added
      await admit(owner, p, role);
      rest.push(p);
    }
    return [owner, ...rest];
  };
  /** Writes a push straight to the relay, as a device with the code but maybe no right to write would. */
  const forge = async (c: Share, body: Slice, by = c.me, key = c.key) => {
    const s = space(c.code), u = `${relay}/s/${s.id}`, { rev } = (await fetch(u).then((r) => r.json())) as { rev: number };
    const signed = JSON.stringify(body), sig = bytesToHex(ed25519.sign(new TextEncoder().encode(`${s.id}:${rev + 1}:${signed}`), hexToBytes(key)));
    const put = await fetch(u, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob: seal(s.key, { signed, by, sig }, s.id, rev + 1) }) });
    expect(put.ok).toBe(true);
  };
  const tamper = (p: P, t: string): Slice => ({ ...p.base, data: { groceries: { items: [{ id: "x", t }] } } });

  it("an editor the owner added changes the data; the relay holds only ciphertext", async () => {
    const owner = person(newShare(relay, "groceries"), [{ id: "1", t: "Milk" }]);
    await round(owner);
    const guest = person(joinShare(shareText(owner.c)), [{ id: "9", t: "Mine" }]);
    expect(items(await round(guest))).toEqual(["Milk"]); // the code reads; guest's own data isn't pushed
    expect(guest.base.members?.[guest.c.me]).toBeUndefined();
    await admit(owner, guest, "editor");
    expect(guest.base.members?.[guest.c.me]?.role).toBe("editor");
    owner.mine.data!.groceries = { items: [{ id: "2", t: "Eggs" }, { id: "1", t: "Milk" }] };
    guest.mine.data!.groceries = { items: [{ id: "3", t: "Rice" }] }; // guest added Rice and ticked Milk off
    await round(owner);
    expect(items(await round(guest))).toEqual(["Eggs", "Rice"]);
    expect(items(await round(owner))).toEqual(["Eggs", "Rice"]);
    expect(Object.values(owner.base.members!).map((m) => m.role).sort()).toEqual(["editor", "owner"]);
    const stored = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("");
    expect(stored).not.toMatch(/Milk|Eggs|Rice|groceries|private/);
  });

  it("per-record roles are enforced on the pushing round: a refused delete is put back and kept as a conflict (K14)", async () => {
    const [owner, guest] = await shared("editor");
    const rules = [{ app: "groceries", table: "items", row: "1", owner: owner.c.me, roles: {}, default: "viewer" as const, at: 0 }];
    guest.mine = { ...guest.mine, data: { groceries: { items: [{ id: "3", t: "Rice" }] } }, rules }; // guest drops Milk (row 1, not theirs) and adds Rice
    const r = await syncShare(guest.c, guest.base, guest.mine);
    expect(r.data?.groceries).toEqual({ items: expect.arrayContaining([{ id: "1", t: "Milk" }, { id: "3", t: "Rice" }]) });
    expect(r.conflicts?.filter((c) => c.path === "items/1")).toHaveLength(1);
  });
  it("a viewer's request reaches the creator over the share's own relay, once (WR6)", async () => {
    const [owner, viewer] = await shared("viewer");
    const req = { id: "r1", app: "groceries", record: "1", from: viewer.c.me, at: 1, base: { t: "Milk" }, change: { t: "Oat milk" }, status: "open" };
    await sendRequest(viewer.c, req);
    await sendRequest(viewer.c, req); // a retry is the same request
    const got = (await round(owner)).requests;
    expect(Object.keys(got ?? {})).toEqual(["r1"]);
    expect(got!.r1).toMatchObject({ change: { t: "Oat milk" }, from: viewer.c.me });
  });
  it("names travel with the ask and the signed roster; a board move and a reassignment from two people both land", async () => {
    const owner = person({ ...newShare(relay, "groceries"), name: "Ana" }, []);
    owner.mine.data!.groceries = { items: [{ id: "1", t: "Milk", stage: "Todo", owner: "", done: "" }, { id: "2", t: "Eggs", stage: "Todo", owner: "" }] };
    await round(owner);
    expect(people(owner.base, owner.c)).toMatchObject({ on: true, role: "owner", count: 1, options: [{ label: "Ana", value: "Ana" }] });
    const guest = person({ ...joinShare(shareText(owner.c)), name: "Ben" }, []);
    await round(guest);
    await round(owner);
    const ask = owner.base.asks![guest.c.me];
    expect(ask.name).toBe("Ben");
    await round(owner, false, { ...owner.base.members, [guest.c.me]: { role: "editor", key: ask.key, name: ask.name } });
    await round(guest);
    expect(people(guest.base, guest.c).members.map((m) => [m.name, m.role, m.me]).sort()).toEqual([["Ana", "owner", false], ["Ben", "editor", true]]);
    expect(people({}, null)).toMatchObject({ on: false, count: 1, members: [] });
    type It = { id: string; t: string; stage: string; owner: string; done?: string };
    const list = (p: P) => (p.mine.data!.groceries as { items: It[] }).items;
    // at once: Ana drags Milk to Done (its rule stamps done), Ben takes Eggs
    owner.mine.data!.groceries = { items: moveCard(list(owner), "1", "Done", { field: "stage" }, undefined, [{ field: "stage", is: "Done", set: { done: "{date}" } }], Date.UTC(2026, 11, 10, 12)) };
    guest.mine.data!.groceries = { items: list(guest).map((i) => (i.id === "2" ? { ...i, owner: "Ben" } : i)) };
    await round(owner);
    await round(guest);
    await round(owner);
    for (const p of [owner, guest]) expect(list(p).map((i) => [i.id, i.stage, i.owner, i.done ?? ""])).toEqual([["1", "Done", "", "2026-12-10"], ["2", "Todo", "Ben", ""]]);
  });

  it("a viewer's edit is refused, and so is anything the code alone or a forged roster writes", async () => {
    const [owner, v] = await shared("viewer");
    v.mine.data!.groceries = { items: [{ id: "9", t: "Viewer" }] };
    await round(v); // a viewer's device only pulls
    expect(items(await round(owner))).toEqual(["Milk"]);
    await forge(v.c, tamper(owner, "Signed by a viewer"));
    expect(items(await round(owner))).toEqual(["Milk"]);
    await forge(v.c, { ...tamper(owner, "Self-made editor"), members: { ...owner.base.members, [v.c.me]: { role: "editor", key: owner.base.members![v.c.me].key } } });
    expect(items(await round(owner))).toEqual(["Milk"]); // the roster no longer matches the owner's signature
    await forge(v.c, tamper(owner, "Owner, says who"), owner.c.me); // claims to be the owner, signed with the viewer's key
    expect(items(await round(v))).toEqual(["Milk"]);
    expect(items(await round(owner))).toEqual(["Milk"]);
  });

  it("a removed editor's changes stop counting; removal moves the rest to a new code without a new link", async () => {
    const [owner, a, b] = await shared("editor", "editor");
    // dropped from the roster: a's signed pushes are ignored from then on
    const { [a.c.me]: _, ...without } = owner.base.members!;
    await round(owner, false, without);
    await round(a);
    await forge(a.c, tamper(owner, "From a"));
    expect(items(await round(b))).toEqual(["Milk"]);
    expect(items(await round(owner))).toEqual(["Milk"]);
    // removed by rotating: b follows on its own, a is told it's over and keeps its copy
    const moved = await rotate(owner.c, { ...owner.mine, members: owner.base.members }, [a.c.me]);
    Object.assign(owner, { c: moved.share, base: moved.base });
    expect(Object.keys(moved.base.members!).sort()).toEqual([owner.c.me, b.c.me].sort());
    const old = b.c.code;
    owner.mine.data!.groceries = { items: [{ id: "4", t: "Tea" }, { id: "1", t: "Milk" }] };
    await round(owner);
    expect(items(await round(b))).toEqual(["Tea", "Milk"]);
    expect(b.c.code).toBe(owner.c.code);
    expect(b.c.code).not.toBe(old);
    await expect(round(a)).rejects.toBeInstanceOf(Closed);
    expect(items(a.base)).toEqual(["Milk"]);
    b.mine.data!.groceries = { items: [{ id: "5", t: "Jam" }, { id: "4", t: "Tea" }, { id: "1", t: "Milk" }] };
    await round(b);
    expect(items(await round(owner))).toEqual(["Jam", "Tea", "Milk"]); // b still edits on the new code
  });

  it("the owner hands the share to an editor: everyone follows, the new owner signs, the old owner stays an editor (HAND1)", async () => {
    const [owner, a, b] = await shared("editor", "viewer");
    await round(owner);
    const old = { code: owner.c.code, owner: owner.c.owner };
    owner.c = await handOver(owner.c, { ...owner.mine, members: owner.base.members }, a.c.me);
    expect(owner.c).toMatchObject({ role: "editor", owner: keyOf(a.c.key) });
    expect(owner.c.code).not.toBe(old.code);
    await round(a); // the new owner follows the signed close, then signs the roster
    expect(a.c).toMatchObject({ role: "owner", owner: keyOf(a.c.key), code: owner.c.code });
    expect(items(await round(b))).toEqual(["Milk"]);
    expect(b.c).toMatchObject({ role: "viewer", owner: keyOf(a.c.key), code: owner.c.code });
    await round(a);
    expect(Object.fromEntries(Object.entries(a.base.members!).map(([k, m]) => [k, m.role]))).toEqual({ [a.c.me]: "owner", [owner.c.me]: "editor", [b.c.me]: "viewer" });
    a.mine.data!.groceries = { items: [{ id: "2", t: "Eggs" }, { id: "1", t: "Milk" }] };
    await round(a);
    expect(items(await round(owner))).toEqual(["Eggs", "Milk"]); // the old owner reads and writes as an editor under the new owner
    await expect(handOver(owner.c, owner.base, a.c.me)).rejects.toThrow("Only the owner");
    await expect(handOver(a.c, a.base, a.c.me)).rejects.toThrow("another person");
  });

  it("someone leaves: the owner drops them on its next round", async () => {
    const [owner, a] = await shared("editor");
    await round(a, true);
    await round(owner);
    expect(Object.keys(owner.base.members!)).toEqual([owner.c.me]);
    expect(owner.base.asks).toEqual({});
    await expect(rotate(a.c, owner.base, [owner.c.me])).rejects.toThrow("Only the owner");
  });
});
