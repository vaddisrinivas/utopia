// @no-shell
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { net, netFetch } from "@utopia/net/fetch";

// ADR 0063: a slow or flaky network ends, retries with jitter, and asks once.
const ok = (body = "x") => new Response(body, { status: 200, headers: { "content-type": "text/plain" } });
let was = { ...net };
beforeEach(() => { was = { ...net }; net.retries = 2; net.wait = 1; });
afterEach(() => Object.assign(net, was));

describe("netFetch resilience", () => {
  it("retries a GET after a network error, then answers", async () => {
    const real = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(ok());
    const r = await netFetch("t", { real: real as never })("https://example.com/a");
    expect(await r.text()).toBe("x");
    expect(real).toHaveBeenCalledTimes(3);
  });
  it("retries a 503, and gives the last answer once the tries are used", async () => {
    const real = vi.fn().mockImplementation(async () => new Response("down", { status: 503 }));
    const r = await netFetch("t", { real: real as never })("https://example.com/b");
    expect(r.status).toBe(503);
    expect(real).toHaveBeenCalledTimes(3);
  });
  it("never retries a POST", async () => {
    const real = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(netFetch("t", { real: real as never })("https://example.com/c", { method: "POST", body: "{}" })).rejects.toThrow();
    expect(real).toHaveBeenCalledTimes(1);
  });
  it("ends a request that gets no answer", async () => {
    net.getMs = 20; net.retries = 0;
    const real = vi.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_, no) => init?.signal?.addEventListener("abort", () => no(init.signal!.reason))));
    await expect(netFetch("t", { real: real as never })("https://example.com/d")).rejects.toThrow(/took too long/);
  });
  it("sends identical GETs in flight once, each reader gets the body", async () => {
    let n = 0;
    const real = vi.fn(async () => { n++; await new Promise((r) => setTimeout(r, 10)); return ok("same"); });
    const f = netFetch("t", { real: real as never });
    const all = await Promise.all([f("https://example.com/e"), f("https://example.com/e"), f("https://example.com/e")]);
    expect(await Promise.all(all.map((r) => r.text()))).toEqual(["same", "same", "same"]);
    expect(n).toBe(1);
  });
});
