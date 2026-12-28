// AI authoring for 3D, AR, games and 3D charts (ADR 0023, 0025): about a dozen prompts, each with its expected app (eval/3d, the same prompts as the eval's tier 6),
// checked by check(), lint, utopia-check and the game's own ticks; the create flow that hands the model the blocks' exact contracts; the fix-it loop that
// returns check()'s messages; targets filled in only where they differ; and text-to-3D end to end over a mocked HTTP layer. No network, no keys.
import { compile } from "../scripts/lib/catalog";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Game } from "@utopia/blocks/game";
import type { GameDef } from "@utopia/blocks/gameDef";
import { PROMPTS, structural } from "@utopia/ai/appEval";
import { generate, type AI } from "@utopia/ai/ai";
import { callConnector, connectorProblems } from "@utopia/runtime/connector";
import { blocksFor, guideFor, modelGuide } from "@utopia/ai/guide";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";
import { SYSTEM } from "@utopia/ai/prompt";
import { MAX_MODEL_BYTES } from "@utopia/blocks/scene3d";
import { derive, trimTargets } from "@utopia/runtime/targets";
import { fileHostOk, modelExt, textTo3D, TEXT_TO_3D, withConnector, withModel } from "@utopia/ai/text3d";
import "@utopia/device/device"; // registers the library the create flow reads through the port (ADR 0097)

type Obj = Record<string, any>;
const load = (id: string) => compile(JSON.parse(readFileSync(`eval/3d/${id}.utopia.json`, "utf8")));
const CASES = PROMPTS.filter((p) => p.tier === 6).map((p) => ({ ...p, expect: (p as unknown as { expect: string }).expect }));
const components = (p: UtopiaPackage | Obj): Obj[] => (p.messages as Obj[]).flatMap((m) => ("createSurface" in m ? (m.createSurface.components as Obj[]) : []));
const used = (p: UtopiaPackage) => new Set(components(p).map((c) => String(c.component)));
/** A model that answers from a list, one reply per call (then the last again), and records what it was asked. */
const model = (...replies: unknown[]) => {
  const seen: string[] = [];
  const ai: AI = { name: "recorded", reply: async (messages) => (seen.push(messages.at(-1)!.content), JSON.stringify(replies[Math.min(seen.length - 1, replies.length - 1)])) };
  return { ai, seen };
};

it("a guide is the whole section, not its heading", () => {
  expect(guideFor("make a space shooter game").length).toBeGreaterThan(1500);
  expect(modelGuide()).toContain("onDelete");
});

describe("eval fixtures: every prompt has its expected app", () => {
  it("covers the kinds of app asked for", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(11);
    const all = new Set(CASES.flatMap((c) => [...used(load(c.expect))]));
    for (const c of ["Scene3D", "Game", "ARScene", "Plot3D", "Thumb3D"]) expect(all, c).toContain(c);
  });
  for (const c of CASES) {
    it(`${c.id}: ${c.prompt.slice(0, 60)}`, () => {
      const app = load(c.expect);
      expect(check(app)).toEqual([]);
      expect(lint(app)).toEqual([]);
      for (const f of c.features) expect(structural(app, f), `${c.id}: ${f.what}`).not.toBe(false); // judge items are left to the judge (undefined)
      expect(JSON.stringify(app)).not.toMatch(/\bsk-[A-Za-z0-9]{8}|api[_-]?key"\s*:|"token"\s*:/i); // never a key in a file
      if (used(app).has("Game")) expect(app.description + app.name).not.toMatch(/\b(tetris|pac-?man|mario|flappy|snake|pong|2048|wordle|angry birds)\b/i); // original designs
    });
  }
  it("passes utopia-check too (the schema, check() and lint, as the CLI runs them)", () => {
    const r = spawnSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", "--strict", "eval/3d"], { encoding: "utf8" });
    expect(r.stdout + r.stderr).not.toMatch(/error|warning/i);
    expect(r.status).toBe(0);
  });
  it("games run: the same ticks twice give the same frame, and play moves things", () => {
    for (const id of ["basket-bounce", "moss-marble", "comet-dash"]) {
      const def = components(load(id)).find((c) => c.component === "Game")!.game as GameDef, bound = (def.input ?? []).map((b) => b.from);
      const run = () => { const g = new Game(def); g.start(); const key = bound.find((b) => b.startsWith("key:Arrow")); if (key) g.feed(key, 1); for (let i = 0; i < 300; i++) g.step(); return JSON.stringify(g.frame()); };
      expect(run(), id).toBe(run());
    }
    const g = new Game(components(load("moss-marble")).find((c) => c.component === "Game")!.game as GameDef);
    g.start(); g.feed("key:ArrowUp", 1); for (let i = 0; i < 30; i++) g.step();
    expect(g.frame().seen.find((t: { id: string }) => t.id === "marble")!.y).toBeLessThan(380); // tilting up rolls the marble up
  });
});

