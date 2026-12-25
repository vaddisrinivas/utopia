// @no-shell
// Webhook queue on the relay (scripts/relay.mts): concurrent posts are all kept; a malformed registration is 400.
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-hook-"));
// @ts-expect-error tsx-only script path
const { relay } = await import("../scripts/relay.mts");
let base = "";
beforeAll(async () => {
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => relay.close(() => r())));
const sha = (k: string) => createHash("sha256").update(k).digest("hex");

describe("webhooks", () => {
  const hook = "d".repeat(64), hit = (b: string) => fetch(`${base}/hook/${hook}`, { method: "POST", body: b });
  it("a malformed hook registration is 400, not 500", async () => {
    expect((await fetch(`${base}/hook/${hook}`, { method: "PUT", body: "{nope" })).status).toBe(400);
  });
  it("registers", async () => {
    expect((await fetch(`${base}/hook/${hook}`, { method: "PUT", body: JSON.stringify({ lock: sha("k") }) })).status).toBe(200);
  });
  it("concurrent posts all queue: every 202 is drained", async () => {
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => hit(`event ${i}`)));
    expect(rs.map((r) => r.status)).toEqual(Array(10).fill(202));
    const d = await fetch(`${base}/hook/${hook}`, { headers: { "x-hook-key": "k" } });
    expect(d.status).toBe(200);
    expect((await d.json()).items).toHaveLength(10);
  });
});
