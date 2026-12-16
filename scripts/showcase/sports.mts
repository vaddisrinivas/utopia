// SC4: the AR sports showcase app (hoop, mini putt, darts), six family members (ADR 0073). Three Game blocks (planck.js physics, flick to throw), an AR/3D "in my room" screen, and
// rounds, live scores and a leaderboard on append-only shared data (so two phones never overwrite each other). Generated: `npx tsx scripts/showcase-sports.mts`.
import { schemaUrl } from "../../src/brand";
import { darts, hoop, putt } from "./sports-games.mts";
import { F, P, btn, field, iconBtn, list, row, stat, surface, text, type J } from "./kit.mts";

const fsx = (value: string) => F("formatString", { value });
const ev = (k: string) => P(`/$event/${k}`);
export const SPORTS: [string, string, () => J, string][] = [["hoop", "Hoop shot", hoop, "Flick up from the ball. A clean swish is 3, off the rim 2. Five balls a round. Points bank when the game ends."], ["putt", "Mini putt", putt, "Flick toward the hole. Slow enough and it drops. Three holes; fewer strokes score more. Points bank when the game ends."], ["darts", "Darts", darts, "Flick at the spot you want. Bull 50, inner ring 25. Six darts a round. Points bank when the game ends."]];
const ROUNDS = 3;
const SCHEMA = {
  type: "object",
  properties: {
    rooms: { type: "array", items: { type: "object", properties: { name: { type: "string" } } } },
    throws: { type: "array", items: { type: "object", properties: { room: { type: "number" }, sport: { type: "string", "x-utopia-choice": true }, who: { type: "string" }, pts: { type: "number" }, round: { type: "number" } } } },
  },
};
const SEED = [[1, "hoop", "Ana", 9, 1], [1, "darts", "Ana", 85, 1], [1, "putt", "Bo", 7, 1], [1, "hoop", "Bo", 12, 1], [1, "darts", "Cy", 60, 1]].map(([room, sport, who, pts, round]) => ({ room, sport, who, pts, round }));
const computed = (): Record<string, J> => {
  const room = P("/ui/room"), me = P("/ui/me");
  return {
    "/view/cur": F("find", { list: P("/rooms"), id: room }),
    "/view/mine": F("if", { condition: F("isEmpty", { value: me }), then: [], else: F("filter", { list: P("/throws"), where: { room, who: me } }) }),
    "/view/rn": F("add", { a: F("count", { list: P("/view/mine") }), b: 1 }),
    "/view/mytot": F("sum", { list: P("/view/mine"), field: "pts" }),
    "/view/tot": F("sort", { list: F("groupSum", { list: F("filter", { list: P("/throws"), where: { room } }), by: "who", field: "pts" }), by: "value", desc: true }),
    "/view/all": F("sort", { list: F("groupSum", { list: P("/throws"), by: "who", field: "pts" }), by: "value", desc: true }),
    "/view/lead": F("first", { value: P("/view/tot") }),
    "/view/best": F("max", { list: P("/view/mine"), field: "pts" }),
    "/view/hoopTot": F("groupSum", { list: F("filter", { list: P("/throws"), where: { sport: "hoop" } }), by: "who", field: "pts" }),
    "/view/bySport": F("groupSum", { list: P("/throws"), by: "sport", field: "pts" }),
  };
};
/** What a tap on a part of the AR scene is worth; a tap lands 7 times in 10 (a seeded roll), like a real throw. */
const AR_PTS: Record<string, number> = { bull: 50, inner: 25, outer: 10, hoop: 3, cup: 5 };
const arPts = (id: J) => Object.entries(AR_PTS).reduceRight((e: J, [k, v]) => F("if", { condition: F("eq", { a: id, b: k }), then: v, else: e }), 0);
const endSport = (sport: string): J[] => [
  { op: "append", path: "/throws", item: { room: P("/ui/room"), sport, who: P("/ui/me"), pts: ev("score"), round: P("/view/rn") } },
  { op: "native", name: "haptic" }, { op: "toast", message: fsx(`Round done: \${/$event/score} points`) }];
