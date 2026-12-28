// Build: controller. One model (rules.js) drawn in 3D (and AR, VR) and as a plan; saves, scores and a shared room through the bridge.
// eslint-disable-next-line import/no-unresolved -- a virtual module made by shared/build.mjs: every games/*.build.json
import games from "engine:games";
import { parseBuildKit } from "../schema.ts";
import { tone } from "../../shared/audio.js";
import { bridge, me } from "../../shared/bridge.js";
import { $, gameCards, h, makeSheet, num, pasteBox, params, toast } from "../../shared/ui.js";
import { setupXR } from "../../shared/xr.js";
import { createPlan } from "./plan.js";
import { encode, materialize, newModel, snap } from "./rules.js";
import { createScene } from "./scene.js";

const sheet = makeSheet(), br = bridge("build");
let kit, model, scene, plan, xr, view = "3d", tool, target = null, state = "", failed = new Set(), room = null, ops = { adds: {}, dels: [] }, n = 0, profile = { builds: {}, done: {} }, saveT, was = [], last, raf;

const lum = (hex) => { const v = parseInt(hex.slice(1), 16); return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255; };
function theme(t) {
  const r = document.documentElement;
  r.dataset.mode = t.mode;
  r.style.setProperty("--accent", t.accent);
  r.style.setProperty("--on-accent", lum(t.accent) > 0.6 ? "#0b1020" : "#ffffff");
  r.style.setProperty("--sky0", t.sky[0]);
  r.style.setProperty("--sky1", t.sky[1]);
  r.style.setProperty("--bg", t.sky[1]);
}

function load(k, list) {
  flush(); // the last bricks go under the kit they were placed in
  kit = k;
  theme(k.theme);
  model = newModel(k);
  list ??= profile.builds[k.id] || k.build || [];
  model.load(list.filter((b) => b.brick in k.bricks && b.color in k.palette));
  const kinds = Object.keys(k.bricks), colors = Object.keys(k.palette);
  tool = { kind: kinds.find((x) => x === "2x4") || kinds[0], color: colors[1] || colors[0], rot: 0, mode: "add" };
  $("#name").textContent = k.name;
  $("#tagline").textContent = k.tagline || "";
  $("#gt").textContent = k.challenge.title;
  $("#gg").textContent = k.challenge.goal;
  $("#test").hidden = !k.challenge.test;
  document.title = `${k.name} · Build`;
  if (scene) { scene.renderer.setAnimationLoop(null); scene.dispose(); scene.host.replaceChildren(); xr?.dispose(); $("#xr").replaceChildren(); scene = xr = null; }
  plan = createPlan($("#plan"), model);
  was = done(); // [] counted as done, so a challenge the first brick finished was never counted
  target = null;
  cancelAnimationFrame(raf);
  setView(view);
  if (!scene) raf = requestAnimationFrame(frame);
  changed(false);
}

