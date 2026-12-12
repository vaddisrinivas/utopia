// The AI skills (docs/skills, one per layer): bundled for the app and Claude Code from one source, listed in the assistant's prompt,
// loaded on need by read_skill; and the developer skill's examples and the user skill's commands are real.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { check, lint, type UtopiaPackage } from "../src/utopia/package";
// @ts-expect-error tsx-only script path
import { LAYERS as GEN_LAYERS, stale, want } from "../scripts/skills.mts";

/** Scripts that live on the tools branch with the tool source (docs/decisions: tools on their own branch). */
const ON_TOOLS_BRANCH = new Set(["scripts/tools-licences.mts", "scripts/build-tools.mts"]);

vi.mock("react-native", () => ({ Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("../src/utopia/lock", () => ({ lockedApp: () => null }));
vi.mock("../src/utopia/bundled", () => ({ catalog: async () => [] }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("../packages/native/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { SKILLS } = await import("../src/utopia/skills.gen");
const { LAYERS, readSkill, skillIndex } = await import("../src/utopia/skills");
const { tools, pick, CORE, assistant } = await import("../src/utopia/agent");
const { COMMANDS } = await import("../src/shell/commands");
const { PROMPT } = await import("../src/utopia/freehand");
const opts = { toolCallId: "t", messages: [] } as never;
const md = (layer: string) => readFileSync(`docs/skills/${layer}.md`, "utf8");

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
    const { registerTools } = await import("../src/utopia/toolhost");
    const { runJs } = await import("../packages/tools/chef-g-p-jsrun");
    const { leanTools } = await import("../src/utopia/freehand");
    registerTools({ apps: () => [], group: () => undefined, run: () => null, js: (code, globals, busy) => runJs(code, { globals, busy }) });
    const r = (await leanTools().run.execute!({ code: "skill('maintainer').slice(0, 40)" }, opts)) as { ok: boolean; text: string };
    expect(r.text).toContain("# Utopia, keeping it shippable");
  });
});

describe("what the skills say is true", () => {
  const blocks = (layer: string) => [...md(layer).matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]) as UtopiaPackage);
  it("the developer skill's examples pass utopia-check with no warnings", () => {
    const found = blocks("developer");
    expect(found.length).toBe(2);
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
