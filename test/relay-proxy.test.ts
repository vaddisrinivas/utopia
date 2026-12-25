// @no-shell
// RELAY_TRUST_PROXY=<hops> (scripts/relay.mts): behind a proxy the rate-limit key is the client address from X-Forwarded-For, counted from the right.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-proxy-"));
process.env.RELAY_RATE = "2";
process.env.RELAY_TRUST_PROXY = "2";
// @ts-expect-error tsx-only script path
const { relay } = await import("../scripts/relay.mts");
let base = "";
beforeAll(async () => {
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => relay.close(() => r())));
const status = async (xff?: string) => (await fetch(`${base}/s/${"a".repeat(32)}`, { headers: xff ? { "x-forwarded-for": xff } : {} })).status;

describe("RELAY_TRUST_PROXY=2", () => {
  it("keys on the 2nd address from the right: a forged left part gets no fresh allowance", async () => {
    expect([await status("1.1.1.1, 198.51.100.7, 10.0.0.1"), await status("2.2.2.2, 198.51.100.7, 10.0.0.1")]).toEqual([200, 200]);
    expect(await status("3.3.3.3, 198.51.100.7, 10.0.0.1")).toBe(429);
    expect(await status("3.3.3.3, 198.51.100.8, 10.0.0.1")).toBe(200); // another client has its own allowance
  });
  it("a header that is too short or not an address falls back to the socket's address", async () => {
    expect([await status(), await status("198.51.100.9"), await status("not-an-ip, x")]).toEqual([200, 200, 429]);
  });
});
