// The AI skills (docs/skills, one per layer): bundled for the app and Claude Code from one source, listed in the assistant's prompt,
// loaded on need by read_skill; and the developer skill's examples and the user skill's commands are real.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CATALOG_ID, lint, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";
// @ts-expect-error tsx-only script path
import { LAYERS as GEN_LAYERS, stale, want } from "../scripts/skills.mts";

/** Scripts that live on the tools branch with the tool source (docs/decisions: tools on their own branch). */
const ON_TOOLS_BRANCH = new Set(["scripts/tools-licences.mts", "scripts/build-tools.mts"]);

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { SKILLS } = await import("@utopia/ai/skills.gen");
const { LAYERS, readSkill, skillIndex } = await import("@utopia/ai/skills");
const { tools, pick, CORE, assistant } = await import("@utopia/ai/agent");
const { COMMANDS } = await import("../src/shell/commands");
const { PROMPT } = await import("@utopia/ai/freehand");
const opts = { toolCallId: "t", messages: [] } as never;
const md = (layer: string): string => want()[`.claude/skills/utopia-${layer}/SKILL.md`]; // the whole skill: the building blocks' own sections are in it

describe("skills bundle", () => {
  it("is current (run: npx tsx scripts/skills.mts)", () => {
    expect(stale()).toEqual([]);
  });
  it("has the four layers from docs/skills, and a Claude Code skill for each", () => {
    expect(LAYERS).toEqual(["user", "developer", "contributor", "maintainer"]);
    expect(GEN_LAYERS).toEqual(LAYERS);
    for (const l of LAYERS) {
      expect(SKILLS.find((s) => s.layer === l)!.body, l).toContain("# Utopia");
      expect(existsSync(`.claude/skills/utopia-${l}/SKILL.md`), l).toBe(true);
      expect(Object.keys(want())).toContain(`.claude/skills/utopia-${l}/SKILL.md`);
      expect(md(l)).toMatch(new RegExp(`^---\\nname: utopia-${l}\\ndescription: Use when .+\\nlayer: ${l}\\nindex: .+\\n---\\n`));
    }
  });
});

describe("the assistant knows its skills", () => {
  it("lists all four in a short index", () => {
    const index = skillIndex();
    for (const l of LAYERS) expect(index).toContain(`${l}: `);
    expect(index.split("\n").length).toBe(1);
    expect(index.length).toBeLessThan(800);
  });
  it("loads the full text with read_skill, always on offer", async () => {
    const t = tools();
    expect(CORE).toContain("read_skill");
    expect(pick(t, "dark mode", 4)).toContain("read_skill");
    for (const l of LAYERS) expect(await t.read_skill.execute!({ layer: l }, opts)).toBe(SKILLS.find((s) => s.layer === l)!.body);
    expect(String(await t.read_skill.execute!({ layer: "nope" }, opts))).toMatch(/user, developer, contributor, maintainer/);
    expect(readSkill("developer")).toContain("utopia-check");
  });
  it("has the index in the system prompt, in front of the apps, and in the lean prompt", () => {
    const system = (a: ReturnType<typeof assistant>) => JSON.stringify((a as unknown as { settings: { instructions: unknown } }).settings.instructions);
    const full = system(assistant({ model: {} as never, one: false }));
    expect(full).toContain(skillIndex());
    expect(full.indexOf(skillIndex())).toBeLessThan(full.indexOf("Apps:"));
    expect(PROMPT).toContain(skillIndex());
  });
  it("lets the lean assistant read one from its sandbox", async () => {
    const { registerTools } = await import("@utopia/runtime/toolhost");
    const { runJs } = await import("@utopia/tools/chef-g-p-jsrun");
    const { leanTools } = await import("@utopia/ai/freehand");
    registerTools({ apps: () => [], group: () => undefined, run: () => null, js: (code, globals, busy) => runJs(code, { globals, busy }) });
    const r = (await leanTools().run.execute!({ code: "skill('maintainer').slice(0, 40)" }, opts)) as { ok: boolean; text: string };
    expect(r.text).toContain("# Utopia, keeping it shippable");
  });
});

