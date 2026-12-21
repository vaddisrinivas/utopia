// @vitest-environment jsdom
// Lane S1 (ADR 0076): all shell UI is JSON, and every device boots a frozen, hash-checked bootstrap JSON. What a person can do: see no UI code in the shell, boot any device class, press every
// button of its start screen, and still boot when a bootstrap file was edited (falling back to the phone's, and saying so).
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import ts from "typescript";
// @ts-expect-error tsx-only script path
import { CORE, isCore } from "../scripts/core-guard.mts";
import { afterEach, describe, expect, it, vi } from "vitest";

const go = vi.fn();
vi.doMock("expo-router", () => ({ router: { push: go, replace: go, canDismiss: () => false } }));
const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { check, parsePackage } = await import("@utopia/runtime/package");
const { DEVICES, boot, deviceOf, hashOf } = await import("@utopia/device/bootstrap");
const manifest = JSON.parse(readFileSync("bootstrap/manifest.json", "utf8"));
const files = Object.fromEntries(DEVICES.map((d) => [d, JSON.parse(readFileSync(`bootstrap/${d}.utopia.json`, "utf8"))]));
afterEach(cleanup);

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(`${d}/${f}`).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]));

describe("no shell file draws UI", () => {
  it("src/shell has no .tsx and no JSX in any file", () => {
    const all = walk("src/shell").filter((f) => /\.tsx?$/.test(f) && !/\.gen\./.test(f));
    expect(all.filter((f) => f.endsWith(".tsx"))).toEqual([]);
    const jsx: string[] = [];
    for (const f of all) {
      const src = readFileSync(f, "utf8"), sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS); // a .ts file can't hold JSX: `<T>x` is a cast there
      (function v(n: ts.Node) { if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) jsx.push(f); ts.forEachChild(n, v); })(sf);
      if (/\bcreateElement\(/.test(src.replace(/document\.createElement/g, ""))) jsx.push(f);
    }
    expect([...new Set(jsx)]).toEqual([]);
  });
});

describe.each(DEVICES)("bootstrap %s", (device) => {
  const app = files[device];
  it("is a valid system app file and matches the manifest", () => {
    expect(check(app, true)).toEqual([]);
    expect(hashOf(app)).toBe(manifest.files[device].sha256);
    expect(app.utopia.id).toBe(`sys-bootstrap-${device}`);
  });
  it("opens, and every button on it does what it says", async () => {
    const apps = [{ id: "notes", name: "Notes", icon: "note", glyph: "", color: "", url: "" }], folder = { id: "f1", name: "Work", apps };
    const sys = { os: "ios", t: {}, apps, folders: [folder], workspaces: { name: "Personal", list: [{ id: "personal", name: "Personal", on: true }, { id: "fam", name: "Family", on: false }] } }; // ADR 0062: the workspace switcher
    const rt = new AppRuntime(parsePackage(app, true), undefined, { sys: () => sys as never, native: async (kind, args) => void go(kind, args) });
    const view = render(<AppView runtime={rt} />);
    await act(async () => void rt.relink());
    const buttons = [...view.container.querySelectorAll('[role="button"]')];
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) { go.mockClear(); await act(async () => void fireEvent.click(b)); expect(go, b.getAttribute("aria-label") ?? b.textContent ?? "").toHaveBeenCalled(); }
    expect(rt.errors).toEqual([]);
    expect(rt.failures).toEqual([]);
  });
});

describe("booting", () => {
  it("picks the device class from the platform, then the window", () => {
    const w = { medium: 600, expanded: 840 };
    expect(deviceOf({ width: 390, ...w })).toBe("phone");
    expect(deviceOf({ width: 900, ...w })).toBe("tablet");
    expect(deviceOf({ width: 1200, desktop: true, ...w })).toBe("desktop");
    expect(deviceOf({ width: 1200, tv: true, ...w })).toBe("tv");
    expect(deviceOf({ width: 390, car: true, ...w })).toBe("car");
    expect(deviceOf({ width: 200, watch: true, ...w })).toBe("watch");
  });
  it("boots the device's own bootstrap when it matches", () => {
    const told: string[] = [];
    expect(boot("tv", files, manifest, (m) => told.push(m))?.device).toBe("tv");
    expect(told.filter((m) => !/no release key pinned yet/.test(m))).toEqual([]); // SIGN1: until the owner pins the release key, the one thing said is that the manifest is unsigned
  });
  it("a tampered bootstrap falls back to the phone's and reports", () => {
    const told: string[] = [], bad = { ...files, tv: { ...files.tv, name: "Evil" } };
    expect(boot("tv", bad, manifest, (m) => told.push(m))?.device).toBe("phone");
    expect(told.join()).toMatch(/bootstrap tv: hash does not match/);
  });
  it("a missing file or a tampered phone boots nothing from it, and says so", () => {
    const told: string[] = [];
    expect(boot("car", { ...files, car: undefined }, manifest, (m) => told.push(m))?.device).toBe("phone");
    expect(boot("phone", { ...files, phone: { ...files.phone, spec: "3" } }, manifest, (m) => told.push(m))).toBeNull();
    expect(told.join()).toMatch(/car: file missing[\s\S]*phone: hash does not match/);
  });
  it("a manifest of another version is refused", () => expect(boot("phone", files, { ...manifest, version: 2 }, () => undefined)).toBeNull());
  it("the navigation layout phone, tablet and desktop boot is the one the navbar app declares", () => {
    const nav = JSON.parse(readFileSync("apps/system/nav.utopia.json", "utf8")).utopia.data.layout;
    for (const d of ["phone", "tablet", "desktop"] as const) expect(files[d].utopia.data.layout).toEqual(nav);
  });
});

describe("bootstrap/ is frozen", () => {
  it("core-guard holds it", () => {
    expect(CORE).toContain("bootstrap/");
    expect(isCore("bootstrap/phone.utopia.json")).toBe(true);
  });
});
