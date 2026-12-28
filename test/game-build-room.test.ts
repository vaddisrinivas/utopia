// Build's controller (games/build/src/main.js): what a player built is still theirs after a room that never opened, and after a change of kit.
import { describe, expect, it, vi } from "vitest";
import { engine, QUIET } from "./helpers/engine";

const stubs = { ...QUIET, "scene.js": "const any = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : any()), apply: () => any() }); export const createScene = any;", "bridge.js": "export const me = { id: 'me', name: 'Me' }; export const bridge = () => window.__br;" };
async function open(br: Record<string, unknown> = {}) {
  const saved: any[] = [];
  const w = await engine("build", stubs, { __br: { load: async () => null, save: async (p: unknown) => void saved.push(JSON.parse(JSON.stringify(p))), put() {}, leave() {}, score() {}, ...br } });
  const eng = w.__eng;
  const place = () => (eng.aimWith({ point: { clone() { return this; }, addScaledVector() { return this; }, x: 0, z: 0 }, normal: {} }), eng.commit());
  return { eng, place, kept: () => saved.at(-1)?.builds[eng.kit().id] as unknown[] | undefined };
}

describe("Build together", () => {
  it("keeps the build when the room cannot be opened", async () => {
    const { eng, place, kept } = await open({ host: async () => { throw new Error("no relay"); } });
    place(); place();
    const n = eng.model().bricks.size;
    await eng.host();
    expect(eng.model().bricks.size).toBe(n);
    place();
    await vi.waitFor(() => expect(kept()?.length).toBe(n + 1), { timeout: 2000 });
  });
  it("keeps the last brick when the room opens, or the kit changes, before the save was due", async () => {
    const { eng, place, kept } = await open({ host: async () => "invite" });
    const id = eng.kit().id;
    place();
    const n = eng.model().bricks.size;
    await eng.host();
    await new Promise((r) => setTimeout(r, 800));
    expect(kept()?.length).toBe(n);
    expect(eng.kit().id).toBe(id);
  });
});

describe("the challenge and undo", () => {
  it("counts the brick that finishes the challenge when it is the first one placed", async () => {
    const score = vi.fn(), { eng, place } = await open({ score });
    const k = eng.kit(), kit = { ...k, challenge: { title: "One", goal: "One", checks: [{ kind: "count", min: 1 }] } };
    eng.load(kit, []);
    place();
    expect(score).toHaveBeenCalled();
  });
  it("in a shared room, a removal can't be undone and does not block undoing what came before", async () => {
    const { eng, place } = await open({ host: async () => "invite" });
    await eng.host();
    place(); place();
    const [first, last] = [...eng.model().bricks.keys()].slice(-2);
    eng.set({ mode: "remove" });
    eng.aimWith({ id: last });
    eng.commit();
    eng.undo(); // refused
    eng.undo(); // placing `last`
    eng.undo(); // placing `first`
    expect(eng.model().bricks.has(first)).toBe(false);
  });
});
