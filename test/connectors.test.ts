// Connectors (docs/design/connectors.md): outside services as data, called on your account, only where you allowed it.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { CONNECTORS as BUILT_IN } from "../packages/connectors";
import { CONNECTORS } from "./fixtures/connectors";
// @ts-expect-error tsx-only script path
import { fromOpenApi } from "../scripts/connector.mts";
import { accountOf, accounts, allowApp, myServers, setBuiltIns, serverId, setServer, usesOf, appsFor, authorizeUrl, builtIn, callConnector, connCalls, connectorProblems, cred, exchangeCode, forgetCalls, parseTarget, pkce, runAs, runConnector, setCred, workflowTargets, type Connector } from "../src/utopia/connectors";
import { runFlows, targets, testFlow } from "../packages/runner/flows";
import { parsePack, ruleApps } from "../src/utopia/pack";
import { asksMore, check, connectorAsks, extraAsks, gate, lint, neededPerms, type UtopiaPackage } from "../src/utopia/package";

const secrets = vi.hoisted(() => new Map<string, string>());
vi.mock("../packages/native/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? secrets.set(n, v) : secrets.delete(n)) }));
vi.mock("../src/utopia/drive", () => ({ googleAccess: async (client: string) => `google-for-${client}`, forgetGoogle: () => undefined }));
const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>(), data: new Map<string, unknown>(), notes: [] as { app: string; title: string; body: string }[] }));
vi.mock("../src/utopia/device", () => ({
  library: { get: (id: string) => mem.apps.get(id) ?? null, all: () => [...mem.apps.values()], data: (id: string) => mem.data.get(id), save: (id: string, d: unknown) => void mem.data.set(id, d), flows: () => true, note: (n: { app: string; title: string; body: string }) => void mem.notes.push(n) },
  native: async () => undefined,
}));

type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown };
let calls: Call[] = [], answer: (c: Call) => Response = () => Response.json({ ok: true });
const fake: typeof fetch = async (url, init = {}) => {
  const c = { url: String(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
  calls.push(c);
  return answer(c);
};
beforeEach(() => {
  secrets.clear();
  mem.apps.clear();
  mem.data.clear();
  mem.notes = [];
  calls = [];
  answer = () => Response.json({ ok: true });
  setBuiltIns(CONNECTORS); // the old built-ins as test data for the REST paths
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
  vi.stubGlobal("fetch", fake);
});
afterEach(() => vi.unstubAllGlobals());

const mine: Connector = { id: "shelf", name: "Shelf", base: "https://api.shelf.example/v2", auth: { type: "header", name: "X-Key" }, ops: { me: { path: "/me" }, add: { method: "POST", path: "/books/{shelf}", body: { title: "{title}", pages: "{pages}", tags: "{tags}" } } } };
const make = (id: string, connectors: unknown, extra: Record<string, unknown> = {}) =>
  ({ name: id, description: "", utopia: { v: 1, id, permissions: ["web"], connectors, actions: { find: [{ native: "connector", args: { use: "notion.search", query: "${/q}" }, into: "/found" }] }, ...extra }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { q: "", found: [], notes: [] }, components: [{ id: "root", component: "Button", child: "t", action: { event: { name: "find" } } }, { id: "t", component: "Text", text: "Find" }] } }] }) as unknown as UtopiaPackage;

describe("built-in connectors", () => {
  it("there are none: MCP servers you add (and an app's own) are the connectors", async () => {
    expect(BUILT_IN).toEqual({});
    expect(readdirSync("packages/connectors").filter((f) => f.endsWith(".json"))).toEqual([]);
    for (const c of Object.values(CONNECTORS)) expect(connectorProblems(c)).toEqual([]); // the old ones, kept as REST test data
  });

  it("Drime's is what scripts/connector.mts makes from packages/drime/openapi.yaml", () => {
    const made = fromOpenApi(readFileSync("packages/drime/openapi.yaml", "utf8"), "drime", "Drime", ["getLoggedUser=me", "getSpaceUsage=usage", "indexEntry=files", "createFolder=addFolder"], "☁️");
    expect(made).toEqual(CONNECTORS.drime);
    expect(() => fromOpenApi(readFileSync("packages/drime/openapi.yaml", "utf8"), "x", "X", ["nope"])).toThrow("Not in the spec: nope");
  });
});

