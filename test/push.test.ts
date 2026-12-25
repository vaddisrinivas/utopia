// @no-shell
// E2E push (ADR 0069): sealed end to end, expired subscriptions pruned, quiet hours, web-only works with no APNs/FCM.
import { bytesToHex } from "@noble/ciphers/utils.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { deliver, openPush, quietNow, resolve, sealPush, type Device, type Transport } from "@utopia/net/push";

const priv = bytesToHex(x25519.utils.randomSecretKey()), id = bytesToHex(x25519.getPublicKey(Uint8Array.from(Buffer.from(priv, "hex"))));
const web = (e: string) => ({ kind: "web" as const, endpoint: e, keys: { p256dh: "p", auth: "a" } });

describe("push", () => {
  it("the relay side sees only ciphertext; the device opens it", async () => {
    const seen: string[] = [], box = sealPush(id, "Dinner at 7");
    const t: Transport = async (_s, b) => (seen.push(b), "ok");
    const r = await deliver({ subs: [web("https://a")] }, box, { web: t });
    expect(r.sent).toBe(1);
    expect(seen[0]).not.toContain("Dinner");
    expect(openPush(priv, seen[0])).toBe("Dinner at 7");
    expect(() => openPush(bytesToHex(x25519.utils.randomSecretKey()), seen[0])).toThrow();
  });
  it("prunes expired subscriptions, keeps transient failures", async () => {
    const dev: Device = { subs: [web("https://gone"), web("https://flaky"), web("https://ok")] };
    const t: Transport = async (s) => (s.kind === "web" && s.endpoint.endsWith("gone") ? "gone" : s.kind === "web" && s.endpoint.endsWith("flaky") ? "fail" : "ok");
    const r = await deliver(dev, "x", { web: t });
    expect(r.pruned).toBe(1);
    expect(r.device.subs.map((s) => (s.kind === "web" ? s.endpoint : ""))).toEqual(["https://flaky", "https://ok"]);
  });
  it("respects quiet hours (wrapping midnight, device timezone) unless urgent", async () => {
    const dev: Device = { subs: [web("https://a")], quiet: { from: 22, to: 7, tz: -300 } }, t: Transport = async () => "ok";
    const night = Date.UTC(2026, 11, 15, 5, 0), day = Date.UTC(2026, 11, 15, 18, 0); // 00:00 and 13:00 at UTC-5
    expect((await deliver(dev, "x", { web: t }, { now: night })).skipped).toBe("quiet");
    expect((await deliver(dev, "x", { web: t }, { now: night, urgent: true })).sent).toBe(1);
    expect((await deliver(dev, "x", { web: t }, { now: day })).sent).toBe(1);
    expect(quietNow(undefined, night)).toBe(false);
  });
  it("works web-only: APNs/FCM subs are kept, not failed, when unconfigured", async () => {
    const dev: Device = { subs: [web("https://a"), { kind: "apns", token: "t" }, { kind: "fcm", token: "u" }] };
    const r = await deliver(dev, "x", { web: async () => "ok" });
    expect(r).toMatchObject({ sent: 1, unconfigured: 2, pruned: 0 });
    expect(r.device.subs).toHaveLength(3);
  });
  it("credentials are referenced by secret name", () => {
    expect(resolve("$secret:APNS_KEY", (n) => (n === "APNS_KEY" ? "pem" : undefined))).toBe("pem");
    expect(() => resolve("$secret:NOPE", () => undefined)).toThrow("NOPE");
  });
});

describe("relay /push", () => {
  it("registers, refuses junk, keeps the relay blind, and sends nothing with no subs", async () => {
    const { mkdtempSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path"), { createHash } = await import("node:crypto");
    process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-push-"));
    // @ts-expect-error tsx-only script path
    const { relay } = await import("../scripts/relay.mts");
    await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(relay.address() as { port: number }).port}/push`, lock = createHash("sha256").update("k").digest("hex");
    const call = (m: string, p: string, b: unknown) => fetch(`${base}/${p}`, { method: m, body: JSON.stringify(b) });
    try {
      expect((await call("PUT", id, { lock, subs: [{ kind: "web", endpoint: "http://insecure", keys: { p256dh: "a", auth: "b" } }] })).status).toBe(400);
      expect((await call("PUT", id, { lock, subs: [], quiet: { from: 22, to: 7 } })).status).toBe(200);
      expect((await call("PUT", id, { lock: "e".repeat(64), subs: [] })).status).toBe(409);
      expect((await call("POST", id, { box: "plain text" })).status).toBe(400);
      const r = await call("POST", id, { box: sealPush(id, "hi") });
      expect(await r.json()).toMatchObject({ sent: 0 });
      expect(((await (await fetch(`${base}/vapid`)).json()) as { key: string }).key.length).toBeGreaterThan(40);
    } finally { await new Promise<void>((r) => relay.close(() => r())); }
  });
});
