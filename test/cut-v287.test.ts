// 2.8.8 syncs and shares only with 2.8.8 or later (ADR 0173). Old side: the released 2.8.7 code (test/fixtures/v287), and 2.6.0 built from its tag (UPGRADE-260). On every route it says "update this device" and writes nothing
// over what this version left; this version reads what 2.8.7 left there once, and takes nothing from a 2.8.7 device itself.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import * as shared from "@utopia/runtime/session/shared";
import * as sync from "@utopia/runtime/session/sync";
import { storeIo } from "@utopia/runtime/session/drive";
import { syncFolder, type Store } from "@utopia/sync/folder";
import { lanIo, lines, serve } from "@utopia/sync/nearby";
import { sealedStore } from "@utopia/sync/sealed";
import { build } from "esbuild";
import * as v287 from "./fixtures/v287/sync.mjs";

/** 2.6.0's own sync code, from git. */
async function from260(): Promise<typeof v287> {
  const dir = mkdtempSync(join(tmpdir(), "v260-")), out = join(import.meta.dirname, `.v260-${process.pid}.mjs`);
  try {
    execFileSync("tar", ["-x", "-C", dir], { input: execFileSync("git", ["archive", "v2.6.0", "packages", "src"], { maxBuffer: 1 << 29 }) });
    writeFileSync(join(dir, "entry.ts"), ["folder", "nearby", "sync", "crdt", "shared"].map((m) => `export * as ${m} from "./packages/sync/${m}";`).join("\n"));
    await build({ entryPoints: [join(dir, "entry.ts")], outfile: out, bundle: true, format: "esm", platform: "neutral", packages: "external", logLevel: "warning" });
    return await import(/* @vite-ignore */ out);
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(out, { force: true }); }
}
const OLD = [["2.8.7", v287], ["2.6.0", await from260()]] as const;

const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) } });

let relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-cut-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());
beforeEach(() => disk.clear());

type S = Record<string, any>;
type Code = Pick<typeof crdt, "seed" | "edit" | "wire" | "snapshot" | "load" | "take" | "identify">;
const UPDATE = /newer Utopia. Update this device/, BEHIND = /older Utopia/;
const lib = (...rows: string[]): S => ({ order: ["notes"], apps: {}, grants: {}, data: { notes: { items: rows.map((id) => ({ id, text: id })) } } });
const rows = (s: S) => (s.data?.notes?.items ?? []).map((r: { id: string }) => r.id).sort();
const plain = (files: Map<string, string>): Store => ({
  name: "mem", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t),
  readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async () => "",
});
/** A device: its store and its edits, by either version's own merge. */
const device = (c: Code, id: string) => {
  let base: S = {}, s = (c.identify(id, id), c.seed(base));
  return { get s() { c.identify(id, id); return s; }, edit(to: S) { c.identify(id, id); c.edit(s, base, to); base = to; return s; }, rows: () => rows(c.snapshot(s) as S) };
};

/** A mailbox as each version's round uses it, and everything in it as bytes. */
type Route = { old(s: ReturnType<typeof crdt.load>, seen: S): Promise<unknown>; now(s: ReturnType<typeof crdt.load>, seen: S): Promise<unknown>; bytes(): Promise<string> };
const seenBy = (m: S) => ({ get: () => m.rev ?? 0, set: (n: number) => void (m.rev = Math.max(n, m.rev ?? 0)), had: () => true, tagged: () => !!m.tag, tag: () => void (m.tag = true), moved: () => !!m.moved, move: () => void (m.moved = true) });
const mailboxes: Record<string, (old: typeof v287) => Route> = {
  "an HTTP relay": (old) => {
    const code = sync.newCode(), a = sync.space2(code), b = old.sync.space2(code);
    return { old: (s, seen) => old.sync.syncCrdt(relay, b, s, seenBy(seen)), now: (s, seen) => sync.syncCrdt(relay, a, s, seenBy(seen)), bytes: async () => (await fetch(`${relay}/s/${a.id}`)).text() };
  },
  "Nostr, a Google account (one blob)": (old) => {
    const code = sync.newCode(), files = new Map<string, string>(), io = () => storeIo(plain(files), "utopia-sync.json");
    return { old: (s, seen) => old.sync.syncCrdt(io(), old.sync.space2(code), s, seenBy(seen)), now: (s, seen) => sync.syncCrdt(io(), sync.space2(code), s, seenBy(seen)), bytes: async () => JSON.stringify([...files]) };
  },
  "a folder with readable files": (old) => {
    const files = new Map<string, string>(), f = plain(files);
    return { old: (s, seen) => old.folder.syncFolder(f, s, seen.base), now: (s, seen) => syncFolder(f, s, seen.base), bytes: async () => JSON.stringify([...files]) };
  },
  "a folder or drive with sealed files": (old) => {
    const files = new Map<string, string>(), f = sealedStore(plain(files), new Uint8Array(32).fill(7));
    return { old: (s, seen) => old.folder.syncFolder(f, s, seen.base), now: (s, seen) => syncFolder(f, s, seen.base), bytes: async () => JSON.stringify([...files]) };
  },
};

