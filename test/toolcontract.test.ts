// @no-shell
// The contract between this app and the built tools pack on the `tools` branch (the loader: packages/runtime/toolload.ts; the pack: packages/tools, built into dist/ there).
// CI serves that build as public/toolpack; locally the same files come from `git show $TOOLS_REF:dist` (default origin/tools). Without either the test skips, except in CI, where it fails.
// It checks what a release needs: the index's shape, its signature against the key the app ships with, every script's hash and size, and that the ids the app lists are the ids the pack has.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/curves/utils.js";
import { describe, expect, it } from "vitest";
import cat from "@utopia/runtime/toolcatalog.json";
import { fingerprint, follows, learn, verify, type Signature } from "@utopia/spec/sign";

type Family = { file: string; sha256: string; size: number; ids: string[] };
type Index = { name: string; publisher: string; at: number; families: Record<string, Family>; signature?: Signature };

const ref = process.env.TOOLS_REF ?? "origin/tools";
const read = (f: string): Buffer | null => {
  try { return existsSync("public/toolpack/index.json") ? readFileSync(`public/toolpack/${f}`) : execFileSync("git", ["show", `${ref}:dist/${f}`], { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; }
};
const raw = read("index.json");
if (!raw && process.env.CI) throw new Error("no tools pack to check: CI lays the tools branch's dist/ at public/toolpack before the tests");

describe.skipIf(!raw)("the built tools pack", () => {
  const idx = JSON.parse(raw?.toString() ?? "{}") as Index, fams = Object.entries(idx.families ?? {});

  it("has an index of the shape the loader reads", () => {
    expect(idx.name).toBe("Utopia tools");
    expect(Number.isInteger(idx.at) && idx.at > 1.7e9, "at: a unix time").toBe(true);
    expect(fams.length).toBeGreaterThan(5);
    for (const [name, f] of fams) {
      expect(f.file, name).toMatch(/^[\w-]+\.[0-9a-f]{12}\.js$/);
      expect(f.sha256, name).toMatch(/^[0-9a-f]{64}$/);
      expect(Number.isInteger(f.size) && f.size > 0, name).toBe(true);
      expect(f.ids.length && f.ids.every((i) => typeof i === "string" && i), `${name} lists its tool ids`).toBeTruthy();
    }
  });
  it("is signed by the publisher key this app ships with", () => {
    learn(idx.signature?.keys);
    const signer = verify(idx);
    expect(signer, "the signature holds").toBeTruthy();
    expect(follows(cat.key, signer as string), "the signer is the shipped key, or one it moved to").toBe(true);
    expect(idx.publisher).toBe(fingerprint(signer as string));
  });
  it("has every script as the index signed it", () => {
    for (const [name, f] of fams) {
      const bytes = read(f.file);
      expect(bytes, `${f.file} is in the pack`).toBeTruthy();
      expect(bytes!.length, `${name} size`).toBe(f.size);
      expect(bytesToHex(sha256(new Uint8Array(bytes!))), `${name} sha256`).toBe(f.sha256);
      expect(bytes!.toString("utf8"), `${name} registers itself with the loader`).toContain("__utopiaTools");
    }
  });
  it("has the tools the app lists, each in the family the app expects, and no id twice", () => {
    const owner = new Map<string, string>();
    for (const [name, f] of fams) for (const id of f.ids) { expect(owner.has(id), `${id} is in two families`).toBe(false); owner.set(id, name); }
    const shipped = cat.fam as Record<string, string>;
    expect([...owner.keys()].sort(), "the ids the pack has are the ids the app lists").toEqual(Object.keys(shipped).sort());
    for (const [id, fam] of Object.entries(shipped)) expect(owner.get(id), id).toBe(fam);
  });
  it("starts: the text family registers its ids and a run() on __utopiaTools", () => {
    const f = idx.families.text, sandbox: Record<string, any> = { console, TextEncoder, TextDecoder, URL, setTimeout, clearTimeout, queueMicrotask, atob, btoa, crypto: globalThis.crypto };
    sandbox.globalThis = sandbox.self = sandbox.window = sandbox;
    runInNewContext(read(f.file)!.toString("utf8"), sandbox);
    expect(sandbox.__utopiaTools.text.ids).toEqual(f.ids);
    expect(typeof sandbox.__utopiaTools.text.run).toBe("function");
  });
});
