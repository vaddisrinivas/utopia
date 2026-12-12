// The one 3D engine (ADR 0023): three.js on WebGPU, with three's own WebGL2 fallback on the web. It turns a `Scene` (src/utopia/scene3d.ts) into pictures.
// Loaded only when an app shows a Scene3D, with three itself: Scene3D.tsx (phones, react-native-webgpu) and Scene3D.web.tsx (a canvas) mount it.
import { Asset } from "expo-asset";
import { useEffect, useRef } from "react";
import { parse, Path, type PathCommand } from "opentype.js";
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { StereoEffect } from "three/addons/effects/StereoEffect.js";
import { gltfProblem, MAX_MODEL_BYTES, type Light3D, type Look, type Part, type Scene } from "../../src/utopia/scene3d";

export type Target = {
  canvas: unknown;
  /** phones: the react-native-webgpu context and device to draw into */
  context?: unknown; device?: unknown;
  /** phones: swap the finished frame onto the screen */
  present?: () => void;
  pixelRatio: number;
  /** Thumbnails: draw with WebGL, which can be read back as a picture right after a frame. */
  snapshot?: boolean;
};
export type Engine = {
  /** Show this scene (what changed is rebuilt; transforms just move). */
  set(scene: Scene): void;
  /** A drag of `dx`, `dy` points: orbit the camera, or look around from where it stands. */
  look(dx: number, dy: number): void;
  /** The id of the node at a point of the picture (in its own points), if any; `id:n` for the nth copy or face of a Plot3D node. */
  pick(x: number, y: number): string | undefined;
  /** Head look for the cardboard split screen: the phone's alpha, beta, gamma (radians) and the screen's turn (radians); null goes back to dragging. */
  orient(angles: [number, number, number] | null, screen?: number): void;
  /** Starts a WebXR immersive-vr session (the page must be reacting to a tap); rejects with a plain reason. */
  enterXR(): Promise<void>;
  /** Whether motion (auto-rotate, clips) is off: the picture only redraws when something changes. */
  still: boolean;
  /** The scene as one picture (a PNG data URL), once its models have arrived. Web only: phones have no canvas to read back. */
  snapshot(): Promise<string>;
  dispose(): void;
};

const ENV: Record<string, { sky: string; ground: string; fill: number; key: string; keyPower: number; keyAt: [number, number, number] }> = {
  studio: { sky: "#ffffff", ground: "#8a8a99", fill: 0.9, key: "#ffffff", keyPower: 2.2, keyAt: [3, 5, 4] },
  day: { sky: "#bfe3ff", ground: "#6b7a4a", fill: 0.9, key: "#fff4d6", keyPower: 2.5, keyAt: [4, 6, 2] },
  sunset: { sky: "#ffb27a", ground: "#3a2a4a", fill: 0.7, key: "#ff8a4a", keyPower: 2, keyAt: [-4, 1.5, 3] },
  night: { sky: "#223366", ground: "#0a0a14", fill: 0.5, key: "#8fa8ff", keyPower: 0.6, keyAt: [2, 4, 3] },
};
const rad = Math.PI / 180;

const surface = (m: Look) => {
  const mat = new THREE.MeshStandardMaterial({ color: m.color, metalness: m.metal, roughness: m.rough, transparent: m.opacity < 1, opacity: m.opacity, wireframe: m.wire, side: THREE.DoubleSide });
  if (m.glow) { mat.emissive = new THREE.Color(m.color); mat.emissiveIntensity = 1; }
  return mat;
};