describe.each(OLD.flatMap(([v, old]) => Object.entries(mailboxes).map(([n, make]) => [v, n, old, () => make(old)] as const)))("%s over %s", (_v, _n, old, make) => {
  it("what it left is read; from then on it is told to update and writes nothing; its edits come in once it has", async () => {
    const r = make(), a = device(crdt, "aaa"), b = device(old.crdt, "bbb"), [sa, sb] = [{}, {}] as S[], late: string[] = [];
    b.edit(lib("old"));
    await r.old(b.s, sb);
    b.edit(lib("old", "unsent"));
    a.edit(lib("mine"));
    const off = crdt.onLate((who) => void late.push(...who));
    await r.now(a.s, sa);
    off();
    expect(a.rows()).toEqual(["mine", "old"]);
    expect(late).toEqual(["bbb"]); // the person hears which device to update
    const left = await r.bytes();
    for (const more of [["old", "unsent"], ["old", "unsent", "days later"]]) {
      b.edit(lib(...more));
      await expect(r.old(b.s, sb)).rejects.toThrow(UPDATE);
      await expect(r.old(old.crdt.seed({}), {})).rejects.toThrow(UPDATE); // a new 2.8.7 device too
      expect(await r.bytes()).toBe(left);
    }
    a.edit(lib("mine", "old", "meanwhile"));
    await r.now(a.s, sa);
    await expect(r.old(b.s, sb)).rejects.toThrow(UPDATE); // also when a later round sent only what changed
    const b2 = crdt.load(b.s.getMergeableContent() as never); // updated: the same store
    await r.now(b2, sb);
    await r.now(a.s, sa);
    expect(a.rows()).toEqual(["days later", "meanwhile", "mine", "old", "unsent"]);
    expect(rows(crdt.snapshot(b2) as S)).toEqual(a.rows());
  });
});

it.each(OLD)("a readable folder %s left: files edited by hand before and after the move come in", async (_v, old) => {
  const files = new Map<string, string>(), f = plain(files), a = device(crdt, "aaa"), b = device(old.crdt, "bbb"), hand = (id: string) => {
    const d = JSON.parse(files.get("notes.data.json")!);
    files.set("notes.data.json", JSON.stringify({ items: [...d.items, { id, text: id }] }, null, 2) + "\n");
  };
  await old.folder.syncFolder(f, b.edit(lib("old")), undefined);
  hand("by hand");
  a.edit(lib("old"));
  await syncFolder(f, a.edit(lib("old", "mine")), lib("old")); // it knew the folder: a file whose hash is off is an edit, not an upload on its way
  hand("by hand later");
  await expect(old.folder.syncFolder(f, b.edit(lib("old", "unsent")), lib("old"))).rejects.toThrow(); // it stops at the edited file already
  await syncFolder(f, a.s, crdt.snapshot(a.s));
  expect(a.rows()).toEqual(["by hand", "by hand later", "mine", "old"]);
  await syncFolder(f, crdt.load(b.s.getMergeableContent() as never), lib("old"));
  await syncFolder(f, a.s, crdt.snapshot(a.s));
  expect(a.rows()).toEqual(["by hand", "by hand later", "mine", "old", "unsent"]);
});

