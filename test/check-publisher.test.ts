// A release must not ship app files signed by another key than the pinned one: installed apps would refuse every one of them.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";

const pinned = keygen(), throwaway = keygen();
/** A built web folder: the list signed by `list`, one app file signed by `file`. */
function built(list: string, file: string) {
  const dist = mkdtempSync(join(tmpdir(), "dist-"));
  mkdirSync(join(dist, "catalog/apps"), { recursive: true });
  writeFileSync(join(dist, "catalog/index.json"), JSON.stringify(sign({ apps: [{ url: "apps/a.utopia.json" }] }, list)));
  writeFileSync(join(dist, "catalog/apps/a.utopia.json"), JSON.stringify(sign({ name: "A" }, file)));
  return dist;
}
const check = (dist: string) => spawnSync("npx", ["--no-install", "tsx", "scripts/check-publisher.mts", dist, pinned.key], { encoding: "utf8" });

it("passes a build signed by the pinned publisher", () => expect(check(built(pinned.secret, pinned.secret)).status).toBe(0), 60_000);
it.each([["list", throwaway.secret, pinned.secret], ["app file", pinned.secret, throwaway.secret]])("fails a build whose %s has a throwaway key", (_, list, file) => {
  const r = check(built(list, file));
  expect(r.status).toBe(1);
  expect(r.stderr).toContain("not signed by the pinned publisher");
}, 60_000);
it("fails a build with no app list", () => expect(check(mkdtempSync(join(tmpdir(), "dist-"))).status).toBe(1), 60_000);

it("runs in the GitHub deploy, before anything is uploaded", () => {
  const yml = readFileSync(".github/workflows/pages.yml", "utf8"), at = yml.indexOf("scripts/check-publisher.mts dist");
  expect(at).toBeGreaterThan(yml.indexOf("expo export -p web"));
  expect(at).toBeLessThan(yml.indexOf("actions/upload-pages-artifact"));
});
