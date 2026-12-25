// A picked folder on Android writes over a file and leaves what was behind the new end, unless it is opened to be cleared (429): no round may stop on that.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "@utopia/sync/folder";

/** The disk behind the picker. `clears`: whether the provider empties a file opened with "wt"; `old`: what a slow provider still answers; `left`: writes until the app is killed halfway through one. */
const disk = vi.hoisted(() => ({ files: new Map<string, Uint8Array>(), clears: true, left: Infinity, old: null as Map<string, Uint8Array> | null }));
vi.mock("expo-file-system", () => {
  const over = (n: string, b: Uint8Array, clear: boolean) => {
    const cut = disk.left-- === 0, now = cut ? b.slice(0, (b.length >> 3) * 4 + 1) : b, was = clear ? new Uint8Array() : disk.files.get(n)!, out = new Uint8Array(Math.max(now.length, was.length));
    out.set(was); out.set(now); disk.files.set(n, out);
    if (cut) throw new Error("killed");
  };
  class File {
    constructor(readonly name: string) {}
    get uri() { return `content://tree/${this.name}`; }
    get size() { return 0; } // some cloud providers give no size or an old one: nothing may rest on it
    text = async () => new TextDecoder().decode((disk.old ?? disk.files).get(this.name));
    bytes = async () => disk.files.get(this.name)!.slice();
    write = (t: string | Uint8Array) => over(this.name, typeof t === "string" ? new TextEncoder().encode(t) : t, false);
    open = (mode: string) => { if (mode === "wt" && disk.clears) disk.files.set(this.name, new Uint8Array()); return { writeBytes: async (b: Uint8Array) => over(this.name, b, false), close: () => undefined }; };
    delete = () => disk.files.delete(this.name);
  }
  class Directory {
    name = "UtopiaTest"; exists = true;
    list = () => [...disk.files.keys()].map((n) => new File(n));
    createFile = (n: string) => (disk.files.set(n, new Uint8Array()), new File(n));
  }
  return { File, Directory, FileMode: { Truncate: "wt" } };
});
const ls = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, String(v)), removeItem: (k: string) => void ls.delete(k) });
const crdt = await import("@utopia/runtime/session/crdt");
const { putFiles, readFile, fileName, sum, syncFolder } = await import("@utopia/sync/folder");
const { sealedStore } = await import("@utopia/sync/sealed");
const { openFolder } = await vi.importActual<typeof import("@utopia/sync/store")>("../packages/sync/store.ts");

const KEY = new Uint8Array(32).fill(7), enc = (t: string) => new TextEncoder().encode(t), text = (n: string) => new TextDecoder().decode(disk.files.get(n));
const via = async (sealed = true) => sealedStore((await openFolder())!, KEY, !sealed);
/** 2.8.7's own sealing and folder round, from git. */
const v287 = await (async (): Promise<{ sealedStore: typeof sealedStore; syncFolder: (...a: unknown[]) => Promise<unknown>; crdt: typeof crdt }> => {
  const dir = mkdtempSync(join(tmpdir(), "v287-")), out = join(import.meta.dirname, `.v287-${process.pid}.mjs`);
  try {
    execFileSync("tar", ["-x", "-C", dir], { input: execFileSync("git", ["archive", "v2.8.7", "packages"], { maxBuffer: 1 << 29 }) });
    writeFileSync(join(dir, "entry.ts"), 'export { sealedStore } from "./packages/sync/sealed"; export { syncFolder } from "./packages/sync/folder"; export * as crdt from "./packages/runtime/session/crdt";');
    await build({ entryPoints: [join(dir, "entry.ts")], outfile: out, bundle: true, format: "esm", platform: "neutral", packages: "external", alias: { "@utopia": join(dir, "packages") }, logLevel: "silent" });
    return await import(/* @vite-ignore */ out);
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(out, { force: true }); }
})();
type Dev = { store: ReturnType<typeof crdt.load>; base: unknown };
const dev = (): Dev => ({ store: crdt.load(), base: null });
const lib = (notes: Record<string, unknown>) => ({ order: ["notes"], apps: { notes: { name: "notes", description: "", messages: [], utopia: { v: 1, id: "notes" } } }, data: { notes }, grants: {} }) as unknown as Snapshot;
const edit = (d: Dev, notes: Record<string, unknown>) => crdt.edit(d.store, crdt.snapshot(d.store) as never, lib(notes));
const notes = (d: Dev) => (crdt.snapshot(d.store) as Snapshot).data.notes;
const sync = async (d: Dev, sealed = true) => { const unsure = await syncFolder(await via(sealed), d.store, d.base); d.base = crdt.snapshot(d.store); return unsure; };
let now = Date.UTC(2026, 11, 23, 9);
beforeEach(() => { disk.files.clear(); Object.assign(disk, { clears: true, left: Infinity, old: null }); ls.clear(); ls.set("utopia:folder", "content://tree"); vi.spyOn(Date, "now").mockImplementation(() => now++); });
/** Rounds until one goes through, looking again every eleven minutes. */
const wait = async (d: Dev) => { for (let i = 1; ; i++) try { await sync(d); return i; } catch (e) { if (i > 5) throw e; expect(String(e)).toMatch(/still uploading|is damaged/); now += 11 * 60_000; } };

