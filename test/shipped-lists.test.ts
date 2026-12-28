// The lists of app files that earlier releases gave out (scripts/shipped-before.mts): an app nobody changed is Utopia's own and is updated. 2.8.5 and 2.8.9 went out without a tag.
import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { fresh } from "./dataloss/env";
import { parsePackage } from "@utopia/runtime/package";
import { rev } from "@utopia/spec/sign";

const { releasesOf } = (await import("../scripts/shipped-before.mts" as string)) as { releasesOf: (now: string, tags: string[], noted: string[], untagged?: Record<string, string>) => string[] };
const V289 = "77bed5b21c4ffd335046d6b4cf34d76c783f9091";
it("a version that went out without a tag is found by its commit; one that is in neither place stops the script", () => {
  const known = { "v2.8.9": "abc" };
  expect(releasesOf("v2.8.10", ["v2.8.8", "v2.7.0", "v2.8.10", "v2.8.8-rc"], ["2.7", "2.8.8", "2.8.9", "2.8.10"], known)).toEqual(["v2.7.0", "v2.8.8", "abc"]);
  expect(() => releasesOf("v2.8.11", ["v2.8.8", "v2.7.0"], ["2.7", "2.8.8", "2.8.9", "2.8.10", "2.8.11"], known)).toThrow(/^v2\.8\.10 went out/);
  expect(() => releasesOf("v2.8.10", [""], ["2.8.8", "2.8.9"], known)).toThrow(/v2\.8\.8 went out.*git fetch --tags/);
});
it("Notes as 2.8.9 gave it out is Utopia's own copy in both lists, and one the person changed is theirs", async () => {
  fresh();
  const { library } = await import("@utopia/device/device"), { untouched } = await import("@utopia/device/shipped");
  library.syncSoon = (() => undefined) as never;
  const notes = parsePackage(JSON.parse(execFileSync("git", ["show", `${V289}:apps/notes.utopia.json`], { encoding: "utf8", maxBuffer: 1 << 26 })));
  expect((await import("../packages/runtime/shippedBefore.json")).default.notes).toContain(rev(notes));
  library.install(notes); expect(await untouched("notes")).toBe(true);
  library.install({ ...notes, name: "My own" }); expect(await untouched("notes")).toBe(false);
});