const actions = (multi: boolean): Record<string, J[]> => ({
  host: [{ op: "add", path: "/draft/id", value: F("random", { min: 100000, max: 999999999 }) },
    { op: "append", path: "/rooms", item: { id: P("/draft/id"), name: F("if", { condition: F("isEmpty", { value: P("/draft/name") }), then: "Game night", else: P("/draft/name") }) } },
    { op: "add", path: "/ui/room", value: P("/draft/id") }, { op: "add", path: "/draft/name", value: "" }, { op: "native", name: "haptic" }],
  open: [{ op: "add", path: "/ui/room", value: ev("id") }],
  close: [{ op: "back", value: true }],
  endHoop: endSport("hoop"), endPutt: endSport("putt"), endDarts: endSport("darts"),
  arTap: [{ op: "if", when: F("isEmpty", { value: P("/ui/me") }), then: [{ op: "toast", message: "Add your name first" }], else: [
    { op: "if", when: F("gt", { a: F("random", { min: 1, max: 10 }), b: 7 }), then: [{ op: "toast", message: "Missed" }, { op: "native", name: "haptic" }],
      else: [{ op: "append", path: "/throws", item: { room: P("/ui/room"), sport: "ar", who: P("/ui/me"), pts: arPts(ev("id")), round: P("/view/rn") } }, { op: "native", name: "haptic" }, { op: "toast", message: "Hit" }] }] }],
  arCheck: [{ op: "native", name: "arStart", args: { models: [] } }, { op: "toast", message: "AR is ready on this device: tap a surface to place the course" }],
  invite: [{ op: "native", name: "invite" }],
  share: [{ op: "native", name: "shareFile", args: { name: "ar-sports-scores.csv", text: F("concat", { values: ["who,points\n", F("join", { list: F("pluck", { list: P("/view/all"), field: "label" }), sep: "\n" })] }) } }],
  coach: [{ op: "ask", prompt: fsx("My scores in AR sports (hoop, mini putt, darts): ${/view/mytot} points over ${/view/rn} rounds, best ${/view/best}. Give three short tips."), into: "/draft/tip" }],
});
const game = (id: string, sport: string, build: () => J, label: string): J[] => [{ id, component: "Game", label, width: 320, score: P(`/sc_${sport}`), autoplay: false, onEnd: { event: { name: `end${sport[0].toUpperCase()}${sport.slice(1)}` } }, game: build() }];
const nodes = (): J[] => [
  { id: "hoop", kind: "cylinder", size: [0.46, 0.04], position: [-0.8, 1.1, 0], material: { color: "danger" } },
  { id: "board", kind: "box", size: [0.9, 0.6, 0.03], position: [-0.8, 1.35, -0.25], material: { preset: "plastic", color: "muted" } },
  { id: "pole", kind: "cylinder", size: [0.06, 1.3], position: [-0.8, 0.65, -0.3], material: { preset: "metal" } },
  { id: "outer", kind: "cylinder", size: [0.6, 0.02], position: [0.6, 1.3, 0], rotation: [90, 0, 0], material: { color: "muted" } },
  { id: "inner", kind: "cylinder", size: [0.3, 0.025], position: [0.6, 1.3, 0.01], rotation: [90, 0, 0], material: { color: "danger" } },
  { id: "bull", kind: "cylinder", size: [0.08, 0.03], position: [0.6, 1.3, 0.02], rotation: [90, 0, 0], material: { color: "good" } },
  { id: "cup", kind: "cylinder", size: [0.18, 0.02], position: [0, 0.01, 0.8], material: { color: "muted" } },
].map((n) => (n.id in AR_PTS ? { ...n, onTap: { event: { name: "arTap", context: { id: n.id } } } } : n));
const head = (id: string, title: string): J[] => [...row(id, [`${id}_b`, `${id}_t`]), ...iconBtn(`${id}_b`, "arrow-left", "close", "Back"), ...text(`${id}_t`, `# ${title}`, { weight: 1 })];
const nav = (id: string, screens: [string, string][]): J[] => [...row(id, screens.map(([s]) => `${id}_${s}`), { wrap: true }), ...screens.flatMap(([s, label]) => btn(`${id}_${s}`, label, "go", { variant: "borderless" }, { to: s }))];
const roundLine = (id: string, sport?: string): J[] => text(id, fsx("Round ${/view/rn}" + (sport ? ` · this game \${/sc_${sport}}` : "") + " · banked ${/view/mytot} · best ${/view/best}"), { variant: "caption" });
const sportScreen = ([id, title, build, how]: (typeof SPORTS)[number]): J => surface(id, [`${id}h`, `${id}t`, `${id}r`, `${id}g`], head(`${id}h`, title), text(`${id}t`, how, { variant: "caption" }), roundLine(`${id}r`, id), game(`${id}g`, id, build, `${title}: flick to throw, tap Play to start`));
const arScreen = (): J => surface("room", ["ah", "at", "a3", "aa", "ac", "ap"], head("ah", "In my room"),
  text("at", "Tap a surface to place the course at real size. Then tap the hoop, the dartboard rings or the cup to throw: 7 of 10 land. Without AR you get the 3D view above: same course, same scoring.", { variant: "caption" }),
  [{ id: "a3", component: "Scene3D", height: 240, camera: { kind: "orbit", position: [0, 1.6, 3], target: [0, 0.9, 0] }, environment: "day", nodes: nodes(), "@accessibility": { label: "3D view of the hoop, dartboard and putt cup" } },
    { id: "aa", component: "ARScene", height: 300, planes: "horizontal", gestures: true, nodes: nodes(), lights: [{ kind: "directional", intensity: 1000, direction: [0, -1, -0.5] }] }],
  btn("ac", "Check AR on this device", "arCheck"), roundLine("ap"));
