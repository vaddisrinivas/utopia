// @no-shell
// The golden corpus: an app file of a past release must still open, and a sync blob since 2.8.8. Replayed on every build, so a change that would strand a user's old file, or a sync blob
// another device sealed with an older Utopia, fails here instead of on their phone.
//   test/corpus/apps/<id>@<tag>.utopia.json   an app file as that release shipped it (each version that differs, for 8 apps; `git show <tag>:apps/<id>.utopia.json`)
//   test/corpus/blobs/<release>.json          the sync blob that release produces for one fixed code and snapshot (`npx tsx scripts/corpus-blobs.mts <tag>`)
// What is older stays untouched where it lies. A new release adds its files (the two commands above) and keeps the old ones. If a break is intended (a format retired with a migration), the file goes with a line in the changelog.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { runCases } from "../scripts/devkit.mts";
import * as crdt from "@utopia/runtime/session/crdt";
import { check, initialData, type UtopiaPackage } from "@utopia/runtime/package";
import { openFor, space2, syncCrdt } from "@utopia/runtime/session/sync";
import { parseText } from "@utopia/blocks/yaml";

const apps = readdirSync("test/corpus/apps").filter((f) => f.endsWith(".utopia.json")).sort();
const blobs = readdirSync("test/corpus/blobs").filter((f) => f.endsWith(".json")).sort();

describe("app files from past releases", () => {
  it("the corpus covers several releases", () => expect(new Set(apps.map((f) => /@(v[\d.]+)\./.exec(f)![1])).size).toBeGreaterThanOrEqual(3));
  it.each(apps)("%s still checks, loads and runs its own cases", async (f) => {
    const pkg = parseText(readFileSync(`test/corpus/apps/${f}`, "utf8")) as UtopiaPackage;
    expect(check(pkg), "problems check() reports now").toEqual([]);
    expect(initialData(pkg)).toBeTypeOf("object");
    const { failed } = await runCases(pkg as never);
    expect(failed).toBe(false);
  });
});

describe("sync blobs from past releases", () => {
  type Blob = { tag: string; code: string; rev: number; blob: string; payload: unknown; snapshot: unknown };
  const all = blobs.map((f) => JSON.parse(readFileSync(`test/corpus/blobs/${f}`, "utf8")) as Blob), read = all.filter((c) => /^2\.8\.([89]|\d\d)/.test(c.tag)), past = all.filter((c) => !read.includes(c));
  /** A round on a mailbox that holds the blob. */
  const round = async (c: Blob) => { const at = { rev: c.rev, blob: c.blob }, store = crdt.load(); let puts = 0; const run = syncCrdt({ get: async () => at, put: async () => (puts++, at.rev++, true) }, space2(c.code), store); return { said: await run.then(() => "", (e: Error) => e), store, puts: () => puts }; };
  it("the corpus has both", () => expect([read.length, past.length]).toEqual([1, 7]));
  it.each(read)("$tag opens, and its content merges into the CRDT store as the snapshot it held", async (c) => {
    expect(openFor(space2(c.code), c.blob, c.rev)).toEqual(c.payload);
    const r = await round(c);
    expect([r.said, crdt.snapshot(r.store), r.puts()]).toEqual(["", c.snapshot, 1]); // written again in today's format
    expect(() => openFor(space2(c.code), c.blob, c.rev + 1)).toThrow();
    expect(() => openFor(space2("some-other-code-0000"), c.blob, c.rev)).toThrow();
  });
  it.each(past)("$tag, from before 2.8.8, is never written over (ADR 0198)", async (c) => {
    const r = await round(c);
    expect(r.said).toBeInstanceOf(Error);
    expect([r.puts(), crdt.snapshot(r.store)]).toEqual([0, crdt.snapshot(crdt.load())]);
  });
});
