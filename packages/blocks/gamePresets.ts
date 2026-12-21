// Card and turn games as data: `game: {"preset": "pairs" | "echo" | "board" | "tap", "symbols": [...]}` expands here into the plain entities, values and rules
// the Game kit already runs (no new engine, no code). Pairs: a shuffled grid, flip two, match or flip back, turns are the score (lower wins).
// Echo: the pads light in a growing sequence, tap them back in order; the score is the rounds completed.
import type { Effect, GameDef, Rule } from "./gameDef";

type J = Record<string, unknown>;
const P = (path: string) => ({ "@path": path });
const C = (name: string, args: J) => ({ "@call": name, args });
const [add, sub, mul, eq, lt, gt, gte, mod] = ["add", "sub", "mul", "eq", "lt", "gt", "gte", "mod"].map((n) => (a: unknown, b: unknown) => C(n, { a, b }));
const all = (...values: unknown[]) => C("and", { values });
const hit = all(C("gt", { a: P("/input/tap"), b: 0 }), lt(C("abs", { a: sub(P("/input/tapX"), P("/self/x")) }), 28), lt(C("abs", { a: sub(P("/input/tapY"), P("/self/y")) }), 28));
/** Effects in lists of at most 32 (the kit's limit), each its own rule that fires once at the start, in order. */
const chunks = (es: Effect[]): Rule[] => Array.from({ length: Math.ceil(es.length / 30) }, (_, i) => ({ when: true, then: es.slice(i * 30, i * 30 + 30) }));
const sym = (s: unknown, i: number) => String((Array.isArray(s) ? s : [])[i] ?? "?");
const COLORS = ["#ef4444", "#22c55e", "#3b82f6", "#eab308", "#a855f7", "#f97316"];

export const PRESETS = ["pairs", "echo", "board", "tap"] as const;
export const PRESET_KEYS = ["preset", "symbols", "cols", "rounds", "rows", "win", "speed", "players", "marks", "bot"] as const;

/** A preset game as the full game it stands for; any other game comes back as given. */
export function expandPreset(def: GameDef & J): GameDef {
  if (def.preset === "pairs") return pairs(def);
  if (def.preset === "echo") return echo(def);
  if (def.preset === "board") return board(def);
  if (def.preset === "tap") return tap(def);
  return def;
}

function pairs(def: GameDef & J): GameDef {
  const p = Math.max(2, Math.min(12, (Array.isArray(def.symbols) ? def.symbols.length : 0) || 6)), n = p * 2, cols = Math.max(2, Math.min(6, Number(def.cols) || 4)), rows = Math.ceil(n / cols);
  const values: J = { open: 0, g1: -1, g2: -1, at: 0, turns: 0, pairs: 0, j: 0, tmp: 0 };
  const entities: J[] = [], deal: Effect[] = [];
  for (let i = 0; i < n; i++) {
    values[`s${i}`] = i;
    entities.push({ id: `f${i}`, tags: ["face"], x: -99, y: -99, w: 52, h: 52, z: 0, sprite: { shape: "glyph", glyph: sym(def.symbols, i % p), fill: "#fff" } });
    entities.push({ id: `c${i}`, tags: ["cover"], x: -99, y: -99, w: 52, h: 52, z: 1, sprite: { shape: "rect", fill: COLORS[i % p % COLORS.length], stroke: "#0f172a" }, values: { g: i % p, up: 0 } });
  }
  for (let t = 0; t < n - 1; t++) {
    deal.push({ set: "/v/j", to: C("randInt", { min: t, max: n - 1 }) } as Effect);
    for (let j = t + 1; j < n; j++) deal.push({ if: eq(P("/v/j"), j), then: [{ set: "/v/tmp", to: P(`/v/s${t}`) }, { set: `/v/s${t}`, to: P(`/v/s${j}`) }, { set: `/v/s${j}`, to: P("/v/tmp") }] } as Effect);
  }
  for (let i = 0; i < n; i++) for (const k of ["f", "c"]) deal.push({ set: `/e/${k}${i}/x`, to: add(30, mul(60, mod(P(`/v/s${i}`), cols))) } as Effect, { set: `/e/${k}${i}/y`, to: add(30, mul(60, C("floor", { a: C("div", { a: P(`/v/s${i}`), b: cols }) }))) } as Effect);
  const rules: Rule[] = [
    ...chunks(deal),
    { every: "tick", for: "cover", if: all(hit, eq(P("/self/v/up"), 0), lt(P("/v/open"), 2)), then: [
      { set: "/self/v/up", to: 1 }, { set: "/self/w", to: 0 }, { inc: "/v/open" }, { sound: "flip" },
      { if: eq(P("/v/open"), 1), then: [{ set: "/v/g1", to: P("/self/v/g") }], else: [{ set: "/v/g2", to: P("/self/v/g") }, { set: "/v/at", to: P("/time") }, { inc: "/v/turns" }, { set: "/score", to: P("/v/turns") }] },
    ] },
    { every: "tick", for: "cover", if: all(eq(P("/v/open"), 2), gte(sub(P("/time"), P("/v/at")), 0.7), eq(P("/self/v/up"), 1)), then: [
      { if: eq(P("/v/g1"), P("/v/g2")), then: [{ set: "/self/v/up", to: 2 }], else: [{ set: "/self/v/up", to: 0 }, { set: "/self/w", to: 52 }] },
    ] },
    { every: "tick", if: all(eq(P("/v/open"), 2), gte(sub(P("/time"), P("/v/at")), 0.7)), then: [
      { if: eq(P("/v/g1"), P("/v/g2")), then: [{ inc: "/v/pairs" }, { sound: "match" }] }, { set: "/v/open", to: 0 },
    ] },
    { when: gte(P("/v/pairs"), p), then: [{ win: true }] },
  ];
  return { preset: def.preset, seed: def.seed, world: { w: cols * 60, h: rows * 60, background: "#e2e8f0" }, values, entities, rules, input: [{ from: "tap", to: "tap" }], sounds: { flip: { hz: 520, ms: 50 }, match: { hz: 880, ms: 120 } } } as GameDef;
}

