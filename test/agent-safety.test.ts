// @no-shell
// ADR 0065 agent safety: acceptance. A person can (1) let a job read but not change things unattended, (2) allow one change by listing it,
// (3) cap the assistant's day and month, (4) see every step in the audit trail, (5) take its changes back.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { execute, useStorage, clear } from "@utopia/runtime/capabilities";
import { auditLog, undoLast } from "@utopia/runtime/safety";
import { writeConfig } from "@utopia/runtime/appsettingsConfig";
import { addSpend } from "@utopia/runtime/spend";

const adapter = { get: async () => ({ id: "1" }), put: async () => undefined, query: async () => ({ items: [] }), aggregate: async () => 0 } as never;
beforeEach(() => { const m = new Map<string, string>(); (globalThis as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; clear(); useStorage(() => adapter, () => true); });
const job = { kind: "job" as const, id: "notes" }, ai = { kind: "ai" as const, id: "assistant" };
const write = { app: "notes", collection: "n", value: { a: 1 } };

describe("agent safety", () => {
  it("an unattended job may read but not write", async () => {
    expect(await execute("data.read", { app: "notes", collection: "n", id: "1" }, job)).toMatchObject({ ok: true });
    expect(await execute("data.write", write, job)).toMatchObject({ ok: false, code: "denied", text: expect.stringMatching(/unattended/) });
  });
  it("a listed capability may run unattended; a risky one never", async () => {
    writeConfig("agent.unattended", ["data.write", "notes.delete"]);
    expect(await execute("data.write", write, job)).toMatchObject({ ok: true });
    expect(await execute("notes.delete", {}, job)).toMatchObject({ ok: false, code: "denied" });
  });
  it("stops at the daily call limit and the monthly cost limit", async () => {
    writeConfig("agent.callsPerDay", 2);
    await execute("data.write", write, ai); await execute("data.write", write, ai);
    expect(await execute("data.write", write, ai)).toMatchObject({ ok: false, text: expect.stringMatching(/today's limit/) });
    writeConfig("agent.callsPerDay", 500); writeConfig("agent.monthlyCost", 1); addSpend({ input: 1, output: 1, cost: 1.5 });
    expect(await execute("data.write", write, ai)).toMatchObject({ ok: false, text: expect.stringMatching(/spending limit/) });
  });
  it("records every step, allowed or refused", async () => {
    await execute("data.write", write, ai); await execute("data.write", write, job);
    expect(auditLog().map((e) => [e.who, e.cap, e.ok])).toEqual([["job:notes", "data.write", false], ["ai:assistant", "data.write", true]]);
  });
  it("undo restores the newest kept versions once", async () => {
    const { audit } = await import("@utopia/runtime/safety");
    audit({ who: "ai:assistant", cap: "a.x", ok: true, undo: { app: "a", at: 5 } });
    const restore = vi.fn();
    expect(undoLast(restore)).toBe(1); expect(restore).toHaveBeenCalledWith("a", 5);
    expect(undoLast(restore)).toBe(0);
  });
});
