// The 3D view of a Build model (three.js): a plate with studs, glossy bricks, a ghost brick, orbit controls. AR and VR (shared/xr.js) stand the same `world` on a table.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";
import { footprint } from "./rules.js";

const PL = 0.4; // one plate, in studs

function merge(list) { // positions, normals and uvs of several geometries as one
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g)), out = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const size = parts[0].attributes[name].itemSize, arr = new Float32Array(parts.reduce((n, g) => n + g.attributes[name].array.length, 0));
    let o = 0;
    for (const g of parts) (arr.set(g.attributes[name].array, o), (o += g.attributes[name].array.length));
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

export function createScene(host, model) {
  const kit = model.kit, N = kit.baseplate.size, half = N / 2, light = kit.theme.mode === "light";
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.xr.enabled = true;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = light ? 0.45 : 0.3;
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 500), dist = N * 1.7;
  camera.position.set(dist * 0.55, dist * 0.5, dist * 0.65);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, N * 0.1, 0);
  Object.assign(controls, { enableDamping: true, maxPolarAngle: Math.PI * 0.48, minDistance: N * 0.4, maxDistance: N * 3.2 });
  scene.add(new THREE.HemisphereLight(0xdff1ff, 0x334433, light ? 0.9 : 0.6));
  const sun = new THREE.DirectionalLight(0xfff3e0, light ? 2.4 : 2);
  sun.position.set(N * 0.75, N * 1.25, N * 0.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -N, right: N, top: N, bottom: -N, near: 1, far: N * 4 });
  Object.assign(sun.shadow, { bias: -0.0004, radius: 4 });
  scene.add(sun);

  const world = new THREE.Group();
  scene.add(world);
  const mats = new Map();
  const mat = (name) => {
    if (!mats.has(name)) {
      const m = kit.materials?.[name] || {}, c = kit.palette[name];
      mats.set(name, new THREE.MeshPhysicalMaterial({ color: c, roughness: m.rough ?? 0.38, clearcoat: 0.35, clearcoatRoughness: 0.25, transparent: m.opacity !== undefined, opacity: m.opacity ?? 1, ...(m.glow ? { emissive: c, emissiveIntensity: 0.9 } : {}) }));
    }
    return mats.get(name);
  };
  const baseMat = new THREE.MeshPhysicalMaterial({ color: kit.baseplate.color, roughness: 0.55, clearcoat: 0.3 });
  const studGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.18, 10);
  studGeo.translate(0, 0.09, 0);
  // the plate: a slab, studs on every square that isn't a hole (and the slab is cut around holes by drawing it in pieces)
  const plate = new THREE.Group();
  const holes = (x, z) => model.isVoid(x, z), cells = [];
  for (let x = -half; x < half; x++) for (let z = -half; z < half; z++) if (!holes(x, z)) cells.push([x, z]);
  const studs = new THREE.InstancedMesh(studGeo, baseMat, cells.length), m4 = new THREE.Matrix4(), slab = new THREE.Group();
  cells.forEach(([x, z], i) => studs.setMatrixAt(i, m4.makeTranslation(x + 0.5, 0, z + 0.5)));
  for (let z = -half; z < half; z++) { // the slab, one box for each unbroken run along x (a hole splits a row)
    for (let x = -half, x0 = null; x <= half; x++) {
      if (x < half && !holes(x, z)) x0 ??= x;
      else if (x0 !== null) { const m = new THREE.Mesh(new THREE.BoxGeometry(x - x0, 0.4, 1), baseMat); m.position.set((x0 + x) / 2, -0.2, z + 0.5); slab.add(m); x0 = null; }
    }
  }
  slab.children.forEach((m) => (m.receiveShadow = true));
  studs.receiveShadow = true;
  plate.add(slab, studs);
  if (kit.baseplate.voids?.length) { // water or a gap, lying a little below the plate
    const water = new THREE.Mesh(new THREE.PlaneGeometry(N, N).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: "#4aa8d8", roughness: 0.12, clearcoat: 1, transparent: true, opacity: 0.85 }));
    water.position.y = -0.3;
    plate.add(water);
  }
  world.add(plate);
  const pickables = [...slab.children, studs];

  const geos = new Map();
  const geo = (kind) => {
    if (!geos.has(kind)) {
      const def = kit.bricks[kind], [w, d] = def.size, h = def.height * PL, body = new RoundedBoxGeometry(w - 0.04, h - 0.02, d - 0.04, 1, 0.06), parts = [body];
      body.translate(w / 2, h / 2, d / 2);
      if (def.studs !== false) for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) parts.push(studGeo.clone().translate(i + 0.5, h, j + 0.5));
      geos.set(kind, merge(parts));
    }
    return geos.get(kind);
  };
  const orient = (mesh, w, d, rot) => { // the mesh's corner stays at the pivot whatever the turn
    mesh.rotation.set(0, 0, 0);
    mesh.position.set(0, 0, 0);
    if (rot === 90) (mesh.rotation.set(0, -Math.PI / 2, 0), mesh.position.set(d, 0, 0));
    if (rot === 180) (mesh.rotation.set(0, Math.PI, 0), mesh.position.set(w, 0, d));
    if (rot === 270) (mesh.rotation.set(0, Math.PI / 2, 0), mesh.position.set(0, 0, w));
  };
  const pivots = new Map();
  function add(id, animate = false) {
    const b = model.bricks.get(id), [w, d] = footprint(kit, b.brick, b.rot), mesh = new THREE.Mesh(geo(b.brick), mat(b.color)), pivot = new THREE.Group();
    mesh.castShadow = mesh.receiveShadow = true;
    orient(mesh, w, d, b.rot);
    pivot.add(mesh);
    pivot.position.set(b.x, b.level * PL, b.z);
    pivot.userData = { id, drop: animate ? b.level * PL : undefined };
    if (animate) pivot.position.y += 2;
    world.add(pivot);
    pivots.set(id, pivot);
  }
  const remove = (id) => { const p = pivots.get(id); p && (world.remove(p), pivots.delete(id)); };
  function sync() { for (const id of [...pivots.keys()]) remove(id); for (const id of model.bricks.keys()) add(id); }

  // ghost brick, and the red mark on a brick that would be removed
  const ghostMat = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.5, roughness: 0.3, depthWrite: false }), ghost = new THREE.Mesh(geo(Object.keys(kit.bricks)[0]), ghostMat), gp = new THREE.Group();
  ghost.visible = false;
  gp.add(ghost);
  world.add(gp);
  let marked = null;
  const unmark = () => { if (marked) (marked.children[0].material = mat(model.bricks.get(marked.userData.id)?.color), (marked = null)); };
  function showGhost(target, tool) {
    unmark();
    if (!target || target.remove) {
      ghost.visible = false;
      const p = target && pivots.get(target.remove);
      if (p) (p.children[0].material = new THREE.MeshPhysicalMaterial({ color: kit.palette[model.bricks.get(target.remove).color], emissive: 0xaa1111, emissiveIntensity: 0.8, roughness: 0.4 }), (marked = p));
      return;
    }
    const [w, d] = footprint(kit, tool.kind, tool.rot);
    ghost.geometry = geo(tool.kind);
    ghostMat.color.set(kit.palette[tool.color]);
    orient(ghost, w, d, tool.rot);
    gp.position.set(target.x, target.level * PL + 0.02, target.z);
    ghost.visible = true;
  }

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  /** What a ray from `origin` along `dir` hits, in plate coordinates: { point, normal, id }. */
  function pick(origin, dir) {
    ray.set(origin, dir);
    const hit = ray.intersectObjects([...pickables, ...pivots.values()], true)[0];
    if (!hit) return null;
    let id = null;
    for (let o = hit.object; o; o = o.parent) if (o.userData?.id) { id = o.userData.id; break; }
    const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    return { point: world.worldToLocal(hit.point.clone()), normal: normal.transformDirection(new THREE.Matrix4().copy(world.matrixWorld).invert()).normalize(), id };
  }
  const fromScreen = (e) => { const r = renderer.domElement.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); return pick(ray.ray.origin.clone(), ray.ray.direction.clone()); };

  function resize() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.position.setLength(dist * (w < h ? 1.55 : 1));
  }
  new ResizeObserver(resize).observe(host);
  resize();

  /** The test of a load: the bricks that fail turn red and sag, then come back. */
  function sag(ids) {
    for (const id of ids) {
      const p = pivots.get(id);
      if (!p) continue;
      p.children[0].material = new THREE.MeshPhysicalMaterial({ color: "#d63b3b", emissive: 0x991111, emissiveIntensity: 0.6, roughness: 0.4 });
      p.userData.sag = 1;
    }
    setTimeout(sync, 2200);
  }

  // iPhone and iPad have no WebXR in Safari: Quick Look shows a USDZ of the build on a table
  async function usdz() {
    const g = new THREE.Group();
    g.scale.setScalar(0.012);
    g.add(plate.clone());
    for (const p of pivots.values()) g.add(p.clone(true));
    const buf = await new USDZExporter().parseAsync(g, { quickLookCompatible: true, ar: { anchoring: { type: "plane" }, planeAnchoring: { alignment: "horizontal" } } });
    return URL.createObjectURL(new Blob([buf], { type: "model/vnd.usdz+zip" }));
  }

  return {
    renderer, scene, camera, world, controls, host, size: N, sync, add, remove, pick, fromScreen, showGhost, sag, usdz, pivots,
    update(dt) {
      for (const p of pivots.values()) {
        if (p.userData.drop !== undefined) {
          p.position.y += (p.userData.drop - p.position.y) * Math.min(1, dt * 14);
          if (Math.abs(p.position.y - p.userData.drop) < 0.005) (p.position.y = p.userData.drop), delete p.userData.drop;
        }
        if (p.userData.sag) (p.position.y -= dt * 0.3), (p.rotation.z += dt * 0.15);
      }
      if (!renderer.xr.isPresenting) controls.update();
    },
    render: () => renderer.render(scene, camera),
    dispose: () => renderer.dispose(),
  };
}
