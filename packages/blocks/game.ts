// The Game engine behind the Game component (docs/guide/games.md): entities, rules, input, 2D physics (planck.js, pure JS, runs on Hermes) and a fixed timestep.
// Rules are expressions run by the shell's own evaluator (packages/a2ui/expressions.ts) with an allowlist of functions: no eval, no `new Function`, no scripts (ADR 0021).
// Deterministic: the same game, seed and input give the same ticks, so a replay (or a second device) comes out the same. Nothing here touches React, the clock or the screen.
import { Box, Circle, Edge, Vec2, World, type Body } from "planck";
import { basicFunctions, evaluate, ExpressionError, ROOT_SCOPE, toBoolean, type A2uiFunction } from "@utopia/a2ui";
import { gameFns } from "./gameFns";
import { expandPreset } from "./gamePresets";
import { GAME_FUNCTIONS, isObj, LIMITS, type Binding, type Effect, type EntityDef, type Frame, type GameDef, type Rule, type Sprite } from "./gameDef";

/** The fixed step: physics and rules always advance in 1/60 s ticks, whatever the screen's frame rate. */
export const DT = 1 / 60;
const PPM = 50; // physics metres are 50 points
const MAX_STEPS = 8; // after a stall, catch up at most this many ticks, then let go of the rest of the time
type Obj = Record<string, unknown>;
export type Status = "ready" | "playing" | "paused" | "won" | "lost";
export type GameEvent = { k: "sound"; name: string } | { k: "score"; score: number } | { k: "end"; outcome: "won" | "lost"; score: number; level: number; time: number } | { k: "level"; level: number };
export type Thing = { id: string; tags: string[]; sprite: Sprite; x: number; y: number; vx: number; vy: number; w: number; h: number; angle: number; z: number; v: Obj; label: string; dead: boolean; body?: Body };

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) && v !== null && v !== "" && v !== undefined && typeof v !== "object" ? Number(v) : d);
const fn = (run: (a: Record<string, number>) => number | boolean): A2uiFunction => ({ returnType: "any", run: (args) => run(Object.fromEntries(Object.entries(args).map(([k, v]) => [k, num(v)]))) });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const AXIS = /^(tilt:|pad:axis:)/, PRESS = /^(tap|swipe:|key:|pad:button:|drag$)/;

export class Game {
  readonly def: GameDef;
  status: Status = "ready";
  score = 0; level = 0; time = 0; tick = 0;
  values: Obj = {};
  things = new Map<string, Thing>();
  problems: string[] = [];
  camera: [number, number] = [0, 0];
  private events: GameEvent[] = [];
  private world!: World;
  private rng: number;
  private n = 0;
  private acc = 0;
  private dealt = false;
  private held: Record<string, number> = {};
  private pulsed = new Set<string>();
  private pressed: string[] = [];
  private pos: Record<string, [number, number]> = {};
  private hits: [Thing, Thing][] = [];
  private next: number[] = [];
  private was = new Map<string, boolean>();
  private data: Obj = {};
  private fns: Record<string, A2uiFunction>;
  private binds: Binding[];
  private rules: Rule[];

  constructor(def: GameDef, private opts: { still?: boolean } = {}) {
    this.def = expandPreset(def);
    def = this.def;
    this.rng = (num(def.seed, 1) >>> 0) || 1;
    this.binds = (Array.isArray(def.input) ? def.input : []).filter((b) => isObj(b) && typeof b.from === "string" && typeof b.to === "string").slice(0, LIMITS.bindings);
    this.rules = (Array.isArray(def.rules) ? def.rules : []).filter(isObj).slice(0, LIMITS.rules) as Rule[];
    const own: Record<string, A2uiFunction> = {
      gte: fn(({ a, b }) => a >= b), lte: fn(({ a, b }) => a <= b), mod: fn(({ a, b }) => (b ? ((a % b) + b) % b : 0)), abs: fn(({ a }) => Math.abs(a)), floor: fn(({ a }) => Math.floor(a)), ceil: fn(({ a }) => Math.ceil(a)),
      sqrt: fn(({ a }) => Math.sqrt(Math.max(0, a))), sin: fn(({ a }) => Math.sin(a)), cos: fn(({ a }) => Math.cos(a)), atan2: fn(({ y, x }) => Math.atan2(y, x)), pow: fn(({ a, b }) => Math.pow(a, b)),
      clamp: fn(({ v, min, max }) => clamp(v, min, max)), mix: fn(({ a, b, t }) => a + (b - a) * t), dist: fn(({ x1, y1, x2, y2 }) => Math.hypot(x2 - x1, y2 - y1)), sign: fn(({ a }) => Math.sign(a)),
      lo: fn(({ a, b }) => Math.min(a, b)), hi: fn(({ a, b }) => Math.max(a, b)),
      rand: fn(() => this.random()), randInt: fn(({ min, max }) => Math.floor(min + this.random() * (max - min + 1))),
    };
    const { utopiaFunctions, appFunctions } = gameFns<A2uiFunction>(), BASE: Record<string, A2uiFunction> = { ...basicFunctions, ...utopiaFunctions };
    const base = { ...Object.fromEntries(GAME_FUNCTIONS.filter((k) => k in BASE).map((k) => [k, BASE[k]])), ...own };
    this.fns = { ...base, ...appFunctions(def.functions, base) };
    this.restart();
  }

