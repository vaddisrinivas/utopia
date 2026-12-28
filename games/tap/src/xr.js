// AR and VR (WebXR), with the rules the owner's phone tests taught: a hit-test reticle and the game stays hidden until a tap; it is placed at the hit, facing the player;
// pinch to resize, twist to turn, Tilt for free rotation, Level, raise and lower, Move, Done; a drag, pinch or twist never counts as a tap; Cardboard VR is gaze plus a tap.
// iPhone has no WebXR: `quickLook` makes a USDZ of the world as it is now, for AR Quick Look ("View in your room").
import * as THREE from "three";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";

const UP = new THREE.Vector3(0, 1, 0);
const HEADSET = /Quest|OculusBrowser|Pico|Vive|Wolvic|VR/i;

/** A USDZ (Blob URL) of the world as it is now, about 30 cm across, to hand to iOS AR Quick Look. */
export async function quickLook(v3, cam) {
  const g = new THREE.Group(), inner = new THREE.Group();
  inner.position.set(-cam.t[0], -cam.t[1] + cam.h / 2, -cam.t[2]);
  g.add(inner);
  g.scale.setScalar(0.3 / Math.max(cam.w, cam.h));
  for (const m of v3.pivot.children) if (m.isMesh && m.visible) inner.add(m.clone());
  const buf = await new USDZExporter().parseAsync(g, { quickLookCompatible: true, ar: { anchoring: { type: "plane" }, planeAnchoring: { alignment: "horizontal" } } });
  return URL.createObjectURL(new Blob([buf], { type: "model/vnd.usdz+zip" }));
}

/** Which sessions this device can run, and whether it is a headset. */
export async function xrSupport() {
  const x = typeof navigator !== "undefined" ? navigator.xr : undefined;
  const ask = (m) => x?.isSessionSupported?.(m).catch(() => false) ?? Promise.resolve(false);
  const headset = HEADSET.test(navigator.userAgent);
  return { ar: await ask("immersive-ar"), vr: await ask("immersive-vr"), headset, phone: /Android|Mobile/i.test(navigator.userAgent) && !headset };
}

/**
 * o: { v3, root (the overlay element: it holds the HUD), region() -> {w, h}, inputKind() -> "tap"|"hold"|"lanes",
 *      press(lane), release(), laneAt(localX) -> lane, say(text), changed(active, kind) }
 * Returns { start("ar"|"vr"), frame(xrFrame), active(), world() }; the main loop calls frame() every tick.
 */
