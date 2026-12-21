// TRUST1: every promise on docs/guide/trust.md names code and a test that exist, and the test still carries the named check.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const rows = readFileSync("docs/guide/trust.md", "utf8").split("\n").filter((l) => /^\| [^|]+ \| `/.test(l)).map((l) => {
  const [promise, code, test, check] = l.split("|").slice(1, 5).map((c) => c.trim().replace(/^`|`$/g, ""));
  return { promise, code, test, check };
});
const read = (p: string) => readFileSync(p, "utf8");

describe("trust page", () => {
  it("lists the six review items", () => {
    expect(rows).toHaveLength(6);
  });
  it("every row names an existing code file and test file that still contains its check", () => {
    for (const r of rows) {
      expect(existsSync(r.code), `${r.promise}: ${r.code}`).toBe(true);
      expect(existsSync(r.test), `${r.promise}: ${r.test}`).toBe(true);
      expect(read(r.test === "test/trust.test.ts" ? r.code : r.test), `${r.promise}: ${r.check}`).toContain(r.check);
    }
  });
  it("the guide index links the page", () => {
    expect(read("docs/guide/index.md")).toContain("(trust.md)");
  });
});

describe("release provenance", () => {
  const wf = read(".github/workflows/release.yml");
  it("signs the checksum list keyless and attests build provenance", () => {
    expect(wf).toMatch(/cosign sign-blob --yes --bundle \S+SHA256SUMS\.sigstore\.json/);
    expect(wf).toMatch(/uses: actions\/attest-build-provenance@/);
    expect(wf).toMatch(/id-token: write/);
  });
  it("pins every third-party action to a commit", () => {
    const uses = [...wf.matchAll(/^\s*-?\s*uses: (\S+)/gm)].map((m) => m[1]).filter((u) => !u.startsWith("./"));
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u, u).toMatch(/@[0-9a-f]{40}$/);
  });
  it("the maintainer page shows how to verify both", () => {
    const doc = read("docs/maintainer/release.md");
    expect(doc).toContain("cosign verify-blob");
    expect(doc).toContain("gh attestation verify");
  });
});
