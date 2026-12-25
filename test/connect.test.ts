// @no-shell
// "Any web service and any storage" as configuration: request signing, files, pages, retries, mapping, streams, connector-backed storage, the sync ladder.
import { describe, expect, it } from "vitest";
import { callConnector, connectorProblems, sign, streamConnector, type Connector } from "@utopia/runtime/connector";
import { connectorStore, openDav } from "@utopia/sync/folder";
import { fetchBlob, putBlobs, blobKey } from "@utopia/sync/blobs";
import { climb, routeList } from "@utopia/sync/routes";

type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown };
/** A fake network: each answer from `serve`, every request kept. */
const net = (serve: (c: Call, n: number) => Response | Promise<Response>) => {
  const calls: Call[] = [];
  const f: typeof fetch = async (url, init = {}) => {
    const c = { url: String(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body as unknown };
    calls.push(c);
    return serve(c, calls.length);
  };
  return { calls, f };
};
const svc = (ops: Connector["ops"], extra: Partial<Connector> = {}): Connector => ({ id: "svc", name: "Svc", base: "https://api.svc.example/v1", auth: { type: "bearer" }, ops, ...extra });
const cred = { token: "secret" };

describe("request signing", () => {
  it("HMAC: the body signed under the token goes in the chosen header, and the token itself never does", async () => {
    const c = svc({ post: { method: "POST", path: "/x", body: { a: 1 } } }, { sign: { type: "hmac", header: "X-Sig", prefix: "sha256=" } });
    const { calls, f } = net(() => Response.json({}));
    await callConnector(c, "post", {}, cred, f);
    expect(calls[0].headers["X-Sig"]).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(JSON.stringify(calls[0].headers)).not.toContain("secret");
    const h: Record<string, string> = {}; // known HMAC-SHA256("secret", '{"a":1}')
    sign(c, cred, "POST", new URL("https://x/"), h, '{"a":1}');
    expect(h["X-Sig"]).toBe(calls[0].headers["X-Sig"]);
  });

  it("SigV4 matches AWS's published example", () => {
    const c = svc({}, { base: "https://iam.amazonaws.com", auth: { type: "basic" }, sign: { type: "sigv4", region: "us-east-1", service: "iam" } });
    const h: Record<string, string> = { "content-type": "application/x-www-form-urlencoded; charset=utf-8" };
    sign(c, { user: "AKIDEXAMPLE", token: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" }, "GET", new URL("https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08"), h, undefined, new Date("2015-08-30T12:36:00Z"));
    expect(h.authorization).toBe("AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7");
  });

  it("S3 also signs the payload hash, and a form can't be signed", () => {
    const c = svc({}, { auth: { type: "basic" }, sign: { type: "sigv4", region: "eu-west-1", service: "s3" } });
    const h: Record<string, string> = {};
    sign(c, { user: "id", token: "k" }, "PUT", new URL("https://b.s3.eu-west-1.amazonaws.com/a%20b.txt"), h, new Uint8Array([1, 2]));
    expect(h["x-amz-content-sha256"]).toMatch(/^[0-9a-f]{64}$/);
    expect(h.authorization).toContain("SignedHeaders=host;x-amz-content-sha256;x-amz-date");
    expect(() => sign(c, cred, "POST", new URL("https://x/"), {}, new FormData())).toThrow("signs its requests");
  });
});

describe("files", () => {
  const files = svc({ up: { method: "PUT", path: "/f/{name}", body: "{data}" }, down: { path: "/f/{name}", as: "bytes" }, form: { method: "POST", path: "/up", form: { kind: "{kind}", file: "{data}" } } });
  it("uploads bytes as the body and downloads bytes", async () => {
    const { calls, f } = net((c) => (c.method === "PUT" ? new Response(null, { status: 201 }) : new Response(new Uint8Array([9, 8, 7]))));
    await callConnector(files, "up", { name: "a.bin", data: new Uint8Array([1, 2, 3]), mime: "image/png" }, cred, f);
    expect(calls[0].body).toEqual(new Uint8Array([1, 2, 3]));
    expect(calls[0].headers["content-type"]).toBe("image/png");
    expect(await callConnector(files, "down", { name: "a.bin" }, cred, f)).toEqual(new Uint8Array([9, 8, 7]));
  });
  it("sends multipart with a file part", async () => {
    const { calls, f } = net(() => Response.json({ ok: true }));
    await callConnector(files, "form", { kind: "doc", data: new Uint8Array([1]), name: "n.txt", mime: "text/plain" }, cred, f);
    const fd = calls[0].body as FormData;
    expect(fd.get("kind")).toBe("doc");
    expect((fd.get("file") as File).name).toBe("n.txt");
    expect(calls[0].headers["content-type"]).toBeUndefined();
  });
  it("refuses to push a file through the relay", async () => {
    await expect(callConnector(files, "up", { name: "a", data: new Uint8Array(1) }, cred, net(() => Response.json({})).f, "https://relay.example")).rejects.toThrow("relay");
  });
});

describe("retry", () => {
  it("tries again on 429 and 5xx, waiting what Retry-After says", async () => {
    const c = svc({ get: { path: "/g" } }, { retry: { max: 2, base: 1 } });
    const { calls, f } = net((_, n) => (n === 1 ? new Response("", { status: 429, headers: { "retry-after": "0" } }) : n === 2 ? new Response("", { status: 503 }) : Response.json({ ok: 1 })));
    expect(await callConnector(c, "get", {}, cred, f)).toEqual({ ok: 1 });
    expect(calls).toHaveLength(3);
  });
  it("gives up after max and reports the status; without retry it asks once", async () => {
    const { calls, f } = net(() => new Response("", { status: 500 }));
    await expect(callConnector(svc({ get: { path: "/g" } }, { retry: { max: 1, base: 1 } }), "get", {}, cred, f)).rejects.toThrow("said 500");
    expect(calls).toHaveLength(2);
    calls.length = 0;
    await expect(callConnector(svc({ get: { path: "/g" } }), "get", {}, cred, f)).rejects.toThrow("said 500");
    expect(calls).toHaveLength(1);
  });
});

describe("pages and mapping", () => {
  it("cursor: follows next, joins the lists, stops at max", async () => {
    const c = svc({ list: { path: "/l", pick: "items", page: { type: "cursor", param: "after", next: "next", max: 3 } } });
    const { calls, f } = net((x) => { const a = new URL(x.url).searchParams.get("after"); return Response.json({ items: [a ?? "first"], next: a === "2" ? undefined : String((Number(a) || 0) + 1) }); });
    expect(await callConnector(c, "list", {}, cred, f)).toEqual(["first", "1", "2"]);
    expect(calls).toHaveLength(3);
    expect(await callConnector(svc({ list: { path: "/l", pick: "items", page: { type: "cursor", param: "after", next: "next", max: 2 } } }), "list", {}, cred, net((x) => Response.json({ items: [1], next: "z" })).f)).toEqual([1, 1]);
  });
  it("link: follows a next URL (or the Link header) but never off the base", async () => {
    const c = svc({ list: { path: "/l", page: { type: "link", next: "more" } } });
    const a = net((x) => (x.url.endsWith("/l") ? Response.json({ more: "/v1/l2" }) : Response.json([])));
    await callConnector(c, "list", {}, cred, a.f);
    expect(a.calls.map((x) => x.url)).toEqual(["https://api.svc.example/v1/l", "https://api.svc.example/v1/l2"]);
    const b = net((x) => (x.url.endsWith("/l") ? Response.json({ more: "https://evil.example/steal" }) : Response.json([])));
    await callConnector(c, "list", {}, cred, b.f);
    expect(b.calls).toHaveLength(1);
    const h = net((x) => (x.url.endsWith("/l") ? new Response("[1]", { headers: { link: '<https://api.svc.example/v1/l?p=2>; rel="next"' } }) : Response.json([2])));
    expect(await callConnector(svc({ list: { path: "/l", page: { type: "link" } } }), "list", {}, cred, h.f)).toEqual([1, 2]);
  });
  it("page: counts up until a page is empty", async () => {
    const c = svc({ list: { path: "/l", pick: "d", page: { type: "page", param: "page" } } });
    const { f } = net((x) => Response.json({ d: Number(new URL(x.url).searchParams.get("page") ?? 1) < 3 ? ["x"] : [] }));
    expect(await callConnector(c, "list", {}, cred, f)).toEqual(["x", "x"]);
  });
  it("map: reshapes each item with A2UI paths and functions", async () => {
    const c = svc({ list: { path: "/l", pick: "rows", map: { id: { "@path": "uid" }, title: { "@call": "formatString", args: { value: "${name}!" } } } } });
    const { f } = net(() => Response.json({ rows: [{ uid: 1, name: "a" }, { uid: 2, name: "b" }] }));
    expect(await callConnector(c, "list", {}, cred, f)).toEqual([{ id: 1, title: "a!" }, { id: 2, title: "b!" }]);
  });
});

describe("live streams", () => {
  it("SSE: each event is parsed, picked and mapped", async () => {
    const enc = new TextEncoder(), body = new ReadableStream({ start(k) { k.enqueue(enc.encode('data: {"t":"a"}\n\ndata: {"t"')); k.enqueue(enc.encode(':"b"}\n\n: ping\n\n')); k.close(); } });
    const c = svc({ live: { path: "/s", stream: "sse", pick: "t" } });
    const got: unknown[] = [];
    await streamConnector(c, "live", {}, cred, (m) => got.push(m), undefined, net(() => new Response(body)).f);
    expect(got).toEqual(["a", "b"]);
  });
  it("a plain call on a stream op says so", async () => {
    await expect(callConnector(svc({ live: { path: "/s", stream: "sse" } }), "live", {}, cred, net(() => Response.json({})).f)).rejects.toThrow("live stream");
  });
});

describe("connector-backed storage", () => {
  // A tiny object store: PUT/GET/DELETE /files/<name>, GET /files/ lists as XML like S3 does.
  const objects = new Map<string, Uint8Array>();
  const server = (c: Call) => {
    const name = decodeURIComponent(new URL(c.url).pathname.replace(/^\/v1\/files\/?/, ""));
    if (c.method === "PUT") return objects.set(name, new Uint8Array(c.body as Uint8Array)), new Response(null, { status: 200 });
    if (c.method === "DELETE") return objects.delete(name), new Response(null, { status: 204 });
    if (!name) return new Response(`<ListBucketResult>${[...objects.keys()].map((k) => `<Key>${k}</Key>`).join("")}</ListBucketResult>`);
    const b = objects.get(name);
    return b ? new Response(b as Uint8Array<ArrayBuffer>) :new Response("", { status: 404 });
  };
  const store: Connector = svc({ list: { path: "/files/" }, get: { path: "/files/{name}" }, put: { method: "PUT", path: "/files/{name}", body: "{data}" }, delete: { method: "DELETE", path: "/files/{name}" } });

  it("lists, reads, writes and removes through ops; a missing file is null", async () => {
    objects.clear();
    const s = connectorStore(store, cred, net(server).f);
    await s.write("a.json", '{"x":1}\n');
    await s.writeBytes("b.bin", new Uint8Array([1, 2, 3]), "application/octet-stream");
    expect((await s.list()).sort()).toEqual(["a.json", "b.bin"]);
    expect(await s.read("a.json")).toBe('{"x":1}\n');
    expect(await s.readBytes("b.bin")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await s.read("nope")).toBeNull();
    await s.remove("a.json");
    await s.remove("a.json"); // already gone: fine
    expect(await s.list()).toEqual(["b.bin"]);
  });
  it("carries sealed media like any Store", async () => {
    objects.clear();
    const s = connectorStore(store, cred, net(server).f), key = blobKey(new Uint8Array(32).fill(7));
    const { fileName, sum } = await import("@utopia/sync/folder");
    const bytes = new Uint8Array([5, 5, 5, 6]), n = fileName("notes", sum(bytes), "png");
    expect((await putBlobs(s, key, [n], async () => ({ bytes }))).stuck).toEqual([]);
    expect(await fetchBlob(s, key, n)).toEqual(bytes);
  });
  it("the dav secret may hold a connector", () => {
    expect(openDav({ url: "https://x/", connector: store, pass: "k" }).name).toBe("Svc");
    expect(openDav({ url: "https://dav.example/f/" }).name).toBe("dav.example");
  });
});

describe("spec checks", () => {
  it("accepts the new fields and names what is wrong", () => {
    const ok = svc({ l: { path: "/l", page: { type: "cursor", param: "c", next: "n" }, map: { a: 1 }, as: "bytes" } }, { sign: { type: "hmac", header: "X" }, retry: { max: 2 } });
    expect(connectorProblems(ok)).toEqual([]);
    expect(connectorProblems({ ...ok, sign: { type: "sigv4" } })[0]).toContain("sign");
    expect(connectorProblems(svc({ l: { path: "/l", page: { type: "cursor" } } }))[0]).toContain("page");
    expect(connectorProblems(svc({ l: { path: "/l", stream: "udp" as "sse" } }))[0]).toContain("stream");
    expect(connectorProblems(svc({ l: { path: "/l", method: "PROPFIND" } }))).toEqual([]);
  });
});

describe("the sync ladder", () => {
  it("routeList: known routes once each in the order given; junk falls back to the default", () => {
    expect(routeList("relay, folder, relay, bogus")).toEqual(["relay", "folder"]);
    expect(routeList(["nostr", "nearby"])).toEqual(["nostr", "nearby"]);
    expect(routeList("bogus")).toEqual(["nearby", "peers", "relay", "folder"]); // no public relays by default
    expect(routeList(null)).toHaveLength(4);
  });
  it("climb: skips what isn't set up, moves on past a failure or a miss, stops at the first that works", async () => {
    const seen: string[] = [], fails: string[] = [];
    const run = {
      nearby: () => { seen.push("nearby"); return Promise.resolve(false); }, // nobody near
      peers: () => undefined, // not set up
      relay: () => { seen.push("relay"); return Promise.reject(new Error("down")); },
      nostr: () => { seen.push("nostr"); return Promise.resolve(true); },
      folder: () => { seen.push("folder"); return Promise.resolve(true); },
    };
    expect(await climb(routeList("nearby, peers, relay, nostr, folder"), run, (r) => fails.push(r))).toEqual({ via: "nostr", tried: 3 });
    expect(seen).toEqual(["nearby", "relay", "nostr"]);
    expect(fails).toEqual(["relay"]);
  });
  it("climb: every route failing gives the first error; none set up gives neither", async () => {
    const r = await climb(["relay", "folder"], { relay: () => Promise.reject(new Error("a")), folder: () => Promise.reject(new Error("b")) });
    expect((r.error as Error).message).toBe("a");
    expect(await climb(["relay"], {})).toEqual({ error: undefined, tried: 0 });
  });
  it("the order is data: a different list, a different route first", async () => {
    const seen: string[] = [];
    const run = { nearby: () => (seen.push("nearby"), Promise.resolve(true)), folder: () => (seen.push("folder"), Promise.resolve(true)) };
    await climb(routeList("folder, nearby"), run);
    expect(seen).toEqual(["folder"]);
  });
});