describe("the create flow knows the blocks", () => {
  it("each prompt brings the contracts of the blocks its app uses, generated from their skill sections", () => {
    const owner: Record<string, string> = { Scene3D: "scene3d", Game: "game", ARScene: "ar", Plot3D: "plot3d", Thumb3D: "thumb3d" };
    for (const c of CASES) {
      const names = blocksFor(c.prompt).map((m) => m.name), guide = guideFor(c.prompt);
      for (const comp of used(load(c.expect))) if (owner[comp]) { expect(names, `${c.id} needs ${comp}`).toContain(owner[comp]); expect(guide).toContain(comp); }
    }
  });
  it("sends the guide with the request, and leaves other apps alone", async () => {
    const a = model(load("lamp-viewer")), b = model(load("lamp-viewer"));
    await generate(a.ai, "A 3D viewer for a desk lamp");
    expect(a.seen[0]).toContain("Building-block guide");
    expect(a.seen[0]).toContain("Scene3D");
    expect(a.seen[0]).toMatch(/original/);
    await generate(b.ai, "A habit tracker with streaks");
    expect(b.seen[0]).not.toContain("Building-block guide");
  });
  it("the assistant's prompt lists every 3D, AR and game component from the manifests", () => {
    for (const c of ["Scene3D", "Game", "ARScene", "Plot3D", "Thumb3D"]) expect(SYSTEM).toContain(`${c}(`);
    expect(SYSTEM).toContain("orientation landscape for a side-scroller");
  });
  it("an edit of a 3D app brings the guide even when the words don't say 3D", async () => {
    const lamp = load("lamp-viewer"), blue = structuredClone(lamp) as UtopiaPackage;
    (blue.messages[0] as Obj).createSurface.dataModel.shade = "#3b82f6";
    const m = model(blue), out = await generate(m.ai, "make it blue", lamp);
    expect(m.seen[0]).toContain("Scene3D");
    expect(out.utopia.id).toBe(lamp.utopia.id);
    expect(check(out)).toEqual([]);
  });
});

