// Every way through generate(): which path answers, what it asks the model, what it reports and throws.
import { beforeEach, describe, expect, it, vi } from "vitest";

const paths = vi.hoisted(() => ({ patch: null as any, built: null as any, intent: null as any, spec: null as any, near: null as any, log: [] as unknown[] }));
const give = (v: unknown) => { if (v instanceof Error) throw v; return v; };
vi.mock("@utopia/ai/specedit", async (o) => ({ ...(await o<object>()), patchSpec: async (_a: unknown, _s: unknown, d: string) => (paths.log.push(["patch", d]), give(paths.patch)), build: () => paths.built }));
vi.mock("@utopia/ai/intentgen", () => ({ generateFromIntent: async (_a: unknown, d: string, o: unknown) => (paths.log.push(["intent", d, o]), give(paths.intent)) }));
vi.mock("@utopia/ai/intentbase", () => ({ nearest: (_d: string, c: unknown[]) => paths.near ?? c[0], appToIntent: (a: { name: string }) => "intent of " + a.name }));
vi.mock("@utopia/ai/specfirst", async (o) => ({ ...(await o<object>()), specFirst: async (_a: unknown, d: string, _b: unknown, opts: { n?: number }) => (paths.log.push(["specFirst", d, opts.n]), give(await paths.spec)) }));

const { generate } = await import("@utopia/ai/ai");
await import("@utopia/device/device");
const { toolApps } = await import("@utopia/tools/app");

const valid = toolApps().find((a) => a.utopia.id === "tool-wc")!;
const V = JSON.stringify(valid);
const warned = { ...valid, utopia: { ...valid.utopia, actions: { ...valid.utopia.actions, unused: [{ toast: "hi" }] } } };
const about = { ...valid, utopia: { ...valid.utopia, about: { purpose: "count" } } };
const filled = JSON.stringify({ name: "Run Log", icon: "r", color: "#22aa66", category: "Fitness", desc: "Log runs.", item: "run", items: "runs", kind: "log", tip: "Log.", fields: [{ key: "km", label: "Distance", type: "number", options: [], unit: "km" }], seed: [["5"]] });

beforeEach(() => Object.assign(paths, { patch: null, built: null, intent: null, spec: { none: true }, near: null, log: [] }));

/** Runs generate with a scripted model and writes down everything that happened. */
async function trace(replies: string[], o: Record<string, any> = {}, base?: unknown, description = "count words", small = false) {
  const asked: unknown[] = [], statuses: string[] = [], seen: unknown[] = [], fixes: string[] = [];
  const ai = { name: "s", small, reply: async (m: { content: string }[]) => (asked.push([m.length, m.at(-1)!.content.slice(0, 80)]), replies.shift() ?? "") };
  let result: string;
  try {
    const pkg = await generate(ai, description, base as never, (s) => statuses.push(s), { ...o, fixes, onSpec: (s) => seen.push(s) });
    result = `${pkg.name} | about ${JSON.stringify(pkg.utopia.about)} | actions ${Object.keys(pkg.utopia.actions ?? {}).join()}`;
  } catch (e) { result = `${(e as Error).constructor.name}: ${(e as Error).message.slice(0, 200)}`; }
  return { result, asked, statuses, seen, fixes, log: paths.log };
}

describe("generate", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 23, 12) })); // the prompts name today, and the snapshots were taken on this day
  it("on a small model", async () => {
    expect(await trace([filled], {}, undefined, "track runs", true)).toMatchSnapshot("new");
    expect(await trace([], {}, valid, "x", true)).toMatchSnapshot("change");
  });
  it("patches the spec of a spec-backed app", async () => {
    Object.assign(paths, { patch: { s: 1 }, built: { pkg: valid, fixes: ["mended"] } });
    expect(await trace([], { spec: {} }, valid)).toMatchSnapshot("patched");
    paths.patch = new Error("bad patch");
    expect(await trace([V], { spec: {} }, valid)).toMatchSnapshot("patch failed");
    paths.patch = new Error("quota exceeded");
    expect(await trace([], { spec: {} }, valid)).toMatchSnapshot("out of money");
    expect(await trace([V], { spec: {}, specFirst: false }, valid)).toMatchSnapshot("spec path off");
  });
  it("tries the intent path first when asked", async () => {
    paths.intent = valid;
    expect(await trace([], { intent: true, catalog: [valid] })).toMatchSnapshot("made");
    expect(await trace([], { intent: true })).toMatchSnapshot("no catalog");
    paths.intent = new Error("cannot");
    expect(await trace([V], { intent: true, specFirst: false })).toMatchSnapshot("falls through");
    paths.intent = new Error("unauthorized");
    expect(await trace([], { intent: true })).toMatchSnapshot("out of money");
  });
  it("fills a family spec for a new plain app", async () => {
    paths.spec = { pkg: valid, fixes: ["f"], spec: { a: 1 } };
    expect(await trace([], { bestOf: 2 })).toMatchSnapshot("made");
    paths.spec = { pkg: valid, fixes: [] };
    expect(await trace([])).toMatchSnapshot("made, no spec");
    paths.spec = new Error("nope");
    expect(await trace([V])).toMatchSnapshot("falls through");
    paths.spec = new Error("billing");
    expect(await trace([])).toMatchSnapshot("out of money");
    expect(await trace([V], {}, undefined, "A 3D viewer")).toMatchSnapshot("needs a guide");
  });
  it("writes the whole file, repairing it", async () => {
    const off = { specFirst: false };
    expect(await trace(["not json", V], off)).toMatchSnapshot("fixed second time");
    expect(await trace([JSON.stringify({ say: "no", ask: ["a?"], options: [], notAFit: true })], off)).toMatchSnapshot("talks");
    expect(await trace([JSON.stringify(warned), V], off)).toMatchSnapshot("warning repaired");
    expect(await trace([JSON.stringify(warned), "x", "y"], off)).toMatchSnapshot("warned file stands");
    let played = 0;
    expect(await trace([V, V], { ...off, probe: async () => (played++ ? [] : ["add did nothing"]) })).toMatchSnapshot("played");
    expect(await trace([V], { ...off, probe: async () => { throw new Error("no host"); } })).toMatchSnapshot("probe fails");
    expect(await trace(["x", "y", "z", filled], off)).toMatchSnapshot("guided after all");
    expect(await trace(["x", "y", "z", "w"], off)).toMatchSnapshot("nothing works");
    expect(await trace(["x", "y", "z"], off, about)).toMatchSnapshot("change never valid");
    expect(await trace([V], off, about)).toMatchSnapshot("about kept");
    const locked = { ...valid, utopia: { ...valid.utopia, about: { protected: ["action:unused"] } } };
    expect(await trace([V, "x", "y"], off, { ...warned, utopia: { ...warned.utopia, about: locked.utopia.about } })).toMatchSnapshot("protected");
  });
});
