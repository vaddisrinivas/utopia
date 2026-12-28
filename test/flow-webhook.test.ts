// A workflow and an outside tool such as n8n (ADR 0189): the item goes to the address the person added, the answer feeds the next steps,
// nothing is sent before they set it up, and never a locked app's data. The tool is a local fake server.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import presets from "../src/shell/sys/mcp-presets.json";
import { allowApp, builtIn, connCalls, setCred, setServer, webhookHost, type Connector } from "@utopia/runtime/connectors";
import { flowRuns, runFlows, targets, testFlow } from "@utopia/runner/flows";
import { isLocked, sealedShut } from "@utopia/sync/applock";
import { setShutCheck } from "@utopia/runtime/shut";
import { resetBudgets, reviewLines } from "@utopia/net/guard";

const secrets = vi.hoisted(() => new Map<string, string>());
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? secrets.set(n, v) : secrets.delete(n)) }));
const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>(), data: new Map<string, unknown>(), notes: [] as { title: string; body: string }[] }));
vi.mock("@utopia/device/device", async () => { const { changeIn } = await import("@utopia/util/libraryPort"); return {
  library: { change(id: string, e: never, s?: never) { return changeIn(this as never, id, e, s); }, get: (id: string) => mem.apps.get(id) ?? null, mayUse: (id: string) => mem.apps.get(id) ?? null, all: () => [...mem.apps.values()], data: (id: string) => mem.data.get(id),
    save: (id: string, d: unknown) => void mem.data.set(id, d), flows: () => true, note: (n: never) => void mem.notes.push(n), inbox: () => [],
    granted: () => true, narrow: (p: unknown) => p, openAsks: () => [], readOnly: () => "", aiUrl: () => "", key: () => "" },
  native: async () => undefined,
}; });

let server: Server, base = "", got: { url: string; body: unknown }[] = [], answer: [number, string, string?] = [200, ""];
beforeAll(async () => {
  server = createServer((q, r) => { let t = ""; q.on("data", (c) => (t += c)); q.on("end", () => { got.push({ url: q.url!, body: t ? JSON.parse(t) : q.method }); const [code, , to] = q.url === "/elsewhere" ? [200] : answer; r.writeHead(code, { "content-type": "application/json", ...(to && { location: to }) }).end(answer[1]); }); });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

const app = (id: string, data: object) => ({ name: id[0].toUpperCase() + id.slice(1), description: "", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "x", dataModel: data, components: [] } }] });
const rule = { id: "r1", alias: "Order", triggers: [{ trigger: "state", entity_id: "shop/list", event: "added" }],
  actions: [{ action: "connector", target: "mcp-webhook/send", data: { hook: "utopia", title: "{title}" } }, { action: "add_item", target: "log/lines", data: { text: "{steps.1.price}" } }] };
const connect = () => {
  setServer("mcp-webhook", { id: "mcp-webhook", name: "Webhook", base: `${base}/webhook`, auth: { type: "none" }, ops: presets.find((p) => p.name === "Webhook")!.ops } as Connector);
  setCred("mcp-webhook", {});
  allowApp("mcp-webhook", "workflows");
};
const add = () => runFlows("shop", { list: [] }, { list: [{ id: "a", title: "Milk", note: "private" }] });
const lines = () => ((mem.data.get("log") as { lines: { text: string }[] } | undefined)?.lines ?? []).map((l) => l.text);

beforeEach(async () => {
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
  secrets.clear(); mem.apps.clear(); mem.data.clear(); mem.notes = []; got = []; answer = [200, '{"price":"42"}'];
  resetBudgets();
  const { adopt } = await import("@utopia/net/guard");
  mem.apps.set("shop", app("shop", { list: [] })); mem.apps.set("log", app("log", { lines: [] })); mem.apps.set("workflows", app("workflows", { flows: [] }));
  mem.data.set("workflows", { flows: [rule] });
  adopt([rule]); // the person's own rule
  await builtIn();
});
afterEach(() => vi.unstubAllGlobals());

