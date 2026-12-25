// The real game controllers (games/*/src/main.js), bundled as their page is, started in a document with a save already in the slot.
// Drawing is stubbed (no WebGL here); menus, turns and saving are the shipped code.
import { build } from "esbuild";
import { readdirSync, readFileSync } from "node:fs";
// @ts-expect-error jsdom ships no types here
import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";

const root = new URL("..", import.meta.url).pathname;
/** Anything the controller asks of the drawing: callable, and every field of it too. */
const STUB = `const any = () => new Proxy(function () {}, { get: (_, k) => (k === "then" || typeof k === "symbol" ? undefined : k === "views" ? [] : any()), apply: () => any() });
export const createScene = any(), createPlan = any(), createBoard3D = any(), setupAR = any(), setupXR = any(), isMuted = any(), setMuted = any(), sfx = any(), unlockAudio = any(), tone = any(), SEAT_COLORS = ["#111", "#222", "#333", "#444"], SEAT_NAMES = SEAT_COLORS;`;

async function start(game: string, slot: unknown, stubbed: string[], query = "") {
  const dir = `${root}games/${game}/`;
  const out = await build({
    entryPoints: [`${dir}src/main.js`], bundle: true, format: "iife", write: false, logLevel: "silent", nodePaths: [`${root}node_modules`],
    plugins: [{ name: "stubs", setup(b) {
      b.onResolve({ filter: new RegExp(`(^|/)(${stubbed.join("|")})\\.js$`) }, (a) => (a.importer.includes("node_modules") ? undefined : { path: a.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: STUB, loader: "js" }));
      b.onResolve({ filter: /^(board|engine):/ }, (a) => ({ path: a.path, namespace: "virtual" }));
      b.onLoad({ filter: /.*/, namespace: "virtual" }, (a) => a.path === "board:worker" ? { contents: `export default "";` } : { contents: `export default [${readdirSync(`${dir}games`).filter((f) => f.endsWith(".json")).sort().map((f) => readFileSync(`${dir}games/${f}`, "utf8")).join(",")}];` , loader: "js" });
    } }],
  });
  const page = new JSDOM(readFileSync(`${dir}src/template.html`, "utf8").replace(/<script[\s\S]*?<\/script>/g, ""), { url: `http://localhost/${query}`, runScripts: "outside-only", pretendToBeVisual: true });
  const win = page.window as unknown as { matchMedia: unknown; utopia: unknown; eval(code: string): void; document: Document };
  let saved = slot as Record<string, unknown>;
  win.matchMedia = () => ({ matches: false, addEventListener: () => undefined });
  Object.defineProperty(win, "parent", { value: {} }); // inside Utopia's frame: the save goes to the host's slot
  win.utopia = { save: async (d: unknown) => void (saved = JSON.parse(JSON.stringify(d))), load: async () => JSON.parse(JSON.stringify(saved)), score: async () => undefined, scores: async () => [], room: { get: async () => null, leave: async () => undefined } };
  win.eval(out.outputFiles[0].text);
  return { win, saved: () => saved, $: (q: string) => win.document.querySelector<HTMLElement>(q) };
}

const SOLO = { game: null as unknown, n: 2, seed: 7, level: "normal", seats: [{ name: "You", ai: null, id: "p1234" }, { name: "Moss", ai: "normal" }], moves: [] as unknown[] };
const beacon = JSON.parse(readFileSync(`${root}games/board/games/beacon-isles.board.json`, "utf8"));

describe("KIT-1 Board keeps the unfinished solo game", () => {
  const solo = { ...SOLO, game: beacon };
  it("when the hub names a game to open", async () => {
    const g = await start("board", { v: 1, solo, pick: "beacon-isles" }, ["scene", "scene3d", "ar", "xr", "audio"]);
    await vi.waitFor(() => expect(g.$('[data-a="resume"]')).toBeTruthy());
    expect(g.saved()).toMatchObject({ solo });
    expect(g.saved().pick).toBeUndefined();
  });
  it("when Pass and play is started instead", async () => {
    const g = await start("board", { v: 1, solo }, ["scene", "scene3d", "ar", "xr", "audio"]);
    await vi.waitFor(() => expect(g.$('[data-a="pass"]')).toBeTruthy());
    g.$('[data-a="pass"]')!.click();
    g.$('[data-a="go"]')?.click();
    await vi.waitFor(() => expect(g.$("#players")!.textContent).not.toBe(""));
    expect(g.saved()).toMatchObject({ solo });
  });
});

describe("KIT-14 Build: Start over stays", () => {
  it("is saved at once, with no brick placed", async () => {
    const plate = JSON.parse(readFileSync(`${root}games/build/games/${readdirSync(`${root}games/build/games`).filter((f) => f.endsWith(".build.json")).sort()[0]}`, "utf8"));
    const g = await start("build", { builds: { [plate.id]: [{ brick: Object.keys(plate.bricks)[0], color: Object.keys(plate.palette)[0], x: 0, y: 0, z: 0, rot: 0 }] }, done: {} }, ["scene", "plan", "xr", "audio"], "?view=plan");
    await vi.waitFor(() => expect(g.$('[data-a="reset"]')).toBeTruthy());
    g.$('[data-a="reset"]')!.click();
    await vi.waitFor(() => expect((g.saved() as { builds: Record<string, unknown> }).builds[plate.id]).toBeNull(), { timeout: 200 });
  });
});
