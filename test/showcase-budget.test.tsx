// @vitest-environment jsdom
// FS lane (ADR 0071, 0078): Fitness and Food open fast on a 2 GB phone over slow data. Same first-screen budget as test/india.test.tsx; the file budgets are a ratchet
// (lower them as the apps shrink; the goal is 150 KB a file, which needs the lifting, HIIT, running and yoga families split into linked apps).
import { cleanup, render } from "@testing-library/react";
import { readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { parsePackage } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import { loadTypes } from "../packages/runtime/typefns";
import { fakeDevice } from "./fakeDevice";

afterEach(cleanup);
beforeAll(async () => void (await loadTypes()));

type J = Record<string, any>;
const BUDGET: Record<string, { kb: number; gzipKb: number }> = { fitness: { kb: 400, gzipKb: 56 }, food: { kb: 230, gzipKb: 34 }, "tip-and-split": { kb: 8, gzipKb: 2 } };

describe("showcase apps: opens fast on a 2 GB phone over slow data", () => {
  for (const [id, b] of Object.entries(BUDGET)) {
    const path = `apps/${id}.utopia.json`;
    it(`${id}: file within ${b.kb} KB (${b.gzipKb} KB gzipped, what slow data carries)`, () => {
      expect(statSync(path).size / 1024, `${id} file`).toBeLessThanOrEqual(b.kb);
      expect(gzipSync(readFileSync(path)).length / 1024, `${id} gzip`).toBeLessThanOrEqual(b.gzipKb);
    });
    it(`${id}: the first screen is light: at most 90 components, drawn in under 1.5 s with at most 600 elements`, () => {
      const pkg = parsePackage(JSON.parse(readFileSync(path, "utf8")) as J), home = (pkg.messages as J[])[0].createSurface;
      expect(home.surfaceId).toBe("home");
      expect(home.components.length, `${id} components`).toBeLessThanOrEqual(90);
      const rt = new AppRuntime(pkg, undefined, { toast: () => undefined, native: fakeDevice(pkg.utopia.permissions).native }), t0 = performance.now(), v = render(<AppView runtime={rt} />), ms = performance.now() - t0;
      expect(ms, `${id} first render`).toBeLessThan(1500);
      expect(v.container.querySelectorAll("*").length, `${id} elements`).toBeLessThanOrEqual(600);
      v.unmount();
    });
    it(`${id}: every screen stays under 140 components (tabs are screens, so none is drawn until opened)`, () => {
      const pkg = parsePackage(JSON.parse(readFileSync(path, "utf8")) as J);
      const big = (pkg.messages as J[]).filter((m) => m.createSurface.components.length > 140).map((m) => `${m.createSurface.surfaceId}:${m.createSurface.components.length}`);
      expect(big).toEqual([]);
    });
  }
});

// K21 (ADR 0074): Tip & Split splits by item, tips on top, says who pays whom, and shares the diners live.
describe("tip-and-split: shared bill and settle-up", () => {
  const load = () => {
    const pkg = parsePackage(JSON.parse(readFileSync("apps/tip-and-split.utopia.json", "utf8")) as J);
    const rt = new AppRuntime(pkg, undefined, { toast: () => undefined, native: fakeDevice(pkg.utopia.permissions).native });
    return { pkg, rt, press: (name: string, context: J = {}) => rt.onAction({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } } as never) };
  };
  it("shares the diners and declares their schema", () => {
    const raw = JSON.parse(readFileSync("apps/tip-and-split.utopia.json", "utf8")) as J;
    expect(raw.utopia.data.shares).toContain("diners");
    expect(JSON.stringify(raw.utopia.data.schema)).toContain("settled");
  });
  it("tip lands on the items: 84 of items at 18% is 99.12; two still owe 49.56", () => {
    const { rt } = load();
    render(<AppView runtime={rt} />);
    expect(rt.read("/billTotal")).toBe(99.12);
    expect(rt.read("/openTotal")).toBe(49.56);
  });
  it("adding a person grows the bill; marking one paid shrinks what is owed; an empty name is refused", async () => {
    const { rt, press } = load();
    render(<AppView runtime={rt} />);
    await press("addDiner");
    expect((rt.read("/diners") as J[]).length).toBe(3);
    rt.write("/draft/name", "Dev"); rt.write("/draft/amount", 10);
    await press("addDiner");
    expect((rt.read("/diners") as J[]).length).toBe(4);
    expect(rt.read("/billTotal")).toBe(110.92);
    await press("settle", { id: "d2" });
    expect(rt.read("/openTotal")).toBeCloseTo(11.8 + 18.88, 2);
  });
});
