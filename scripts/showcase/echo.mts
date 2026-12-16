// Echo game showcase (SC8, ADR 0078): "Hollowtone", an original dark-echolocation game as one JSON app. The cave is black; a pulse is a ring that grows, and stone, shards, the exit and wraiths show for a
// moment where the ring crosses them. Twists: breath (standing still refills it), quiet vs loud pulses (loud wakes the wraiths), an exit that hums higher as you near it. Pure JSON out; no runtime code.
//   npx tsx scripts/showcase/echo.mts   writes apps/echo-game.utopia.json
// @ts-expect-error tsx-only script path (a .mts import)
import { F, P, btn, col, fmt, iconBtn, row, screen, stat, surface, text, type J } from "./kit.mts";
import { writeFileSync } from "node:fs";
import { schemaUrl } from "../../src/brand";
import { toneUri } from "../../packages/blocks/gameDef";

export const TILE = 28, COLS = 12, ROWS = 16;
/** # stone, P start, X exit, o shard, w wraith, . floor. Every map is checked: same size, exit and shards reachable (test/showcase-echo.test.ts). */
export const MAPS: { name: string; need: number; map: string[] }[] = [
  { name: "First breath", need: 1, map: ["############", "#P.........#", "#.########.#", "#.#......#.#", "#.#.####.#.#", "#.#.#o...#.#", "#.#.#.####.#", "#.#.#......#", "#.#.######.#", "#.#........#", "#.########.#", "#..........#", "#.##########", "#..........#", "##########.#", "#X.........#"] },
  { name: "Drip hall", need: 2, map: ["############", "#P.....#...#", "#.####.#.#.#", "#.#..#...#.#", "#.#.o#####.#", "#.#..#.....#", "#.##.#.#####", "#....#.#...#", "####.#.#.w.#", "#..#.#.#...#", "#.w#...###.#", "#..#.###o..#", "#.##.......#", "#.#..#####.#", "#...##X....#", "############"] },
  { name: "Choir", need: 2, map: ["############", "#P...#.....#", "#.##.#.###.#", "#.#..#.#o#.#", "#.#.##.#.#.#", "#.#....#.#.#", "#.######.#.#", "#...w....#.#", "###.####.#.#", "#...#o...#.#", "#.###.####.#", "#.#...#..w.#", "#.#.###.##.#", "#.#.....#..#", "#.#####.#.##", "#X......#..#"] },
  { name: "The long hum", need: 3, map: ["############", "#P.#.....o.#", "#..#.###.#.#", "#.w#.#.#.#.#", "#.##.#.#.#.#", "#....#...#.#", "#.####.###.#", "#.#o...#...#", "#.#.####.###", "#.#......#.#", "#.######.#.#", "#...w....#.#", "###.######.#", "#o.......w.#", "#.########.#", "#........X.#"] },
];
const W = TILE * COLS, H = TILE * ROWS, at = (c: number, r: number) => ({ x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 });
const pa = (p: string) => ({ "@path": p }), call = (fn: string, args: J) => ({ "@call": fn, args });
const bin = (n: string) => (a: J, b: J): J => call(n, { a, b });
const [add, sub, mul, gt, lt, gte] = ["add", "sub", "mul", "gt", "lt", "gte"].map(bin);
const abs = (a: J): J => call("abs", { a }), dist = (x1: J, y1: J, x2: J, y2: J): J => call("dist", { x1, y1, x2, y2 });
const all = (...values: J[]) => call("and", { values });
const BG = "#04060b";