  private random() { // mulberry32
    this.rng = (this.rng + 0x6d2b79f5) >>> 0;
    let t = this.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  private problem(msg: string) { if (this.problems.length < 20 && !this.problems.includes(msg)) this.problems.push(msg); }
  /** Evaluate an expression with the shell's evaluator; a bad one is recorded (never thrown) and gives undefined. */
  private ev(x: unknown): unknown {
    try { return evaluate(x, { data: this.data, scope: ROOT_SCOPE, functions: this.fns }); } catch (e) { this.problem(e instanceof ExpressionError ? e.message : String(e)); return undefined; }
  }
  private yes(x: unknown) { return x === undefined ? true : toBoolean(this.ev(x)); }
  private get worldBox(): [number, number, number, number] {
    const w = this.def.world ?? {}, size = Array.isArray((w as Obj).size) ? ((w as Obj).size as number[]) : [];
    return [num(w.w, 320), num(w.h, 480), num(size[0], num(w.w, 320)), num(size[1], num(w.h, 480))];
  }

  /** Back to the first level with the score and values the game starts with. Nothing is saved or lost by this: the app keeps its own scores. */
  restart(level = 0) {
    this.score = 0; this.time = 0; this.tick = 0; this.values = structuredClone(isObj(this.def.values) ? this.def.values : {}); this.status = "ready";
    if (!this.def.preset || !this.dealt) this.rng = (num(this.def.seed, 1) >>> 0) || 1; this.dealt = true; this.n = 0; this.events = []; this.problems = []; this.held = {}; this.pulsed.clear(); this.pressed = []; this.pos = {};
    this.load(level);
  }
  private load(i: number) {
    const levels = Array.isArray(this.def.levels) ? this.def.levels : [], lv = isObj(levels[i]) ? levels[i] : undefined;
    this.level = lv ? i : 0;
    if (lv && isObj(lv.values)) Object.assign(this.values, structuredClone(lv.values));
    this.things.clear(); this.hits = []; this.was.clear(); this.next = this.rules.map((r) => (typeof r.every === "number" ? r.every : 0));
    const [, , W, H] = this.worldBox, g = this.def.world?.gravity;
    this.world = new World({ gravity: Vec2(num(g?.[0]) / PPM, num(g?.[1]) / PPM) });
    this.world.on("begin-contact", (c) => {
      const a = this.things.get(String(c.getFixtureA().getBody().getUserData())), b = this.things.get(String(c.getFixtureB().getBody().getUserData()));
      if (a && b) this.hits.push([a, b]);
    });
    if (this.def.world?.walls) {
      const wall = this.world.createBody({ type: "static" });
      [[0, 0, W, 0], [W, 0, W, H], [W, H, 0, H], [0, H, 0, 0]].forEach(([a, b, c, d]) => wall.createFixture({ shape: Edge(Vec2(a / PPM, b / PPM), Vec2(c / PPM, d / PPM)), friction: 0.6 }));
    }
    this.refresh({});
    for (const e of [...(Array.isArray(this.def.entities) ? this.def.entities : []), ...(Array.isArray(lv?.entities) ? lv.entities : [])].slice(0, LIMITS.entities)) this.make(e);
    this.camera = [0, 0]; this.follow(true);
    this.events.push({ k: "level", level: this.level });
  }
  private make(src: EntityDef, over: Obj = {}) {
    if (this.things.size >= LIMITS.entities) return void this.problem(`at most ${LIMITS.entities} entities at once; a spawn was skipped`);
    const d = this.ev({ ...src, ...over }) as EntityDef | undefined;
    if (!isObj(d)) return;
    const sprite = (isObj(d.sprite) ? d.sprite : {}) as Sprite, tags = Array.isArray(d.tags) ? d.tags.map(String) : [];
    const t: Thing = { id: typeof d.id === "string" && !this.things.has(d.id) ? d.id : `${tags[0] ?? "e"}-${++this.n}`, tags, sprite, x: num(d.x), y: num(d.y), vx: num(d.vx), vy: num(d.vy), w: num(d.w, 32), h: num(d.h, num(d.w, 32)), angle: num(d.angle), z: num(d.z), v: isObj(d.values) ? d.values : {}, label: typeof d.label === "string" ? d.label : "", dead: false };
    if (isObj(d.body)) {
      const b = d.body, circle = (b.shape ?? sprite.shape) === "circle";
      t.body = this.world.createBody({ type: (b.type as "static") ?? "dynamic", position: Vec2(t.x / PPM, t.y / PPM), angle: t.angle, linearVelocity: Vec2(t.vx / PPM, t.vy / PPM), fixedRotation: !!b.fixedRotation, gravityScale: num(b.gravityScale, 1), bullet: !!b.bullet, userData: t.id });
      t.body.createFixture({ shape: circle ? Circle(t.w / 2 / PPM) : Box(t.w / 2 / PPM, t.h / 2 / PPM), density: num(b.density, 1), friction: num(b.friction, 0.4), restitution: num(b.bounce), isSensor: !!b.sensor });
    }
    this.things.set(t.id, t);
    return t;
  }

  // ---- input
  /** A source changed: key:ArrowLeft down is feed("key:ArrowLeft", 1), up is 0; a tilt or stick axis is its reading. A press (0 to non-zero on a button, key, tap, swipe or drag) also fires the bindings' `on: input` rules once. */
  feed(source: string, value: number) {
    const was = this.held[source] ?? 0;
    this.held[source] = value;
    if (!was && value && PRESS.test(source) && !AXIS.test(source)) for (const b of this.binds) if (b.from === source) this.pressed.push(b.to);
  }
  /** A tap or swipe: pressed for one tick. `at` is where, in world points. */
  pulse(source: string, at?: [number, number]) { if (at) this.point(source, at[0], at[1]); this.pulsed.add(source); this.feed(source, 0); this.feed(source, 1); }
  point(source: string, x: number, y: number) { for (const b of this.binds) if (b.from === source) this.pos[b.to] = [x, y]; }
  /** A touch in the component's own points (width `viewW`) as a point in the world. */
  toWorld(px: number, py: number, viewW: number): [number, number] { const s = viewW / this.worldBox[0]; return [px / s + this.camera[0], py / s + this.camera[1]]; }
  private inputs(): Obj {
    const out: Obj = {};
    for (const b of this.binds) {
      const raw = this.held[b.from] ?? 0, dz = AXIS.test(b.from) ? num(b.dead, 0.05) : 0, v = Math.abs(raw) < dz ? 0 : raw * num(b.scale, 1);
      out[b.to] = clamp(num(out[b.to]) + v, -1, 1);
      if (this.pos[b.to]) { out[`${b.to}X`] = this.pos[b.to][0]; out[`${b.to}Y`] = this.pos[b.to][1]; }
    }
    return out;
  }

  // ---- state seen by rules
  private refresh(scope: { self?: Thing; a?: Thing; b?: Thing }) {
    const e: Obj = {}, tag: Record<string, Thing[]> = {}, n: Record<string, number> = {};
    for (const t of this.things.values()) if (!t.dead) { e[t.id] = t; for (const k of t.tags) (tag[k] ??= []).push(t), (n[k] = (n[k] ?? 0) + 1); }
    const [w, h, W, H] = this.worldBox;
    this.data = { v: this.values, score: this.score, level: this.level, time: this.time, tick: this.tick, dt: DT, input: this.data.input ?? {}, e, tag, n, world: { w, h, W, H }, ...scope };
  }
  /** The object and key a path writes: /v/<name>, /<self|a|b>/<field>, /e/<id>/<field>, with `v/<name>` inside an entity for its own values. */
  private target(path: string, sc: { self?: Thing; a?: Thing; b?: Thing }): [Obj, string, Thing | undefined] | undefined {
    const [root, ...rest] = path.slice(1).split("/");
    if (root === "v") return [this.values, rest[0], undefined];
    const t = root === "e" ? this.things.get(rest.shift() ?? "") : (sc as Record<string, Thing | undefined>)[root];
    if (!t || t.dead) return undefined;
    return rest[0] === "v" ? [t.v, rest[1], t] : [t as unknown as Obj, rest[0], t];
  }
  private put(path: string, value: unknown, sc: { self?: Thing; a?: Thing; b?: Thing }) {
    if (path === "/score") return void (this.score = num(value, this.score));
    if (path === "/level") return void this.goto(num(value, this.level));
    const hit = this.target(path, sc);
    if (!hit) return;
    const [o, k, t] = hit;
    if (o === this.values || (t && o === t.v)) { o[k] = value; return; }
    if (!t || !["x", "y", "vx", "vy", "angle", "w", "h", "z"].includes(k)) return void this.problem(`can't set ${path}: x, y, vx, vy, angle, w, h, z and v/<name> can be set on an entity`);
    (t as unknown as Obj)[k] = num(value);
    const b = t.body;
    if (b && (k === "x" || k === "y")) { b.setPosition(Vec2(t.x / PPM, t.y / PPM)); b.setAwake(true); }
    else if (b && (k === "vx" || k === "vy")) { b.setLinearVelocity(Vec2(t.vx / PPM, t.vy / PPM)); b.setAwake(true); }
    else if (b && k === "angle") b.setAngle(t.angle);
  }
  private goto(i: number) { const keep = { score: this.score, status: this.status }; this.load(clamp(Math.floor(i), 0, Math.max((this.def.levels?.length ?? 1) - 1, 0))); this.score = keep.score; this.status = keep.status; }
  private end(outcome: "won" | "lost") {
    if (this.status !== "playing") return;
    this.status = outcome;
    this.events.push({ k: "end", outcome, score: this.score, level: this.level, time: Math.round(this.time * 100) / 100 });
  }
  private run(effects: unknown, sc: { self?: Thing; a?: Thing; b?: Thing }) {
    if (!Array.isArray(effects)) return;
    for (const e of effects as Effect[]) {
      if (!isObj(e) || this.status !== "playing") continue;
      if ("set" in e && typeof e.set === "string") this.put(e.set, this.ev(e.to), sc);
      else if ("inc" in e && typeof e.inc === "string") this.put(e.inc, num(this.ev({ "@path": e.inc })) + num(this.ev(e.by ?? 1), 1), sc);
      else if ("spawn" in e) {
        const src = typeof e.spawn === "string" ? this.def.templates?.[e.spawn] : e.spawn;
        if (!isObj(src)) this.problem(`no template ${JSON.stringify(e.spawn)?.slice(0, 30)}`);
        else for (let i = 0, c = Math.min(num(this.ev(e.count ?? 1), 1), 20); i < c; i++) { this.make(src as EntityDef, isObj(e.with) ? e.with : {}); this.refresh(sc); }
      } else if ("remove" in e) {
        const r = e.remove, ts = isObj(r) ? this.data.tag && ((this.data.tag as Record<string, Thing[]>)[String(r.tag)] ?? []) : [r === "self" ? sc.self : r === "a" ? sc.a : r === "b" ? sc.b : this.things.get(String(r))];
        for (const t of ts as (Thing | undefined)[]) if (t) t.dead = true;
      } else if ("sound" in e) this.events.push({ k: "sound", name: String(e.sound) });
      else if ("score" in e) { this.score += num(this.ev(e.score)); this.events.push({ k: "score", score: this.score }); }
      else if ("win" in e) this.end("won");
      else if ("lose" in e) this.end("lost");
      else if ("level" in e) this.goto(e.level === "next" ? this.level + 1 : num(e.level));
      else if ("if" in e) this.run(toBoolean(this.ev(e.if)) ? e.then : e.else, sc);
      this.refresh(sc);
    }
  }

  // ---- the loop
  start() { if (this.status === "ready" || this.status === "paused") this.status = "playing"; }
  pause() { if (this.status === "playing") this.status = "paused"; }
  /** Real time passed (seconds): runs as many whole fixed ticks as fit, at most MAX_STEPS. Returns how many ran. */
  advance(seconds: number): number {
    if (this.status !== "playing") return 0;
    this.acc += clamp(seconds, 0, 0.25);
    let n = 0;
    while (this.acc >= DT - 1e-9 && n < MAX_STEPS && this.status === "playing") { this.step(); this.acc -= DT; n++; }
    if (n === MAX_STEPS) this.acc = 0;
    return n;
  }
  /** One fixed tick: input, rules, physics, collisions, cleanup. */
  step() {
    if (this.status !== "playing") return;
    this.tick++; this.time += DT;
    const input = this.inputs();
    this.refresh({}); this.data.input = input;
    for (const name of this.pressed.splice(0)) this.rules.forEach((r) => r.on === "input" && r.name === name && this.status === "playing" && this.yes(r.if) && this.run(r.then, {}));
    this.rules.forEach((r, i) => {
      if (r.on || this.status !== "playing") return;
      const each = typeof r.for === "string" ? [...(((this.data.tag as Record<string, Thing[]>)[r.for]) ?? [])] : [undefined];
      if (typeof r.every === "number") { if (this.time + 1e-9 < this.next[i]) return; this.next[i] += r.every; }
      for (const self of each) {
        if (self?.dead) continue;
        this.refresh(self ? { self } : {});
        this.data.input = input;
        if (r.when !== undefined) { // fires when it turns true, not on every tick it stays true
          const key = `${i}:${self?.id ?? ""}`, now = toBoolean(this.ev(r.when)), was = this.was.get(key) ?? false;
          this.was.set(key, now);
          if (!now || was) continue;
        }
        if (this.yes(r.if)) this.run(r.then, self ? { self } : {});
      }
    });
    for (const t of this.things.values()) if (!t.body && !t.dead) { t.x += t.vx * DT; t.y += t.vy * DT; }
    this.world.step(DT, 8, 3);
    for (const t of this.things.values()) if (t.body) { const p = t.body.getPosition(), v = t.body.getLinearVelocity(); t.x = p.x * PPM; t.y = p.y * PPM; t.vx = v.x * PPM; t.vy = v.y * PPM; t.angle = t.body.getAngle(); }
    for (const [a, b] of this.hits.splice(0)) for (const r of this.rules) {
      if (r.on !== "collide" || !r.tags || a.dead || b.dead || this.status !== "playing") continue;
      const [p, q] = r.tags, ab = a.tags.includes(p) && b.tags.includes(q) ? [a, b] : b.tags.includes(p) && a.tags.includes(q) ? [b, a] : undefined;
      if (!ab) continue;
      this.refresh({ a: ab[0], b: ab[1] }); this.data.input = input;
      if (this.yes(r.if)) this.run(r.then, { a: ab[0], b: ab[1] });
    }
    for (const t of [...this.things.values()]) if (t.dead) { if (t.body) this.world.destroyBody(t.body); this.things.delete(t.id); }
    for (const s of this.pulsed) this.held[s] = 0;
    this.pulsed.clear();
    this.follow(false);
  }
  private follow(snap: boolean) {
    const cam = this.def.world?.camera, t = cam?.follow ? this.things.get(cam.follow) : undefined, [w, h, W, H] = this.worldBox;
    if (!t) return;
    const k = snap || this.opts.still ? 1 : clamp(num(cam?.lerp, 0.15), 0, 1);
    this.camera = [this.camera[0] + (clamp(t.x - w / 2, 0, Math.max(0, W - w)) - this.camera[0]) * k, this.camera[1] + (clamp(t.y - h / 2, 0, Math.max(0, H - h)) - this.camera[1]) * k];
  }

  // ---- what the screen reads
  /** Everything that happened since the last call (sounds, score changes, the end), for the component to act on. */
  drain(): GameEvent[] { return this.events.splice(0); }
  frame(): Frame {
    const [w, h] = this.worldBox;
    return {
      w, h, background: String(this.def.world?.background ?? "#111827"), camera: [...this.camera], score: this.score, level: this.level, status: this.status, values: this.values, time: this.time,
      seen: [...this.things.values()].filter((t) => !t.dead).map((t) => ({ id: t.id, x: t.x, y: t.y, w: t.w, h: t.h, angle: t.angle, z: t.z, sprite: t.sprite })),
    };
  }
  /** The short visible status: state, score and level. */
  brief(): string {
    return [this.status === "playing" ? "Playing" : this.status === "ready" ? "Ready" : this.status === "paused" ? "Paused" : this.status === "won" ? "You won" : "Game over", `score ${this.score}`, (this.def.levels?.length ?? 0) > 1 ? `level ${this.level + 1}` : ""].filter(Boolean).join(", ");
  }
  /** One line for a screen reader: the brief status and the game's own values (numbers rounded). */
  describe(): string {
    const vals = Object.entries(this.values).filter(([, v]) => typeof v === "number" || typeof v === "string").map(([k, v]) => `${k} ${typeof v === "number" ? Math.round(v) : v}`);
    return [this.brief(), ...vals].join(", ");
  }
}
