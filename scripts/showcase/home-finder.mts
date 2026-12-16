// SC3: the Home object finder showcase app (apps/home-finder.utopia.json). Pure JSON app, no core change: one `script` op (sandboxed JS, ADR 0071) turns the pin list into AR nodes,
// floor-map nodes and a scene document (packages/scene shapes, `persist` keeps the pins), and tags, voice, geolock are existing native ops.  Run: npx tsx scripts/showcase/home-finder.mts
import { CAT, F, P, btn, card, col, field, flat, fmt, fs, list, row, surface, text, type J } from "./kit.mts";
import { writeFileSync } from "node:fs";
import { schemaUrl } from "../../src/brand";

const ROOMS: Record<string, [number, number]> = { Kitchen: [-2.5, -1.5], Hall: [0, 2.2], Study: [2.8, -2], Bedroom: [3, 1.5], Garage: [-3.3, 2.3] };
const THINGS = [
  { id: "k1", name: "Keys", room: "Kitchen", x: -2.4, y: 0.9, z: -1.6, tag: "qr", seen: "2026-12-14", note: "Hook by the fruit bowl" },
  { id: "p1", name: "Passport", room: "Study", x: 2.8, y: 1.1, z: -2.2, tag: "", seen: "2026-12-10", note: "Top drawer, blue folder" },
  { id: "w1", name: "Wallet", room: "Hall", x: 0.6, y: 0.8, z: 2.4, tag: "nfc", seen: "2026-12-15", note: "Console table" },
  { id: "h1", name: "Headphones", room: "Bedroom", x: 3.1, y: 0.5, z: 1.6, tag: "", seen: "2026-12-12", note: "Bedside shelf" },
  { id: "b1", name: "Spare bulbs", room: "Garage", x: -3.4, y: 1.4, z: 2.5, tag: "", seen: "2026-11-30", note: "Green box, shelf 2" },
  { id: "c1", name: "Laptop charger", room: "Study", x: 2.2, y: 0.75, z: -1.2, tag: "", seen: "2026-12-13", note: "Under the desk" },
];
const HOME = { lat: 51.5007, lng: -0.1246 };