let face: Promise<ReturnType<typeof parse>> | undefined;
/** The bundled typeface (Liberation Sans), parsed once, on the first 3D text. */
const typeface = () => face ??= (async () => {
  const asset = await Asset.fromModule(require("../../assets/fonts/LiberationSans-Regular.ttf")).downloadAsync();
  return parse(await (await fetch(asset.localUri ?? asset.uri)).arrayBuffer());
})();
/** A path (y down) as extruded, centred geometry: 100 path units come out `width` metres wide, `depth` metres deep. */
function extruded(commands: PathCommand[], depth: number, width: number): THREE.BufferGeometry {
  const sp = new THREE.ShapePath();
  for (const c of commands) {
    if (c.type === "M") sp.moveTo(c.x!, -c.y!);
    else if (c.type === "L") sp.lineTo(c.x!, -c.y!);
    else if (c.type === "C") sp.bezierCurveTo(c.x1!, -c.y1!, c.x2!, -c.y2!, c.x!, -c.y!);
    else if (c.type === "Q") sp.quadraticCurveTo(c.x1!, -c.y1!, c.x!, -c.y!);
  }
  const g = new THREE.ExtrudeGeometry(sp.toShapes(), { depth: (depth * 100) / width, bevelEnabled: false, curveSegments: 8 });
  g.center().scale(width / 100, width / 100, width / 100);
  return g;
}

/** A node's own place in its parent: where it stands, how it is turned and scaled; `id` is what a tap on it reports. */
function place(g: THREE.Group, n: Part): THREE.Group {
  g.userData.id = n.id;
  g.position.set(...n.position);
  g.rotation.set(n.rotation[0] * rad, n.rotation[1] * rad, n.rotation[2] * rad);
  g.scale.set(...n.scale);
  return g;
}
/** One node's picture: a mesh, a model that arrives later, or a group of nodes. */
async function build(n: Part, group: THREE.Group, mixers: THREE.AnimationMixer[]): Promise<void> {
  const [w, h, d] = n.size, mat = surface(n.look);
  const mesh = (g: THREE.BufferGeometry) => group.add(new THREE.Mesh(g, mat));
  if (n.instances) { // Plot3D: thousands of copies in one draw
    const { at, scale, color } = n.instances, im = new THREE.InstancedMesh(n.kind === "sphere" ? new THREE.SphereGeometry(0.5, 12, 8) : new THREE.BoxGeometry(1, 1, 1), mat, at.length), m = new THREE.Matrix4(), c = new THREE.Color();
    at.forEach((p, i) => { im.setMatrixAt(i, m.compose(new THREE.Vector3(...p), new THREE.Quaternion(), new THREE.Vector3(...scale[i]))); im.setColorAt(i, c.set(color[i])); });
    group.add(im);
    group.userData.sub = true;
  } else if (n.mesh) {
    const g = new THREE.BufferGeometry(), c = new THREE.Color();
    g.setAttribute("position", new THREE.Float32BufferAttribute(n.mesh.position, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(n.mesh.color.flatMap((h) => c.set(h).toArray()), 3));
    g.setIndex(n.mesh.index);
    g.computeVertexNormals();
    mat.vertexColors = true;
    mesh(g);
    group.userData.sub = true;
  } else if (n.kind === "box") mesh(new THREE.BoxGeometry(w, h, d));
  else if (n.kind === "sphere") mesh(new THREE.SphereGeometry(w / 2, 32, 16));
  else if (n.kind === "plane") mesh(new THREE.PlaneGeometry(w, h));
  else if (n.kind === "cylinder") mesh(new THREE.CylinderGeometry(w / 2, w / 2, h, 32));
  else if (n.kind === "text") mesh(extruded((await typeface()).getPath(n.text ?? "", 0, 0, 100).commands, d, h)); // 100 units is the text's height: its width follows
  else if (n.kind === "extrude") mesh(extruded(Path.fromSVG(n.path ?? "").commands, d, w));
  else if (n.kind === "group") {
    await Promise.all((n.children ?? []).map((k) => {
      const part = place(new THREE.Group(), k);
      group.add(part);
      return build(k, part, mixers);
    }));
  } else if (n.src) {
    const r = await fetch(/^media:/.test(n.src) ? await import("./device").then((d) => d.modelUri(n.src!)) : n.src); // a model the app keeps ("media:…", text-to-3D) is this device's copy
    if (!r.ok) throw new Error(`model: ${r.status}`);
    if (Number(r.headers.get("content-length")) > MAX_MODEL_BYTES) throw new Error(gltfProblem(new Uint8Array(MAX_MODEL_BYTES + 1)));
    const bytes = new Uint8Array(await r.arrayBuffer()), problem = gltfProblem(bytes);
    if (problem) throw new Error(problem);
    const loader = new GLTFLoader();
    if (typeof document === "undefined") loader.register((p) => { p.loadTextureImage = () => Promise.resolve(new THREE.Texture()); return { name: "utopia-no-textures" }; }); // phones have no image decoder for three: models keep their colours, not their textures
    const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, "");
    const box = new THREE.Box3().setFromObject(gltf.scene), s = n.fit ? n.fit / (Math.max(...box.getSize(new THREE.Vector3()).toArray()) || 1) : 1;
    gltf.scene.scale.setScalar(s);
    gltf.scene.position.copy(box.getCenter(new THREE.Vector3()).multiplyScalar(-s));
    group.add(gltf.scene);
    const clip = n.animation ? THREE.AnimationClip.findByName(gltf.animations, n.animation) : null;
    if (clip) { const m = new THREE.AnimationMixer(gltf.scene); m.clipAction(clip).play(); mixers.push(m); }
  }
}