describe("the fix-it loop returns check()'s exact messages", () => {
  const breakers: Record<string, [string, (p: Obj) => void]> = {
    Scene3D: ["lamp-viewer", (p) => { components(p).find((c) => c.component === "Scene3D")!.nodes[1].kind = "cone"; }],
    Game: ["basket-bounce", (p) => { components(p).find((c) => c.component === "Game")!.game.rules[2].tags = ["basket", "pear"]; }],
    ARScene: ["sofa-ar", (p) => { p.utopia.actions = { ...p.utopia.actions, bad: [{ frobnicate: "/x" }] }; }], // a missing permission is repaired by autofix (packages/ai/autofix.ts), so the break is an unknown op
    Plot3D: ["spend-bars", (p) => { components(p).find((c) => c.component === "Plot3D")!.kind = "donut"; }],
  };
  for (const [name, [id, bad]] of Object.entries(breakers)) {
    it(`${name}: the model sees what is wrong and fixes it`, async () => {
      const good = load(id), broken = structuredClone(good) as Obj;
      bad(broken);
      const problems = check(broken as UtopiaPackage);
      expect(problems.length, "the break must be a real problem").toBeGreaterThan(0);
      const m = model(broken, good), out = await generate(m.ai, `A 3D ${name} app`);
      expect(m.seen.length).toBe(2);
      for (const p of problems.slice(0, 30)) expect(m.seen[1], p).toContain(p); // every message, word for word
      expect(m.seen[1]).toMatch(/failed validation/);
      expect(check(out)).toEqual([]);
    });
  }
  it("never falls back to a plain list app for a 3D request, and says what is still wrong", async () => {
    const broken = structuredClone(load("lamp-viewer")) as Obj;
    components(broken as UtopiaPackage).find((c) => c.component === "Scene3D")!.nodes[1].kind = "cone";
    const m = model(broken);
    await expect(generate(m.ai, "A 3D desk lamp")).rejects.toThrow(/Could not build a valid app[\s\S]*cone/);
    expect(m.seen.length).toBe(3); // three tries, no guided fallback
  });
});

describe("utopia.targets: the assistant fills in only what differs", () => {
  it("drops fields equal to what the blocks imply, keeps the rest", () => {
    const tilt = load("moss-marble"), said = { ...tilt, utopia: { ...tilt.utopia, targets: { input: ["tilt", "keyboard"], bestOn: ["tablet", "phone"], orientation: "any" } } } as UtopiaPackage;
    expect(derive(tilt).bestOn).toEqual(["phone", "tablet"]);
    const kept = trimTargets(said).utopia.targets;
    expect(kept).toBeUndefined(); // all of it was implied
    const dash = load("comet-dash");
    expect(trimTargets(dash).utopia.targets).toEqual(dash.utopia.targets); // landscape and bestOn desktop/web differ from the derived value
    expect(trimTargets({ ...dash, utopia: { ...dash.utopia, targets: { ...dash.utopia.targets, orientation: "any" } } } as UtopiaPackage).utopia.targets).toEqual({ bestOn: ["desktop", "web"] });
  });
  it("generate() trims a redundant targets block", async () => {
    const tilt = load("moss-marble"), said = { ...tilt, utopia: { ...tilt.utopia, targets: { bestOn: ["phone", "tablet"] } } };
    expect((await generate(model(said).ai, "A tilt game")).utopia.targets).toBeUndefined();
  });
  it("a VR scene adds the headset, so nothing has to be said", () => expect(derive(load("vr-room")).devices).toContain("headset"));
});