const devices = (): J => surface("devices", ["dh", "d1", "d2", "d3", "d4", "d5"], head("dh", "What works where"),
  text("d1", "iPhone and iPad app, Android app: AR finds the table or floor and places the course at real size.", { variant: "body" }),
  text("d2", "Android Chrome and Quest: WebXR places it too. iPhone Safari: AR Quick Look shows the course but you cannot tap it, so throw in the games instead.", { variant: "body" }),
  text("d3", "Mac, Windows, web: a 3D view and the three flick games. No AR, no phone haptics.", { variant: "body" }),
  text("d4", "TV: the scoreboard. Watch: your total and round. Car: scores only, never play while driving.", { variant: "body" }),
  text("d5", "Haptics need a phone. Sounds are tones made on the device, so they work everywhere.", { variant: "caption" }));
const DATA = () => ({ rooms: [{ id: 1, name: "Friday hoops" }], throws: SEED, draft: { name: "", id: "", tip: "" }, ui: { room: 1, me: "" }, sc_hoop: 0, sc_putt: 0, sc_darts: 0 });
type Spec = { keep?: string[]; id: string; name: string; description: string; icon: string; surfaces: J[]; shares?: boolean; widget?: J[]; grants?: string[]; extra?: Record<string, J[]> };
function app(s: Spec): J {
  const first = structuredClone(s.surfaces[0]);
  first.createSurface.dataModel = DATA();
  return {
    $schema: schemaUrl(), spec: "2", name: s.name, description: s.description, messages: [first, ...s.surfaces.slice(1)],
    utopia: { id: s.id, icon: s.icon, color: "#2563eb", category: "Fun", permissions: { grants: s.grants ?? [] },
      data: { ...(s.shares ? { shares: ["rooms", "throws"] } : {}), computed: computed(), schema: SCHEMA }, actions: Object.fromEntries(Object.entries(actions(s.surfaces.length > 1)).filter(([k]) => (s.keep ?? FULL).includes(k))), ...(s.widget ? { widget: s.widget } : {}) },
  };
}
const FULL = ["host", "open", "close", "endHoop", "endPutt", "endDarts", "arTap", "arCheck", "invite", "share"];
const roomRow = (id: string): J[] => [...row(id, [`${id}_n`, `${id}_o`]), ...text(`${id}_n`, P("name"), { weight: 1 }), ...btn(`${id}_o`, "Open", "open", { variant: "primary" }, { id: P("id") })];
export function sportsFamily(): Record<string, J> {
  const full = (id: string, name: string, description: string, shares: boolean, pro: boolean): J => app({
    id, name, description, icon: "basketball", shares, grants: ["share", "ar"],
    surfaces: [
      surface("home", ["hd", "tip", "hme", "nv", "hn", "hb", "hr", "rl", "inv", "tot"], text("hd", "# AR sports"), text("tip", "Hoop shot, mini putt and darts. Flick to throw. Put the course on your table or floor, play with friends, share the leaderboard.", { variant: "caption" }),
        field("hme", "Your name", "/ui/me"), nav("nv", [["hoop", "Hoop"], ["putt", "Putt"], ["darts", "Darts"], ["room", "In my room"], ["scores", "Leaderboard"], ["devices", "What works where"], ...(pro ? [["stats", "Stats"] as [string, string]] : [])]),
        field("hn", "Name this match", "/draft/name"), btn("hb", "Start a match", "host", { variant: "primary" }), text("hr", "Matches", { variant: "caption" }), list("rl", "/rooms", "rl_r"), roomRow("rl_r"), btn("inv", "Invite friends", "invite"), roundLine("tot")),
      ...SPORTS.map(sportScreen), arScreen(), devices(),
      surface("scores", ["sh", "sb", "sl", "sx"], head("sh", "Leaderboard"), [{ id: "sb", component: "Chart", variant: "columns", title: "This match", data: P("/view/tot") }],
        text("sl", fsx("Leading: ${/view/lead/label}"), { variant: "caption" }), btn("sx", "Share results", "share")),
      ...(pro ? [surface("stats", ["xh", "xc", "xt"], head("xh", "Stats"), [{ id: "xc", component: "Chart", variant: "columns", title: "Points by sport", data: P("/view/bySport") }], text("xt", "Hoop and darts add up across every match you have played.", { variant: "caption" }))] : []),
    ],
  });
  const out: Record<string, J> = {};
  out["ar-sports"] = full("ar-sports", "AR Sports", "Hoop shot, mini putt and darts with real physics. Flick to throw, put the course in your room with AR (or play in 3D), keep rounds and a leaderboard with friends.", false, false);
  out["ar-sports-pro"] = full("ar-sports-pro", "AR Sports Pro", "Everything in AR Sports with stats by sport and a results export.", false, true);
  out["ar-sports-shared"] = full("ar-sports-shared", "AR Sports Together", "Play with your group: invite them and every phone sees the same rounds and scores live.", true, false);
  out["ar-sports-simple"] = app({ id: "ar-sports-simple", name: "AR Sports Simple", description: "One game, one screen: flick to shoot hoops.", icon: "basketball", keep: ["endHoop"], surfaces: [surface("home", ["h", "me", "r", "g"], text("h", "# Hoop shot"), field("me", "Your name", "/ui/me"), roundLine("r", "hoop"), game("g", "hoop", hoop, "Hoop shot: flick up to throw, tap Play to start"))] });
  out["ar-sports-ai"] = app({ id: "ar-sports-ai", name: "AR Sports Coach", description: "Ask for three tips from your own scores.", icon: "creation", grants: ["ai"], keep: ["coach"],
    surfaces: [surface("home", ["h", "b", "t"], text("h", "# Coach"), btn("b", "Tips from my scores", "coach", { variant: "primary" }), text("t", P("/draft/tip")))] });
  out["ar-sports-glance"] = app({ id: "ar-sports-glance", name: "AR Sports Glance", description: "The leader, your points and your round at a glance, on the home screen and the watch.", icon: "watch-variant", keep: [],
    widget: [{ label: "Leader", value: "/view/lead/label" }, { label: "Mine", value: "/view/mytot" }, { label: "Round", value: "/view/rn" }],
    surfaces: [surface("home", ["h", "l", "m", "r"], text("h", "# AR sports"), stat("l", "Leader", F("if", { condition: P("/view/lead"), then: P("/view/lead/label"), else: "-" })), stat("m", "My points", P("/view/mytot")), stat("r", "Round", P("/view/rn")))] });
  return out;
}
