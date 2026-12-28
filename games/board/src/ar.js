// AR and VR for the 3D board (scene3d.js). The rules come from real-phone tests:
//  - AR shows a reticle on the surface the camera finds, and the board stays hidden until a tap; it is placed at the hit pose, facing the player.
//  - Pinch resizes, a two-finger twist turns it; Tilt mode gives free rotation; Level squares it up; raise and lower; Move picks it up again; Done ends the session.
//  - A drag, pinch or twist never counts as a tap. Cardboard (no controller) aims with gaze and a tap.
//  - iPhone has no WebXR: "View in AR" hands a static USDZ to Quick Look. Live AR play needs Android Chrome or a headset.
import * as THREE from "three";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";

const UP = new THREE.Vector3(0, 1, 0);

export function setupAR(b3d, host) {
  const { renderer, scene, camera, world } = b3d;
  const $ = (id) => document.getElementById(id);
  const out = { supported: { vr: false, ar: false }, active: null, quickLook: false };
  const btnVR = $("btn-vr"), btnAR = $("btn-ar"), btnQL = $("btn-ql");
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const xrApi = navigator.xr;
  const TABLE = 0.34; // metres across for the board at start: a hand-sized board on a table
  let session = null, mode = null, placing = false, hitSource = null, userScale = 1, lift = 0, tilt = false, gestured = false;
  const rot = new THREE.Quaternion();
  const anchor = new THREE.Vector3();
  const spin = (axis, ang) => rot.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, ang));
  const camAxis = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(renderer.xr.getCamera().getWorldQuaternion(new THREE.Quaternion())).normalize();
  const size = () => Math.max(b3d.state.cols, b3d.state.rows) + 1;
  const applyPose = () => {
    world.scale.setScalar((TABLE / size()) * userScale);
    world.position.set(anchor.x, anchor.y + lift, anchor.z);
    world.quaternion.copy(rot);
  };
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.08, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  reticle.matrixAutoUpdate = false;
  reticle.visible = false;
  scene.add(reticle);
  out.reticle = reticle;

  // ---- the overlay (AR on a phone): hint, size, height, turn, tilt, level, move, done
  const overlay = document.createElement("div");
  overlay.id = "ar-ui";
  overlay.hidden = true;
  overlay.innerHTML = `<div class="ar-hint glass"></div><div class="ar-turn glass"></div><div class="ar-bar glass">
    <button data-a="smaller" aria-label="Smaller">−</button><button data-a="bigger" aria-label="Bigger">+</button>
    <button data-a="down" aria-label="Lower">↓</button><button data-a="up" aria-label="Raise">↑</button>
    <button data-a="left" aria-label="Turn left">⟲</button><button data-a="right" aria-label="Turn right">⟳</button>
    <button data-a="tilt">Tilt</button><button data-a="level">Level</button><button data-a="move">Move</button><button data-a="exit">Done</button></div>`;
  document.getElementById("ui").append(overlay);
  const hint = overlay.querySelector(".ar-hint");
  const say = (t) => (hint.textContent = t);
  out.say = say;
  out.turn = (t) => (overlay.querySelector(".ar-turn").textContent = t);
  overlay.addEventListener("beforexrselect", (e) => e.target.closest("button") && e.preventDefault()); // a button tap is not a placement
  overlay.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    const a = b.dataset.a;
    if (a === "smaller") userScale = Math.max(0.2, userScale / 1.25);
    if (a === "bigger") userScale = Math.min(6, userScale * 1.25);
    if (a === "down") lift -= 0.05;
    if (a === "up") lift += 0.05;
    if (a === "left") spin(UP, Math.PI / 12);
    if (a === "right") spin(UP, -Math.PI / 12);
    if (a === "tilt") {
      tilt = !tilt;
      b.classList.toggle("on", tilt);
      say(tilt ? "Tilt: drag to tip the board any way, twist two fingers to roll. Tap Tilt again to finish." : "Tap a piece, then a square. Pinch to resize, drag up or down to raise.");
    }
    if (a === "level") rot.setFromAxisAngle(UP, Math.atan2(new THREE.Vector3(0, 0, 1).applyQuaternion(rot).x, new THREE.Vector3(0, 0, 1).applyQuaternion(rot).z));
    if (a === "move" && hitSource) { placing = true; world.visible = false; say("Point at a table or the floor, then tap."); }
    if (a === "exit") session?.end();
    applyPose();
  }));
  // two fingers: pinch to resize, twist to turn (in Tilt: to roll); one finger: drag up or down to raise (in Tilt: drag to tip it). A gesture never counts as a tap.
  const touches = new Map();
  let pinch0 = null, down0 = null;
  overlay.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) { gestured = false; down0 = { x: e.clientX, y: e.clientY }; } else gestured = true;
  });
  const lift_ = (e) => { touches.delete(e.pointerId); pinch0 = null; setTimeout(() => touches.size === 0 && (gestured = false), 250); };
  overlay.addEventListener("pointerup", lift_);
  overlay.addEventListener("pointercancel", lift_);
  overlay.addEventListener("pointermove", (e) => {
    if (!touches.has(e.pointerId) || placing) return;
    const prev = touches.get(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down0 && Math.hypot(e.clientX - down0.x, e.clientY - down0.y) > 10) gestured = true;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    if (touches.size === 2) {
      const [a, c] = [...touches.values()];
      const d = Math.hypot(a.x - c.x, a.y - c.y), ang = Math.atan2(c.y - a.y, c.x - a.x);
      if (pinch0) {
        userScale = Math.min(6, Math.max(0.2, (pinch0.s * d) / pinch0.d));
        let da = ang - pinch0.ang;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        spin(tilt ? camAxis(0, 0, 1) : UP, -da);
        pinch0.ang = ang;
        applyPose();
      } else pinch0 = { d, ang, s: userScale };
    } else if (touches.size === 1 && tilt) {
      spin(UP, dx / 200);
      spin(camAxis(1, 0, 0), dy / 200);
      applyPose();
    } else if (touches.size === 1 && Math.abs(dy) > Math.abs(dx)) {
      lift -= dy / 1500;
      applyPose();
    }
  });

  // ---- the session
  const ray = new THREE.Raycaster();
  const m4 = new THREE.Matrix4();
  const place = () => {
    if (!reticle.visible) return;
    anchor.setFromMatrixPosition(reticle.matrix);
    const p = new THREE.Vector3();
    renderer.xr.getCamera().getWorldPosition(p);
    rot.setFromAxisAngle(UP, Math.atan2(p.x - anchor.x, p.z - anchor.z)); // facing the player: seat 0's side towards you
    placing = false;
    world.visible = true;
    reticle.visible = false;
    applyPose();
    say("Tap a piece, then a square. Pinch to resize, drag up or down to raise.");
    out.placed = true;
    host.sfx?.();
  };
  const onSelect = (c) => {
    if (mode === "ar" && placing) return place();
    if (mode === "ar" && (gestured || tilt || touches.size > 1)) return; // a drag, pinch or tilt is not a tap
    m4.identity().extractRotation(c.matrixWorld);
    ray.ray.origin.setFromMatrixPosition(c.matrixWorld);
    ray.ray.direction.set(0, 0, -1).applyMatrix4(m4);
    const cell = gaze.visible ? b3d.state.gazeCell : b3d.rayCell(ray); // Cardboard: the gaze dot aims, the tap selects
    if (cell >= 0) host.tap(cell);
  };
  const controllers = [0, 1].map((i) => {
    const c = renderer.xr.getController(i);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xffffff }));
    line.scale.z = 3;
    c.add(line);
    c.addEventListener("connected", (e) => { line.visible = e.data.targetRayMode === "tracked-pointer"; c.userData.mode = e.data.targetRayMode; });
    c.addEventListener("select", () => onSelect(c));
    scene.add(c);
    return c;
  });
  const gaze = new THREE.Mesh(new THREE.RingGeometry(0.004, 0.007, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
  gaze.position.z = -0.5;
  gaze.renderOrder = 9;
  gaze.visible = false;
  camera.add(gaze);
  scene.add(camera);

  b3d.hooks.add((dt, t, frame) => {
    if (!session) return;
    if (frame && hitSource && placing) {
      const hit = frame.getHitTestResults(hitSource)[0];
      const pose = hit?.getPose(renderer.xr.getReferenceSpace());
      reticle.visible = !!pose;
      if (pose) reticle.matrix.fromArray(pose.transform.matrix);
    }
    const noCtl = mode === "vr" && controllers.every((c) => c.userData.mode !== "tracked-pointer");
    gaze.visible = noCtl;
    if (noCtl) { // Cardboard: the dot in the middle of the view aims; the viewer's button or a tap selects
      const o = new THREE.Vector3(), q = new THREE.Quaternion(), cam = renderer.xr.getCamera();
      cam.getWorldPosition(o);
      cam.getWorldQuaternion(q);
      ray.ray.origin.copy(o);
      ray.ray.direction.set(0, 0, -1).applyQuaternion(q);
      const cell = b3d.rayCell(ray);
      b3d.state.gazeCell = cell;
    }
  });

  async function start(kind) {
    if (session) return session.end();
    const ar = kind === "ar";
    const init = ar
      ? { requiredFeatures: ["hit-test"], optionalFeatures: ["dom-overlay", "local-floor", "anchors"], domOverlay: { root: overlay } }
      : { optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"] };
    try {
      session = await xrApi.requestSession(ar ? "immersive-ar" : "immersive-vr", init);
    } catch {
      session = null;
      host.say?.("Couldn't start " + kind.toUpperCase() + " on this device.");
      return;
    }
    mode = kind;
    out.active = kind;
    renderer.xr.setReferenceSpaceType("local-floor");
    await renderer.xr.setSession(session);
    b3d.controls.enabled = false;
    scene.background = null;
    userScale = 1; lift = 0; rot.identity(); tilt = false; out.placed = false;
    overlay.querySelector("[data-a=tilt]").classList.remove("on");
    host.onSession?.(true, kind);
    if (ar) {
      overlay.hidden = false;
      placing = true;
      world.visible = false;
      say("Point at a table or the floor, then tap.");
      try {
        hitSource = await session.requestHitTestSource({ space: await session.requestReferenceSpace("viewer") });
      } catch {
        placing = false;
        world.visible = true;
        anchor.set(0, -0.3, -0.8);
        applyPose();
        say("This phone can't find surfaces: the board is in front of you.");
      }
    } else {
      anchor.set(0, 0.75, -0.7); // a table in front of you
      userScale = 1.6;
      applyPose();
    }
    session.addEventListener("end", () => {
      hitSource?.cancel?.();
      hitSource = null;
      session = null;
      mode = null;
      gaze.visible = false; // no session: the frame hook that hides it no longer runs
      out.active = null;
      placing = false;
      reticle.visible = false;
      world.visible = true;
      overlay.hidden = true;
      world.scale.setScalar(1);
      world.position.set(0, 0, 0);
      world.quaternion.identity();
      b3d.controls.enabled = true;
      host.onSession?.(false, kind);
      b3d.resize();
    });
  }
  if (btnVR) btnVR.onclick = () => start("vr");
  if (btnAR) btnAR.onclick = () => start("ar");
  if (xrApi?.isSessionSupported) {
    xrApi.isSessionSupported("immersive-vr").then((ok) => ((out.supported.vr = ok), btnVR && (btnVR.hidden = !ok)), () => {});
    xrApi.isSessionSupported("immersive-ar").then((ok) => ((out.supported.ar = ok), btnAR && (btnAR.hidden = !ok)), () => {});
  }

  // ---- iPhone and iPad: a static AR view through Quick Look (no WebXR in Safari)
  out.quickLook = isIOS && !xrApi;
  async function usdz() {
    const g = new THREE.Group();
    g.scale.setScalar(TABLE / size());
    g.add(world.clone(true));
    const buf = await new USDZExporter().parseAsync(g, { quickLookCompatible: true, ar: { anchoring: { type: "plane" }, planeAnchoring: { alignment: "horizontal" } } });
    return URL.createObjectURL(new Blob([buf], { type: "model/vnd.usdz+zip" }));
  }
  if (btnQL) {
    btnQL.hidden = !out.quickLook;
    btnQL.onclick = async () => {
      const a = document.createElement("a");
      a.rel = "ar";
      a.href = await usdz();
      a.append(document.createElement("img"));
      a.click();
      host.say?.("This shows the board where you point your camera. Live AR play needs Android Chrome or a headset.");
    };
  }
  out.usdz = usdz;
  return out;
}