describe("text-to-3D: words → model → download → the app's file → a Scene3D or ARScene node", () => {
  const GLB = (() => { const json = new TextEncoder().encode('{"asset":{"version":"2.0"},"scenes":[]}  '), b = new Uint8Array(20 + json.length), dv = new DataView(b.buffer); b.set([0x67, 0x6c, 0x54, 0x46], 0); dv.setUint32(4, 2, true); dv.setUint32(8, b.length, true); dv.setUint32(12, json.length, true); b.set([0x4a, 0x53, 0x4f, 0x4e], 16); b.set(json, 20); return b; })();
  type Call = { method: string; url: string; auth: string | null; body?: string };
  /** A fake of both services, answering by URL; `polls` "not yet" answers come before the done one. */
  const world = (o: { polls?: number; file?: Uint8Array; fileHost?: string; length?: number; fail?: boolean; provider?: "meshy" | "tripo" } = {}) => {
    const calls: Call[] = [], p = o.provider ?? "meshy";
    let left = o.polls ?? 1;
    const host = o.fileHost ?? (p === "meshy" ? "assets.meshy.ai" : "tripo-data.rg1.data.tripo3d.com");
    const f = (async (url: string, init?: RequestInit) => {
      const u = new URL(url), h = new Headers(init?.headers);
      calls.push({ method: init?.method ?? "GET", url, auth: h.get("authorization"), body: typeof init?.body === "string" ? init.body : undefined });
      const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { "content-type": "application/json" } });
      if (u.host === host) return new Response((o.file ?? GLB) as BodyInit, { headers: o.length ? { "content-length": String(o.length) } : {} });
      if (p === "meshy") {
        if (init?.method === "POST") return json({ result: "task-1" });
        if (left-- > 0) return json({ id: "task-1", status: "IN_PROGRESS" });
        return json(o.fail ? { status: "FAILED" } : { id: "task-1", status: "SUCCEEDED", model_urls: { glb: `https://${host}/m/task-1.glb?Expires=1&Signature=x` } });
      }
      if (init?.method === "POST") return json({ code: 0, data: { task_id: "task-2" } });
      if (left-- > 0) return json({ code: 0, data: { status: "running" } });
      return json({ code: 0, data: o.fail ? { status: "failed" } : { status: "success", output: { model_url: `https://${host}/m/task-2.glb?sig=x` } } });
    }) as typeof fetch;
    const io = { fetch: f, wait: async () => undefined, call: (op: "make" | "status", args: Record<string, unknown>) => callConnector(TEXT_TO_3D[p].api, op, args, { token: "test-key-not-real" }, f) };
    return { calls, io };
  };

  it("the connectors are plain data with no key, and valid", () => {
    for (const p of Object.values(TEXT_TO_3D)) expect(connectorProblems(p.api, p.api.id)).toEqual([]);
    expect(JSON.stringify(TEXT_TO_3D)).not.toMatch(/sk-|token"\s*:|Bearer /);
  });
  it("Meshy: makes, polls, downloads a glb from its own file host, and sends the key only to the API", async () => {
    const w = world({ polls: 2 }), r = await textTo3D("meshy", "a small potted plant", w.io);
    expect(r.ext).toBe("glb");
    expect(r.bytes).toEqual(GLB);
    expect(w.calls.map((c) => `${c.method} ${new URL(c.url).host}${new URL(c.url).pathname}`)).toEqual([
      "POST api.meshy.ai/openapi/v2/text-to-3d", "GET api.meshy.ai/openapi/v2/tasks/task-1", "GET api.meshy.ai/openapi/v2/tasks/task-1", "GET api.meshy.ai/openapi/v2/tasks/task-1", "GET assets.meshy.ai/m/task-1.glb",
    ]);
    expect(JSON.parse(w.calls[0].body!)).toEqual({ prompt: "a small potted plant", should_texture: true, texture_model: expect.stringMatching(/^meshy-/) }); // with a texture and no texture_model Meshy answers 400; `mode` ends in March 2027 (its docs, read 27 December 2026)
    expect(w.calls.filter((c) => c.auth).every((c) => new URL(c.url).host === "api.meshy.ai")).toBe(true);
    expect(w.calls.at(-1)!.auth).toBeNull(); // the download carries no key
  });
  it("Tripo: the same flow", async () => {
    const w = world({ provider: "tripo" }), r = await textTo3D("tripo", "a wooden chair", w.io);
    expect(r.ext).toBe("glb");
    expect(JSON.parse(w.calls[0].body!)).toMatchObject({ prompt: "a wooden chair", model: expect.any(String) });
    expect(w.calls.at(-1)!.auth).toBeNull();
  });
  it("refuses what isn't glTF, what is too big, a foreign file host, a failed task, too many words and a task that never ends", async () => {
    await expect(textTo3D("meshy", "x", world({ file: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }).io)).rejects.toThrow(/isn't a glTF/);
    await expect(textTo3D("meshy", "x", world({ length: MAX_MODEL_BYTES + 1 }).io)).rejects.toThrow(/25 MB/);
    await expect(textTo3D("meshy", "x", world({ file: new Uint8Array(MAX_MODEL_BYTES + 1).fill(0) }).io)).rejects.toThrow(/isn't a glTF|25 MB/);
    await expect(textTo3D("meshy", "x", world({ fileHost: "evil.example.com" }).io)).rejects.toThrow(/own file host/);
    await expect(textTo3D("meshy", "x", world({ fail: true }).io)).rejects.toThrow(/couldn't make that model/);
    await expect(textTo3D("meshy", "x".repeat(801), world().io)).rejects.toThrow(/800 characters/);
    await expect(textTo3D("meshy", "  ", world().io)).rejects.toThrow(/Say what to make/);
    await expect(textTo3D("meshy", "x", { ...world({ polls: 99 }).io, tries: 3 })).rejects.toThrow(/too long/);
    expect(fileHostOk("meshy", "http://assets.meshy.ai/a.glb")).toBe(false);
    expect(fileHostOk("meshy", "https://meshy.ai.evil.com/a.glb")).toBe(false);
    expect(fileHostOk("tripo", "https://cdn.tripo3d.ai/a.glb")).toBe(true);
  });
  it("without the person's key the call says to connect it, and sends nothing", async () => {
    const calls: string[] = [];
    await expect(callConnector(TEXT_TO_3D.meshy.api, "make", { prompt: "x" }, {}, (async (u: string) => (calls.push(u), new Response("{}"))) as never)).rejects.toThrow(/Connect Meshy in Settings/);
    expect(calls).toEqual([]);
  });
  it("only real glTF is a model", () => {
    expect(modelExt(GLB)).toBe("glb");
    expect(modelExt(new TextEncoder().encode('{"asset":{"version":"2.0"},"scenes":[]}'))).toBe("gltf");
    expect(modelExt(new TextEncoder().encode("<html>nope</html>"))).toBeNull();
  });
  it("the app lists the connector and holds the model as its own file: valid for Scene3D and ARScene, then an https link on a declared host", () => {
    const plain = (id: string) => { const p = load(id) as unknown as Obj; delete p.utopia.connectors; p.utopia.permissions = (p.utopia.permissions ?? []).filter((x: string) => x !== "web"); return p as UtopiaPackage; };
    const ar = withConnector(plain("sofa-ar"), "meshy");
    expect(ar.utopia.permissions).toContain("web");
    expect(withConnector(ar, "meshy")).toBe(ar); // once
    const withFile = withModel(ar, "media:f-sofa-in-place-0123456789abcdef.glb");
    expect(check(withFile)).toEqual([]);
    expect(components(withFile).find((c) => c.component === "ARScene")!.nodes.at(-1)).toMatchObject({ kind: "model", src: "media:f-sofa-in-place-0123456789abcdef.glb" });
    const scene = withModel(withConnector(plain("lamp-viewer"), "tripo"), "https://models.example.com/lamp.glb");
    expect(check(scene).join()).toMatch(/isn't in this app's hosts/); // an https model needs its host declared
    scene.utopia.hosts = ["models.example.com"];
    expect(check(scene)).toEqual([]);
    expect(check(withModel(plain("lamp-viewer"), "media:f-desk-lamp-0123456789abcdef.png"))).not.toEqual([]); // glTF only
    expect(() => withModel(plain("spend-bars"), "media:f-x-0123456789abcdef.glb")).toThrow(/No Scene3D or ARScene/);
  });
  it("the shipped plant app holds the connector and no key", () => {
    const app = load("plant-ar");
    expect(app.utopia.connectors).toEqual([TEXT_TO_3D.meshy.api]);
  });
});

describe("a remix shows what it changed", () => {
  it("a tweak that keeps every name is still listed, so the person sees it before approving", async () => {
    const { changes } = await import("@utopia/runtime/about");
    const lamp = load("lamp-viewer"), tweaked = structuredClone(lamp) as UtopiaPackage;
    (tweaked.messages[0] as Obj).createSurface.components.find((c: Obj) => c.id === "title").text = "# Blue lamp";
    expect(changes(lamp, tweaked)).toEqual(["Changes screens: home"]);
    expect(changes(lamp, lamp)).toEqual([]);
  });
});
