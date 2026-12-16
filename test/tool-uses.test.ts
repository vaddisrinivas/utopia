// ADR 0065 / L23: `utopia.uses` lists tools; the checker knows the ids; `tool.call` runs only listed tools; apps fetch just their families and free them when gone.
import { beforeEach, describe, expect, it, vi } from "vitest";
import list from "../packages/tools/list.json";
import { registerTools } from "../packages/ai/toolhost";
import { execute, handle } from "../packages/runtime/capabilities";
import type { UtopiaPackage } from "../packages/runtime/package";
import { checkV1 as check } from "./support/v1";

const fams: Record<string, string> = { "pdf.merge": "pdf", "pdf.split": "pdf", "text.uppercase": "text" }, got = new Set<string>(), dropped: string[] = [];
vi.mock("../packages/ai/toolload", () => ({ familyOf: (id: string) => fams[id], checkFamily: async (f: string) => void got.add(f), dropFamily: async (f: string) => void dropped.push(f) }));

const app = (id: string, uses?: string[]) => ({ name: id, description: "x", utopia: { v: 1, id, icon: "🧰", color: "#336699", permissions: [], uses }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.app/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Text", text: "hi" }] } }] }) as unknown as UtopiaPackage;
const problems = (uses: string[]) => check(app("a", uses)).filter((p) => p.includes("uses"));

beforeEach(() => { registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => list }); got.clear(); dropped.length = 0; vi.stubGlobal("localStorage", (() => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; })()); });

describe("uses: tools", () => {
  it("the checker accepts real tool ids and another app's data, and fails unknown tools", () => {
    expect(problems(["pdf.merge", "food/meals"])).toEqual([]);
    expect(problems(["pdf.mrege"])).toEqual([expect.stringContaining('no tool "pdf.mrege"')]);
  });
  it("tool.call goes through execute: arguments checked, then the handler", async () => {
    handle("tool.call", async ({ tool }) => ({ ok: true, value: tool }));
    expect(await execute("tool.call", { tool: "pdf.merge", input: {} }, { kind: "app", id: "a" })).toEqual({ ok: true, value: "pdf.merge" });
    expect(await execute("tool.call", { tool: "PDF", input: {} }, { kind: "app", id: "a" })).toMatchObject({ ok: false, code: "invalid" });
  });
  it("an app runs only the tools it lists", async () => {
    const { mayCall } = await import("../packages/tools/uses");
    expect(mayCall("a", "pdf.merge", app("a", ["pdf.merge"]))).toBeNull();
    expect(mayCall("a", "pdf.split", app("a", ["pdf.merge"]))).toMatch(/didn't say it uses pdf.split/);
    expect(mayCall("a", "pdf.merge", app("a"))).toMatch(/uses/);
  });
  it("installing fetches only the families an app lists; removing it frees them", async () => {
    const { syncTools } = await import("../packages/tools/uses");
    expect((await syncTools([app("a", ["pdf.merge", "pdf.split", "food/meals"])])).held).toEqual(["pdf"]);
    expect([...got]).toEqual(["pdf"]); // not text, not the rest
    expect(await syncTools([app("b", ["text.uppercase"])])).toEqual({ held: ["text"], freed: ["pdf"] });
    expect(dropped).toEqual(["pdf"]);
    expect((await syncTools([])).freed).toEqual(["text"]);
  });
});
