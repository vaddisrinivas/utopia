// @no-shell
// /fwd past the name check (scripts/relay.mts, RELAY_FWD=on): every address a name resolves to must be public, and the socket opens to a checked one.
import { mkdtempSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blockedAddress } from "@utopia/runtime/connector";

const answers = vi.hoisted(() => ({ list: [] as { address: string; family: number }[] }));
vi.mock("node:dns", async (orig) => ({ ...(await orig<typeof import("node:dns")>()), promises: { lookup: async () => answers.list } }));
process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-fwd-"));
process.env.RELAY_FWD = "on";
// @ts-expect-error tsx-only script path
const { relay } = await import("../scripts/relay.mts");
let base = "";
beforeAll(async () => {
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => relay.close(() => r())));

/** A name ending in .test: the shared guard (setup/noOutside.ts) lets it through, so the refusal is the relay's own. */
const fwd = (port: number) => fetch(`${base}/fwd`, { method: "POST", body: JSON.stringify({ url: `https://service.test:${port}/api`, base: `https://service.test:${port}`, method: "GET", headers: {} }) });

describe("blockedAddress", () => {
  it.each(["10.1.2.3", "172.16.0.1", "192.168.1.1", "127.0.0.1", "169.254.169.254", "100.64.0.1", "100.100.100.200", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::", "::1", "fe80::1", "fc00::1", "fd00:ec2::254", "ff02::1", "::ffff:10.0.0.1", "::ffff:127.0.0.1", "64:ff9b::a00:1", "not an address"])("%s is refused", (ip) => {
    expect(blockedAddress(ip)).toBe(true);
  });
  it.each(["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("%s is public", (ip) => {
    expect(blockedAddress(ip)).toBe(false);
  });
});

describe("the default", () => {
  it("RELAY_FWD defaults to builtin: a connector's own base is refused", async () => {
    vi.resetModules();
    delete process.env.RELAY_FWD;
    // @ts-expect-error tsx-only script path
    const { relay: fresh } = await import("../scripts/relay.mts");
    await new Promise<void>((r) => fresh.listen(0, "127.0.0.1", r));
    answers.list = [{ address: "93.184.216.34", family: 4 }];
    const r = await fetch(`http://127.0.0.1:${(fresh.address() as { port: number }).port}/fwd`, { method: "POST", body: JSON.stringify({ url: "https://service.example.com/api", base: "https://service.example.com" }) });
    expect([r.status, r.headers.get("x-relay-error")]).toEqual([403, "only built-in connectors here"]);
    await new Promise((ok) => fresh.close(ok));
  });
});

describe("/fwd to a name that resolves somewhere private", () => {
  let hits = 0; const near = createServer((c) => { hits += 1; c.destroy(); }), at = () => (near.address() as { port: number }).port;
  beforeAll(() => new Promise<void>((r) => near.listen(0, "127.0.0.1", r)));
  afterAll(() => void near.close());
  it("control: whoever connects is counted", async () => {
    await new Promise<void>((r) => connect(at(), "127.0.0.1").on("close", () => r()).on("error", () => undefined));
    expect(hits).toBe(1);
  });
  it.each([
    ["a private address", [{ address: "10.0.0.5", family: 4 }]],
    ["the cloud metadata address", [{ address: "169.254.169.254", family: 4 }]],
    ["loopback", [{ address: "127.0.0.1", family: 4 }]],
    ["loopback over IPv6", [{ address: "::1", family: 6 }]],
    ["one public and one private address (rebinding mix)", [{ address: "93.184.216.34", family: 4 }, { address: "127.0.0.1", family: 4 }]],
  ])("is refused for %s, before anything connects", async (_n, list) => {
    answers.list = list; hits = 0;
    const r = await fwd(at());
    expect([r.status, r.headers.get("x-relay-error"), hits]).toEqual([403, "not a public host", 0]);
  });
});