describe.each([["sealed", true], ["readable", false]] as const)("a picked folder on Android, %s files", (_, sealed) => {
  it.each([["clears a file for writing", true], ["doesn't", false]])("a file that gets shorter keeps syncing where the provider %s", async (_n, clears) => {
    disk.clears = clears;
    const a = dev(), b = dev();
    for (const size of [900, 700, 500, 499, 498, 497, 1, 300]) {
      edit(a, { body: "é".repeat(size) });
      await sync(a, sealed); await sync(b, sealed); await sync(a, sealed);
      expect(notes(b)).toEqual({ body: "é".repeat(size) });
    }
    expect([...disk.files.keys()].filter((n) => n.includes("unfinished"))).toEqual([]);
  });
});

it.each([["sealed", true], ["readable", false]] as const)("2.8.7 reads %s files filled up with spaces, and says what it says to any newer folder", async (_, sealed) => {
  const a = dev(), notice = async () => {
    const b = v287.crdt.load(), s = (await openFolder())!, before = new Map(disk.files), raw = { ...s, read: async (n: string) => (disk.files.has(n) ? text(n) : null) }; // as its own store reads: nothing taken off
    const old = sealed ? v287.sealedStore(raw, KEY) : raw;
    for (const n of disk.files.keys()) expect(JSON.parse((await old.read(n))!), n).toBeTypeOf("object");
    const said = await v287.syncFolder(old, b, null).then(() => "in", (e: Error) => e.message);
    expect(new Map(disk.files)).toEqual(before);
    return said;
  };
  edit(a, { body: "x".repeat(900) }); await sync(a, sealed);
  const clean = await notice();
  disk.clears = false;
  for (const size of [500, 499, 498]) {
    edit(a, { body: "x".repeat(size) }); await sync(a, sealed);
    expect(text("notes.data.json")).toMatch(sealed ? / $/ : / \n$/) /* the newline last: a device without the picker takes a file without one for an older Utopia's */;
    expect(await notice()).toBe(clean);
  }
  expect(clean).toMatch(/newer Utopia. Update this device/);
});

it("a write the folder doesn't show whole fails, and never counts as done", async () => {
  const s = (await openFolder())!;
  for (const clears of [true, false]) {
    Object.assign(disk, { clears, old: null });
    await s.write("a.json", "a longer text");
    disk.old = new Map(disk.files); // still the old text, and the old size
    await expect(s.write("a.json", "short")).rejects.toThrow("Couldn't save a.json to UtopiaTest");
  }
});

it("bytes that get shorter leave nothing behind, and an attachment arrives whole", async () => {
  const s = (await openFolder())!, b = enc("a picture"), n = fileName("notes", sum(b), "png");
  await s.writeBytes("x.bin", enc("a much longer text"), "application/octet-stream");
  await s.writeBytes("x.bin", enc("short"), "application/octet-stream");
  expect(text("x.bin")).toBe("short");
  expect(await putFiles(await via(), new Set([n]), async () => ({ bytes: b, mime: "image/png" }))).toEqual([]);
  expect(await readFile(await via(), n)).toEqual(b);
});

