// @no-shell
// ADR 0068: signed static registry index, scan, review queue, ratings.
import { describe, expect, it } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/curves/utils.js";
import { signManifest } from "@utopia/runtime/package";
import { available, certify, decide, emptyIndex, enqueue, keypair, publishEntry, rate, restore, scan, signIndex, takedown, verdict, verifyIndex, verifyAgainst } from "../relay/registry";

const root = keypair(), ci = keypair(), now = 1_000_000, exp = now + 1000;
const cert = certify(root.secret, { key: ci.key, epoch: 1, expires: now + 5000, revokes: [] });
const pkg = (code: string, perms: string[] = [], version = "1.0.0") => {
  const bytes = new TextEncoder().encode(code);
  const m = signManifest({ id: "demo.app", kind: "app", version, pluginApi: 1, entry: "app.json", permissions: perms, files: [{ path: "app.json", sha256: bytesToHex(sha256(bytes)), size: bytes.length }] }, ed25519.utils.randomSecretKey());
  return { m, files: { "app.json": code } };
};

describe("registry index", () => {
  const good = pkg('{"ops":[{"native":"bleScan"}]}', ["bluetooth"]);
  const idx = publishEntry(emptyIndex(exp), good.m, exp);
  const doc = signIndex(idx, ci.secret, cert);
  it("accepts a good index and pins seq", () => {
    const r = verifyIndex(doc, root.key, undefined, now);
    expect(r.ok && r.pin).toEqual({ seq: 1, epoch: 1 });
  });
  it("refuses older seq, expired, unknown signer", () => {
    expect(verifyIndex(doc, root.key, { seq: 2, epoch: 1 }, now)).toMatchObject({ ok: false, reason: expect.stringMatching(/older index/) });
    expect(verifyIndex(doc, root.key, undefined, exp + 1)).toMatchObject({ reason: expect.stringMatching(/expired/) });
    expect(verifyIndex(doc, keypair().key, undefined, now)).toMatchObject({ reason: expect.stringMatching(/unknown signer/) });
    const rogue = signIndex(idx, keypair().secret, cert);
    expect(verifyIndex(rogue, root.key, undefined, now)).toMatchObject({ reason: "bad index signature" });
    expect(verifyIndex({ ...doc, body: { ...idx, seq: 9 } }, root.key, undefined, now).ok).toBe(false);
  });
  it("rotates the CI key; old key and old cert are refused", () => {
    const ci2 = keypair(), cert2 = certify(root.secret, { key: ci2.key, epoch: 2, expires: now + 5000, revokes: [ci.key] });
    const fresh = signIndex({ ...idx, seq: 2 }, ci2.secret, cert2);
    const r = verifyIndex(fresh, root.key, undefined, now);
    expect(r.ok && r.pin.epoch).toBe(2);
    expect(verifyIndex(doc, root.key, { seq: 2, epoch: 2 }, now)).toMatchObject({ reason: expect.stringMatching(/rollback/) });
    expect(verifyAgainst(doc, root.key, { seq: 0, epoch: 0 }, now, [cert2.cert])).toMatchObject({ reason: "signer key revoked" });
  });
  it("update must be newer; takedown and restore bump seq", () => {
    expect(() => publishEntry(idx, good.m, exp)).toThrow(/not newer/);
    const up = publishEntry(idx, pkg("{}", [], "1.1.0").m, exp);
    const td = takedown(up, { id: "demo.app", version: "1.0.0", reason: "bad" }, now, exp);
    expect(td.seq).toBe(3);
    expect(available(td).map((e) => e.version)).toEqual(["1.1.0"]);
    expect(available(restore(td, "demo.app", "1.0.0", exp))).toHaveLength(2);
  });
});

describe("scan, queue, ratings", () => {
  it("blocks undeclared permission, tamper, native code", () => {
    const p = pkg('{"native":"bleScan"}');
    expect(scan(p.m, p.files)).toContainEqual({ level: "block", why: expect.stringContaining('uses "bluetooth"') });
    expect(scan(p.m, { "app.json": "{}" }).some((f) => f.why.includes("differs"))).toBe(true);
    expect(verdict(scan(p.m, p.files))).toBe("reject");
    const n = signManifest({ ...p.m, files: [...p.m.files, { path: "x.so", sha256: "a".repeat(64), size: 1 }] }, ed25519.utils.randomSecretKey());
    expect(scan(n, p.files).some((f) => f.why.includes("native code"))).toBe(true);
  });
  it("queues risky or over-asking, passes clean", () => {
    expect(verdict(scan(...(({ m, files }) => [m, files] as const)(pkg('{"native":"bleScan"}', ["bluetooth"]))))).toBe("publish");
    const over = pkg("{}", ["bluetooth"]);
    expect(verdict(scan(over.m, over.files))).toBe("review");
    const ev = pkg("eval(x)");
    expect(verdict(scan(ev.m, ev.files))).toBe("review");
    const q = enqueue([], over.m, scan(over.m, over.files), now);
    expect(decide(q, "demo.app", "1.0.0", "approved")[0].status).toBe("approved");
    expect(() => decide(q, "x", "1.0.0", "approved")).toThrow();
  });
  it("aggregates ratings", () => {
    expect(rate(rate({}, "a", 5), "a", 4).a).toEqual({ count: 2, sum: 9, avg: 4.5 });
    expect(() => rate({}, "a", 6)).toThrow();
  });
});
