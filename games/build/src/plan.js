// The 2D plan view: the baseplate from above. Taller bricks are lighter; tap a square to put the chosen brick there (it lands on whatever is under it).
import { footprint } from "./rules.js";

const mix = (hex, k) => { const n = parseInt(hex.slice(1), 16), f = (v) => Math.round(v + (255 - v) * k); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };

export function createPlan(canvas, model) {
  const kit = model.kit, N = kit.baseplate.size, half = N / 2, dark = kit.theme.mode === "dark";
  const geo = () => { const cw = canvas.clientWidth, ch = canvas.clientHeight, s = Math.min(cw, ch) / (N + 0.8); return { cw, ch, s, ox: (cw - s * N) / 2, oy: (ch - s * N) / 2 }; };
  return {
    /** A pointer event's place on the plate, in studs from the middle. */
    at(e) { const r = canvas.getBoundingClientRect(), g = geo(); return [(e.clientX - r.left - g.ox) / g.s - half, (e.clientY - r.top - g.oy) / g.s - half]; },
    draw(target, tool, failed = new Set()) {
      const g = geo(), dpr = devicePixelRatio || 1, ctx = canvas.getContext("2d"), { s, ox, oy } = g;
      if (canvas.width !== Math.round(g.cw * dpr) || canvas.height !== Math.round(g.ch * dpr)) (canvas.width = Math.round(g.cw * dpr)), (canvas.height = Math.round(g.ch * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, g.cw, g.ch);
      ctx.save();
      ctx.translate(ox, oy);
      ctx.fillStyle = kit.baseplate.color;
      ctx.beginPath();
      ctx.roundRect(-s * 0.2, -s * 0.2, s * N + s * 0.4, s * N + s * 0.4, s * 0.5);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) if (!model.isVoid(x - half, z - half)) (ctx.beginPath(), ctx.arc((x + 0.5) * s, (z + 0.5) * s, s * 0.22, 0, 7), ctx.fill());
      for (const [vx, vz, w, d] of kit.baseplate.voids || []) { // a river or a gap
        ctx.fillStyle = "#4aa8d8";
        ctx.fillRect((vx + half) * s, (vz + half) * s, w * s, d * s);
        ctx.fillStyle = "rgba(255,255,255,0.18)";
        for (let i = 0; i < w; i += 2) ctx.fillRect((vx + half + i) * s + s * 0.2, (vz + half + (i % 4 ? 0.3 : 0.6)) * s, s * 0.9, s * 0.08);
      }
      for (const z of kit.zones || []) { // named patches the checks refer to
        ctx.setLineDash([s * 0.35, s * 0.25]);
        ctx.strokeStyle = dark ? "#ffffff" : "#16213a";
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.65;
        ctx.strokeRect((z.at[0] + half) * s, (z.at[1] + half) * s, z.size[0] * s, z.size[1] * s);
        ctx.globalAlpha = 1;
        ctx.setLineDash([]);
        ctx.fillStyle = dark ? "#ffffff" : "#16213a";
        ctx.font = `700 ${Math.max(10, s * 0.55)}px system-ui`;
        ctx.fillText(z.label || z.id, (z.at[0] + half) * s + 4, (z.at[1] + half) * s + Math.max(12, s * 0.7));
      }
      const top = Math.max(1, model.height());
      for (const b of [...model.bricks.values()].sort((a, c) => a.level - c.level)) {
        const [w, d] = footprint(kit, b.brick, b.rot), x = (b.x + half) * s, y = (b.z + half) * s, c = kit.palette[b.color], tint = (b.level / top) * 0.35;
        ctx.globalAlpha = kit.materials?.[b.color]?.opacity ?? 1;
        ctx.fillStyle = mix(c, tint);
        ctx.beginPath();
        ctx.roundRect(x + 1, y + 1, w * s - 2, d * s - 2, s * 0.14);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = failed.has(b.id) ? "#ff2d2d" : "rgba(0,0,0,0.22)";
        ctx.lineWidth = failed.has(b.id) ? 3 : 1.5;
        ctx.stroke();
        if (kit.bricks[b.brick].studs !== false) {
          ctx.fillStyle = "rgba(255,255,255,0.28)";
          for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) (ctx.beginPath(), ctx.arc(x + (i + 0.5) * s, y + (j + 0.5) * s, s * 0.2, 0, 7), ctx.fill());
        }
      }
      if (target) {
        const t = target.remove ? model.bricks.get(target.remove) : { ...target, brick: tool.kind, rot: tool.rot };
        if (t) {
          const [w, d] = footprint(kit, t.brick, t.rot);
          ctx.beginPath();
          ctx.roundRect((t.x + half) * s, (t.z + half) * s, w * s, d * s, s * 0.14);
          ctx.fillStyle = target.remove ? "rgba(214,59,59,0.45)" : kit.palette[tool.color];
          ctx.globalAlpha = 0.55;
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.strokeStyle = target.remove ? "#d63b3b" : dark ? "#fff" : "#16213a";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
      ctx.restore();
    },
  };
}
