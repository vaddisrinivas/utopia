// The describe → app loop, offline: a scripted model replies, the loop validates and asks for fixes.
import { expect, it } from "vitest";
import { generate, type AI } from "@utopia/ai/ai";
import { lint } from "@utopia/runtime/package";
import "@utopia/device/device"; // registers the library the generator reads through the port (ADR 0097)
import { checkV1 as check } from "./support/v1";
import { toolApps } from "@utopia/tools/app";

/** A fake model: answers with the given replies in order and records what it was sent. */
function scripted(...replies: string[]) {
  const sent: { system: string; messages: { role: string; content: string }[] }[] = [];
  const ai: AI = {
    name: "scripted",
    reply: async (messages, _effort, system) => {
      sent.push({ system: system ?? "", messages: [...messages] });
      return replies.shift() ?? "";
    },
  };
  return { ai, sent };
}

const FULL = { specFirst: false }; // these tests script the full-JSON path (the fallback)
const valid = toolApps().find((a) => a.utopia.id === "tool-wc")!;

it("a valid reply becomes the app", async () => {
  const { ai, sent } = scripted("```json\n" + JSON.stringify(valid) + "\n```");
  const app = await generate(ai, "count words", undefined, undefined, FULL);
  expect(check(app)).toEqual([]);
  expect(app.utopia.id).toBe("tool-wc");
  expect(sent).toHaveLength(1);
  expect(sent[0].messages[0].content).toContain("count words");
});

it("an invalid reply is sent back with its problems, and the fixed reply is used", async () => {
  const broken = { ...valid, messages: [] };
  const { ai, sent } = scripted(JSON.stringify(broken), JSON.stringify(valid));
  const statuses: string[] = [];
  const app = await generate(ai, "count words", undefined, (s) => statuses.push(s), FULL);
  expect(app.utopia.id).toBe("tool-wc");
  expect(sent).toHaveLength(2);
  expect(sent[1].messages.at(-1)!.content).toMatch(/problem|fix/i);
  expect(statuses).toEqual(["Imagining…", "Fixing 1…"]);
});

it("lint warnings get one repair round; a valid file stands if the repair breaks it", async () => {
  const warned = { ...valid, utopia: { ...valid.utopia, actions: { ...valid.utopia.actions, unused: [{ toast: "hi" }] } } };
  const fixed = scripted(JSON.stringify(warned), JSON.stringify(valid));
  expect(await generate(fixed.ai, "count words", undefined, undefined, FULL)).toEqual(valid);
  expect(fixed.sent[1].messages.at(-1)!.content).toContain("warning: action unused: no button triggers it");
  const broke = scripted(JSON.stringify(warned), "not json", "nope");
  expect(await generate(broke.ai, "count words", undefined, undefined, FULL)).toEqual(warned);
  expect(broke.sent).toHaveLength(3);
});

const filled = { name: "Run Log", icon: "🏃", color: "#22aa66", category: "Fitness", desc: "Log runs.", item: "run", items: "runs", kind: "log", tip: "Log each run.",
  fields: [{ key: "Route", label: "Route", type: "text", options: [], unit: "" }, { key: "km", label: "Distance", type: "number", options: [], unit: "km" }, { key: "day", label: "Day", type: "date", options: [], unit: "" }, { key: "feel", label: "Feel", type: "choice", options: ["Easy", "Hard"], unit: "" }],
  seed: [["Park loop", "5.2", "2026-12-01", "Easy"], ["Hills", "8", "not a date", "Brutal"], ["", "1", "2026-12-02", "Easy"]] };