export function setupXR(o) {
  const { v3 } = o, { renderer, scene, camera, world } = v3;
  const out = { active: () => !!session, frame() {}, start: (k) => begin(k) };
  const xrApi = navigator.xr;
  let session = null, mode = null, placing = false, hitSource = null, userScale = 1, lift = 0, tilt = false, gestured = false, s0 = 1;
  const rot = new THREE.Quaternion(), anchor = new THREE.Vector3();
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.08, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  reticle.matrixAutoUpdate = false;
  reticle.visible = false;
  scene.add(reticle);

  const hint = document.createElement("div");
  hint.className = "ar-hint";
  const bar = document.createElement("div");
  bar.className = "ar-bar";
  bar.innerHTML = '<button data-a="smaller" aria-label="Smaller">−</button><button data-a="bigger" aria-label="Bigger">+</button><button data-a="down" aria-label="Lower">↓</button><button data-a="up" aria-label="Raise">↑</button><button data-a="left" aria-label="Turn left">⟲</button><button data-a="right" aria-label="Turn right">⟳</button><button data-a="tilt">Tilt</button><button data-a="level">Level</button><button data-a="move">Move</button><button data-a="exit">Done</button>';
  o.root.append(hint, bar);
  const say = (t) => (hint.textContent = t);
  const TIPS = { place: "Point at a table or the floor, then tap", play: "Tap to play · pinch to resize · twist to turn · drag up or down to raise", tilt: "Tilt: drag to tip it any way · twist two fingers to roll · tap Tilt again to finish" };

  const spin = (axis, ang) => rot.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, ang));
  const camAxis = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(renderer.xr.getCamera().getWorldQuaternion(new THREE.Quaternion())).normalize();
  const applyPose = () => {
    const s = s0 * userScale;
    world.scale.setScalar(s);
    world.position.set(anchor.x, anchor.y + lift + (o.region().h * s) / 2, anchor.z);
    world.quaternion.copy(rot);
  };
  // a button tap on the overlay is not a placement
  o.root.addEventListener("beforexrselect", (e) => e.target.closest?.("button, [data-nox]") && e.preventDefault());
  bar.querySelectorAll("button").forEach((b) =>
    b.addEventListener("click", () => {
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
        say(tilt ? TIPS.tilt : TIPS.play);
      }
      if (a === "level") {
        const f = new THREE.Vector3(0, 0, 1).applyQuaternion(rot);
        rot.setFromAxisAngle(UP, Math.atan2(f.x, f.z));
      }
      if (a === "move" && hitSource) ((placing = true), (world.visible = false), say(TIPS.place), o.release());
      if (a === "exit") return session?.end(); // the end handler resets the pose; applying the old one after it left the page shrunk
      applyPose();
    }),
  );

  // two fingers: pinch to resize, twist to turn (in Tilt: to roll); one finger: drag up or down to raise (in Tilt: tip it any way). A gesture is never a tap.
  const touches = new Map();
  let pinch0 = null, start = null;
  o.root.addEventListener("pointerdown", (e) => {
    if (!session || e.target.closest("button")) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) ((gestured = false), (start = { x: e.clientX, y: e.clientY }));
    else {
      gestured = true;
      if (inputKind() === "hold") o.release(); // a second finger turns a hold into a gesture
    }
  });
  const lift_ = (e) => (touches.delete(e.pointerId), (pinch0 = null));
  o.root.addEventListener("pointerup", lift_);
  o.root.addEventListener("pointercancel", lift_);
  o.root.addEventListener("pointermove", (e) => {
    if (!session || !touches.has(e.pointerId) || placing) return;
    const prev = touches.get(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) gestured = true;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    if (touches.size === 2) {
      const [a, c] = [...touches.values()], d = Math.hypot(a.x - c.x, a.y - c.y), ang = Math.atan2(c.y - a.y, c.x - a.x);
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
  const inputKind = () => o.inputKind();

  // which lane a controller's ray (or the gaze) points at: where it meets the world's floor
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(), hit = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const laneFrom = (c) => {
    m4.identity().extractRotation(c.matrixWorld);
    ray.ray.origin.setFromMatrixPosition(c.matrixWorld);
    ray.ray.direction.set(0, 0, -1).applyMatrix4(m4);
    world.updateMatrixWorld(true);
    plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0).applyQuaternion(v3.pivot.getWorldQuaternion(new THREE.Quaternion())), v3.pivot.localToWorld(new THREE.Vector3(0, 0, 0)));
    const p = ray.ray.intersectPlane(plane, hit);
    return o.laneAt(p ? v3.pivot.worldToLocal(hit.clone()).x : 0);
  };

  const controllers = [];
  const gazeDot = new THREE.Mesh(new THREE.RingGeometry(0.004, 0.007, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
  gazeDot.position.z = -0.5;
  gazeDot.renderOrder = 9;
  gazeDot.visible = false;
  camera.add(gazeDot);
  scene.add(camera);
  const gazing = () => mode === "vr" && controllers.every((c) => c.userData.mode !== "tracked-pointer");
  const laneOfGaze = () => laneFrom(camera);
  for (let i = 0; i < 2; i++) {
    const c = renderer.xr.getController(i), line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xffffff }));
    line.scale.z = 3;
    line.visible = false;
    c.add(line);
    c.addEventListener("connected", (e) => ((line.visible = e.data.targetRayMode === "tracked-pointer"), (c.userData.mode = e.data.targetRayMode)));
    const lane = () => (inputKind() === "lanes" ? (gazing() ? laneOfGaze() : laneFrom(c)) : 0);
    c.addEventListener("selectstart", () => {
      if (placing || (mode === "ar" && (gestured || tilt || touches.size > 1)) || inputKind() !== "hold") return;
      o.press(lane());
    });
    c.addEventListener("selectend", () => inputKind() === "hold" && o.release());
    c.addEventListener("select", () => {
      if (mode === "ar" && placing) {
        if (!reticle.visible) return;
        anchor.setFromMatrixPosition(reticle.matrix);
        const p = new THREE.Vector3();
        renderer.xr.getCamera().getWorldPosition(p);
        rot.setFromAxisAngle(UP, Math.atan2(p.x - anchor.x, p.z - anchor.z)); // face the person
        placing = false;
        world.visible = true;
        reticle.visible = false;
        applyPose();
        say(TIPS.play);
        return;
      }
      if (mode === "ar" && (gestured || tilt || touches.size > 1)) return; // a drag, pinch or tilt is not a tap
      if (inputKind() !== "hold") o.press(lane());
    });
    scene.add(c);
    controllers.push(c);
  }

  async function begin(kind) {
    if (session) return session.end();
    const ar = kind === "ar";
    try {
      session = await xrApi.requestSession(ar ? "immersive-ar" : "immersive-vr", ar ? { requiredFeatures: ["hit-test"], optionalFeatures: ["dom-overlay", "local-floor", "anchors"], domOverlay: { root: o.root } } : { optionalFeatures: ["local-floor"] });
    } catch {
      session = null;
      return o.say?.(ar ? "AR isn't available on this device." : "VR isn't available on this device.");
    }
    mode = kind;
    renderer.xr.setReferenceSpaceType("local-floor");
    await renderer.xr.setSession(session);
    v3.xr = true;
    userScale = 1;
    lift = 0;
    tilt = false;
    rot.identity();
    bar.querySelector("[data-a=tilt]").classList.remove("on");
    const reg = o.region();
    document.body.classList.toggle("in-ar", ar);
    if (ar) {
      s0 = 0.42 / Math.max(reg.w, reg.h);
      placing = true;
      world.visible = false;
      say(TIPS.place);
      try {
        hitSource = await session.requestHitTestSource({ space: await session.requestReferenceSpace("viewer") });
      } catch {
        placing = false; // this phone can't find surfaces: put it in front of the person
        world.visible = true;
        anchor.set(0, -0.3, -0.8);
        applyPose();
        say("This phone can't find surfaces: the game is in front of you");
      }
    } else {
      s0 = 0.55 / Math.max(reg.w, reg.h);
      anchor.set(0, 0.75, -0.8); // a table in front of the player (local-floor)
      applyPose();
      world.position.y += 0.3;
    }
    o.changed(true, kind);
    session.addEventListener("end", () => {
      hitSource?.cancel?.();
      hitSource = null;
      session = null;
      mode = null;
      placing = false;
      v3.xr = false;
      reticle.visible = false;
      world.visible = true;
      world.scale.setScalar(1);
      world.position.set(0, 0, 0);
      world.quaternion.identity();
      document.body.classList.remove("in-ar");
      o.release();
      o.changed(false, kind);
    });
  }
  out.frame = (frame) => {
    if (frame && hitSource && placing) {
      const hitRes = frame.getHitTestResults(hitSource)[0], pose = hitRes?.getPose(renderer.xr.getReferenceSpace());
      reticle.visible = !!pose;
      if (pose) reticle.matrix.fromArray(pose.transform.matrix);
    }
    gazeDot.visible = gazing();
  };
  out.world = () => ({ placing, scale: s0 * userScale, mode });
  return out;
}
