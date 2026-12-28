// The tool test harness: each tool passes its own tests, and its app validates and really runs through the Utopia runtime.
import { describe, expect, it } from "vitest";
import { check, parsePackage } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import { toolApp } from "../packages/tools/app";
import { withWebp } from "../packages/tools/image-webp";
import { isBytes, type Out, type Tool } from "../packages/tools/kit";
import { runTool, show, type FileIO } from "../packages/tools/run";

const mem = new Map<string, Uint8Array>();
const io: FileIO = { read: async (u) => mem.get(u) ?? new Uint8Array(), write: async (f) => (mem.set(`mem:${f.name}`, f.data), `mem:${f.name}`) };
const same = (got: Out, want: Out) => (isBytes(want) ? isBytes(got) && Buffer.from(got.data).equals(Buffer.from(want.data)) : JSON.stringify(got) === JSON.stringify(want) || (typeof want === "string" && typeof got === "string" && got.trim() === want.trim()));

export function testTools(list: Iterable<Tool>) {
const ids = new Set<string>();
for (const t of list)
  describe(t.id, () => {
    it("has a unique id, a name, inputs and at least one test", () => {
      expect(ids.has(t.id)).toBe(false);
      ids.add(t.id);
      expect(t.name && t.tests.length).toBeTruthy();
    });
    t.tests.forEach(([input, check], n) =>
      it(`test ${n + 1}`, async () => {
        const args = await input, got = await withWebp(() => t.run(structuredClone(args))), want = typeof check === "function" ? check : await check;
        if (typeof want === "function") expect(await want(got), `got ${JSON.stringify(got)?.slice(0, 300)}`).toBe(true);
        else expect(same(got, want), `got ${JSON.stringify(got)?.slice(0, 300)}`).toBe(true);
      }),
    );
    it("its app validates and runs", async () => {
      const app = toolApp(t); // the runtime's internal spec-1 shape, built in memory: the internal v1 flag below (public parsing refuses spec 1)
      expect(check(app, false, true)).toEqual([]);
      const input = await t.tests[0][0];
      const comps = (app.messages[0] as unknown as { createSurface: { components: { id: string; value?: { "@path": string } }[] } }).createSurface.components;
      const typed: Record<string, Record<string, unknown>> = { in: {} }; // what the form would hold, each value where the app's own field keeps it (a password isn't with the rest)
      for (const [n, f] of t.in.entries()) {
        const v = input[f.name], [, root, name] = f.kind === "file" || f.kind === "files" ? ["", "in", f.name] : comps.find((c) => c.id === `f${n}`)!.value!["@path"].split("/"); // files are picked (a uri), choices are [choice]
        const form = (typed[root] ??= {});
        if (isBytes(v)) (mem.set(`mem:in-${f.name}`, v.data), (form[name] = { uri: `mem:in-${f.name}`, name: v.name }));
        else if (Array.isArray(v) && v.every(isBytes)) form[name] = v.map((b, i) => (mem.set(`mem:in-${f.name}-${i}`, b.data), { uri: `mem:in-${f.name}-${i}`, name: b.name }));
        else if (v !== undefined) form[name] = f.kind === "choice" ? [v] : v;
      }
      const rt = new AppRuntime(parsePackage(app, false, true), typed as never, { native: async (k, a) => (k === "tool" ? runTool(t, (a as { input: Record<string, unknown> }).input, io) : undefined) });
      await rt.onAction({ version: "1.0", action: { name: "run", surfaceId: "home", sourceComponentId: "go", timestamp: "", context: {} } } as never);
      expect(rt.failures).toEqual([]);
      const out = rt.data.out as { text: string };
      const want = typeof t.tests[0][1] === "function" ? t.tests[0][1] : await t.tests[0][1];
      if (typeof want !== "function") expect(out.text).toBe((await show(want, io)).text);
      else expect(out.text.length).toBeGreaterThan(0);
    });
  });
}
