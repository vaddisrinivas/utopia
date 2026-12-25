// @no-shell
// ADR 0065, ADR 0048: spec 3 opens by running v3to2 then the spec 2 checks; v3to2 is the exact inverse of v2to3; nothing is silently lost.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { v2to3, v3to2 } from "@utopia/spec/src/deprecated";
import { parsePackage } from "@utopia/runtime/package";
import { appFiles } from "../scripts/lib/catalog";

const root = join(__dirname, "..");
const files = [...appFiles().map((f) => join(root, f)), ...readdirSync(join(root, "templates/workspace")).filter((f) => f.endsWith(".utopia.json")).map((f) => join(root, "templates/workspace", f))];
const filt = (f: string, v: unknown) => ({ script: `return args.rows.filter((r) => r.${f} === args.value);`, args: { rows: { "@path": "/all" }, value: v }, into: "/out" });
const withOps = (ops: unknown[]): any => ({ name: "t", description: "x", spec: "2", utopia: { v: 1, id: "t", permissions: [], actions: { go: ops } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://a2ui.org/specification/v0_9/basic_catalog.json", components: [{ id: "root", component: "Text", text: "x" }] } }] }); // eslint-disable-line @typescript-eslint/no-explicit-any

describe("v3to2", () => {
  it("round trips every app: v2 -> v2to3 -> v3to2 deep-equals", () => {
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) {
      const a = JSON.parse(readFileSync(f, "utf8"));
      if (String(a.spec) !== "2") continue;
      const b = v3to2(v2to3(a)) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      expect(b.app, f).toEqual(a);
    }
  });
  it("undoes the data tool call, nested, and drops uses with a note", () => {
    const a = withOps([filt("kind", "a"), { if: true, then: [filt("n", 2)] }]);
    const t = v2to3(a) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(t.utopia.uses).toEqual(["data.filter"]);
    const b = v3to2(t) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(b.app).toEqual(a);
    expect(b.notes.join()).toContain("uses");
  });
  it("opens a spec 3 app through parsePackage and it equals the spec 2 app after upgrade", () => {
    for (const f of files.filter((x) => /\/(habits|book-notes)\.utopia\.json$/.test(x))) {
      const a = JSON.parse(readFileSync(f, "utf8"));
      const p3 = parsePackage(v2to3(a)), p2 = parsePackage(a);
      expect(p3, f).toEqual(p2);
    }
  });
  it("refuses what spec 2 cannot say, naming it", () => {
    const r = (x: unknown) => (v3to2(x as never) as { refuse: string }).refuse;
    expect(r({ ...withOps([]), spec: "3", logic: { m: {} } })).toMatch(/"logic"/);
    expect(r({ ...withOps([{ native: "tool", args: { id: "data.sort", input: {} }, into: "/o" }]), spec: "3" })).toMatch(/data\.sort/);
    expect(r({ ...withOps([{ native: "tool", args: { id: "data.filter", input: { rows: [], rule: {} } }, into: "/o" }]), spec: "3" })).toMatch(/cannot/);
    expect(() => parsePackage({ ...withOps([]), spec: "3", modules: { a: {} } })).toThrow(/"modules"/);
  });
});
