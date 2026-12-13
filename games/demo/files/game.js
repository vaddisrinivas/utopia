// Orb Dash: steer the glowing orb with the pointer, collect cubes for 10 seconds.
// A small original demo of Utopia's bridge: it saves your best, posts each score, and shares scores with friends in a room. three.js is bundled beside it (three.min.js).
"use strict";
const $ = (id) => document.getElementById(id), log = (t) => ($("log").textContent = t);
const ROUND = 10;
const renderer = new THREE.WebGLRenderer({ canvas: $("c"), antialias: true });
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
camera.position.set(0, 9, 7), camera.lookAt(0, 0, 0);
scene.background = new THREE.Color(0x0b1020);
scene.add(new THREE.HemisphereLight(0xaab8ff, 0x101030, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(3, 8, 4), scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshStandardMaterial({ color: 0x1a2250 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const orb = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xaa7700 }));
scene.add(orb);
const cubes = [];
const cubeMat = new THREE.MeshStandardMaterial({ color: 0x4de1c1 });
for (let i = 0; i < 14; i++) {
  const c = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), cubeMat);
  cubes.push(c), scene.add(c);
}
const respawn = (c) => { const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 6; c.position.set(Math.cos(a) * r, 0.3, Math.sin(a) * r); };
cubes.forEach(respawn);

const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), at = new THREE.Vector3(), target = new THREE.Vector3();
addEventListener("pointermove", (e) => {
  ray.setFromCamera({ x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 }, camera);
  if (ray.ray.intersectPlane(floor, at)) target.copy(at).clampLength(0, 7.5);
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
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const w = innerWidth, h = innerHeight;
  if (renderer.domElement.width !== w || renderer.domElement.height !== h) renderer.setSize(w, h, false), (camera.aspect = w / h), camera.updateProjectionMatrix();
  orb.position.lerp(target, Math.min(1, dt * 8)).setY(0.5);
  cubes.forEach((c) => {
    c.rotation.y += dt * 2;
    if (left > 0 && c.position.distanceTo(orb.position) < 0.9) score++, respawn(c);
  });
  if (left > 0) { left -= dt; status(); if (left <= 0) void finish(); }
  renderer.render(scene, camera);
});
window.utopia.load().then((s) => { if (s) save = { ...save, ...s }; status(); }, () => status());
