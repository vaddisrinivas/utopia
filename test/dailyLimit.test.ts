// @no-shell
// The agent's daily limit counts every call of the last day, not just those still in the 200-line audit trail.
import { beforeEach, describe, expect, it } from "vitest";
import { agentGate, audit, auditLog, usedToday } from "@utopia/runtime/safety";
import { writeConfig } from "@utopia/runtime/appsettingsConfig";

beforeEach(() => { const m = new Map<string, string>(); (globalThis as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; });
const T = Date.UTC(2026, 11, 21, 12), DAY = 86_400_000;
const calls = (n: number, who = "ai:assistant", own?: { callsPerDay?: number }) => Array.from({ length: n }, (_, i) => agentGate("notes.add", who, false, T + i, own));

describe("daily agent limit", () => {
  it("stops at the default 500, and at one set above 200", () => {
    expect(calls(501).filter(Boolean)).toEqual([expect.stringMatching(/today's limit/)]);
  });
  it("an agent's own limit above 200 holds too, and refusals don't win it more calls", () => {
    writeConfig("agent.callsPerDay", 1000);
    expect(calls(550, "agent:a", { callsPerDay: 250 }).filter((x) => !x)).toHaveLength(250);
    expect(usedToday((w) => w === "agent:a", T + 600)).toBe(250);
    expect(agentGate("notes.add", "agent:a", false, T + DAY + 120_000, { callsPerDay: 250 })).toBeNull(); // a day later it is free again
  });
  it("a change that keeps an undo point counts once and is one line of the trail", () => {
    writeConfig("agent.callsPerDay", 2);
    for (let i = 0; i < 2; i++) { expect(agentGate("notes.add", "ai:assistant", false, T + i)).toBeNull(); audit({ who: "ai:assistant", cap: "notes.add", ok: true, undo: { app: "notes", at: i } }, T + i); }
    expect(auditLog().map((e) => e.undo?.at)).toEqual([1, 0]);
    expect(usedToday(() => true, T + 5)).toBe(2);
  });
  it("calls already in the trail before the counter still count", () => {
    localStorage.setItem("utopia:agentlog", JSON.stringify([{ at: T, who: "ai:assistant", cap: "a.x", ok: true }, { at: T, who: "ai:assistant", cap: "a.x", ok: false }]));
    writeConfig("agent.callsPerDay", 1);
    expect(agentGate("notes.add", "ai:assistant", false, T + 1)).toMatch(/today's limit/);
  });
});
