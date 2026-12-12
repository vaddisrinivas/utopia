// The 3D board for classic games: any rule module's view (src/mods) drawn with three.js. Original pieces (lathe profiles, no model files), wood and paper textures made on a canvas.
// One cell is one unit; the board lies on the XZ plane centred on the origin, seat 0 at +z (the bottom of the grid). Everything lives in `world`, which AR scales and places.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

const MORRIS_LINES = [[0, 0, 6, 0], [6, 0, 6, 6], [6, 6, 0, 6], [0, 6, 0, 0], [1, 1, 5, 1], [5, 1, 5, 5], [5, 5, 1, 5], [1, 5, 1, 1], [2, 2, 4, 2], [4, 2, 4, 4], [4, 4, 2, 4], [2, 4, 2, 2], [3, 0, 3, 2], [3, 4, 3, 6], [0, 3, 2, 3], [4, 3, 6, 3]];
const PROFILE = { // [radius, height] points, base to top, for LatheGeometry
  P: [[0, 0], [.3, 0], [.31, .06], [.18, .15], [.12, .36], [.2, .4], [.2, .45], [0, .45]],
  R: [[0, 0], [.34, 0], [.35, .07], [.23, .17], [.2, .5], [.3, .56], [.3, .74], [0, .74]],
  B: [[0, 0], [.32, 0], [.33, .07], [.2, .16], [.1, .5], [.19, .55], [.17, .62], [0, .62]],
  Q: [[0, 0], [.35, 0], [.36, .08], [.2, .2], [.13, .62], [.27, .7], [.2, .76], [0, .76]],
  K: [[0, 0], [.36, 0], [.37, .08], [.21, .2], [.14, .64], [.28, .72], [.2, .78], [0, .78]],
};
const loader = { tex: new Map() };

/** A canvas texture: wood grain (or paper) in a base colour. */
function grain(hex, paper = false) {
  const key = hex + paper;
  if (loader.tex.has(key)) return loader.tex.get(key);
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = hex;
  g.fillRect(0, 0, 256, 256);
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < (paper ? 900 : 70); i++) {
    g.strokeStyle = `rgba(${r() > 0.5 ? "0,0,0" : "255,255,255"},${paper ? 0.03 : 0.04 + r() * 0.05})`;
    g.lineWidth = paper ? 1 : 0.6 + r() * 2.4;
    g.beginPath();
    const y = r() * 256;
    if (paper) g.moveTo(r() * 256, y), g.lineTo(r() * 256, y + r() * 6);
    else (g.moveTo(0, y), g.bezierCurveTo(80, y + r() * 14 - 7, 170, y + r() * 14 - 7, 256, y + r() * 8 - 4));
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  loader.tex.set(key, t);
  return t;
}

const mix = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k);