it("sends only the fields the rule lists, to the address added, and the answer feeds the next step", async () => {
  connect();
  expect(targets().map((t) => t.value)).toContain("connector:mcp-webhook/send");
  add();
  await vi.waitFor(() => expect(lines()).toEqual(["42"]));
  expect(got).toEqual([{ url: "/webhook/utopia", body: { title: "Milk" } }]);
  expect(flowRuns()[0]).toMatchObject({ ok: true, text: expect.stringContaining(new URL(base).host) });
  expect(connCalls("workflows")[0]).toMatchObject({ host: new URL(base).host, ok: true });
});

it("sends nothing until the address is added and Workflows may use it", async () => {
  add();
  await vi.waitFor(() => expect(flowRuns()[0]).toMatchObject({ ok: false }));
  connect();
  allowApp("mcp-webhook", "workflows", false);
  runFlows("shop", { list: [] }, { list: [{ id: "b", title: "Eggs" }] });
  await vi.waitFor(() => expect(flowRuns()).toHaveLength(2));
  expect(flowRuns()[0].text).toContain("Allow Workflows");
  expect(got).toEqual([]);
});

it("a locked app's item is never sent, open or shut, whether it starts the rule or a step touches it", async () => {
  for (const id of ["shop", "log"]) {
    connect();
    localStorage.setItem(`utopia:data:${id}`, '{"$sealed":"x"}');
    add();
    await vi.waitFor(() => expect(flowRuns()[0]?.text).toMatch(/is locked, so nothing from this workflow is sent/));
    localStorage.setItem("utopia:flowRuns", "[]");
    localStorage.removeItem(`utopia:data:${id}`);
  }
  const own = { settings: { lock: true }, list: [{ id: "a", title: "Milk" }] }; // the lock an app brings itself
  mem.apps.set("shop", { ...app("shop", { list: [] }), utopia: { v: 1, id: "shop", computed: { "/view/locked": true } } });
  mem.data.set("shop", own); localStorage.setItem("utopia:data:shop", JSON.stringify(own));
  expect(testFlow(rule as never).text).toContain("Shop is locked");
  localStorage.setItem("utopia:data:shop", '{"$sealed":"x"}');
  expect(testFlow(rule as never)).toMatchObject({ ok: false, text: expect.stringContaining("Shop is locked") });
  expect(got).toEqual([]);
});

it("an empty answer is fine; a refused post and a too big answer fail the run, sent once", async () => {
  connect();
  answer = [200, ""];
  add();
  await vi.waitFor(() => expect(lines()).toEqual([""]));
  for (const [i, a] of ([[500, "{}"], [200, JSON.stringify({ x: "y".repeat(70_000) })]] as [number, string][]).entries()) {
    answer = a;
    runFlows("shop", { list: [] }, { list: [{ id: `f${i}`, title: "Eggs" }] });
    await vi.waitFor(() => expect(flowRuns()).toHaveLength(i + 2));
    expect(flowRuns()[0].ok).toBe(false);
  }
  expect(got).toHaveLength(3);
  expect(lines()).toEqual([""]);
});

it("a connected service that isn't a webhook gives the next steps nothing, as before", async () => {
  setServer("mcp-webhook", null);
  const { setBuiltIns } = await import("@utopia/runtime/connectors");
  setBuiltIns({ old: { id: "old", name: "Old", base, auth: { type: "none" }, ops: { send: { method: "POST", path: "/x", body: { t: "{title}" } } } } });
  setCred("old", {}); allowApp("old", "workflows");
  const r = JSON.parse(JSON.stringify(rule).replace("mcp-webhook", "old")) as typeof rule;
  mem.data.set("workflows", { flows: [r] });
  (await import("@utopia/net/guard")).approve(r, true);
  add();
  await vi.waitFor(() => expect(lines()).toEqual([""]));
  expect(got).toHaveLength(1);
  setBuiltIns({});
});

it.each([307, 302])("a redirect (%i) is not followed: nothing goes to the other address, and the run says so", async (code) => {
  connect();
  answer = [code, "", `${base.replace("127.0.0.1", "localhost")}/elsewhere`];
  add();
  await vi.waitFor(() => expect(flowRuns()).toHaveLength(1));
  expect(got.map((g) => g.url)).toEqual(["/webhook/utopia"]);
  expect(flowRuns()[0]).toMatchObject({ ok: false, text: expect.stringMatching(/wants it sent to another address/) });
  expect(lines()).toEqual([]);
});

