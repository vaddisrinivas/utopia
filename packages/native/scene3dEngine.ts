// The one 3D engine (ADR 0023): three.js on WebGPU, with three's own WebGL2 fallback on the web. It turns a `Scene` (packages/blocks/scene3d.ts) into pictures.
// Loaded only when an app shows a Scene3D, with three itself: Scene3D.tsx (phones, react-native-webgpu) and Scene3D.web.tsx (a canvas) mount it.
import { Asset } from "expo-asset";
import { useEffect, useRef } from "react";
import { parse, Path, type PathCommand } from "opentype.js";
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { StereoEffect } from "three/addons/effects/StereoEffect.js";
import { AR_NEEDS_SERVICES, gltfProblem, MAX_MODEL_BYTES, type Light3D, type Look, type Part, type Scene } from "@utopia/blocks/scene3d";
import { anchorsOf, partsOf, sceneFile, hashOf, type FileKind } from "./sceneExport";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("shell");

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
/** The slice of WebXR that AR uses (the DOM lib has no WebXR types). */
type ArPose = { transform: { matrix: ArrayLike<number>; position: { x: number; y: number; z: number } } };
type ArAnchor = { anchorSpace: unknown; delete(): void };
type ArFrame = { getHitTestResults(source: unknown): { getPose(ref: unknown): ArPose | null }[]; getPose(space: unknown, ref: unknown): ArPose | null; createAnchor?(transform: unknown, ref: unknown): Promise<ArAnchor> };
type ArSession = EventTarget & { end(): Promise<void>; requestReferenceSpace(kind: string): Promise<unknown>; requestHitTestSource(o: { space: unknown }): Promise<unknown> };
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
  /** Starts a WebXR immersive-ar session (Android Chrome, Quest; also from a tap): the scene stands on the floor or table the person taps, at real size. Rejects with a plain reason. */
  enterAR(): Promise<void>;
  /** Called with the id of the node a controller ray, the gaze dot or a tap in XR selected (the shell runs that node's onTap). */
  onSelect: (id: string) => void;
  /** Whether motion (auto-rotate, clips) is off: the picture only redraws when something changes. */
  still: boolean;
  /** The scene as a USDZ or glb file (bytes) for AR Quick Look or a native AR viewer, once its models have arrived; cached by scene. Rejects with a plain reason. */
  file(kind: "usdz" | "glb"): Promise<Uint8Array>;
  /** One file per anchor ("plane", "image:<id>") for a native AR view: each node in a file is named `n<i>`, and `ids[i]` is that node's id (a tap in AR reports `n<i>`). */
  arFiles(kind: "usdz" | "glb"): Promise<{ anchor: string; bytes: Uint8Array; ids: string[] }[]>;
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
  g.userData.anchor = n.anchor;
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
  let arFrame: ((frame: ArFrame) => void) | null = null, spec: Scene | undefined, yaw = 0, pitch = 0, dist = 4, dirty = true, last = performance.now();
  const view = new THREE.Vector3(), engine: Engine = { still: false, onSelect: () => undefined, set, look, pick, snapshot, file, arFiles, orient, enterXR, enterAR, dispose };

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
  /** A node id (`id:n` for a Plot3D copy or face) from what a ray hit. */
  function hitId(hits: THREE.Intersection[]) {
    for (const hit of hits) for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (o.userData.id !== undefined) {
      const k = o.userData.sub ? hit.instanceId ?? hit.faceIndex : undefined; // which copy or face of a plot's node was hit
      return k === undefined || k === null ? (o.userData.id as string) : `${o.userData.id}:${k}`;
    }
    return undefined;
  }
  if (typeof document !== "undefined") (target.canvas as { __scene3d?: unknown }).__scene3d = { root, scene, pose: () => pose }; // test hook for scripts/xr-check.mts (no data leaves the page)
  // ---- XR: the scene as a model, put on a table (VR) or on a surface the person taps (AR); controllers, or gaze with a screen tap or a viewer's button, select a node
  const pose = { scale: 1, lift: 0, q: new THREE.Quaternion(), at: new THREE.Vector3(), base: 1, placing: false, tracked: 0, tilt: false, gestured: false }, UP = new THREE.Vector3(0, 1, 0);
  const spin = (axis: THREE.Vector3, angle: number) => pose.q.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle)); // turn about an axis in world space: any mix of turn, tilt and roll
  const heading = (from: THREE.Vector3) => pose.q.setFromAxisAngle(UP, Math.atan2(from.x - pose.at.x, from.z - pose.at.z)); // face a point
  /** Real size in metres, but a scene bigger than 1.5 m (a landscape, a planet system) starts 40 cm across, like a model on a table. */
  const fit = () => { const side = Math.max(...new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).toArray()); return side > 1.5 ? 0.4 / side : 1; };
  const apply = () => { root.scale.setScalar(pose.base * pose.scale); root.position.set(pose.at.x, pose.at.y + pose.lift, pose.at.z); root.quaternion.copy(pose.q); };
  const dot = new THREE.Mesh(new THREE.RingGeometry(0.004, 0.007, 24), new THREE.MeshBasicMaterial({ color: "#ffffff", depthTest: false })); // the gaze dot: where a viewer with no controller aims
  dot.position.z = -0.5;
  dot.renderOrder = 9;
  dot.visible = false;
  camera.add(dot);
  for (let i = 0; i < 2; i++) {
    const c = renderer.xr.getController(i), ahead = new THREE.Raycaster();
    c.addEventListener("connected", (e) => { if ((e as unknown as { data: { targetRayMode: string } }).data.targetRayMode === "tracked-pointer") pose.tracked++; });
    c.addEventListener("disconnected", () => { pose.tracked = Math.max(0, pose.tracked - 1); });
    c.addEventListener("select", () => {
      if (pose.placing || pose.gestured || pose.tilt) return; // AR: the frame loop places it; a drag, pinch or tilt is not a tap
      ahead.ray.origin.setFromMatrixPosition(c.matrixWorld);
      ahead.ray.direction.set(0, 0, -1).transformDirection(c.matrixWorld);
      const id = hitId(ahead.intersectObjects(root.children, true));
      if (id) engine.onSelect(id);
    });
    scene.add(c);
  }
  async function enterXR() {
    const xr = (globalThis.navigator as unknown as { xr?: { requestSession: (m: string, o: object) => Promise<EventTarget> } }).xr;
    if (!xr || !renderer.xr) throw new Error("VR isn't available in this browser");
    if (!(renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend) throw new Error("VR needs WebGL2, which this scene didn't start with");
    const session = await xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor", "bounded-floor"] });
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local-floor");
    await renderer.xr.setSession(session as never);
    const before = { x: root.position.x, y: root.position.y, z: root.position.z, q: root.quaternion.clone() };
    Object.assign(pose, { scale: 1, lift: 0, base: fit(), placing: false, tilt: false, gestured: false });
    pose.q.identity();
    pose.at.set(0, 0.75, -0.8); // on a table in front of the person (local-floor: y is up from the floor)
    apply();
    session.addEventListener("end", () => { renderer.xr.enabled = false; dot.visible = false; root.scale.setScalar(1); root.position.set(before.x, before.y, before.z); root.quaternion.copy(before.q); dirty = true; aim(); });
  }
  async function enterAR() {
    const xr = (globalThis.navigator as unknown as { xr?: { requestSession: (m: string, o: object) => Promise<ArSession> } }).xr;
    if (!xr || !renderer.xr) throw new Error("AR isn't available in this browser");
    if (!(renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend) throw new Error("AR needs WebGL2, which this scene didn't start with");
    const ui = document.createElement("div"); // the DOM overlay, on top of the camera picture: a hint, drag and pinch, and buttons
    ui.setAttribute("data-xr-overlay", "");
    ui.style.cssText = "position:fixed;inset:0;color:#fff;font:600 16px system-ui,sans-serif;text-align:center;touch-action:none";
    ui.innerHTML = `<p style="position:absolute;top:16px;left:16px;right:16px;margin:0;text-shadow:0 1px 4px #000"></p><div style="position:absolute;bottom:20px;left:0;right:0;display:flex;flex-wrap:wrap;gap:8px;justify-content:center">${
      [["smaller", "−", "Smaller"], ["bigger", "+", "Bigger"], ["down", "↓", "Lower"], ["up", "↑", "Raise"], ["left", "⟲", "Turn left"], ["right", "⟳", "Turn right"], ["tilt", "Tilt", "Tilt"], ["level", "Level", "Level"], ["move", "Move", "Move it"], ["exit", "Done", "Exit AR"]]
        .map(([a, t, l]) => `<button data-a="${a}" aria-label="${l}" style="min-width:44px;height:44px;padding:0 12px;border-radius:22px;border:0;font:inherit;background:#fff;color:#111">${t}</button>`).join("")}</div>`;
    const hint = ui.querySelector("p") as HTMLElement, say = (t: string) => { hint.textContent = t; };
    document.body.append(ui);
    let session: ArSession;
    try { session = await xr.requestSession("immersive-ar", { optionalFeatures: ["hit-test", "local-floor", "anchors", "dom-overlay"], domOverlay: { root: ui } }); } catch { ui.remove(); throw new Error(AR_NEEDS_SERVICES); }
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local-floor");
    await renderer.xr.setSession(session as never);
    const before = { bg: scene.background, x: root.position.x, y: root.position.y, z: root.position.z, q: root.quaternion.clone() };
    scene.background = null; // the camera picture is the background
    Object.assign(pose, { scale: 1, lift: 0, base: fit(), tilt: false, gestured: false });
    pose.q.identity();
    const reticle = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    scene.add(reticle);
    let source: unknown, tapped = false, anchor: ArAnchor | undefined;
    const hunt = () => { pose.placing = true; pose.gestured = false; root.visible = false; anchor?.delete(); anchor = undefined; say(source ? "Point at a table or the floor, then tap" : "This phone can't find surfaces, so it goes in front of you"); };
    try { source = await session.requestHitTestSource({ space: await session.requestReferenceSpace("viewer") }); } catch { source = undefined; } // no hit test: the model goes in front of the person instead
    hunt();
    session.addEventListener("select", () => { if (!pose.gestured && !pose.tilt) tapped = true; });
    const camAxis = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(renderer.xr.getCamera().getWorldQuaternion(new THREE.Quaternion())).normalize();
    ui.addEventListener("beforexrselect", (e) => { if ((e.target as HTMLElement).closest("button")) e.preventDefault(); }); // a button is not a placement
    ui.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
      const a = b.dataset.a;
      if (a === "smaller") pose.scale = Math.max(0.2, pose.scale / 1.25);
      if (a === "bigger") pose.scale = Math.min(6, pose.scale * 1.25);
      if (a === "down") pose.lift -= 0.05;
      if (a === "up") pose.lift += 0.05;
      if (a === "left") spin(UP, Math.PI / 12);
      if (a === "right") spin(UP, -Math.PI / 12);
      if (a === "tilt") { pose.tilt = !pose.tilt; b.setAttribute("aria-pressed", String(pose.tilt)); b.style.background = pose.tilt ? "#fde047" : "#fff"; say(pose.tilt ? "Tilt: drag to tip it, twist two fingers to roll, tap Tilt again to finish" : "Pinch to resize, twist to turn, drag up or down to raise it"); }
      if (a === "level") { const f = new THREE.Vector3(0, 0, 1).applyQuaternion(pose.q); pose.q.setFromAxisAngle(UP, Math.atan2(f.x, f.z)); } // no tilt, the heading stays
      if (a === "move") hunt();
      if (a === "exit") void session.end();
      apply();
    }));
    const fingers = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; ang: number; s: number } | null = null, start: { x: number; y: number } | null = null; // two fingers: pinch resizes, twist turns (rolls, in Tilt); one finger drags up or down to raise (to tip it, in Tilt)
    const lifted = (e: PointerEvent) => { fingers.delete(e.pointerId); pinch = null; };
    ui.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) { pose.gestured = false; start = { x: e.clientX, y: e.clientY }; } else pose.gestured = true; // what follows a drag, a pinch or a twist is not a tap
    });
    ui.addEventListener("pointerup", lifted);
    ui.addEventListener("pointercancel", lifted);
    ui.addEventListener("pointermove", (e) => {
      const prev = fingers.get(e.pointerId);
      if (!prev) return;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) pose.gestured = true;
      if (pose.placing) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      if (fingers.size === 2) {
        const [p, q] = [...fingers.values()], d = Math.hypot(p.x - q.x, p.y - q.y), ang = Math.atan2(q.y - p.y, q.x - p.x);
        if (pinch) {
          pose.scale = Math.min(6, Math.max(0.2, (pinch.s * d) / pinch.d));
          const da = Math.atan2(Math.sin(ang - pinch.ang), Math.cos(ang - pinch.ang));
          spin(pose.tilt ? camAxis(0, 0, 1) : UP, -da);
          pinch.ang = ang;
          apply();
        } else pinch = { d, ang, s: pose.scale };
      } else if (fingers.size === 1 && pose.tilt) { spin(UP, dx / 200); spin(camAxis(1, 0, 0), dy / 200); apply(); }
      else if (fingers.size === 1 && Math.abs(dy) > Math.abs(dx)) { pose.lift -= dy / 1500; apply(); }
    });
    arFrame = (frame) => {
      const ref = renderer.xr.getReferenceSpace(), cam = new THREE.Vector3(), cq = new THREE.Quaternion(), xrCam = renderer.xr.getCamera();
      xrCam.getWorldPosition(cam);
      xrCam.getWorldQuaternion(cq);
      const hit = source ? frame.getHitTestResults(source)[0]?.getPose(ref) : undefined;
      reticle.visible = pose.placing && !!hit;
      if (hit) reticle.matrix.fromArray(hit.transform.matrix);
      if (pose.placing && !source) { // no hit test: 80 cm ahead of where the person looks, 30 cm below the eyes
        pose.at.copy(cam).addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(cq).setY(0).normalize(), 0.8).setY(cam.y - 0.3);
        heading(cam);
        pose.placing = false;
        root.visible = true;
        apply();
      } else if (tapped && pose.placing && hit) { // where the reticle is, turned to face the person, at real size (or 40 cm across when large), held by an anchor where the device has them
        pose.at.setFromMatrixPosition(reticle.matrix);
        heading(cam);
        pose.placing = false;
        root.visible = true;
        reticle.visible = false;
        say("Pinch to resize, twist to turn, drag up or down to raise it");
        apply();
        frame.createAnchor?.(hit.transform, ref).then((a) => { anchor = a; }, () => undefined);
      }
      tapped = false;
      const held = anchor && !pose.placing && frame.getPose(anchor.anchorSpace, ref);
      if (held) { pose.at.set(held.transform.position.x, held.transform.position.y, held.transform.position.z); apply(); }
    };
    session.addEventListener("end", () => {
      arFrame = null;
      anchor?.delete();
      scene.remove(reticle);
      reticle.geometry.dispose();
      ui.remove();
      renderer.xr.enabled = false;
      scene.background = before.bg;
      pose.placing = false;
      root.visible = true;
      root.scale.setScalar(1);
      root.position.set(before.x, before.y, before.z);
      root.quaternion.copy(before.q);
      dirty = true;
      aim();
    });
  }
  function pick(x: number, y: number) {
    if (!spec) return undefined;
    ray.setFromCamera(new THREE.Vector2((x / spec.width) * 2 - 1, -(y / spec.height) * 2 + 1), camera);
    return hitId(ray.intersectObjects(root.children, true));
  }
  async function file(kind: FileKind) {
    while (loading.size) await Promise.all(loading);
    return sceneFile(root, kind, hashOf(spec?.nodes));
  }
  async function arFiles(kind: FileKind) {
    while (loading.size) await Promise.all(loading);
    const key = hashOf(spec?.nodes);
    return Promise.all(anchorsOf(root).map(async (anchor) => ({ anchor, bytes: await sceneFile(root, kind, key, undefined, anchor), ids: partsOf(root, anchor).map((o) => o.userData.id as string) })));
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

  renderer.setAnimationLoop((_time: number, frame?: unknown) => {
    if (frame) arFrame?.(frame as ArFrame);
    dot.visible = renderer.xr.isPresenting && !arFrame && pose.tracked === 0; // VR with no controller: the gaze dot aims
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
  const engine = useRef<Engine | null>(null), latest = useRef(scene), calm = useRef(still);
  useEffect(() => { latest.current = scene; calm.current = still; }); // kept current after each render, before the effects below read it
  useEffect(() => {
    let gone = false, mine: Engine | undefined;
    target().then(async (t) => {
      if (!t || gone) return;
      mine = await createEngine(t, onProblem, (latest.current.vr || latest.current.viewInRoom) && !!(globalThis.navigator as unknown as { xr?: unknown } | undefined)?.xr);
      if (gone) return mine.dispose();
      engine.current = mine;
      mine.still = calm.current;
      mine.set(latest.current);
      onEngine(mine);
    }).catch((e: Error) => { console.warn("Scene3D:", e); if (!gone) onProblem(e.message.startsWith("3D") ? e.message : `3D couldn't start: ${e.message}`); });
    return () => { gone = true; engine.current = null; onEngine(null); mine?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mounted once: the scene follows below
  }, []);
  useEffect(() => { if (engine.current) { engine.current.still = still; engine.current.set(scene); } }, [scene, still]);
}