describe("a folder an older Utopia left with an old end behind a file", () => {
  /** Every file in turn, with `n` characters of an older text behind it. */
  const behind = (f: string, n: number) => disk.files.set(f, enc(text(f) + "A".repeat(n)));
  it("is read up to the text's own end mark where the seal proves it, and written clean at the next change", async () => {
    for (const f of ["notes.data.json", "utopia.crdt.json", "utopia.json", "notes.utopia.json"]) for (const n of [1, 2, 3, 21]) {
      disk.files.clear(); ls.delete("utopia:heldWait");
      const a = dev(), b = dev();
      for (let pad = 0; ; pad++) { edit(a, { body: "x".repeat(50 + pad), pad }); await sync(a); if (text(f).includes("=") || pad > 6) break; }
      if (!text(f).includes("=")) continue; // the app's own file never changes here
      behind(f, n);
      expect(await wait(b), `${f} + ${n}`).toBe(1);
      expect(notes(b)).toEqual(notes(a));
    }
  });
  it.each(["my secret", "тайна"])("a readable old end behind a sealed file (%s) is gone after the next round, though nothing changed", async (secret) => {
    for (const f of ["notes.data.json", "utopia.crdt.json", "utopia.json", "notes.utopia.json"]) {
      disk.files.clear(); ls.delete("utopia:heldWait");
      const a = dev(), b = dev();
      for (let pad = 0; pad < 7; pad++) { edit(a, { body: "x".repeat(50 + pad), pad }); await sync(a); if (text(f).includes("=")) break; }
      if (!text(f).includes("=")) continue;
      disk.files.set(f, enc(`${text(f)}": "${secret}" } }\n`));
      await sync(b);
      for (const n of disk.files.keys()) expect(text(n), `${f}: ${n}`).not.toContain(secret);
      const after = new Map(disk.files); await sync(b); expect(new Map(disk.files)).toEqual(after); // once, not at every round
      expect(notes(b)).toEqual(notes(a));
    }
  });
  it("a readable old end is in no copy of a sealed file that never opens", async () => {
    const a = dev(), b = dev();
    for (let pad = 0; ; pad++) { edit(a, { body: "x".repeat(50 + pad) }); await sync(a); if (!text("notes.data.json").includes("=")) break; }
    disk.files.set("notes.data.json", enc(`${text("notes.data.json")}", "diary": "my secret" } }\n`));
    expect(await wait(b)).toBeGreaterThan(1);
    expect([...disk.files.keys()].filter((n) => n.includes("unfinished"))).toHaveLength(1);
    for (const n of disk.files.keys()) expect(text(n), n).not.toContain("my secret");
    expect(notes(b)).toEqual(notes(a));
  });
  it("without an end mark: nothing is guessed, the round waits, and what only a device that is away has comes back with it", async () => {
    const away = dev(), here = dev();
    edit(away, { first: 1 }); await sync(away); await sync(here);
    for (let pad = 0; ; pad++) { edit(away, { first: 1, only: "y".repeat(pad) }); await sync(away); if (!text("utopia.crdt.json").includes("=")) break; }
    const mine = notes(away);
    behind("utopia.crdt.json", 21);
    const damaged = text("utopia.crdt.json");
    edit(here, { first: 1, here: 2 });
    expect(await wait(here)).toBeGreaterThan(1);
    expect([...disk.files.keys()].filter((n) => n.includes("unfinished"))).toHaveLength(1); // kept beside it, sealed
    const aside = [...disk.files.keys()].find((n) => n.includes("unfinished"))!;
    expect(text(aside)).not.toContain(damaged.slice(40, 80));
    expect(await (await via()).read(aside)).toBe(damaged);
    await sync(away); await sync(here);
    expect(notes(here)).toEqual({ ...(mine as object), here: 2 });
    expect(notes(away)).toEqual(notes(here));
  });
  it("another code's folder stays untouched, damaged or not", async () => {
    const a = dev(), b = dev();
    edit(a, { x: 1 }); edit(b, { y: 1 }); await sync(a);
    for (const f of ["", ...disk.files.keys()]) { // damaged one after the other, until none is whole
      if (f) behind(f, 21);
      const before = new Map(disk.files), other = sealedStore((await openFolder())!, new Uint8Array(32).fill(8));
      for (let i = 0; i < 4; i++) { await expect(syncFolder(other, b.store, null)).rejects.toThrow("another sync code"); now += 60 * 60_000; }
      expect(new Map(disk.files)).toEqual(before);
    }
  });
  it("a damaged file never sends anyone to change their sync code", async () => {
    const a = dev(), b = dev(), half = (n: string) => disk.files.set(n, disk.files.get(n)!.slice(0, disk.files.get(n)!.length >> 1));
    edit(a, { x: 1 }); edit(b, { y: 1 }); await sync(a);
    const said = () => sync(b).then(() => "", (e: Error) => e.message), whole = new Map(disk.files);
    for (const n of whole.keys()) { // one of them: this code opens the others
      half(n);
      expect(await said()).toBe(`${n} in the folder is damaged or hasn't arrived whole. Nothing on this device is lost. If it stays that way, Utopia writes it anew by itself after about ten minutes: leave everything in the folder as it is.`);
      disk.files.set(n, whole.get(n)!);
    }
    half("utopia.json"); half("utopia.crdt.json"); // both: it may be either, so the codes are compared first
    expect(await said()).toMatch(/sealed with another sync code, or damaged\. Nothing on this device is lost\. Compare .* If it is the same, the folder is damaged/);
  });
});

it("killed halfway through any write: the others get in again, and nothing is lost", async () => {
  for (let at = 0; at < 4; at++) {
    disk.files.clear(); ls.clear(); ls.set("utopia:folder", "content://tree");
    const a = dev(), b = dev();
    edit(a, { body: "long ".repeat(80) }); await sync(a); await sync(b);
    edit(a, { body: "short" }); disk.left = at;
    await sync(a).catch(() => undefined);
    disk.left = Infinity;
    await wait(b); await sync(a); await sync(b);
    expect(notes(b), `killed in write ${at}`).toEqual({ body: "short" });
    expect(notes(a)).toEqual({ body: "short" });
    for (const n of disk.files.keys()) expect(disk.files.get(n)!.length, n).toBeGreaterThan(0);
  }
});
