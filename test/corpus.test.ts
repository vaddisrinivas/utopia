// @no-shell
// The golden corpus: what past releases wrote must still open. Replayed on every build, so a change that would strand a user's old file, or a sync blob
// another device sealed with an older Utopia, fails here instead of on their phone.
//   test/corpus/apps/<id>@<tag>.utopia.json   an app file as that release shipped it (each version that differs, for 8 apps; `git show <tag>:apps/<id>.utopia.json`)
//   test/corpus/blobs/<release>.json          the sync blob that release produces for one fixed code and snapshot (`npx tsx scripts/corpus-blobs.mts <tag>`)
// A new release adds its files (the two commands above) and keeps the old ones. If a break is intended (a format retired with a migration), the file goes with a line in the changelog.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { runCases } from "../scripts/devkit.mts";
import * as crdt from "@utopia/runtime/session/crdt";
import { check, initialData, type UtopiaPackage } from "@utopia/runtime/package";
import { openFor, space2 } from "@utopia/runtime/session/sync";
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
  it("the corpus has a blob from each format", () => expect(blobs.map((f) => JSON.parse(readFileSync(`test/corpus/blobs/${f}`, "utf8")).format)).toEqual(expect.arrayContaining(["legacy", "ut2", "ut3", "ut4"])));
  it.each(blobs)("%s opens, and its content merges into the CRDT store as the snapshot it held", (f) => {
    const c = JSON.parse(readFileSync(`test/corpus/blobs/${f}`, "utf8")) as { code: string; rev: number; blob: string; payload: unknown; snapshot: unknown; format: string };
    const opened = openFor(space2(c.code), c.blob, c.rev);
    expect(opened).toEqual(c.payload);
    const store = crdt.load();
    crdt.take(store, opened);
    expect(crdt.snapshot(store)).toEqual(c.snapshot);
  });
  it("a blob under another revision, or another code, still does not open", () => {
    const c = JSON.parse(readFileSync("test/corpus/blobs/v2.2.0.json", "utf8")) as { code: string; rev: number; blob: string };
    expect(() => openFor(space2(c.code), c.blob, c.rev + 1)).toThrow();
    expect(() => openFor(space2("some-other-code-0000"), c.blob, c.rev)).toThrow();
  });
});