function echo(def: GameDef & J): GameDef {
  const k = Math.max(2, Math.min(6, (Array.isArray(def.symbols) ? def.symbols.length : 0) || 4)), r = Math.max(2, Math.min(12, Number(def.rounds) || 6));
  const values: J = { len: 1, pos: 0, phase: 0, show: 0, gap: 0, lit: -1, exp: -1 }, entities: J[] = [], start: Effect[] = [], seq: Effect[] = [], expect: Effect[] = [];
  for (let i = 0; i < k; i++) entities.push({ id: `p${i}`, tags: ["pad"], x: 30 + 60 * (i % 3), y: 30 + 60 * Math.floor(i / 3), w: 52, h: 52, sprite: { shape: "rect", fill: COLORS[i % COLORS.length], stroke: "#0f172a", glyph: sym(def.symbols, i) }, values: { k: i } });
  for (let i = 0; i < r; i++) {
    values[`q${i}`] = 0; start.push({ set: `/v/q${i}`, to: C("randInt", { min: 0, max: k - 1 }) } as Effect);
    seq.push({ if: eq(P("/v/show"), i), then: [{ set: "/v/lit", to: P(`/v/q${i}`) }] } as Effect);
    expect.push({ if: eq(P("/v/pos"), i), then: [{ set: "/v/exp", to: P(`/v/q${i}`) }] } as Effect);
  }
  const rules: Rule[] = [
    ...chunks(start),
    { every: 0.45, if: all(eq(P("/v/phase"), 0)), then: [
      { if: eq(P("/v/gap"), 0), then: [...seq, { inc: "/v/show" }, { set: "/v/gap", to: 1 }, { sound: "pad" }], else: [{ set: "/v/lit", to: -1 }, { set: "/v/gap", to: 0 }, { if: gte(P("/v/show"), P("/v/len")), then: [{ set: "/v/phase", to: 1 }, { set: "/v/pos", to: 0 }] }] },
    ] },
    { every: 0.3, if: eq(P("/v/phase"), 1), then: [{ set: "/v/lit", to: -1 }] },
    { every: "tick", for: "pad", then: [{ set: "/self/w", to: C("if", { condition: eq(P("/self/v/k"), P("/v/lit")), then: 64, else: 52 }) }] },
    { every: "tick", for: "pad", if: all(hit, eq(P("/v/phase"), 1)), then: [
      ...expect, { set: "/v/lit", to: P("/self/v/k") }, { sound: "pad" },
      { if: eq(P("/self/v/k"), P("/v/exp")), then: [{ inc: "/v/pos" }, { if: eq(P("/v/pos"), P("/v/len")), then: [{ set: "/score", to: P("/v/len") }, { inc: "/v/len" }, { set: "/v/phase", to: 0 }, { set: "/v/show", to: 0 }, { set: "/v/gap", to: 0 }, { if: gt(P("/v/len"), r), then: [{ win: true }] }] }], else: [{ lose: true }] },
    ] },
  ];
  return { preset: def.preset, seed: def.seed, world: { w: 180, h: 60 * Math.ceil(k / 3), background: "#0f172a" }, values, entities, rules, input: [{ from: "tap", to: "tap" }], sounds: { pad: { hz: 440, ms: 120 } } } as GameDef;
}