const free = (o: THREE.Object3D) => o.traverse((x) => { const m = x as THREE.InstancedMesh; m.geometry?.dispose(); m.dispose?.(); [m.material].flat().forEach((t) => t?.dispose()); });

/** Starts the renderer on a canvas. Rejects when the device has neither WebGPU nor WebGL2. */
export async function createEngine(target: Target, onProblem: (message: string) => void, webgl = target.snapshot ?? false): Promise<Engine> {
  // WebXR rides on WebGL2 (every headset browser has it); a scene that offers VR on a browser with WebXR asks for it up front
  const renderer = new THREE.WebGPURenderer({ canvas: target.canvas, context: target.context, device: target.device, antialias: true, alpha: true, forceWebGL: webgl } as never);
  await renderer.init().catch(() => { throw new Error("3D isn't available here: this device has neither WebGPU nor WebGL2"); });
  renderer.setPixelRatio(target.pixelRatio);
  const scene = new THREE.Scene(), root = new THREE.Group(), lamps = new THREE.Group(), camera = new THREE.PerspectiveCamera(50, 1, 0.05, 1000);
  const rig = new THREE.Group(), eyes = new StereoEffect(renderer as never), head = new THREE.Quaternion();
  let gyro = false;
  rig.add(camera);
  scene.add(root, lamps, rig);
  const items = new Map<string, { key: string; group: THREE.Group }>(), mixers: THREE.AnimationMixer[] = [], ray = new THREE.Raycaster(), loading = new Set<Promise<unknown>>();
  let spec: Scene | undefined, yaw = 0, pitch = 0, dist = 4, dirty = true, last = performance.now();
  const view = new THREE.Vector3(), engine: Engine = { still: false, set, look, pick, snapshot, orient, enterXR, dispose };

  /** The camera from the orbit angles (orbit), or where it stands looking at `yaw`/`pitch` (first). */
  function aim() {
    if (!spec) return;
    const { kind, position, target: at } = spec.camera;
    if (gyro) { camera.position.set(...position); camera.quaternion.copy(head); }
    else if (kind === "first") {
      camera.position.set(...position);
      camera.lookAt(position[0] + Math.sin(yaw) * Math.cos(pitch), position[1] + Math.sin(pitch), position[2] - Math.cos(yaw) * Math.cos(pitch));
    } else {
      view.set(...at);
      camera.position.set(view.x + dist * Math.sin(yaw) * Math.cos(pitch), view.y + dist * Math.sin(pitch), view.z + dist * Math.cos(yaw) * Math.cos(pitch));
      camera.lookAt(view);
    }
  }
  function lights(s: Scene) {
    lamps.children.slice().forEach((l) => lamps.remove(l));
    const env = ENV[s.environment];
    if (env) { const key = new THREE.DirectionalLight(env.key, env.keyPower); key.position.set(...env.keyAt); lamps.add(new THREE.HemisphereLight(env.sky, env.ground, env.fill), key); }
    for (const l of s.lights) lamps.add(lamp(l));
  }
  /** A light of the shared format: intensities are on ARScene's scale, 1000 being an ordinary light; a directional light shines along `direction`. */
  function lamp(l: Light3D): THREE.Light {
    const k = (l.intensity ?? (l.kind === "ambient" ? 400 : 1000)) / 1000, c = l.color ?? "#ffffff";
    const o = l.kind === "ambient" ? new THREE.AmbientLight(c, k) : l.kind === "hemisphere" ? new THREE.HemisphereLight(c, l.ground ?? "#444444", k)
      : l.kind === "point" ? new THREE.PointLight(c, k * 20) : l.kind === "spot" ? new THREE.SpotLight(c, k * 20, 0, Math.PI / 5, 0.4) : new THREE.DirectionalLight(c, k * 2);
    if (l.direction) o.position.set(-l.direction[0] * 10, -l.direction[1] * 10, -l.direction[2] * 10);
    else o.position.set(...(l.position ?? (l.kind === "directional" ? [3, 5, 4] : [0, 2, 0])));
    return o;
  }
  function set(s: Scene) {
    const first = !spec || spec.camera.kind !== s.camera.kind || JSON.stringify([spec.camera.position, spec.camera.target]) !== JSON.stringify([s.camera.position, s.camera.target]);
    spec = s;
    renderer.setSize(s.width, s.height, false);
    camera.aspect = s.width / s.height;
    camera.fov = s.camera.fov;
    camera.updateProjectionMatrix();
    scene.background = s.background ? new THREE.Color(s.background) : null;
    if (first) { // a moved camera resets the drag; a drag survives the same camera
      const d = new THREE.Vector3(...s.camera.position).sub(new THREE.Vector3(...s.camera.target));
      dist = d.length() || 1;
      [yaw, pitch] = s.camera.kind === "first" ? [Math.atan2(-d.x, d.z) + Math.PI, -Math.asin(d.y / dist)] : [Math.atan2(d.x, d.z), Math.asin(d.y / dist)];
      if (s.camera.kind === "first") [yaw, pitch] = [Math.atan2(s.camera.target[0] - s.camera.position[0], s.camera.position[2] - s.camera.target[2]), Math.asin((s.camera.target[1] - s.camera.position[1]) / dist)];
    }
    lights(s);
    const live = new Set(s.nodes.map((n) => n.id));
    for (const [id, it] of items) if (!live.has(id)) { root.remove(it.group); free(it.group); items.delete(id); }
    for (const n of s.nodes) {
      const key = JSON.stringify([n.kind, n.size, n.fit, n.text, n.path, n.src, n.look, n.animation, n.children, n.instances, n.mesh]);
      let it = items.get(n.id);
      if (it?.key !== key) {
        if (it) { root.remove(it.group); free(it.group); }
        const group = new THREE.Group();
        it = { key, group };
        items.set(n.id, it);
        root.add(group);
        const mine = it;
        const done = build(n, group, mixers).then(() => { dirty = true; }, (e: Error) => { if (items.get(n.id) === mine) onProblem(`${n.id}: ${e.message}`); });
        loading.add(done);
        void done.finally(() => loading.delete(done));
      }
      place(it.group, n);
    }
    dirty = true;
    aim();
  }
  function look(dx: number, dy: number) {
    if (!spec || spec.camera.kind === "fixed") return;
    const k = spec.camera.kind === "first" ? -0.005 : 0.01, up = Math.PI / 2 - 0.05;
    yaw -= dx * k;
    pitch = Math.max(-up, Math.min(up, pitch + dy * (spec.camera.kind === "first" ? -0.005 : 0.01)));
    dirty = true;
    aim();
  }
  function orient(a: [number, number, number] | null, screen = 0) {
    gyro = !!a;
    if (a) { // the phone's attitude as a camera turn (three's DeviceOrientationControls): Z-up world to Y-up, then the screen's turn
      head.setFromEuler(new THREE.Euler(a[1], a[0], -a[2], "YXZ")).multiply(new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5))).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -screen));
    }
    dirty = true;
    aim();
  }
  async function enterXR() {
    const xr = (globalThis.navigator as unknown as { xr?: { requestSession: (m: string, o: object) => Promise<EventTarget> } }).xr;
    if (!xr || !renderer.xr) throw new Error("VR isn't available in this browser");
    if (!(renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend) throw new Error("VR needs WebGL2, which this scene didn't start with");
    const session = await xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor", "bounded-floor"] });
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local-floor");
    await renderer.xr.setSession(session as never);
    if (spec) rig.position.set(spec.camera.position[0], 0, spec.camera.position[2]); // stand where the scene's camera is, at the floor: the headset gives the height
    session.addEventListener("end", () => { renderer.xr.enabled = false; rig.position.set(0, 0, 0); dirty = true; aim(); });
  }
  function pick(x: number, y: number) {
    if (!spec) return undefined;
    ray.setFromCamera(new THREE.Vector2((x / spec.width) * 2 - 1, -(y / spec.height) * 2 + 1), camera);
    for (const hit of ray.intersectObjects(root.children, true)) for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (o.userData.id !== undefined) {
      const k = o.userData.sub ? hit.instanceId ?? hit.faceIndex : undefined; // which copy or face of a plot's node was hit
      return k === undefined || k === null ? (o.userData.id as string) : `${o.userData.id}:${k}`;
    }
    return undefined;
  }
  async function snapshot() {
    while (loading.size) await Promise.all(loading);
    renderer.render(scene, camera); // read back in this same task: a page's canvas keeps its picture only until the next frame
    return (target.canvas as HTMLCanvasElement).toDataURL("image/png");
  }
  function dispose() {
    renderer.setAnimationLoop(null);
    items.forEach((it) => free(it.group));
    renderer.dispose();
  }

  renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (!engine.still) {
      if (spec?.spin && !spec.stereo && !renderer.xr.isPresenting) root.rotation.y += spec.spin * rad * dt;
      mixers.forEach((m) => m.update(dt));
      dirty = true;
    } else if (!dirty && !renderer.xr.isPresenting) return;
    dirty = false;
    if (spec?.stereo && !renderer.xr.isPresenting) eyes.render(scene, camera);
    else renderer.render(scene, camera);
    target.present?.();
  });
  return engine;
}

