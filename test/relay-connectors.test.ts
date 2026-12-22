// The relay's connector routes (scripts/relay.mts): /fwd passes a call on to a connector's own service; /hook queues webhooks sealed to
// one device. And the Workflows triggers on top: `when: "connector"` (new items an op lists) and `when: "webhook"`.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTORS } from "./fixtures/connectors";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" }, AppState: { addEventListener: () => ({ remove() {} }) } })) }));
const secrets = vi.hoisted(() => new Map<string, string>());
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? secrets.set(n, v) : secrets.delete(n)) }));
vi.mock("@utopia/runtime/session/drive", () => ({ googleAccess: async () => "g", forgetGoogle: () => undefined }));
const mem = vi.hoisted(() => ({ data: new Map<string, unknown>(), notes: [] as { title: string; body: string }[], logs: [] as string[] }));
vi.mock("@utopia/device/device", () => ({
  library: { get: () => null, all: () => [], data: (id: string) => mem.data.get(id), flows: () => true, note: (n: { title: string; body: string }) => void mem.notes.push(n), inbox: () => [], onSave: () => () => undefined, onSynced: () => () => undefined, save: (id: string, d: unknown) => void mem.data.set(id, d) },
  native: async () => undefined, power: async () => null, net: async () => ({ online: true, wifi: true }), onPower: () => () => undefined, onNet: () => () => undefined,
}));
vi.mock("@utopia/runner/headless", () => ({ allowed: () => true, onRan: () => () => undefined, told: () => undefined, runHeadless: async () => ({ ok: true, text: "" }) }));
// non-built-in services go through undici (a pinned socket): here it answers from the stubbed global fetch like the built-in ones
vi.mock("undici", async (orig) => ({ ...(await orig<typeof import("undici")>()), fetch: (...a: Parameters<typeof fetch>) => globalThis.fetch(...a) }));
vi.mock("@utopia/net/log", () => ({ log: (_a: string, _k: string, m: string) => void mem.logs.push(m) }));

const { allowApp, callConnector, fwdRefusal, relayFor, setBuiltIns, setCred, setRelayOn } = await import("@utopia/runtime/connectors");
const { checkWhens } = await import("@utopia/runner/flows");
const { drainHooks, hookAddress, hookSecret } = await import("@utopia/runner/webhooks");
const { signHook } = await import("@utopia/net/guard");
const signed = (o: Record<string, unknown>) => JSON.stringify(signHook(hookSecret(), o));

const real = globalThis.fetch, dir = mkdtempSync(join(tmpdir(), "relay-conn-"));
let url = "", server: { close(): void };
type Seen = { url: string; method: string; headers: Record<string, string>; body?: string };
let seen: Seen[] = [], answer: (s: Seen) => Response = () => Response.json({ results: [{ id: "p1" }] });
// the relay and the device share this process: calls to the relay are real, calls to a service are answered here
const route = (async (u, init = {}) => {
  if (String(u).startsWith(url)) return real(u, init);
  const s = { url: String(u), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body as string | undefined };
  seen.push(s);
  return answer(s);
}) as typeof fetch;

beforeAll(async () => {
  process.env.RELAY_DIR = dir;
  process.env.RELAY_FWD = "on";
  // @ts-expect-error tsx-only script path
  const { relay } = await import("../scripts/relay.mts");
  await new Promise<void>((r) => relay.listen(0, r));
  url = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
  server = relay;
});
afterAll(() => server.close());
beforeEach(() => {
  secrets.clear();
  mem.data.clear();
  mem.notes = [];
  mem.logs = [];
  seen = [];
  answer = () => Response.json({ results: [{ id: "p1" }] });
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
  vi.stubGlobal("fetch", route);
  secrets.set("sync", JSON.stringify({ relay: `${url}/`, code: "x" }));
  setBuiltIns(CONNECTORS);
});
afterEach(() => vi.unstubAllGlobals());

describe("/fwd: a call through your relay", () => {
  it("goes to the connector's own service with its headers and body, and the answer comes back", async () => {
    const got = await callConnector(CONNECTORS.notion, "search", { query: "plans" }, { token: "secret-t" }, route, url);
    expect(got).toEqual([{ id: "p1" }]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ url: "https://api.notion.com/v1/search", method: "POST" });
    expect(seen[0].headers).toMatchObject({ authorization: "Bearer secret-t", "Notion-Version": "2022-06-28" });
    expect(JSON.parse(seen[0].body!)).toMatchObject({ query: "plans" });
    expect(readdirSync(dir).join()).not.toMatch(/fwd/); // nothing kept
  });

  it("a service's error comes back as the service's", async () => {
    answer = () => Response.json({ message: "Invalid token" }, { status: 401 });
    await expect(callConnector(CONNECTORS.notion, "search", {}, { token: "t" }, route, url)).rejects.toThrow("Notion said 401: Invalid token");
  });

  it("refuses anything but https under the base, and hosts inside a network unless built in", async () => {
    const fwd = (u: string, base: string) => real(`${url}/fwd`, { method: "POST", body: JSON.stringify({ url: u, base, method: "GET", headers: {} }) });
    for (const [u, base, why] of [["https://evil.example/x", "https://api.notion.com/v1", "that leaves the connector's base"], ["http://api.example.com/v1/a", "http://api.example.com/v1", "https only"],
      ["https://10.0.0.2/a", "https://10.0.0.2", "not a public host"], ["https://router.local/a", "https://router.local", "not a public host"], ["https://api.notion.com/other", "https://api.notion.com/v1", "that leaves the connector's base"]]) {
      const r = await fwd(u, base);
      expect([r.status, r.headers.get("x-relay-error")]).toEqual([403, why]);
    }
    expect(seen).toEqual([]);
    expect(fwdRefusal("https://n8n.example.com/api/v1/x", "https://n8n.example.com", [])).toBe(""); // a connector's own base, sent with the call
  });

  it("an answer past 1 MB is cut off, so the call fails", async () => {
    answer = () => new Response("x".repeat(1_100_000));
    await expect(callConnector(CONNECTORS.notion, "search", {}, { token: "t" }, route, url)).rejects.toThrow(/relay/);
  });

  it("is used only in a browser, for a service that refuses browsers, once you turn it on", () => {
    expect(relayFor(CONNECTORS.notion)).toBeUndefined(); // no document: a phone
    vi.stubGlobal("document", {});
    expect(relayFor(CONNECTORS.notion)).toBeUndefined();
    setRelayOn(true);
    expect(relayFor(CONNECTORS.notion)).toBe(url);
    expect(relayFor(CONNECTORS.github)).toBeUndefined(); // answers browsers itself
  });
});

