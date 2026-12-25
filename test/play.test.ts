// The play families (scripts/lib/play.ts): a story and a quest run end to end through the real runtime, offline, with every step kept.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";
import { forgePlay, type PlaySpec } from "../scripts/lib/play";
import { withPresets } from "@utopia/runtime/presets";
import { compile, fullFiles, presetFiles } from "../scripts/lib/catalog";

const catalog = withPresets(fullFiles().map((f) => f.pkg), presetFiles().map((p) => p.preset)).map(compile);
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v);
// SPEC3 marks compiled apps with utopia["x-utopia-generated"]; the forge output has no mark.
const withoutMark = (p: UtopiaPackage): unknown => { const { "x-utopia-generated": _m, ...u } = p.utopia as Record<string, unknown>, { tests: _t, ...rest } = p as unknown as Record<string, unknown>; return { ...rest, utopia: u }; /* tests are generated from the data schema (ADR 0109), not from the play spec */ };
const load = (id: string) => catalog.find((p) => p.utopia.id === id)!;
const top = readFileSync("specs/play-1.jsonl", "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as PlaySpec);
const specs = top.flatMap(({ variants = [], ...b }) => [b, ...variants.map((v) => ({ ...b, ...v }))]) as PlaySpec[];
const ev = (name: string, context: Record<string, unknown> = {}) => ({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } }) as never;
const make = (id: string, saved?: Record<string, unknown>, natives: Record<string, unknown> = {}) => {
  const toasts: string[] = [], shared: { name: string; text: string }[] = [];
  const rt = new AppRuntime(load(id), saved as never, { toast: (m) => toasts.push(m), native: async (k, a) => { if (k === "shareFile") shared.push(a as never); return natives[k] ?? null; } });
  return { rt, toasts, shared, d: () => rt.data as Record<string, any> };
};
const begin = async (m: ReturnType<typeof make>, players = "Ann, Ben") => { m.rt.write("/draft/name", "Test"); m.rt.write("/draft/players", players); await m.rt.onAction(ev("start")); };

describe("every play app", () => {
  for (const s of specs) it(`${s.id}: valid, lint-clean, in step with its spec, with a session block`, () => {
    const p = load(s.id);
    expect(check(p)).toEqual([]);
    expect(lint(p)).toEqual([]);
    expect(sorted(withoutMark(p))).toEqual(sorted(forgePlay(s))); // the `utopia` block's key order is the converter's, the content is the spec's
    expect(p.utopia.session?.phases.length).toBeGreaterThan(0);
  });
  it("story choices lead to scenes that exist, and a quest's needs name real clues", () => {
    for (const s of specs) {
      const ids = new Set([...(s.scenes ?? []), ...(s.clues ?? [])].map((x) => x.id));
      for (const c of (s.scenes ?? []).flatMap((x) => x.choices ?? [])) expect(ids.has(c.to), `${s.id}: ${c.label} → ${c.to}`).toBe(true);
      for (const c of s.clues ?? []) for (const n of (c.needs ?? "").split(",").filter(Boolean)) expect(ids.has(n), `${s.id}: ${c.id} needs ${n}`).toBe(true);
    }
  });
});

