// The 2D renderer: the same world items, drawn on a canvas with a shear (oblique) projection, lit faces and back-to-front order. No WebGL needed.
import { colorOf, rgb } from "./theme.js";

const TAU = Math.PI * 2;
const norm = (v) => {
  const l = Math.hypot(...v);
  return v.map((a) => a / l);
};
const LIGHT = norm([-0.35, 0.85, 0.45]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Faces (convex polygons with an outward normal) of one item, in world coordinates. */
function faces(it, vis, out) {
  const push = (pts, n, z) => vis(n) && out.push({ pts, n, z });
  if (it.k === "b") {
    const x0 = it.x - it.w / 2, x1 = it.x + it.w / 2, y0 = it.y - it.h / 2, y1 = it.y + it.h / 2, z0 = it.z - it.d / 2, z1 = it.z + it.d / 2;
    push([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], z1);
    push([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], it.z);
    push([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], it.z);
    push([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], it.z);
    push([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], it.z);
    push([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], z0);
  } else {
    const n = clamp(Math.ceil(it.da / 0.2), 1, 40), full = it.da >= TAU - 0.01, yb = it.y, yt = it.y + it.h;
    const P = (r, a, y) => [it.x + r * Math.sin(a), y, it.z + r * Math.cos(a)];
    const at = (i) => it.a0 + (it.da * i) / n;
    const top = [];
    for (let i = 0; i <= n; i++) top.push(P(it.r1, at(i), yt));
    if (it.r0 > 0.001) for (let i = n; i >= 0; i--) top.push(P(it.r0, at(i), yt));
    else if (!full) top.push([it.x, yt, it.z]);
    push(top, [0, 1, 0], it.z);
    for (let i = 0; i < n; i++) {
      const am = (at(i) + at(i + 1)) / 2;
      push([P(it.r1, at(i), yb), P(it.r1, at(i + 1), yb), P(it.r1, at(i + 1), yt), P(it.r1, at(i), yt)], [Math.sin(am), 0, Math.cos(am)], it.z + it.r1 * Math.cos(am));
      if (it.r0 > 0.001) push([P(it.r0, at(i + 1), yb), P(it.r0, at(i), yb), P(it.r0, at(i), yt), P(it.r0, at(i + 1), yt)], [-Math.sin(am), 0, -Math.cos(am)], it.z + it.r0 * Math.cos(am));
    }
    if (!full) {
      const cap = (a, k) => push([P(it.r0, a, yb), P(it.r1, a, yb), P(it.r1, a, yt), P(it.r0, a, yt)], [k * Math.cos(a), 0, -k * Math.sin(a)], it.z + ((it.r0 + it.r1) / 2) * Math.cos(a));
      cap(it.a0, -1);
      cap(it.a0 + it.da, 1);
    }
  }
}

export function view2d(canvas) {
  const ctx = canvas.getContext("2d");
  let W = 1, H = 1, dpr = 1, at = { ox: 0, cx: 0, sc: 1 };
  return {
    /** The world x under screen x `px` (the lanes' floor). */
    pickX: (px) => (px - at.ox) / at.sc + at.cx,
    resize(w, h, d) {
      W = w;
      H = h;
      dpr = d;
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    },
    draw(frame, th, shake = 0) {
      const { items, cam, p2, fog } = frame, [xz, yy, yz] = p2;
      const proj = (x, y, z) => [x + xz * z, y * yy + yz * z];
      const [cx, cy] = proj(...cam.t);
      const sc = Math.min(W / cam.w, H / cam.h), ox = W / 2 + (Math.random() - 0.5) * shake * 14, oy = H * 0.53 + (Math.random() - 0.5) * shake * 14;
      at = { ox, cx, sc };
      const S = (x, y, z) => {
        const [a, b] = proj(x, y, z);
        return [ox + (a - cx) * sc, oy - (b - cy) * sc];
      };
      const view = [-xz, -yz / yy, 1]; // the direction toward the viewer along which the projection collapses
      const vis = (n) => n[0] * view[0] + n[1] * view[1] + n[2] * view[2] > 1e-6;
      const fade = (z) => (fog ? 1 - clamp((cam.t[2] - z - fog[0]) / (fog[1] - fog[0]), 0, 1) : 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const list = [], fs = [];
      for (const it of items) {
        const col = rgb(colorOf(th, it.c)), a = it.o * fade(it.z);
        if (a <= 0.01) continue;
        if (it.k === "b" || it.k === "a") {
          fs.length = 0;
          faces(it, vis, fs);
          for (const f of fs) list.push({ t: "p", z: f.z, f, col, a, e: it.e, it });
        } else if (it.k === "o") list.push({ t: "o", z: it.z, col, a, e: it.e, it });
        else if (it.k === "r") {
          const arc = (t0, t1) => Array.from({ length: 19 }, (_, i) => {
            const t = t0 + ((t1 - t0) * i) / 18, s = Math.sin(t), c = Math.cos(t);
            return it.ax === "z" ? [it.x + it.r * c, it.y + it.r * s, it.z] : [it.x, it.y + it.r * s, it.z + it.r * c];
          });
          if (it.ax === "z") list.push({ t: "r", z: it.z, pts: arc(0, TAU), col, a, e: it.e, it }); // facing the viewer: one piece
          else list.push({ t: "r", z: it.z - it.r * 0.5, pts: arc(Math.PI / 2, (3 * Math.PI) / 2), col, a, e: it.e, it }, { t: "r", z: it.z + it.r * 0.5, pts: arc(-Math.PI / 2, Math.PI / 2), col, a, e: it.e, it }); // side-on: half behind what is inside it, half in front
        } else if (it.k === "l") list.push({ t: "l", z: (it.z + it.z2) / 2, col, a, e: it.e, it });
      }
      list.sort((p, q) => p.z - q.z);
      for (const d of list) {
        const it = d.it, rgba = (k, al = d.a) => `rgba(${Math.round(Math.min(255, d.col[0] * k))},${Math.round(Math.min(255, d.col[1] * k))},${Math.round(Math.min(255, d.col[2] * k))},${al})`;
        if (d.t === "p") {
          const k = 0.4 + 0.62 * Math.max(0, d.f.n[0] * LIGHT[0] + d.f.n[1] * LIGHT[1] + d.f.n[2] * LIGHT[2]) + d.e * 0.35;
          ctx.beginPath();
          d.f.pts.forEach((p, i) => ctx[i ? "lineTo" : "moveTo"](...S(...p)));
          ctx.closePath();
          ctx.fillStyle = rgba(k);
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = rgba(k * 0.72, d.a * 0.9);
          ctx.stroke();
          if (d.e > 0) {
            ctx.globalCompositeOperation = "lighter";
            ctx.fillStyle = rgba(1.2, d.a * d.e * 0.28);
            ctx.fill();
            ctx.globalCompositeOperation = "source-over";
          }
        } else if (d.t === "o") {
          const [x, y] = S(it.x, it.y, it.z), r = Math.max(1, it.r * sc);
          if (d.e > 0) {
            const g = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * (1.6 + d.e));
            g.addColorStop(0, rgba(1, d.a * d.e * 0.5));
            g.addColorStop(1, rgba(1, 0));
            ctx.globalCompositeOperation = "lighter";
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(x, y, r * (1.6 + d.e), 0, TAU);
            ctx.fill();
            ctx.globalCompositeOperation = "source-over";
          }
          const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
          g.addColorStop(0, rgba(1.5 + d.e * 0.3));
          g.addColorStop(0.55, rgba(1));
          g.addColorStop(1, rgba(0.55));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.fill();
        } else if (d.t === "r") {
          ctx.beginPath();
          d.pts.forEach((p, i) => ctx[i ? "lineTo" : "moveTo"](...S(...p)));
          ctx.lineWidth = Math.max(1.5, it.t * 2 * sc);
          ctx.strokeStyle = rgba(1.1 + d.e * 0.3);
          ctx.stroke();
          if (d.e > 0.2) {
            ctx.globalCompositeOperation = "lighter";
            ctx.lineWidth *= 1.9;
            ctx.strokeStyle = rgba(1, d.a * d.e * 0.18);
            ctx.stroke();
            ctx.globalCompositeOperation = "source-over";
          }
        } else {
          ctx.beginPath();
          ctx.moveTo(...S(it.x, it.y, it.z));
          ctx.lineTo(...S(it.x2, it.y2, it.z2));
          ctx.lineWidth = Math.max(1, it.r * 2 * sc);
          ctx.strokeStyle = rgba(1 + d.e * 0.3);
          ctx.stroke();
        }
      }
    },
  };
}