describe("/hook: webhooks sealed to this device", () => {
  const settle = () => new Promise((r) => setTimeout(r, 50));
  it("a posted JSON is kept sealed, drained once by this device, then gone", async () => {
    const at = hookAddress();
    expect(at).toMatch(new RegExp(`^${url}/hook/[0-9a-f]{64}$`));
    await settle(); // registered
    expect((await real(at, { method: "POST", body: signed({ title: "Order 42 shipped" }) })).status).toBe(202);
    expect((await real(at, { method: "POST", body: "plain words" })).status).toBe(202); // the relay keeps it; the device refuses it (unsigned)
    const stored = readdirSync(join(dir, "hooks")).map((f) => readFileSync(join(dir, "hooks", f), "utf8")).join();
    expect(stored).not.toMatch(/Order 42|plain words/);
    expect(await drainHooks()).toEqual([{ title: "Order 42 shipped" }]); // an unsigned post is dropped, and logged
    expect(await drainHooks()).toEqual([]);
  });

  it("only the drain key empties it; too big, unknown and full are refused", async () => {
    const at = hookAddress();
    await settle();
    expect((await real(at, { headers: { "x-hook-key": "guess" } })).status).toBe(403);
    expect((await real(at, { method: "POST", body: "x".repeat(20_000) })).status).toBe(413);
    expect((await real(`${url}/hook/${"a".repeat(64)}`, { method: "POST", body: "{}" })).status).toBe(404);
    for (let i = 0; i < 50; i++) await real(at, { method: "POST", body: signed({ i }) });
    expect((await real(at, { method: "POST", body: "{}" })).status).toBe(429);
    expect(await drainHooks()).toHaveLength(50);
    expect((await real(at, { method: "PUT", body: JSON.stringify({ lock: "b".repeat(64) }) })).status).toBe(409); // nobody takes it over
  });

  it("no relay, no address", async () => {
    secrets.delete("sync");
    expect(hookAddress()).toBe("");
    expect(await drainHooks()).toBeNull();
  });
});

describe("workflow triggers from outside", () => {
  const rules = (...flows: Record<string, unknown>[]) => mem.data.set("workflows", { flows: flows.map((f, i) => ({ id: `w${i}`, name: `W${i}`, then: "notify", ...f })) });
  const T = Date.UTC(2026, 11, 8, 9);

  it("connector: notes what's there, then fires once per new item, polling at most every 5 minutes, with since", async () => {
    setCred("github", { token: "gh" });
    allowApp("github", "workflows");
    rules({ when: "connector", use: "github/issues", text: "New: {title} {url}" });
    const issues = (...n: number[]) => () => Response.json(n.map((i) => ({ id: i, title: `Bug ${i}`, html_url: `https://github.com/o/r/issues/${i}`, user: { login: "x" } })));
    answer = issues(1, 2);
    await checkWhens(T);
    answer = issues(3, 1, 2);
    await checkWhens(T + 60_000); // too soon: not asked
    expect(seen).toHaveLength(1);
    await checkWhens(T + 5 * 60_000);
    await checkWhens(T + 10 * 60_000);
    expect(seen).toHaveLength(3);
    expect(new URL(seen[1].url).searchParams.get("since")).toBe(new Date(T).toISOString());
    const runs = JSON.parse(localStorage.getItem("utopia:flowRuns")!) as { item: string; ok: boolean; text: string }[];
    expect(runs.map((r) => [r.item, r.ok, r.text])).toEqual([["Bug 3", true, "Notified: New: Bug 3 https://github.com/o/r/issues/3"]]);
  });

  it("connector: a service that fails changes nothing and says why in the log", async () => {
    setCred("github", { token: "gh" });
    allowApp("github", "workflows");
    rules({ id: "x", when: "connector", use: "github/issues" });
    answer = () => Response.json({ message: "Bad credentials" }, { status: 401 });
    await checkWhens(T + 3600_000);
    expect(mem.logs.some((m) => m.includes("GitHub said 401"))).toBe(true);
  });

  it("webhook: fires once per post, from its first check, only those whose field is what the rule says", async () => {
    rules({ when: "webhook", text: "Hook: {title}" }, { when: "webhook", field: "kind", is: "order", text: "Order {id}" });
    const at = hookAddress();
    await new Promise((r) => setTimeout(r, 50));
    await real(at, { method: "POST", body: signed({ title: "Hi", kind: "note" }) });
    await real(at, { method: "POST", body: signed({ title: "Buy", kind: "order", id: 7, items: [1] }) });
    await checkWhens(T);
    await checkWhens(T + 1);
    const runs = (JSON.parse(localStorage.getItem("utopia:flowRuns")!) as { text: string }[]).map((r) => r.text).reverse();
    expect(runs).toEqual(["Notified: Hook: Hi", "Notified: Hook: Buy", "Notified: Order 7"]);
  });
});
