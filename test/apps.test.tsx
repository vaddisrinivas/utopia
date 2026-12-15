// @vitest-environment jsdom
// The admission gate for every app in apps/: static check, then render every screen and press every button.
import { catalogV2, compile } from "../scripts/lib/catalog";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { check, lint, parsePackage, surfaces } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import { fakeDevice } from "./fakeDevice";
import { readdirSync, readFileSync } from "node:fs";
import { schemaUrl } from "../src/brand";

afterEach(cleanup);
const v2 = new Map(catalogV2().map((p) => [p.utopia.id, p])), catalog = new Map([...v2].map(([id, p]) => [id, compile(p)])); // full files and presets, expanded; the files as written, and as the runtime holds them
const files = [...catalog.keys()].map((id) => `${id}.utopia.json`);
const byId = (app: string) => catalog.get(app); // a consumer's provider, among the catalog
const only = process.env.APPS?.split(",");
/** lint() warnings don't fail the gate; it prints how many of each kind, with one example. */
const warned: Record<string, string[]> = {};
afterAll(() => {
  const kinds = Object.entries(warned).sort((a, b) => b[1].length - a[1].length);
  if (kinds.length) console.log(`lint: ${kinds.flatMap((k) => k[1]).length} warnings\n${kinds.map(([k, w]) => `  ${w.length} × ${k} (e.g. ${w[0]})`).join("\n")}`);
});

export async function smoke(pkg: ReturnType<typeof parsePackage>) {
  const toasts: string[] = [];
  const rt = new AppRuntime(pkg, undefined, { toast: (m) => toasts.push(m), ask: async (p) => (/JSON/.test(p) ? '["AI says hi"]' : "AI says hi"), native: fakeDevice(pkg.utopia.permissions, pkg.utopia.hosts, {}, pkg.utopia.connectors).native });
  const view = render(<AppView runtime={rt} />);
  let pressed = 0;
  for (const id of surfaces(pkg)) {
    await act(async () => void (rt.stack = [id], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: rt.data } })));
    const html = view.container.innerHTML;
    expect(html, `screen ${id} renders`).not.toContain("[unsupported");
    expect(view.container.textContent?.length, `screen ${id} has content`).toBeGreaterThan(0);
    const buttons = [...view.container.querySelectorAll('[role="button"]')].slice(0, 40);
    for (const b of buttons) {
      if (!b.isConnected) continue;
      await act(async () => void fireEvent.click(b));
      await act(() => new Promise((r) => setTimeout(r, 0)));
      pressed++;
      if (rt.current !== id) rt.stack = [id];
    }
  }
  const bad = toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t));
  expect(bad, "no runtime errors while pressing buttons").toEqual([]);
  expect(rt.errors, "no A2UI errors").toEqual([]);
  expect(rt.failures, "no op/computed failures").toEqual([]);
  return pressed;
}

describe.each(files.filter((f) => !only || only.some((o: string) => f.startsWith(o))))("%s", (file) => {
  const pkg = catalog.get(file.replace(/\.utopia\.json$/, ""))!;
  it("passes the format check", () => {
    expect(check(v2.get(pkg.utopia.id))).toEqual([]);
    const warnings = lint(pkg, byId);
    expect(warnings.filter((w) => /unknown key|unknown category|has no "|^uses /.test(w)), "no unknown keys or categories in the catalog").toEqual([]);
    expect(pkg.utopia.category, "every catalog app has a category").toBeDefined();
    for (const w of warnings) (warned[w.includes(": ") ? w.slice(w.indexOf(": ") + 2) : w.replace(/ at \S+$/, "")] ??= []).push(`${file}: ${w}`);
  });
  it("renders every screen and survives every button", async () => expect(await smoke(parsePackage(v2.get(pkg.utopia.id)))).toBeGreaterThan(0), 60_000); // a flagship has a dozen screens: each press re-renders it in jsdom
});

describe("$schema", () => {
  it("every app file names its spec major's schema at the one address (an editor completes from it; check() ignores it)", () => {
    const bad = ["apps", "apps/system"].flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".utopia.json")).map((f) => [`${d}/${f}`, JSON.parse(readFileSync(`${d}/${f}`, "utf8"))]))
      .filter(([, app]) => app.$schema !== schemaUrl(app.spec) || Object.keys(app)[0] !== "$schema").map(([f]) => f);
    expect(bad).toEqual([]);
    expect(check({ ...(v2.get("notes") as object), $schema: "https://example.com/x.json" })).toEqual(check(v2.get("notes")));
  });
});
