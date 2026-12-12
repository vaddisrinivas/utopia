// The three.js diorama: instanced hex tiles, beacons, glow plates, light beams, sea, sky.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ease, reduceMotion, tick, tween } from "./tween.js";

// Seat colours: colour-blind safe (Okabe-Ito family) unless the game file names its own. Mutated in place by setPalette.
export const DEFAULT_COLORS = ["#E69F00", "#56B4E9", "#CC79A7", "#2BC48F"];
export const SEAT_COLORS = [...DEFAULT_COLORS];
export const SEAT_NAMES = ["Amber", "Azure", "Orchid", "Jade"];
const TILE_H = 0.5;
const TOP = TILE_H / 2;
const SQ3 = Math.sqrt(3);
const CAP = 144; // most tiles a board can have (12 x 12; a radius-6 hex has 127)
const MAXLV = 5; // most levels a piece can have

// Built-in look, used when a game file has no theme of its own.
export const DEFAULT_THEME = {
  dark: { sky: ["#141a45", "#5a3f86", "#f4a37e"], sea: ["#0c3547", "#2b7f8e"], tiles: ["#6f7b90", "#7a869a", "#66728a"], rock: "#55506e" },
  light: { sky: ["#6fa8e8", "#b9c9ee", "#ffe3c4"], sea: ["#2f8fa8", "#7fd0d6"], tiles: ["#b9c2d0", "#c6cdd9", "#aab4c6"], rock: "#9a95ad" },
};
const SEA_SKY = { zenith: new THREE.Color("#141a45"), mid: new THREE.Color("#5a3f86"), horizon: new THREE.Color("#f4a37e"), below: new THREE.Color("#0b2a38") };