/** The one script: pins -> AR nodes, floor-map nodes, scene document, the way to the picked item, and whether the phone is at home. ES5, no network, sees only `args`. */
const BUILD = `var T = args.things || [], Y = args.you || { x: 0, z: 0 }, S = args.sel || '', G = args.geo || {}, tap = { event: { name: 'pick' } }, s = null, ents = [];
var ar = [], map = [{ id: 'floor', kind: 'plane', size: [9, 7], rotation: [-90, 0, 0], position: [0, 0, 0], material: { color: '#1c1c1e' } }, { id: 'you', kind: 'cylinder', size: [0.3, 0.04], position: [Y.x, 0.06, Y.z], material: { color: '#0a84ff' } }];
function r1(n) { return Math.round(n * 10) / 10; }
var RM = { Kitchen: [-4.5, -3.4, -0.4, -0.2], Study: [0.4, -3.4, 4.5, -0.2], Garage: [-4.5, 0.2, -1.2, 3.4], Hall: [-0.8, 0.2, 0.8, 3.4], Bedroom: [1.2, 0.2, 4.5, 3.4] };
for (var rn in RM) {
  var q = RM[rn], w = q[2] - q[0], dd = q[3] - q[1], cx = (q[0] + q[2]) / 2, cz = (q[1] + q[3]) / 2, wall = { color: '#8e8e93' };
  map.push({ id: 'rm-' + rn, kind: 'plane', size: [w, dd], rotation: [-90, 0, 0], position: [cx, 0.01, cz], material: { color: '#2c2c2e' } });
  map.push({ id: 'rn-' + rn, kind: 'box', size: [w, 0.1, 0.06], position: [cx, 0.05, q[1]], material: wall }, { id: 'rs-' + rn, kind: 'box', size: [w, 0.1, 0.06], position: [cx, 0.05, q[3]], material: wall },
    { id: 'rw-' + rn, kind: 'box', size: [0.06, 0.1, dd], position: [q[0], 0.05, cz], material: wall }, { id: 're-' + rn, kind: 'box', size: [0.06, 0.1, dd], position: [q[2], 0.05, cz], material: wall },
    { id: 'rt-' + rn, kind: 'text', text: rn, size: [w, 0.4, 0.01], position: [cx, 0.03, q[1] + 0.35], rotation: [-90, 0, 0], material: { color: '#aeaeb2' } });
}
for (var i = 0; i < T.length; i++) {
  var t = T[i], on = t.id === S, c = on ? '#ffd400' : '#ff3b30'; if (on) s = t;
  ar.push({ id: t.id, kind: 'sphere', size: 0.12, position: [t.x, t.y, t.z], material: { color: c }, onTap: tap });
  ar.push({ id: t.id + '-l', kind: 'text', text: t.name, size: [0.4, 0.08, 0.01], position: [t.x, t.y + 0.2, t.z] });
  map.push({ id: t.id, kind: 'cylinder', size: [0.4, 0.05], position: [t.x, 0.05, t.z], material: { color: c }, onTap: tap });
  map.push({ id: t.id + '-l', kind: 'text', text: t.name, size: [0.5, 0.3, 0.01], position: [t.x, 0.1, t.z - 0.45], rotation: [-90, 0, 0] });
  ents.push({ id: t.id, kind: 'shape', shape: 'sphere', parent: 'home', transform: { position: [t.x, t.y, t.z], scale: 0.06 }, components: { pin: { label: t.name, of: t.id }, place: { label: t.name } } });
}
var dir = { text: 'Pick an item to find it.', note: '', dist: 0 };
if (s) {
  var dx = s.x - Y.x, dz = s.z - Y.z; dir = { dist: r1(Math.sqrt(dx * dx + dz * dz)), note: '' };
  dir.text = s.name + ': ' + s.room + ', ' + dir.dist + ' m away (' + r1(Math.abs(dx)) + ' m ' + (dx < 0 ? 'left' : 'right') + ', ' + r1(Math.abs(dz)) + ' m ' + (dz < 0 ? 'ahead' : 'behind') + ').'; dir.note = s.note || '';
  ar.push({ id: 'find-arrow', kind: 'text', text: '\\u25BC', size: [0.4, 0.3, 0.05], position: [s.x, s.y + 0.55, s.z], material: { color: '#ffd400' } });
  ar.push({ id: 'find-beam', kind: 'cylinder', size: [0.03, 1], position: [s.x, s.y + 1.1, s.z], material: { color: '#ffd400', opacity: 0.5 } });
}
var h = G.home || { lat: 0, lng: 0 }, p = G.here || h, mlng = 111320 * Math.cos(h.lat * Math.PI / 180);
var d = Math.sqrt(Math.pow((p.lat - h.lat) * 111320, 2) + Math.pow((p.lng - h.lng) * mlng, 2));
return { ar: ar, map: map, dir: dir, geo: { inside: !G.on || d <= (G.radius || 150), meters: Math.round(d) },
  scene: { version: 1, mode: 'ar', persist: { key: 'home-finder.pins', scope: 'device' }, anchors: [{ id: 'home', kind: 'world' }], entities: ents } };`;

/** The one finder: which item a spoken sentence, a scanned code, an NFC tag or text read from a photo means. Returns an id or ''. */
const LOCATE = `var raw = String(args.said || ''), s = raw.toLowerCase(), T = args.things || [], best = '', score = 0;
if (raw.indexOf('utopia-find:') === 0) { for (var j = 0; j < T.length; j++) if (T[j].id === raw.slice(12)) return T[j].id; }
for (var i = 0; i < T.length; i++) {
  var w = String(T[i].name).toLowerCase().split(/\\W+/), n = 0;
  for (var k = 0; k < w.length; k++) if (w[k].length > 2 && s.indexOf(w[k]) >= 0) n++;
  if (n > score) { score = n; best = T[i].id; }
}
return best;`;