/** Whack-a-mole: one mole jumps to a random hole on a cols x rows grid (2..4 each) every `speed` seconds (default 0.8); tapping it scores and moves it; `win` hits (default 10) wins. */
function tap(def: GameDef & J): GameDef {
  const cl = (v: unknown, lo: number, hi: number, d: number) => Math.max(lo, Math.min(hi, Math.floor(Number(v)) || d));
  const cols = cl(def.cols, 2, 4, 3), rows = cl(def.rows, 2, 4, cols), n = rows * cols, goal = cl(def.win, 1, 99, 10), every = Math.max(0.3, Math.min(3, Number(def.speed) || 0.8));
  const at = (i: number) => ({ x: 30 + 60 * (i % cols), y: 30 + 60 * Math.floor(i / cols) });
  const entities: J[] = Array.from({ length: n }, (_, i) => ({ id: `h${i}`, tags: ["hole"], ...at(i), w: 52, h: 52, z: 0, sprite: { shape: "rect", fill: "#1e293b", stroke: "#475569" } }));
  entities.push({ id: "mole", tags: ["mole"], ...at(0), w: 44, h: 44, z: 1, sprite: { shape: "glyph", glyph: sym(def.symbols, 0) === "?" ? "M" : sym(def.symbols, 0), fill: "#a16207" } });
  const place = Array.from({ length: n }, (_, i) => ({ if: eq(P("/v/h"), i), then: [{ set: "/self/x", to: at(i).x }, { set: "/self/y", to: at(i).y }] }) as Effect);
  const jump: Effect[] = [{ set: "/v/h", to: C("randInt", { min: 0, max: n - 1 }) } as Effect, ...place];
  const rules: Rule[] = [
    { every, for: "mole", then: jump },
    { every: "tick", for: "mole", if: hit, then: [{ inc: "/score" }, { sound: "hit" }, ...jump, { if: gte(P("/score"), goal), then: [{ win: true }] }] },
  ];
  return { preset: def.preset, seed: def.seed, world: { w: 60 * cols, h: 60 * rows, background: "#0f172a" }, values: { h: 0 }, entities, rules, input: [{ from: "tap", to: "tap" }], sounds: { hit: { hz: 520, ms: 80 } } } as GameDef;
}