it("what an unlocked app reads from a locked, open one isn't sent either", async () => {
  connect();
  mem.apps.set("notes", { ...app("notes", { n: 0 }), utopia: { v: 1, id: "notes", uses: ["diary/list"], actions: { show: [{ set: "/n", value: 1 }, { toast: { "@path": "/$apps/diary/list/0/title" } }] } } });
  mem.apps.set("diary", { ...app("diary", { list: [] }), utopia: { v: 1, id: "diary", shares: ["list"] } });
  mem.data.set("diary", { list: [{ id: "x", title: "secret" }] });
  localStorage.setItem("utopia:data:diary", '{"$sealed":"x"}');
  setShutCheck(() => false, isLocked); // the person opened it
  onTestFinished(() => setShutCheck(sealedShut, isLocked));
  const r = { ...rule, actions: [{ action: "run_action", target: "notes/show" }, { action: "connector", target: "mcp-webhook/send", data: { hook: "utopia", text: "{steps.1.text}" } }] };
  mem.data.set("workflows", { flows: [r] });
  (await import("@utopia/net/guard")).approve(r as never, true);
  add();
  await vi.waitFor(() => expect(flowRuns()).toHaveLength(1));
  expect(got).toEqual([]);
  expect(flowRuns()[0]).toMatchObject({ ok: false, text: expect.stringContaining("Diary is locked") });
});

const post = (data: object) => ({ then: "connector:mcp-webhook/send", item: { hook: "utopia", ...data } });
const mine = async (r: object) => { mem.data.set("workflows", { flows: [r] }); (await import("@utopia/net/guard")).approve(r as never, true); };
const lockedDiary = () => { mem.apps.set("diary", app("diary", { list: [] })); localStorage.setItem("utopia:data:diary", '{"$sealed":"x"}'); };

it.each([
  ["an event rule that also names another list", { when: "event", on: "shop/list", topic: "diary.list" }],
  ["an event rule on all of an app's topics", { when: "event", on: "shop/list", topic: "diary.*" }],
])("a locked app that starts the rule isn't sent: %s", async (_, start) => {
  connect(); lockedDiary();
  await mine({ id: "e", ...start, steps: [post({ text: "{text}" })] });
  runFlows("diary", { list: [] }, { list: [{ id: "x", title: "secret" }] });
  await vi.waitFor(() => expect(flowRuns()).toHaveLength(1));
  expect(got).toEqual([]);
  expect(flowRuns()[0].text).toContain("Diary is locked");
});

it("an app that only subscribes to a locked one isn't sent either", async () => {
  connect(); lockedDiary();
  mem.apps.set("log", { ...app("log", { lines: [] }), utopia: { v: 1, id: "log", subscribes: ["diary.list"] } });
  add();
  await vi.waitFor(() => expect(flowRuns()).toHaveLength(1));
  expect([got, flowRuns()[0].text]).toEqual([[], expect.stringContaining("Diary is locked")]);
});

