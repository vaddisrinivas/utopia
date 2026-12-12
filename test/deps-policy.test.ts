// The pinning policy in docs/maintainer/dependencies.md: crypto, CRDT and sync packages are pinned to exact versions.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const EXACT = ["tinybase", "nostr-tools", "ai", "@noble/ciphers", "@noble/curves", "@noble/hashes"];
const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies: Record<string, string> };

describe("dependency pinning policy", () => {
  it.each(EXACT)("%s is pinned to an exact version", (name) => {
    expect(pkg.dependencies[name], `${name} is missing from dependencies`).toBeTruthy();
    expect(pkg.dependencies[name], `${name} must be an exact version (no ^ or ~)`).toMatch(/^\d+\.\d+\.\d+$/);
  });
  it("the policy page lists the same packages", () => {
    const doc = readFileSync("docs/maintainer/dependencies.md", "utf8");
    for (const name of EXACT) expect(doc, `${name} not in docs/maintainer/dependencies.md`).toContain(`\`${name}\``);
  });
});