function radialTexture(size = 64) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.35, "rgba(255,255,255,0.35)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createScene(canvas, { xrEnabled = true } = {}) {
  const touch = matchMedia("(pointer: coarse)").matches;
  let rs = null; // the compiled game
  let N = 0; // tiles on the board
  let cellXZ = [];
  let extent = 6.2; // half the board's width, for framing
  let shape = "hex";
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? 2 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.xr.enabled = xrEnabled;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  const rig = new THREE.Group(); // camera parent (XR moves the user, not the world)
  rig.add(camera);
  scene.add(rig);

  // ---- lighting
  const hemi = new THREE.HemisphereLight("#c9c7ff", "#56648a", 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#ffd0a0", 2.6);
  sun.position.set(-7, 11, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(touch ? 1024 : 2048, touch ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 });
  sun.shadow.radius = 3;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  const rim = new THREE.DirectionalLight("#7fa6ff", 0.7);
  rim.position.set(8, 4, -8);
  scene.add(rim);

  // ---- backdrop: sky dome, stars, sea, far islets
  const backdrop = new THREE.Group();
  scene.add(backdrop);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { zenith: { value: SEA_SKY.zenith }, mid: { value: SEA_SKY.mid }, horizon: { value: SEA_SKY.horizon }, below: { value: SEA_SKY.below } },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader: `varying vec3 vP; uniform vec3 zenith, mid, horizon, below;
      void main(){ float h = vP.y; vec3 c = mix(horizon, mid, smoothstep(0.0, 0.32, h)); c = mix(c, zenith, smoothstep(0.25, 0.85, h));
      c = mix(c, below, smoothstep(0.0, -0.25, h)); gl_FragColor = vec4(c,1.0);
#include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), skyMat);
  sky.renderOrder = -10;
  backdrop.add(sky);
  const starPos = [];
  for (let i = 0; i < 160; i++) {
    const a = Math.random() * Math.PI * 2;
    const y = 0.25 + Math.random() * 0.75;
    const r = Math.sqrt(1 - y * y);
    starPos.push(Math.cos(a) * r * 85, y * 85, Math.sin(a) * r * 85);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: "#fff4e0", size: 0.9, sizeAttenuation: false, transparent: true, opacity: 0.8, fog: false, depthWrite: false }));
  backdrop.add(stars);

  const seaMat = new THREE.ShaderMaterial({
    transparent: false,
    uniforms: { t: { value: 0 }, deep: { value: new THREE.Color("#0c3547") }, shallow: { value: new THREE.Color("#2b7f8e") }, fogC: { value: SEA_SKY.horizon } },
    vertexShader: "varying vec2 vXZ; void main(){ vXZ = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader: `varying vec2 vXZ; uniform float t; uniform vec3 deep, shallow, fogC;
      void main(){ float d = length(vXZ); float ring = sin(d*2.2 - t*0.9)*0.5+0.5; float wob = sin(vXZ.x*1.7+t*0.6)*sin(vXZ.y*1.3-t*0.5);
      vec3 c = mix(deep, shallow, smoothstep(14.0, 5.0, d) * 0.9 + ring*0.06*smoothstep(26.0,6.0,d) + wob*0.04);
      float foam = smoothstep(0.88, 1.0, sin(d*3.1 - t*0.8)) * smoothstep(12.0, 6.5, d) * 0.22; c += foam;
      c = mix(c, fogC*0.7, smoothstep(22.0, 70.0, d)); gl_FragColor = vec4(c,1.0);
#include <colorspace_fragment>
 }`,
  });
  const sea = new THREE.Mesh(new THREE.CircleGeometry(95, 64), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -1.9;
  backdrop.add(sea);
  const isletMat = new THREE.MeshBasicMaterial({ color: "#4a3a78" });
  [[-34, -62, 7, 4.5], [38, -66, 10, 6], [-62, -30, 6, 3.4], [66, -20, 7, 4], [8, -78, 12, 7], [-64, 30, 6, 3]].forEach(([x, z, r, h]) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), isletMat);
    m.position.set(x, -1.9 + h / 2 - 0.9, z);
    m.rotation.y = x;
    backdrop.add(m);
  });

  // ---- the island (everything in `board` moves/scales together in AR/VR)
  const board = new THREE.Group();
  scene.add(board);
  const rock = new THREE.Mesh(new THREE.CylinderGeometry(6.3, 3.2, 3, 6, 1), new THREE.MeshStandardMaterial({ color: "#55506e", roughness: 1, flatShading: true }));
  rock.position.y = -TILE_H / 2 - 1.5 + 0.02;
  rock.rotation.y = 0;
  rock.receiveShadow = true;
  rock.castShadow = true;
  board.add(rock);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(3.2, 2.2, 6), new THREE.MeshStandardMaterial({ color: "#4b4764", roughness: 1, flatShading: true }));
  tip.position.y = rock.position.y - 1.5 - 1.1 + 0.01;
  tip.rotation.x = Math.PI;
  board.add(tip);
  const rim2 = new THREE.Mesh(new THREE.CylinderGeometry(6.35, 6.35, 0.1, 6), new THREE.MeshStandardMaterial({ color: "#8f7f67", roughness: 0.9, flatShading: true }));
  rim2.position.y = -TILE_H / 2 - 0.02;
  board.add(rim2);

  const tileGeo = new THREE.CylinderGeometry(0.93, 0.9, TILE_H, 6);
  const sqTileGeo = new THREE.BoxGeometry(1.74, TILE_H, 1.74);
  const sqGlowGeo = new THREE.BoxGeometry(1.56, 0.02, 1.56);
  const tileMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.02, flatShading: true });
  const tiles = new THREE.InstancedMesh(tileGeo, tileMat, CAP);
  tiles.castShadow = true;
  tiles.receiveShadow = true;
  board.add(tiles);

  const glowGeo = new THREE.CylinderGeometry(0.82, 0.82, 0.02, 6);
  const glowMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
  const glow = new THREE.InstancedMesh(glowGeo, glowMat, CAP);
  glow.frustumCulled = false;
  board.add(glow);

  const stoneMat = new THREE.MeshStandardMaterial({ roughness: 0.65, flatShading: true });
  const towerGeo = new THREE.CylinderGeometry(0.24, 0.34, 1, 6);
  towerGeo.translate(0, 0.5, 0);
  const towers = new THREE.InstancedMesh(towerGeo, stoneMat, CAP * MAXLV);
  towers.castShadow = true;
  towers.receiveShadow = true;
  towers.frustumCulled = false;
  board.add(towers);

  const crownGeos = [new THREE.OctahedronGeometry(0.4), new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.ConeGeometry(0.38, 0.7, 5), new THREE.TorusGeometry(0.3, 0.1, 8, 14)];
  const crowns = SEAT_COLORS.map((c, i) => {
    const m = new THREE.InstancedMesh(crownGeos[i], new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.55, roughness: 0.28, metalness: 0.1, flatShading: true }), CAP);
    m.castShadow = true;
    m.count = 0;
    m.frustumCulled = false;
    board.add(m);
    return m;
  });

  // halo points on every crown
  const haloTex = radialTexture();
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(CAP * 3), 3));
  haloGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(CAP * 3), 3));
  const halos = new THREE.Points(haloGeo, new THREE.PointsMaterial({ size: 1.9, map: haloTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, opacity: 0.85 }));
  halos.frustumCulled = false;
  board.add(halos);

  // light beams (one instanced quad per beacon-direction)
  const beamGeo = new THREE.PlaneGeometry(1, 1);
  beamGeo.translate(0.5, 0, 0);
  beamGeo.rotateX(-Math.PI / 2);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { t: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying vec3 vC; varying float vL;
      void main(){ vUv = uv; vC = vec3(1.0);
      #ifdef USE_INSTANCING_COLOR
        vC = instanceColor;
      #endif
      vL = length(vec3(instanceMatrix[0]));
      gl_Position = projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vC; varying float vL; uniform float t;
      void main(){ float edge = 1.0 - abs(vUv.y*2.0-1.0); float core = smoothstep(0.0, 0.7, edge);
      float run = fract(vUv.x*vL*0.8 - t*0.55); float dash = smoothstep(0.0,0.2,run)*smoothstep(1.0,0.45,run);
      float fade = 1.0 - vUv.x*0.35; float a = core*(0.28+0.5*dash)*fade; gl_FragColor = vec4(vC*a*1.4, a); }`,
  });
  const beams = new THREE.InstancedMesh(beamGeo, beamMat, CAP * 8);
  beams.count = 0;
  beams.frustumCulled = false;
  beams.renderOrder = 2;
  board.add(beams);

  // selection ring + shock ring
  const sqRingGeo = new THREE.RingGeometry(0.98, 1.2, 4);
  sqRingGeo.rotateZ(Math.PI / 4);
  sqRingGeo.rotateX(-Math.PI / 2);
  const ringGeo = new THREE.RingGeometry(0.78, 0.95, 6);
  ringGeo.rotateZ(Math.PI / 6);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
  ring.visible = false;
  ring.renderOrder = 3;
  board.add(ring);
  const hover = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  hover.visible = false;
  hover.renderOrder = 3;
  board.add(hover);
  const shock = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  shock.visible = false;
  board.add(shock);

  // fireflies
  const FF = 48;
  const ffGeo = new THREE.BufferGeometry();
  const ffBase = new Float32Array(FF * 3);
  for (let i = 0; i < FF; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 1 + Math.random() * 6;
    ffBase.set([Math.cos(a) * r, 0.6 + Math.random() * 2.6, Math.sin(a) * r], i * 3);
  }
  ffGeo.setAttribute("position", new THREE.BufferAttribute(ffBase.slice(), 3));
  const fireflies = new THREE.Points(ffGeo, new THREE.PointsMaterial({ size: 0.22, map: haloTex, color: "#ffe9b0", transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
  fireflies.frustumCulled = false;
  board.add(fireflies);

  // ---- per-cell animated values
  const cur = {
    h: new Array(CAP).fill(0), // animated tower height
    glow: new Array(CAP).fill(0), // glow plate 0..1
    lift: new Array(CAP).fill(0),
    col: Array.from({ length: CAP }, () => new THREE.Color("#888")),
    seat: new Array(CAP).fill(-1),
    owner: new Array(CAP).fill(-1),
  };
  const tgt = { h: new Array(CAP).fill(0), glow: new Array(CAP).fill(0), lift: new Array(CAP).fill(0), col: Array.from({ length: CAP }, () => new THREE.Color("#888")), seat: new Array(CAP).fill(-1), ghost: -1, ghostSeat: 0 };
  const seatCol = DEFAULT_COLORS.map((c) => new THREE.Color(c));
  const tones = DEFAULT_THEME.dark.tiles.map((c) => new THREE.Color(c));
  const baseCol = Array.from({ length: CAP }, (_, i) => tones[(i * 7 + (i >> 2)) % tones.length].clone());
  const tmp = new THREE.Object3D();
  const towerCell = new Int16Array(CAP * MAXLV).fill(-1);
  let beamsDirty = false;
  let lastView = null;
  let palette = DEFAULT_THEME.dark;

  /** Build the island for a compiled game: tile shape, positions, base, camera framing. */
  function setGame(compiled, colors) {
    rs = compiled;
    N = rs.n;
    const g = rs.game;
    shape = g.board.shape;
    if (shape === "hex") {
      cellXZ = rs.cells.map(({ a, b }) => [SQ3 * (a + b / 2), 1.5 * b]);
      extent = SQ3 * g.board.radius + 1.2;
    } else {
      const w = g.board.width;
      const h = g.board.height;
      cellXZ = rs.cells.map(({ a, b }) => [(a - (w - 1) / 2) * 1.9, (b - (h - 1) / 2) * 1.9]);
      extent = (Math.hypot(w, h) * 1.9) / 2 * 0.95 + 0.8;
    }
    tiles.geometry = shape === "hex" ? tileGeo : sqTileGeo;
    glow.geometry = shape === "hex" ? glowGeo : sqGlowGeo;
    tiles.count = N;
    glow.count = N;
    // the base: a rock for a hex island, a slab for a square board
    rock.geometry.dispose();
    tip.geometry.dispose();
    rim2.geometry.dispose();
    if (shape === "hex") {
      const R = extent + 0.1;
      rock.geometry = new THREE.CylinderGeometry(R, R * 0.5, 3, 6, 1);
      tip.geometry = new THREE.ConeGeometry(R * 0.5, 2.2, 6);
      tip.rotation.y = 0;
      rim2.geometry = new THREE.CylinderGeometry(R + 0.05, R + 0.05, 0.1, 6);
    } else {
      const w = g.board.width * 1.9 + 0.5;
      const d = g.board.height * 1.9 + 0.5;
      rock.geometry = new THREE.BoxGeometry(w, 3, d);
      tip.geometry = new THREE.ConeGeometry(Math.min(w, d) * 0.3, 2.2, 4);
      tip.rotation.y = Math.PI / 4;
      rim2.geometry = new THREE.BoxGeometry(w + 0.05, 0.1, d + 0.05);
    }
    hover.geometry = shape === "hex" ? ringGeo : sqRingGeo;
    ring.geometry = hover.geometry;
    setPalette(colors);
    applyTones();
    for (let i = 0; i < CAP; i++) {
      cur.h[i] = tgt.h[i] = cur.glow[i] = tgt.glow[i] = cur.lift[i] = tgt.lift[i] = 0;
      cur.seat[i] = tgt.seat[i] = cur.owner[i] = -1;
      cur.col[i].copy(baseCol[i]);
      tgt.col[i].copy(baseCol[i]);
    }
    beams.count = 0;
    lastView = null;
    controls.maxDistance = Math.max(46, extent * 7);
    setView3(0.5, camera.aspect < 1 ? 0.78 : 1.08, false);
  }
  function setPalette(colors) {
    const c = colors && colors.length ? colors : DEFAULT_COLORS;
    for (let i = 0; i < 4; i++) {
      SEAT_COLORS[i] = c[i % c.length] || DEFAULT_COLORS[i];
      seatCol[i].set(SEAT_COLORS[i]);
      crowns[i].material.color.set(SEAT_COLORS[i]);
      crowns[i].material.emissive.set(SEAT_COLORS[i]);
    }
  }
  function applyTones() {
    tones.length = 0;
    palette.tiles.forEach((c) => tones.push(new THREE.Color(c)));
    for (let i = 0; i < CAP; i++) baseCol[i].copy(tones[(i * 7 + (i >> 2)) % tones.length]);
  }
  /** Light or dark, with the game's palette for that mode (or the built-in one). */
  function setTheme(m, theme) {
    palette = (theme && theme[m]) || DEFAULT_THEME[m];
    const [zenith, mid, horizon] = palette.sky;
    SEA_SKY.zenith.set(zenith);
    SEA_SKY.mid.set(mid);
    SEA_SKY.horizon.set(horizon);
    SEA_SKY.below.set(palette.sea[0]);
    seaMat.uniforms.deep.value.set(palette.sea[0]);
    seaMat.uniforms.shallow.value.set(palette.sea[1]);
    rock.material.color.set(palette.rock);
    tip.material.color.set(palette.rock).multiplyScalar(0.85);
    isletMat.color.set(palette.sky[1]).lerp(new THREE.Color(palette.sky[0]), 0.4);
    const day = m === "light";
    hemi.color.set(day ? "#fff6e8" : "#c9c7ff");
    hemi.groundColor.set(day ? "#9fb0c8" : "#56648a");
    hemi.intensity = day ? 1.5 : 1.15;
    sun.color.set(day ? "#fff0d8" : "#ffd0a0");
    sun.intensity = day ? 2.4 : 2.6;
    renderer.toneMappingExposure = day ? 0.95 : 1.05;
    stars.visible = !day;
    fireflies.material.opacity = day ? 0 : 0.8;
    glowMat.opacity = day ? 1 : 0.8;
    applyTones();
    if (lastView) setView(lastView, { instant: true });
    else for (let i = 0; i < CAP; i++) (cur.col[i].copy(baseCol[i]), tgt.col[i].copy(baseCol[i]));
  }

  /** Point the scene at a game view: { h, o, ctrl, lit, rays, ghost } (ghost = previewed cell). */
  function setView(v, { instant = false } = {}) {
    lastView = v;
    for (let i = 0; i < N; i++) {
      tgt.h[i] = v.h[i];
      const seat = v.ctrl[i];
      tgt.seat[i] = seat;
      if (seat >= 0) {
        const strength = v.h[i] ? 1 : Math.min(1, 0.5 + 0.17 * (v.lit[i][seat] - Math.max(0, ...v.lit[i].filter((_, p) => p !== seat))));
        tgt.glow[i] = strength;
        tgt.lift[i] = 0.04 + 0.05 * strength;
        tgt.col[i].copy(baseCol[i]).lerp(seatCol[seat], 0.45 + 0.2 * strength);
      } else {
        tgt.glow[i] = 0;
        tgt.lift[i] = 0;
        tgt.col[i].copy(baseCol[i]);
      }
    }
    tgt.ghost = v.ghost ?? -1;
    tgt.ghostSeat = v.ghostSeat ?? 0;
    // beams
    let n = 0;
    const grouped = new Map();
    for (const r of v.rays) {
      const key = r.from * 8 + r.d;
      grouped.set(key, Math.max(grouped.get(key) || 0, r.k + 1));
    }
    const col = new THREE.Color();
    for (const [key, len] of grouped) {
      const from = (key / 8) | 0;
      const d = key % 8;
      const seat = v.o[from];
      const [fx, fz] = cellXZ[from];
      const last = rs.rays[from][d][len - 1];
      const [lx, lz] = cellXZ[last];
      const dx = lx - fx;
      const dz = lz - fz;
      tmp.position.set(fx, TOP + 0.075, fz);
      tmp.rotation.set(0, -Math.atan2(dz, dx), 0);
      tmp.scale.set(Math.hypot(dx, dz) - 0.05, 1, 0.34 + 0.05 * v.h[from]);
      tmp.updateMatrix();
      beams.setMatrixAt(n, tmp.matrix);
      col.copy(seatCol[seat]);
      beams.setColorAt(n, col);
      n++;
    }
    beams.count = n;
    beams.instanceMatrix.needsUpdate = true;
    if (beams.instanceColor) beams.instanceColor.needsUpdate = true;
    beamsDirty = !!n;
    if (instant) {
      for (let i = 0; i < N; i++) {
        cur.h[i] = tgt.h[i];
        cur.glow[i] = tgt.glow[i];
        cur.lift[i] = tgt.lift[i];
        cur.col[i].copy(tgt.col[i]);
      }
    }
    for (let i = 0; i < N; i++) cur.seat[i] = tgt.seat[i];
    for (let i = 0; i < N; i++) cur.owner[i] = v.o[i];
  }

  let lastTime = 0;
  let time = 0;
  const c3 = new THREE.Color();
  function updateCells(dt) {
    const k = 1 - Math.exp(-dt * (reduceMotion ? 40 : 9));
    const kh = 1 - Math.exp(-dt * (reduceMotion ? 40 : 7));
    const counts = [0, 0, 0, 0];
    const hp = haloGeo.attributes.position;
    const hc = haloGeo.attributes.color;
    let hn = 0;
    for (let i = 0; i < N; i++) {
      cur.glow[i] += (tgt.glow[i] - cur.glow[i]) * k;
      cur.lift[i] += (tgt.lift[i] - cur.lift[i]) * k;
      cur.col[i].lerp(tgt.col[i], k);
      const [x, z] = cellXZ[i];
      const hv = i === tgt.ghost ? Math.max(tgt.h[i], 0) : tgt.h[i];
      cur.h[i] += (hv - cur.h[i]) * kh;
      // tile
      tmp.position.set(x, cur.lift[i] - 0.0, z);
      tmp.rotation.set(0, 0, 0);
      tmp.scale.set(1, 1, 1);
      tmp.updateMatrix();
      tiles.setMatrixAt(i, tmp.matrix);
      tiles.setColorAt(i, cur.col[i]);
      // glow plate
      const g = Math.max(0, cur.glow[i]);
      tmp.position.set(x, TOP + cur.lift[i] + 0.012, z);
      tmp.scale.set(0.35 + 0.65 * g, 1, 0.35 + 0.65 * g);
      tmp.updateMatrix();
      glow.setMatrixAt(i, tmp.matrix);
      const ownerSeat = tgt.seat[i] >= 0 ? tgt.seat[i] : cur.seat[i];
      c3.copy(seatCol[Math.max(0, ownerSeat)]).multiplyScalar(0.17 * g);
      glow.setColorAt(i, c3);
      // tower segments
      for (let s = 0; s < MAXLV; s++) {
        const idx = i * MAXLV + s;
        const f = Math.min(1, Math.max(0, cur.h[i] - s));
        if (f <= 0.001) {
          tmp.scale.set(0, 0, 0);
          tmp.position.set(x, -20, z);
        } else {
          tmp.position.set(x, TOP + cur.lift[i] + s * 0.55, z);
          const w = 1 - s * 0.16;
          tmp.scale.set(w, 0.55 * f, w);
        }
        tmp.rotation.set(0, Math.PI / 6, 0);
        tmp.updateMatrix();
        towers.setMatrixAt(idx, tmp.matrix);
        towerCell[idx] = f > 0.001 ? i : -1;
        const owner = (i === tgt.ghost ? tgt.ghostSeat : cur.owner?.[i]) ?? 0;
        c3.set("#e6dfd2").lerp(seatCol[Math.max(0, owner)], 0.42);
        towers.setColorAt(idx, c3);
      }
      // crown
      if (cur.h[i] > 0.02) {
        const owner = Math.max(0, i === tgt.ghost ? tgt.ghostSeat : (cur.owner?.[i] ?? 0));
        const m = crowns[Math.max(0, owner)];
        const hh = TOP + cur.lift[i] + 0.55 * Math.min(cur.h[i], MAXLV);
        const bob = reduceMotion ? 0 : Math.sin(time * 1.6 + i) * 0.04;
        tmp.position.set(x, hh + 0.42 + bob + (owner === 2 ? 0.1 : 0), z);
        tmp.rotation.set(owner === 3 ? Math.PI / 2 : 0, reduceMotion ? 0 : time * 0.7 + i, 0);
        const sc = Math.min(1, cur.h[i] * 2) * (i === tgt.ghost ? 0.9 + 0.1 * Math.sin(time * 5) : 1);
        tmp.scale.setScalar(sc * (0.9 + 0.1 * Math.min(cur.h[i], 3)));
        tmp.updateMatrix();
        m.setMatrixAt(counts[owner]++, tmp.matrix);
        hp.setXYZ(hn, x, hh + 0.38, z);
        hc.setXYZ(hn, seatCol[owner].r * 0.4 * sc, seatCol[owner].g * 0.4 * sc, seatCol[owner].b * 0.4 * sc);
        hn++;
      }
    }
    crowns.forEach((m, s) => {
      m.count = counts[s];
      m.instanceMatrix.needsUpdate = true;
    });
    haloGeo.setDrawRange(0, hn);
    hp.needsUpdate = true;
    hc.needsUpdate = true;
    for (const m of [tiles, glow, towers]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    tiles.boundingSphere = towers.boundingSphere = null; // three caches the sphere a ray is tested against: one made before the island was laid out hides every tile but the middle one from taps
  }

  // ---- picking
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickFromRay(r) {
    const hits = r.intersectObjects([tiles, towers], false);
    for (const h of hits) {
      if (h.object === tiles) return h.instanceId;
      const c = towerCell[h.instanceId];
      if (c >= 0) return c;
    }
    return -1;
  }
  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
    ray.setFromCamera(ndc, camera);
    return pickFromRay(ray);
  }

  function setSelected(cell, seat = 0) {
    if (cell < 0) {
      ring.visible = false;
      return;
    }
    const [x, z] = cellXZ[cell];
    ring.position.set(x, TOP + 0.07, z);
    ring.material.color.copy(seatCol[seat]).lerp(new THREE.Color("#ffffff"), 0.45);
    ring.visible = true;
  }
  function setHover(cell) {
    if (cell < 0) {
      hover.visible = false;
      return;
    }
    const [x, z] = cellXZ[cell];
    hover.position.set(x, TOP + 0.06, z);
    hover.visible = true;
  }
  function pulse(cell, seat) {
    const [x, z] = cellXZ[cell];
    shock.position.set(x, TOP + 0.09, z);
    shock.material.color.copy(seatCol[seat]);
    shock.visible = true;
    return tween(0.9, (t) => {
      shock.scale.setScalar(0.4 + t * 5.2);
      shock.material.opacity = (1 - t) * 0.8;
      if (t >= 1) shock.visible = false;
    }, ease.out);
  }

  // ---- camera
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.enablePan = false;
  controls.minDistance = 7;
  controls.maxDistance = 46;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.38;
  controls.rotateSpeed = 0.7;
  controls.target.set(0, 0.1, 0);
  let placedCamera = false;
  const views = { 1: [0.5, 1.12], 2: [2.2, 1.0], 3: [0.1, 0.55] }; // [azimuth, polar]
  function frame(aspect = camera.aspect) {
    const t = Math.tan((camera.fov * Math.PI) / 360);
    return Math.max((extent * 1.13) / (t * aspect), (extent * 0.86) / t);
  }
  function setView3(az, polar, animate = true) {
    const r0 = camera.position.distanceTo(controls.target);
    const a0 = Math.atan2(camera.position.x, camera.position.z);
    const p0 = Math.acos(THREE.MathUtils.clamp((camera.position.y - controls.target.y) / r0, -1, 1));
    const r1 = frame();
    const apply = (a, p, r) => {
      camera.position.set(Math.sin(p) * Math.sin(a) * r, controls.target.y + Math.cos(p) * r, Math.sin(p) * Math.cos(a) * r);
      camera.lookAt(controls.target);
    };
    if (!animate) return apply(az, polar, r1);
    let d = az - a0;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return tween(0.7, (t) => apply(a0 + d * t, p0 + (polar - p0) * t, r0 + (r1 - r0) * t), ease.inOut);
  }

  function resize() {
    const w = canvas.clientWidth || 800;
    const h = canvas.clientHeight || 600;
    if (renderer.xr.isPresenting) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 1 ? 50 : 36;
    camera.updateProjectionMatrix();
    if (placedCamera) setView3(Math.atan2(camera.position.x, camera.position.z), Math.acos(THREE.MathUtils.clamp((camera.position.y - controls.target.y) / camera.position.distanceTo(controls.target), -1, 1)), false);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  const home = (animate = false) => setView3(0.5, camera.aspect < 1 ? 0.78 : 1.08, animate);
  home();
  placedCamera = true;

  // ---- loop
  const loopHooks = new Set();
  let frames = 0;
  renderer.setAnimationLoop((ts, xrFrame) => {
    const dt = Math.min(0.05, lastTime ? (ts - lastTime) / 1000 : 0.016);
    lastTime = ts;
    time += dt;
    tick(dt);
    updateCells(dt);
    beamMat.uniforms.t.value = reduceMotion ? 0 : time;
    seaMat.uniforms.t.value = time;
    if (!reduceMotion) {
      const p = ffGeo.attributes.position;
      for (let i = 0; i < FF; i++) p.setY(i, ffBase[i * 3 + 1] + Math.sin(time * 0.5 + i * 1.7) * 0.25);
      p.needsUpdate = true;
    }
    stars.material.opacity = 0.65 + 0.15 * Math.sin(time * 0.7);
    if (!renderer.xr.isPresenting) controls.update();
    loopHooks.forEach((f) => f(dt, time, xrFrame));
    renderer.render(scene, camera);
    frames++;
  });

  const pv = new THREE.Vector3();
  /** Client-pixel position of a tile top (used by tests and the VR/AR hints). */
  function screenOf(cell) {
    pv.set(cellXZ[cell][0], TOP, cellXZ[cell][1]).applyMatrix4(board.matrixWorld).project(camera);
    const r = canvas.getBoundingClientRect();
    return [r.left + ((pv.x + 1) / 2) * r.width, r.top + ((1 - pv.y) / 2) * r.height];
  }
  function setCompact(on) {
    rock.scale.y = on ? 0.3 : 1;
    rock.position.y = -TILE_H / 2 - 1.5 * rock.scale.y + 0.02;
    tip.visible = !on;
  }

  return {
    setGame, setTheme, setCompact, screenOf, home, renderer, scene, camera, rig, board, backdrop, controls, setView, setSelected, setHover, pulse, pick, pickFromRay, resize, setView3, views,
    sea, stars, fireflies, loopHooks, towers, tiles, beamsDirty: () => beamsDirty, frames: () => frames,
    info: () => renderer.info.render, ready: true, fitCamera: () => setView3(Math.atan2(camera.position.x, camera.position.z), Math.acos(THREE.MathUtils.clamp((camera.position.y - controls.target.y) / camera.position.distanceTo(controls.target), -1, 1)), false),
  };
}

