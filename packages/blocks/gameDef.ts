// The Game component (packages/kit/capabilities/game/renderer.tsx) as data: its JSON contract, the fix-it checks, input mapping and the picture of one frame. The pure half: no React, no physics library,
// so check() and the app's tests load it cheaply. The engine (rules, physics, the fixed timestep) is game.ts. Apps never carry code (ADR 0021): a rule is an expression the shell's evaluator runs, and
// only the functions in GAME_FUNCTIONS (plus the game's own `functions`) are callable.
import { b64 } from "@utopia/util/bytes";
import type { Cmd } from "./draw";
import { expandPreset, PRESET_KEYS, PRESETS } from "./gamePresets";
import { isObj } from "@utopia/util/obj";


type Obj = Record<string, unknown>;

/** The built-in functions a rule may call (all pure; `rand` and `randInt` draw from the game's seed so a replay comes out the same). Everything else is refused. */
export const GAME_FUNCTIONS = [
  "and", "or", "not", "eq", "neq", "gt", "lt", "add", "sub", "mul", "div", "round", "percent", "length", "count", "sum", "avg", "min", "max", "filter", "exclude", "take", "first", "find", "pluck", "isEmpty", "if", "join", "concat", "sort",
  "gte", "lte", "mod", "abs", "floor", "ceil", "sqrt", "sin", "cos", "atan2", "pow", "clamp", "mix", "dist", "sign", "lo", "hi", "rand", "randInt",
] as const;
const TOP = ["seed", "world", "values", "entities", "templates", "levels", "rules", "input", "sounds", "functions", ...PRESET_KEYS] as const;
const SHAPES = ["rect", "circle", "glyph", "path", "svg", "image"] as const;
const BODIES = ["static", "dynamic", "kinematic"] as const;
const VERBS = ["set", "inc", "spawn", "remove", "sound", "score", "win", "lose", "level", "if"] as const;
const VERB_KEYS: Record<(typeof VERBS)[number], string[]> = { set: ["to"], inc: ["by"], spawn: ["with", "count"], remove: [], sound: [], score: [], win: [], lose: [], level: [], if: ["then", "else"] };
const ROOTS = ["v", "self", "a", "b", "e", "tag", "n", "input", "score", "level", "time", "tick", "dt", "world"] as const;
export const LIMITS = { entities: 300, rules: 64, bindings: 32, levels: 32, sounds: 32, effects: 32 } as const;
const SOURCE = /^(tap|drag|swipe:(left|right|up|down)|tilt:[xy]|key:.+|pad:(button|axis):\d+)$/;
const WRITABLE = /^\/(v\/[\w-]+|(self|a|b)(\/.+)?|e\/[\w-]+\/.+|score|level)$/;

export type Sprite = { shape?: string; fill?: string; stroke?: string; width?: number; glyph?: string; size?: number; d?: string; svg?: string; url?: string; opacity?: number };
type BodyDef = { type?: string; sensor?: boolean; bounce?: number; friction?: number; density?: number; fixedRotation?: boolean; gravityScale?: number; bullet?: boolean; shape?: "box" | "circle" };
export type EntityDef = { id?: string; tags?: string[]; sprite?: Sprite; x?: unknown; y?: unknown; vx?: unknown; vy?: unknown; w?: unknown; h?: unknown; angle?: unknown; z?: unknown; body?: BodyDef; values?: Obj; label?: string };
export type Effect = Obj;
export type Rule = { every?: "tick" | number; on?: "collide" | "input"; when?: unknown; tags?: [string, string]; name?: string; for?: string; if?: unknown; then: Effect[] };
export type Binding = { from: string; to: string; scale?: number; dead?: number };
export type Tone = { hz: number; ms: number; wave?: "sine" | "square" | "triangle"; vol?: number };
type Level = { name?: string; entities?: EntityDef[]; values?: Obj; world?: Obj };
export type GameDef = {
  seed?: number; world?: { w?: number; h?: number; background?: string; gravity?: [number, number]; walls?: boolean; camera?: { follow?: string; lerp?: number } };
  values?: Obj; entities?: EntityDef[]; templates?: Record<string, EntityDef>; levels?: Level[]; rules?: Rule[]; input?: Binding[];
  sounds?: Record<string, Tone | { uri: string }>; functions?: Record<string, unknown>; preset?: "pairs" | "echo" | "board" | "tap"; symbols?: string[]; cols?: number; rounds?: number; rows?: number; win?: number; speed?: number; players?: "bot" | "two"; bot?: "random" | "greedy"; marks?: string[];
};