describe.each(OLD)("nearby, %s", (_v, old) => {
  it("the library refuses what an old device hands over, and takes the same when a person chose it (held changes)", async () => {
    const theirs = old.crdt.wire(device(old.crdt, "bbb").edit(lib("old"))), { library } = await import("@utopia/device/device");
    expect(() => library.nearTake(theirs, true)).toThrow(BEHIND);
    const has = () => rows(crdt.snapshot(crdt.load((library.nearWire() as unknown as { crdt: never }).crdt)) as S);
    expect(has()).toEqual([]);
    library.nearTake(theirs);
    expect(has()).toEqual(["old"]);
  });
  /** Two ends of one connection. */
  const wire = () => { let x: ReturnType<typeof lines>, y: ReturnType<typeof lines>; x = lines((l) => queueMicrotask(() => y.push(l)), () => y.end()); y = lines((l) => queueMicrotask(() => x.push(l)), () => x.end()); return [x, y] as const; };
  const s = sync.space(sync.newCode());
  it("an old device that calls is refused before it sends anything", async () => {
    const [x, y] = wire(), took: unknown[] = [], a = device(crdt, "aaa"), b = device(old.crdt, "bbb");
    a.edit(lib("mine"));
    void serve(y, s, { me: "aaa", wire: () => crdt.wire(a.s), take: (t) => void took.push(t) });
    const { io } = await old.nearby.lanIo(x, s, "bbb");
    await expect(old.sync.syncCrdt(io, s, b.edit(lib("old")))).rejects.toThrow(UPDATE);
    expect(took).toEqual([]);
    x.close();
  });
  it("an old device that is called gives nothing and gets nothing, and is named", async () => {
    const [x, y] = wire(), took: unknown[] = [], a = device(crdt, "aaa"), b = device(old.crdt, "bbb");
    b.edit(lib("old"));
    void old.nearby.serve(y, s, { me: "bbb", wire: () => old.crdt.wire(b.s), take: (t) => void took.push(t) });
    const { io } = await lanIo(x, s, "aaa");
    await expect(sync.syncCrdt(io, s, a.edit(lib("mine")))).rejects.toMatchObject({ message: expect.stringMatching(BEHIND) });
    await sync.syncCrdt(io, s, a.s).catch((e: Error) => expect(e.message).toContain("bbb"));
    expect(a.rows()).toEqual(["mine"]);
    expect(took).toEqual([]);
    x.close();
  });
});

describe.each(OLD)("a shared app, %s", (_v, old) => {
  const app = { utopia: { id: "notes", name: "Notes" }, root: "x", components: {} };
  const slice = (...ids: string[]) => ({ order: ["notes"], apps: { notes: app }, data: { notes: lib(...ids).data.notes } }) as any;
  const bytes = async (code: string) => (await fetch(`${relay}/s/${sync.space(code).id}`)).text();
  /** An owner and an editor on the old version who share, both in step. */
  const start = async () => {
    const o = { ...old.shared.newShare(relay, "notes"), name: "Olga" }, m = { ...old.shared.joinShare(old.shared.shareText(o)), name: "Max" };
    let ob: any = await old.shared.syncShare(o, {}, slice("one")), mb: any = await old.shared.syncShare(m, {}, {} as any);
    ob = await old.shared.syncShare(o, ob, slice("one"));
    ob = await old.shared.syncShare(o, ob, { ...slice("one"), members: { ...ob.members, [m.me]: { role: "editor", key: ob.asks[m.me].key, name: "Max" } } });
    mb = await old.shared.syncShare(m, mb, { ...mb });
    expect(rows(mb)).toEqual(["one"]);
    return { o, m, ob, mb };
  };
  it("a member that updates first writes nothing there and says whose device comes first; then the owner takes it over and the old version is refused", async () => {
    const { o, m, ob, mb } = await start(), before = await bytes(o.code);
    const edited = { ...mb, data: slice("one", "by Max").data };
    await expect(shared.syncShare(m, mb, edited)).rejects.toThrow(BEHIND);
    expect(await bytes(o.code)).toBe(before);
    const space = o.code, was = { ...o }, olgas = { ...ob, data: slice("one", "by Olga").data };
    await expect(shared.syncShare(o, ob, olgas)).rejects.toThrow(/paused/); // the owner says when (ADR 0167): until then nothing is touched
    expect(await bytes(space)).toBe(before);
    const ob2: any = await shared.syncShare(Object.assign(o, { moving: true }), ob, olgas);
    expect(rows(ob2)).toEqual(["by Olga", "one"]);
    expect(o.code).not.toBe(space);
    const left = await bytes(space);
    expect(left).not.toBe(before);
    await expect(old.shared.syncShare(m, mb, edited)).rejects.toThrow(UPDATE);
    await expect(old.shared.syncShare(o, ob, { ...ob, data: slice("one", "second old device").data })).rejects.toThrow(UPDATE);
    expect(await bytes(space)).toBe(left);
    const mb2: any = await shared.syncShare(m, mb, edited); // Max updated: what was typed meanwhile comes in
    expect(rows(mb2)).toEqual(["by Max", "by Olga", "one"]);
  });
  it("someone who may only read is told to wait for the owner too, and the old version can't join a share of this version", async () => {
    const { o } = await start(), v = shared.joinShare(shared.shareText(o));
    await expect(shared.syncShare(v, {}, {} as any)).rejects.toThrow(BEHIND);
    const mine = shared.newShare(relay, "notes");
    await shared.syncShare(mine, {}, slice("one"));
    await expect(old.shared.syncShare(old.shared.joinShare(shared.shareText(mine)), {}, {} as any)).rejects.toThrow(UPDATE);
  });
});
