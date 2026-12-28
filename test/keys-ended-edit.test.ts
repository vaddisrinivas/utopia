// The folder round after a removal (ADR 0168): what a removed device that still has the storage login writes there is held, and your own devices are not.
import { beforeEach, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import type { Rooms } from "@utopia/sync/devicekeys";

type Dev = { name: string; ls: Map<string, string>; keys: Map<string, string>; lib: ReturnType<typeof crdt.load>; base: unknown };
let cur: Dev;
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.ls.get(k) ?? null, setItem: (k: string, v: string) => void cur.ls.set(k, String(v)), removeItem: (k: string) => void cur.ls.delete(k) } });
const crdt = await import("@utopia/runtime/session/crdt");
const { syncFolder } = await import("@utopia/sync/folder");
const { homeStore, sealedStore, setReadable, storeKeys } = await import("@utopia/sync/sealed");
const { heldGroups, heldOps, heldView, lookInside, tidyHeld } = await import("@utopia/sync/hold");
const { keep } = await import("@utopia/sync/devicesync");
const { answer, approve, confirm, enable, matchFor, requests, revoke, round } = await import("@utopia/sync/devicekeys");

const CODE = "keys-ended-edit-1", files = new Map<string, string>();
const disk = { name: "t", list: async () => [...files.keys()], read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t), remove: async (n: string) => void files.delete(n) } as unknown as Store;
const relay = (boxes = new Map<string, { rev: number; blob?: string }>()): Rooms => (s) => {
  const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!;
  return { get: async () => ({ ...b }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) };
};
type Data = Record<string, Record<string, unknown>>;
const lib = (data: Data) => ({ order: Object.keys(data), apps: Object.fromEntries(Object.keys(data).map((id) => [id, { name: id, utopia: { id } }])), grants: {}, data });
const on = (d: Dev) => { cur = d; crdt.identify(d.name.toLowerCase().padEnd(16, "0"), d.name); };
const data = (d: Dev) => (crdt.snapshot(d.lib) as { data: Data }).data;
const edit = (d: Dev, next: Data) => { on(d); crdt.edit(d.lib, crdt.snapshot(d.lib) as never, lib(next)); };
/** A round as device.ts runs it; `to` in place of its own store. */
const sync = async (d: Dev, to?: Store) => { on(d); await syncFolder(to ?? (await homeStore(disk, CODE))!, d.lib, d.base); tidyHeld(d.lib); d.base = crdt.snapshot(d.lib); d.ls.set("utopia:folderAt", "1"); };
const dev = (name: string): Dev => ({ name, ls: new Map(), keys: new Map(), lib: crdt.load(), base: null });
let A: Dev, B: Dev, L: Dev, io: Rooms, gone: string, old: Uint8Array[];
const join = async (d: Dev) => {
  on(d); await round(keep, CODE, io, d.name);
  on(A); const { id } = (await requests(keep.get()!, io))[0]!; await approve(keep, io, id); const n = matchFor(keep.get()!, id);
  on(d); await round(keep, CODE, io, d.name); confirm(keep, n); await round(keep, CODE, io, d.name);
  return id;
};
const remove = async () => { on(L); old = storeKeys(CODE); on(A); await revoke(keep, io, gone); };
/** `d` hears of the removal and its person says yes. */
const follows = async (d: Dev) => { on(d); expect(await round(keep, CODE, io, d.name)).toBe("held"); for (const q of keep.get()!.ask!) answer(keep, q.by, true, q.outs); expect(await round(keep, CODE, io, d.name)).toBe("on"); };
const held = (d: Dev) => { on(d); return heldGroups().map((g) => [g.name, lookInside(g.id).map((x) => `${x.path.join("/")}=${x.value}`).sort()]); };
beforeEach(async () => {
  files.clear(); io = relay();
  [A, B, L] = [dev("Mac"), dev("Tablet"), dev("Lost")];
  on(A); await enable(keep, CODE, io, "Mac");
  await join(B); gone = await join(L);
  edit(A, { notes: { title: "mine" } });
  for (const d of [A, B, L, A]) await sync(d);
});

it.each(["under the key it knew", "with no seal at all"])("an edit it writes after its removal, %s, is held under its name; yours go on syncing", async (how) => {
  await remove();
  await sync(A);
  files.clear(); // it puts its own library in place of yours
  edit(L, { notes: { title: "theirs" }, planted: { x: 1 } });
  await sync(L, how.startsWith("with") ? disk : sealedStore(disk, old));
  edit(A, { notes: { title: "mine", more: "new" } });
  await sync(A);
  expect(data(A)).toEqual({ notes: { title: "mine", more: "new" } });
  expect(held(A)).toEqual([["Lost", expect.arrayContaining(["notes/title=theirs", "planted/x=1"])]]);
  expect([...files.keys()].sort()).toEqual(["notes.data.json", "notes.utopia.json", "utopia.crdt.json", "utopia.json"]);
  await follows(B); await sync(B);
  expect([data(B), held(B)]).toEqual([data(A), []]); // asked once, on the device that found it
});

it("right after a removal your own files, still under the ended key, are not held, and are sealed anew", async () => {
  await remove();
  await sync(A);
  expect(held(A)).toEqual([]);
  for (const n of files.keys()) await expect(sealedStore(disk, old).read(n)).rejects.toThrow("another sync code");
});