// ---- view
function setView(v) {
  view = v;
  document.querySelectorAll("#views button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
  $("#c3d").hidden = v !== "3d";
  $("#plan").hidden = v !== "plan";
  if (v === "3d" && !scene) {
    scene = createScene($("#c3d"), model);
    scene.sync();
    xr = setupXR({
      renderer: scene.renderer, scene: scene.scene, camera: scene.camera, world: scene.world, size: scene.size, metres: 0.4, vr: "table", gaze: true, slot: $("#xr"), arLabel: "View in your room", onError: toast,
      onTap: (o, d) => { aimWith(scene.pick(o, d)); commit(); },
      onAim: (o, d) => aimWith(scene.pick(o, d)),
      onSqueeze: () => set({ rot: (tool.rot + 90) % 360 }),
      buttons: [["Turn", "turn", () => set({ rot: (tool.rot + 90) % 360 })], ["Brick", "kind", () => cycle("kind", Object.keys(kit.bricks))], ["Colour", "color", () => cycle("color", Object.keys(kit.palette))], ["Remove", "rm", () => set({ mode: tool.mode === "remove" ? "add" : "remove" })], ["Undo", "undo", undo]],
    });
    iphone();
    scene.renderer.setAnimationLoop(frame);
  }
}
const cycle = (key, list) => set({ [key]: list[(list.indexOf(tool[key]) + 1) % list.length], mode: "add" });
function iphone() { // Safari has no WebXR: AR Quick Look takes a USDZ
  if (!document.createElement("a").relList?.supports?.("ar")) return;
  const b = h("button", { class: "btn xr", "data-xr": "quicklook" }, "View in your room");
  b.onclick = async () => {
    b.textContent = "Preparing…";
    const a = h("a", { rel: "ar", href: await scene.usdz(), download: "build.usdz" }, h("img"));
    document.body.append(a);
    a.click();
    b.textContent = "View in your room";
  };
  $("#xr").append(b);
}

function frame(t, xrFrame) {
  const dt = Math.min(0.05, (t - (last ?? t)) / 1000);
  last = t;
  if (view === "3d" && scene) { scene.update(dt); xr?.update(xrFrame); scene.render(); }
  else if (view === "plan") plan.draw(target, tool, failed);
  if (!scene) raf = requestAnimationFrame(frame);
}

// ---- the tool, the target and the build
function set(t) {
  tool = { ...tool, ...t };
  target = null;
  scene?.showGhost(null, tool);
  render();
}
function aimWith(hit) {
  if (tool.mode === "remove") target = hit?.id ? { remove: hit.id } : null;
  else if (hit) { const p = hit.point.clone().addScaledVector(hit.normal, 0.3); target = snap(model, tool, p.x, p.z); }
  else target = null;
  scene?.showGhost(target, tool);
}
function commit() {
  if (!target) return;
  if (target.remove) {
    const b = model.take(target.remove);
    scene?.remove(target.remove);
    if (room && b) ops.dels.push(String(b.id));
    tone(180, { type: "triangle" });
  } else {
    const gid = room ? `${me.id}:${++n}` : undefined, id = model.place(tool.kind, target.x, target.z, tool.rot, tool.color, gid);
    if (id === null) return;
    scene?.add(id, true);
    if (room) ops.adds[n] = encode(kit, model.bricks.get(id), Date.now());
    tone(520 - target.level * 6, { type: "triangle", len: 0.1 });
  }
  target = null;
  scene?.showGhost(null, tool);
  changed();
}
function undo() {
  const r = model.undo();
  if (!r) return;
  if (r.removed !== undefined) { scene?.remove(r.removed); if (room) delete ops.adds[String(r.removed).split(":")[1]]; }
  else if (room) { model.take(r.added, true); scene?.remove(r.added); return toast("A removal can't be undone in a shared room"); }
  else scene?.add(r.added);
  changed();
}
const done = () => model.checks().map((c) => c.done);
// A save still waiting is written before the model is emptied or swapped.
const flush = () => { if (saveT) (clearTimeout(saveT), (saveT = null), (profile.builds[kit.id] = model.list()), br.save(profile)); };
function changed(save = true) {
  failed = new Set();
  render();
  if (!save) return;
  clearTimeout(saveT);
  saveT = room ? null : setTimeout(flush, 700);
  if (room) br.put({ name: me.name, ...(room.host ? { host: true, kit: kit.id } : {}), ...ops });
  const now = done();
  if (now.length && now.every(Boolean) && !was.every(Boolean)) complete();
  was = now;
}
function complete() {
  toast("Challenge complete!");
  tone(660, { to: 1320, len: 0.4 });
  profile.done[kit.id] = true;
  br.save(profile);
  br.score(model.score());
}

// ---- screen
function render() {
  const k = kit, t = tool, cs = model.checks();
  const colors = $("#colors"), kinds = $("#kinds");
  colors.replaceChildren(...Object.entries(k.palette).map(([name, hex]) => h("button", { class: `sw${t.color === name && t.mode === "add" ? " on" : ""}`, style: `background:${hex}`, title: name, "aria-label": name, "data-color": name, onclick: () => set({ color: name, mode: "add" }) })));
  kinds.replaceChildren(...Object.keys(k.bricks).map((kind) => h("button", { class: `bk${t.kind === kind && t.mode === "add" ? " on" : ""}`, "data-kind": kind, onclick: () => set({ kind, mode: "add" }) }, kind.replace(/(plate|tile)/, "$1 "))));
  $("#rm").classList.toggle("on", t.mode === "remove");
  $("#count").textContent = `${model.bricks.size} bricks`;
  $("#checks").replaceChildren(...cs.map((c) => h("li", { class: c.done ? "done" : "" }, h("i", {}, c.done ? "✓" : ""), `${c.label}${c.need > 1 ? ` (${Math.min(c.have, c.need)}/${c.need})` : ""}`)));
  $("#gt").textContent = cs.length ? `${k.challenge.title} · ${cs.filter((c) => c.done).length}/${cs.length}` : k.challenge.title;
  $("#goal").hidden = !cs.length && !k.challenge.goal;
}
$("#rot").onclick = () => set({ rot: (tool.rot + 90) % 360 });
$("#rm").onclick = () => set({ mode: tool.mode === "remove" ? "add" : "remove" });
$("#undo").onclick = undo;
$("#b-menu").onclick = () => menu();
document.querySelectorAll("#views button").forEach((b) => (b.onclick = () => setView(b.dataset.v)));
$("#test").onclick = () => {
  const r = model.testLoad(), links = model.checks().filter((_, i) => kit.challenge.checks[i].kind === "link").every((c) => c.done);
  failed = new Set(r.failed);
  scene?.sag(r.failed);
  tone(r.ok ? 660 : 120, { to: r.ok ? 990 : 60, len: 0.3 });
  toast(!links ? "Nothing crosses yet: join the two banks first" : r.ok ? "It holds! Every brick carries its load." : `${r.failed.length} brick${r.failed.length > 1 ? "s" : ""} give way: a brick may hang ${r.allowed} stud${r.allowed > 1 ? "s" : ""} past its support under this load`);
  if (r.ok && links && !profile.done[kit.id + ":load"]) { profile.done[kit.id + ":load"] = true; br.save(profile); br.score(model.score() + 200); }
};
addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, textarea") || !sheet.el.hidden) return;
  if (e.key === "r") set({ rot: (tool.rot + 90) % 360 });
  if ((e.metaKey || e.ctrlKey) && e.key === "z") undo();
  if (e.key === "x") $("#rm").click();
});
{ // a click (not a drag) places; touch and mouse, 3D or plan
  const el = $("#stage");
  let down = null;
  const aim = (e) => (view === "plan" ? aimPlan(e) : aimWith(scene?.fromScreen(e)));
  const aimPlan = (e) => {
    const [px, pz] = plan.at(e);
    if (tool.mode === "remove") { const b = model.atCell(Math.floor(px), Math.floor(pz)); target = b ? { remove: b.id } : null; }
    else target = snap(model, tool, px, pz);
  };
  el.addEventListener("pointermove", (e) => !e.target.closest?.("button") && aim(e));
  el.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
  el.addEventListener("pointerup", (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved < 6) (aim(e), commit());
  });
}