describe("a call", () => {
  it("fills path, query and body (a lone {arg} keeps its type), signs with the account, picks the answer", async () => {
    answer = () => Response.json({ book: { id: 7 } });
    const book = await callConnector({ ...mine, ops: { ...mine.ops, add: { ...mine.ops.add, query: { q: "{title} new", gone: "{nothing}" }, pick: "book.id" } } }, "add", { shelf: "to read/now", title: "Dune", pages: 412, tags: ["sf"] }, { token: "k1" }, fake);
    expect(book).toBe(7);
    expect(calls[0]).toEqual({ url: "https://api.shelf.example/v2/books/to%20read%2Fnow?q=Dune+new", method: "POST", headers: { accept: "application/json", "X-Key": "k1", "content-type": "application/json" }, body: { title: "Dune", pages: 412, tags: ["sf"] } });
  });

  it("each kind of account goes where the service wants it", async () => {
    const go = (auth: Connector["auth"], cred: object) => callConnector({ ...mine, auth }, "me", {}, cred, fake).then(() => calls.at(-1)!);
    expect((await go({ type: "bearer" }, { token: "t" })).headers.authorization).toBe("Bearer t");
    expect((await go({ type: "basic" }, { user: "u", token: "p" })).headers.authorization).toBe(`Basic ${btoa("u:p")}`);
    expect((await go({ type: "query", name: "key" }, { token: "k" })).url).toBe("https://api.shelf.example/v2/me?key=k");
    expect((await go({ type: "none" }, {})).headers).toEqual({ accept: "application/json" });
    await expect(go({ type: "bearer" }, {})).rejects.toThrow("Connect Shelf in Settings → Connections");
  });

  it("never leaves its base: encoded arguments, no .. paths, no other host; a web address you typed must be https (or this machine)", async () => {
    const c = { ...mine, ops: { get: { path: "/books/{id}" } } };
    await callConnector(c, "get", { id: "https://evil.example/x" }, { token: "k" }, fake);
    expect(new URL(calls[0].url).host).toBe("api.shelf.example");
    await expect(callConnector(c, "get", { id: ".." }, { token: "k" }, fake)).rejects.toThrow("leaves api.shelf.example");
    await expect(callConnector(c, "get", {}, { token: "k" }, fake)).rejects.toThrow("needs id");
    const ask = { ...c, base: "ask" };
    await expect(callConnector(ask, "get", { id: 1 }, { token: "k", base: "http://n8n.example" }, fake)).rejects.toThrow("needs a web address");
    await callConnector(ask, "get", { id: 1 }, { token: "k", base: "http://localhost:5678/" }, fake);
    expect(calls.at(-1)!.url).toBe("http://localhost:5678/books/1");
    expect(connectorProblems({ ...mine, base: "http://api.shelf.example" })).toEqual(['connector shelf: base must be an https:// URL or "ask"']);
  });

  it("says the service's own reason, refuses huge answers, and plain text stays text", async () => {
    answer = () => Response.json({ message: "API token is invalid." }, { status: 401 });
    await expect(callConnector(mine, "me", {}, { token: "k" }, fake)).rejects.toMatchObject({ status: 401, message: "Shelf said 401: API token is invalid." });
    answer = () => Response.json({ errors: [{ message: "Field 'x' doesn't exist" }] }, { status: 400 });
    await expect(callConnector(mine, "me", {}, { token: "k" }, fake)).rejects.toThrow("Shelf said 400: Field 'x' doesn't exist");
    answer = () => new Response("x".repeat(1_000_001));
    await expect(callConnector(mine, "me", {}, { token: "k" }, fake)).rejects.toThrow("too big");
    answer = () => new Response("pong");
    expect(await callConnector(mine, "me", {}, { token: "k" }, fake)).toBe("pong");
    await expect(callConnector(mine, "nope", {}, { token: "k" }, fake)).rejects.toThrow("Shelf has no nope");
  });
});