const levelEntities = (m: (typeof MAPS)[number]) => {
  const out: J[] = []; let wi = 0;
  m.map.forEach((line, r) => [...line].forEach((ch, c) => {
    const p = at(c, r);
    if (ch === "#") out.push({ tags: ["wall", "lit"], x: p.x, y: p.y, w: TILE, h: TILE, sprite: { fill: BG }, body: { type: "static", friction: 0 }, values: { t: -9 } });
    if (ch === "P") out.push({ id: "player", tags: ["player"], x: p.x, y: p.y, w: 14, z: 5, sprite: { shape: "circle", fill: "#0f1b2b", stroke: "#334155", width: 1 }, body: { type: "dynamic", shape: "circle", fixedRotation: true, gravityScale: 0, friction: 0, bounce: 0 } });
    if (ch === "X") out.push({ id: "exit", tags: ["exit", "lit"], x: p.x, y: p.y, w: 20, sprite: { shape: "circle", fill: BG }, body: { type: "static", sensor: true, shape: "circle" }, values: { t: -9 } });
    if (ch === "o") out.push({ tags: ["shard", "lit"], x: p.x, y: p.y, w: 14, sprite: { shape: "circle", fill: BG }, body: { type: "static", sensor: true, shape: "circle" }, values: { t: -9 } });
    if (ch === "w") out.push({ id: `wraith-${++wi}`, tags: ["wraith", "lit"], x: p.x, y: p.y, w: 18, sprite: { shape: "circle", fill: BG }, body: { type: "kinematic", sensor: true, shape: "circle" }, values: { t: -9, ph: wi * 2.1 } });
  }));
  return out;
};

/** A ring crossing a `lit` thing shows a glint there, once each half second. */
const lights = (tag: string, glint: string) => ({ every: "tick", for: tag, if: all(pa("/v/on"), lt(abs(sub(dist(pa("/self/x"), pa("/self/y"), pa("/v/px"), pa("/v/py")), pa("/v/r"))), 9), gt(sub(pa("/time"), pa("/self/v/t")), 0.5)), then: [{ set: "/self/v/t", to: pa("/time") }, { spawn: glint, with: { x: pa("/self/x"), y: pa("/self/y") } }] });
const pulse = (name: string, maxR: number, cost: number, loud: boolean, sound: string) => ({ on: "input", name, if: all(lt(pa("/v/on"), 1), gte(pa("/v/breath"), cost)), then: [
  { set: "/v/px", to: pa("/e/player/x") }, { set: "/v/py", to: pa("/e/player/y") }, { set: "/v/r", to: 0 }, { set: "/v/maxR", to: maxR }, { set: "/v/on", to: 1 }, { inc: "/v/breath", by: -cost }, { inc: "/v/pulses", by: 1 },
  ...(loud ? [{ set: "/v/alert", to: 3 }, { inc: "/v/loud", by: 1 }] : []), { spawn: "ring", with: { x: pa("/e/player/x"), y: pa("/e/player/y") } }, { sound },
] });
/** Which way the exit is, for the hum and for a screen reader: the bigger axis wins. */
const hint = (word: string) => ({ set: "/v/hint", to: word });
const toward = () => ({ if: gt(abs(sub(pa("/e/exit/x"), pa("/e/player/x"))), abs(sub(pa("/e/exit/y"), pa("/e/player/y")))), then: [{ if: gt(pa("/e/exit/x"), pa("/e/player/x")), then: [hint("exit east")], else: [hint("exit west")] }], else: [{ if: gt(pa("/e/exit/y"), pa("/e/player/y")), then: [hint("exit south")], else: [hint("exit north")] }] });
const gap = (d: number) => lt(dist(pa("/e/player/x"), pa("/e/player/y"), pa("/e/exit/x"), pa("/e/exit/y")), d);

