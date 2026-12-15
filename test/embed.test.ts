// The embed tool and the model runner (ADR 0039): meaning when the tool is there, words when it isn't; phones say "not yet".
import { describe, expect, it, vi } from "vitest";

const VEC: Record<string, number[]> = { reimbursements: [1, 0], "Expenses. claims and receipts": [0.9, 0.1], "Recipes. cook": [0, 1] };
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, Platform: { OS: "web" } }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn() } }));
let tool = true;
const run = vi.fn(async (op: string, form: Record<string, unknown>) => {
  if (op === "embed") return { ok: true, files: [], text: JSON.stringify((JSON.parse(String(form.texts)) as string[]).map((t) => VEC[t] ?? [0, 0.1])) };
  return { ok: true, files: [], text: op === "run" ? JSON.stringify({ out: 1 }) : "" };
});
vi.doMock("../packages/ai/toolload", () => ({ loadFamily: async () => { if (!tool) throw new Error("offline"); return { ids: [], run }; } }));
vi.doMock("../packages/device/device", () => ({ library: { data: () => ({}), all: () => [], get: () => undefined } }));
const { closest, embed } = await import("../packages/ai/embed");
const { modelRunner, phone, web, NOT_YET } = await import("../packages/ai/modelrunner");

describe("embed", () => {
  it("ranks by meaning, unit vectors, each text fetched once", async () => {
    const hits = await closest("reimbursements", ["Recipes. cook", "Expenses. claims and receipts"]);
    expect(hits.map((h) => h.i)).toEqual([1, 0]);
    expect(hits[0].score).toBeGreaterThan(0.9);
    const n = run.mock.calls.length;
    await embed(["reimbursements", "Recipes. cook"]);
    expect(run.mock.calls.length).toBe(n); // kept
  });
  it("is a capability any app may list; rank falls back to words without the tool", async () => {
    await import("../src/shell/sys/embed");
    const { describe: d, scope } = await import("../src/shell/capabilities");
    expect(d().ops.filter((o) => o.name.startsWith("embed.")).map((o) => [o.name, o.privileged])).toEqual([["embed.rank", false], ["embed.text", false]]);
    const sc = scope(["embed.rank"], false), items = ["Recipes. cook", "Expenses. claims and receipts"];
    expect(await sc.run("embed.rank", { query: "reimbursements", items })).toMatchObject({ by: "meaning" });
    tool = false;
    expect(await sc.run("embed.rank", { query: "cook recipes", items })).toEqual({ by: "words", hits: [{ i: 0, score: 1 }] });
  });
});

describe("model runner", () => {
  it("phones say models aren't there yet; no document means not the web one", async () => {
    expect(modelRunner()).toBe(phone);
    await expect(phone.load("m")).rejects.toThrow(NOT_YET);
    await expect(phone.run("m", 1)).rejects.toThrow(NOT_YET);
  });
  it("web: load, run, unload go to the models tool with the backend", async () => {
    tool = true;
    expect(["webgpu", "wasm"]).toContain(web.backend);
    await web.load("m");
    expect(await web.run("m", { x: 1 })).toEqual({ out: 1 });
    await web.unload("m");
    expect(run.mock.calls.map((c) => c[0]).slice(-3)).toEqual(["load", "run", "unload"]);
    expect(run.mock.calls.at(-1)![1]).toMatchObject({ model: "m", backend: web.backend });
  });
});
