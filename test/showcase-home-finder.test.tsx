// @vitest-environment jsdom
// SC3: the Home object finder showcase app. A valid app; every screen renders and every button works; pins, voice, tags and geolock do what the screens say.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { check, lint, parsePackage, surfaces } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import { validateScene } from "../packages/scene";
import { fakeDevice } from "./fakeDevice";

import "./sandbox";
afterEach(() => { cleanup(); localStorage.clear(); });
const load = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
const json = load("home-finder"), FAMILY = ["ai", "shared"].map((f) => `home-finder-${f}`);
type G = { ar: { id: string }[]; map: { id: string }[]; dir: { text: string }; geo: { inside: boolean; meters: number }; scene: never };
const make = (native: Record<string, unknown> = {}, toasts: string[] = []) => {
  const p = parsePackage(json), dev = fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors);
  return new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), native: (async (k: string, a: unknown) => (k in native ? native[k] : dev.native(k, a))) as never });
};
const d = (rt: AppRuntime) => rt.data as never as { things: { id: string; name: string; room: string; x: number; z: number }[]; sel: string; g: G; geo: Record<string, unknown>; you: Record<string, number> };
const call = (rt: AppRuntime, name: string, context: Record<string, unknown> = {}) => act(async () => void (await rt.onAction({ action: { name, context } } as never)));