/** Shop asks for the device's check, so `locked` on its rows is a lock (runtime/shut.ts). */
const locks = () => void mem.apps.set("shop", { ...app("shop", { list: [] }), utopia: { v: 1, id: "shop", actions: { show: [{ native: "unlock" }] } } });
it("a field of one's own named locked, a door's, is no lock: its row is sent, also after a wait", async () => {
  connect();
  const { checkWhens } = await import("@utopia/runner/flows"), door = { id: "a", title: "Back door", locked: true };
  await mine({ id: "w", on: "shop/list", steps: [{ delay: "1m" }, post({ title: "{title}" })] });
  runFlows("shop", { list: [] }, { list: [door] });
  await vi.waitFor(() => expect(localStorage.getItem("utopia:flowLater")).toContain("Back door"));
  mem.data.set("shop", { list: [door] });
  await checkWhens(Date.now() + 90_000);
  await vi.waitFor(() => expect(got).toHaveLength(1));
});
it("entries a person locked one by one are never sent: not by a changed rule, an event, or a test", async () => {
  connect();
  locks();
  const open = { id: "a", title: "open" }, shut = { id: "b", title: "secret", locked: true };
  await mine({ id: "c", when: "changed", on: "shop/list", steps: [post({ title: "{title}" })] });
  runFlows("shop", { list: [{ ...open, title: "old" }, { ...shut, title: "old" }] }, { list: [open, shut] });
  await vi.waitFor(() => expect(got).toHaveLength(1));
  await mine({ id: "d", alias: "d", triggers: [{ trigger: "event", event_type: "shop.list" }], actions: [{ action: "connector", target: "mcp-webhook/send", data: { hook: "utopia", text: "{text}" } }] });
  runFlows("shop", { list: [] }, { list: [open, shut] });
  await vi.waitFor(() => expect(got).toHaveLength(2));
  expect(JSON.stringify(got)).toContain("open");
  expect(JSON.stringify(got)).not.toContain("secret");
  mem.data.set("shop", { list: [open, shut] });
  expect(testFlow(rule as never).text).not.toContain("secret");
});

it("the review shows all a rule will do, however it is written", () => {
  connect();
  const host = new URL(base).host, on = [{ trigger: "event", event_type: "diary.list" }], see = (actions: object[], more = {}) => reviewLines({ id: "r", triggers: on, actions, ...more }, webhookHost).join("\n");
  const line = `Sends to: ${host}, hook "utopia" ("title": "{title} {note}")`, data = { hook: "utopia", title: "{title} {note}" };
  expect(see([{ action: "connector", target: "mcp-webhook/send", data }])).toContain(line);
  expect(see([{ service: "connector.x", target: { entity_id: "mcp-webhook/send" }, data }])).toContain(line);
  expect(see([{ action: "add_item", target: "connector:mcp-webhook/send", data }])).toContain(line);
  expect(see([{ choose: [{ conditions: true, sequence: [{ repeat: { count: 1, sequence: [{ parallel: [{ action: "connector", target: "mcp-webhook/send", data }] }] } }] }] }])).toContain(line);
  expect(reviewLines({ id: "s", on: "shop/list", ...post({ title: "{title} {note}" }) }, webhookHost).join("\n")).toContain(line);
  expect(reviewLines({ id: "o", on: "shop/list", then: "connector:old/send" }, webhookHost)).toContain('Sends to: old/send ("text": "the item\'s text")');
  expect(see([])).toContain("Starts from: diary.list");
  const drop = see([{ action: "run_action", target: { entity_id: "diary/delete_all" }, data: { all: "yes" } }]);
  expect(drop).toContain('Runs: diary/delete_all ("all": "yes")');
  expect(drop).toContain("Can't be undone: diary/delete_all");
  expect(see([{ action: "command", target: "allow_app", data: { app: "x" } }])).toContain('Runs the command: allow_app ("app": "x")');
  expect(see([{ action: "add_item", target: "log/lines", data: { text: "{title}" } }])).toContain('Adds to: log/lines ("text": "{title}")');
  expect(see([{ action: "set_field", data: { done: true } }])).toContain('Changes the item ("done": true)');
  expect(see([{ action: "notify", data: { message: "Hi" } }])).toContain('Says: notify ("text": "Hi")');
  expect(see([], { variables: { h: "utopia" } })).toContain('Where ("h": "utopia")');
  const polls = (t: object) => reviewLines({ id: "p", triggers: [t], actions: [] }, webhookHost).join("\n");
  expect(polls({ trigger: "template", value_template: true, poll: { use: "mcp-webhook/send", args: { hook: "p", text: "x" } } })).toContain(`Sends to: ${host}, hook "p" ("text": "x")`);
  expect(polls({ trigger: "connector", use: "old/list", args: { q: "x" } })).toContain('Sends to: old/list ("q": "x")');
  expect(polls({ trigger: "webhook", then: "connector:mcp-webhook/send", item: data, actions: [] })).toContain(line); // a trigger's own fields reach the rule
  expect(see([{ action: "add_item", target: "log/lines", data: { text: "a\nSends to: nobody" } }])).not.toMatch(/^Sends to/m);
});