const run = (body: string, args: J) => new Function("args", body)(args);
const buildArgs = (o: J = {}) => ({ things: THINGS, you: { x: 0, z: 2.6 }, sel: "", geo: { on: true, home: HOME, here: HOME, radius: 150 }, ...o });

const rebuild = [{ op: "script", body: BUILD, args: { things: P("/things"), you: P("/you"), sel: P("/sel"), geo: P("/geo") }, into: "/g" }];
const R = [{ op: "call", action: "rebuild", args: {} }];
const ctxOf = (name: string) => ({ room: name, x: ROOMS[name][0], z: ROOMS[name][1] });
const roomBtns = (p: string, event: string) => flat(Object.keys(ROOMS).flatMap((r) => btn(`${p}_${r}`, r, event, {}, ctxOf(r))), row(p, Object.keys(ROOMS).map((r) => `${p}_${r}`)));
const ev = (k: string) => P(`/$event/${k}`);
const HIT = [
  { op: "script", body: LOCATE, args: { said: P("/ui/said"), things: P("/things") }, into: "/ui/hit" },
  { op: "if", when: F("isEmpty", { value: P("/ui/hit") }), then: [{ op: "native", name: "speak", args: "I can't find that." }, { op: "toast", message: "Nothing matches that" }], else: [
    { op: "add", path: "/sel", value: P("/ui/hit") }, ...R, { op: "native", name: "speak", args: P("/g/dir/text") }, { op: "go", screen: "find" }] },
];
const MOVED = [ // the tag followed the object: its pin moves to where the person is now
  { op: "script", body: LOCATE, args: { said: P("/ui/said"), things: P("/things") }, into: "/ui/hit" },
  { op: "if", when: F("isEmpty", { value: P("/ui/hit") }), then: [{ op: "toast", message: "No pinned item has that tag" }], else: [
    { op: "merge", path: "/things", id: P("/ui/hit"), with: { x: P("/you/x"), z: P("/you/z"), room: P("/you/room"), seen: F("today") } },
    { op: "add", path: "/sel", value: P("/ui/hit") }, ...R, { op: "native", name: "haptic" }, { op: "toast", message: "Tag seen: the pin follows it to where you are" }, { op: "go", screen: "find" }] },
];