export function echoGame(): J {
  const still = lt(add(abs(pa("/e/player/vx")), abs(pa("/e/player/vy"))), 8);
  const glint = (fill: string, shape = "rect") => ({ tags: ["glint"], w: TILE, h: TILE, z: 3, sprite: { shape, fill } });
  return {
    seed: 11,
    world: { w: W, h: H, background: BG },
    values: { on: 0, px: 0, py: 0, r: 0, maxR: 0, breath: 100, alert: 0, lives: 3, shards: 0, need: 1, pulses: 0, loud: 0, hint: "listening", sx: 0, sy: 0 },
    templates: {
      ring: { tags: ["ring"], w: 2, h: 2, z: 4, sprite: { shape: "circle", stroke: "#7dd3fc", width: 2 } },
      glintStone: glint("#38bdf8"), glintExit: { ...glint("#fbbf24", "circle"), w: 22, h: 22 }, glintShard: { ...glint("#34d399", "circle"), w: 16, h: 16 }, glintWraith: { ...glint("#f87171", "circle"), w: 20, h: 20 },
    },
    levels: MAPS.map((m) => ({ name: m.name, values: { need: m.need, shards: 0, on: 0, alert: 0, breath: 100, hint: "listening", sx: at(1, 1).x, sy: at(1, 1).y }, entities: levelEntities(m) })),
    input: [
      ...["ArrowRight:1", "ArrowLeft:-1", "d:1", "a:-1"].map((s) => ({ from: `key:${s.split(":")[0]}`, to: "ax", scale: Number(s.split(":")[1]) })), { from: "tilt:x", to: "ax", scale: 2.5, dead: 0.08 }, { from: "pad:axis:0", to: "ax" },
      ...["ArrowDown:1", "ArrowUp:-1", "s:1", "w:-1"].map((s) => ({ from: `key:${s.split(":")[0]}`, to: "ay", scale: Number(s.split(":")[1]) })), { from: "tilt:y", to: "ay", scale: -2.5, dead: 0.08 }, { from: "pad:axis:1", to: "ay" },
      { from: "tap", to: "pulse" }, { from: "key: ", to: "pulse" }, { from: "pad:button:0", to: "pulse" },
      { from: "swipe:up", to: "quiet" }, { from: "key:Shift", to: "quiet" }, { from: "key:q", to: "quiet" }, { from: "pad:button:1", to: "quiet" },
    ],
    rules: [
      { every: "tick", for: "player", then: [{ set: "/self/vx", to: mul(pa("/input/ax"), 96) }, { set: "/self/vy", to: mul(pa("/input/ay"), 96) }] },
      pulse("pulse", 230, 20, true, "ping"), pulse("quiet", 100, 8, false, "tick"),
      { every: "tick", if: pa("/v/on"), then: [{ inc: "/v/r", by: mul(pa("/dt"), 260) }, { if: gte(pa("/v/r"), pa("/v/maxR")), then: [{ set: "/v/on", to: 0 }, { remove: { tag: "ring" } }] }] },
      { every: "tick", for: "ring", then: [{ set: "/self/w", to: mul(pa("/v/r"), 2) }, { set: "/self/h", to: mul(pa("/v/r"), 2) }] },
      lights("wall", "glintStone"), lights("exit", "glintExit"), lights("shard", "glintShard"), lights("wraith", "glintWraith"),
      { every: "tick", for: "glint", then: [{ set: "/self/w", to: sub(pa("/self/w"), mul(pa("/dt"), 40)) }, { set: "/self/h", to: sub(pa("/self/h"), mul(pa("/dt"), 40)) }, { if: lt(pa("/self/w"), 3), then: [{ remove: "self" }] }] },
      { every: "tick", then: [{ set: "/v/breath", to: call("clamp", { v: add(pa("/v/breath"), mul(pa("/dt"), 4)), min: 0, max: 100 }) }] },
      { every: "tick", if: still, then: [{ set: "/v/breath", to: call("clamp", { v: add(pa("/v/breath"), mul(pa("/dt"), 14)), min: 0, max: 100 }) }] },
      { every: "tick", if: gt(pa("/v/alert"), 0), then: [{ inc: "/v/alert", by: mul(pa("/dt"), -1) }] },
      { every: "tick", for: "wraith", then: [{ if: gt(pa("/v/alert"), 0), then: [{ set: "/self/vx", to: mul(call("sign", { a: sub(pa("/e/player/x"), pa("/self/x")) }), 36) }, { set: "/self/vy", to: mul(call("sign", { a: sub(pa("/e/player/y"), pa("/self/y")) }), 36) }], else: [{ set: "/self/vx", to: mul(call("cos", { a: add(mul(pa("/time"), 1.1), pa("/self/v/ph")) }), 26) }, { set: "/self/vy", to: 0 }] }] },
      { every: 1.2, then: [toward(), { if: gap(70), then: [{ sound: "humNear" }], else: [{ if: gap(150), then: [{ sound: "humMid" }], else: [{ sound: "humFar" }] }] }] },
      { on: "collide", tags: ["player", "wraith"], then: [{ inc: "/v/lives", by: -1 }, { sound: "hurt" }, { set: "/v/alert", to: 0 }, { set: "/a/x", to: pa("/v/sx") }, { set: "/a/y", to: pa("/v/sy") }, { if: lt(pa("/v/lives"), 1), then: [{ lose: true }] }] },
      { on: "collide", tags: ["player", "shard"], then: [{ remove: "b" }, { inc: "/v/shards", by: 1 }, { score: 25 }, { sound: "chime" }] },
      { on: "collide", tags: ["player", "exit"], then: [{ if: gte(pa("/v/shards"), pa("/v/need")), then: [{ score: add(100, call("round", { value: pa("/v/breath") })) }, { sound: "open" }, { if: gte(pa("/level"), MAPS.length - 1), then: [{ win: true }], else: [{ level: "next" }] }], else: [{ sound: "locked" }, { set: "/v/hint", to: "exit sealed, find shards" }] }] },
    ],
    sounds: {
      ping: { hz: 520, ms: 220, wave: "sine", vol: 0.5 }, tick: { hz: 880, ms: 70, wave: "triangle", vol: 0.35 }, chime: { hz: 1040, ms: 160, wave: "triangle" }, hurt: { hz: 110, ms: 320, wave: "square", vol: 0.5 },
      open: { hz: 660, ms: 320, wave: "sine" }, locked: { hz: 160, ms: 140, wave: "square", vol: 0.3 }, humFar: { hz: 196, ms: 260, wave: "sine", vol: 0.3 }, humMid: { hz: 330, ms: 200, wave: "sine", vol: 0.35 }, humNear: { hz: 587, ms: 140, wave: "triangle", vol: 0.4 },
    },
  };
}