export type Scene3DProps = { scene: Scene; still: boolean; onEngine: (e: Engine | null) => void; onProblem: (message: string) => void };
/** Mounts an engine on what `target()` gives once it exists, shows `scene` on it, and reports it (or why it can't start) to the parent. */
export function useEngine({ scene, still, onEngine, onProblem }: Scene3DProps, target: () => Promise<Target | undefined>) {
  const engine = useRef<Engine | null>(null), latest = useRef(scene);
  latest.current = scene;
  useEffect(() => {
    let gone = false, mine: Engine | undefined;
    target().then(async (t) => {
      if (!t || gone) return;
      mine = await createEngine(t, onProblem, latest.current.vr && !!(globalThis.navigator as unknown as { xr?: unknown } | undefined)?.xr);
      if (gone) return mine.dispose();
      engine.current = mine;
      mine.set(latest.current);
      onEngine(mine);
    }).catch((e: Error) => { console.warn("Scene3D:", e); if (!gone) onProblem(e.message.startsWith("3D") ? e.message : `3D couldn't start: ${e.message}`); });
    return () => { gone = true; engine.current = null; onEngine(null); mine?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mounted once: the scene follows below
  }, []);
  useEffect(() => { if (engine.current) { engine.current.still = still; engine.current.set(scene); } }, [scene, still]);
}
