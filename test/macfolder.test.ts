// @vitest-environment node
// The Mac folder from the page's side (packages/sync/macFolder.ts, store.web.ts) over a fake shell. The shell's own rules run in desktop/mac/checkFolder.swift.
import { beforeEach, expect, it, vi } from "vitest";
import type { Snapshot } from "@utopia/sync/folder";
import { syncFolder } from "./folderRound";

vi.mock("idb-keyval", () => ({ get: async () => undefined, set: async () => {}, del: async () => {} }));
const files = new Map<string, string>(), calls: { op: string; args: Record<string, unknown> }[] = [];
let fails = "", cancel = false;
const call = async (op: string, args: Record<string, unknown> = {}): Promise<unknown> => {
  calls.push({ op, args });
  const n = args.name as string;
  if (op === "ping") return { version: "1", bridge: 3, ops: ["folderList", "folderRead", "folderWrite", "folderRemove", "folderForget", "pickFolder"] };
  if (fails && /^folder(List|Read|Write|Remove)$/.test(op)) throw new Error(fails);
  if (op === "pickFolder") return cancel ? null : { name: "Library" };
  if (op === "folderList") return [...files.keys()];
  if (op === "folderRead") return files.has(n) ? files.get(n) : null;
  if (op === "folderWrite") return void files.set(n, (args.text as string) ?? (args.data as string));
  if (op === "folderRemove") return void files.delete(n);
  return true;
};

const local = new Map<string, string>();
beforeEach(() => {
  files.clear(); calls.length = 0; local.clear(); fails = ""; cancel = false;
  vi.stubGlobal("localStorage", { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v), removeItem: (k: string) => void local.delete(k) });
  vi.stubGlobal("utopiaMac", { call });
  vi.resetModules();
});
const load = () => import("../packages/sync/store.web");
const app = { name: "Notes", utopia: { v: 1, id: "notes" } };
const mine = { order: ["notes"], apps: { notes: app }, data: { notes: { items: [1] } }, grants: {} } as unknown as Snapshot;

it("no folder until one is chosen; cancelling chooses none", async () => {
  const s = await load();
  expect(await s.openFolder()).toBeNull();
  cancel = true;
  await expect(s.pickFolder()).rejects.toThrow("No folder was chosen.");
  expect(await s.openFolder()).toBeNull();
});

it("chooses, syncs, is still chosen after a restart, and is forgotten", async () => {
  const s = await load();
  expect(await s.pickFolder()).toBe("Library");
  const store = (await s.openFolder())!;
  await syncFolder(store, mine, {});
  expect([...files.keys()].sort()).toEqual(["notes.data.json", "notes.utopia.json", "utopia.crdt.json", "utopia.json"]);
  vi.resetModules(); // the app starts again: localStorage and the shell's folder stay
  const again = (await (await load()).openFolder())!;
  expect((await syncFolder(again, { order: [], apps: {}, data: {}, grants: {} } as unknown as Snapshot, {})).data).toEqual(mine.data);
  // the page names files only, never a path
  for (const c of calls) expect(Object.keys(c.args).every((k) => ["name", "text", "data", "bytes"].includes(k))).toBe(true);
  await (await load()).forgetFolder();
  expect(calls.some((c) => c.op === "folderForget")).toBe(true);
  expect(await (await load()).openFolder()).toBeNull();
});

it("a folder chosen while a server is in use takes over, and a server set up later lets go of the folder", async () => {
  const s = await load(), { secret, setSecret } = await import("@utopia/net/secrets"), dav = JSON.stringify({ url: "https://nas.example/dav/", user: "", pass: "" });
  setSecret("dav", dav);
  expect((await s.openFolder())!.name).not.toBe("Library");
  await s.pickFolder();
  expect([secret("dav"), (await s.openFolder())!.name]).toEqual(["", "Library"]);
  setSecret("dav", dav);
  await s.leaveFolder();
  expect(local.has("utopia:folderName")).toBe(false);
  setSecret("dav", "");
  expect(await s.openFolder()).toBeNull(); // the server taken away: not back to a folder no screen names
});

it("says what is wrong in words, and a failed read is never an empty folder", async () => {
  const s = await load();
  await s.pickFolder();
  const store = (await s.openFolder())!;
  await syncFolder(store, mine, {});
  const before = new Map(files);
  for (const [code, words] of [["gone", "moved, renamed or deleted"], ["disk", "isn't connected"], ["other", "nothing was written"], ["readonly", "read-only"], ["full", "is full"], ["denied", "macOS doesn't let Utopia"], ["cloud", "iCloud"], ["link", "leaves it alone"], ["nonsense", "couldn't be read or saved"]]) {
    fails = `folder:${code}`;
    await expect(syncFolder(store, mine, {})).rejects.toThrow(words);
  }
  expect(files).toEqual(before);
});

it("refuses a half-written file as other folders do", async () => {
  const s = await load();
  await s.pickFolder();
  const store = (await s.openFolder())!;
  await syncFolder(store, mine, {});
  files.set("utopia.crdt.json", files.get("utopia.crdt.json")!.slice(0, 20));
  const writes = calls.filter((c) => c.op === "folderWrite").length;
  await expect(syncFolder(store, mine, {})).rejects.toThrow("still uploading");
  expect(calls.filter((c) => c.op === "folderWrite").length).toBe(writes);
});

it("carries bytes both ways, and a file that won't open has no address", async () => {
  const s = await load();
  await s.pickFolder();
  const store = (await s.openFolder())!;
  await store.writeBytes("u-00000000000000000000000000000000.bin", new Uint8Array([0, 255, 7]), "application/octet-stream");
  expect(await store.readBytes("u-00000000000000000000000000000000.bin")).toEqual(new Uint8Array([0, 255, 7]));
  fails = "folder:cloud";
  expect(await store.url("photo.jpg")).toBe("");
});
