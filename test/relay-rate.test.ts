// @no-shell
// Per-IP rate limit on the relay (scripts/relay.mts): past RELAY_RATE requests a minute the answer is 429, /health stays open.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-rate-"));
process.env.RELAY_RATE = "3";
// @ts-expect-error tsx-only script path
const { relay } = await import("../scripts/relay.mts");
const SPACE = "a".repeat(32);
let base = "";
beforeAll(async () => {
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => relay.close(() => r())));

describe("per-IP rate limit", () => {
  it("the 4th request in a minute is 429 with a JSON body; /health is never limited", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) statuses.push((await fetch(`${base}/s/${SPACE}`, { headers: { "x-forwarded-for": `203.0.113.${i}` } })).status); // X-Forwarded-For is ignored by default
    expect(statuses).toEqual([200, 200, 200]);
    const limited = await fetch(`${base}/s/${SPACE}`, { headers: { "x-forwarded-for": "203.0.113.99" } });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("access-control-allow-origin")).toBe("*");
    expect(await limited.json()).toEqual({ error: "rate limit" });
    expect((await fetch(`${base}/health`)).status).toBe(200);
  });
});
