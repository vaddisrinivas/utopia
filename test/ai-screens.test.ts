// @vitest-environment jsdom
// AI1b · the screens over AI1's data: the inbox rows (who, what, which app), approve and reject, the agents list with budget, a show_screen answer drawn in chat,
// and a scheduled agent on the relay that stops at its budget and parks a risky step.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASIC_CATALOG_ID, type ScreenFile } from "@utopia/a2ui";
import { screenApp, genScreen } from "@utopia/ai/genui";
import { inbox } from "@utopia/ai/inbox";
import { audit } from "@utopia/runtime/safety";
import { library } from "@utopia/device/device";
import { agents, workspaces } from "@utopia/runtime/perms";

vi.mock("@utopia/core/ui", () => ({ toast: vi.fn() }));
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => true }));
const { agentRows, waitingRows, newToken } = await import("../src/shell/sys/agents");
const { registered } = await import("../src/shell/capabilities");

let id = "";
beforeEach(() => {
  localStorage.clear();
  workspaces.set({ id: "team", owner: "me", groups: {}, people: {}, devices: {}, name: "Team" });
  id = agents.add("team", { name: "Weekly", grants: ["notes.*"], budget: { callsPerDay: 3 } }).id;
});

describe("approval inbox rows", () => {
  it("say who, what and with which data; reject drops the row", () => {
    inbox.hold(`agent:${id}`, "notes.send_digest", { to: "mum" });
    expect(library.inbox()).toEqual([]); // the held steps are not notes: they have a list of their own
    expect(waitingRows()).toMatchObject([{ title: expect.stringContaining("Weekly wants to send digest"), data: [{ text: expect.stringContaining("mum") }] }]);
    expect(inbox.reject(waitingRows()[0].id)).toBe(true);
    expect(waitingRows()).toEqual([]);
  });
  it("approve runs the step once and clears it", async () => {
    const h = inbox.hold(`agent:${id}`, "notes.share", {}), ran: string[] = [];
    const done = await inbox.approve(h.id, async (x) => (ran.push(x.cap), { ok: true, text: "ok" }));
    expect(done?.status).toBe("done");
    expect(ran).toEqual(["notes.share"]);
    expect(waitingRows()).toEqual([]);
    const slow = inbox.hold(`agent:${id}`, "notes.pay", {}), step = async () => { ran.push("pay"); await new Promise((r) => setTimeout(r, 5)); return { ok: true, text: "ok" }; };
    await Promise.all([inbox.approve(slow.id, step), inbox.approve(slow.id, step)]); // tapped twice while it runs
    expect(ran).toEqual(["notes.share", "pay"]);
  });
});

describe("agents in Settings", () => {
  it("lists grants, budget used and left, and recent activity", () => {
    audit({ who: `job:agent:${id}`, cap: "notes.add", ok: true }); audit({ who: `agent:${id}`, cap: "money.read", ok: false, why: "not granted" });
    const [r] = agentRows("team");
    expect(r).toMatchObject({ name: "Weekly", grants: [{ grant: "notes.*" }], budget: expect.stringMatching(/1 of 3 calls today, 2 left/), live: [{ id }], paused: [] });
    expect(r.activity.map((a) => a.line)).toEqual([expect.stringContaining("money.read"), expect.stringContaining("notes.add")]);
  });
  it("pause stops the agent's token; remove deletes it; the ops exist", () => {
    agents.set("team", id, { paused: true });
    expect(agentRows("team")[0]).toMatchObject({ paused: [{ id }], live: [] });
    expect(agents.byToken("nope")).toBeNull();
    agents.remove("team", id);
    expect(agentRows("team")).toEqual([]);
    expect(registered()).toEqual(expect.arrayContaining(["agents.add", "agents.grant", "agents.revoke", "agents.pause", "agents.remove", "agents.approve", "agents.reject"]));
    expect(newToken()).toEqual([]);
  });
});

describe("show_screen in chat", () => {
  const screen: ScreenFile = { name: "Budget", description: "", messages: [{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components: [{ id: "root", component: "Column", children: ["t"] }, { id: "t", component: "Text", text: "Left: 120" }] } }] };
  it("a validated screen becomes an app the renderer draws; an invalid one never gets there", () => {
    const r = genScreen(screen, ["*"]);
    expect(r.ok).toBe(true);
    const app = JSON.parse(screenApp((r as { ok: true; screen: ScreenFile }).screen));
    expect(app).toMatchObject({ name: "Budget", utopia: { capabilities: [] } });
    expect(app.messages[0].createSurface.catalogId).toBe("https://utopia.dev/catalog/v1");
    expect(genScreen({ ...screen, messages: [] }, ["*"]).ok).toBe(false);
  });
  it("the renderer's own runtime takes it: the surface is there and nothing is refused", async () => {
    const { AppRuntime } = await import("@utopia/runtime/runtime");
    const rt = new AppRuntime(JSON.parse(screenApp(screen)), undefined, { save: () => undefined, toast: () => undefined });
    expect(rt.errors).toEqual([]);
    expect(rt.processor.getSurface(rt.current)?.components.t).toMatchObject({ text: "Left: 120" });
  });
});

describe("relay job agent", () => {
  it("runs within its grants, stops at its budget, parks a risky step; a paused agent does nothing", async () => {
    process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-agent-"));
    // @ts-expect-error tsx-only script path
    const { runJobs } = await import("../scripts/relay.mts");
    const store = new Map<string, string>(), ran: string[] = [];
    const deps = { store: { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => void store.set(k, v) }, exec: async () => ({ ok: false, text: "unused" }) };
    const exec = async (cap: string) => (ran.push(cap), { ok: true, text: "ok" });
    const job = (steps: { capability: string }[], agent = {}) => ({ id: "nightly", app: "x", trigger: { kind: "time" as const, everyMs: 60_000 }, server: true, steps, agent: { name: "Nightly", grants: ["web.*"], callsPerDay: 2, ...agent } });
    const at = (n: number) => ({ kind: "time" as const, now: n * 60_000 });
    // a granted step runs; an ungranted one is refused and the run stops there
    expect((await runJobs([job([{ capability: "web.get" }, { capability: "mail.read" }])], at(1), deps, exec)).nightly.ok).toBe(false);
    expect(ran).toEqual(["web.get"]);
    // a risky step waits in the inbox and does not run
    expect((await runJobs([job([{ capability: "web.post" }])], at(2), deps, exec)).nightly.ok).toBe(true);
    expect(ran).toEqual(["web.get"]);
    expect(inbox.waiting()).toMatchObject([{ cap: "web.post", who: "job:agent:agent-nightly" }]);
    // the budget (2 a day) is spent by the second granted call; the third firing stops
    expect((await runJobs([job([{ capability: "web.get" }])], at(3), deps, exec)).nightly.ok).toBe(true);
    const over = await runJobs([job([{ capability: "web.get" }])], at(4), deps, exec);
    expect(over.nightly).toMatchObject({ ok: false, text: expect.stringMatching(/limit for today/) });
    expect(ran).toEqual(["web.get", "web.get"]);
    // paused (set in the job file): nothing runs at all
    expect((await runJobs([job([{ capability: "web.get" }], { paused: true, callsPerDay: 50 })], at(5), deps, exec)).nightly).toMatchObject({ ok: false, text: expect.stringMatching(/paused/) });
    expect(ran).toHaveLength(2);
  });
});
