// WebXR: seated VR (controller rays and hand pinch), and AR table placement. Buttons appear only when supported.
import * as THREE from "three";

export function setupXR({ scene, app, api }) {
  const btnVR = document.getElementById("btn-vr");
  const btnAR = document.getElementById("btn-ar");
  const { renderer, board, backdrop, controls, rig } = scene;
  const xrApi = navigator.xr;
  const result = { active: null, update: () => {}, supported: { vr: false, ar: false } };
  if (!xrApi || !xrApi.isSessionSupported) return result;

  let session = null;
  let mode = null;
  let placed = false;
  let hitSource = null;
  let reticle = null;
  const saved = { pos: board.position.clone(), scale: board.scale.clone() };
  const ray = new THREE.Raycaster();
  const m4 = new THREE.Matrix4();
  const controllers = [];
  const hit = { cell: -1 };

  xrApi.isSessionSupported("immersive-vr").then((ok) => {
    result.supported.vr = ok;
    btnVR.hidden = !ok;
  }, () => {});
  xrApi.isSessionSupported("immersive-ar").then((ok) => {
    result.supported.ar = ok;
    btnAR.hidden = !ok;
  }, () => {});

  // ---- the VR panel: a canvas texture on a plane, with hit rectangles
  const W = 768;
  const H = 384;
  const cvs = document.createElement("canvas");
  cvs.width = W;
  cvs.height = H;
  const g = cvs.getContext("2d");
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  let regions = [];
  let hoverReg = -1;
  const rr = (x, y, w, h, r) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  function draw() {
    g.clearRect(0, 0, W, H);
    g.fillStyle = "rgba(16,18,42,0.88)";
    rr(0, 0, W, H, 36);
    g.fill();
    g.strokeStyle = "rgba(255,255,255,0.25)";
    g.lineWidth = 3;
    g.stroke();
    regions = [];
    const st = app.state;
    g.textBaseline = "middle";
    if (!st) {
      g.fillStyle = "#fff";
      g.font = "700 40px system-ui";
      g.textAlign = "center";
      g.fillText("Beacon Isles", W / 2, 70);
      g.font = "500 26px system-ui";
      g.fillStyle = "#b9b4c9";
      g.fillText("Start a game on your screen, then come back.", W / 2, 130);
      return;
    }
    const L = api.light(st);
    const turn = api.seatToMove(st);
    for (let i = 0; i < st.n; i++) {
      const x = 28 + i * 180;
      g.fillStyle = i === turn ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.07)";
      rr(x, 24, 168, 92, 22);
      g.fill();
      if (i === turn) {
        g.strokeStyle = api.SEAT_COLORS[i];
        g.lineWidth = 5;
        g.stroke();
      }
      g.fillStyle = api.SEAT_COLORS[i];
      g.beginPath();
      if (i === 0) { g.moveTo(x + 36, 42); g.lineTo(x + 54, 70); g.lineTo(x + 36, 98); g.lineTo(x + 18, 70); }
      else if (i === 1) g.rect(x + 20, 52, 34, 34);
      else if (i === 2) { g.moveTo(x + 36, 46); g.lineTo(x + 56, 92); g.lineTo(x + 16, 92); }
      else g.arc(x + 36, 70, 18, 0, 7);
      g.fill();
      g.fillStyle = "#fff";
      g.textAlign = "left";
      g.font = "800 50px system-ui";
      g.fillText(String(L.score[i]), x + 72, 58);
      g.font = "500 20px system-ui";
      g.fillStyle = "#cfcade";
      g.fillText(String(app.seats[i]?.name || "").slice(0, 9), x + 72, 98);
    }
    // status
    const mine = api.canAct();
    g.textAlign = "center";
    g.font = "700 34px system-ui";
    g.fillStyle = mine ? api.SEAT_COLORS[turn] : "#d6d1e6";
    const nm = app.seats[turn]?.name || "";
    g.fillText(app.over ? "Game over" : mine ? "Your turn: pick a tile" : app.seats[turn]?.ai ? `${nm} is thinking…` : `Waiting for ${nm}`, W / 2, 168);
    // buttons
    const btn = (label, x, w, action, color, dim) => {
      const idx = regions.length;
      g.fillStyle = dim ? "rgba(255,255,255,0.08)" : color;
      rr(x, 214, w, 120, 30);
      g.fill();
      if (hoverReg === idx && !dim) {
        g.strokeStyle = "#fff";
        g.lineWidth = 6;
        g.stroke();
      }
      g.fillStyle = dim ? "#807b95" : "#1b1630";
      g.font = "800 38px system-ui";
      g.fillText(label, x + w / 2, 274);
      regions.push({ x, y: 214, w, h: 120, action, dim });
    };
    const has = app.sel >= 0 && mine;
    btn(has ? (st.h[app.sel] ? `Raise to ${st.h[app.sel] + 1}` : "Plant beacon") : "Select a tile", 28, 430, "confirm", api.SEAT_COLORS[turn], !has);
    btn("Cancel", 480, 130, "cancel", "#e8e4f2", !has);
    btn("Exit", 626, 114, "exit", "#e8e4f2", false);
  }
  const panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.25), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  panelMesh.visible = false;
  scene.scene.add(panelMesh);
  result.update = () => {
    if (!session) return;
    draw();
    tex.needsUpdate = true;
  };

  const act = (a) => {
    if (a === "confirm") api.confirm();
    else if (a === "cancel") api.cancel();
    else if (a === "exit") session && session.end();
  };

  // ---- controllers
  const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  for (let i = 0; i < 2; i++) {
    const c = renderer.xr.getController(i);
    const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.7 }));
    line.scale.z = 1.2;
    c.add(line);
    c.userData.line = line;
    c.addEventListener("select", () => onSelect(c));
    scene.scene.add(c);
    controllers.push(c);
    // hand joints as small spheres when hand tracking is available (pinch fires the same select event)
    const hand = renderer.xr.getHand(i);
    const dot = new THREE.SphereGeometry(0.006, 6, 4);
    const mat = new THREE.MeshBasicMaterial({ color: "#ffe9b0" });
    hand.addEventListener("connected", () => {
      for (const j of Object.values(hand.joints)) if (!j.userData.d) (j.userData.d = new THREE.Mesh(dot, mat)), j.add(j.userData.d);
    });
    scene.scene.add(hand);
  }

  function rayFrom(c) {
    m4.identity().extractRotation(c.matrixWorld);
    ray.ray.origin.setFromMatrixPosition(c.matrixWorld);
    ray.ray.direction.set(0, 0, -1).applyMatrix4(m4);
    return ray;
  }
  function panelHit(r) {
    if (!panelMesh.visible) return null;
    const h = r.intersectObject(panelMesh, false)[0];
    if (!h) return null;
    const x = h.uv.x * W;
    const y = (1 - h.uv.y) * H;
    const idx = regions.findIndex((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
    return { idx, point: h.point };
  }

  function onSelect(c) {
    const r = rayFrom(c);
    if (mode === "ar" && !placed) return place();
    const p = panelHit(r);
    if (p) {
      if (p.idx >= 0 && !regions[p.idx].dim) act(regions[p.idx].action);
      return;
    }
    const cell = scene.pickFromRay(r);
    if (cell >= 0) api.select(cell);
    else if (mode === "ar" && reticle?.visible) place(); // tap off the board to move it
  }

  function place() {
    if (!reticle?.visible) return;
    board.position.setFromMatrixPosition(reticle.matrix);
    board.position.y += 0.002;
    board.scale.setScalar(0.03);
    board.visible = true;
    placed = true;
    reticle.visible = false;
    scene.controls.enabled = false;
  }

  // per-frame: hover, reticle, panel readability
  scene.loopHooks.add((dt, t, frame) => {
    if (!session) return;
    let over = -1;
    let reg = -1;
    for (const c of controllers) {
      const r = rayFrom(c);
      const p = panelHit(r);
      const line = c.userData.line;
      if (p) {
        reg = p.idx;
        line.scale.z = Math.max(0.05, r.ray.origin.distanceTo(p.point));
      } else {
        const cell = scene.pickFromRay(r);
        if (cell >= 0) {
          over = cell;
          const h = r.intersectObjects([scene.tiles], false)[0];
          line.scale.z = h ? h.distance : 1.2;
        } else line.scale.z = 1.2;
      }
    }
    if (mode === "vr") scene.setHover(over >= 0 && api.canAct() ? over : -1);
    if (reg !== hoverReg) {
      hoverReg = reg;
      result.update();
    }
    hit.cell = over;
    if (mode === "ar" && hitSource && frame) { // also after placing: a tap off the board puts it down again where the reticle is
      const refSpace = renderer.xr.getReferenceSpace();
      const results = frame.getHitTestResults(hitSource);
      if (results.length) {
        reticle.visible = true;
        reticle.matrix.fromArray(results[0].getPose(refSpace).transform.matrix);
      } else reticle.visible = false;
    }
  });

  async function start(kind) {
    if (session) return session.end();
    const ar = kind === "ar";
    const init = ar
      ? { requiredFeatures: ["hit-test"], optionalFeatures: ["local-floor", "dom-overlay", "hand-tracking"], domOverlay: { root: document.getElementById("ui") } }
      : { optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"] };
    try {
      session = await xrApi.requestSession(ar ? "immersive-ar" : "immersive-vr", init);
    } catch {
      session = null;
      return;
    }
    mode = kind;
    renderer.xr.setReferenceSpaceType("local-floor");
    await renderer.xr.setSession(session);
    controls.enabled = false;
    scene.setCompact(true);
    backdrop.visible = !ar;
    scene.sea.visible = false;
    scene.fireflies.visible = !ar;
    if (ar) {
      placed = false;
      board.visible = false;
      reticle = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.1, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffd9a0" }));
      reticle.matrixAutoUpdate = false;
      reticle.visible = false;
      scene.scene.add(reticle);
      const viewer = await session.requestReferenceSpace("viewer");
      hitSource = await session.requestHitTestSource({ space: viewer });
      app.toastHint?.("Point at a table, then tap to place the island");
    } else {
      board.position.set(0, 0.92, -0.85);
      board.scale.setScalar(0.04);
      rig.position.set(0, 0, 0);
    }
    const overlay = ar && session.domOverlayState; // a phone shows the normal HUD; headsets get the panel
    panelMesh.visible = !overlay;
    panelMesh.position.set(0, ar ? 0.9 : 0.82, ar ? -0.7 : -0.42);
    panelMesh.rotation.set(-0.55, 0, 0);
    btnVR.textContent = "Exit VR";
    btnAR.textContent = "Exit AR";
    result.update();
    session.addEventListener("end", () => {
      session = null;
      hitSource = null;
      if (reticle) scene.scene.remove(reticle);
      reticle = null;
      board.position.copy(saved.pos);
      board.scale.copy(saved.scale);
      board.visible = true;
      panelMesh.visible = false;
      backdrop.visible = true;
      scene.sea.visible = true;
      scene.fireflies.visible = true;
      scene.setCompact(false);
      controls.enabled = true;
      scene.fitCamera();
      btnVR.textContent = "Enter VR";
      btnAR.textContent = "Place on table (AR)";
      mode = null;
      scene.resize();
    });
  }
  btnVR.addEventListener("click", () => !app.cl && start("vr"));
  btnAR.addEventListener("click", () => !app.cl && start("ar"));
  return result;
}