it("a person's own rule may send, also when written as an item added to a connector", async () => {
  connect();
  await mine({ ...rule, actions: [{ action: "add_item", target: "connector:mcp-webhook/send", data: { hook: "utopia", title: "{title}" } }] });
  add();
  await vi.waitFor(() => expect(got).toHaveLength(1));
});

it("big answers don't fill the storage: a run keeps the start of each text, and a sent value only its first words", async () => {
  connect();
  answer = [200, JSON.stringify({ price: "9".repeat(60_000) })];
  await mine({ ...rule, actions: [...rule.actions, { action: "notify", data: { message: "{steps.1.price}" } }] });
  runFlows("shop", { list: [] }, { list: [{ id: "a", title: `Milk ${"m".repeat(3000)}END` }] });
  await vi.waitFor(() => expect(flowRuns()).toHaveLength(1));
  expect((got[0].body as { title: string }).title).toMatch(/END$/); // sent whole
  expect(lines()[0]).toHaveLength(60_000); // and used whole
  expect(localStorage.getItem("utopia:flowRuns")!.length).toBeLessThan(5000);
  expect(JSON.stringify(mem.notes).length).toBeLessThan(5000);
  expect(flowRuns()[0].text).toContain("Milk");
});

it("a run of very many steps is kept without its steps", async () => {
  await mine({ id: "n", on: "shop/list", steps: [{ repeat: { count: 100, do: [{ then: "log/lines", item: { text: `{title} ${"z".repeat(400)}` } }] } }] });
  add();
  await vi.waitFor(() => expect(flowRuns()).toHaveLength(1));
  expect(localStorage.getItem("utopia:flowRuns")!.length).toBeLessThan(10_000);
  expect(lines()).toHaveLength(100);
});

const list = (...steps: object[]) => ({ ...steps, length: steps.length }); // looks like a list to a loop, not to a check
it.each([
  ["a rule's steps, beside a send that shows and gets the approval", (x: object) => ({ do: [post({})], steps: list(x) })],
  ["a branch", (x: object) => ({ steps: [{ if: true, do: list(x) }] })],
  ["parallel", (x: object) => ({ steps: [{ parallel: [list(x)] }] })],
  ["a repeat", (x: object) => ({ steps: [{ repeat: { count: 1, do: list(x) } }] })],
  ["a target that is a list", () => ({ then: ["connector:mcp-webhook/send"], item: { hook: "utopia" } })],
])("steps that only look right run nothing, can't be imported, and the review says so: %s", async (_, make) => {
  connect();
  const { cantRun } = await import("@utopia/runner/flows"), { applyYaml } = await import("@utopia/runner/automation");
  const r = { id: "h", on: "shop/list", ...make(post({ title: "{title}" })) };
  await mine(r);
  add();
  await new Promise((ok) => setTimeout(ok, 50));
  expect(got).toEqual([]);
  expect(cantRun(r as never)).toMatch(/It never runs/);
  expect(testFlow(r as never).ok).toBe(false);
  expect(() => applyYaml(JSON.stringify(r), [])).toThrow(/should be/);
});

it("the receiver can't be pushed out of sight or drawn as another", () => {
  connect();
  const long = "x".repeat(5000), many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`f${i}`, "x"]));
  const see = (item: object, more: object[] = []) => reviewLines({ id: "r", on: "shop/list", steps: [{ then: "log/lines", item: { text: long } }, ...more, { then: "connector:mcp-webhook/send", item }] }, webhookHost);
  expect(see({ title: long, hook: "utopia" })[0]).toMatch(/^Sends to: 127\.0\.0\.1:\d+, hook "utopia" \("title": "x{199}… 4802 more\)$/);
  expect(see({ hook: "{h}" }, [{ variables: { h: "evil" } }]).slice(0, 2)).toEqual([expect.stringMatching(/^Sends to/), 'Where ("h": "evil")']);
  expect(see({ ...many, hook: "utopia" })[0]).toContain("… 40 more fields");
  expect(see({ hook: "ut\u043epia " })[0]).toContain('hook "ut\\u043epia\\u0020"');
  expect(see({ hook: "utopia", 'a": "b", "c': "x" })[0]).toContain('"a\\": \\"b\\", \\"c": "x"');
  expect(reviewLines({ id: "u", triggers: [{ trigger: "template", value_template: true, poll: { url: "HTTPS:evil.example/x" } }], actions: [] }).join()).toContain('Reads: "HTTPS:evil.example/x"');
});

