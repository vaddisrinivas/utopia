// Read-only publishing (task N10): the relay's /p/<id> routes and the device-side publish.ts that drives them. One process holds both:
// publish.ts PUTs over real HTTP to the relay listening on a random port, and a reader GETs each format back. Covers valid RSS/ICS/JSON,
// a web page, ICS only for event lists, lock-protected revoke, and that revoking stops serving.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Published } from "@utopia/sync/feed";
import type { UtopiaPackage } from "@utopia/runtime/package";

const hold = vi.hoisted(() => ({ url: "" }));
const mem = vi.hoisted(() => ({ pkgs: new Map<string, unknown>(), data: new Map<string, unknown>() }));
vi.mock("@utopia/runtime/connectors", () => ({ myRelay: () => hold.url }));
vi.mock("@utopia/device/device", () => ({ library: { get: (id: string) => mem.pkgs.get(id) ?? null, data: (id: string) => mem.data.get(id), all: () => [...mem.pkgs.values()] } }));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) } });

const { isPublished, link, revoke, setFormat, stateOf } = await import("@utopia/sync/publish");
const { toIcs, toRss, toJson } = await import("@utopia/sync/feed");

const dir = mkdtempSync(join(tmpdir(), "relay-pub-"));
let server: { close(): void };

const evApp = { name: "Cal", utopia: { id: "cal", lists: { events: { title: "text", start: "date", end: "date", location: "text", notes: "longtext" } }, types: { events: "event" }, shares: ["events"] } } as unknown as UtopiaPackage;
const taskApp = { name: "Jobs", utopia: { id: "jobs", lists: { todos: { title: "text", notes: "longtext", done: "bool", due: "date" } }, types: { todos: "task" }, shares: ["todos"] } } as unknown as UtopiaPackage;

beforeAll(async () => {
  process.env.RELAY_DIR = dir;
  // @ts-expect-error tsx-only script path
  const { relay } = await import("../scripts/relay.mts");
  await new Promise<void>((r) => relay.listen(0, r));
  hold.url = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
  server = relay;
});
afterAll(() => server.close());
beforeEach(() => {
  store.clear();
  mem.pkgs.clear();
  mem.data.clear();
  mem.pkgs.set("cal", evApp).set("jobs", taskApp);
  mem.data.set("cal", { events: [{ id: "e1", title: "Launch <party> & cake", start: "2026-01-02T15:00:00.000Z", end: "2026-01-02T16:30:00.000Z", location: "HQ; floor 3", notes: "Bring slides\nand coffee" }] });
  mem.data.set("jobs", { todos: [{ id: "t1", title: "Write tests", notes: "cover every format", done: false, due: "2026-02-01T00:00:00.000Z" }] });
});

describe("pure feed renderers", () => {
  const ev: Published = { title: "Cal — events", type: "event", updated: Date.UTC(2026, 0, 1), fields: { title: "text", start: "date", end: "date", location: "text", notes: "longtext" }, items: [{ id: "e1", title: "Launch & <go>", start: "2026-01-02T15:00:00.000Z", end: "2026-01-02T16:30:00.000Z", location: "HQ; 3", notes: "a,b" }], formats: { ics: true, rss: true } };
  it("RSS is well-formed and escapes markup", () => {
    const rss = toRss(ev, "https://r/p/abc");
    expect(rss).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>/);
    expect(rss).toContain("<rss version=\"2.0\">");
    expect(rss).toContain("<title>Launch &amp; &lt;go&gt;</title>");
    expect(rss).toContain("<guid isPermaLink=\"false\">https://r/p/abc#e1</guid>");
    expect(rss).not.toContain("<go>"); // escaped, so no stray tag
  });
  it("ICS has a VEVENT with UTC dates and RFC-escaped text, CRLF lines", () => {
    const ics = toIcs(ev, "https://r/p/abc");
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART:20260102T150000Z");
    expect(ics).toContain("DTEND:20260102T163000Z");
    expect(ics).toContain("SUMMARY:Launch & <go>");
    expect(ics).toContain("LOCATION:HQ\\; 3"); // ; escaped
    expect(ics).toContain("DESCRIPTION:a\\,b"); // , escaped
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toMatch(/\r\n/);
  });
  it("JSON is valid and carries only the public data", () => {
    const j = JSON.parse(toJson(ev));
    expect(j.title).toBe("Cal — events");
    expect(j.items[0].id).toBe("e1");
    expect(j.updated).toBe("2026-01-01T00:00:00.000Z");
    expect(JSON.stringify(j)).not.toContain("formats"); // no device/relay internals leak
  });
});