describe("what the skills say is true", () => {
  const blocks = (layer: string) => [...md(layer).matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]) as UtopiaPackage);
  /** A component shown on its own (the Scene3D examples) is put on a screen of a small app with the host and the actions the example names. */
  const onScreen = (c: object): UtopiaPackage => ({ name: "T", description: "t", utopia: { v: 1, id: "t", permissions: ["web"], hosts: ["models.example.com"], actions: Object.fromEntries([...JSON.stringify(c).matchAll(/"event":\{"name":"(\w+)"/g)].map((m) => [m[1], [{ inc: "/n", by: 1 }]])) },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { n: 0 }, components: [{ id: "root", component: "Column", children: ["c"] }, { ...c, id: "c" }] } }] } as unknown as UtopiaPackage);
  it("the developer skill's examples pass utopia-check with no warnings", () => {
    const found = blocks("developer").map((b) => ((b as unknown as { component?: string }).component ? onScreen(b) : b));
    expect(found.length).toBe(9); // three apps, four Scene3D examples, a Plot3D and a Thumb3D
    for (const p of found) { expect(check(p)).toEqual([]); expect(lint(p)).toEqual([]); }
  });
  it("every command the user skill names exists", () => {
    const ids = new Set([...COMMANDS.map((c) => c.id), "list_apps", "read_app", "edit_list", "more_tools", "read_skill", "search", "open"]);
    for (const [, id] of md("user").matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) expect(ids.has(id), id).toBe(true);
  });
  it("the commands and scripts the other skills cite exist", () => {
    const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts as Record<string, string>;
    for (const l of ["developer", "contributor", "maintainer"]) {
      for (const [, name] of md(l).matchAll(/npm run (?:-s )?([\w:-]+)/g)) expect(scripts[name], `${l}: npm run ${name}`).toBeTruthy();
      for (const [, f] of md(l).matchAll(/(?<![\w/.-])((?:scripts|test|packages|src|docs|desktop|\.github)\/[\w./-]+\.(?:mts|mjs|sh|tsx|ts|md|yml|json)\b)/g)) expect(existsSync(f) || ON_TOOLS_BRANCH.has(f), `${l}: ${f}`).toBe(true);
    }
  });
});

describe("developer skill: app families", () => {
  const families = [...md("developer").matchAll(/^### (.+)$/gm)].map((m) => m[1]);
  it("has a section for each family, each with use, needs, example, mistakes and a template", () => {
    expect(families.map((f) => f.split(" (")[0])).toEqual(["Trackers", "CRM", "Inventory", "Money", "Planning", "Workflows", "Branching stories", "Quests", "Party games", "Constraint planning", "AAC boards", "Simulations", "Spatial", "Music"]);
    const section = md("developer").split("## App families")[1].split("\n## ")[0];
    for (const label of ["Use when", "Needs", "Example", "Mistakes", "Start from"]) expect(section.match(new RegExp(`\\*\\*${label}:\\*\\*`, "g"))?.length, label).toBe(families.length);
  });
  it("names real template apps", () => {
    for (const id of md("developer").match(/apps\/[a-z0-9-]+/g)!) if (!/story-|quest-|party-caption|presets/.test(id)) expect(existsSync(`${id}.utopia.json`), id).toBe(true);
  });
  it("has a compact variant from the same source, small enough for the built-in model", async () => {
    const { FAMILIES_COMPACT } = await import("@utopia/ai/skills.gen");
    expect(FAMILIES_COMPACT.length).toBeLessThan(7000);
    expect(FAMILIES_COMPACT).not.toContain("Mistakes");
    expect(FAMILIES_COMPACT.match(/^## /gm)).toHaveLength(families.length);
  });
});