// ---- menu and the shared room
function menu() {
  sheet.show(
    h("h1", {}, kit.name), h("p", { class: "sub" }, kit.tagline || ""),
    h("ul", {}, kit.text.rules.map((r) => h("li", {}, r))),
    h("div", { class: "row", style: "justify-content:center;flex-wrap:wrap" },
      h("button", { class: "btn primary", "data-a": "play", onclick: () => sheet.hide() }, profile.builds[kit.id]?.length ? "Keep building" : "Start building"),
      h("button", { class: "btn", "data-a": "reset", onclick: () => (leave(), flush(), (profile.builds[kit.id] = null), br.save(profile), load(kit, kit.build || []), sheet.hide()) }, "Start over"),
      h("button", { class: "btn", "data-a": "host", onclick: host }, "Build together")),
    h("div", { class: "row", style: "justify-content:center" }, h("input", { id: "invite", placeholder: "Paste an invite", "aria-label": "Invite", style: "min-height:44px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--fg);padding:0 12px" }), h("button", { class: "btn", "data-a": "join", onclick: () => join($("#invite").value.trim()) }, "Join")),
    h("h3", { class: "muted", style: "margin-top:14px" }, "Kits"),
    gameCards(games, kit.id, (g) => (leave(), load(g), menu())),
    pasteBox(parseBuildKit, (g) => (leave(), load(g), menu())),
  );
}
function leave() { if (room) (br.leave(), (room = null), (ops = { adds: {}, dels: [] }), $("#room")?.remove()); }
function chip() { $("#room")?.remove(); room && document.querySelector(".tools").prepend(h("span", { class: "chip room", id: "room" }, `Room · ${room.people}`)); }
function onRoom(s) {
  if (!room) return;
  const others = Object.entries(s).filter(([id, v]) => id !== me.id && v && typeof v === "object");
  room.people = others.length + 1;
  const hostPart = others.find(([, v]) => v.host);
  if (!room.host && hostPart && hostPart[1].kit !== kit.id) { const g = games.find((x) => x.id === hostPart[1].kit); if (g) { const keep = room; load(g, []); room = keep; } else return toast("That kit isn't installed here"); }
  const { model: merged, bumped } = materialize(kit, { ...s, [me.id]: ops });
  const sig = JSON.stringify([...merged.bricks]);
  if (sig !== state) {
    state = sig;
    model.replace(merged);
    scene?.sync();
    render();
    bumped && toast(`${bumped} brick${bumped > 1 ? "s were" : " was"} placed on the same spot: stacked, nothing lost`);
  }
  chip();
}
async function host() {
  try {
    leave();
    const invite = await br.host(onRoom); // the model is emptied only once there is a room to fill it
    flush();
    room = { host: true, people: 1 };
    model.clearAll();
    br.put({ name: me.name, host: true, kit: kit.id, ...ops });
    sheet.show(h("h2", {}, "Build together"), h("p", { class: "sub" }, "Send this invite to friends. Everyone adds and removes bricks on the same build, and nothing is lost."), h("textarea", { readonly: true, "aria-label": "Invite", "data-k": "invite" }), h("div", { class: "row" }, h("button", { class: "btn", onclick: () => navigator.clipboard?.writeText(invite).then(() => toast("Copied"), () => {}) }, "Copy"), h("button", { class: "btn primary", "data-a": "go", onclick: () => sheet.hide() }, "Start building")));
    $("[data-k=invite]").value = invite;
    onRoom({ [me.id]: ops });
  } catch (e) { room = null; load(kit); toast(String(e.message || e).split("\n")[0]); } // back to the player's own build
}
async function join(invite) {
  if (!invite) return toast("Paste an invite first");
  try {
    leave();
    flush();
    room = { host: false, people: 1 };
    await br.join(invite, onRoom);
    br.put({ name: me.name, ...ops });
    sheet.hide();
    onRoom({ [me.id]: ops });
  } catch (e) { room = null; load(kit); toast(String(e.message || e).split("\n")[0]); } // back to the player's own build
}

// ---- start
(async () => {
  profile = { ...profile, ...(await br.load()) };
  const k = games.find((x) => x.id === params.get("game")) || games[0];
  view = params.get("view") === "plan" ? "plan" : "3d";
  load(k);
  params.get("play") ? sheet.hide() : menu();
  window.__eng = { model: () => model, kit: () => kit, scene: () => scene, xr: () => xr, tool: () => tool, set, setView, view: () => view, commit, aimWith, target: () => target, room: () => room, ops: () => ops, host, join, load, menu, undo, num, testLoad: () => $("#test").click() };
})();