describe("relay round-trip through publish.ts", () => {
  it("serves each format an event list turns on, and 404s the ones it didn't", async () => {
    await setFormat("cal", "events", "page", true);
    await setFormat("cal", "events", "rss", true);
    await setFormat("cal", "events", "ics", true);
    await setFormat("cal", "events", "json", true);
    expect(isPublished("cal", "events")).toBe(true);

    const page = await fetch(link("cal", "events", "page"));
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toContain("anyone with this link can read it"); // page says plainly that it's public

    const rss = await fetch(link("cal", "events", "rss"));
    expect(rss.status).toBe(200);
    expect(rss.headers.get("content-type")).toContain("application/rss+xml");
    expect(await rss.text()).toContain("<title>Launch &lt;party&gt; &amp; cake</title>");

    const ics = await fetch(link("cal", "events", "ics"));
    expect(ics.status).toBe(200);
    expect(ics.headers.get("content-type")).toContain("text/calendar");
    expect(await ics.text()).toContain("DTSTART:20260102T150000Z");

    const json = await fetch(link("cal", "events", "json"));
    expect(json.status).toBe(200);
    expect((await json.json()).items[0].title).toBe("Launch <party> & cake");
  });

  it("offers ICS only for event lists; a task list's ICS is never served", async () => {
    await setFormat("jobs", "todos", "json", true);
    // force ics on in stored state even though the UI wouldn't offer it, to prove the relay still refuses it
    const s = stateOf("jobs", "todos")!;
    localStorage.setItem("utopia:publish:jobs/todos", JSON.stringify({ ...s, formats: { ...s.formats, ics: true } }));
    const ics = await fetch(`${hold.url}/p/${s.id}.ics`);
    expect(ics.status).toBe(404);
    expect((await fetch(link("jobs", "todos", "json"))).status).toBe(200);
  });

  it("turning the last format off revokes the link and the relay stops serving it", async () => {
    await setFormat("cal", "events", "json", true);
    const url = link("cal", "events", "json");
    expect((await fetch(url)).status).toBe(200);
    await setFormat("cal", "events", "json", false);
    expect(stateOf("cal", "events")).toBeNull();
    expect((await fetch(url)).status).toBe(404);
  });

  it("one of two formats turned off while the relay can't be reached stays on here, as the relay still serves it", async () => {
    await setFormat("cal", "events", "page", true);
    await setFormat("cal", "events", "json", true);
    const url = link("cal", "events", "json");
    for (const f of [async () => { throw new Error("offline"); }, async () => new Response("", { status: 500 })]) await expect(setFormat("cal", "events", "json", false, f as unknown as typeof fetch)).rejects.toThrow();
    expect([(await fetch(url)).status, stateOf("cal", "events")!.formats]).toEqual([200, { page: true, json: true }]);
    await setFormat("cal", "events", "json", false);
    expect([(await fetch(url)).status, stateOf("cal", "events")!.formats]).toEqual([404, { page: true, json: false }]);
  });

  it("revoke removes every format; a wrong key can't take someone's link down", async () => {
    await setFormat("cal", "events", "page", true);
    await setFormat("cal", "events", "rss", true);
    const id = stateOf("cal", "events")!.id;
    // a stranger with the public id but not the write key can't delete it
    const bad = await fetch(`${hold.url}/p/${id}`, { method: "DELETE", headers: { "x-pub-key": "deadbeef".repeat(8) } });
    expect(bad.status).toBe(403);
    expect((await fetch(link("cal", "events", "page"))).status).toBe(200); // still up
    await revoke("cal", "events");
    expect(stateOf("cal", "events")).toBeNull();
    expect((await fetch(`${hold.url}/p/${id}`)).status).toBe(404);
    expect((await fetch(`${hold.url}/p/${id}.rss`)).status).toBe(404);
  });

  it("a page is taken down where it was put: another relay's 404, or no relay now, never passes for that (SEC-4)", async () => {
    const one = hold.url, put = async () => { hold.url = one; await setFormat("cal", "events", "page", true); return link("cal", "events", "page"); };
    try {
      const url = await put();
      hold.url = "http://127.0.0.1:9"; // sync moved to another relay
      expect(link("cal", "events", "page")).toBe(url);
      await setFormat("cal", "events", "page", false);
      expect((await fetch(url)).status).toBe(404);
      const again = await put();
      hold.url = ""; // sync is off
      await setFormat("cal", "events", "page", false);
      expect((await fetch(again)).status).toBe(404);
      const old = await put(), { relay: _, ...before } = stateOf("cal", "events")!; // published by 2.8.7: no address kept
      localStorage.setItem("utopia:publish:cal/events", JSON.stringify(before));
      hold.url = "";
      await expect(revoke("cal", "events")).rejects.toThrow(/Still public/);
      hold.url = one;
      await expect(revoke("cal", "events", (async () => new Response("{}", { status: 404 })) as typeof fetch)).rejects.toThrow(/Still public/);
      expect(stateOf("cal", "events")).toEqual(before);
      await revoke("cal", "events");
      expect((await fetch(old)).status).toBe(404);
      expect(stateOf("cal", "events")).toBeNull();
    } finally { hold.url = one; }
  });

  it("a page from 2.8.7 on a relay nobody noted: the person is told, its key stays, and it comes down once that relay is back", async () => {
    const one = hold.url, notes: string[] = [];
    let gone = true; // the relay in use now never had this page
    Object.assign((await import("@utopia/device/device")).library, { note: (n: { body: string }) => void notes.push(n.body) });
    await setFormat("cal", "events", "page", true);
    const { relay: _, ...before } = stateOf("cal", "events")!, url = link("cal", "events", "page");
    localStorage.setItem("utopia:publish:cal/events", JSON.stringify(before));
    const two = (async (_u: string, o: RequestInit) => { if (o.method === "PUT") gone = false; return new Response("{}", { status: o.method === "DELETE" && gone ? 404 : 200 }); }) as unknown as typeof fetch;
    try {
      hold.url = "https://two.example";
      await setFormat("cal", "events", "json", true, two);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatch(/may still be public.*Settings → Storage/);
      await setFormat("cal", "events", "json", false, two);
      expect(notes).toHaveLength(1); // said once
      await expect(setFormat("cal", "events", "page", false, two)).rejects.toThrow(/may still be public/);
      expect(stateOf("cal", "events")).toMatchObject({ id: before.id, key: before.key });
      hold.url = one;
      await setFormat("cal", "events", "page", false);
      expect((await fetch(url)).status).toBe(404);
      expect(stateOf("cal", "events")).toBeNull();
    } finally { hold.url = one; }
  });

  it("re-publishing the same id after new data keeps serving the fresh rows", async () => {
    await setFormat("cal", "events", "json", true);
    const url = link("cal", "events", "json");
    mem.data.set("cal", { events: [{ id: "e2", title: "Moved", start: "2026-03-03T09:00:00.000Z" }] });
    const { push } = await import("@utopia/sync/publish");
    await push("cal", "events");
    expect((await (await fetch(url)).json()).items[0].id).toBe("e2");
  });
});