describe("accounts and consent", () => {
  it("an app reaches a connector only once it is connected and that app is allowed; the token lives in one secret", async () => {
    const list = ["notion"];
    await expect(runConnector("notes", list, { use: "notion.search", query: "x" })).rejects.toThrow("Connect Notion in Settings → Connections");
    setCred("notion", { token: "secret_n" });
    expect(JSON.parse(secrets.get("conn")!)).toEqual({ notion: { token: "secret_n" } });
    await expect(runConnector("notes", list, { use: "notion.search", query: "x" })).rejects.toThrow("Allow this app to use Notion");
    allowApp("notion", "notes");
    answer = () => Response.json({ results: [{ id: "p1" }] });
    expect(await runConnector("notes", list, { use: "notion.search", query: "x" })).toEqual([{ id: "p1" }]);
    expect(calls[0]).toMatchObject({ url: "https://api.notion.com/v1/search", method: "POST", headers: { authorization: "Bearer secret_n", "Notion-Version": "2022-06-28" }, body: { query: "x" } });
    await expect(runConnector("notes", list, { use: "github.me" })).rejects.toThrow("No connector github.me in this app"); // not listed
    await expect(runConnector("money", list, { use: "notion.search" })).rejects.toThrow("Allow this app"); // another app: its own OK
    setCred("notion", null);
    expect([secrets.has("conn"), appsFor("notion")]).toEqual([false, []]); // disconnecting forgets who could use it
    expect(JSON.stringify([...Object.entries(localStorage)])).not.toContain("secret_n");
  });

  it("an app's own connector has an account of its own: another app listing the same id can't use it", async () => {
    setCred("books.shelf", { token: "k" });
    allowApp("books.shelf", "books");
    expect(await runConnector("books", [mine], { use: "shelf.me" })).toEqual({ ok: true });
    expect(calls[0].headers["X-Key"]).toBe("k");
    await expect(runConnector("thief", [mine], { use: "shelf.me" })).rejects.toThrow("Connect Shelf"); // its key is thief.shelf
    await expect(runConnector("books", [{ ...mine, base: "ftp://x" }], { use: "shelf.me" })).rejects.toThrow("No connector shelf.me"); // a broken one isn't used
  });

  it("Google accounts take a fresh token from Google's sign-in, never a stored one", async () => {
    setCred("google-tasks", { user: "client-1" });
    allowApp("google-tasks", "todo");
    answer = () => Response.json({ items: [{ title: "Milk" }] });
    expect(await runConnector("todo", ["google-tasks"], { use: "google-tasks.tasks", list: "@default" })).toEqual([{ title: "Milk" }]);
    expect(calls[0]).toMatchObject({ url: "https://tasks.googleapis.com/tasks/v1/lists/%40default/tasks", headers: { authorization: "Bearer google-for-client-1" } });
  });

  it("Settings lists every built-in and the ones apps bring, with who uses them", async () => {
    const list = await accounts({ notes: ["notion"], books: [mine, "nope"] });
    expect(list.find((a) => a.key === "notion")!.by).toEqual(["notes"]);
    expect(list.find((a) => a.key === "books.shelf")).toMatchObject({ own: true, by: ["books"] });
    expect(list.some((a) => a.key === "nope")).toBe(false);
  });
});