it("a small model builds the guided way: a spec held to its schema, mended, forged", async () => {
  const seen: (object | undefined)[] = [];
  const tiny: AI = { name: "tiny", small: true, reply: async (_m, _e, _s, schema) => (seen.push(schema), JSON.stringify(filled)) };
  const app = await generate(tiny, "track my runs");
  expect(check(app)).toEqual([]);
  expect(seen[0]).toMatchObject({ required: expect.arrayContaining(["fields", "seed"]) });
  expect(app.name).toBe("Run Log");
  expect(app.utopia.shares).toEqual(["runs"]); // other apps may ask for the list
  expect(app.utopia.widget?.map((w) => w.value)).toEqual(["/view/s/count", "/view/s/total", "/view/s/week"]); // the stat row, on the home screen
  expect(lint(app)).toEqual([]);
  const runs = (app.messages[0] as unknown as { createSurface: { dataModel: { runs: Record<string, unknown>[] } } }).createSurface.dataModel.runs;
  expect(runs).toHaveLength(2); // the row with no name is dropped
  expect(runs[0]).toMatchObject({ route: "Park loop", km: 5.2, day: "2026-12-01", feel: "Easy" });
  expect(runs[1].feel).toBe("Easy"); // not one of the options
  expect(runs[1].day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(generate(tiny, "x", app)).rejects.toThrow(/Changing an app needs your own AI key or server/);
});

it("a spec with no text field gets a Name, and its example rows get names instead of being dropped", async () => {
  const noText = { ...filled, fields: filled.fields.slice(1, 3), seed: [["5", "2026-12-01"], ["8", "2026-12-03"]] };
  const app = await generate({ name: "tiny", small: true, reply: async () => JSON.stringify(noText) }, "runs");
  const runs = (app.messages[0] as unknown as { createSurface: { dataModel: { runs: Record<string, unknown>[] } } }).createSurface.dataModel.runs;
  expect(runs.map((r) => r.name)).toEqual(["Run on 2026-12-01", "Run on 2026-12-03"]);
});

it("when the full format fails three times, the guided way still gives an app", async () => {
  const { ai } = scripted("not json", "still not", "nope", JSON.stringify(filled));
  expect((await generate(ai, "runs", undefined, undefined, FULL)).name).toBe("Run Log");
});

it("a request with a reminder or money still ends in a working app when the full format fails", async () => {
  const { ai } = scripted("not json", "still not", "nope", JSON.stringify(filled));
  expect((await generate(ai, "runs, and remind me every Sunday", undefined, undefined, FULL)).name).toBe("Run Log");
});

it("gives up with the problems after three bad replies", async () => {
  const { ai } = scripted("not json", "still not", "nope");
  await expect(generate(ai, "x", undefined, undefined, FULL)).rejects.toThrow(/Could not build a valid app/);
});

it("the prompt teaches the built-in tools, and its examples are real tools", async () => {
  const { ai, sent } = scripted(JSON.stringify(valid));
  await generate(ai, "x", undefined, undefined, FULL);
  const TOOLS = new Set((await import("@utopia/tools/list.json")).default.map((t: { id: string }) => t.id)); // the generated list (tools.test keeps it in step): not every library loaded
  const docs = sent[0].system.match(/"native": "tool"[^\n]*/)![0];
  const ids = [...docs.matchAll(/"([a-z0-9.-]+)" \{/g)].map((m) => m[1]);
  expect(ids.length).toBeGreaterThan(5);
  for (const id of ids) expect(TOOLS.has(id), id).toBe(true);
});

// --- the create flow talks first (prompt.ts "Before you build"), and edits keep what the app says about itself ---
import { Talk } from "@utopia/ai/ai";
import { changes, counts, protectedChanges, scopeCreep } from "@utopia/runtime/about";

it("a reply that talks (a question, two designs, 'not a fit') is returned as Talk, not retried", async () => {
  const { ai, sent } = scripted(JSON.stringify({ say: "A list does it.", ask: ["Cancel?", "Missing date?", "third"], options: [{ name: "Simpler", tradeoff: "no reminders" }, { name: "Flexible", tradeoff: "needs notifications" }, { name: "x", tradeoff: "" }], notAFit: true }));
  const e = await generate(ai, "shopping", undefined, undefined, FULL).catch((x) => x);
  expect(e).toBeInstanceOf(Talk);
  expect(e.ask).toEqual(["Cancel?", "Missing date?"]); // at most 2 questions, at most 2 designs
  expect(e.options.map((o: { name: string }) => o.name)).toEqual(["Simpler", "Flexible"]);
  expect(e.notAFit).toBe(true);
  expect(sent).toHaveLength(1);
});

it("the prompt teaches asking only what changes behaviour, a plain list when it is enough, about, and no shaming", async () => {
  const { SYSTEM } = await import("@utopia/ai/prompt");
  for (const s of ["notAFit", "at most 2 questions", "exactly 2", "many exceptions", "about.nonGoals", "about.protected", "keep the person's own labels", "Never write text that shames"]) expect(SYSTEM).toContain(s);
});

const withAbout = (about: object) => ({ ...valid, utopia: { ...valid.utopia, about } });
it("about is checked: text purpose, lists of text, no unknown keys", () => {
  expect(check(withAbout({ purpose: "Count words", doneWhen: "All counted", nonGoals: ["no sharing"], assumptions: ["English"], reasons: { a: "b" }, protected: ["action:x"] }))).toEqual([]);
  expect(check(withAbout({ purpose: 3, nonGoals: "x", extra: 1 }))).toEqual(expect.arrayContaining(["utopia.about.purpose must be text", "utopia.about.nonGoals must be a list of text", 'utopia.about: unknown key "extra"']));
});

it("an edit that touches a protected part is sent back with the name; about survives an edit that forgot it", async () => {
  const base = withAbout({ protected: ["screen:home"] }) as unknown as typeof valid;
  const surface = (p: typeof valid) => (p.messages[0] as { createSurface: { components: { id: string; text?: string }[] } }).createSurface;
  const moved = structuredClone(base); surface(moved).components.push({ id: "extra", component: "Text", text: "hi" } as never);
  const forgot = structuredClone(base); delete (forgot.utopia as { about?: unknown }).about;
  expect(protectedChanges(base, moved)).toEqual(["screen:home"]);
  const { ai, sent } = scripted(JSON.stringify(moved), JSON.stringify(forgot));
  const app = await generate(ai, "tweak", base);
  expect(sent[1].messages.at(-1)!.content).toContain("screen:home is protected");
  expect(app.utopia.about).toEqual({ protected: ["screen:home"] });
});

it("changes() says what an update removes first, counts() sizes an app, scopeCreep() finds widened non-goals", () => {
  const a = { ...valid, utopia: { ...valid.utopia, lists: { t: { title: "text", done: "bool" } }, actions: { go: [], stop: [] }, permissions: ["notify"] } } as unknown as typeof valid;
  const b = { ...valid, utopia: { ...valid.utopia, lists: { t: { title: "text" } }, actions: { go: [] }, permissions: [] } } as unknown as typeof valid;
  expect(changes(a, b)).toEqual(["Removes fields: t.done", "Removes actions: stop", "Removes permissions: notify"]);
  expect(counts(a)).toMatchObject({ lists: 1, actions: 2 });
  expect(scopeCreep({ nonGoals: ["No social sharing or leaderboards"] }, "let friends see a leaderboard")).toEqual(["No social sharing or leaderboards"]);
  expect(scopeCreep({ nonGoals: ["No social sharing"] }, "add a chart")).toEqual([]);
});

const SPEC = { family: "money", id: "tip-log", name: "Tip Log", icon: "cash", color: "#2e7d32", category: "Money", desc: "Tips I earned", item: "tip", items: "tips", kind: "log",
    fields: [{ key: "where", label: "Where", type: "text", options: [], unit: "", min: null, max: null }, { key: "amount", label: "Amount", type: "number", options: [], unit: "$", min: null, max: null }], seed: [["Cafe", "5"], ["Bar", "12"]] };

it("spec-first: a model that returns a family spec gets an app made by the family generator, in one call", async () => {
  const { ai, sent } = scripted(JSON.stringify(SPEC));
  const app = await generate(ai, "log my tips");
  expect(sent.length).toBe(1);
  expect(app.utopia.id).toBe("tip-log");
  expect(check(app)).toEqual([]);
});

it("spec-first falls back to the full file when the spec is none or unusable", async () => {
  const { ai, sent } = scripted(JSON.stringify({ ...SPEC, family: "none" }), "```json\n" + JSON.stringify(valid) + "\n```");
  expect(await generate(ai, "count words")).toEqual(valid);
  expect(sent.length).toBe(2);
});
