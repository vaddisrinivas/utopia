// The 3D view of a Move run (three.js): a lit stage, rails, a ring for each lane and glowing targets flying toward you.
// The same scene is the VR stage (fists are the controllers) and, standing on your floor, the AR "workout in your room". All of it lives in `world`.
import * as THREE from "three";

const DIST = 16; // metres from the first sight of a target to the hit line

export function createScene(host, R, run) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.xr.enabled = true;
  renderer.toneMapping = THREE.NeutralToneMapping;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), fog = new THREE.Color(R.colors.fog), world = new THREE.Group();
  scene.background = fog;
  scene.fog = new THREE.Fog(fog, 6, DIST + 2);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 100);
  camera.position.set(0, 1.35, 1.7);
  camera.lookAt(0, 1.2, -4);
  scene.add(new THREE.HemisphereLight(0x8899ff, 0x110022, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(2, 4, 3);
  scene.add(key, world);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 60), new THREE.MeshStandardMaterial({ color: R.colors.floor, roughness: 0.6, metalness: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = -25;
  const grid = new THREE.GridHelper(60, 60, 0x6b5cff, 0x2a2370);
  grid.position.set(0, 0.002, -25);
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  world.add(floor, grid);
  for (const [x, c] of [[-1.6, R.colors.left], [1.6, R.colors.right]]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 60), new THREE.MeshBasicMaterial({ color: c })); rail.position.set(x, 0.02, -25); world.add(rail); }

  let size = R.target.size;
  const geo = { orb: new THREE.IcosahedronGeometry(size, 2), glove: new THREE.SphereGeometry(size, 24, 16).scale(1.05, 0.9, 1.2), ring: new THREE.TorusGeometry(size * 0.9, size * 0.33, 16, 32), star: new THREE.OctahedronGeometry(size * 1.25) }[R.target.shape];
  const ringGeo = new THREE.RingGeometry(size * 1.15, size * 1.3, 48), speedOf = (d) => d / run.travel;
  let speed = speedOf(DIST);
  const lanes = R.lanes.map((l) => { const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: R.colors[l.hand], transparent: true, opacity: 0.4, side: THREE.DoubleSide })); world.add(m); return { l, m }; });
  let spread = 1;
  const layout = (s) => { spread = s; lanes.forEach(({ l, m }) => m.position.set(l.x * s, l.y, 0)); };
  layout(1);
  const laneAt = (id) => R.lanes.find((l) => l.id === id);

  const halo = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,.9)"); r.addColorStop(0.35, "rgba(255,255,255,.25)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  let meshes = [], barMeshes = [];
  function setRun(r) { // meshes for a new chart (a new difficulty)
    for (const m of [...meshes, ...barMeshes]) world.remove(m);
    meshes = r.notes.map((n) => {
      const c = new THREE.Color(R.colors[laneAt(n.lane).hand]), m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6, roughness: 0.25, metalness: 0.1 }));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(0.9);
      m.add(glow);
      m.visible = false;
      m.userData.note = n;
      world.add(m);
      return m;
    });
    barMeshes = r.bars.map(() => { const m = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: R.colors.bar, emissive: R.colors.bar, emissiveIntensity: 1.2 })); m.position.y = 1.32; m.visible = false; world.add(m); return m; });
  }
  setRun(run);

  const bursts = [];
  const burst = (pos, color) => { const m = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.08, 40), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); m.position.copy(pos); world.add(m); bursts.push({ m, t: 0 }); };

  // fists: the controllers in VR
  const fists = [];
  for (let i = 0; i < 2; i++) {
    const c = renderer.xr.getController(i);
    c.addEventListener("connected", (e) => { const hand = e.data.handedness === "right" ? "right" : "left"; c.userData.hand = hand; c.add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 24, 16), new THREE.MeshStandardMaterial({ color: R.colors[hand], emissive: R.colors[hand], emissiveIntensity: 1 }))); });
    scene.add(c);
    fists.push(c);
  }

  const ray = new THREE.Raycaster(), p = new THREE.Vector3();
  /** The target a ray points at (the nearest to the ray, within a forgiving distance), or null. */
  function pick(origin, dir, reach = 0.3) {
    ray.set(origin, dir);
    let best = null, bd = Infinity;
    for (const m of meshes) {
      if (!m.visible || m.userData.note.done) continue;
      m.getWorldPosition(p);
      const d = Math.sqrt(ray.ray.distanceSqToPoint(p)) / Math.max(0.2, world.scale.x);
      if (d < reach && d < bd) (bd = d), (best = m.userData.note);
    }
    return best;
  }
  /** A tap on screen at client (x, y): a target under it, else the lane whose ring is nearest. */
  function fromScreen(e) {
    const r = renderer.domElement.getBoundingClientRect(), ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const note = pick(ray.ray.origin.clone(), ray.ray.direction.clone(), 0.35);
    if (note) return { note };
    let best = null, bd = 0.25;
    for (const { l, m } of lanes) { const q = m.getWorldPosition(new THREE.Vector3()).project(camera), d = Math.hypot(q.x - ndc.x, q.y - ndc.y); if (d < bd) (bd = d), (best = l.id); }
    return best ? { lane: best } : null;
  }
  const ringFlash = (id) => { const m = lanes.find((x) => x.l.id === id)?.m; if (m) (m.material.opacity = 0.95), setTimeout(() => (m.material.opacity = 0.4), 90); };

  function resize() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = w < h ? 88 : 70;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);
  resize();

  const wp = new THREE.Vector3();
  return {
    renderer, scene, camera, world, floor, grid, host, layout, setRun, pick, fromScreen, ringFlash, burst: (id) => { const m = lanes.find((x) => x.l.id === id)?.m; m && burst(m.getWorldPosition(new THREE.Vector3()).sub(world.position), R.colors[laneAt(id).hand]); },
    /** AR: no stage, no sky (your room shows through) and targets arrive over 4 m instead of 16. */
    ar(on) { floor.visible = grid.visible = !on; scene.background = on ? null : fog; scene.fog = on ? null : new THREE.Fog(fog, 6, DIST + 2); speed = speedOf(on ? 4 : DIST); },
    update(r, dt) {
      const t = r.t, xrOn = renderer.xr.isPresenting;
      grid.position.z = -25 + ((t * speed) % 1);
      for (const m of meshes) {
        const n = m.userData.note;
        if (n.done) { m.visible = false; continue; }
        const z = -(n.at - t) * speed, l = laneAt(n.lane);
        m.visible = z > -(r.ar ? 4 : DIST) - 1 && z < 1.2;
        m.position.set(l.x * spread, l.y, z);
        m.rotation.y += 0.02;
        if (xrOn && !r.ar) for (const f of fists) if (f.userData.hand === l.hand) { f.getWorldPosition(wp); if (wp.distanceTo(m.getWorldPosition(new THREE.Vector3())) < 0.28) r.judge(n, t); }
      }
      barMeshes.forEach((m, i) => { const b = r.bars[i], z = -(b.at - t) * speed; m.visible = !b.done && z < 1 && z > -(r.ar ? 4 : DIST); m.position.z = z; });
      if (xrOn && !r.ar) r.ducking = camera.getWorldPosition(wp).y < 1.15;
      for (const b of bursts) { b.t += dt / 1000; b.m.scale.setScalar(1 + b.t * 14); b.m.material.opacity = Math.max(0, 1 - b.t * 3); }
      while (bursts.length && bursts[0].t > 0.4) world.remove(bursts.shift().m);
      if (!xrOn) camera.position.y = 1.35 + (r.ducking ? -0.25 : 0) * 0.6 + Math.sin((t * Math.PI * 2) / r.beat) * 0.004;
    },
    render: () => renderer.render(scene, camera),
    dispose: () => renderer.dispose(),
  };
}
