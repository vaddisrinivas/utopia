// The 2D view: a highway on the phone screen. Targets fall down a column for each lane to a hit line; tap a column (or press its key) as a target reaches the line.
// Duck bars cross the whole width: hold Duck while one passes.
export const columns = (R) => [...R.lanes].sort((a, b) => a.x - b.x || b.y - a.y);

function shape(ctx, kind, x, y, r) {
  ctx.beginPath();
  if (kind === "star") for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, d = i % 2 ? r * 0.5 : r * 1.15; ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  else if (kind === "ring") { ctx.arc(x, y, r, 0, 7); ctx.arc(x, y, r * 0.55, 0, 7, true); }
  else if (kind === "glove") ctx.ellipse(x, y, r * 1.05, r * 0.9, 0, 0, 7);
  else ctx.arc(x, y, r, 0, 7);
  ctx.closePath();
}

export function createView2D(canvas, R) {
  const cols = columns(R), fx = [];
  return {
    cols,
    /** The lane a pointer at `x` (client px) is over. */
    laneAt(e) { const r = canvas.getBoundingClientRect(); return cols[Math.max(0, Math.min(cols.length - 1, Math.floor(((e.clientX - r.left) / r.width) * cols.length)))].id; },
    hit(id) { fx.push({ id, t: 0 }); },
    draw(run, dt) {
      const dpr = devicePixelRatio || 1, cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) (canvas.width = Math.round(cw * dpr)), (canvas.height = Math.round(ch * dpr));
      const ctx = canvas.getContext("2d"), colW = cw / cols.length, hitY = ch * 0.72, pps = hitY / run.travel, t = run.t, color = (l) => R.colors[l.hand];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      cols.forEach((l, i) => { // lane columns
        const g = ctx.createLinearGradient(0, 0, 0, ch);
        g.addColorStop(0, "rgba(255,255,255,0)");
        g.addColorStop(1, `${color(l)}30`);
        ctx.fillStyle = g;
        ctx.fillRect(i * colW + 3, 0, colW - 6, ch);
        ctx.strokeStyle = `${color(l)}55`;
        ctx.lineWidth = 1;
        ctx.strokeRect(i * colW + 3.5, 0.5, colW - 7, ch);
      });
      const r = Math.min(colW * 0.36, 34);
      cols.forEach((l, i) => { // the hit ring and the key under it
        const x = (i + 0.5) * colW, pulse = fx.find((f) => f.id === l.id);
        ctx.strokeStyle = color(l);
        ctx.globalAlpha = pulse ? 1 : 0.55;
        ctx.lineWidth = pulse ? 5 : 3;
        shape(ctx, "orb", x, hitY, r * (pulse ? 1.15 : 1));
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.font = `700 ${Math.max(11, r * 0.5)}px system-ui`;
        ctx.textAlign = "center";
        ctx.fillText(l.key.toUpperCase(), x, hitY + r + 22);
        if (l.label && colW > 70) { ctx.font = `600 ${Math.max(10, r * 0.36)}px system-ui`; ctx.fillStyle = "rgba(255,255,255,0.5)"; ctx.fillText(l.label, x, hitY + r + 40); }
      });
      for (const b of run.bars) { // duck bars
        const y = hitY - (b.at - t) * pps;
        if (b.done || y < -20 || y > ch) continue;
        ctx.fillStyle = R.colors.bar;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.roundRect(8, y - 8, cw - 16, 16, 8);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#1b1446";
        ctx.font = "800 11px system-ui";
        ctx.fillText("DUCK", cw / 2, y + 4);
      }
      for (const n of run.notes) {
        const y = hitY - (n.at - t) * pps;
        if (n.done || y < -r || y > ch + r) continue;
        const i = cols.findIndex((l) => l.id === n.lane), x = (i + 0.5) * colW, c = color(cols[i]);
        const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r * 1.2);
        g.addColorStop(0, "#fff");
        g.addColorStop(0.35, c);
        g.addColorStop(1, `${c}`);
        ctx.shadowColor = c;
        ctx.shadowBlur = 16;
        ctx.fillStyle = g;
        shape(ctx, R.target.shape, x, y, r);
        ctx.fill("evenodd");
        ctx.shadowBlur = 0;
      }
      for (const f of fx) f.t += dt;
      while (fx.length && fx[0].t > 160) fx.shift();
    },
  };
}
