// @vitest-environment jsdom
// AI1 · background agents: a scheduled agent runs within its grants and budget, risky steps wait in the inbox, approval runs them once, undo works.
import { beforeEach, describe, expect, it } from "vitest";
import { agents, workspaces } from "@utopia/runtime/perms";
import { approveBg, runBg, type BgAgent } from "@utopia/ai/bgAgent";
import { inbox } from "@utopia/ai/inbox";
import { auditLog, undoLast } from "@utopia/runtime/safety";
import type { Deps } from "@utopia/runtime/jobs";
import { setLibrary } from "@utopia/util/libraryPort";

const store = new Map<string, string>(), ran: string[] = [], kept: string[] = [];
const base = (): Deps => ({ store: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) }, exec: async (cap) => (ran.push(cap), { ok: true, text: "ok" }) });
const keep = (app: string) => (kept.push(app), { app, at: kept.length });
let a: BgAgent;

beforeEach(() => {
  localStorage.clear(); store.clear(); ran.length = 0; kept.length = 0;
  workspaces.set({ id: "home", owner: "me", groups: {}, people: {}, devices: {} });
  const { id } = agents.add("home", { name: "Weekly", grants: ["notes.add", "notes.send", "money.*"], budget: { callsPerDay: 2 } });
  a = { ws: "home", agent: id, id: "weekly", trigger: { kind: "time", everyMs: 60_000 }, steps: [{ capability: "notes.add" }, { capability: "notes.send" }, { capability: "mail.read" }] };
});

describe("background agents", () => {
  it("runs the granted step, holds the risky one for a tap, refuses what isn't granted; each firing runs once", async () => {
    const o = await runBg(a, { kind: "time", now: 120_000 }, base(), { keep }, 120_000);
    expect(o.fired).toBe(true);
    expect(ran).toEqual(["notes.add"]);
    expect(inbox.waiting()).toMatchObject([{ cap: "notes.send" }]);
    expect((await runBg(a, { kind: "time", now: 121_000 }, base(), { keep }, 121_000)).fired).toBe(false); // same slot
    expect(agents.activity(a.agent).some((e) => e.cap === "mail.read" && !e.ok)).toBe(true);
  });
  it("approving runs the held step once; undo takes the change back", async () => {
    await runBg(a, { kind: "time", now: 60_000 }, base(), { keep }, 60_000);
    const done = await approveBg(inbox.waiting()[0].id, base(), { keep });
    expect(done?.status).toBe("done");
    expect(ran).toEqual(["notes.add", "notes.send"]);
    expect(inbox.waiting()).toEqual([]);
    const restored: string[] = [];
    expect(undoLast((app) => restored.push(app), 2)).toBe(2);
    expect(restored).toEqual(["notes", "notes"]);
  });
  it("one firing takes one place in History, the next firing another", async () => {
    const b: BgAgent = { ...a, steps: [{ capability: "money.add" }, { capability: "money.add" }] };
    setLibrary({ data: () => ({ ran: ran.length }) } as never);
    await runBg(b, { kind: "time", now: 60_000 }, base(), { keep }, 60_000);
    expect(ran).toHaveLength(2);
    expect(kept).toEqual(["money"]);
    localStorage.removeItem("utopia:agentcount"); localStorage.removeItem("utopia:agentlog");
    await runBg(b, { kind: "time", now: 120_000 }, base(), { keep }, 120_000);
    expect(kept).toEqual(["money", "money"]);
  });
  it("stops at its own daily budget", async () => {
    const b: BgAgent = { ...a, steps: [{ capability: "money.add" }, { capability: "money.add" }, { capability: "money.add" }] };
    await runBg(b, { kind: "time", now: 60_000 }, base(), { keep }, 60_000);
    expect(ran).toEqual(["money.add", "money.add"]);
    expect(auditLog().length).toBeGreaterThan(0);
  });
});