export function createBoard3D(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.xr.enabled = true;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
  const world = new THREE.Group();
  scene.add(world);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x6a5a48, 1.1);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(hemi, sun, sun.target);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minPolarAngle = 0.15;

  const st = { mod: null, look: {}, cols: 0, rows: 0, base: null, dyn: null, pieces: [], hits: [], mats: {}, hl: [], sel: -1, theme: "dark", pal: null, tweens: [], compact: false, seatColors: ["#f1ead8", "#2a2a33"] };
  const group = (name) => {
    const g = new THREE.Group();
    g.name = name;
    world.add(g);
    return g;
  };
  st.base = group("base");
  st.dyn = group("dyn");
  st.marks = group("marks");
  const pos = (cell, y = 0) => new THREE.Vector3((cell % st.cols) - (st.cols - 1) / 2, y, Math.floor(cell / st.cols) - (st.rows - 1) / 2);
  const clear = (g) => {
    for (const o of [...g.children]) {
      g.remove(o);
      o.traverse((m) => m.isMesh && m.geometry && !m.geometry.userData.shared && m.geometry.dispose());
    }
  };
  const geo = new Map();
  const shared = (key, make) => {
    if (!geo.has(key)) {
      const g = make();
      g.userData.shared = true;
      geo.set(key, g);
    }
    return geo.get(key);
  };
  const mat = (key, make) => (st.mats[key] ??= make());
  const pieceMat = (seat) => mat("p" + seat, () => new THREE.MeshPhysicalMaterial({ color: st.seatColors[seat], roughness: 0.32, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.25 }));

  function palette() {
    const p = st.pal;
    const dark = st.theme === "dark";
    const sky = p?.sky || (dark ? ["#171a3d", "#2b2f66", "#5a4a7a"] : ["#8fb4ea", "#bcd3f2", "#f3e6d4"]);
    const c = document.createElement("canvas");
    c.width = 4;
    c.height = 256;
    const g = c.getContext("2d");
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, sky[0]);
    gr.addColorStop(0.55, sky[1]);
    gr.addColorStop(1, sky[2]);
    g.fillStyle = gr;
    g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // ---------------------------------------------------------------- static board
  function buildBase() {
    clear(st.base);
    clear(st.marks);
    st.hits = [];
    const { cols, rows, mod, look } = st;
    const style = mod.style;
    const [dk, lt] = look.squares || ["#8a6a4b", "#e7d3b0"];
    const frame = look.frame || "#4b3626";
    const W = cols, H = rows;
    const pad = style === "pits" ? 0.3 : style === "squares" || style === "ultimate" ? 0.42 : 0.55;
    const paper = style === "boxes";
    const slabMat = new THREE.MeshStandardMaterial({ roughness: 0.6, map: grain(frame) });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W + pad * 2, 0.28, H + pad * 2), slabMat);
    slab.position.y = -0.14;
    slab.castShadow = slab.receiveShadow = true;
    st.base.add(slab);
    const top = (color, w, h, y = 0.005) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, h), new THREE.MeshStandardMaterial({ roughness: paper ? 0.9 : 0.55, map: grain(color, paper) }));
      m.position.y = y;
      m.receiveShadow = true;
      return m;
    };
    if (style === "squares" || style === "ultimate") {
      const m0 = new THREE.MeshStandardMaterial({ roughness: 0.55, map: grain(dk) });
      const m1 = new THREE.MeshStandardMaterial({ roughness: 0.55, map: grain(lt) });
      const view = mod.view(st.core);
      for (let i = 0; i < W * H; i++) {
        const c = view.cells[i];
        const t = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.04, 0.99), c && c.c === 0 ? m0 : m1);
        t.position.copy(pos(i, 0.01));
        t.receiveShadow = true;
        st.base.add(t);
      }
      if (style === "ultimate") for (let k = 0; k < 4; k++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(k < 2 ? 0.07 : W, 0.06, k < 2 ? H : 0.07), new THREE.MeshStandardMaterial({ color: frame }));
        b.position.set(k < 2 ? (k === 0 ? -1.5 : 1.5) : 0, 0.03, k >= 2 ? (k === 2 ? -1.5 : 1.5) : 0);
        st.base.add(b);
      }
      // a thin frame ring around the playing area
    } else if (style === "points") {
      st.base.add(top(dk, W + pad * 1.6, H + pad * 1.6));
      const line = new THREE.MeshStandardMaterial({ color: "#2a1d12", roughness: 0.8 });
      const bar = (x1, z1, x2, z2) => {
        const len = Math.hypot(x2 - x1, z2 - z1);
        const b = new THREE.Mesh(new THREE.BoxGeometry(len + 0.03, 0.012, 0.028), line);
        b.position.set((x1 + x2) / 2, 0.022, (z1 + z2) / 2);
        b.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
        st.base.add(b);
      };
      const ox = (W - 1) / 2, oz = (H - 1) / 2;
      if (st.kind === "morris") {
        for (const [a, b, c, d] of MORRIS_LINES) bar(a - ox, b - oz, c - ox, d - oz);
      } else {
        for (let x = 0; x < W; x++) bar(x - ox, -oz, x - ox, oz);
        for (let y = 0; y < H; y++) bar(-ox, y - oz, ox, y - oz);
      }
    } else if (style === "pits") {
      const wood = lt;
      st.base.add(top(wood, W + pad * 1.6, H + pad * 1.6));
    } else if (style === "boxes") {
      st.base.add(top(lt, W + pad * 1.6, H + pad * 1.6));
    }
    // pits and stores: dark hollows. Dots: small beads.
    const view = mod.view(st.core);
    view.cells.forEach((c, i) => {
      if (c.k === "pit" || c.k === "store") {
        const store = c.k === "store";
        const h = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 40), new THREE.MeshStandardMaterial({ color: mix(dk, "#000000", 0.55), roughness: 0.9 }));
        h.position.copy(pos(i, 0.02));
        if (store) {
          h.scale.set(0.9, 1, 2.1);
          h.position.z += (c.o === 0 ? -0.5 : 0.5); // spans both rows
          h.position.z = 0;
        }
        h.receiveShadow = true;
        st.base.add(h);
      }
      if (c.k === "dot") {
        const d = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 12), new THREE.MeshStandardMaterial({ color: frame, roughness: 0.4 }));
        d.position.copy(pos(i, 0.05));
        d.castShadow = true;
        st.base.add(d);
      }
      if (c.k === "pt" && (c.hl || st.kind === "morris")) {
        const d = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 16), new THREE.MeshStandardMaterial({ color: "#2a1d12" }));
        d.position.copy(pos(i, 0.03));
        st.base.add(d);
      }
      if (c.k !== "hole") {
        const bx = c.k === "h" ? [1.0, 0.45] : c.k === "v" ? [0.45, 1.0] : c.k === "store" ? [0.95, 0.95] : [1, 1];
        const hit = new THREE.Mesh(new THREE.BoxGeometry(bx[0], 0.3, bx[1]), new THREE.MeshBasicMaterial({ visible: false }));
        hit.position.copy(pos(i, 0.1));
        hit.userData.cell = i;
        st.base.add(hit);
        st.hits.push(hit);
      }
    });
    sun.position.set(-3 - W * 0.4, 8 + Math.max(W, H) * 0.5, 5 + H * 0.3);
    sun.target.position.set(0, 0, 0);
    const s = Math.max(W, H) * 0.9 + 2;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 40 });
    sun.shadow.camera.updateProjectionMatrix();
    fit();
  }

  // ---------------------------------------------------------------- pieces
  function pieceMesh(p) {
    const g = new THREE.Group();
    const m = pieceMat(p.s);
    const add = (geom, y = 0, sc) => {
      const me = new THREE.Mesh(geom, m);
      me.position.y = y;
      if (sc) me.scale.set(...sc);
      me.castShadow = true;
      g.add(me);
      return me;
    };
    const t = p.t;
    if (PROFILE[t]) {
      add(shared("lathe" + t, () => new THREE.LatheGeometry(PROFILE[t].map(([r, y]) => new THREE.Vector2(r, y)), 32)), 0.02);
      const top = PROFILE[t].at(-2)[1];
      if (t === "P") add(shared("sph", () => new THREE.SphereGeometry(1, 24, 16)), 0.55, [0.15, 0.15, 0.15]);
      if (t === "B") (add(shared("sph", () => new THREE.SphereGeometry(1, 24, 16)), 0.6, [0.17, 0.24, 0.17]), add(shared("sph", () => new THREE.SphereGeometry(1, 24, 16)), 0.84, [0.06, 0.06, 0.06]));
      if (t === "R") for (let k = 0; k < 4; k++) {
        const c = add(shared("crenel", () => new THREE.BoxGeometry(0.14, 0.12, 0.14)), 0.8);
        c.position.x = Math.cos((k * Math.PI) / 2 + 0.78) * 0.22;
        c.position.z = Math.sin((k * Math.PI) / 2 + 0.78) * 0.22;
      }
      if (t === "Q") for (let k = 0; k < 5; k++) {
        const c = add(shared("sph", () => new THREE.SphereGeometry(1, 24, 16)), 0.86, [0.06, 0.06, 0.06]);
        c.position.x = Math.cos((k * Math.PI * 2) / 5) * 0.19;
        c.position.z = Math.sin((k * Math.PI * 2) / 5) * 0.19;
      }
      if (t === "K") (add(shared("kv", () => new THREE.BoxGeometry(0.1, 0.3, 0.1)), top + 0.2), add(shared("kh", () => new THREE.BoxGeometry(0.24, 0.09, 0.1)), top + 0.26));
    } else if (t === "N") {
      add(shared("lathe" + t, () => new THREE.LatheGeometry([[0, 0], [.34, 0], [.35, .07], [.24, .16], [0, .2]].map(([r, y]) => new THREE.Vector2(r, y)), 32)), 0.02);
      const body = add(shared("nb", () => new THREE.BoxGeometry(0.26, 0.5, 0.3)), 0.43);
      body.rotation.x = -0.18;
      const head = add(shared("nh", () => new THREE.BoxGeometry(0.22, 0.2, 0.42)), 0.68);
      head.position.z = 0.1;
      head.rotation.x = 0.35;
      const ear = add(shared("ne", () => new THREE.ConeGeometry(0.06, 0.14, 6)), 0.86);
      ear.position.z = -0.05;
    } else if (t === "man" || t === "king") {
      const flat = st.mod.style === "squares";
      const h = flat ? 0.14 : 0.2;
      add(shared("man" + h, () => new THREE.CylinderGeometry(0.36, 0.38, h, 40)), h / 2 + 0.02);
      add(shared("ring" + h, () => new THREE.TorusGeometry(0.24, 0.025, 8, 36).rotateX(Math.PI / 2)), h + 0.025);
      if (t === "king") add(shared("man" + h, () => new THREE.CylinderGeometry(0.36, 0.38, h, 40)), h * 1.5 + 0.03);
    } else if (t === "stone") {
      add(shared("stone", () => new THREE.SphereGeometry(0.43, 36, 20)), 0.14, [1, 0.5, 1]);
    } else if (t === "disc") {
      const up = st.mod.style === "squares" && st.kind === "reversi";
      add(shared("disc" + up, () => new THREE.CylinderGeometry(0.4, 0.4, up ? 0.12 : 0.22, 48)), up ? 0.08 : 0.12);
    } else if (t === "x") {
      for (const r of [0.785, -0.785]) add(shared("xb", () => new THREE.BoxGeometry(0.78, 0.1, 0.14)), 0.07).rotation.y = r;
    } else if (t === "o") {
      add(shared("ot", () => new THREE.TorusGeometry(0.28, 0.07, 14, 36).rotateX(Math.PI / 2)), 0.08);
    }
    return g;
  }

  /** Draw a module view. `last` pieces tween from where they were. */
  function setView(view, { instant = false } = {}) {
    st.view = view;
    const old = st.pieces;
    const next = [];
    const taken = new Set();
    view.cells.forEach((c, i) => c.p && next.push({ cell: i, s: c.p.s, t: c.p.t }));
    // keep what did not move
    const kept = [];
    for (const n of next) {
      const o = old.find((x, k) => !taken.has(k) && x.cell === n.cell && x.s === n.s && x.t === n.t);
      if (o) (taken.add(old.indexOf(o)), kept.push({ ...n, mesh: o.mesh }));
      else kept.push(n);
    }
    const from = view.last?.[0];
    for (const n of kept) {
      if (n.mesh) continue;
      const o = from !== undefined && from >= 0 ? old.find((x, k) => !taken.has(k) && x.cell === from && x.s === n.s) : undefined;
      if (o) {
        taken.add(old.indexOf(o));
        n.mesh = o.mesh;
        if (o.t !== n.t) { // promotion: the new piece appears where the old one stood
          st.dyn.remove(o.mesh);
          n.mesh = pieceMesh({ s: n.s, t: n.t });
          n.mesh.position.copy(pos(from, 0));
          st.dyn.add(n.mesh);
        }
        st.tweens.push({ m: n.mesh, to: pos(n.cell, 0), hop: Math.hypot((n.cell % st.cols) - (from % st.cols), Math.floor(n.cell / st.cols) - Math.floor(from / st.cols)) > 1.5 ? 0.35 : 0.12 });
      } else {
        n.mesh = pieceMesh({ s: n.s, t: n.t });
        n.mesh.position.copy(pos(n.cell, 0));
        if (!instant) (n.mesh.scale.setScalar(0.01), st.tweens.push({ m: n.mesh, grow: true }));
        st.dyn.add(n.mesh);
      }
    }
    old.forEach((o, k) => !taken.has(k) && st.dyn.remove(o.mesh));
    for (const n of kept) {
      n.mesh.userData.cell = n.cell;
      if (instant || !st.tweens.some((t) => t.m === n.mesh && t.to)) n.mesh.position.copy(pos(n.cell, 0));
      if (instant) n.mesh.scale.setScalar(1);
    }
    st.pieces = kept;
    // everything that is not a moving piece: seeds, edges, boxes, marks
    clear(st.marks);
    const bead = shared("seed", () => new THREE.SphereGeometry(0.1, 14, 10));
    view.cells.forEach((c, i) => {
      if ((c.k === "pit" || c.k === "store") && c.n) {
        const m = mat("seed", () => new THREE.MeshPhysicalMaterial({ color: "#e9dcc0", roughness: 0.3, clearcoat: 0.8 }));
        const cnt = Math.min(c.n, 40);
        for (let j = 0; j < cnt; j++) {
          const a = j * 2.399, r = Math.sqrt((j + 0.5) / cnt) * (c.k === "store" ? 0.38 : 0.3);
          const s = new THREE.Mesh(bead, m);
          s.position.copy(pos(i, 0.1 + (j % 3) * 0.02));
          s.position.x += Math.cos(a) * r;
          s.position.z += Math.sin(a) * r * (c.k === "store" ? 2 : 1);
          s.castShadow = true;
          st.marks.add(s);
        }
      }
      if ((c.k === "h" || c.k === "v") && c.o !== undefined) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(c.k === "h" ? 0.9 : 0.14, 0.1, c.k === "h" ? 0.14 : 0.9), pieceMat(c.o));
        b.position.copy(pos(i, 0.06));
        b.castShadow = true;
        st.marks.add(b);
      }
      if (c.k === "box" && c.o !== undefined) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.8), pieceMat(c.o));
        b.position.copy(pos(i, 0.05));
        b.castShadow = true;
        st.marks.add(b);
      }
    });
    if (view.boards) view.boards.forEach((w, b) => {
      if (w < 0) return;
      const cx = (b % 3) * 3 + 1, cy = Math.floor(b / 3) * 3 + 1;
      const tint = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.05, 2.9), w === 2 ? mat("dead", () => new THREE.MeshStandardMaterial({ color: "#555", transparent: true, opacity: 0.35 })) : new THREE.MeshStandardMaterial({ color: st.seatColors[w], transparent: true, opacity: 0.45 }));
      tint.position.copy(pos(cy * st.cols + cx, 0.06));
      st.marks.add(tint);
    });
    markHighlights();
  }

  // ---------------------------------------------------------------- highlights
  function markHighlights() {
    for (const m of st.hl) {
      world.remove(m);
      m.geometry.dispose?.();
    }
    st.hl = [];
    const ring = (cell, color, r0, r1, y, opacity = 0.9) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
      m.position.copy(pos(cell, y));
      world.add(m);
      st.hl.push(m);
      return m;
    };
    const acc = st.look.accent || "#e6a23c";
    for (const c of st.view?.last || []) c >= 0 && ring(c, acc, 0.4, 0.46, 0.055, 0.5);
    if (st.view?.check >= 0) ring(st.view.check, "#ff4d4d", 0.34, 0.5, 0.06, 0.95);
    for (const c of st.targets || []) {
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.16, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: acc, transparent: true, opacity: 0.85, depthWrite: false }));
      dot.position.copy(pos(c, 0.07));
      world.add(dot);
      st.hl.push(dot);
    }
    for (const c of st.origins || []) ring(c, acc, 0.38, 0.43, 0.065, 0.4);
    if (st.sel >= 0) ring(st.sel, "#ffffff", 0.36, 0.5, 0.07, 0.95);
    for (const n of st.pieces) {
      const lift = n.cell === st.sel ? 0.25 : 0;
      n.mesh.userData.lift = lift;
    }
  }

  function fit() {
    const span = Math.max(st.cols, st.rows * 0.9) + 1.6;
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const d = (span / 2) / Math.tan((camera.fov * Math.PI) / 360) / Math.min(1, aspect * 1.05) * 0.95;
    camera.position.set(0, d * 0.82, d * 0.62 + st.rows * 0.2);
    controls.target.set(0, 0, 0);
    controls.minDistance = d * 0.4;
    controls.maxDistance = d * 1.6;
    camera.lookAt(controls.target);
    controls.update();
  }

  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    if (renderer.xr.isPresenting) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const raycaster = new THREE.Raycaster();
  const pick = (x, y) => {
    const r = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    return rayCell(raycaster);
  };
  const rayCell = (rc) => {
    const h = rc.intersectObjects(st.hits, false)[0];
    return h ? h.object.userData.cell : -1;
  };

  const clock = new THREE.Clock();
  const hooks = new Set();
  renderer.setAnimationLoop((t, frame) => {
    const dt = Math.min(0.05, clock.getDelta());
    for (const tw of st.tweens) {
      if (tw.grow) {
        const s = Math.min(1, tw.m.scale.x + dt * 6);
        tw.m.scale.setScalar(s);
        if (s >= 1) tw.done = true;
      } else {
        tw.p = Math.min(1, (tw.p || 0) + dt / 0.28);
        tw.from ??= tw.m.position.clone();
        const e = 1 - (1 - tw.p) ** 3;
        tw.m.position.lerpVectors(tw.from, tw.to, e);
        tw.m.position.y = Math.sin(e * Math.PI) * tw.hop;
        if (tw.p >= 1) tw.done = true;
      }
    }
    st.tweens = st.tweens.filter((x) => !x.done);
    for (const n of st.pieces) {
      const lift = n.mesh.userData.lift || 0;
      if (!st.tweens.some((x) => x.m === n.mesh && x.to)) n.mesh.position.y += (lift - n.mesh.position.y) * Math.min(1, dt * 14);
    }
    hooks.forEach((f) => f(dt, t, frame));
    if (!renderer.xr.isPresenting) controls.update();
    renderer.render(scene, camera);
  });

  return {
    renderer, scene, camera, world, controls, hooks, pick, rayCell, resize, fit,
    get pieces() { return st.pieces; },
    /** Set the game in play: its module, the game's look and theme, the starting core. */
    setGame(mod, game, core, seatColors) {
      st.mod = mod;
      st.kind = game.rules.module;
      st.look = game.look || {};
      st.core = core;
      st.cols = mod.cols;
      st.rows = mod.rows;
      st.pal = game.theme;
      st.seatColors = seatColors || ["#f1ead8", "#2a2a33"];
      st.mats = {};
      for (const o of st.pieces) st.dyn.remove(o.mesh);
      st.pieces = [];
      st.sel = -1;
      st.targets = [];
      st.origins = [];
      buildBase();
      setTheme(st.theme, game.theme);
    },
    setView,
    /** Highlights: `sel` the picked cell, `targets` where it may go next, `origins` the pieces that can move. */
    setMarks({ sel = -1, targets = [], origins = [] }) {
      Object.assign(st, { sel, targets, origins });
      markHighlights();
    },
    setTheme,
    setCompact(on) { st.compact = on; },
    /** A cell's centre in world space, metres in AR (for tests that aim a controller). */
    cellWorld(cell) {
      const v = pos(cell, 0.2).applyMatrix4(world.matrixWorld);
      return [v.x, v.y, v.z];
    },
    /** Where a cell is on the page (for tests and hints). */
    screenOf(cell) {
      const v = pos(cell, 0.2).applyMatrix4(world.matrixWorld).project(camera);
      const r = canvas.getBoundingClientRect();
      return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
    },
    dispose() { renderer.setAnimationLoop(null); renderer.dispose(); },
    state: st,
  };

  function setTheme(mode, theme) {
    st.theme = mode;
    st.pal = theme?.[mode];
    if (!renderer.xr.isPresenting) scene.background = palette();
    renderer.toneMappingExposure = mode === "dark" ? 1.0 : 0.95;
    hemi.intensity = mode === "dark" ? 0.85 : 1.15;
    sun.intensity = mode === "dark" ? 2.2 : 2.6;
  }
}
