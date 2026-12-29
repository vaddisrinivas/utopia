// The approval book (packages/net/guard.ts) at every door a workflow comes in by, on the real library and channel: one from outside
// always waits, the person's own never does, and approving one approves only that one.
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: { addEventListener: () => ({ remove() {} }) }, Linking: {}, Share: {} }));
const watched = vi.hoisted(() => ({ ids: [] as string[] }));
vi.mock("@utopia/runner/geofence", async (orig) => ({ ...(await orig<object>()), syncPlaces: async (rules: { id: string; when?: string }[]) => void (watched.ids = rules.filter((r) => r.when === "place").map((r) => r.id)) }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const shipped = vi.hoisted(() => ({ apps: [] as unknown[] }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => shipped.apps, loadStarters: async () => [], startersNow: () => [], retiredApp: () => undefined, PRESET_BASE: {} }));
const { library } = await import("@utopia/device/device");
const { receive } = await import("@utopia/device/sharing");
const { held, standings } = await import("@utopia/net/guard");
const { addFlow, flowRuns, heldFlows, onTopic, rulesYaml, startFlows } = await import("@utopia/runner/flows");
const { applyYaml } = await import("@utopia/runner/automation");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/flows");
await import("../src/shell/sys/inbox");

type Row = Record<string, unknown>;
const pkg = parsePackage(JSON.parse(readFileSync("apps/workflows.utopia.json", "utf8")));
const flows = () => (library.data("workflows")?.flows ?? []) as Row[];
const mails = (id: string, more: Row = {}) => ({ id, name: id, when: "event", topic: "command.go", steps: [{ then: "connector:gmail/send" }], enabled: true, ...more });
const small = (id: string) => `{"id": "${id}", "alias": "${id}", "triggers": [{"trigger": "event", "event_type": "command.other"}], "actions": [{"action": "notify", "data": {"message": "hi"}}]}`;
const go = () => onTopic({ topic: "command.go", from: "shell", data: { ok: true } });
const type = (yamlIn: unknown) => library.save("workflows", { ...(library.data("workflows") ?? { flows: [] }), yamlIn } as never); // what the app's Apply does
/** The Workflows app's own form, saved from its screen. */
const form = async (name: string, draft: Row = {}) => {
  const rt = new AppRuntime(pkg, library.data("workflows"), { toast: () => undefined, native: async () => undefined, save: (d) => library.save("workflows", d) !== false });
  await rt.run([{ patch: "/draft", with: { name, when: ["network"], net: ["offline"], then: "notify", ...draft } }, ...(pkg.utopia.actions!.save as never[])], {});
};
let stop: (() => void) | undefined;
const restart = () => (stop?.(), (stop = startFlows()));
beforeAll(async () => { // the catalog's copy is met once: from then on a hand-in is taken at once
  shipped.apps = [JSON.parse(readFileSync("apps/workflows.utopia.json", "utf8"))];
  library.install(pkg); restart(); type(small("first"));
  await vi.waitFor(() => expect([flows().length, heldFlows()]).toEqual([1, []]));
});
beforeEach(() => { stop?.(); stop = undefined; store.clear(); library.ids().forEach((id) => library.remove(id)); store.clear(); library.install(pkg); restart(); });

it("a workflow in a link waits for review, whichever way its data carries it, also after a restart", () => {
  receive({ pkg, data: { flows: [mails("a")], yamlIn: JSON.stringify(mails("b")) } as never }, { data: "replace" });
  receive({ pkg, data: { flows: [mails("c")], yamlIn: JSON.stringify(mails("d")) } as never }, { data: "add" });
  restart();
  go();
  expect(flows().map((f) => f.id).sort()).toEqual(["a", "c"]);
  expect(heldFlows().map((f) => f.id).sort()).toEqual(["a", "c"]);
  expect([standings(), flowRuns()]).toEqual([[], []]);
});

it("the person's own workflow never waits: from the form, as text, or added after one came by sync", async () => {
  await form("One");
  restart();
  await form("Two");
  expect([flows().length, heldFlows()]).toEqual([2, []]);
  type(small("three"));
  expect(flows()).toHaveLength(3);
  expect(heldFlows()).toEqual([]);
  expect(flows().every((f) => typeof f.id === "string" && f.id)).toBe(true);
});

it("the first workflow made here holds none of those that already ran", () => {
  library.change("workflows", () => ({ flows: [{ ...mails("old"), steps: [{ then: "notify" }] }] as never }), () => ({ flows: [] }) as never); // came by sync, no approval book yet
  expect(heldFlows()).toEqual([]);
  addFlow({ id: "new", name: "New", when: "event", topic: "command.go", then: "notify" });
  expect(heldFlows()).toEqual([]);
});

it("applying one workflow approves that one, not one that waits", () => {
  type(small("mine"));
  library.change("workflows", (d) => ({ flows: [...(d.flows as Row[]), mails("waits")] as never }));
  type(small("other"));
  expect(heldFlows().map((f) => f.id)).toEqual(["waits"]);
  type(JSON.stringify(flows())); // the whole list, unchanged
  expect(heldFlows().map((f) => f.id)).toEqual(["waits"]);
  expect(standings()).toEqual([]);
  type(JSON.stringify(mails("waits", { steps: [{ then: "connector:gmail/send", item: { to: "me" } }] }))); // its text changed by the person
  expect([heldFlows(), standings()]).toEqual([[], ["waits"]]);
});

it("approving a place rule starts watching its place, revoking stops it", () => {
  type(small("mine"));
  library.change("workflows", (d) => ({ flows: [...(d.flows as Row[]), { id: "home", name: "Home", when: "place", on: "arrive", lat: 1, lng: 2, then: "notify" }] as never }));
  expect(watched.ids).toEqual([]);
  const run = (op: string) => scope(["flows.approve", "flows.revoke"], true).run(`flows.${op}`, { id: "home" });
  run("approve");
  expect([held(flows()[1]), watched.ids]).toEqual([false, ["home"]]);
  run("revoke");
  expect(watched.ids).toEqual([]);
});

it("putting back what a rule on any change did doesn't start it again without end", async () => {
  library.install({ ...pkg, name: "Tasks", utopia: { id: "tasks", icon: "flash", color: "#7c3aed" } } as never);
  library.setFlows("tasks", true);
  addFlow({ id: "loop", name: "Loop", when: "changed", topic: "tasks.tasks", steps: [{ set: { n: "filed" } }, { stop: "no", error: true }] });
  library.save("tasks", { tasks: [{ id: "a", done: false, n: "new" }] } as never);
  library.save("tasks", { tasks: [{ id: "a", done: true, n: "new" }] } as never);
  await new Promise((r) => setTimeout(r, 300));
  expect(flowRuns().length).toBeGreaterThan(0);
  expect(flowRuns().length).toBeLessThan(20);
  expect((library.data("tasks") as { tasks: Row[] }).tasks[0]).toMatchObject({ done: true, n: "new" });
});

const inbox = () => library.inbox().map((n) => `${n.title}: ${n.body}`);
const tick = () => new Promise((r) => setTimeout(r, 20));

it("rules a changed Workflows app hands in wait, those of Utopia's own app don't", async () => {
  library.install({ ...pkg, description: "changed" });
  library.save("workflows", { flows: [mails("straight")] } as never);
  type(mails("handed"));
  await tick();
  expect(flows().map((f) => f.id)).toEqual(["straight", "handed"]);
  expect(heldFlows().map((f) => f.id)).toEqual(["straight", "handed"]);
  restart();
  go();
  expect([standings(), flowRuns()]).toEqual([[], []]);
  library.install(pkg);
  type(small("mine"));
  await tick();
  expect(heldFlows().map((f) => f.id)).toEqual(["straight", "handed"]);
  expect(flows()).toHaveLength(3);
});

it("a workflow that can't run says why and what to do: in Data, in the YAML and once in the inbox; so does one that waits", () => {
  type(small("mine"));
  const slow = { id: "slow", alias: "Door left open", triggers: [{ trigger: "state", entity_id: "tasks/tasks", for: "00:05:00" }], actions: [{ action: "notify" }] };
  library.change("workflows", (d) => ({ flows: [...(d.flows as Row[]), slow, mails("waits")] as never }));
  restart(); restart();
  expect(inbox().filter((s) => s.startsWith("Door left open isn't running")).join()).toMatch(/`for` isn't supported.*`delay`/);
  expect(inbox().filter((s) => /^(Door|waits)/.test(s))).toHaveLength(2);
  expect(inbox().find((s) => s.startsWith("waits"))).toContain("Approve");
  expect(rulesYaml()).toMatch(/^# It never runs: `for` isn't supported.*\n- (id|alias)/m);
  expect(applyYaml(rulesYaml().replace(/ +for:.*\n/, ""), [])).toHaveLength(3);
  expect((scope(["flows"], true).state().flows as unknown as { rules: { id: string; tried: string }[] }).rules.find((r) => r.id === "slow")!.tried).toContain("It never runs");
});

it("a connector step that is refused fails the run", async () => {
  addFlow({ id: "send", name: "Send", when: "event", topic: "command.go", steps: [{ then: "connector:nosuch/post", item: { text: "x" } }] });
  go();
  await tick();
  expect(flowRuns().map((r) => [r.flow, r.ok])).toEqual([["Send", false]]);
});

it("a Workflows app already changed before this version: its running rules go on, what it hands in waits", async () => {
  stop?.();
  store.clear();
  library.install({ ...pkg, description: "changed" });
  library.save("workflows", { flows: [mails("before", { steps: [{ then: "notify" }] })] } as never);
  restart();
  expect(heldFlows()).toEqual([]);
  type(small("after"));
  await tick();
  restart();
  expect(heldFlows().map((f) => f.id)).toEqual(["after"]);
});

it("how a send ended is read in the person's language, in the runs, the inbox and an AI error", async () => {
  const { hook, LEFT, UNSURE } = await import("@utopia/util/say"), { howToFix } = await import("@utopia/util/failure"), was = hook.w;
  const words = (l: string) => JSON.parse(readFileSync(`src/shell/strings/words/${l}.json`, "utf8")) as Record<string, string>, de = words("de");
  for (const l of ["ar", "de", "es", "fr", "hi", "id", "ja", "kn", "mr", "pt", "ru", "ta", "te", "zh"]) for (const s of [LEFT, UNSURE]) expect([l, words(l)[s] ?? s]).not.toEqual([l, s]);
  hook.w = (s) => de[s] ?? s;
  try {
    for (const s of [LEFT, UNSURE]) {
      store.set("utopia:flowRuns", JSON.stringify([{ at: Date.now(), by: "event", flow: "Order", item: "", ok: false, text: `Shelf said 500: ${s}` }]));
      library.note({ app: "workflows", title: "Order failed", body: `Shelf said 500: ${s}` });
      const seen = JSON.stringify([(scope(["flows"], true).state().flows as unknown as { runs: unknown[] }).runs, scope(["inbox"], true).state().inbox]);
      expect(seen.split(`Shelf said 500: ${de[s]}`)).toHaveLength(3); // once in the runs, once in the inbox
      expect(seen).not.toContain(s);
    }
    expect(howToFix(new Error(`fetch failed: ${UNSURE}`), true)).toBe(`${de["No internet connection."]} (${de[UNSURE]})`); // not "try again, nothing was lost"
  } finally { hook.w = was; }
});

it("one approved before its step counted as one that can't be undone offers Approve again, and only that gives the standing approval", async () => {
  const { approve, fingerprint, standing, withheld } = await import("@utopia/net/guard");
  const its = scope(["flows", "flows.approve"], true), shown = (id: string) => (its.state().flows as unknown as { rules: Row[] }).rules.find((r) => r.id === id);
  type(small("mine"));
  const old = { ...mails("old"), steps: [{ then: "notes/bulkDelete" }] };
  library.change("workflows", (d) => ({ flows: [...(d.flows as Row[]), old] as never }));
  approve(flows()[1] as never); // the approval an earlier version kept: none that is standing
  expect([fingerprint(flows()[1] as never) !== "", heldFlows(), withheld(flows()[1] as never), standing(flows()[1] as never)]).toEqual([true, [], true, false]);
  restart();
  expect(standing(flows()[1] as never)).toBe(false); // an update never gives it by itself
  expect(shown("old")).toMatchObject({ review: [{ id: "old" }], allowed: [] });
  its.run("flows.approve", { id: "old" });
  expect(standing(flows()[1] as never)).toBe(true);
  expect(shown("old")).toMatchObject({ review: [], allowed: [{ id: "old" }] });
});