/** Noughts-and-crosses family on a rows x cols board (2..4 each, so at most 16 cells and 64 rules): `win` in a row, vs a random bot or two players. */
function board(def: GameDef & J): GameDef {
  const cl = (v: unknown, lo: number, hi: number, d: number) => Math.max(lo, Math.min(hi, Math.floor(Number(v)) || d));
  const cols = cl(def.cols, 2, 4, 3), rows = cl(def.rows, 2, 4, cols), win = cl(def.win, 2, Math.max(rows, cols), Math.min(3, Math.max(rows, cols))), n = rows * cols, two = def.players === "two";
  const marks = [0, 1].map((i) => (Array.isArray(def.marks) && def.marks[i] ? String(def.marks[i]) : ["X", "O"][i]));
  const values: J = { turn: 1, over: 0, moves: 0, pick: 0, prio: 0 }, entities: J[] = [];
  const at = (i: number) => ({ x: 30 + 60 * (i % cols), y: 30 + 60 * Math.floor(i / cols) });
  for (let i = 0; i < n; i++) {
    values[`s${i}`] = 0;
    entities.push({ id: `b${i}`, tags: ["cell"], ...at(i), w: 56, h: 56, z: 0, sprite: { shape: "rect", fill: "#1e293b", stroke: "#475569" } });
    for (const [k, m] of [["x", 0], ["o", 1]] as const) entities.push({ id: `${k}${i}`, tags: ["mark"], x: -99, y: -99, w: 40, h: 40, z: 1, sprite: { shape: "glyph", glyph: marks[m], fill: m ? "#facc15" : "#38bdf8" } });
  }
  const spot = (i: number) => all(lt(C("abs", { a: sub(P("/input/tapX"), at(i).x) }), 28), lt(C("abs", { a: sub(P("/input/tapY"), at(i).y) }), 28));
  const rules: Rule[] = [];
  for (let i = 0; i < n; i++) {
    const turn = two ? C("gt", { a: P("/input/tap"), b: 0 }) : all(C("gt", { a: P("/input/tap"), b: 0 }), eq(P("/v/turn"), 1));
    rules.push({ every: "tick", if: all(eq(P("/v/over"), 0), eq(P(`/v/s${i}`), 0), C("or", { values: [all(turn, spot(i)), all(!two ? eq(P("/v/turn"), 2) : false, eq(P("/v/pick"), i))] })), then: [
      { set: `/v/s${i}`, to: P("/v/turn") }, { inc: "/v/moves" },
      { if: eq(P("/v/turn"), 1), then: [{ set: `/e/x${i}/x`, to: at(i).x }, { set: `/e/x${i}/y`, to: at(i).y }], else: [{ set: `/e/o${i}/x`, to: at(i).x }, { set: `/e/o${i}/y`, to: at(i).y }] },
      { set: "/v/turn", to: sub(3, P("/v/turn")) }, { sound: "put" },
    ] });
  }
  const greedy = !two && def.bot === "greedy";
  if (!two) rules.push({ every: "tick", if: all(eq(P("/v/over"), 0), eq(P("/v/turn"), 2)), then: [{ set: "/v/pick", to: C("randInt", { min: 0, max: n - 1 }) }, { set: "/v/prio", to: 0 }] });
  /** Greedy bot: a line one short of full with an empty cell steers the pick there; blocking X (prio 1) yields to its own win (prio 2). */
  const steers: Effect[] = [], steer = (cells: number[]) => greedy && steers.push(...cells.flatMap((j) => [1, 2].map((m) => ({ if: all(lt(P("/v/prio"), m), eq(P(`/v/s${j}`), 0), ...cells.filter((k) => k !== j).map((k) => eq(P(`/v/s${k}`), m))), then: [{ set: "/v/pick", to: j }, { set: "/v/prio", to: m }] }) as Effect)));
  const line = (cells: number[]) => { steer(cells); rules.push({ every: "tick", if: all(eq(P("/v/over"), 0), gt(P(`/v/s${cells[0]}`), 0), ...cells.slice(1).map((c) => eq(P(`/v/s${cells[0]}`), P(`/v/s${c}`)))), then: [
    { set: "/v/over", to: 1 }, { if: eq(P(`/v/s${cells[0]}`), 1), then: [{ set: "/score", to: 3 }, { sound: "win" }, { win: true }], else: [{ set: "/score", to: two ? 3 : 0 }, { lose: true }] },
  ] }); };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const er = r + dr * (win - 1), ec = c + dc * (win - 1);
    if (er < rows && ec >= 0 && ec < cols) line(Array.from({ length: win }, (_, k) => (r + dr * k) * cols + c + dc * k));
  }
  for (let i = 0; i < steers.length; i += 30) rules.push({ every: "tick", if: all(eq(P("/v/over"), 0), eq(P("/v/turn"), 2)), then: steers.slice(i, i + 30) });
  rules.push({ every: "tick", if: all(eq(P("/v/over"), 0), gte(P("/v/moves"), n)), then: [{ set: "/v/over", to: 1 }, { set: "/score", to: 1 }, { lose: true }] });
  return { preset: def.preset, seed: def.seed, world: { w: cols * 60, h: rows * 60, background: "#0f172a" }, values, entities, rules, input: [{ from: "tap", to: "tap" }], sounds: { put: { hz: 330, ms: 60 }, win: { hz: 880, ms: 200 } } } as GameDef;
}