// ---- the app around the game ------------------------------------------------------------------------------------------------------------------------------
const ACH = [
  ["first", "🌑", "First light", "Clear a cave.", call("eq", { a: pa("/$event/outcome"), b: "won" })],
  ["quick", "⚡", "Quick ears", "Clear all four caves in under 4 minutes.", all(call("eq", { a: pa("/$event/outcome"), b: "won" }), lt(pa("/$event/time"), 240))],
  ["deep", "🕳️", "Deep diver", "Reach the third cave.", gt(pa("/$event/level"), 1)],
  ["sharp", "🦇", "Sharp ear", "Score 300 or more in one run.", gt(pa("/$event/score"), 299)],
] as const;
const earcon = (hz: number) => toneUri({ hz, ms: 420, wave: "sine", vol: 0.4 });
const say = (when: J, name: string, args?: J): J => ({ op: "if", when, then: [{ op: "native", name, ...(args ? { args } : {}) }] });
const ev = (k: string) => pa(`/$event/${k}`);

export function echoApp(): J {
  const lbl = (id: string, t: string, o = {}) => text(id, t, { variant: "caption", ...o });
  const home = surface("home", ["head", "hint", "play", "stats", "nav"],
    row("head", ["t", "t_sp", "b_set"]), text("t", "# Hollowtone", { weight: 1 }), text("t_sp", ""), iconBtn("b_set", "cog-outline", "go_settings", "Settings"),
    lbl("hint", "Tap or Space: loud pulse. Swipe up or Shift: quiet pulse. Move: arrows, WASD, tilt or stick. Stillness refills your breath."),
    [{ id: "play", component: "Game", label: "Hollowtone: a dark cave. Send pulses, listen for the exit's hum, collect shards, avoid wraiths.", width: W, height: H, game: echoGame(), score: P("/score"), level: P("/level"), onEnd: { event: { name: "end" } } }],
    row("stats", ["s1", "s2", "s3"]), stat("s1", "Score", P("/score")), stat("s2", "Best", P("/best")), stat("s3", "Cave", add(pa("/level"), 1)),
    row("nav", ["n1", "n2", "n3", "n4"]), btn("n1", "How it works", "go_learn"), btn("n2", "Ear lab", "go_ears"), btn("n3", "Trophies", "go_ach"), btn("n4", "Best runs", "go_runs"));
  const learn = screen("learn", "How it works", ["body", "demo", "cap"],
    text("body", "The cave is black. A **pulse** sends a ring outward; stone, shards, the exit and wraiths glow where the ring crosses them, then fade.\n\n- **Loud pulse**: reaches far, but wraiths hear it and drift toward you for 3 seconds.\n- **Quiet pulse**: short reach, cheap, silent.\n- **Breath**: every pulse costs breath. Standing still refills it fastest.\n- **The hum**: the exit hums every second. Higher pitch means nearer.\n- **Shards**: collect them all to unseal the exit."),
    [{ id: "demo", component: "Skia", width: 300, height: 150, background: BG, "@accessibility": { label: "A ring spreading from a dot and lighting a wall" }, draw: [
      { t: "circle", x: 70, y: 75, r: 60, stroke: "#7dd3fc", width: 2 }, { t: "circle", x: 70, y: 75, r: 6, fill: "#334155" }, { t: "rect", x: 140, y: 20, w: 14, h: 110, fill: "#38bdf8" },
      { t: "shader", x: 170, y: 20, w: 120, h: 110, animate: true, uniforms: {}, src: "uniform float2 iResolution; uniform float iTime; half4 main(float2 p) { float2 c = p - iResolution * 0.5; float d = abs(length(c) - mod(iTime * 40.0, 55.0)); return half4(0.1, 0.55, 0.85, 1.0) * half(max(0.0, 1.0 - d / 5.0)); }" },
    ] }],
    lbl("cap", "Left: a pulse reaches stone and lights it. Right: the ring, moving."));
  const ears = screen("ears", "Ear lab", ["intro", "clips", "room", "lbl"],
    text("intro", "Train for audio-first play. The exit's hum rises in pitch as you get close. Listen to far, middle and near."),
    row("clips", ["e1", "e2", "e3"]), ...[["e1", "Far", 196], ["e2", "Middle", 330], ["e3", "Near", 587]].flatMap(([id, l, hz]) => btn(id as string, l as string, `hear_${id}`)),
    [{ id: "room", component: "Scene3D", height: 200, background: "black", environment: "night", "@accessibility": { label: "A top-down cave: you in the middle, the humming exit to the right" }, camera: { kind: "fixed", position: [0, 6, 0.01], target: [0, 0, 0] }, nodes: [
      { id: "you", kind: "sphere", size: 0.5, position: [-2, 0, 0], material: { preset: "matte", color: "muted" } },
      { id: "exit", kind: "sphere", size: 0.7, position: [2.5, 0, 0], material: { preset: "emissive", color: "warn" }, onTap: { event: { name: "hear_e3" } } },
      { id: "wall", kind: "box", size: [0.3, 0.5, 3], position: [0.5, 0, 0], material: { preset: "wire", color: "accent" } }] }],
    lbl("lbl", "Tap the glowing exit to hear it close."));
  const ach = screen("ach", "Trophies", ["list"], col("list", ACH.map((a) => `a_${a[0]}`)),
    ...ACH.flatMap((a) => row(`a_${a[0]}`, [`a_${a[0]}_i`, `a_${a[0]}_t`]).concat(text(`a_${a[0]}_i`, F("if", { condition: P(`/ach/${a[0]}`), then: a[1], else: "🔒" })), text(`a_${a[0]}_t`, `**${a[2]}** ${a[3]}`, { weight: 1 }))));
  const runs = screen("runs", "Best runs", ["top"], [{ id: "top", component: "List", children: { componentId: "run", path: "/top" } }], row("run", ["r_s", "r_o"]), text("r_s", F("formatString", { value: "${score}" }), { weight: 1 }), text("r_o", F("formatString", { value: "${outcome}, cave ${level}" })));
  const settings = screen("feel", "Feel", ["a1", "a2", "tilt", "calib"],
    [{ id: "a1", component: "CheckBox", label: "Haptic buzz at the end of a run", value: P("/settings/haptics") }], [{ id: "a2", component: "CheckBox", label: "Speak the result (audio-first)", value: P("/settings/speak") }],
    lbl("tilt", "Tilt steering reads the phone's motion; calibrate holding it the way you play."), btn("calib", "Calibrate tilt", "calibrate"));
  const hear = (id: string, hz: number) => [{ op: "native", name: "play", args: { uri: earcon(hz) } }, say(P("/settings/haptics"), "haptic")];
  return {
    $schema: schemaUrl(), spec: "2", name: "Hollowtone", description: "A dark cave game: send sound pulses, see edges flash where the echo returns, follow the exit's hum.",
    messages: [{ ...home, createSurface: { ...home.createSurface, dataModel: { score: 0, best: 0, level: 0, scores: [], top: [], ach: { first: false, quick: false, deep: false, sharp: false }, settings: { haptics: true, speak: true }, calib: {} } } }, learn, ears, ach, runs, settings],
    utopia: {
      id: "echo-game", icon: "ear-hearing", color: "#0ea5e9", category: "Games", permissions: { grants: ["accelerometer"] },
      data: { computed: { "/top": F("take", { list: F("sort", { list: P("/scores"), by: "score", desc: true }), n: 5 }) }, schema: { type: "object", properties: {
        scores: { type: "array", items: { type: "object", properties: { score: { type: "number" }, outcome: { type: "string" }, level: { type: "number" }, time: { type: "number" } } } },
      } } },
      actions: {
        end: [
          { op: "append", path: "/scores", item: { score: ev("score"), outcome: ev("outcome"), level: ev("level"), time: ev("time") }, top: true },
          { op: "if", when: gt(ev("score"), pa("/best")), then: [{ op: "add", path: "/best", value: ev("score") }] },
          ...ACH.map((a) => ({ op: "if", when: a[4], then: [{ op: "add", path: `/ach/${a[0]}`, value: true }] })),
          say(P("/settings/haptics"), "haptic"),
          say(P("/settings/speak"), "speak", F("formatString", { value: "Run over. ${/$event/outcome}. Score ${/$event/score}." })),
        ],
        go_settings: [{ op: "go", screen: "feel" }], go_learn: [{ op: "go", screen: "learn" }], go_ears: [{ op: "go", screen: "ears" }], go_ach: [{ op: "go", screen: "ach" }], go_runs: [{ op: "go", screen: "runs" }],
        hear_e1: hear("e1", 196), hear_e2: hear("e2", 330), hear_e3: hear("e3", 587),
        calibrate: [{ op: "native", name: "motion", into: "/calib" }, { op: "toast", message: "Tilt calibrated" }],
      },
    },
  };
}

/** The demo track: the real screens, a caption each. */
export const demo = () => ({ version: 1, title: "Hollowtone tour", steps: [
  { do: "caption", text: "Hollowtone: a dark cave. Send a pulse and the stone flashes where the echo returns." },
  { do: "highlight", target: { label: "Hollowtone: a dark cave. Send pulses, listen for the exit's hum, collect shards, avoid wraiths." } },
  { do: "tap", target: { label: "How it works" } }, { do: "caption", text: "Loud pulses reach far but wake the wraiths. Stillness refills your breath." },
  { do: "open", screen: "home" }, { do: "tap", target: { label: "Ear lab" } }, { do: "caption", text: "Train your ears: the exit hums higher as you near it." },
  { do: "open", screen: "home" }, { do: "tap", target: { label: "Trophies" } }, { do: "caption", text: "Trophies unlock as you clear caves." },
] });
if (process.argv[1]?.endsWith("echo.mts")) {
  writeFileSync("apps/echo-game.utopia.json", fmt(echoApp(), 160) + "\n"); writeFileSync("apps/demos/echo-game.demo.json", JSON.stringify(demo(), null, 1) + "\n"); console.log("wrote apps/echo-game.utopia.json and its demo");
}