it("one readable file it changed stops nothing: it is held once it is not just an upload on its way", async () => {
  await remove();
  await sync(A);
  await follows(B); edit(B, { notes: { title: "from the tablet" } }); await sync(B);
  files.set("notes.data.json", '{\n "title": "theirs"\n}\n');
  await expect(sync(A)).rejects.toThrow("still uploading");
  const t = Date.now(), now = vi.spyOn(Date, "now").mockReturnValue(t + 5 * 60_000);
  await expect(sync(A)).rejects.toThrow("still uploading");
  now.mockReturnValue(t + 11 * 60_000);
  await sync(A);
  now.mockRestore();
  expect([data(A), held(A)]).toEqual([{ notes: { title: "from the tablet" } }, [["", ["notes/title=theirs"]]]]);
  await sync(A);
  expect(files.get("notes.data.json")).toMatch(/^utopia-sealed/);
});

it("a missing app under an index it wrote is not a deletion", async () => {
  edit(A, { notes: { title: "mine" }, second: { y: 1 } });
  await sync(A);
  await remove(); await sync(A);
  files.delete("second.data.json");
  files.set("utopia.json", '{"app":"Utopia","order":["notes"],"grants":{}}');
  await sync(A);
  expect(data(A).second).toEqual({ y: 1 });
  expect(files.has("second.data.json")).toBe(true);
});

it("a listed device that keeps its files readable is not taken for the removed one", async () => {
  on(B); setReadable(true); await sync(B);
  await sync(A);
  await remove();
  await follows(B);
  let proof = "";
  for (const title of ["from the tablet", "again"]) {
    edit(B, { notes: { title } });
    await sync(B);
    expect(files.get("notes.data.json")).toContain(title); // readable
    proof = JSON.parse(files.get("utopia.json")!).vouch;
    expect(proof).toMatch(/^[0-9a-f]{64}$/);
    await sync(A);
    expect([data(A).notes, held(A)]).toEqual([{ title }, []]);
  }
  // the removed one can't borrow that proof for an index of its own
  files.clear();
  edit(L, { notes: { title: "theirs" } });
  await sync(L, disk);
  files.set("utopia.json", JSON.stringify({ ...JSON.parse(files.get("utopia.json")!), vouch: proof }));
  await sync(A);
  expect([data(A).notes, held(A)]).toEqual([{ title: "again" }, [["Lost", expect.arrayContaining(["notes/title=theirs"])]]]);
});

it("with readable files on this device there is no such protection: what the removed one writes there is taken, and nothing of yours is lost", async () => {
  on(A); setReadable(true); await sync(A);
  await remove();
  await sync(A);
  edit(L, { notes: { title: "mine", theirs: "x" } });
  await sync(L, disk);
  edit(A, { notes: { title: "mine", more: "new" } });
  await sync(A);
  expect([data(A), held(A)]).toEqual([{ notes: { title: "mine", more: "new", theirs: "x" } }, []]);
});

it("a listed device that wrote before it followed the removal: held for a while, gone once it follows", async () => {
  await remove(); await sync(A);
  edit(B, { notes: { title: "from the tablet" } });
  on(B); const before = storeKeys(CODE);
  files.clear();
  await sync(B, sealedStore(disk, before)); // it does not know yet
  await sync(A);
  expect(held(A)).toEqual([["Tablet", ["notes/title=from the tablet"]]]);
  await follows(B); await sync(B);
  await sync(A);
  expect([data(A).notes, held(A)]).toEqual([{ title: "from the tablet" }, []]);
});

it("the first round after an update from 2.8.7 takes what your devices wrote before it", async () => {
  await remove();
  edit(B, { notes: { title: "from the tablet" } });
  on(B); await sync(B, sealedStore(disk, storeKeys(CODE)));
  A.ls.delete("utopia:storeWatch:t");
  await sync(A);
  expect([data(A).notes, held(A)]).toEqual([{ title: "from the tablet" }, []]);
  expect(A.ls.get("utopia:storeWatch:t")).toBe("1");
});

it.each(["one of your devices", "both, before they synced again"])("TAKE-held: taken on the screen by %s, it is on every device once, with nothing left to ask", async (who) => {
  await remove();
  await sync(A);
  files.clear(); // it puts its own library in place of yours
  edit(L, { notes: { title: "mine", more: "from the lost one" }, planted: { list: [{ id: "x", n: 1 }] } });
  await sync(L, sealedStore(disk, old));
  const planted = new Map(files);
  await sync(A);
  const yours = new Map(files), lay = (m: Map<string, string>) => { files.clear(); m.forEach((t, n) => files.set(n, t)); };
  lay(planted); // the other one comes by before Mac's round
  await follows(B); await sync(B);
  lay(yours);
  const take = async (d: Dev) => {
    on(d);
    const ops = heldOps({ get: () => null, nearTake: (x) => crdt.take(d.lib, x), syncSoon: () => undefined }), [v] = heldView();
    expect(v!.groups).toHaveLength(1);
    expect(v!.groups[0]!.line).toContain("Lost");
    expect(ops.inside(v!.groups[0]!.id).map((l) => l.line)).toEqual(expect.arrayContaining(["notes › more: from the lost one"]));
    expect(ops.take(v!.groups[0]!.id)).toMatch(/^✓/);
    expect(heldView()).toEqual([]);
  };
  await take(A);
  if (who.startsWith("both")) await take(B);
  for (let i = 0; i < 3; i++) for (const d of [A, B]) await sync(d);
  for (const d of [A, B]) {
    expect(data(d), d.name).toEqual({ notes: { title: "mine", more: "from the lost one" }, planted: { list: [{ id: "x", n: 1 }] } });
    on(d);
    expect(heldView(), d.name).toEqual([]);
    expect(crdt.conflicts(d.lib), d.name).toEqual([]);
  }
});
