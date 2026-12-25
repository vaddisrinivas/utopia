// @vitest-environment jsdom
// SC6 acceptance (ADR 0078 levels 3-4): Automations is a showcase app in six families. What a person can do when it is done:
// every file is a valid app; every button on every screen works; the family members hold the same data; the lists are Notion databases;
// the tools the apps list exist; each app has a demo track that plays over its real screens.
import { cleanup } from "@testing-library/react";
import Ajv2020 from "ajv/dist/2020";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { frames, type DemoTrack } from "../src/shell/demoTrack";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { registerTools } from "@utopia/runtime/toolhost";
import toolList from "@utopia/tools/list.json";
import { runScript } from "@utopia/runtime/wasm/script";
import { fakeDevice } from "./fakeDevice";
import { pressAll } from "./walkApp";

registerTools({ apps: () => [], group: () => undefined, run: () => null, script: runScript, info: () => toolList as never }); // like utopia-check: `uses` may name a tool
afterEach(() => { cleanup(); localStorage.clear(); });

const IDS = ["automations", ...["pro", "ai", "shared"].map((f) => `automations-${f}`)];
const file = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
const demo = (id: string) => JSON.parse(readFileSync(`apps/demos/${id}.demo.json`, "utf8")) as DemoTrack;
const pkg = (id: string) => parsePackage(file(id));
const WHENS = ["time", "time_pattern", "place", "battery", "network", "added", "changed", "removed", "connector", "webhook", "template"];
const make = (id = "automations") => { const p = pkg(id), toasts: string[] = [], rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), ask: async () => "Tell me about rain", native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native }); return { rt, toasts }; };
const data = (rt: AppRuntime) => rt.data as never as { rules: { id: string; name: string; enabled: boolean; runs: number }[]; history: { kind: string; rule: string }[]; ui: Record<string, unknown> };
const act1 = (rt: AppRuntime, name: string, context: Record<string, unknown> = {}) => rt.onAction({ action: { name, context } } as never);

function walk(id: string) {
  const { rt, toasts } = make(id), p = pkg(id);
  return pressAll(p, rt, toasts, { label: `${id}:`, expected: /no sandbox/ }); // the script step needs the quickjs sandbox, not built in unit tests
}

describe("Automations, what a person can do", () => {
  it("1. every screen's buttons work", async () => {
    expect(await walk("automations")).toBeGreaterThan(8);
  }, 120_000);
  it.each(IDS.slice(1))("%s renders and its buttons work", async (id) => expect(await walk(id)).toBeGreaterThan(1), 120_000);
  it("family members are real variants: the same rule fields, their own screens and actions", () => {
    const shape = (id: string) => JSON.stringify([file(id).messages.map((m: never) => (m as { createSurface: { surfaceId: string; components: unknown[] } }).createSurface.components.length), Object.keys(file(id).utopia.actions)]);
    const seen = new Set(IDS.map(shape));
    expect(seen.size).toBe(IDS.length);
    const fields = (id: string) => Object.keys(file(id).utopia.data.schema.properties.rules.items.properties);
    for (const id of IDS) expect(fields(id), id).toEqual(fields("automations"));
  });
  it("2. there is a rule for every kind of trigger, each saying what it may touch in plain words", () => {
    const rules = file("automations").messages[0].createSurface.dataModel.rules as { when: string; perms: string; detail: string }[];
    expect(rules.map((r) => r.when).sort()).toEqual([...WHENS].sort());
    for (const r of rules) { expect(r.perms.length, r.when).toBeGreaterThan(8); expect(r.detail.length).toBeGreaterThan(8); }
  });
  it("3. a dry run changes nothing and says so; Run now counts and logs a reminder, and nothing claims to be undone (APPS1-14)", async () => {
    const { rt } = make(), r = { ...data(rt).rules[0] }, before = JSON.stringify(data(rt).rules);
    await act1(rt, "dry_run", { name: r.name, then: "Notify", perms: "Sends a notification" });
    expect(JSON.stringify(data(rt).rules)).toBe(before);
    expect(String(data(rt).ui.plan)).toMatch(/Nothing has changed/);
    expect(data(rt).history[0].kind).toBe("dry run");
    await act1(rt, "run_now", { id: r.id, name: r.name, then: "Notify", runs: r.runs });
    expect(data(rt).rules[0].runs).toBe(r.runs + 1);
    expect(data(rt).history[0]).toMatchObject({ kind: "ran", rule: r.name, result: "Reminded you: Notify" });
    for (const id of IDS) expect(JSON.stringify(file(id)).replace(/"undone":(false|\{[^}]*\})/g, ""), id).not.toMatch(/undo|put back|Done: /i);
    const tile = file("automations").messages[0].createSurface.components.find((c: { id: string }) => c.id === "s_ran").value, ran = () => (rt as unknown as { eval(v: unknown, e: object): unknown }).eval(tile, {});
    expect(ran()).toBe(1);
    rt.write("/history", data(rt).history.map((h) => ({ ...h, at: "2026-01-02" })));
    expect(ran()).toBe(0); // yesterday's runs are not today's
    expect(rt.failures.filter((f) => !/no sandbox/.test(String(f)))).toEqual([]);
  });
  it("4. a new rule waits off until the person turns it on; an unnamed one is refused", async () => {
    const { rt, toasts } = make(), n = data(rt).rules.length;
    await act1(rt, "new_rule"); await act1(rt, "save_rule");
    expect(toasts.at(-1)).toMatch(/Name the rule/); expect(data(rt).rules.length).toBe(n);
    rt.write("/ui/draft/name", "Gym time"); await act1(rt, "save_rule");
    expect(data(rt).rules[0]).toMatchObject({ name: "Gym time", enabled: false });
    await act1(rt, "switch_rule", { id: data(rt).rules[0].id, name: "Gym time", perms: "x", enabled: false });
    expect(data(rt).rules[0].enabled).toBe(true);
  });
  it("flagship: What will it touch? answers for a rule with an ordinary name", async () => {
    const { rt, toasts } = make();
    rt.write("/ui/draft/name", "Gym time"); rt.write("/ui/draft/then", "notify me"); await act1(rt, "words");
    expect(String(data(rt).ui.said)).toContain("send you a notification");
    expect(toasts).toEqual([]);
  });
  it("flagship: Duplicate copies a rule off with its condition; Clear history empties the log; New rule has Only if", async () => {
    const { rt } = make(), r = data(rt).rules[2] as never as Record<string, unknown>;
    await act1(rt, "duplicate_rule", { name: r.name, when: r.when, detail: r.detail, cond: "after 6pm", then: r.then, perms: r.perms });
    expect(data(rt).rules[0]).toMatchObject({ name: `${r.name} (copy)`, enabled: false, runs: 0, cond: "after 6pm" });
    await act1(rt, "clear_history");
    expect(data(rt).history).toEqual([]);
    expect(JSON.stringify(file("automations").messages[2])).toContain("/ui/draft/cond");
    expect(Object.keys(file("automations-pro").utopia.actions)).toEqual(expect.arrayContaining(["duplicate_rule", "clear_history"]));
  });
  it("5. it uses triggers, a schedule, events, a connector, keys and notifications, and it has a demo", () => {
    const u = file("automations").utopia;
    expect(Object.keys(u.triggers)).toEqual(expect.arrayContaining(["schedule", "events"]));
    expect(u.permissions.connectors.length).toBeGreaterThan(0); expect(Object.keys(u.keys).length).toBeGreaterThan(1);
    for (const id of IDS) expect(frames(demo(id), true).length, id).toBeGreaterThan(1);
  });
});
