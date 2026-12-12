// The 3D view: the same well as a glass case of glossy cubes (three.js). It reads the core's state each frame, so 2D, 3D and AR are always the same game.
// `world` holds everything and stands on y = 0, so AR can put it on a table.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export function createView3D(host, core) {
  const { W, H, def } = core, light = def.theme.mode === "light";
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.xr.enabled = true;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.3;
  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x202030, 0.8));
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.2);
  sun.position.set(-6, H, 14);
  scene.add(sun);

  const world = new THREE.Group();
  scene.add(world);
  const accent = new THREE.Color(def.theme.accent), bg = new THREE.Color(def.theme.background[1]);
  const glass = new THREE.MeshPhysicalMaterial({ color: accent, transparent: true, opacity: 0.16, roughness: 0.1, clearcoat: 1, depthWrite: false });
  const rail = (x) => { const m = new THREE.Mesh(new RoundedBoxGeometry(0.3, H + 0.4, 1.3, 2, 0.1), glass); m.position.set(x, H / 2, 0); return m; };
  const floor = new THREE.Mesh(new RoundedBoxGeometry(W + 0.9, 0.5, 1.7, 3, 0.18), new THREE.MeshPhysicalMaterial({ color: light ? 0xdbe6f7 : 0x1a2038, roughness: 0.4, clearcoat: 0.5 }));
  floor.position.y = -0.25;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: bg, transparent: true, opacity: light ? 0.35 : 0.55 }));
  wall.position.set(0, H / 2, -0.6);
  const pts = [];
  for (let x = 0; x <= W; x++) pts.push(x - W / 2, 0, -0.58, x - W / 2, H, -0.58);
  for (let y = 0; y <= H; y++) pts.push(-W / 2, y, -0.58, W / 2, y, -0.58);
  const grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)), new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: light ? 0.18 : 0.14 }));
  world.add(floor, wall, grid, rail(-W / 2 - 0.2), rail(W / 2 + 0.2));

  const box = new RoundedBoxGeometry(0.92, 0.92, 0.92, 3, 0.16), N = W * H + 8;
  const cubes = new THREE.InstancedMesh(box, new THREE.MeshPhysicalMaterial({ roughness: 0.22, clearcoat: 0.7, clearcoatRoughness: 0.15 }), N);
  const ghosts = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, depthWrite: false }), 8);
  cubes.frustumCulled = ghosts.frustumCulled = false;
  world.add(cubes, ghosts);

  const m4 = new THREE.Matrix4(), col = new THREE.Color(), white = new THREE.Color(1, 1, 1), cache = new Map(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const color = (hex) => (cache.has(hex) || cache.set(hex, new THREE.Color(hex)), cache.get(hex));
  const put = (mesh, i, x, y, c, s = 1, tint = 0) => {
    mesh.setMatrixAt(i, m4.compose(v.set(x + 0.5 - W / 2, H - y - 0.5, 0), q, sc.setScalar(s)));
    mesh.setColorAt(i, col.copy(color(c)).lerp(white, tint));
  };
  const fx = { cur: null, drawY: 0, t: 0 };

  function resize() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const tan = Math.tan((camera.fov * Math.PI) / 360), dist = Math.max((H / 2 + 1.6) / tan, (W / 2 + 1.8) / (tan * camera.aspect));
    camera.position.set(0, H * 0.5 + dist * 0.12, dist);
    camera.userData.dist = dist;
  }
  new ResizeObserver(resize).observe(host);
  resize();

  return {
    renderer, scene, camera, world, host,
    update(dt) {
      fx.t += dt;
      let n = 0;
      const k = core.clearing ? core.clearing.t / 260 : 0, flash = core.clearing ? new Set(core.clearing.cells.map(([x, y]) => `${x},${y}`)) : null;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const c = core.grid[y][x];
        if (!c) continue;
        const f = flash?.has(`${x},${y}`);
        put(cubes, n++, x, y, c, f ? 1 - k * 0.7 : 1, f ? k : 0);
      }
      let g = 0;
      if (core.cur && !core.over) {
        if (core.cur !== fx.cur) (fx.cur = core.cur), (fx.drawY = core.cur.y);
        else fx.drawY += (core.cur.y - fx.drawY) * Math.min(1, dt / 50);
        core.cells(core.cur, core.cur.rot, core.cur.x, fx.drawY).forEach(([x, y], i) => put(cubes, n++, x, y, core.colorOf(core.cur, i)));
        if (def.ghost) core.cells(core.cur, core.cur.rot, core.cur.x, core.ghostY()).forEach(([x, y], i) => put(ghosts, g++, x, y, core.colorOf(core.cur, i)));
      }
      cubes.count = n;
      ghosts.count = g;
      for (const m of [cubes, ghosts]) (m.instanceMatrix.needsUpdate = true), m.instanceColor && (m.instanceColor.needsUpdate = true);
      if (!renderer.xr.isPresenting) { // a slow sway so the glass and gloss move
        const a = Math.sin(fx.t / 2600) * 0.2, d = camera.userData.dist;
        camera.position.set(Math.sin(a) * d, H * 0.5 + d * 0.12, Math.cos(a) * d);
        camera.lookAt(0, H * 0.5, 0);
      }
    },
    render: () => renderer.render(scene, camera),
    dispose: () => renderer.dispose(),
  };
}
