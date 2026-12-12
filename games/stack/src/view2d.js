// The 2D view: the well on a canvas, drawn from the core's state. Gems are rounded and lit from above; a row flash, sparks and a small shake mark clears and drops.
const roundRect = (ctx, x, y, w, h, r) => (ctx.beginPath(), ctx.roundRect(x, y, w, h, r));
const line = (ctx, a, b, c, d) => (ctx.beginPath(), ctx.moveTo(a, b), ctx.lineTo(c, d), ctx.stroke());
export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), f = (v) => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
export function gem(ctx, x, y, s, color, alpha = 1, scale = 1) {
  const p = s * 0.06, r = s * 0.22, inset = (s - s * scale) / 2, g = ctx.createLinearGradient(x, y, x, y + s);
  ctx.globalAlpha = alpha;
  g.addColorStop(0, shade(color, 0.25));
  g.addColorStop(1, shade(color, -0.18));
  roundRect(ctx, x + p + inset, y + p + inset, s - 2 * p - 2 * inset, s - 2 * p - 2 * inset, r);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.28)";
  roundRect(ctx, x + s * 0.2 + inset, y + s * 0.14 + inset, (s - 2 * inset) * 0.42, s * 0.12, s * 0.06);
  ctx.fill();
  ctx.globalAlpha = 1;
}
function ghostCell(ctx, x, y, s, color) {
  const p = s * 0.1;
  roundRect(ctx, x + p, y + p, s - 2 * p, s - 2 * p, s * 0.2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 1;
}
function fit(canvas) {
  const dpr = devicePixelRatio || 1, cw = canvas.clientWidth, ch = canvas.clientHeight;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) (canvas.width = Math.round(cw * dpr)), (canvas.height = Math.round(ch * dpr));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  return [ctx, cw, ch];
}
const wellFill = (def) => (def.theme.mode === "light" ? ["rgba(20,40,100,0.05)", "rgba(20,40,100,0.12)"] : ["rgba(255,255,255,0.035)", "rgba(255,255,255,0.08)"]);

/** Draw a hold or next piece into a small canvas. */
export function drawMini(canvas, core, p) {
  const [ctx, cw, ch] = fit(canvas);
  if (!p) return;
  const cells = core.shapes[p.kind].rots[0], xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]), minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(...xs) - minX + 1, h = Math.max(...ys) - minY + 1, s = Math.min(cw / Math.max(4.5, w + 0.5), ch / Math.max(2.8, h + 0.5));
  cells.forEach(([x, y], i) => gem(ctx, (cw - w * s) / 2 + (x - minX) * s, (ch - h * s) / 2 + (y - minY) * s, s, p.colors?.[i] ?? core.shapes[p.kind].color));
}

/** An opponent's board from the short strings `core.rows()` makes (one character a cell). */
export function drawRows(canvas, core, rows) {
  const [ctx, cw, ch] = fit(canvas), W = core.W, H = core.H, size = Math.min(cw / W, ch / H), ox = (cw - size * W) / 2, oy = (ch - size * H) / 2;
  roundRect(ctx, ox - 3, oy - 3, size * W + 6, size * H + 6, 6);
  ctx.fillStyle = wellFill(core.def)[0];
  ctx.fill();
  (rows || []).forEach((r, y) => [...r].forEach((c, x) => c !== "." && gem(ctx, ox + x * size, oy + y * size, size, core.colors["abcdefghijklmnopqrstuvwxyz".indexOf(c)] ?? "#6b7385")));
}

export function createView2D(canvas, core) {
  const fx = { particles: [], shake: 0, drawY: 0, seen: null };
  let rnd = 1;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647), rnd / 2147483647); // effects only; never the game's own random
  return {
    draw(dt) {
      const [ctx, cw, ch] = fit(canvas), { W, H, def } = core, size = Math.max(4, Math.floor(Math.min(cw / W, ch / H))), ox = Math.floor((cw - size * W) / 2), oy = Math.floor((ch - size * H) / 2);
      if (core.clearing && core.clearing !== fx.seen) {
        fx.seen = core.clearing;
        for (const [x, y] of core.clearing.cells) for (let i = 0; i < 2; i++) fx.particles.push({ x: x + 0.5, y: y + 0.5, vx: (rand() - 0.5) * 8, vy: -rand() * 8 - 2, life: 1, color: core.grid[y][x] || "#fff" });
        fx.shake = 6;
      }
      for (const p of fx.particles) (p.vy += (20 * dt) / 1000), (p.x += (p.vx * dt) / 1000), (p.y += (p.vy * dt) / 1000), (p.life -= dt / 700);
      fx.particles = fx.particles.filter((p) => p.life > 0);
      fx.shake *= 0.85;
      if (core.cur && core.cur !== fx.cur) (fx.cur = core.cur), (fx.drawY = core.cur.y); // a new piece appears where it is
      else if (core.cur) fx.drawY += (core.cur.y - fx.drawY) * Math.min(1, dt / 50);
      const [fill, edge] = wellFill(def);
      ctx.save();
      ctx.translate(ox + (rand() - 0.5) * fx.shake, oy + (rand() - 0.5) * fx.shake);
      roundRect(ctx, -6, -6, size * W + 12, size * H + 12, 14);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.strokeStyle = def.theme.grid;
      for (let x = 1; x < W; x++) line(ctx, x * size, 0, x * size, size * H);
      for (let y = 1; y < H; y++) line(ctx, 0, y * size, size * W, y * size);
      const flash = core.clearing ? new Set(core.clearing.cells.map(([x, y]) => `${x},${y}`)) : null;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const c = core.grid[y][x];
        if (!c) continue;
        if (flash?.has(`${x},${y}`)) { const k = core.clearing.t / 260; gem(ctx, x * size, y * size, size, "#ffffff", 1 - k, 1 - k * 0.6); }
        else gem(ctx, x * size, y * size, size, c);
      }
      if (core.cur && !core.over) {
        if (def.ghost) core.cells(core.cur, core.cur.rot, core.cur.x, core.ghostY()).forEach(([x, y], i) => y >= 0 && ghostCell(ctx, x * size, y * size, size, core.colorOf(core.cur, i)));
        core.cells(core.cur, core.cur.rot, core.cur.x, fx.drawY).forEach(([x, y], i) => y > -1 && gem(ctx, x * size, y * size, size, core.colorOf(core.cur, i)));
      }
      for (const p of fx.particles) {
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x * size, p.y * size, size * 0.12 * p.life + 1, 0, 7);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    },
  };
}
