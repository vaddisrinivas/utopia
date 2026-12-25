// Orb Dash: steer the glowing orb with the pointer, collect squares for 10 seconds.
// A small original demo of Utopia's bridge: it saves your best, posts each score, and shares scores with friends in a room. Plain WebGL, no library.
"use strict";
const $ = (id) => document.getElementById(id), log = (t) => ($("log").textContent = t);
const ROUND = 10;
// the whole renderer: each thing is one point, placed and sized in pixels, round when asked
const canvas = $("c"), gl = canvas.getContext("webgl");
if (!gl) throw new Error("This game needs WebGL");
const program = gl.createProgram();
for (const [type, source] of [
  [gl.VERTEX_SHADER, "attribute vec2 pos; uniform float size; void main() { gl_Position = vec4(pos, 0.0, 1.0); gl_PointSize = size; }"],
  [gl.FRAGMENT_SHADER, "precision mediump float; uniform vec3 color; uniform bool disc; void main() { if (disc && distance(gl_PointCoord, vec2(0.5)) > 0.5) discard; gl_FragColor = vec4(color, 1.0); }"],
]) { const sh = gl.createShader(type); gl.shaderSource(sh, source); gl.compileShader(sh); gl.attachShader(program, sh); }
gl.linkProgram(program);
gl.useProgram(program);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
const u = (name) => gl.getUniformLocation(program, name);
// positions are in field units, -8 to 8 both ways; the field fits the shorter side of the screen
const unit = () => Math.min(innerWidth, innerHeight) / 16;
const dot = (p, size, rgb, disc) => {
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([(p.x * unit() * 2) / innerWidth, (-p.y * unit() * 2) / innerHeight]), gl.STREAM_DRAW);
  gl.uniform1f(u("size"), size * unit()), gl.uniform3fv(u("color"), rgb), gl.uniform1i(u("disc"), disc);
  gl.drawArrays(gl.POINTS, 0, 1);
};
const orb = { x: 0, y: 0 }, target = { x: 0, y: 0 };
const respawn = (c) => { const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 6; c.x = Math.cos(a) * r, c.y = Math.sin(a) * r; };
const squares = Array.from({ length: 14 }, () => ({}));
squares.forEach(respawn);
addEventListener("pointermove", (e) => {
  target.x = Math.max(-7.5, Math.min(7.5, (e.clientX - innerWidth / 2) / unit()));
  target.y = Math.max(-7.5, Math.min(7.5, (e.clientY - innerHeight / 2) / unit()));
});

let left = 0, score = 0, save = { best: 0, plays: 0, me: "p" + Math.floor(Math.random() * 9000 + 1000) }, room = null;
const status = () => ($("status").textContent = left > 0 ? `Time ${left.toFixed(1)}  Score ${score}` : `Best ${save.best} · plays ${save.plays}`);

async function finish() {
  save.plays++, save.best = Math.max(save.best, score);
  status();
  try {
    await window.utopia.save(save);
    await window.utopia.score(score);
    const top = await window.utopia.scores();
    if (room) await window.utopia.room.set({ ...(room.state || {}), [save.me]: { score, at: Date.now() } });
    log("Scores: " + (top.map((r) => `${r.name} ${r.value}`).join(" · ") || "none yet"));
  } catch (e) {
    log("Not saved: " + e.message);
  }
}
$("start").onclick = () => { left = ROUND, score = 0, log(""); };
$("invite").onclick = async () => {
  try { log("Invite (send it to a friend): " + (await window.utopia.room.create())); } catch (e) { log(e.message); }
};
$("join").onclick = async () => {
  try { await window.utopia.room.join($("code").value.trim()); log("Joined the room"); } catch (e) { log(e.message); }
};
window.utopia.room.subscribe((r) => {
  room = r;
  if (r) log(`Room: ${r.people} here${r.waiting ? " (waiting to be let in)" : ""}. ` + Object.entries(r.state || {}).map(([k, v]) => `${k}: ${v.score}`).join("  "));
});

let last = performance.now();
const frame = (now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (canvas.width !== innerWidth || canvas.height !== innerHeight) canvas.width = innerWidth, canvas.height = innerHeight, gl.viewport(0, 0, innerWidth, innerHeight);
  orb.x += (target.x - orb.x) * Math.min(1, dt * 8), orb.y += (target.y - orb.y) * Math.min(1, dt * 8);
  gl.clearColor(0.043, 0.063, 0.125, 1), gl.clear(gl.COLOR_BUFFER_BIT);
  squares.forEach((c) => {
    if (left > 0 && Math.hypot(c.x - orb.x, c.y - orb.y) < 0.9) score++, respawn(c);
    dot(c, 0.6, [0.3, 0.88, 0.76], false);
  });
  dot(orb, 1, [1, 0.83, 0.3], true);
  if (left > 0) { left -= dt; status(); if (left <= 0) void finish(); }
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
window.utopia.load().then((s) => { if (s) save = { ...save, ...s }; status(); }, () => status());
