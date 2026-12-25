// @no-shell
// What listens on this machine, and where the relay will post, without being asked to go further.
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const heard: unknown[][] = [];
vi.mock("node:http", async (orig) => {
  const real = await orig<typeof import("node:http")>();
  const createServer = (...a: unknown[]) => { const s = real.createServer(...(a as [])); if (process.argv.includes("--http")) s.listen = ((...x: unknown[]) => (heard.push(x), s)) as never; return s; };
  return { ...real, createServer, default: { ...real, createServer } };
});

describe("the MCP server over HTTP", () => {
  it("listens on this machine only unless told otherwise", async () => {
    const was = process.argv;
    process.argv = [...was.slice(0, 2), "--http", "8788"];
    try {
      // @ts-expect-error tsx-only script path
      await import("../scripts/mcp.mts");
      expect(heard[0]?.slice(0, 2)).toEqual([8788, "127.0.0.1"]);
    } finally { process.argv = was; }
  });
});

describe("relay /push endpoints", () => {
  it("refuses an address on the relay's own network", async () => {
    process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-push-consent-"));
    // @ts-expect-error tsx-only script path
    const { relay } = await import("../scripts/relay.mts");
    await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
    const id = "a".repeat(64), lock = createHash("sha256").update("k").digest("hex");
    const put = (endpoint: string) => fetch(`http://127.0.0.1:${(relay.address() as { port: number }).port}/push/${id}`, { method: "PUT", body: JSON.stringify({ lock, subs: [{ kind: "web", endpoint, keys: { p256dh: "a", auth: "b" } }] }) }).then((r) => r.status);
    try {
      for (const u of ["https://127.0.0.1:9/x", "https://10.0.0.8/x", "https://[::1]/x", "https://169.254.169.254/x", "https://localhost/x"]) expect([u, await put(u)]).toEqual([u, 400]);
      expect(await put("https://push.example.com/send/abc")).toBe(200);
    } finally { await new Promise<void>((r) => relay.close(() => r())); }
  });
});
