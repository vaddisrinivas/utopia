// @utopia/drime contract: the REST client sends the token in the header only, builds the query, and turns non-2xx into DrimeError.
import { describe, expect, it } from "vitest";
import { BASE, DrimeError, drime } from "@utopia/drime/client";
import { drimeStore, drimeUser } from "@utopia/drime/store";

type Call = { url: string; init: RequestInit };
const stub = (status = 200, body: unknown = { ok: true }) => {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;
  return { calls, f };
};

describe("drime exports", () => {
  it("has the expected kinds", () => {
    expect(typeof drime).toBe("function");
    expect(typeof drimeStore).toBe("function");
    expect(typeof drimeUser).toBe("function");
    expect(typeof DrimeError).toBe("function");
    expect(BASE).toBe("https://app.drime.cloud/api/v1");
  });
});

describe("drime client", () => {
  it("sends the bearer token in a header, query on the URL, JSON body as JSON", async () => {
    const { calls, f } = stub();
    await drime("tok", { fetch: f })("POST", "/x", { query: { a: "1 2", skip: undefined }, json: { k: 1 } });
    const { url, init } = calls[0];
    expect(url).toBe(`${BASE}/x?a=1%202`);
    expect(url).not.toContain("tok");
    expect(init.headers).toMatchObject({ authorization: "Bearer tok", "content-type": "application/json" });
    expect(init.body).toBe('{"k":1}');
  });
  it("uses the base override and sends multipart for a form", async () => {
    const { calls, f } = stub();
    await drime("tok", { fetch: f, base: "http://localhost:1" })("POST", "/up", { form: { relativePath: "a/b.txt", file: new Uint8Array([1, 2]) } });
    expect(calls[0].url).toBe("http://localhost:1/up");
    expect((calls[0].init.headers as Record<string, string>)["content-type"]).toMatch(/^multipart\/form-data; boundary=drime-/);
    expect(calls[0].init.body).toBeInstanceOf(Uint8Array);
  });
  it("throws DrimeError with the status and the server's message", async () => {
    const err = await drime("tok", { fetch: stub(403, { message: "nope" }).f })("GET", "/x").catch((e) => e);
    expect(err).toBeInstanceOf(DrimeError);
    expect(err).toMatchObject({ status: 403, message: "Drime said 403: nope" });
  });
  it("drimeUser reads /users/me", async () => {
    const { calls, f } = stub(200, { user: { id: 7 } });
    expect(await drimeUser("tok", f)).toEqual({ id: 7 });
    expect(calls[0].url).toBe(`${BASE}/users/me`);
  });
});
