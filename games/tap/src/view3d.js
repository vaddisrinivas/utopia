// The 3D renderer (three.js): the same world items as real meshes with lighting, shadows and fog. Also the stage for AR and VR: `world` is what a headset or a phone places.
import * as THREE from "three";
import { colorOf } from "./theme.js";

const UP = new THREE.Vector3(0, 1, 0);
const FOV = 38;

export function view3d(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.localClippingEnabled = true; // AR and VR clip the floors to the game's window
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.xr.enabled = true;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 300);
  const world = new THREE.Group(), pivot = new THREE.Group();
  world.add(pivot);
  scene.add(world);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444466, 1.1);
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  const rim = new THREE.DirectionalLight(0xffffff, 0.5);
  pivot.add(sun, sun.target, rim, rim.target);
  scene.add(hemi);

  const geo = {
    b: new THREE.BoxGeometry(1, 1, 1),
    o: new THREE.SphereGeometry(1, 22, 14),
    l: new THREE.CylinderGeometry(1, 1, 1, 8),
  };
  const cached = new Map();
  const shape = (key, make) => cached.get(key) ?? (cached.set(key, make()), cached.get(key));
  const arcGeo = (it) =>
    shape(`a${it.r0}|${it.r1}|${it.da}|${it.h}`, () => {
      const s = new THREE.Shape(), n = Math.max(2, Math.ceil(it.da / 0.12)), p = (r, a) => [r * Math.sin(a), -r * Math.cos(a)];
      s.moveTo(...p(it.r1, 0));
      for (let i = 1; i <= n; i++) s.lineTo(...p(it.r1, (it.da * i) / n));
      if (it.r0 > 0.001) for (let i = n; i >= 0; i--) s.lineTo(...p(it.r0, (it.da * i) / n));
      else if (it.da < Math.PI * 2 - 0.01) s.lineTo(0, 0);
      return new THREE.ExtrudeGeometry(s, { depth: it.h, bevelEnabled: false }).rotateX(-Math.PI / 2);
    });
  // gate rings change size frame by frame: rounded, so the cache stays a handful of shapes
  const torusGeo = (it) => shape(`r${it.r.toFixed(1)}|${it.t}`, () => new THREE.TorusGeometry(Number(it.r.toFixed(1)), it.t, 12, 40));

  const haze = new THREE.Fog(0x000000, 10, 60);
  const clip = [0, 1, 2, 3].map(() => new THREE.Plane()); // AR and VR: the world is a window the size of the game's region, not an endless floor
  const colors = new Map();
  const col = (hex) => colors.get(hex) ?? (colors.set(hex, new THREE.Color(hex)), colors.get(hex));
  const pool = { b: [], o: [], r: [], l: [], a: [] }, used = { b: 0, o: 0, r: 0, l: 0, a: 0 };
  const slot = (k) => {
    let m = pool[k][used[k]++];
    if (!m) {
      m = new THREE.Mesh(geo[k] ?? geo.b, new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.06 }));
      m.receiveShadow = k === "b" || k === "a";
      pivot.add(m);
      pool[k].push(m);
    }
    m.visible = true;
    return m;
  };

  const dir = new THREE.Vector3(), tgt = new THREE.Vector3(), a3 = new THREE.Vector3(), b3 = new THREE.Vector3();
  const api = {
    renderer, scene, camera, world, pivot, xr: false,
    resize(w, h, dpr) {
      renderer.setPixelRatio(Math.min(dpr, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    /** The world x where a screen point (-1..1 each way) meets the floor: which lane a finger is over. */
    pickX(nx, ny) {
      const r = new THREE.Raycaster();
      r.setFromCamera({ x: nx, y: ny }, camera);
      const p = r.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      return p ? p.x : 0;
    },
    /** Draw one frame of the world. */
    draw(frame, items, th, shake = 0) {
      const { cam, fog } = frame;
      for (const k in used) used[k] = 0;
      for (const it of items) {
        const m = slot(it.k), hex = colorOf(th, it.c), mat = m.material;
        mat.color.copy(col(hex));
        mat.emissive.copy(col(hex)).multiplyScalar(it.e * 0.75);
        const tr = it.o < 0.99;
        if (mat.transparent !== tr) (mat.transparent = tr), (mat.needsUpdate = true);
        mat.opacity = it.o;
        mat.clippingPlanes = api.xr ? clip : null;
        m.castShadow = !it.n && !tr;
        m.rotation.set(0, 0, 0);
        if (it.k === "b") {
          m.position.set(it.x, it.y, it.z);
          m.scale.set(it.w, it.h, it.d);
        } else if (it.k === "o") {
          m.position.set(it.x, it.y, it.z);
          m.scale.setScalar(it.r);
        } else if (it.k === "r") {
          m.geometry = torusGeo(it);
          m.position.set(it.x, it.y, it.z);
          m.scale.setScalar(1);
          m.rotation.y = it.ax === "x" ? Math.PI / 2 : 0;
        } else if (it.k === "a") {
          m.geometry = arcGeo(it);
          m.position.set(it.x, it.y, it.z);
          m.scale.setScalar(1);
          m.rotation.y = it.a0;
        } else {
          a3.set(it.x, it.y, it.z);
          b3.set(it.x2, it.y2, it.z2);
          m.position.copy(a3).add(b3).multiplyScalar(0.5);
          dir.copy(b3).sub(a3);
          const len = dir.length();
          m.scale.set(it.r, len, it.r);
          m.quaternion.setFromUnitVectors(UP, dir.divideScalar(len || 1));
        }
      }
      for (const k in pool) for (let i = used[k]; i < pool[k].length; i++) pool[k][i].visible = false;
      // light and sky from the theme
      hemi.color.copy(col(th.sky[0])).lerp(col("#ffffff"), th.dark ? 0.35 : 0.5);
      hemi.groundColor.copy(col(th.ground));
      hemi.intensity = th.dark ? 1.15 : 1.7;
      tgt.set(...cam.t);
      const span = Math.max(cam.w, cam.h) * 0.8;
      sun.position.copy(tgt).add(a3.set(0.45, 1, 0.7).multiplyScalar(span * 1.3));
      sun.target.position.copy(tgt);
      sun.color.copy(col(th.dark ? "#ffe9d6" : "#ffffff"));
      sun.intensity = th.dark ? 2.5 : 2.9;
      const sc = sun.shadow.camera;
      if (sc.right !== span) {
        Object.assign(sc, { left: -span, right: span, top: span, bottom: -span, near: 0.5, far: span * 4 });
        sc.updateProjectionMatrix();
      }
      rim.position.copy(tgt).add(a3.set(-0.7, 0.4, -0.6).multiplyScalar(span));
      rim.target.position.copy(tgt);
      rim.color.copy(col(th.accent));
      rim.intensity = th.dark ? 0.9 : 0.35;
      if (api.xr) {
        pivot.position.copy(tgt).negate();
        scene.fog = null;
        const hw = cam.w / 2, hh = cam.h / 2;
        clip[0].set(a3.set(1, 0, 0), -(tgt.x - hw));
        clip[1].set(a3.set(-1, 0, 0), tgt.x + hw);
        clip[2].set(a3.set(0, 1, 0), -(tgt.y - hh));
        clip[3].set(a3.set(0, -1, 0), tgt.y + hh);
        scene.updateMatrixWorld(true);
        for (const p of clip) p.applyMatrix4(pivot.matrixWorld);
      } else {
        pivot.position.set(0, 0, 0);
        const t = Math.tan((FOV * Math.PI) / 360), asp = camera.aspect;
        const dist = Math.max(cam.h / 2 / t, cam.w / 2 / (t * asp)) * 1.02;
        dir.set(...cam.dir).normalize();
        camera.position.copy(tgt).addScaledVector(dir, dist);
        camera.position.x += (Math.random() - 0.5) * shake * 0.5;
        camera.position.y += (Math.random() - 0.5) * shake * 0.5;
        camera.lookAt(tgt);
        scene.fog = fog ? haze : null;
        if (fog) {
          haze.color.copy(col(th.sky[0])).lerp(col(th.sky[1]), 0.3);
          haze.near = dist + fog[0] - 8;
          haze.far = dist + fog[1];
        }
      }
      renderer.render(scene, camera);
    },
  };
  return api;
}