describe("branching story", () => {
  it("choices change later scenes and choices, turns pass between players, every step is kept", async () => {
    const m = make("story-branching");
    await begin(m, "Ann, Ben");
    expect(m.d().view.s).toMatchObject({ player: "Ann", step: 0 });
    expect(m.d().view.scene.id).toBe("a1");
    await m.rt.onAction(ev("choose", { to: "a2", gives: "lantern" })); // Ann takes the lantern
    expect(m.d().view.s).toMatchObject({ player: "Ben", step: 1 });
    expect(m.d().view.scene.id).toBe("a2");
    expect(m.d().view.text).toMatch(/glows warm/); // the flag changed the scene's text
    await m.rt.onAction(ev("choose", { to: "a4", gives: "" }));
    expect(m.d().view.opts.map((o: { to: string }) => o.to).sort()).toEqual(["a3", "a5"]); // "offer the lantern back" needs the flag, which is held
    expect(m.d().moves).toHaveLength(2);
  });
  it("without the flag, the gated choice and the changed text are absent", async () => {
    const m = make("story-branching");
    await begin(m, "Me");
    await m.rt.onAction(ev("choose", { to: "a3", gives: "" }));
    await m.rt.onAction(ev("choose", { to: "a1", gives: "" }));
    await m.rt.onAction(ev("choose", { to: "a2", gives: "" })); // went to the cellar without the lantern
    expect(m.d().view.text).toMatch(/cold draught/);
    await m.rt.onAction(ev("choose", { to: "a4", gives: "" }));
    expect(m.d().view.opts.map((o: { to: string }) => o.to)).toEqual(["a5"]);
  });
  it("looking back changes nothing; choosing while looking back is refused; branching keeps the first session", async () => {
    const m = make("story-branching");
    await begin(m, "Me");
    for (const to of ["a2", "a4"]) await m.rt.onAction(ev("choose", { to, gives: to === "a2" ? "lantern" : "" }));
    await m.rt.onAction(ev("view", { n: 1 }));
    expect(m.d().view.scene.id).toBe("a2");
    expect(m.d().view.past).toBe(true);
    await m.rt.onAction(ev("choose", { to: "a3", gives: "" }));
    expect(m.d().moves).toHaveLength(2);
    expect(m.toasts.at(-1)).toMatch(/Back to now/);
    await m.rt.onAction(ev("branch"));
    expect(m.d().sessions).toHaveLength(2);
    expect(m.d().moves).toHaveLength(3); // 2 of the first, 1 copied up to step 1
    expect(m.d().moves.filter((x: { sid: string }) => x.sid === m.d().ui.sid)).toHaveLength(1);
    await m.rt.onAction(ev("now"));
    expect(m.d().view.s.step).toBe(1);
  });
  it("resumes exactly from saved data, and replays the same", async () => {
    const m = make("story-mystery");
    await begin(m, "Ann, Ben");
    for (const [to, gives] of [["m3", "window"], ["m4", "paws"], ["m5", ""]]) await m.rt.onAction(ev("choose", { to, gives }));
    const saved = JSON.parse(JSON.stringify(m.d()));
    const again = make("story-mystery", saved);
    expect(again.d().view.s).toEqual(m.d().view.s);
    expect(again.d().view.scene.id).toBe("m5");
    expect(again.d().view.opts.map((o: { to: string }) => o.to).sort()).toEqual(["m6", "m7"]); // the paws flag opens the accusation
  });
  it("authoring adds a scene and a choice, and edits one; removing a scene does not touch the moves", async () => {
    const m = make("story-branching");
    m.rt.write("/draft/sc", { title: "New", text: "Hello", alt: "", altIf: "" });
    await m.rt.onAction(ev("saveScene"));
    const sc = m.d().scenes.at(-1);
    expect(sc).toMatchObject({ title: "New", text: "Hello" });
    await m.rt.onAction(ev("editScene", { id: sc.id }));
    m.rt.write("/draft/sc/text", "Changed");
    await m.rt.onAction(ev("saveScene"));
    expect(m.d().scenes.find((x: { id: string }) => x.id === sc.id).text).toBe("Changed");
    expect(m.d().scenes).toHaveLength(6);
    m.rt.write("/draft/ch", { scene: ["a1"], label: "Go new", to: [sc.id], gives: "", needs: "" });
    await m.rt.onAction(ev("saveChoice"));
    expect(m.d().choices.at(-1)).toMatchObject({ scene: "a1", to: sc.id, label: "Go new" });
    await begin(m, "Me");
    await m.rt.onAction(ev("choose", { to: "a3", gives: "" }));
    await m.rt.onAction(ev("delScene", { id: "a3" }));
    expect(m.d().moves).toHaveLength(1);
  });
  it("exports every session and every step as JSON lines", async () => {
    const m = make("story-training");
    await begin(m, "Me");
    await m.rt.onAction(ev("choose", { to: "t2", gives: "listened" }));
    await m.rt.onAction(ev("exportOne"));
    await m.rt.onAction(ev("exportAll"));
    const [one, all] = m.shared.map((x) => x.text.split("\n").map((l) => JSON.parse(l)));
    expect(one).toHaveLength(2);
    expect(all).toHaveLength(2);
    expect(m.shared[0].name).toBe("story-training-session.jsonl");
  });
});