describe("in the app format", () => {
  it("lint and gate: listed connectors only, permission web, valid own ones", () => {
    const p = make("notes", ["notion", mine]);
    expect(check(p)).toEqual([]);
    expect(lint(p)).toEqual([]);
    expect(neededPerms(p).has("web")).toBe(true);
    expect(gate(p.utopia, "connector", { use: "notion.search" })).toBeNull();
    expect(gate(p.utopia, "connector", { use: "shelf.add" })).toBeNull();
    expect(gate(p.utopia, "connector", { use: "github.me" })).toBe("can't use connector github: not in its connectors");
    expect(gate({ ...p.utopia, permissions: [] }, "connector", { use: "notion.search" })).toBe("needs a permission: web");
    expect(check(make("x", ["Notion!", { ...mine, auth: { type: "magic" } }, "notion", "notion"]))).toEqual([
      'connectors: "Notion!" must be a connector id like "notion"',
      "connectors[1] shelf: auth.type must be one of none, bearer, header, basic, query, google, oauth",
      "connectors: each id once",
    ]);
    expect(check(make("x", ["notion"], { permissions: [] }))).toContain('connectors need permission "web"');
  });

  it("install and updates show them: a new connector, or an own one on a new host, asks again", () => {
    const old = make("notes", ["notion"]).utopia;
    expect(connectorAsks(make("notes", ["notion", mine]).utopia)).toEqual(["notion", "Shelf (api.shelf.example)"]);
    expect(extraAsks(old, make("notes", ["notion", mine]).utopia).connectors).toEqual(["Shelf (api.shelf.example)"]);
    expect(asksMore(make("notes", [mine]).utopia, make("notes", [{ ...mine, base: "https://other.example" }]).utopia)).toBe(true);
    expect(asksMore(make("notes", ["notion", mine]).utopia, old)).toBe(false);
  });
});

describe("in Workflows", () => {
  const notes = make("notes", ["notion"]);
  const rule = { id: "r1", name: "Notes to Notion", on: "notes/notes", then: "connector:notion/addPage", item: { page: "P1", title: "{title}", text: "{body}" } };

  it("a new note becomes a Notion page, once Workflows may use Notion; the Workflows picker lists its ops", async () => {
    mem.apps.set("notes", notes);
    mem.apps.set("workflows", make("workflows", []));
    mem.data.set("workflows", { flows: [rule] });
    setCred("notion", { token: "secret_n" });
    await builtIn();
    expect(targets().some((t) => t.value.startsWith("connector:"))).toBe(false); // not allowed yet
    runFlows("notes", { notes: [] }, { notes: [{ id: "a", title: "Groceries", body: "milk, eggs" }] });
    await vi.waitFor(() => expect(mem.notes.at(-1)?.title).toBe("Notes to Notion failed"));
    expect(mem.notes.at(-1)!.body).toBe("Allow Workflows to use Notion in Settings → Connections");
    allowApp("notion", "workflows");
    expect(targets()).toContainEqual({ label: "📝 Notion › Add a page under a page", value: "connector:notion/addPage" });
    expect(testFlow(rule)).toEqual({ ok: false, text: "No items in notes/notes to try it on." });
    runFlows("notes", { notes: [] }, { notes: [{ id: "b", title: "Trip", body: "Lisbon" }] });
    await vi.waitFor(() => expect(mem.notes.at(-1)?.body).toBe("Sent to notion › addPage: P1 · Trip · Lisbon"));
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "https://api.notion.com/v1/pages", body: { parent: { page_id: "P1" }, properties: { title: { title: [{ text: { content: "Trip" } }] } } } });
  });

  it("packs can carry such rules; an app's own connector counts as needing that app", () => {
    expect(parseTarget("connector:notion/addPage")).toEqual(["notion", "addPage"]);
    expect(parseTarget("connector:books.shelf/add")).toEqual(["books.shelf", "add"]);
    expect(parseTarget("connector:notion")).toBeUndefined();
    expect(ruleApps({ id: "r", on: "notes/notes", then: "connector:books.shelf/add" })).toEqual(["notes", "books"]);
    expect(ruleApps({ id: "r", on: "notes/notes", then: "connector:notion/addPage" })).toEqual(["notes"]);
    const { pack } = parsePack({ id: "p", name: "P", icon: "📦", description: "d", apps: ["notes"], folder: "P", rules: [{ ...rule, id: "x" }] }, "p");
    expect(pack.rules[0].then).toBe("connector:notion/addPage");
  });

  it("accountOf finds built-ins and apps' own; workflowTargets only connected, allowed ones", async () => {
    expect((await accountOf("notion", () => undefined)).def.name).toBe("Notion");
    expect((await accountOf("books.shelf", () => [mine])).def).toBe(mine);
    await expect(accountOf("books.nope", () => [mine])).rejects.toThrow("No connector books.nope");
    allowApp("books.shelf", "workflows");
    expect(workflowTargets(() => [mine])).toEqual([]); // not connected
    setCred("books.shelf", { token: "k" });
    expect(workflowTargets(() => [mine]).map((t) => t.value)).toEqual(["connector:books.shelf/me", "connector:books.shelf/add"]);
    expect(cred("books.shelf")).toEqual({ token: "k" });
  });
});

