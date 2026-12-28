// AR and VR for every engine, with the rules from the owner's real-phone tests:
//  - AR finds a surface (a reticle) and the model stays hidden until a tap; it is placed facing the player;
//  - pinch to resize, twist to turn, Tilt for free rotation (twist then rolls), Level, raise and lower, Move to place it again, Done;
//  - a gesture (drag, pinch, twist, Tilt) never counts as a tap;
//  - VR: the model sits on a table in front of you; a controller or Cardboard gaze (a dot in the middle of the view + the button or a screen tap) aims and taps.
// `world` is the group that holds the game; `size` is how many of its units fit across, `metres` how wide that is on a table.
import * as THREE from "three";

const UP = new THREE.Vector3(0, 1, 0);
const phone = /Android|iPhone|iPad/.test(navigator.userAgent) && !/Quest|Oculus|Pico/.test(navigator.userAgent);

export function setupXR(o) {
  const { renderer, scene, camera, world } = o, TABLE = o.metres / o.size;
  const st = { ar: false, placing: false, scale: 1, lift: 0, tilt: false, gestured: false, mode: "" };
  const rot = new THREE.Quaternion(), anchor = new THREE.Vector3(), tmp = new THREE.Vector3();
  const spin = (axis, a) => rot.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, a));
  const camAxis = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(renderer.xr.getCamera().getWorldQuaternion(new THREE.Quaternion())).normalize();
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.08, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  reticle.matrixAutoUpdate = false;
  reticle.visible = false;
  scene.add(reticle);
  const pose = () => (world.scale.setScalar(TABLE * st.scale), world.position.set(anchor.x, anchor.y + st.lift, anchor.z), world.quaternion.copy(rot));

  const overlay = document.createElement("div");
  overlay.className = "ar-ui";
  overlay.innerHTML = '<div class="ar-hint"></div><div class="ar-hud"></div><div class="ar-bar ar-act"></div><div class="ar-bar ar-pose"></div>';
  document.body.append(overlay);
  const hint = overlay.querySelector(".ar-hint"), say = (t) => (hint.textContent = t);
  const addBtn = (bar, label, a, fn) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.dataset.a = a;
    b.onclick = () => (fn(b), st.ar && pose());
    overlay.querySelector(bar).append(b);
  };
  for (const [label, a, fn] of o.buttons || []) addBtn(".ar-act", label, a, fn);
  const place = () => ((st.placing = true), (world.visible = false), say("Point at a table or the floor, then tap"));
  const READY = "Tap to play · pinch to resize · drag up or down to raise";
  for (const [label, a, fn] of [
    ["−", "smaller", () => (st.scale = Math.max(0.2, st.scale / 1.25))], ["+", "bigger", () => (st.scale = Math.min(6, st.scale * 1.25))],
    ["↓", "down", () => (st.lift -= 0.05)], ["↑", "up", () => (st.lift += 0.05)],
    ["⟲", "left", () => spin(UP, Math.PI / 12)], ["⟳", "right", () => spin(UP, -Math.PI / 12)],
    ["Tilt", "tilt", (b) => (b.classList.toggle("on", (st.tilt = !st.tilt)), say(st.tilt ? "Tilt: drag to tip it any way · twist two fingers to roll · tap Tilt again to finish" : READY))],
    ["Level", "level", () => { const f = new THREE.Vector3(0, 0, 1).applyQuaternion(rot); rot.setFromAxisAngle(UP, Math.atan2(f.x, f.z)); }],
    ["Move", "move", () => hitSource && place()], ["Done", "exit", () => renderer.xr.getSession()?.end()],
  ]) addBtn(".ar-pose", label, a, fn);
  overlay.addEventListener("beforexrselect", (e) => e.target.closest("button") && e.preventDefault()); // a button tap is not a tap on the game

  // two fingers: pinch to resize, twist to turn (in Tilt: roll); one finger: drag up or down to raise (in Tilt: tip it any way)
  const touches = new Map();
  let pinch0 = null, start = null;
  overlay.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) (st.gestured = false), (start = { x: e.clientX, y: e.clientY });
    else st.gestured = true;
  });
  const up = (e) => (touches.delete(e.pointerId), (pinch0 = null));
  overlay.addEventListener("pointerup", up);
  overlay.addEventListener("pointercancel", up);
  overlay.addEventListener("pointermove", (e) => {
    if (!touches.has(e.pointerId) || st.placing) return;
    const prev = touches.get(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) st.gestured = true;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    if (touches.size === 2) {
      const [a, c] = [...touches.values()], d = Math.hypot(a.x - c.x, a.y - c.y), ang = Math.atan2(c.y - a.y, c.x - a.x);
      if (!pinch0) return void (pinch0 = { d, ang, s: st.scale });
      st.scale = Math.min(6, Math.max(0.2, (pinch0.s * d) / pinch0.d));
      const da = Math.atan2(Math.sin(ang - pinch0.ang), Math.cos(ang - pinch0.ang));
      spin(st.tilt ? camAxis(0, 0, 1) : UP, -da);
      pinch0.ang = ang;
      pose();
    } else if (touches.size === 1 && st.tilt) (spin(UP, dx / 200), spin(camAxis(1, 0, 0), dy / 200), pose());
    else if (touches.size === 1 && Math.abs(dy) > Math.abs(dx)) ((st.lift -= dy / 1500), pose());
  });

  let hitSource = null, bg = null;
  renderer.xr.addEventListener("sessionstart", async () => {
    const s = renderer.xr.getSession();
    st.ar = !!s.environmentBlendMode && s.environmentBlendMode !== "opaque";
    st.mode = st.ar ? "ar" : "vr";
    bg = scene.background;
    scene.background = st.ar ? null : bg;
    (st.scale = 1), (st.lift = 0), rot.identity(), (st.tilt = false);
    overlay.querySelector("[data-a=tilt]").classList.remove("on");
    if (st.ar) {
      overlay.classList.add("on");
      place();
      try {
        hitSource = await s.requestHitTestSource({ space: await s.requestReferenceSpace("viewer") });
      } catch {
        (st.placing = false), (world.visible = true), anchor.set(0, -0.3, -0.8), pose(), say("This phone can't find surfaces: it is in front of you");
      }
    } else if (o.vr === "table") (anchor.set(0, 0.75, -0.8), pose()); // a table in front of you (local-floor)
    o.onSession?.(st.mode, true);
  });
  renderer.xr.addEventListener("sessionend", () => {
    if (gone) return; // dispose() said so already, while its scene was there
    hitSource?.cancel?.();
    hitSource = null;
    (st.ar = st.placing = false), (reticle.visible = false), (world.visible = true), overlay.classList.remove("on");
    scene.background = bg;
    world.scale.setScalar(1);
    world.position.set(0, 0, 0);
    world.quaternion.identity();
    o.onSession?.(st.mode, false);
    st.mode = "";
  });

  const tap = (c) => {
    const org = new THREE.Vector3(), q = new THREE.Quaternion();
    c.getWorldPosition(org);
    c.getWorldQuaternion(q);
    o.onTap?.(org, new THREE.Vector3(0, 0, -1).applyQuaternion(q), st.mode);
  };
  for (let i = 0; i < 2; i++) {
    const c = renderer.xr.getController(i), line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xffffff }));
    line.scale.z = 3;
    c.add(line);
    c.addEventListener("connected", (e) => ((line.visible = e.data.targetRayMode === "tracked-pointer"), (c.userData.mode = e.data.targetRayMode)));
    c.addEventListener("select", () => {
      if (st.ar && st.placing) { // a tap on the surface puts it there, facing the player
        if (!reticle.visible) return;
        anchor.setFromMatrixPosition(reticle.matrix);
        renderer.xr.getCamera().getWorldPosition(tmp);
        rot.setFromAxisAngle(UP, Math.atan2(tmp.x - anchor.x, tmp.z - anchor.z));
        (st.placing = false), (world.visible = true), (reticle.visible = false), pose(), say(READY);
        return o.onPlaced?.();
      }
      if (st.ar && (st.gestured || st.tilt || touches.size > 1)) return; // a drag, pinch or tilt is not a tap
      tap(c);
    });
    c.addEventListener("squeeze", () => o.onSqueeze?.());
    c.userData.tick = () => !st.placing && o.onAim && (c.getWorldPosition(tmp), o.onAim(tmp.clone(), new THREE.Vector3(0, 0, -1).applyQuaternion(c.getWorldQuaternion(new THREE.Quaternion())), st.mode));
    scene.add(c);
  }
  // gaze (Cardboard): no controller, so a dot in the middle of the view aims
  const dot = new THREE.Mesh(new THREE.RingGeometry(0.004, 0.007, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
  dot.position.z = -0.5;
  dot.renderOrder = 9;
  dot.visible = false;
  camera.add(dot);
  scene.add(camera);

  const start1 = async (mode) => {
    try {
      renderer.xr.setReferenceSpaceType("local-floor");
      const init = mode === "ar" ? { requiredFeatures: ["hit-test"], optionalFeatures: ["dom-overlay", "local-floor", "anchors"], domOverlay: { root: overlay } } : { optionalFeatures: ["local-floor"] };
      await renderer.xr.setSession(await navigator.xr.requestSession(`immersive-${mode}`, init));
    } catch (e) {
      o.onError?.(`Couldn't start ${mode.toUpperCase()}: ${String(e?.message || e).split("\n")[0]}`);
    }
  };
  const made = [];
  let gone = false;
  for (const [mode, label] of [["ar", o.arLabel || "View in your room"], ["vr", phone ? "Cardboard" : "Enter VR"]]) {
    if (mode === "vr" && !o.vr) continue;
    navigator.xr?.isSessionSupported(`immersive-${mode}`).then((yes) => {
      if (!yes || gone) return;
      const b = document.createElement("button");
      (b.className = "btn xr"), (b.textContent = label), (b.dataset.xr = mode), (b.onclick = () => start1(mode));
      o.slot.append(b);
      made.push(b);
    }, () => {});
  }

  return {
    overlay, hud: overlay.querySelector(".ar-hud"), reticle, st, anchor, say,
    /** Takes its buttons and overlay away and ends its session, when the scene it drives goes. */
    dispose() {
      gone = true;
      if (st.mode) (o.onSession?.(st.mode, false), renderer.xr.getSession()?.end());
      made.forEach((b) => b.remove());
      overlay.remove();
    },
    /** Call each frame before rendering. */
    update(frame) {
      if (frame && hitSource && st.placing) {
        const hit = frame.getHitTestResults(hitSource)[0], p = hit?.getPose(renderer.xr.getReferenceSpace());
        reticle.visible = !!p;
        if (p) reticle.matrix.fromArray(p.transform.matrix);
      }
      if (!renderer.xr.isPresenting) return;
      for (let i = 0; i < 2; i++) renderer.xr.getController(i).userData.tick?.();
      const gaze = o.gaze && !st.ar && [0, 1].every((i) => renderer.xr.getController(i).userData.mode !== "tracked-pointer");
      dot.visible = !!gaze;
      if (gaze) {
        const cam = renderer.xr.getCamera();
        o.onAim?.(cam.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion())), "vr");
      }
    },
  };
}