describe("cooperative quest", () => {
  it("a QR code finds a clue, locked clues open after their prerequisites, progress and contributions are shared", async () => {
    const m = make("quest-museum");
    await begin(m, "Ann, Ben");
    expect(m.d().view.todo.map((c: { id: string }) => c.id)).toEqual(["c1", "c2"]); // c3 and c4 are locked
    m.rt.write("/draft/code", "MUSEUM-3");
    await m.rt.onAction(ev("found"));
    expect(m.toasts.at(-1)).toMatch(/No clue waiting/);
    m.rt.write("/draft/code", "MUSEUM-1");
    await m.rt.onAction(ev("found"));
    expect(m.d().view).toMatchObject({ nfound: 1, points: 1 });
    expect(m.d().view.todo.map((c: { id: string }) => c.id)).toEqual(["c2", "c3"]);
    m.rt.write("/ui/meSel", ["Ben"]);
    m.rt.write("/draft/code", "MUSEUM-2");
    await m.rt.onAction(ev("found"));
    m.rt.write("/draft/code", "MUSEUM-1"); // the same clue twice: nothing new to find
    await m.rt.onAction(ev("found"));
    expect(m.d().view.nfound).toBe(2);
    expect(m.d().view.by).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Ann" }), expect.objectContaining({ label: "Ben" })]));
  });
  it("a photo finds a clue with no code, and the team finishes", async () => {
    const m = make("quest-neighbourhood", undefined, { pickImage: "file:///walk/door.jpg" });
    await begin(m, "Team");
    await m.rt.onAction(ev("photo", { id: "n2" }));
    expect(m.d().view.found.map((c: { id: string }) => c.id)).toEqual(["n2"]);
    expect(m.d().moves[0].data).toBe("file:///walk/door.jpg");
    for (const code of ["WALK-1", "WALK-3"]) { m.rt.write("/draft/code", code); await m.rt.onAction(ev("found")); }
    m.rt.write("/draft/code", "WALK-4");
    await m.rt.onAction(ev("found"));
    expect(m.d().view.won).toBe(true);
    expect(m.d().view.points).toBe(7);
  });
  it("two devices that each found a clue offline merge to the same state, in any order", () => {
    const base = make("quest-museum");
    const rows = [
      { id: "g1-1-Ann", sid: "g1", n: 1, by: "Ann", type: "c1", data: "MUSEUM-1" },
      { id: "g1-1-Ben", sid: "g1", n: 1, by: "Ben", type: "c2", data: "MUSEUM-2" },
    ];
    const open = (moves: unknown[]) => make("quest-museum", { ...base.d(), sessions: [{ id: "g1", name: "T", seed: "1", players: "Ann, Ben" }], moves, ui: { sid: "g1", at: "", meSel: [] } }).d().view.s;
    expect(open(rows)).toEqual(open([...rows].reverse()));
    expect(open(rows).tags).toEqual({ c1: 1, c2: 1 });
  });
});

