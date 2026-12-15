import { describe, expect, it, vi } from "vitest";
import { lanUrl, isPrivate } from "../packages/net/lan";
import { decide, mayWork, preflight, reach, DEFAULT_POLICY } from "../packages/net/policy";
import { canceller, copy, httpSource, type Sink, type Source } from "../packages/net/transfer";

describe("transfer policy", () => {
  it("free on unmetered Wi-Fi, asks for big things on cellular, never when offline or roaming by default", () => {
    expect(decide({ kind: "wifi" }, 1e9)).toEqual({ go: true });
    expect(decide({ kind: "cellular" }, 1000)).toEqual({ go: true });
    expect(decide({ kind: "cellular" }, 50e6)).toEqual({ go: false, ask: true, why: "metered" });
    expect(decide({ kind: "wifi", metered: true }, 50e6, { ...DEFAULT_POLICY, metered: "never" })).toEqual({ go: false, ask: false, why: "metered" });
    expect(decide({ kind: "cellular", roaming: true }, 1)).toEqual({ go: false, ask: false, why: "roaming" });
    expect(decide({ kind: "cellular", roaming: true }, 1, { ...DEFAULT_POLICY, roaming: "ask" })).toMatchObject({ ask: true });
    expect(decide({ kind: "none" }, 1)).toEqual({ go: false, ask: false, why: "offline" });
    expect(decide({ kind: "unknown" }, 50e6)).toMatchObject({ go: false, why: "metered" });
  });
});
describe("preflight", () => {
  it("blocks when the need plus a margin exceeds free space and says by how much", () => {
    expect(preflight(100e6, 1e9)).toMatchObject({ ok: true, short: 0 });
    expect(preflight(900e6, 950e6)).toMatchObject({ ok: false, short: 40e6 });
    expect(preflight(10, 20, 0).ok).toBe(true);
  });
});
describe("captive portal", () => {
  const res = (status: number, h: Record<string, string> = {}) => vi.fn(async () => new Response(null, { status, headers: h })) as unknown as typeof fetch;
  it("204 is online; a login page or redirect is captive; a failure is offline", async () => {
    expect(await reach("https://r/health", res(204))).toBe("online");
    expect(await reach("https://r/health", res(200, { "x-utopia": "1" }))).toBe("online");
    expect(await reach("https://r/health", res(200))).toBe("captive");
    expect(await reach("https://r/health", res(302, { location: "http://login" }))).toBe("captive");
    expect(await reach("https://r/health", vi.fn(async () => { throw new Error("x"); }) as unknown as typeof fetch)).toBe("offline");
  });
});
describe("thermal", () => {
  it("pauses heavy work at serious, light work at critical, ignores unknown readings", () => {
    expect(["nominal", "fair", "serious", "critical", "??"].map((s) => mayWork(s))).toEqual([true, true, false, false, true]);
    expect(["serious", "critical"].map((s) => mayWork(s, false))).toEqual([true, false]);
  });
});

const data = Uint8Array.from({ length: 2500 }, (_, i) => i % 251);
const mem = (start = 0, failAt = -1) => {
  const got: number[] = Array.from(data.slice(0, start));
  const sink: Sink = { have: async () => got.length, write: async (c) => { if (got.length >= failAt && failAt >= 0) throw new Error("disk full"); got.push(...c); } };
  return { got, sink };
};
const src: Source = { size: data.length, read: async (a, b) => data.slice(a, b) };
describe("copy", () => {
  it("copies in chunks and reports progress", async () => {
    const { got, sink } = mem(), seen: number[] = [];
    const r = await copy(src, sink, { chunk: 1000, onProgress: (d) => seen.push(d) });
    expect(r).toEqual({ status: "ok", done: 2500, total: 2500 });
    expect(seen).toEqual([1000, 2000, 2500]);
    expect(got).toEqual([...data]);
  });
  it("resumes from what the sink already has", async () => {
    const { got, sink } = mem(1200);
    expect(await copy(src, sink, { chunk: 1000 })).toMatchObject({ status: "ok" });
    expect(got).toEqual([...data]);
  });
  it("a failure reports partial with the bytes really written", async () => {
    const { sink } = mem(0, 1000);
    expect(await copy(src, sink, { chunk: 1000 })).toEqual({ status: "partial", done: 1000, total: 2500, error: "disk full" });
  });
  it("cancel stops between chunks and says what finished", async () => {
    const { got, sink } = mem(), c = canceller();
    const r = await copy(src, sink, { chunk: 1000, signal: c.signal, onProgress: () => c.cancel() });
    expect(r).toEqual({ status: "cancelled", done: 1000, total: 2500 });
    expect(got.length).toBe(1000);
  });
  it("a source that returns less than asked is an error, not silent truncation", async () => {
    const { sink } = mem();
    expect((await copy({ size: 10, read: async () => new Uint8Array(3) }, sink)).status).toBe("partial");
  });
  it("httpSource asks with Range and refuses servers that ignore it", async () => {
    const get = vi.fn(async (_u: unknown, i?: RequestInit) => new Response(data.slice(0, 5), { status: (i?.headers as Record<string, string>).Range === "bytes=0-4" ? 206 : 200 })) as unknown as typeof fetch;
    expect((await httpSource("https://x/f", 100, get).read(0, 5)).length).toBe(5);
    await expect(httpSource("https://x/f", 100, get).read(5, 10)).rejects.toThrow(/Range/);
  });
});

describe("local services allowlist (U047)", () => {
  const allow = ["192.168.1.20:8080", "10.0.0.0/24", "nas.local"];
  it("lets named private hosts through", () => {
    expect(lanUrl("http://192.168.1.20:8080/api", allow).hostname).toBe("192.168.1.20");
    expect(lanUrl("https://10.0.0.77/x", allow).hostname).toBe("10.0.0.77");
    expect(lanUrl("http://nas.local/", allow).hostname).toBe("nas.local");
  });
  it("refuses the internet, loopback, metadata, credentials, other schemes and unlisted LAN hosts", () => {
    for (const u of ["https://example.com/", "http://127.0.0.1/", "http://localhost/", "http://169.254.169.254/latest", "http://user:pw@192.168.1.20:8080/", "ftp://192.168.1.20/", "http://192.168.1.21:8080/", "http://192.168.1.20:9/", "http://10.0.1.1/", "nonsense"])
      expect(() => lanUrl(u, allow), u).toThrow();
  });
  it("sees through number tricks", () => {
    for (const u of ["http://2130706433/", "http://0x7f.1/", "http://0177.0.0.1/", "http://[::1]/", "http://[::ffff:7f00:1]/"]) expect(() => lanUrl(u, ["127.0.0.1", "10.0.0.0/8"]), u).toThrow();
  });
  it("private ranges", () => {
    expect(["10.1.2.3", "172.16.0.1", "172.31.255.255", "172.32.0.1", "192.168.0.1", "8.8.8.8", "169.254.1.1", "169.254.169.254", "fd12::1", "fe80::1", "printer.local"].map(isPrivate)).toEqual([true, true, true, false, true, false, true, false, true, true, true]);
  });
});
