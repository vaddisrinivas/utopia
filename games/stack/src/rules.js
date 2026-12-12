// Stack rules: a pure, seeded state machine read from a game.stack file. The same seed, inputs and time steps give the same game (the tests pin it); the views only read it.
export const GARBAGE = "#6b7385";
const CLEAR_MS = 260;

export function mulberry(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const norm = (c) => {
  const mx = Math.min(...c.map((p) => p[0])), my = Math.min(...c.map((p) => p[1]));
  return c.map(([x, y]) => `${x - mx},${y - my}`).sort().join(";");
};
/** The distinct turns of a piece, clockwise about the middle of its box. A turn that only slides the same shape (a square, a cross) isn't a new turn. */
export function rotations(cells) {
  const out = [cells], n = Math.max(...cells.flat()) + 1;
  for (let i = 1; i < 4; i++) {
    const r = out[i - 1].map(([x, y]) => [n - 1 - y, x]);
    if (out.some((o) => norm(o) === norm(r))) break;
    out.push(r);
  }
  return out;
}

export function newStack(def, seed = 1) {
  const W = def.board.width, H = def.board.height, match = def.clear.kind === "match", rng = mulberry(seed), grng = mulberry(seed ^ 0x9e3779b9);
  const shapes = def.pieces.map((p) => ({ ...p, rots: match ? [p.cells] : rotations(p.cells) }));
  const s = { def, W, H, shapes, match, events: [], sent: 0, pending: 0, seed };
  let bag = [];

  const draw = () => {
    let kind;
    if (def.randomizer === "bag") {
      if (!bag.length) {
        bag = shapes.map((_, i) => i);
        for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      }
      kind = bag.pop();
    } else kind = Math.floor(rng() * shapes.length);
    return { kind, colors: match ? shapes[kind].cells.map(() => def.clear.gems[Math.floor(rng() * def.clear.gems.length)]) : undefined };
  };
  const cellsOf = (p, rot = p.rot, x = p.x, y = p.y) => shapes[p.kind].rots[rot].map(([cx, cy]) => [cx + x, cy + y]);
  const colorOf = (p, i) => p.colors?.[i] ?? shapes[p.kind].color;
  const fits = (x, y, rot) => cellsOf(s.cur, rot, x, y).every(([cx, cy]) => cx >= 0 && cx < W && cy < H && (cy < 0 || !s.grid[cy][cx]));
  const busy = () => s.over || s.paused || !!s.clearing;
  const emit = (e) => s.events.push(e);

  function reset() {
    Object.assign(s, { grid: Array.from({ length: H }, () => Array(W).fill(null)), queue: [], hold: null, canHold: true, score: 0, clears: 0, level: 1, combo: -1, over: false, won: false, paused: false, t: 0, acc: 0, lockAcc: 0, clearing: null, sent: 0, pending: 0, dropMs: def.speed.startMs });
    bag = [];
    while (s.queue.length < def.preview + 1) s.queue.push(draw());
    spawn();
  }
  function spawn(p) {
    p ??= (s.queue.push(draw()), s.queue.shift());
    const cells = shapes[p.kind].rots[0], w = Math.max(...cells.map((c) => c[0])) + 1;
    s.cur = { kind: p.kind, colors: p.colors, rot: 0, x: Math.floor((W - w) / 2), y: -Math.min(...cells.map((c) => c[1])) };
    if (!fits(s.cur.x, s.cur.y, 0)) end(false);
  }
  function end(won) {
    if (s.over) return;
    s.over = true;
    s.won = won;
    emit(won ? "won" : "over");
  }

  const move = (dx) => !busy() && fits(s.cur.x + dx, s.cur.y, s.cur.rot) && ((s.cur.x += dx), (s.lockAcc = 0), emit("move"), true);
  function rotate(dir = 1) {
    if (busy()) return;
    if (match) return (dir > 0 ? s.cur.colors.unshift(s.cur.colors.pop()) : s.cur.colors.push(s.cur.colors.shift()), emit("rotate"));
    const n = shapes[s.cur.kind].rots.length, r = (s.cur.rot + dir + n) % n;
    for (const [kx, ky] of [[0, 0], [-1, 0], [1, 0], [0, -1], [-2, 0], [2, 0], [0, -2]]) {
      if (fits(s.cur.x + kx, s.cur.y + ky, r)) return (Object.assign(s.cur, { x: s.cur.x + kx, y: s.cur.y + ky, rot: r }), (s.lockAcc = 0), emit("rotate"));
    }
  }
  function soft() {
    if (busy() || !fits(s.cur.x, s.cur.y + 1, s.cur.rot)) return;
    s.cur.y++;
    s.score += def.scoring.softDrop;
    s.acc = 0;
  }
  function hard() {
    if (busy()) return;
    let d = 0;
    while (fits(s.cur.x, s.cur.y + 1, s.cur.rot)) (s.cur.y++, d++);
    s.score += d * def.scoring.hardDrop;
    emit("drop");
    lock();
  }
  function holdPiece() {
    if (busy() || !def.hold || !s.canHold) return;
    const k = { kind: s.cur.kind, colors: s.cur.colors };
    if (s.hold === null) (s.hold = k), spawn();
    else { const h = s.hold; (s.hold = k), spawn(h); }
    s.canHold = false;
    emit("hold");
  }
  const ghostY = () => { let y = s.cur.y; while (fits(s.cur.x, y + 1, s.cur.rot)) y++; return y; };

  function lock() {
    const own = cellsOf(s.cur);
    own.forEach(([x, y], i) => y >= 0 && (s.grid[y][x] = colorOf(s.cur, i)));
    if (own.some(([, y]) => y < 0)) return end(false);
    s.canHold = true;
    s.cur = null;
    emit("lock");
    resolve();
  }
  const fullRows = () => {
    const out = [];
    for (let y = 0; y < H; y++) if (s.grid[y].every(Boolean)) for (let x = 0; x < W; x++) out.push([x, y]);
    return out;
  };
  /** Cells in a line of `min` or more of one gem colour: across, down and both diagonals. */
  const matches = () => {
    const out = new Map(), min = def.clear.min;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = s.grid[y][x];
      if (!c || c === GARBAGE) continue;
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        if (s.grid[y - dy]?.[x - dx] === c) continue; // not the start of a run
        const run = [];
        for (let i = 0; s.grid[y + dy * i]?.[x + dx * i] === c; i++) run.push([x + dx * i, y + dy * i]);
        if (run.length >= min) run.forEach(([a, b]) => out.set(`${a},${b}`, [a, b]));
      }
    }
    return [...out.values()];
  };
  function resolve() {
    const found = match ? matches() : fullRows();
    if (!found.length) {
      s.combo = -1;
      if (s.pending) { addGarbage(s.pending); s.pending = 0; }
      return spawn();
    }
    s.combo++;
    const mult = def.scoring.levelMultiplier ? s.level : 1, rows = found.length / W;
    s.clearing = { cells: found, t: 0 };
    if (match) s.score += found.length * (def.scoring.gem ?? 10) * (1 + s.combo) * mult;
    else {
      s.score += (def.scoring.rows[Math.min(rows, def.scoring.rows.length - 1)] + Math.max(0, s.combo) * def.scoring.combo) * mult;
      if (def.versus) {
        const out = def.versus.garbage[Math.min(rows, def.versus.garbage.length - 1)], cancel = Math.min(out, s.pending);
        s.pending -= cancel;
        s.sent += out - cancel;
      }
    }
    s.clears += match ? found.length : rows;
    const lv = 1 + Math.floor(s.clears / def.speed.linesPerLevel);
    if (lv !== s.level) { s.level = lv; s.dropMs = Math.max(def.speed.minMs, def.speed.startMs * def.speed.factor ** (lv - 1)); emit("level"); }
    emit(rows >= 4 || found.length >= 6 ? "big" : "clear");
    if (def.goal?.clears && s.clears >= def.goal.clears) end(true);
  }
  function finishClear() {
    const gone = new Set(s.clearing.cells.map(([x, y]) => `${x},${y}`));
    s.clearing = null;
    if (match) {
      for (const k of gone) { const [x, y] = k.split(",").map(Number); s.grid[y][x] = null; }
      for (let x = 0; x < W; x++) { // gems fall
        const col = s.grid.map((r) => r[x]).filter(Boolean);
        for (let y = H - 1, i = col.length - 1; y >= 0; y--) s.grid[y][x] = i >= 0 ? col[i--] : null;
      }
      return s.over ? undefined : resolve();
    }
    const rows = new Set([...gone].map((k) => +k.split(",")[1]));
    s.grid = [...Array.from({ length: rows.size }, () => Array(W).fill(null)), ...s.grid.filter((_, y) => !rows.has(y))];
    if (s.pending) { addGarbage(s.pending); s.pending = 0; }
    if (!s.over) spawn();
  }
  /** `n` rows of rubble rise from below, each with one hole. */
  function addGarbage(n) {
    for (let i = 0; i < n; i++) {
      if (s.grid[0].some(Boolean)) return end(false);
      const hole = Math.floor(grng() * W);
      s.grid.shift();
      s.grid.push(Array.from({ length: W }, (_, x) => (x === hole ? null : GARBAGE)));
    }
    emit("garbage");
    for (let i = 0; i < n && s.cur && !fits(s.cur.x, s.cur.y, s.cur.rot); i++) s.cur.y--;
    if (s.cur && !fits(s.cur.x, s.cur.y, s.cur.rot)) end(false);
  }

  function tick(dt) {
    if (s.over || s.paused) return;
    s.t += dt;
    if (def.goal?.timeMs && s.t >= def.goal.timeMs) return end(true);
    if (s.clearing) {
      s.clearing.t += dt;
      if (s.clearing.t > CLEAR_MS) finishClear();
      return;
    }
    s.acc += dt;
    if (!fits(s.cur.x, s.cur.y + 1, s.cur.rot)) {
      s.lockAcc += dt;
      if (s.lockAcc > def.lockDelayMs) (s.lockAcc = 0), lock();
    } else if (s.acc >= s.dropMs) (s.acc = 0), s.cur.y++;
  }

  Object.assign(s, {
    left: () => move(-1), right: () => move(1), cw: () => rotate(1), ccw: () => rotate(-1), soft, hard, holdPiece, tick, ghostY, restart: reset,
    cells: cellsOf, colorOf, receive: (n) => (s.pending += n), pause: () => !s.over && (s.paused = !s.paused),
    /** Every event since the last call (for sound and effects). */
    drain: () => s.events.splice(0),
    /** The score a game ends with: a sprint that finishes under its par time earns a bonus. */
    final: () => s.score + (def.goal?.clears && s.won ? Math.max(0, Math.floor(((def.goal.parMs ?? 180000) - s.t) / 1000)) * 25 : 0),
    /** The board as short strings, one character a cell, for an opponent's mini board. */
    rows: () => s.grid.map((r) => r.map((c) => (c ? "abcdefghijklmnopqrstuvwxyz"[colors.indexOf(c)] ?? "x" : ".")).join("")),
  });
  const colors = [...new Set([...def.pieces.map((p) => p.color), ...(match ? def.clear.gems : []), GARBAGE])];
  s.colors = colors;
  reset();
  return s;
}
