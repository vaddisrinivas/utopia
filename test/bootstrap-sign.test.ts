// SIGN1 (ADR 0076): an unsigned bootstrap manifest warns; once the release key is pinned, only a manifest signed by that key boots. Uses a test key, never the release key.
import { afterEach, describe, expect, it, vi } from "vitest";
import { boot, checkSignature, DEVICES, hashOf, releaseKey, type Manifest } from "@utopia/device/bootstrap";
import { keygen, sign } from "@utopia/spec/sign";

const files = Object.fromEntries(DEVICES.map((d) => [d, { utopia: { id: d } }]));
const unsigned: Manifest = { version: 1, files: Object.fromEntries(DEVICES.map((d) => [d, { sha256: hashOf(files[d]) }])) };
const signedBy = (secret: string): Manifest => ({ ...unsigned, signature: sign({ files: unsigned.files }, secret).signature });
afterEach(() => { releaseKey.pinned = null; });

describe("unsigned manifest, no key pinned", () => {
  it("boots, and tells report the manifest is unsigned", () => {
    const said: string[] = [];
    expect(boot("phone", files, unsigned, (w) => said.push(w))?.device).toBe("phone");
    expect(said.some((w) => /unsigned/.test(w))).toBe(true);
  });
  it("a tampered signature warns but still boots", () => {
    const k = keygen(), m = signedBy(k.secret), said: string[] = [];
    m.signature!.sig = "00".repeat(64);
    expect(boot("phone", files, m, (w) => said.push(w))?.device).toBe("phone");
    expect(said.some((w) => /does not hold/.test(w))).toBe(true);
  });
  it("a valid signature boots without a warning", () => {
    const said: string[] = [];
    expect(boot("phone", files, signedBy(keygen().secret), (w) => said.push(w))?.device).toBe("phone");
    expect(said).toEqual([]);
  });
});

describe("release key pinned (test key)", () => {
  it("accepts a manifest signed by the pinned key", () => {
    const k = keygen();
    releaseKey.pinned = k.key;
    expect(checkSignature.verify(signedBy(k.secret))).toBe(true);
    expect(boot("tv", files, signedBy(k.secret))?.device).toBe("tv");
  });
  it("refuses unsigned, wrong-key and edited-after-signing manifests", () => {
    const k = keygen(), other = keygen(), said: string[] = [];
    releaseKey.pinned = k.key;
    expect(boot("phone", files, unsigned, (w) => said.push(w))).toBeNull();
    expect(boot("phone", files, signedBy(other.secret))).toBeNull();
    const edited = signedBy(k.secret);
    edited.files.phone = { sha256: "0".repeat(64) };
    expect(boot("phone", files, edited)).toBeNull();
    expect(said).toContain("bootstrap manifest refused");
  });
});

it("--check refuses the committed manifest once a key it is not signed by is pinned", async () => {
  const argv = process.argv, exit = vi.spyOn(process, "exit").mockImplementation((() => { throw new Error("exit 1"); }) as never), err = vi.spyOn(console, "error").mockImplementation(() => undefined);
  process.argv = [...argv, "--check"];
  releaseKey.pinned = keygen().key;
  try {
    const script = "../scripts/bootstrap-sign.mts"; // a variable: tsc takes no .mts path
    await expect(import(/* @vite-ignore */ script)).rejects.toThrow("exit 1");
    expect(err.mock.calls.join()).toContain("not signed by the pinned release key");
  } finally { process.argv = argv; exit.mockRestore(); err.mockRestore(); }
});
