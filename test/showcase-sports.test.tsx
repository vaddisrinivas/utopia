// @vitest-environment jsdom
// SC4 acceptance (ADR 0073, 0067): AR sports (hoop, mini putt, darts) is a showcase app in six families. What a person can do when it is done:
// every file is a valid app; every button on every screen works; a finished game puts the score on the leaderboard; a tap in AR scores or misses;
// the app says what each device cannot do; the physics games play (see test/sports-sim.test.ts); each app has a demo track.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { check, lint, parsePackage, surfaces } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import { registerTools } from "../packages/ai/toolhost";
import toolList from "../packages/tools/list.json";
import { compile } from "../scripts/lib/catalog";
import { fakeDevice } from "./fakeDevice";

registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => toolList as never });
afterEach(() => { cleanup(); localStorage.clear(); });

const IDS = ["ar-sports", ...["simple", "pro", "ai", "glance", "shared"].map((f) => `ar-sports-${f}`)];
const file = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
const pkg = (id: string) => parsePackage(file(id));
const keys = (rt: AppRuntime) => rt.data as never as Record<string, any>;
const make = (id: string) => { const p = pkg(id), toasts: string[] = [], rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), ask: async () => "Keep your elbow up.", native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native as never }); return { p, rt, toasts }; };
const call = (rt: AppRuntime, action: string, context: Record<string, unknown> = {}) => rt.onAction({ action: { name: action, context } } as never);

describe("six files", () => {
  it("each is a valid app, with nothing the linter calls unknown, and has a demo track", () => {
    for (const id of IDS) {
      expect(check(file(id)), id).toEqual([]);
      expect(lint(compile(file(id))).filter((w) => /unknown key|unknown category|has no "|^uses /.test(w)), id).toEqual([]);
      expect(existsSync(`apps/demos/${id}.demo.json`), `${id} demo`).toBe(true);
    }
  });
  it.each(IDS)("%s: every screen renders and every button works", async (id) => {
    const { p, rt, toasts } = make(id), view = render(<AppView runtime={rt} />);
    let pressed = 0;
    for (const s of surfaces(p)) {
      await act(async () => void (rt.stack = [s], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: s, path: "/", value: rt.data } })));
      expect(view.container.innerHTML, `${id} screen ${s} renders`).not.toContain("[unsupported");
      for (const b of [...view.container.querySelectorAll('[role="button"]')]) {
        if (!b.isConnected) continue;
        await act(async () => void fireEvent.click(b)); await act(() => new Promise((r) => setTimeout(r, 0)));
        pressed++; if (rt.current !== s) rt.stack = [s];
      }
    }
    if (id !== "ar-sports-simple") expect(pressed).toBeGreaterThan(0); // the simple app is one game: nothing to press
    expect(toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t)), `${id}: no runtime errors`).toEqual([]);
    expect(rt.errors, `${id}: no A2UI errors`).toEqual([]);
    expect(rt.failures, `${id}: no op or computed failures`).toEqual([]);
  }, 120_000);
});

describe("a match plays out", () => {
  it("a finished game adds its score to the match leaderboard, and rounds count up", async () => {
    const { rt } = make("ar-sports");
    rt.write("/ui/me", "Dee"); rt.write("/draft/name", "Test match");
    await call(rt, "host");
    expect(keys(rt).rooms).toHaveLength(2);
    await call(rt, "endHoop", { score: 9, outcome: "won" });
    await call(rt, "endDarts", { score: 85, outcome: "won" });
    expect(keys(rt).view.mytot).toBe(94);
    expect(keys(rt).view.rn).toBe(3);
    
    expect(keys(rt).view.lead.label).toBe("Dee");
    expect(rt.failures).toEqual([]);
  });
  it("an AR tap scores (the bull is 50) or misses by the seeded roll, and a name is needed", async () => {
    const { rt, toasts } = make("ar-sports");
    await call(rt, "arTap", { id: "bull" });
    expect(toasts.join()).toMatch(/name first/);
    rt.write("/ui/me", "Dee");
    for (let i = 0; i < 20; i++) await call(rt, "arTap", { id: "bull" });
    const hits = keys(rt).throws.filter((t: any) => t.sport === "ar");
    expect(hits.length).toBeGreaterThan(5); expect(hits.length).toBeLessThan(20);
    expect(new Set(hits.map((t: any) => t.pts))).toEqual(new Set([50]));
    expect(rt.failures).toEqual([]);
  });
  it("AR is checked through the AR gate, which needs the ar permission", async () => {
    const { rt, toasts } = make("ar-sports");
    await call(rt, "arCheck");
    expect(toasts.join()).toMatch(/AR is ready/);
  });
  it("the app says what each device cannot do", () => {
    const text = JSON.stringify(file("ar-sports"));
    for (const w of ["iPhone Safari", "No AR", "Watch", "Car", "Haptics need a phone"]) expect(text).toContain(w);
  });
  it("the coach answers from the player's scores", async () => {
    const { rt } = make("ar-sports-ai");
    await call(rt, "coach");
    expect(keys(rt).draft.tip).toBe("Keep your elbow up.");
  });
});