describe("OAuth sign-in (PKCE, no secret)", () => {
  const lin = CONNECTORS.linear as Connector, me = { key: "linear", def: lin, own: false };
  const tokenCalls = () => calls.filter((c) => c.url === "https://api.linear.app/oauth/token");
  const form = (c: Call) => Object.fromEntries(new URLSearchParams(c.body as string));
  const capture: typeof fetch = async (url, init = {}) => { // the token endpoint takes a form, the API JSON
    const raw = String(init.body ?? ""), c: Call = { url: String(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: raw.startsWith("{") ? JSON.parse(raw) : raw || undefined };
    calls.push(c);
    return answer(c);
  };

  it("a verifier from 32 random bytes and its S256 challenge: base64url, no padding", async () => {
    const verifier = "dBjftJeZ4CVP-mJ92K1RW9ER0eMEzd39C9pMh5xxmDw", bytes = Uint8Array.from(Buffer.from(verifier, "base64url"));
    const spy = vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation((a) => (new Uint8Array(a.buffer).set(bytes), a));
    expect(await pkce()).toEqual({ verifier, challenge: createHash("sha256").update(verifier).digest("base64url") });
    spy.mockRestore();
    const two = [await pkce(), await pkce()];
    for (const p of two) expect([p.verifier, p.challenge]).toEqual([expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), createHash("sha256").update(p.verifier).digest("base64url")]);
    expect(two[0].verifier).not.toBe(two[1].verifier);
    expect((await pkce(async () => new Uint8Array([251, 255]).buffer)).challenge).toBe("-_8"); // a phone's own SHA-256 (expo-crypto) plugs in
  });

  it("starts on the service's page with the client id, redirect, state, challenge and its scopes", () => {
    const u = new URL(authorizeUrl(lin, "app-1", "utopia://oauth", "s1", "ch1"));
    expect(u.origin + u.pathname).toBe("https://linear.app/oauth/authorize");
    expect(Object.fromEntries(u.searchParams)).toEqual({ response_type: "code", client_id: "app-1", redirect_uri: "utopia://oauth", state: "s1", code_challenge: "ch1", code_challenge_method: "S256", scope: "read,issues:create" });
  });

  it("trades the code for tokens with the verifier and no secret; a refused code says why", async () => {
    answer = () => Response.json({ access_token: "at1", refresh_token: "rt1", expires_in: 3600, token_type: "Bearer" });
    const c = await exchangeCode(lin, "app-1", "code1", "ver1", "utopia://oauth", capture);
    expect(form(tokenCalls()[0])).toEqual({ grant_type: "authorization_code", code: "code1", code_verifier: "ver1", redirect_uri: "utopia://oauth", client_id: "app-1" });
    expect(tokenCalls()[0].headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(c).toMatchObject({ oauth: true, user: "app-1", token: "at1", refresh: "rt1" });
    expect(c.until! - Date.now()).toBeGreaterThan(3_590_000);
    answer = () => Response.json({ error: "invalid_grant", error_description: "Bad code" }, { status: 400 });
    await expect(exchangeCode(lin, "app-1", "x", "v", "utopia://oauth", capture)).rejects.toThrow("Linear sign-in failed: Bad code");
  });

  it("refreshes an expired token before the call and keeps the new one; a live one goes straight through", async () => {
    setCred("linear", { oauth: true, user: "app-1", token: "old", refresh: "rt1", until: Date.now() - 1000 });
    allowApp("linear", "todo");
    answer = (c) => (c.url.endsWith("/oauth/token") ? Response.json({ access_token: "new", refresh_token: "rt2", expires_in: 86400 }) : Response.json({ data: { viewer: { id: "u1" } } }));
    expect(await runAs("todo", me, "me", {}, capture)).toEqual({ id: "u1" });
    expect(form(tokenCalls()[0])).toEqual({ grant_type: "refresh_token", refresh_token: "rt1", client_id: "app-1" });
    expect(calls.at(-1)!.headers.authorization).toBe("Bearer new");
    expect(cred("linear")).toMatchObject({ token: "new", refresh: "rt2", oauth: true });
    calls = [];
    await runAs("todo", me, "me", {}, capture);
    expect(tokenCalls()).toEqual([]);
  });

  it("a 401 refreshes once and tries again; a 401 after that, or nothing to refresh with, says reconnect", async () => {
    setCred("linear", { oauth: true, user: "app-1", token: "taken-back", refresh: "rt1", until: Date.now() + 3_600_000 });
    allowApp("linear", "todo");
    answer = (c) => (c.url.endsWith("/oauth/token") ? Response.json({ access_token: "again" }) : c.headers.authorization === "Bearer again" ? Response.json({ data: { viewer: { id: "u1" } } }) : new Response("", { status: 401 }));
    expect(await runAs("todo", me, "me", {}, capture)).toEqual({ id: "u1" });
    expect(cred("linear")).toMatchObject({ token: "again", refresh: "rt1" }); // no new refresh token: the old one stays
    answer = (c) => (c.url.endsWith("/oauth/token") ? Response.json({ access_token: "still-bad" }) : new Response("", { status: 401 }));
    await expect(runAs("todo", me, "me", {}, capture)).rejects.toThrow("Reconnect Linear in Settings → Connections");
    answer = () => Response.json({ error: "invalid_grant" }, { status: 400 });
    setCred("linear", { oauth: true, user: "app-1", token: "t", refresh: "gone", until: Date.now() - 1 });
    await expect(runAs("todo", me, "me", {}, capture)).rejects.toThrow("Reconnect Linear in Settings → Connections");
    setCred("linear", { oauth: true, user: "app-1", token: "t", until: Date.now() - 1 });
    await expect(runAs("todo", me, "me", {}, capture)).rejects.toThrow("Reconnect Linear in Settings → Connections");
  });

  it("a pasted key still works the old way; a bad oauth block is caught", async () => {
    setCred("linear", { token: "lin_api_x" });
    allowApp("linear", "todo");
    answer = () => Response.json({ data: { viewer: { id: "u1" } } });
    await runAs("todo", me, "me", {}, capture);
    expect(calls.at(-1)!.headers.Authorization).toBe("lin_api_x");
    const o = { authorize: "https://a.example/auth", token: "https://a.example/token", clientId: "ask" };
    expect(connectorProblems({ ...mine, auth: { type: "oauth" } })).toEqual(["connector shelf: auth.oauth needs https authorize and token URLs"]);
    expect(connectorProblems({ ...mine, auth: { type: "oauth", oauth: { ...o, token: "http://a.example/token" } } })).toEqual(["connector shelf: auth.oauth needs https authorize and token URLs"]);
    expect(connectorProblems({ ...mine, auth: { type: "oauth", oauth: { ...o, clientId: "" } } })).toEqual(['connector shelf: auth.oauth needs a clientId (or "ask")']);
    expect(connectorProblems({ ...mine, auth: { type: "oauth", oauth: o } })).toEqual([]);
  });
});

describe("the privacy call log (N15)", () => {
  const go = (op = "search") => runConnector("notes", ["notion"], { use: `notion.${op}`, query: "secret-arg" });
  beforeEach(() => {
    setCred("notion", { token: "secret_token_abc" });
    allowApp("notion", "notes");
  });

  it("records {app, account, op, ok} newest first, for a success and a failure", async () => {
    answer = () => Response.json({ results: [{ id: "p1" }] });
    await go("search");
    answer = () => new Response("nope", { status: 500 });
    await go("search").catch(() => undefined);
    const log = connCalls();
    expect(log.map((c) => ({ app: c.app, account: c.account, op: c.op, ok: c.ok }))).toEqual([
      { app: "notes", account: "notion", op: "search", ok: false },
      { app: "notes", account: "notion", op: "search", ok: true },
    ]);
    expect(log.every((c) => typeof c.at === "number")).toBe(true);
    expect(connCalls("other")).toEqual([]); // filtered by app
  });

  it("never stores arguments, the response body or a token", async () => {
    answer = () => Response.json({ results: [{ secretField: "do-not-store" }] });
    await go("search");
    const raw = localStorage.getItem("utopia:connlog")!;
    for (const leak of ["secret-arg", "secret_token_abc", "do-not-store", "query"]) expect(raw).not.toContain(leak);
    expect(Object.keys(connCalls()[0]).sort()).toEqual(["account", "app", "at", "ok", "op"]);
  });

  it("caps the log and a refused call (not connected) adds nothing", async () => {
    answer = () => Response.json({ ok: true });
    for (let i = 0; i < 230; i++) await go("search");
    expect(connCalls().length).toBe(200); // capped
    setCred("notion", null); // disconnect: the guard throws before any call
    const before = connCalls().length;
    await go("search").catch(() => undefined);
    expect(connCalls().length).toBe(before);
  });

  it("forgets one app's entries, or all", async () => {
    answer = () => Response.json({ ok: true });
    await go("search");
    forgetCalls("notes");
    expect(connCalls()).toEqual([]);
    await go("search");
    forgetCalls();
    expect(localStorage.getItem("utopia:connlog")).toBeNull();
  });
});

describe("MCP servers you add by hand", () => {
  const srv = (id: string): Connector => ({ id, name: "My MCP", transport: "mcp", base: "https://mcp.example.com/mcp", auth: { type: "bearer" }, browser: false, ops: { search: { tool: "search" } } });

  it("add, edit, remove: any number, kept as a setting; removing forgets the account", async () => {
    const a = serverId("My MCP");
    expect(a).toBe("mcp-my-mcp");
    setServer(a, srv(a));
    const b = serverId("My MCP");
    expect(b).toBe("mcp-my-mcp-2");
    setServer(b, { ...srv(b), name: "Second" });
    setServer(a, { ...srv(a), name: "Renamed" }); // edit replaces in place
    expect(myServers().map((s) => [s.id, s.name])).toEqual([["mcp-my-mcp-2", "Second"], ["mcp-my-mcp", "Renamed"]]);
    expect(JSON.parse(localStorage.getItem("utopia:mcpServers")!)).toHaveLength(2);
    expect((await accounts({})).map((u) => u.key)).toEqual(expect.arrayContaining([a, b]));
    setCred(a, { token: "T" });
    allowApp(a, "workflows");
    expect(workflowTargets(() => undefined)).toContainEqual({ label: "🔌 Renamed › search", value: `connector:${a}/search` });
    setServer(a, null);
    expect(cred(a)).toBeUndefined();
    expect(appsFor(a)).toEqual([]);
    setServer(b, null);
    expect(localStorage.getItem("utopia:mcpServers")).toBeNull();
  });

  it("apps and Workflows reach it by key, only once allowed", async () => {
    setServer("mcp-x", srv("mcp-x"));
    expect((await usesOf("notes", ["mcp-x"]))[0]).toMatchObject({ key: "mcp-x", own: false });
    expect((await accountOf("mcp-x", () => undefined)).def.name).toBe("My MCP");
    setCred("mcp-x", { token: "T" });
    answer = () => Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { hits: 1 } } });
    await expect(runAs("assistant", { key: "mcp-x", def: srv("mcp-x"), own: false }, "search", {})).rejects.toThrow("Allow this app");
    allowApp("mcp-x", "assistant");
    expect(await runAs("assistant", { key: "mcp-x", def: srv("mcp-x"), own: false }, "search", {})).toEqual({ hits: 1 });
  });
});
