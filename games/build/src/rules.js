// Build rules: a pure model of bricks on a baseplate, read from a game.build file. Placement, undo, the challenge's checks, the load test, and the room merge.
// The views (3D, AR, the top-down plan) only draw this and call it.
export const footprint = (kit, kind, rot = 0) => { const [w, d] = kit.bricks[kind].size; return rot % 180 ? [d, w] : [w, d]; };
const k3 = (x, z, l) => `${x},${z},${l}`;

export function newModel(kit) {
  const half = kit.baseplate.size / 2, bricks = new Map(), occ = new Map(), history = [];
  let next = 1;
  const isVoid = (x, z) => (kit.baseplate.voids || []).some(([vx, vz, w, d]) => x >= vx && x < vx + w && z >= vz && z < vz + d);
  const cellsOf = (b) => { const [w, d] = footprint(kit, b.brick, b.rot), out = []; for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) out.push([b.x + i, b.z + j]); return out; };
  const inPlate = (kind, x, z, rot) => { const [w, d] = footprint(kit, kind, rot); return x >= -half && z >= -half && x + w <= half && z + d <= half; };
  /** One more than the highest brick under the footprint (0 when nothing is). */
  const topLevel = (kind, x, z, rot) => {
    const [w, d] = footprint(kit, kind, rot), h = 80;
    let top = 0;
    for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) for (let l = h; l >= top; l--) if (occ.has(k3(x + i, z + j, l))) { top = l + 1; break; }
    return top;
  };
  /** The level a new brick would sit at, or -1: off the plate, or resting on nothing (every square below is a hole). */
  const levelFor = (kind, x, z, rot) => {
    if (!inPlate(kind, x, z, rot)) return -1;
    const l = topLevel(kind, x, z, rot), [w, d] = footprint(kit, kind, rot);
    if (l > 0) return l;
    for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) if (!isVoid(x + i, z + j)) return 0;
    return -1;
  };
  const clear = (b, level) => cellsOf(b).every(([x, z]) => { for (let l = level; l < level + kit.bricks[b.brick].height; l++) if (occ.has(k3(x, z, l))) return false; return true; });
  function add(b, id = next++) {
    const rec = { rot: 0, ...b, id };
    bricks.set(id, rec);
    for (const [x, z] of cellsOf(rec)) for (let l = rec.level; l < rec.level + kit.bricks[rec.brick].height; l++) occ.set(k3(x, z, l), id);
    return id;
  }
  function remove(id) {
    const b = bricks.get(id);
    if (!b) return null;
    bricks.delete(id);
    for (const [k, v] of [...occ]) if (v === id) occ.delete(k);
    return b;
  }
  const m = {
    kit, bricks, occ, isVoid, cellsOf, inPlate, topLevel, levelFor, clear,
    /** Place on top of what's there. Returns the id, or null if it can't go. */
    place(kind, x, z, rot, color, newId) {
      const level = levelFor(kind, x, z, rot);
      if (level < 0) return null;
      const id = add({ brick: kind, x, z, level, color, rot }, newId);
      history.push({ undo: "remove", id });
      return id;
    },
    take(id, forget) { const b = remove(id); b && !forget && history.push({ undo: "add", b }); return b; },
    undo() {
      const h = history.pop();
      if (!h) return null;
      if (h.undo === "remove") { remove(h.id); return { removed: h.id }; }
      return { added: add(h.b, h.b.id) };
    },
    /** Straight in, with no checks: the kit's own starting build, or bricks a room says are there. */
    load(list, ids) { for (const b of list) add(b, ids ? ids.shift() : next++); history.length = 0; },
    clearAll() { for (const id of [...bricks.keys()]) remove(id); history.length = 0; },
    /** Become a copy of another model of the same kit (a room's merged build), keeping its ids. */
    replace(o) { m.clearAll(); for (const b of o.bricks.values()) add({ ...b }, b.id); },
    list: () => [...bricks.values()].map(({ id, ...b }) => b),
    atCell(x, z) { let best = null; for (const b of bricks.values()) if (cellsOf(b).some(([cx, cz]) => cx === x && cz === z) && (!best || b.level > best.level)) best = b; return best; },
    height: () => Math.max(0, ...[...bricks.values()].map((b) => b.level + kit.bricks[b.brick].height)),
  };

  // ---- the challenge
  const touches = (a, b) => { // two bricks touch when they share a face
    const A = cellsOf(a), B = cellsOf(b), ha = kit.bricks[a.brick].height, hb = kit.bricks[b.brick].height;
    const overlapLevels = a.level < b.level + hb && b.level < a.level + ha;
    if (overlapLevels) return A.some(([x, z]) => B.some(([bx, bz]) => Math.abs(x - bx) + Math.abs(z - bz) === 1));
    if (a.level + ha === b.level || b.level + hb === a.level) return A.some(([x, z]) => B.some(([bx, bz]) => x === bx && z === bz));
    return false;
  };
  const inZone = (b, zone) => cellsOf(b).some(([x, z]) => x >= zone.at[0] && x < zone.at[0] + zone.size[0] && z >= zone.at[1] && z < zone.at[1] + zone.size[1]);
  const linked = (from, to) => {
    const z = (id) => kit.zones.find((q) => q.id === id), all = [...bricks.values()], seen = new Set(), queue = all.filter((b) => inZone(b, z(from)));
    queue.forEach((b) => seen.add(b.id));
    while (queue.length) {
      const a = queue.pop();
      if (inZone(a, z(to))) return true;
      for (const b of all) if (!seen.has(b.id) && touches(a, b)) (seen.add(b.id), queue.push(b));
    }
    return false;
  };
  m.checks = () => kit.challenge.checks.map((c) => {
    if (c.kind === "count") { const have = [...bricks.values()].filter((b) => (!c.brick || b.brick === c.brick) && (!c.color || b.color === c.color)).length; return { done: have >= c.min, label: `${c.min} ${c.color ? `${c.color} ` : ""}${c.brick ?? "bricks"}`, have, need: c.min }; }
    if (c.kind === "height") { const have = m.height(); return { done: have >= c.min, label: `Reach ${c.min} plates high`, have, need: c.min }; }
    const label = (id) => kit.zones.find((q) => q.id === id)?.label || id, done = linked(c.from, c.to);
    return { done, label: `Join ${label(c.from)} to ${label(c.to)}`, have: +done, need: 1 };
  });
  /** How many squares of a brick have something under them: the plate, or another brick. */
  const held = (b) => cellsOf(b).map(([x, z]) => (b.level === 0 ? !isVoid(x, z) : occ.has(k3(x, z, b.level - 1))));
  /** The load test: no brick may hang further past its support than `reach`, less one stud for every two weights. Returns { ok, failed: [ids] }. */
  m.testLoad = () => {
    const t = kit.challenge.test;
    if (!t) return { ok: true, failed: [] };
    const allowed = Math.max(1, t.reach - Math.floor(t.weights / 2)), failed = [];
    for (const b of bricks.values()) {
      const [w, d] = footprint(kit, b.brick, b.rot), ok = held(b), along = w >= d ? w : d, at = (i) => (w >= d ? Array.from({ length: d }, (_, j) => ok[i * d + j]) : Array.from({ length: w }, (_, j) => ok[j * d + i]));
      let run = 0, worst = 0, any = false;
      for (let i = 0; i < along; i++) { const s = at(i).some(Boolean); any ||= s; run = s ? 0 : run + 1; worst = Math.max(worst, run); }
      if (!any || worst > allowed) failed.push(b.id);
    }
    return { ok: !failed.length, failed, allowed };
  };
  /** Points: 100 for each check done, and for finishing them all a bonus for using fewer bricks. */
  m.score = () => { const c = m.checks(), n = c.filter((x) => x.done).length; return n * 100 + (n && n === c.length ? Math.max(0, 500 - bricks.size) : 0); };
  return m;
}

