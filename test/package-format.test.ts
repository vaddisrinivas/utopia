// @no-shell
// ADR 0068: manifest validation, ed25519 signatures, plugin API gate.
import { describe, expect, it } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { installRefusal, manifestProblems, signManifest, verifyManifest } from "@utopia/runtime/package";

const sk = ed25519.utils.randomSecretKey();
const base = { id: "demo.hello", kind: "app" as const, version: "1.0.0", pluginApi: 1, entry: "app.json", files: [{ path: "app.json", sha256: "a".repeat(64), size: 2 }] };

describe("package format", () => {
  it("signs, verifies, installs", () => {
    const m = signManifest(base, sk);
    expect(manifestProblems(m)).toEqual([]);
    expect(verifyManifest(m)).toBe(true);
    expect(installRefusal(m)).toBeNull();
  });
  it("refuses tampering, unsigned, wrong key", () => {
    const m = signManifest(base, sk);
    expect(installRefusal({ ...m, version: "1.0.1" })).toBe("bad signature");
    expect(installRefusal({ ...m, publisher: signManifest(base, ed25519.utils.randomSecretKey()).publisher })).toBe("bad signature");
    const { signature: _, ...unsigned } = m;
    expect(installRefusal(unsigned)).toMatch(/invalid manifest/);
    expect(installRefusal(unsigned, { dev: true })).toBeNull();
  });
  it("gates plugin API apart from app version", () => {
    expect(installRefusal(signManifest({ ...base, pluginApi: 2 }, sk))).toMatch(/update Utopia/);
    expect(installRefusal(signManifest({ ...base, version: "9.0.0" }, sk))).toBeNull();
    expect(installRefusal(signManifest({ ...base, pluginApi: 2 }, sk), { api: { min: 1, max: 2 } })).toBeNull();
  });
  it("validates schema", () => {
    expect(manifestProblems({ ...signManifest(base, sk), kind: "nope" }).length).toBeGreaterThan(0);
    expect(manifestProblems(signManifest({ ...base, entry: "x.json" }, sk))[0]).toMatch(/entry/);
    expect(manifestProblems(signManifest({ ...base, requires: { a: "not a range" } }, sk))[0]).toMatch(/requires/);
  });
});
