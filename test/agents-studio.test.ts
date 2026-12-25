// @no-shell
// WR5: Agents Studio add-agent and run history, driven through the real runtime.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compile } from "../scripts/lib/catalog";
import { AppRuntime } from "@utopia/runtime/runtime";

const file = JSON.parse(readFileSync("apps/agents-studio.utopia.json", "utf8"));
describe("agents studio", () => {
  it("add-agent saves name, goal, tools; Run adds a history row and a call", async () => {
    const asked: Record<string, unknown>[] = [], ledgerRows = [{ agent: "Mail triage", at: 1, ok: true, text: "ran mail.read" }];
    const native = async (n: string, a: Record<string, unknown>) => { if (n === "agent") { asked.push(a); return a.do === "history" ? ledgerRows : { ok: true, text: "ran mail.read" }; } return undefined; };
    const rt = new AppRuntime(compile(file), undefined, { toast: () => {}, native: native as never });
    const act = (name: string, context = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
    type D = { agents: { id: string; name: string; goal: string; grants: string; calls: number }[]; runs: { agent: string; ok: boolean }[] };
    const d = () => rt.data as D;
    rt.run([{ set: "/draft/name", to: "Mail triage" }, { set: "/draft/goal", to: "Sort inbox" }, { set: "/draft/grants", to: "mail.read" }] as never, {});
    await act("save");
    const a = d().agents[0];
    expect([a.name, a.goal, a.grants]).toEqual(["Mail triage", "Sort inbox", "mail.read"]);
    await act("run", { id: a.id, name: a.name, calls: a.calls, grants: a.grants, on: true, every: "Daily" });
    expect(rt.failures).toEqual([]);
    expect(asked).toEqual([expect.objectContaining({ do: "run", agent: expect.objectContaining({ name: "Mail triage", grants: "mail.read" }) }), { do: "history" }]);
    expect(d().runs).toEqual(ledgerRows);
  });
});
