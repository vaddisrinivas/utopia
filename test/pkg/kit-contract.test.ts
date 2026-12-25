// @utopia/kit contract: the extension-component metadata reader and the component/layout registry.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { KIT_DIR, kitMetas } from "@utopia/kit/pure";
import { components, defineComponent, defineLayout, layoutFor, layouts, renderers } from "@utopia/kit/registry";

const tmp = mkdtempSync(join(tmpdir(), "kit-contract-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("kit/pure", () => {
  it("reads the shipped component metadata (may be none), sorted, names matching files", () => {
    const metas = kitMetas();
    expect(KIT_DIR).toMatch(/packages\/kit\/components$/);
    expect(Array.isArray(metas)).toBe(true);
    expect(metas.map((m) => m.name)).toEqual(metas.map((m) => m.name).sort());
    for (const m of metas) expect(m.props.type).toBe("object");
  });
  it("is empty for a missing folder and throws for a mismatched file", () => {
    expect(kitMetas(join(tmp, "none"))).toEqual([]);
    writeFileSync(join(tmp, "Foo.component.json"), JSON.stringify({ name: "Bar", doc: "x", props: { type: "object", properties: {} } }));
    expect(() => kitMetas(tmp)).toThrow(/Foo\.component\.json/);
  });
});

describe("kit/registry", () => {
  it("exposes the registries as an object and an array", () => {
    expect(typeof components).toBe("object");
    expect(Array.isArray(layouts)).toBe(true);
  });
  it("defineComponent registers and renderers() maps name to render", () => {
    const render = () => null;
    defineComponent({ name: "ContractProbe", doc: "d", props: { type: "object", properties: {} }, render });
    expect(renderers().ContractProbe).toBe(render);
    delete components.ContractProbe;
  });
  it("defineLayout registers; layoutFor finds it by kind and match", () => {
    const l = defineLayout({ name: "ContractRow", kind: "Row", match: (n) => (n as { probe?: boolean }).probe === true, render: () => null });
    const node = { probe: true, def: () => undefined }; // the other layouts ask a node for its definition too
    expect(layoutFor("Row", node, [])).toBe(l);
    expect(layoutFor("Column", node, [])).toBeUndefined();
    layouts.splice(layouts.indexOf(l), 1);
  });
});