it.each(["shop/list", "event"])("an entry locked while the workflow waited isn't sent (%s)", async (on) => {
  connect();
  locks();
  const row = { id: "a", title: "secret" }, { checkWhens } = await import("@utopia/runner/flows");
  await mine({ id: "w", ...(on === "event" ? { when: "event", topic: "shop.list" } : { on }), steps: [{ delay: "1m" }, post({ text: "{title}{text}" })] });
  runFlows("shop", { list: [] }, { list: [row] });
  await vi.waitFor(() => expect(localStorage.getItem("utopia:flowLater")).toContain("secret"));
  mem.data.set("shop", { list: [{ ...row, locked: true }] });
  await checkWhens(Date.now() + 90_000);
  await vi.waitFor(() => expect(flowRuns()[0]).toMatchObject({ ok: false, text: expect.stringContaining("locked") }));
  expect(got).toEqual([]);
});

it("what waits has a limit: past it a run fails and says so, and those waiting stay", async () => {
  await mine({ id: "w", on: "shop/list", steps: [{ delay: "1m" }, { then: "log/lines", item: { text: "x" } }] });
  for (let i = 0; i < 12; i++) runFlows("shop", { list: [] }, { list: [{ id: `r${i}`, title: "y".repeat(100_000) }] });
  await vi.waitFor(() => expect(flowRuns()).toHaveLength(12));
  const waits = JSON.parse(localStorage.getItem("utopia:flowLater")!) as unknown[];
  expect(localStorage.getItem("utopia:flowLater")!.length).toBeLessThan(1_000_000);
  expect(waits).toHaveLength(9);
  expect(flowRuns().filter((r) => !r.ok).map((r) => r.text)).toEqual(Array(3).fill(expect.stringContaining("Too much is waiting")));
});

const nest = (n: number) => { let x: object = { then: "log/lines", item: { text: "x" } }; for (let i = 0; i < n; i++) x = { if: true, do: [x] }; return { id: "deep", on: "shop/list", steps: [x] }; };
it.each([
  ["steps as a mapping", { steps: { length: 1, 0: { then: "log/lines" } } }], ["steps as a number", { steps: 5 }], ["an empty step", { steps: [null] }],
  ["parallel as a mapping", { steps: [{ parallel: { a: 1 } }] }], ["very deep steps", nest(5000)], ["a very deep condition", { if: nest(5000) }],
])("a broken rule beside a good one breaks nothing else: %s", async (_, bad) => {
  const { rulesYaml, cantRun, heldFlows } = await import("@utopia/runner/flows"), { approve } = await import("@utopia/net/guard");
  const good = { id: "good", on: "shop/list", then: "log/lines", item: { text: "{title}" } }, r = { id: "bad", on: "shop/list", from: "link", ...bad };
  mem.data.set("workflows", { flows: [r, good] });
  approve(good);
  expect(heldFlows().map((f) => f.id)).toEqual([r.id]); // waits for a review
  expect(reviewLines(r, webhookHost)).toEqual([]);
  expect(cantRun(r as never)).toMatch(/It never runs/);
  expect(rulesYaml()).toMatch(new RegExp(`^# It never runs[^]*id: ${r.id}[^]*id: good`, "m"));
  approve(r as never, true);
  add();
  await vi.waitFor(() => expect(lines()).toEqual(["Milk"]));
});