type Suggest = (key: string, known: readonly string[]) => string;
const plain: Suggest = (_k, known) => `use ${known.join(", ")}`;
const exprWords = (v: unknown): string => JSON.stringify(v)?.slice(0, 40) ?? "nothing";

/** Every problem in a `game` block, each saying where it is and how to fix it (the AI repairs its own output from these). */
export function gameProblems(g: unknown, suggest: Suggest = plain): string[] {
  const out: string[] = [];
  if (!isObj(g)) return ["game: must be an object like {world, entities, rules, input}"];
  const def = expandPreset(g as GameDef & Obj) as GameDef & Obj;
  if ((g as Obj).preset !== undefined && !(PRESETS as readonly unknown[]).includes((g as Obj).preset)) out.push(`preset: use ${PRESETS.join(" or ")}`);
  for (const k of Object.keys(def)) (TOP as readonly string[]).includes(k) || out.push(`game: unknown key "${k}"; ${suggest(k, TOP)}. A game is data: there is no code, script or eval`);
  const values = isObj(def.values) ? Object.keys(def.values) : [], fns = isObj(def.functions) ? Object.keys(def.functions) : [], sounds = isObj(def.sounds) ? Object.keys(def.sounds) : [];
  const templates = isObj(def.templates) ? Object.keys(def.templates) : [];
  const binds = Array.isArray(def.input) ? def.input : [], inputs = new Set(binds.flatMap((b) => (isObj(b) && typeof b.to === "string" ? [b.to] : [])));
  const lists = [def.entities, ...(Array.isArray(def.levels) ? def.levels.map((l) => (isObj(l) ? l.entities : undefined)) : []), isObj(def.templates) ? Object.values(def.templates) : undefined];
  const ents = lists.flatMap((l) => (Array.isArray(l) ? l : []));
  const tags = new Set<string>(ents.flatMap((e) => (isObj(e) && Array.isArray(e.tags) ? e.tags.map(String) : [])));
  const spawned = (v: unknown): void => { if (Array.isArray(v)) v.forEach(spawned); else if (isObj(v)) { if (isObj(v.spawn) && Array.isArray(v.spawn.tags)) v.spawn.tags.forEach((t) => tags.add(String(t))); Object.values(v).forEach(spawned); } };
  spawned(def.rules);

  const expr = (v: unknown, at: string, self = true): void => {
    if (Array.isArray(v)) return v.forEach((x, i) => expr(x, `${at}[${i}]`, self));
    if (!isObj(v)) return;
    if ("@call" in v) {
      const n = v["@call"];
      if (typeof n !== "string") out.push(`${at}: @call must be a function name`);
      else if (!(GAME_FUNCTIONS as readonly string[]).includes(n) && !fns.includes(n)) out.push(`${at}: unknown function "${n}": a game has no code, only ${GAME_FUNCTIONS.join(", ")} and the game's own "functions"; ${suggest(n, [...GAME_FUNCTIONS, ...fns])}`);
      if (v.args !== undefined && !isObj(v.args)) out.push(`${at}: args must be an object like {"a": 1, "b": 2}`);
      return expr(v.args, `${at}.args`, self);
    }
    if ("@path" in v) {
      const p = v["@path"];
      if (typeof p !== "string" || !p.startsWith("/")) return void out.push(`${at}: @path must be a path like "/v/lives" or "/self/x", not ${exprWords(p)}`);
      const [root, name] = p.slice(1).split("/");
      if (!(ROOTS as readonly string[]).includes(root)) return void out.push(`${at}: path ${p} starts with an unknown "${root}"; ${suggest(root, ROOTS)}`);
      if (root === "v" && name && !values.includes(name)) out.push(`${at}: no game value "${name}"; ${values.length ? suggest(name, values) : 'declare it in "values"'}`);
      if (root === "input" && name && !inputs.has(name.replace(/[XY]$/, "")) && !inputs.has(name)) out.push(`${at}: unknown input "${name}"; ${inputs.size ? `use ${[...inputs].join(", ")}` : 'bind one in "input", like {"from": "tap", "to": "tap"}'}`);
      if (root === "self" && !self) out.push(`${at}: /self is only there in a rule with "for": "<tag>", on collide use /a and /b`);
      return;
    }
    Object.entries(v).forEach(([k, x]) => expr(x, `${at}.${k}`, self));
  };
  const tag = (t: unknown, at: string) => { if (typeof t !== "string" || !tags.has(t)) out.push(`${at}: no entity has the tag ${exprWords(t)}${tags.size ? `; ${suggest(String(t), [...tags])}` : ", and no entity has tags yet"}`); };
  type Ctx = { self: boolean; ab: boolean };
  type Verb = (typeof VERBS)[number];
  /** The one verb an effect names, or why it has none. */
  const verbOf = (e: unknown, w: string): { e: Obj; verb: Verb } | undefined => {
    if (!isObj(e)) return void out.push(`${w}: an effect is an object like {"score": 10}`);
    const verbs = Object.keys(e).filter((k) => (VERBS as readonly string[]).includes(k));
    if (verbs.length !== 1) return void out.push(`${w}: has ${verbs.length ? "several effects" : `no known effect (${Object.keys(e).join(", ") || "empty"})`}; one effect per object, from ${VERBS.join(", ")}${Object.keys(e)[0] ? `; ${suggest(Object.keys(e)[0], VERBS)}` : ""}`);
    return { e, verb: verbs[0] as Verb };
  };
  /** What `set` and `inc` write to. */
  const target = (verb: string, to: unknown, w: string, ctx: Ctx): void => {
    if (typeof to !== "string" || !WRITABLE.test(to)) return void out.push(`${w}: ${verb} needs a path you may write: /v/<value>, /self/<field>, /a/<field>, /b/<field>, /e/<id>/<field>, /score or /level; not ${exprWords(to)}`);
    const [root, name] = to.slice(1).split("/");
    if (root === "v" && !values.includes(name)) out.push(`${w}: no game value "${name}"; ${values.length ? suggest(name, values) : 'declare it in "values"'}`);
    if (root === "self" && !ctx.self) out.push(`${w}: /self is only there in a rule with "for": "<tag>"`);
    if ((root === "a" || root === "b") && !ctx.ab) out.push(`${w}: /a and /b are only there in an "on": "collide" rule`);
  };
  const spawns = (s: unknown, w: string, ctx: Ctx) => {
    if (typeof s === "string") templates.includes(s) || out.push(`${w}: no template "${s}"; ${templates.length ? suggest(s, templates) : 'declare it in "templates"'}`);
    else if (isObj(s)) entity(s, `${w}.spawn`, ctx.self);
    else out.push(`${w}: spawn is a template name or an entity object`);
  };
  const removes = (t: unknown, w: string, ctx: Ctx): void => {
    if (isObj(t)) return tag(t.tag, `${w}.remove.tag`);
    if (typeof t !== "string") return void out.push(`${w}: remove is "self", "a", "b", an entity id or {"tag": "<tag>"}`);
    if ((t === "self" && !ctx.self) || ((t === "a" || t === "b") && !ctx.ab)) out.push(`${w}: "${t}" isn't there in this rule`);
  };
  const goes = (n: unknown, w: string) => {
    const count = Array.isArray(def.levels) ? def.levels.length : 0;
    if (!(n === "next" || (Number.isInteger(n) && (n as number) >= 0 && (n as number) < Math.max(count, 1)))) out.push(`${w}: level is "next" or a number from 0 to ${Math.max(count - 1, 0)}, not ${exprWords(n)}`);
  };
  /** What each verb's own value must be; a verb not here takes an expression or anything. */
  const VERB_VALUE: Partial<Record<Verb, (e: Obj, w: string, ctx: Ctx) => void>> = {
    set: (e, w, ctx) => target("set", e.set, w, ctx),
    inc: (e, w, ctx) => target("inc", e.inc, w, ctx),
    spawn: (e, w, ctx) => spawns(e.spawn, w, ctx),
    remove: (e, w, ctx) => removes(e.remove, w, ctx),
    sound: (e, w) => typeof e.sound === "string" && sounds.includes(e.sound) || out.push(`${w}: no sound ${exprWords(e.sound)}; ${sounds.length ? suggest(String(e.sound), sounds) : 'declare it in "sounds"'}`),
    level: (e, w) => goes(e.level, w),
  };
  const effect = (value: unknown, w: string, ctx: Ctx): void => {
    const one = verbOf(value, w);
    if (!one) return;
    const { e, verb } = one;
    for (const k of Object.keys(e)) if (k !== verb && !VERB_KEYS[verb].includes(k)) out.push(`${w}: "${verb}" takes ${VERB_KEYS[verb].join(", ") || "no other keys"}, not "${k}"`);
    if (verb === "if") {
      expr(e.if, `${w}.if`, ctx.self);
      effects(e.then, `${w}.then`, ctx);
      if (e.else !== undefined) effects(e.else, `${w}.else`, ctx);
      return;
    }
    VERB_VALUE[verb]?.(e, w, ctx);
    for (const k of ["to", "by", "with", "count"]) k in e && expr(e[k], `${w}.${k}`, ctx.self);
    if (verb === "score" || verb === "win" || verb === "lose") expr(e[verb], `${w}.${verb}`, ctx.self);
  };
  const effects = (es: unknown, at: string, ctx: Ctx): void => {
    if (!Array.isArray(es)) return void out.push(`${at}: must be a list of effects like [{"inc": "/score", "by": 1}]`);
    if (es.length > LIMITS.effects) out.push(`${at}: at most ${LIMITS.effects} effects`);
    es.forEach((e, i) => effect(e, `${at}[${i}]`, ctx));
  };
  function entity(e: unknown, at: string, self = false) {
    if (!isObj(e)) return void out.push(`${at}: an entity is an object like {"id": "ball", "x": 10, "y": 10}`);
    const ok = ["id", "tags", "sprite", "x", "y", "vx", "vy", "w", "h", "angle", "z", "body", "values", "label"];
    for (const k of Object.keys(e)) ok.includes(k) || out.push(`${at}: unknown key "${k}"; ${suggest(k, ok)}`);
    if (e.tags !== undefined && !(Array.isArray(e.tags) && e.tags.every((t) => typeof t === "string"))) out.push(`${at}: tags must be a list of words like ["player"]`);
    if (isObj(e.sprite)) {
      const s = e.sprite, sh = s.shape ?? "rect";
      (SHAPES as readonly unknown[]).includes(sh) || out.push(`${at}.sprite: unknown shape ${exprWords(sh)}; ${suggest(String(sh), SHAPES)}`);
      if (sh === "glyph" && typeof s.glyph !== "string") out.push(`${at}.sprite: a glyph sprite needs "glyph": "<emoji or letter>"`);
      if (sh === "path" && typeof s.d !== "string") out.push(`${at}.sprite: a path sprite needs "d": "<SVG path text>"`);
      if (sh === "svg" && !(typeof s.svg === "string" && /<svg[\s>]/i.test(s.svg))) out.push(`${at}.sprite: an svg sprite needs "svg": "<svg ...>...</svg>"`);
      if (sh === "image" && typeof s.url !== "string") out.push(`${at}.sprite: an image sprite needs "url" (a file in the app, or https from its hosts)`);
    } else if (e.sprite !== undefined) out.push(`${at}.sprite: must be an object like {"shape": "circle", "fill": "#fff"}`);
    if (isObj(e.body)) {
      if (e.body.type !== undefined && !(BODIES as readonly unknown[]).includes(e.body.type)) out.push(`${at}.body: type ${exprWords(e.body.type)} isn't known; use ${BODIES.join(", ")}`);
    } else if (e.body !== undefined) out.push(`${at}.body: must be an object like {"type": "dynamic", "bounce": 0.3}`);
    for (const k of ["x", "y", "vx", "vy", "w", "h", "angle", "z"]) e[k] === undefined || expr(e[k], `${at}.${k}`, self);
    if (isObj(e.values)) expr(e.values, `${at}.values`, self);
  }

  const all = [def.entities, ...(Array.isArray(def.levels) ? def.levels.map((l) => (isObj(l) ? l.entities : undefined)) : [])];
  if (def.entities !== undefined && !Array.isArray(def.entities)) out.push("entities: must be a list of entities");
  all.forEach((l, li) => {
    if (!Array.isArray(l)) return;
    const seen = new Set<string>();
    l.forEach((e, i) => {
      const at = li ? `levels[${li - 1}].entities[${i}]` : `entities[${i}]`;
      entity(e, at);
      if (isObj(e) && typeof e.id === "string") { seen.has(e.id) && out.push(`${at}: id "${e.id}" is used twice`); seen.add(e.id); }
    });
    if (l.length > LIMITS.entities) out.push(`entities: at most ${LIMITS.entities}`);
  });
  if (isObj(def.templates)) for (const [k, t] of Object.entries(def.templates)) entity(t, `templates.${k}`);
  if (def.world !== undefined && !isObj(def.world)) out.push("world: must be an object like {w, h, background, gravity: [0, 900]}");
  if (isObj(def.world)) {
    const w = def.world;
    if (w.gravity !== undefined && !(Array.isArray(w.gravity) && w.gravity.length === 2 && w.gravity.every((n) => typeof n === "number"))) out.push("world.gravity: must be [x, y] in points per second squared, like [0, 900]");
    if (isObj(w.camera) && typeof w.camera.follow === "string" && !ents.some((e) => isObj(e) && e.id === (w.camera as Obj).follow)) out.push(`world.camera.follow: no entity with the id "${w.camera.follow}"`);
  }
  Array.isArray(def.levels) && def.levels.length > LIMITS.levels && out.push(`levels: at most ${LIMITS.levels}`);
  if (def.input !== undefined && !Array.isArray(def.input)) out.push('input: must be a list like [{"from": "tap", "to": "tap"}]');
  binds.slice(0, LIMITS.bindings).forEach((b, i) => {
    if (!isObj(b) || typeof b.from !== "string" || typeof b.to !== "string") return void out.push(`input[${i}]: needs "from" and "to", like {"from": "key:ArrowLeft", "to": "steer", "scale": -1}`);
    SOURCE.test(b.from) || out.push(`input[${i}]: unknown source "${b.from}"; use tap, drag, swipe:left|right|up|down, tilt:x, tilt:y, key:<Key>, pad:button:<n> or pad:axis:<n>`);
  });
  const rules = Array.isArray(def.rules) ? def.rules : [];
  if (def.rules !== undefined && !Array.isArray(def.rules)) out.push("rules: must be a list of rules");
  if (rules.length > LIMITS.rules) out.push(`rules: at most ${LIMITS.rules}`);
  rules.forEach((r, i) => {
    const at = `rules[${i}]`;
    if (!isObj(r)) return void out.push(`${at}: a rule is an object like {"every": "tick", "then": [...]}`);
    const kinds = ["every", "on", "when"].filter((k) => k in r);
    if (kinds.length !== 1) out.push(`${at}: needs exactly one of "every" (tick or seconds), "on" (collide or input) or "when" (a condition); it has ${kinds.length || "none"}`);
    for (const k of Object.keys(r)) ["every", "on", "when", "tags", "name", "for", "if", "then"].includes(k) || out.push(`${at}: unknown key "${k}"; ${suggest(k, ["every", "on", "when", "tags", "name", "for", "if", "then"])}`);
    if ("every" in r && !(r.every === "tick" || (typeof r.every === "number" && r.every > 0))) out.push(`${at}: every is "tick" or a number of seconds, not ${exprWords(r.every)}`);
    if ("on" in r && r.on !== "collide" && r.on !== "input") out.push(`${at}: on is "collide" or "input", not ${exprWords(r.on)}`);
    if (r.on === "collide") {
      if (!(Array.isArray(r.tags) && r.tags.length === 2)) out.push(`${at}: a collide rule needs "tags": ["<tagA>", "<tagB>"]`);
      else r.tags.forEach((t, j) => tag(t, `${at}.tags[${j}]`));
    }
    if (r.on === "input") typeof r.name === "string" && inputs.has(r.name) || out.push(`${at}: unknown input ${exprWords(r.name)}; ${inputs.size ? `use ${[...inputs].join(", ")}` : 'bind one in "input" first'}`);
    if (r.for !== undefined) { tag(r.for, `${at}.for`); if (r.on) out.push(`${at}: "for" goes with every or when, not on`); }
    const ctx = { self: typeof r.for === "string", ab: r.on === "collide" };
    if ("when" in r) expr(r.when, `${at}.when`, ctx.self);
    if (r.if !== undefined) expr(r.if, `${at}.if`, ctx.self);
    effects(r.then, `${at}.then`, ctx);
  });
  for (const [k, f] of Object.entries(isObj(def.functions) ? def.functions : {})) {
    if ((GAME_FUNCTIONS as readonly string[]).includes(k)) out.push(`functions.${k}: that name is a built-in; pick another`);
    if (!isObj(f) || !("body" in f)) out.push(`functions.${k}: must look like {"params": ["x"], "body": <expression>}`);
    else expr(f.body, `functions.${k}.body`);
  }
  for (const [k, s] of Object.entries(isObj(def.sounds) ? def.sounds : {})) if (!isObj(s) || !(typeof (s as Obj).hz === "number" || typeof (s as Obj).uri === "string")) out.push(`sounds.${k}: must be {"hz": 440, "ms": 120} or {"uri": "<a sound file in the app>"}`);
  if (sounds.length > LIMITS.sounds) out.push(`sounds: at most ${LIMITS.sounds}`);
  return out;
}

