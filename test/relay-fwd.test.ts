// /fwd past the name check (scripts/relay.mts, RELAY_FWD=on): every address a name resolves to must be public, and the socket opens to a checked one.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blockedAddress } from "../packages/runtime/connector";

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

const fwd = (url = "https://service.example.com/api") => fetch(`${base}/fwd`, { method: "POST", body: JSON.stringify({ url, base: "https://service.example.com", method: "GET", headers: {} }) });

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
  it.each([
    ["a private address", [{ address: "10.0.0.5", family: 4 }]],
    ["the cloud metadata address", [{ address: "169.254.169.254", family: 4 }]],
    ["loopback over IPv6", [{ address: "::1", family: 6 }]],
    ["one public and one private address (rebinding mix)", [{ address: "93.184.216.34", family: 4 }, { address: "192.168.0.9", family: 4 }]],
  ])("is refused for %s", async (_n, list) => {
    answers.list = list;
    const r = await fwd();
    expect([r.status, r.headers.get("x-relay-error")]).toEqual([403, "not a public host"]);
  });
});