describe("caption battle", () => {
  const as = (m: ReturnType<typeof make>, who: string) => m.rt.write("/ui/meSel", [who]);
  const say = async (m: ReturnType<typeof make>, who: string, text: string) => { as(m, who); m.rt.write("/draft/cap", text); await m.rt.onAction(ev("caption")); };
  it("secret captions, then votes (not for yourself), then the reveal and the next round", async () => {
    const m = make("party-caption-battle");
    await begin(m, "Ann, Ben, Cy");
    expect(m.d().view.s).toMatchObject({ phase: "write", waiting: ["Ann", "Ben", "Cy"] });
    expect(m.d().view.prompt.text).toMatch(/^Caption this/);
    const prompt = m.d().view.prompt.id;
    await say(m, "Ben", "b");
    await say(m, "Ann", "a");
    expect(m.d().view.shown).toEqual([]); // nothing is shown before the reveal
    expect(m.d().view.ballot).toEqual([]);
    await say(m, "Cy", "c");
    expect(m.d().view.s.phase).toBe("vote");
    expect(m.d().view.ballot.map((x: { data: string }) => x.data).sort()).toEqual(["a", "b", "c"]);
    as(m, "Ann");
    await m.rt.onAction(ev("vote", { for: "Ann" }));
    expect(m.toasts.at(-1)).toBe("Not for yourself");
    for (const [who, for_] of [["Ann", "Ben"], ["Ben", "Cy"], ["Cy", "Ben"]]) { as(m, who); await m.rt.onAction(ev("vote", { for: for_ })); }
    expect(m.d().view.s.phase).toBe("reveal");
    expect(m.d().view.shown.map((x: { by: string }) => x.by).sort()).toEqual(["Ann", "Ben", "Cy"]);
    expect(m.d().view.tally).toEqual(expect.arrayContaining([{ label: "Ben", value: 2 }]));
    await m.rt.onAction(ev("next"));
    expect(m.d().view.s).toMatchObject({ round: 2, phase: "write" });
    expect(m.d().view.prompt.id).toBeDefined();
    expect(prompt).toBeDefined();
    expect(m.d().view.score[0]).toMatchObject({ label: "Ben", value: 2 });
  });
  it("a caption outside the writing phase is refused, and the same seed always gives the same prompts", async () => {
    const a = make("party-caption-battle"), b = make("party-caption-battle");
    for (const m of [a, b]) { await begin(m, "Ann, Ben, Cy"); m.rt.write("/sessions", [{ ...m.d().sessions[0], id: "x", seed: "42" }]); m.rt.write("/ui/sid", "x"); }
    expect(a.d().view.prompt).toEqual(b.d().view.prompt);
    for (const w of ["Ann", "Ben", "Cy"]) await say(a, w, "x");
    as(a, "Ann"); a.rt.write("/draft/cap", "late");
    await a.rt.onAction(ev("caption"));
    expect(a.toasts.at(-1)).toMatch(/writing phase/);
  });
});

describe("a move the session would refuse", () => {
  const act = async (m: ReturnType<typeof make>, who: string, path: string, value: string, name: string) => { m.rt.write("/ui/meSel", [who]); m.rt.write(path, value); await m.rt.onAction(ev(name)); };
  const cap = (m: ReturnType<typeof make>, who: string, text: string) => act(m, who, "/draft/cap", text, "caption");
  it("an accepted caption clears the box; a second one from the same player keeps its text, says why and adds nothing", async () => {
    const m = make("party-caption-battle");
    await begin(m, "Ann, Ben, Cy");
    await cap(m, "Ann", "first");
    expect(m.d().draft.cap).toBe("");
    await cap(m, "Ann", "second");
    expect(m.d().draft.cap).toBe("second");
    expect(m.toasts.at(-1)).toMatch(/^Not sent/);
    expect(m.d().moves.map((x: { data: string }) => x.data)).toEqual(["first"]);
  });
  it("a caption from a name that is not playing keeps its text", async () => {
    const m = make("party-caption-battle");
    await begin(m, "Ann, Ben, Cy");
    await cap(m, "Zed", "mine");
    expect(m.d().draft.cap).toBe("mine");
    expect(m.d().moves ?? []).toEqual([]);
  });
  it("a caption already sent from another device, arriving late, is not sent again", async () => {
    const m = make("party-caption-battle");
    await begin(m, "Ann, Ben, Cy");
    const sid = m.d().ui.sid;
    m.rt.write("/moves", [{ id: `${sid}-1-Ann`, sid, n: 1, by: "Ann", type: "caption", data: "from the other phone" }]);
    await cap(m, "Ann", "again");
    expect(m.d().draft.cap).toBe("again");
    expect(m.d().moves).toHaveLength(1);
  });
  it("a code from a name that is not in the hunt is kept", async () => {
    const m = make("quest-museum");
    await begin(m, "Ann, Ben");
    const clue = m.d().view.todo.find((c: { code: string }) => c.code);
    await act(m, "Zed", "/draft/code", clue.code, "found");
    expect(m.d().draft.code).toBe(clue.code);
    expect(m.toasts.at(-1)).toMatch(/^Not added/);
    expect(m.d().moves ?? []).toEqual([]);
    await act(m, "Ann", "/draft/code", clue.code, "found");
    expect(m.d().draft.code).toBe("");
    expect(m.d().moves).toHaveLength(1);
  });
});
