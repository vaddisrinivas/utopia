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
const BUDGET: Record<string, { kb: number; gzipKb: number }> = { fitness: { kb: 400, gzipKb: 56 }, food: { kb: 230, gzipKb: 34 } };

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
