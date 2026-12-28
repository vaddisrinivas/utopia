// The field table (ADR 0160) says where each part of the library goes. These lists are on disk and on other devices, so a change here is a change of format.
import { expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { fieldsIn, only } from "@utopia/util/snapshot";
import type { Store } from "@utopia/sync/folder";
import { syncFolder } from "./folderRound";

it("what the shared folder shows, what a backup holds, what merges as one piece", () => {
  expect(fieldsIn("file")).toEqual(["order", "apps", "data", "folders", "grants", "signers", "locks"]);
  expect(fieldsIn("backup")).toEqual(["order", "apps", "data", "folders", "grants", "locks"]);
  expect([...fieldsIn("whole")].sort()).toEqual(["apps", "locks", "notes", "push", "workspaces"]);
  expect(only({ order: [], locks: undefined, prefs: {} }, "file")).toEqual({ order: [] });
});

it("utopia.json keeps its fields, in one order on every device (by name), and the rest travels in the merge content only", async () => {
  const files = new Map<string, string>();
  const s: Store = { name: "t", url: async () => "", list: async () => [...files.keys()], read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void files.delete(n) };
  await syncFolder(s, { order: ["a"], apps: { a: { name: "A" } as never }, data: { a: { n: 1 } }, grants: { a: true }, signers: { a: "k" }, folders: [{ id: "f", name: "F", apps: ["a"] }], locks: { a: { s: "x" } }, prefs: { "utopia:lang": "te" }, revoked: { p: 9e15 } }, null);
  expect(Object.keys(JSON.parse(files.get("utopia.json")!))).toEqual(["app", "folders", "grants", "locks", "order", "signers", "sums"]);
  const late = crdt.load();
  crdt.take(late, JSON.parse(files.get("utopia.crdt.json")!));
  expect(crdt.snapshot(late)).toMatchObject({ prefs: { "utopia:lang": "te" }, revoked: { p: 9e15 } });
});
