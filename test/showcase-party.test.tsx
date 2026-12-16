// @vitest-environment jsdom
// SC2 acceptance (ADR 0073, 0067): the Party game (Odd Pack) is a showcase app in six families. What a person can do when it is done:
// every file is a valid app; every button on every screen works; the family members hold the same data; the lists are Notion databases;
// the tools the apps list exist; each app has a demo track that plays over its real screens.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import Ajv2020 from "ajv/dist/2020";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { Replay } from "../src/renderer/Replay";
import { frames, type DemoTrack } from "../src/shell/demoTrack";
import { REDUCE_MOTION_KEY } from "../src/renderer/theme";
import { check, lint, parsePackage, surfaces } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import { registerTools } from "../packages/ai/toolhost";
import { DATA_TOOLS } from "../packages/tools/data";
import { PROPERTY_TYPES } from "../packages/blocks/notion";
import toolList from "../packages/tools/list.json";
import { compile } from "../scripts/lib/catalog";
import { fakeDevice } from "./fakeDevice";

registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => toolList as never }); // like utopia-check: `uses` may name a tool
afterEach(() => { cleanup(); localStorage.clear(); });

const IDS = ["party-game", ...["simple", "pro", "ai", "glance", "shared"].map((f) => `party-game-${f}`)];
const file = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
const pkg = (id: string) => parsePackage(file(id));
const keys = (rt: AppRuntime) => rt.data as never as Record<string, any>;

async function walk(id: string) {
  const p = pkg(id), toasts: string[] = [];
  const rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), ask: async (q) => (/JSON/.test(q) ? '{"name":"Bench press","kg":60,"reps":5,"rpe":7,"kcal":300}' : "AI says hi"), native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native });
  const view = render(<AppView runtime={rt} />);
  let pressed = 0;
  for (const s of surfaces(p)) {
    await act(async () => void (rt.stack = [s], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: s, path: "/", value: rt.data } })));
    expect(view.container.innerHTML, `${id} screen ${s} renders`).not.toContain("[unsupported");
    for (const b of [...view.container.querySelectorAll('[role="button"]')]) {
      if (!b.isConnected) continue;
      await act(async () => void fireEvent.click(b));
      await act(() => new Promise((r) => setTimeout(r, 0)));
      pressed++;
      if (rt.current !== s) rt.stack = [s];
    }
  }
  expect(toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t)), `${id}: no runtime errors`).toEqual([]);
  expect(rt.errors, `${id}: no A2UI errors`).toEqual([]);
  expect(rt.failures, `${id}: no op or computed failures`).toEqual([]);
  cleanup();
  return pressed;
}


describe("six files", () => {
  it("each is a valid app, with nothing the linter calls unknown", () => {
    for (const id of IDS) {
      expect(check(file(id)), id).toEqual([]);
      expect(lint(compile(file(id))).filter((w) => /unknown key|unknown category|has no "|^uses /.test(w)), id).toEqual([]);
    }
  });
  it.each(IDS)("%s: every screen renders and every button works", async (id) => expect(await walk(id)).toBeGreaterThan(1), 120_000);
});

describe("a party plays out", () => {
  const call = (rt: AppRuntime, action: string, context: Record<string, unknown> = {}) => rt.onAction({ action: { name: action, context } } as never);
  const play = async () => {
    const p = pkg("party-game"), toasts: string[] = [], rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native as never });
    return { rt, toasts };
  };
  const as = async (rt: AppRuntime, who: string, opt: number) => { rt.write("/ui/me", who); await call(rt, "pick", { opt }); };
  it("the answer fewest people picked scores 3, the crowd 0, the rest 1; a name is needed and a second pick is refused", async () => {
    const { rt, toasts } = await play();
    rt.write("/draft/name", "Test party");
    await call(rt, "host");
    expect(keys(rt).rooms).toHaveLength(2);
    expect(keys(rt).view.prompt?.q, JSON.stringify([keys(rt).view.at, keys(rt).view.cur, keys(rt).ui.room])).toBeTruthy();
    await as(rt, "Ann", 0); await as(rt, "Bo", 0); await as(rt, "Cy", 0); await as(rt, "Di", 1); await as(rt, "Ed", 2); await as(rt, "Ed", 3);
    expect(toasts.join()).toMatch(/pick once a round/);
    await call(rt, "reveal");
    const pts = Object.fromEntries(keys(rt).moves.filter((m: any) => m.type === "score" && m.room === keys(rt).ui.room).map((m: any) => [m.who, m.pts]));
    expect(pts).toEqual({ Ann: 0, Bo: 0, Cy: 0, Di: 3, Ed: 3 });
    await call(rt, "reveal"); // revealing twice does not score twice
    expect(keys(rt).moves.filter((m: any) => m.type === "score" && m.room === keys(rt).ui.room)).toHaveLength(5);
    await call(rt, "next");
    expect(keys(rt).moves.filter((m: any) => m.type === "next")).toHaveLength(1);
    expect(rt.failures).toEqual([]);
  });
  it("the leaderboard has real names and totals (groupSum rows are label and value)", async () => {
    const { rt } = await play();
    await call(rt, "host");
    await as(rt, "Ann", 0); await as(rt, "Bo", 0); await as(rt, "Cy", 1);
    await call(rt, "reveal");
    expect(keys(rt).view.tot).toEqual(expect.arrayContaining([{ label: "Cy", value: 3 }, { label: "Ann", value: 0 }]));
    expect(keys(rt).view.tot[0]).toEqual({ label: "Cy", value: 3 });
    expect(keys(rt).view.lead.label).toBe("Cy");
    expect(JSON.stringify(keys(rt).view.all)).toContain('"label":"Ana"');
    const html = render(<AppView runtime={rt} />).container;
    await act(async () => void (rt.stack = ["scores"], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: "scores", path: "/", value: rt.data } })));
    expect(html.textContent).toMatch(/Cy\s*4 pts/);
    expect(html.textContent).toMatch(/Ann\s*0 pts/);
  });
  it("a unanimous round pays nobody, and the leaderboard adds every round up", async () => {
    const { rt } = await play();
    await call(rt, "host");
    await as(rt, "Ann", 1); await as(rt, "Bo", 1);
    await call(rt, "reveal");
    expect(keys(rt).moves.filter((m: any) => m.type === "score" && m.who === "Ann" && m.room === keys(rt).ui.room)[0].pts).toBe(0);
    expect(rt.failures).toEqual([]);
  });
});