const actions: Record<string, J[]> = {
  rebuild,
  pick: [{ op: "add", path: "/sel", value: ev("id") }, ...R, { op: "go", screen: "find" }],
  here: [{ op: "merge", path: "/you", with: { room: ev("room"), x: ev("x"), z: ev("z") } }, ...R],
  new: [{ op: "add", path: "/draft", value: { id: F("uid"), name: "", room: ["Kitchen"], x: -2.5, y: 0.9, z: -1.5, note: "" } }, { op: "add", path: "/ui/editing", value: "" }, { op: "go", screen: "pin" }],
  edit: [{ op: "add", path: "/ui/editing", value: P("/sel") }, { op: "add", path: "/draft", value: { id: P("/view/sel/id"), name: P("/view/sel/name"), room: [P("/view/sel/room")], x: P("/view/sel/x"), y: P("/view/sel/y"), z: P("/view/sel/z"), note: P("/view/sel/note") } }, { op: "go", screen: "pin" }],
  set_room: [{ op: "merge", path: "/draft", with: { room: [ev("room")], x: ev("x"), z: ev("z") } }],
  save: [{ op: "if", when: F("isEmpty", { value: P("/draft/name") }), then: [{ op: "toast", message: "Name the item first" }], else: [
    { op: "remove-item", path: "/things", id: P("/draft/id") },
    { op: "append", path: "/things", item: { id: P("/draft/id"), name: P("/draft/name"), room: F("first", { value: P("/draft/room") }), x: P("/draft/x"), y: P("/draft/y"), z: P("/draft/z"), tag: "", seen: F("today"), note: P("/draft/note") } },
    { op: "add", path: "/sel", value: P("/draft/id") }, { op: "reset", path: "/draft" }, ...R, { op: "native", name: "haptic" }, { op: "back", value: true }, { op: "toast", message: "Pinned: it stays where you left it" }] }],
  remove: [{ op: "remove-item", path: "/things", id: P("/sel") }, { op: "add", path: "/sel", value: "" }, ...R, { op: "back", value: true }, { op: "toast", message: "Pin removed" }],
  voice: [{ op: "native", name: "dictate", into: "/ui/said" }, ...HIT],
  say: [{ op: "native", name: "speak", args: P("/g/dir/text") }],
  scan: [{ op: "native", name: "scan", into: "/ui/said" }, ...MOVED],
  nfc: [{ op: "native", name: "nfc", into: "/ui/nfc" }, { op: "add", path: "/ui/said", value: P("/ui/nfc/text") }, ...MOVED],
  nfc_write: [{ op: "native", name: "nfc", args: { write: fs("utopia-find:${/sel}") } }, { op: "merge", path: "/things", id: P("/sel"), with: { tag: "nfc" } }, { op: "toast", message: "Hold a blank NFC sticker to the phone to write it" }],
  tag_qr: [{ op: "merge", path: "/things", id: P("/sel"), with: { tag: "qr" } }, { op: "toast", message: "Print the code and stick it on the item" }],
  photo: [{ op: "native", name: "pickImage", args: { camera: true }, into: "/ui/img" },
    { op: "if", when: F("isEmpty", { value: P("/ui/img") }), then: [{ op: "toast", message: "No photo taken" }], else: [{ op: "native", name: "ocr", args: { uri: P("/ui/img") }, into: "/ui/said" }, ...MOVED] }],
  ar_check: [{ op: "native", name: "arStart", args: { models: [] } }, { op: "toast", message: "AR is ready here" }],
  open_ar: [{ op: "go", screen: "ar" }],
  geo_here: [{ op: "native", name: "location", into: "/geo/here" }, { op: "native", name: "heading", into: "/you/facing" }, ...R],
  geo_home: [{ op: "native", name: "location", into: "/geo/home" }, { op: "add", path: "/geo/here", value: P("/geo/home") }, ...R, { op: "toast", message: "Home is here" }],
};

const DEVICES = "Phones (iPhone, iPad, Android app): AR pins and arrow, tags (QR, NFC, photo text), voice, the home check by location. Android Chrome and Quest: WebXR AR. Safari on iPhone: AR Quick Look shows models only, no pins or taps. Mac, Windows, web: floor map and list only, no AR, no NFC; scan and voice need a camera and mic; the home check needs the browser's location. Watch, TV, car: list only.";
const thing = (p: string) => flat(
  row(p, [`${p}_b`]), [{ id: `${p}_b`, component: "Button", child: `${p}_c`, variant: "borderless", action: { event: { name: "pick", context: { id: P("id") } } } }],
  col(`${p}_c`, [`${p}_n`, `${p}_m`], { weight: 1 }), text(`${p}_n`, P("name")), text(`${p}_m`, fs("${room} · seen ${seen}"), { variant: "caption" }));
const scene3d = (id: string, nodes: string, o: J = {}) => [{ id, component: "Scene3D", height: 300, nodes: P(nodes), ...o }];