/** A tap or swipe from where a touch went down and came up: a tap if it barely moved, a swipe (left/right/up/down by the bigger axis) if it went 24 points or more in under 700 ms. */
export function gesture(dx: number, dy: number, ms: number): "tap" | `swipe:${"left" | "right" | "up" | "down"}` | undefined {
  const d = Math.hypot(dx, dy);
  if (d < 10) return "tap";
  if (d < 24 || ms > 700) return undefined;
  return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "swipe:left" : "swipe:right") : dy < 0 ? "swipe:up" : "swipe:down";
}

/** A short sine, square or triangle tone as a playable .wav data address (mono, 11 kHz, 8 bit): the "sounds" a game declares without shipping a file. */
export function toneUri({ hz, ms, wave = "sine", vol = 0.4 }: Tone): string {
  const rate = 11025, n = Math.max(1, Math.min(Math.round((rate * ms) / 1000), rate * 2)), data = new Uint8Array(44 + n), v = new DataView(data.buffer);
  const s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + n, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) {
    const p = (i * hz) / rate % 1, y = wave === "square" ? (p < 0.5 ? 1 : -1) : wave === "triangle" ? 1 - 4 * Math.abs(p - 0.5) : Math.sin(2 * Math.PI * p), fade = Math.min(1, (n - i) / 400);
    data[44 + i] = Math.round(128 + 127 * vol * y * fade);
  }
  return `data:audio/wav;base64,${b64(data)}`;
}

