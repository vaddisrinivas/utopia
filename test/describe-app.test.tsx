// @vitest-environment jsdom
// L42: one sentence -> short-form YAML -> expand -> check() clean -> demo track -> open. The model is a fixture reply (no network).
// Five sample descriptions each pass check(), the golden walk's invariants (screens, actions, data round trip, expressions) and every button.
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@utopia/device/device", async (orig) => {
  const real = await orig<typeof import("@utopia/device/device")>(), { fakeDevice } = await import("./fakeDevice");
  return { ...real, native: (kind: string, args: unknown, app = "") => { const p = real.library.get(app); return fakeDevice(p?.utopia.permissions, p?.utopia.hosts, {}, p?.utopia.connectors).native(kind, args); } };
});
import { check } from "@utopia/runtime/package";
import { build, describeApp, open } from "@utopia/ai/describe";
import { frames } from "../src/shell/demoTrack";
import type { AI } from "@utopia/ai/ai";
import { hook } from "@utopia/util/say";
import { SAMPLES } from "./fixtures/describe-replies";
import { walk } from "./walkApp";

const model = (...replies: string[]): AI & { asked: string[][] } => { const asked: string[][] = []; let i = 0; return { name: "fixture", asked, reply: async (m) => (asked.push(m.map((x) => x.content)), replies[Math.min(i++, replies.length - 1)]) }; };
const invariants = (text: string): string[] => [
  /^open errors=/m.test(text) && "errors opening the app", / (failed|errors)=/.test(text) && "an action failed or raised",
  !/^reload same; reopen same$/m.test(text) && "data not the same after save and reload", !/^without \/.*: filled$/m.test(text) && "a missing key is not filled in",
  !/^## screen /m.test(text) && "no screens", !/^## expressions ×/m.test(text) && "the walk did not finish",
].filter(Boolean) as string[];

describe("five descriptions become apps", () => {
  for (const s of SAMPLES) it(`"${s.say}": check() clean, golden walk clean, demo track plays, opens`, async () => {
    localStorage.clear();
    const d = await describeApp(model(s.reply), s.say);
    expect(check(d.app)).toEqual([]);
    const { loadTypes } = await import("@utopia/runtime/typefns"); await loadTypes(d.pkg);
    const { golden } = await import("./golden/harness"), { pinned } = await import("./golden/pin"), unpin = pinned();
    try { const t = await golden(d.pkg, (id) => (id === d.pkg.utopia.id ? d.pkg : undefined), { screens: 0, nodes: 0, actions: 0, headless: 0, expressions: 0 }); expect(invariants(t), t.split("\n").filter((l) => /errors=|failed|^open/.test(l)).join("\n")).toEqual([]); } finally { unpin(); }
    expect(await walk(d.pkg)).toBeGreaterThan(5);
    expect(d.track.steps.length).toBeGreaterThan(4);
    expect(frames({ ...d.track, version: 1 } as never, false).length).toBe(d.track.steps.length);
    const { library } = await import("@utopia/device/device");
    expect(open(d, (p) => library.install(p))).toBe(`/app/${d.pkg.utopia.id}`);
    expect(library.get(d.pkg.utopia.id)?.name).toBe(d.pkg.name);
  }, 120_000);
});

describe("money with no currency named", () => {
  const reply = "name: Class fees\nlists:\n  fees:\n    fields: {name: text, amount: money}\n    seed: [{name: Asha, amount: 1234567}]\nstats: [{label: All, sum: fees.amount}]\n";
  const shown = async (text: string) => {
    const d = build(text);
    if (Array.isArray(d)) throw new Error(d.join("; "));
    const { loadTypes } = await import("@utopia/runtime/typefns"); await loadTypes(d.pkg);
    const { AppRuntime } = await import("@utopia/runtime/runtime");
    return JSON.stringify([d.app, AppRuntime.values(d.pkg, undefined, () => ({}))]);
  };
  afterEach(() => { hook.locale = was; });
  const was = hook.locale;
  it.each([["en-US", "$1,234,567.00", "Amount ($)", "₹"], ["en-GB", "£1,234,567.00", "Amount (£)", "₹"], ["hi-IN", "₹12,34,567.00", "Amount (₹)", "$"]])("%s: the app is made and shown in the person's own money", async (tag, sum, label, not) => {
    hook.locale = () => tag;
    const all = await shown(reply);
    expect(all).toContain(sum); expect(all).toContain(label); expect(all).not.toContain(`Amount (${not})`);
  });
  it("one the person names stays", async () => {
    hook.locale = () => "en-US";
    expect(await shown(reply.replace("amount: money", "amount: money:EUR"))).toContain("€1,234,567.00");
  });
});

describe("a reply that does not work goes back with the exact fix", () => {
  it("a wrong type is repaired on the second reply", async () => {
    const ai = model(SAMPLES[0].reply.replace("amount: money", "amount: numbr"), SAMPLES[0].reply);
    const d = await describeApp(ai, SAMPLES[0].say);
    expect(d.pkg.name).toBe("Class fees");
    expect(ai.asked).toHaveLength(2);
    expect(ai.asked[1].at(-1)).toMatch(/unknown type "numbr"; use text/);
  });
  it("prose, bad YAML and a missing lists block are each reported, and three failures throw", async () => {
    expect(build("Sure! Here is an app.")).toEqual(expect.arrayContaining([expect.any(String)]));
    expect(build("name: X\nlists:\n  a:\n   fields: [x\n")).toEqual([expect.stringMatching(/YAML/)]);
    await expect(describeApp(model("name: Nothing"), "x")).rejects.toThrow(/Could not build a valid app/);
  });
});