describe("Home finder", () => {
  it("is a valid app, and its seeded scene is a valid scene document", () => {
    expect(check(json)).toEqual([]);
    expect(lint(parsePackage(json)).filter((w) => /unknown key|unknown category/.test(w))).toEqual([]);
    expect(validateScene(d(make()).g.scene)).toEqual({ ok: true, errors: [] });
  });
  it.each(["home-finder", ...FAMILY])("%s: valid, every screen renders and every button works", async (id) => {
    expect(check(load(id)), id).toEqual([]);
    const p = parsePackage(load(id)), toasts: string[] = [], rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), ask: async () => "Keys", native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native as never });
    const view = render(<AppView runtime={rt} />);
    let pressed = 0;
    for (const s of surfaces(p)) {
      await act(async () => void (rt.stack = [s], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: s, path: "/", value: rt.data } })));
      expect(view.container.innerHTML, `screen ${s}`).not.toContain("[unsupported");
      for (const b of [...view.container.querySelectorAll('[role="button"]')]) {
        if (!b.isConnected) continue;
        await act(async () => void fireEvent.click(b));
        await act(() => new Promise((r) => setTimeout(r, 0)));
        pressed++;
        if (rt.current !== s) rt.stack = [s];
      }
    }
    expect(pressed).toBeGreaterThan(3);
    expect(rt.errors, "no A2UI errors").toEqual([]);
    expect(JSON.stringify(rt.failures), "no op failures").toBe("[]");
  }, 120_000);
  it("the AI member finds an item by a sentence, and asks the AI when the words do not match", async () => {
    const p = parsePackage(load("home-finder-ai")), asked: string[] = [], rt = new AppRuntime(p, undefined, { toast: () => undefined, ask: async (q) => (asked.push(q), "Wallet"), native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native as never });
    rt.write("/ui/said", "where are my headphones");
    await call(rt, "ask_find");
    expect(d(rt).sel).toBe("h1");
    expect(asked).toEqual([]);
    rt.write("/ui/said", "the thing I pay with");
    await call(rt, "ask_find");
    expect(asked.length).toBe(1);
    expect(d(rt).sel).toBe("w1");
    expect(rt.failures).toEqual([]);
  });
  it("a pin is added to the list, the AR scene, the floor map and the persistent scene; removing it takes them all out", async () => {
    const rt = make();
    await call(rt, "new");
    rt.write("/draft/name", "Scissors"); rt.write("/draft/x", 1.5); rt.write("/draft/z", -2);
    await call(rt, "save");
    const id = d(rt).sel, g = () => d(rt).g;
    expect(d(rt).things.some((t) => t.name === "Scissors")).toBe(true);
    for (const ids of [g().ar, g().map]) expect(ids.map((n) => n.id)).toEqual(expect.arrayContaining([id, `${id}-l`]));
    expect((g().scene as { entities: { id: string }[] }).entities.map((e) => e.id)).toContain(id);
    expect((g().scene as { persist: { key: string } }).persist.key).toBe("home-finder.pins");
    await call(rt, "remove");
    expect(d(rt).things.some((t) => t.name === "Scissors")).toBe(false);
    expect(g().ar.map((n) => n.id)).not.toContain(id);
    expect(rt.failures).toEqual([]);
  });
  it("finding an item gives the arrow and the way to it; the voice 'where are my keys' finds the keys and says where", async () => {
    const said: unknown[] = [], rt = make({ dictate: "where are my keys", speak: (a: unknown) => void said.push(a) });
    await call(rt, "pick", { id: "p1" });
    expect(JSON.stringify(rt.failures)).toBe("[]");
    expect(d(rt).g.ar.map((n) => n.id)).toEqual(expect.arrayContaining(["find-arrow", "find-beam"]));
    expect(d(rt).g.dir.text).toMatch(/Passport: Study, [\d.]+ m away/);
    expect(d(rt).g.dir.text).toContain("last seen 2026-12-10");
    await call(rt, "voice");
    expect(d(rt).sel).toBe("k1");
    expect(d(rt).g.dir.text).toMatch(/^Keys: Kitchen/);
    expect(rt.failures).toEqual([]);
  });
  it("an item can be marked lost and found, and 'it is here now' moves its pin to you", async () => {
    const rt = make();
    await call(rt, "pick", { id: "k1" });
    await call(rt, "mark_lost");
    expect((d(rt).things.find((t) => t.id === "k1") as never as { lost: boolean }).lost).toBe(true);
    await call(rt, "mark_found");
    expect((d(rt).things.find((t) => t.id === "k1") as never as { lost: boolean }).lost).toBe(false);
    await call(rt, "here", { room: "Study", x: 2.8, z: -2 });
    await call(rt, "moved_here");
    const k = d(rt).things.find((t) => t.id === "k1")!;
    expect([k.room, k.x, k.z]).toEqual(["Study", 2.8, -2]);
    expect(d(rt).g.dir.text).toMatch(/^Keys: Study, 0 m away/);
    expect(rt.failures).toEqual([]);
  });
  it("a tag follows the item: scanning its QR, reading its NFC tag or a photo's text moves the pin to where you are", async () => {
    const rt = make({ scan: "utopia-find:p1", nfc: { id: "04", text: "utopia-find:w1" }, pickImage: "file:///label.jpg", ocr: "Headphones case" });
    await call(rt, "here", { room: "Garage", x: -3.3, z: 2.3 });
    await call(rt, "scan");
    expect(d(rt).things.find((t) => t.id === "p1")).toMatchObject({ room: "Garage", x: -3.3, z: 2.3 });
    await call(rt, "nfc");
    expect(d(rt).things.find((t) => t.id === "w1")).toMatchObject({ room: "Garage" });
    await call(rt, "photo");
    expect(d(rt).things.find((t) => t.id === "h1")).toMatchObject({ room: "Garage" });
    expect(rt.failures).toEqual([]);
  });
  it("geolock hides the items when away from home and shows them at home", async () => {
    const rt = make({ location: { lat: 51.51, lng: -0.1246 } });
    await call(rt, "geo_here");
    expect(d(rt).g.geo.inside).toBe(false);
    expect((rt.data as never as { view: { shown: unknown[]; away: boolean } }).view).toMatchObject({ shown: [], away: true });
    await call(rt, "geo_home");
    expect(d(rt).g.geo.inside).toBe(true);
    expect((rt.data as never as { view: { shown: unknown[] } }).view.shown.length).toBe(6);
  });
});