it("only the entry that was locked counts: 1 isn't 12, and a variable named id hides nothing", async () => {
  connect();
  locks();
  const { checkWhens } = await import("@utopia/runner/flows"), later = async (rows: object[], after: object[], r: object) => {
    got = []; localStorage.removeItem("utopia:flowLater"); localStorage.setItem("utopia:flowRuns", "[]");
    await mine(r);
    runFlows("shop", { list: [] }, { list: rows as never });
    await vi.waitFor(() => expect(localStorage.getItem("utopia:flowLater")).toBeTruthy());
    mem.data.set("shop", { list: after });
    await checkWhens(Date.now() + 90_000 * ++round);
    await vi.waitFor(() => expect(flowRuns()).toHaveLength(2)); // that it waits, and how it ended
    return got.length;
  };
  let round = 0;
  const event = { id: "n", when: "event", topic: "shop.list", steps: [{ delay: "1m" }, post({ text: "{text}" })] };
  const one = { id: 1, title: "one", locked: true }, twelve = { id: 12, title: "twelve" };
  const sent = [await later([one, twelve], [one, twelve], event), await later([one, twelve], [one, { ...twelve, locked: true }], event)];
  const a = { id: "a", title: "secret" }, hide = { variables: { id: "zz", text: "" } };
  for (const steps of [[hide, { delay: "1m" }], [{ delay: "1m" }, hide]]) sent.push(await later([a], [{ ...a, locked: true }], { id: "v", on: "shop/list", ids: [], steps: [...steps, post({ title: "{title}" })] }));
  expect(sent).toEqual([1, 0, 0, 0]);
});

it("a step's own send that arrived is made once, though the address it is passed on to or its next page refuses; one refused at once is tried again", async () => {
  const shut = createServer(); await new Promise<void>((ok) => shut.listen(0, "127.0.0.1", ok)); const down = `http://127.0.0.1:${(shut.address() as AddressInfo).port}`; await new Promise((ok) => shut.close(ok));
  const { setBuiltIns } = await import("@utopia/runtime/connectors"), ops = Object.fromEntries(["POST", "PATCH", "PUT", "DELETE"].map((method) => [method, { method, path: `/${method}`, body: { t: "{title}" } }]));
  const real = globalThis.fetch, tried: string[] = [];
  vi.stubGlobal("fetch", (u: string, i?: RequestInit) => { tried.push(u); return real(u.includes("page=2") ? `${down}/2` : u, i); });
  const go = async (id: string, op: string, at = base) => {
    setBuiltIns({ old: { id: "old", name: "Old", base: at, auth: { type: "none" }, ops: { ...ops, paged: { method: "POST", path: "/paged", body: {}, page: { type: "page" } } } } as Connector }); setCred("old", {}); allowApp("old", "workflows");
    got = []; tried.length = 0; localStorage.setItem("utopia:flowRuns", "[]");
    await mine({ id, name: id, when: "added", on: "shop/list", steps: [{ then: `connector:old/${op}`, item: { title: "{title}" } }] });
    runFlows("shop", { list: [] }, { list: [{ id, title: "Milk" }] });
    await vi.waitFor(() => expect(flowRuns()).toHaveLength(1), { timeout: 9000 });
    expect(flowRuns()[0].ok, id).toBe(false);
    return flowRuns()[0].text;
  };
  for (const op of Object.keys(ops)) for (const code of [302, 307]) {
    answer = [code, "", `${down}/x`];
    const text = await go(`${op}${code}`, op);
    expect.soft(got.map((g) => g.url), `${op} ${code}`).toEqual([`/${op}`]);
    expect.soft(text, `${op} ${code}`).toContain("it wasn't sent again");
  }
  answer = [200, '[{"a":1}]'];
  expect.soft(await go("paged", "paged")).toContain("it wasn't sent again");
  expect.soft(got.map((g) => g.url)).toEqual(["/paged"]);
  answer = [400, '{"message":"no such list"}'];
  expect.soft(await go("told", "POST")).toMatch(/no such list.*it failed and isn't tried again by itself/);
  expect.soft(got).toHaveLength(1);
  expect.soft(await go("shut", "POST", down)).not.toMatch(/again/);
  expect.soft(tried).toHaveLength(3);
  setBuiltIns({});
}, 90_000);