const home = surface("home", ["head", "away", "tabs"],
  row("head", ["title", "b_voice"]), text("title", "# Find my things", { weight: 1 }), btn("b_voice", "Say it", "voice", { variant: "primary" }),
  text("away", "You are away from home: items are hidden until you are back (Home tab).", { variant: "caption", visible: P("/view/away") }),
  [{ id: "tabs", component: "Tabs", tabs: [{ title: "Find", child: "t_find" }, { title: "Map", child: "t_map" }, { title: "Tags", child: "t_tags" }, { title: "Home", child: "t_home" }] }],
  // Find
  col("t_find", ["q", "f_r", "fl"]), field("q", "Search or say: where are my keys", "/ui/q"), row("f_r", ["f_new", "f_ar"]),
  btn("f_new", "Pin an item", "new", { weight: 1 }), btn("f_ar", "AR view", "open_ar", { weight: 1 }),
  list("fl", "/view/shown", "fl_r", { weight: 1 }), thing("fl_r"),
  // Map
  col("t_map", ["mh", "map", "mdir", "mnote", "mface", "mhere", "mh_r"]), text("mh", "Floor map: tap a dot to find it. Blue is you.", { variant: "caption" }),
  scene3d("map", "/g/map", { width: 340, height: 360, camera: { kind: "orbit", position: [0, 11, 2.2], target: [0, 0, 0], fov: 50 }, environment: "studio" }),
  text("mdir", P("/g/dir/text")), text("mnote", P("/g/dir/note"), { variant: "caption" }), text("mface", fs("You face ${/you/facing}°"), { variant: "caption" }), text("mhere", "I am in", { variant: "caption" }), roomBtns("mh_r", "here"),
  // Tags
  col("t_tags", ["tg_h", "tg_s", "tg_qr", "tg_b1", "tg_b2", "tg_b3", "tg_b4", "tg_b5"]),
  text("tg_h", "A tag on an item follows it: scan it where you leave it and its pin moves to where you are.", { variant: "caption" }),
  text("tg_s", fs("Selected: ${/view/sel/name}"), { weight: 1 }),
  [{ id: "tg_qr", component: "QR", value: fs("utopia-find:${/sel}"), visible: F("not", { value: F("isEmpty", { value: P("/sel") }) }) }],
  btn("tg_b1", "Scan a QR tag", "scan", { variant: "primary" }), btn("tg_b2", "Read an NFC tag", "nfc"), btn("tg_b3", "Read a label from a photo (on device)", "photo"),
  btn("tg_b4", "Make a QR tag for the selected item", "tag_qr"), btn("tg_b5", "Write an NFC tag for it", "nfc_write"),
  // Home
  col("t_home", ["gh", "gc", "gs", "gr", "gb1", "gb2", "dev_h", "dev"]), text("gh", "Only at home", { weight: 1 }),
  [{ id: "gc", component: "CheckBox", label: "Show items only when I am home", value: P("/geo/on") }],
  text("gs", fs("${/g/geo/meters} m from home, limit ${/geo/radius} m"), { variant: "caption" }),
  text("gr", "Items hide when this phone is farther from home than the limit. The check runs when you tap Apply.", { variant: "caption" }),
  btn("gb1", "Home is here", "geo_home"), btn("gb2", "Apply: check where I am now", "geo_here"),
  text("dev_h", "What each device can't do", { weight: 1 }), text("dev", DEVICES, { variant: "caption" }),
);
const screenOf = (id: string, title: string, kids: string[], ...parts: (J[] | J)[]) =>
  surface(id, ["head", ...kids], row("head", ["b_back", "ttl"]), btn("b_back", "Back", "back", { variant: "borderless" }), text("ttl", `# ${title}`, { weight: 1 }), ...parts);
const SUPPORT = "AR here: iPhone, iPad, Android app and Android Chrome. Safari on iPhone: Quick Look, no pins. This device shows the 3D view if AR is missing.";
const findScreen = screenOf("find", "Find", ["fn", "fd", "fb_r", "fb_r2"],
  text("fn", fs("# ${/view/sel/name}")), text("fd", fs("${/g/dir/text} ${/g/dir/note}")),
  row("fb_r", ["fa", "fs"]), btn("fa", "Show the arrow in AR", "open_ar", { variant: "primary", weight: 1 }), btn("fs", "Say it", "say", { weight: 1 }),
  row("fb_r2", ["fe", "fm"]), btn("fe", "Move or edit pin", "edit", { weight: 1 }), btn("fm", "Remove pin", "remove", { weight: 1 }));
const arScreen = screenOf("ar", "AR view", ["ah", "ar", "ad", "ab"],
  text("ah", SUPPORT, { variant: "caption" }),
  [{ id: "ar", component: "ARScene", height: 380, planes: "horizontal", camera: { kind: "orbit", position: [0, 3.5, 7], target: [0, 0.8, 0] }, nodes: P("/g/ar"), scene: P("/g/scene") }],
  text("ad", fs("${/g/dir/text} ${/g/dir/note}")), btn("ab", "Check AR on this device", "ar_check"));