/** One entity as the picture sees it. */
type Seen = { id: string; x: number; y: number; w: number; h: number; angle: number; z: number; sprite: Sprite };
export type Frame = { w: number; h: number; background: string; camera: [number, number]; seen: Seen[]; score: number; level: number; status: string; values: Obj; time: number };

/** One frame as Skia commands (the 2D renderer; `allow` says which image addresses may load; a 3D one reads the same Frame). SVG sprites are not commands: they come back in `svgs` for the renderer to place. */
export function frameCmds(f: Frame, allow: (url: string) => boolean = () => true): { cmds: Cmd[]; svgs: { id: string; xml: string; x: number; y: number; w: number; h: number; angle: number }[] } {
  const svgs: ReturnType<typeof frameCmds>["svgs"] = [], cmds: Cmd[] = [];
  for (const e of [...f.seen].sort((a, b) => a.z - b.z)) {
    const s = e.sprite, shape = s.shape ?? "rect", fill = s.fill ?? (s.stroke ? undefined : "#e5e7eb"), look = { fill, stroke: s.stroke, width: s.width ?? 2, opacity: s.opacity ?? 1 };
    if (shape === "image" && !allow(String(s.url))) continue; // an image from a host the app did not list is not drawn
    if (shape === "svg") { svgs.push({ id: e.id, xml: String(s.svg), x: e.x, y: e.y, w: e.w, h: e.h, angle: e.angle }); continue; }
    const draw: Cmd[] = shape === "circle" ? [{ t: "circle", x: 0, y: 0, r: e.w / 2, ...look }]
      : shape === "glyph" ? [{ t: "text", x: -(s.size ?? e.w) / 2, y: (s.size ?? e.w) * 0.35, size: s.size ?? e.w, text: String(s.glyph ?? "?"), fill: fill ?? "#fff", opacity: look.opacity }]
      : shape === "path" ? [{ t: "path", d: String(s.d ?? ""), ...look }]
      : shape === "image" ? [{ t: "image", url: String(s.url ?? ""), x: -e.w / 2, y: -e.h / 2, w: e.w, h: e.h, opacity: look.opacity }]
      : [{ t: "rect", x: -e.w / 2, y: -e.h / 2, w: e.w, h: e.h, r: Math.min(4, e.w / 4), ...look }];
    cmds.push({ t: "group", transform: [{ translateX: e.x }, { translateY: e.y }, { rotate: e.angle }], draw });
  }
  return { cmds, svgs };
}