// ---- a shared room: one key a player, adds and deletes only, so nothing is ever lost (ADR 0022)
// A player's part is { adds: { "<n>": [brick, x, z, level, colour, rot, t] }, dels: ["<player>:<n>" or "s<i>"] }, bricks and colours by their index in the kit.
// The shared build is the union of every player's adds minus the union of every delete, replayed in time order; a brick whose spot has since been taken is stacked on top, never dropped.
export const kindsOf = (kit) => Object.keys(kit.bricks), colorsOf = (kit) => Object.keys(kit.palette);
export const encode = (kit, b, t) => [kindsOf(kit).indexOf(b.brick), b.x, b.z, b.level, colorsOf(kit).indexOf(b.color), b.rot || 0, t];

export function materialize(kit, parts) {
  const kinds = kindsOf(kit), colors = colorsOf(kit), dead = new Set(), all = [];
  (kit.build || []).forEach((b, i) => all.push({ id: `s${i}`, t: 0, b }));
  for (const [pid, part] of Object.entries(parts)) {
    if (!part || typeof part !== "object") continue;
    for (const id of part.dels || []) dead.add(id);
    for (const [n, a] of Object.entries(part.adds || {})) all.push({ id: `${pid}:${n}`, t: a[6], b: { brick: kinds[a[0]], x: a[1], z: a[2], level: a[3], color: colors[a[4]], rot: a[5] } });
  }
  const m = newModel(kit), ids = [];
  let bumped = 0;
  for (const { id, b } of all.filter((e) => !dead.has(e.id) && e.b.brick && e.b.color).sort((p, q) => p.t - q.t || (p.id < q.id ? -1 : 1))) {
    let level = b.level;
    while (!m.clear(b, level) && level < 80) level++;
    bumped += level !== b.level;
    m.load([{ ...b, level }], [id]);
    ids.push(id);
  }
  return { model: m, bumped };
}

/** Where a tool's brick would go if its middle were at (px, pz) studs: snapped to the studs and kept on the plate. { x, z, level } or null. */
export function snap(m, tool, px, pz) {
  const [w, d] = footprint(m.kit, tool.kind, tool.rot), half = m.kit.baseplate.size / 2, c = (v, a, b) => Math.max(a, Math.min(b, v));
  const x = c(Math.round(px - w / 2), -half, half - w), z = c(Math.round(pz - d / 2), -half, half - d), level = m.levelFor(tool.kind, x, z, tool.rot);
  return level < 0 ? null : { x, z, level };
}