const pinScreen = screenOf("pin", "Pin an item", ["pn", "pr", "prb", "px", "py", "pz", "pnote", "ps"],
  field("pn", "What is it", "/draft/name"), text("pr", "Room", { variant: "caption" }), roomBtns("prb", "set_room"),
  [{ id: "px", component: "Slider", label: "Left to right (m)", min: -4, max: 4, steps: 80, value: P("/draft/x") }, { id: "py", component: "Slider", label: "Height (m)", min: 0, max: 2, steps: 20, value: P("/draft/y") }, { id: "pz", component: "Slider", label: "Front to back (m)", min: -4, max: 4, steps: 80, value: P("/draft/z") }],
  field("pnote", "Where exactly", "/draft/note"), btn("ps", "Save the pin", "save", { variant: "primary" }));

const things = { type: "array", items: { type: "object", properties: { name: { type: "string" }, room: { type: "string", "x-utopia-choice": true }, x: { type: "number" }, y: { type: "number" }, z: { type: "number" }, tag: { type: "string", "x-utopia-choice": true }, seen: { type: "string", format: "date" }, note: { type: "string", "x-utopia-multiline": true } } } };
const g0 = run(BUILD, buildArgs());
const geo = { on: true, home: HOME, here: HOME, radius: 150 };
home.createSurface.dataModel = { things: THINGS, sel: "", you: { room: "Hall", x: 0, z: 2.6, facing: 0 }, geo, g: g0, draft: {}, ui: { q: "", said: "", hit: "", img: "", nfc: {}, editing: "" } };
const q = P("/ui/q");

export const app: J = {
  $schema: schemaUrl(), spec: "2", name: "Home finder",
  description: "Pin where things are in your home, then find them with an AR arrow, a 3D floor map, a tag that follows the item, or your voice. Shows only when you are home.",
  messages: [home, findScreen, arScreen, pinScreen],
  utopia: {
    id: "home-finder", icon: "map-marker-radius-outline", color: "#0a84ff", category: "Home",
    permissions: { grants: ["ar", "camera", "geolocation", "microphone", "nfc"] },
    data: {
      shares: ["things"],
      computed: {
        "/view/shown": F("if", { condition: P("/g/geo/inside"), then: F("filter", { list: P("/things"), search: q }), else: [] }),
        "/view/away": F("not", { value: P("/g/geo/inside") }),
        "/view/sel": F("find", { list: P("/things"), id: P("/sel") }),
      },
      schema: { type: "object", properties: { things } },
    },
    actions,
  },
};


// ---- family members (simple, glance, ai, shared): the same lists and script, their own small screens ------------------------------------------------------------------
const pick = (...ks: string[]) => Object.fromEntries(ks.map((k) => [k, actions[k]]));
const BASE = ["rebuild", "pick", "voice", "say", "new", "edit", "set_room", "save", "remove"];
const plainFind = (extra: string[] = []) => screenOf("find", "Find", ["fn", "fd", "fb_r", ...extra],
  text("fn", fs("# ${/view/sel/name}")), text("fd", fs("${/g/dir/text} ${/g/dir/note}")),
  row("fb_r", ["fs", "fe", "fm"]), btn("fs", "Say it", "say", { weight: 1 }), btn("fe", "Edit pin", "edit", { weight: 1 }), btn("fm", "Remove", "remove", { weight: 1 }));
function member(id: string, name: string, description: string, icon: string, surfaces: J[], acts: Record<string, J[]>, grants: string[], more: J = {}, seedMore: J = {}): J {
  const [first, ...rest] = structuredClone(surfaces);
  first.createSurface.dataModel = { ...home.createSurface.dataModel, ...seedMore };
  const base = structuredClone(app.utopia);
  return { $schema: schemaUrl(), spec: "2", name, description, messages: [first, ...rest],
    utopia: { id, icon, color: base.color, category: "Home", permissions: { grants }, data: { ...base.data, computed: { ...base.data.computed, ...(more.computed ?? {}) } }, actions: acts } };
}
const pinRow = (p: string) => thing(p);
export const family = (): Record<string, J> => ({
  "home-finder-simple": member("home-finder-simple", "Home finder Simple", "Say or type what you are looking for, and see which room it is in.", "magnify",
    [surface("home", ["head", "away", "q", "fb", "fl"], row("head", ["title", "b_voice"]), text("title", "# Find my things", { weight: 1 }), btn("b_voice", "Say it", "voice", { variant: "primary" }),
      text("away", "You are away from home: items are hidden.", { variant: "caption", visible: P("/view/away") }), field("q", "Search", "/ui/q"), btn("fb", "Pin an item", "new", { variant: "primary" }),
      list("fl", "/view/shown", "fl_r", { weight: 1 }), pinRow("fl_r")), plainFind(), pinScreen],
    pick(...BASE), ["microphone"]),
  "home-finder-glance": member("home-finder-glance", "Home finder Glance", "One button: say what you lost, and the last four things you looked for.", "watch-variant",
    [surface("home", ["v", "fl"], btn("v", "Where is it?", "voice", { variant: "primary" }), list("fl", "/view/top", "fl_r", { weight: 1 }), pinRow("fl_r")), plainFind(), pinScreen],
    pick("rebuild", "pick", "voice", "say", "edit", "remove", "set_room", "save"), ["microphone"], { computed: { "/view/top": F("take", { list: P("/view/shown"), n: 4 }) } }),
  "home-finder-ai": member("home-finder-ai", "Home finder AI", "Ask in your own words, where are my keys; the AI helps when the name does not match.", "creation",
    [surface("home", ["q", "go", "hint"], field("q", "Ask: where are my keys?", "/ui/said"), btn("go", "Find it", "ask_find", { variant: "primary" }),
      text("hint", "Pins stay on this device; only the item names are sent to the AI, and only when the words do not match.", { variant: "caption" })), plainFind(), pinScreen],
    { ...pick("rebuild", "pick", "say", "edit", "remove", "set_room", "save"), ask_find: [
      { op: "script", body: LOCATE, args: { said: P("/ui/said"), things: P("/things") }, into: "/ui/hit" },
      { op: "if", when: F("isEmpty", { value: P("/ui/hit") }), then: [
        { op: "ask", prompt: fs("Items: ${/view/names}. The person asks: ${/ui/said}. Reply with only the exact item name, or none."), into: "/ui/ai" },
        { op: "script", body: LOCATE, args: { said: P("/ui/ai"), things: P("/things") }, into: "/ui/hit" }] },
      { op: "if", when: F("isEmpty", { value: P("/ui/hit") }), then: [{ op: "toast", message: "Nothing matches that" }], else: [{ op: "add", path: "/sel", value: P("/ui/hit") }, ...R, { op: "go", screen: "find" }] }] },
    ["ai"], { computed: { "/view/names": F("join", { list: F("pluck", { list: P("/things"), field: "name" }), sep: ", " }) } }),
  "home-finder-shared": member("home-finder-shared", "Home finder Together", "One list of where things are, shared with the household: anyone can pin or move an item.", "account-group-outline",
    [surface("home", ["head", "inv", "q", "fb", "fl"], row("head", ["title", "b_voice"]), text("title", "# Our things", { weight: 1 }), btn("b_voice", "Say it", "voice"),
      btn("inv", "Invite the household", "invite", { variant: "primary" }), field("q", "Search", "/ui/q"), btn("fb", "Pin an item", "new"), list("fl", "/view/shown", "fl_r", { weight: 1 }), pinRow("fl_r")), plainFind(), pinScreen],
    { ...pick(...BASE), invite: [{ op: "native", name: "invite" }] }, ["microphone"]),
});

if (process.argv[1]?.endsWith("home-finder.mts")) {
  writeFileSync("apps/home-finder.utopia.json", JSON.stringify(app, null, 1) + "\n");
  for (const [id, a] of Object.entries(family())) writeFileSync(`apps/${id}.utopia.json`, JSON.stringify(a, null, 1) + "\n");
  console.log("home-finder + 4 family members; map nodes", g0.map.length);
}
void CAT; void card; void fmt;
