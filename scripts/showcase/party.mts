// SC2: the Party game showcase, six family members (ADR 0073). The party is "Odd Pack": everyone picks one of four answers in secret; the answer fewest people chose pays most.
// In the app it is played on shared data (the moves list is append-only, so two phones never overwrite each other); the live version on a TV with phones as controllers is the sealed
// Party engine (games/party). Generated: `npx tsx scripts/showcase-party.mts`.
import { readFileSync } from "node:fs";
import { schemaUrl } from "../../src/brand";
import { F, P, btn, card, col, field, iconBtn, list, row, stat, surface, text, type J } from "./kit.mts";

const CHIME = readFileSync("scripts/showcase/party-chime.txt", "utf8").trim();
const fsx = (value: string) => F("formatString", { value });
const ev = (k: string) => P(`/$event/${k}`);
export const PROMPTS = [
  ["The last biscuit is left. You take...", "It, silently", "Half, politely", "Ask the room", "Hide it"], ["A cat joins the meeting. You...", "Wave at it", "Mute and pet it", "Blame the dog", "Share screen"],
  ["Best spot on a long train ride?", "Window", "Aisle", "Next to the door", "Standing"], ["You find a golden ticket. First stop?", "Chocolate factory", "A bank", "Tell no one", "Ask a lawyer"],
  ["Tonight's soundtrack is...", "Disco", "Rain sounds", "Opera", "Silence"], ["A dragon moves in next door. You bring...", "A pie", "A fire blanket", "A contract", "A map"],
  ["The group chat goes quiet. You send...", "A meme", "A question", "A voice note", "Nothing"], ["One superpower, only on Tuesdays:", "Flight", "Sleep anywhere", "Talk to pigeons", "Perfect pancakes"],
  ["You are late. Your excuse is...", "Traffic", "A goose", "Time zones", "The truth"], ["Pizza topping that should be banned?", "Pineapple", "Anchovy", "Olives", "Corn"],
  ["Treasure map says dig here. You dig with...", "A spoon", "A friend", "Hope", "A drone"], ["The robot butler asks for a name. You say...", "Jeeves", "Bolt", "Kevin", "Sir"],
].map(([q, a, b, c, d], i) => ({ id: String(i + 1), n: i + 1, q, a, b, c, d }));
const MOVES = [["g1", "score", 0, "Ana", 3], ["g1", "score", 0, "Bo", 1], ["g1", "score", 0, "Cy", 0], ["g1", "score", 1, "Ana", 1], ["g1", "score", 1, "Bo", 3], ["g1", "score", 1, "Cy", 1]]
  .map(([room, type, round, who, pts]) => ({ room, type, round, who, pts, opt: 0 }));
const SCHEMA = {
  type: "object",
  properties: {
    prompts: { type: "array", items: { type: "object", properties: { n: { type: "number" }, q: { type: "string", "x-utopia-multiline": true }, a: { type: "string" }, b: { type: "string" }, c: { type: "string" }, d: { type: "string" } } } },
    rooms: { type: "array", items: { type: "object", properties: { code: { type: "string" }, name: { type: "string" }, seed: { type: "number" } } } },
    moves: { type: "array", items: { type: "object", properties: { room: { type: "string" }, type: { type: "string", "x-utopia-choice": true }, round: { type: "number" }, who: { type: "string" }, opt: { type: "number" }, pts: { type: "number" } } } },
  },
};
const OPTS = ["a", "b", "c", "d"], LETTER = ["A", "B", "C", "D"];
const n = (path: string) => P(path);
/** What every member computes from the append-only moves of the room being played. */
const computed = (): Record<string, J> => {
  const room = P("/ui/room"), rd = P("/view/round"), rp = P("/view/rp"), c = (i: number) => P(`/view/c${i}`);
  const out: Record<string, J> = {
    "/view/cur": F("first", { value: F("filter", { list: P("/rooms"), where: { code: room } }) }),
    "/view/round": F("count", { list: P("/moves"), where: { room, type: "next" } }),
    "/view/rp": F("filter", { list: P("/moves"), where: { room, type: "pick", round: rd } }),
    "/view/np": F("count", { list: rp }),
    "/view/shown": F("gt", { a: F("count", { list: P("/moves"), where: { room, type: "reveal", round: rd } }), b: 0 }),
    "/view/mine": F("count", { list: rp, where: { who: P("/ui/me") } }),
    "/view/at": F("add", { a: F("add", { a: P("/view/cur/seed"), b: rd }), b: 0 }),
    "/view/wrap": F("if", { condition: F("gt", { a: P("/view/at"), b: F("count", { list: P("/prompts") }) }), then: F("sub", { a: P("/view/at"), b: F("count", { list: P("/prompts") }) }), else: P("/view/at") }),
    "/view/wn": F("mul", { a: P("/view/wrap"), b: 1 }),
    "/view/prompt": F("first", { value: F("filter", { list: P("/prompts"), where: { n: P("/view/wn") } }) }),
    "/view/hist": F("groupCount", { list: rp, field: "opt" }),
    "/view/lo": F("min", { list: P("/view/hist"), field: "value" }),
    "/view/hi": F("max", { list: P("/view/hist"), field: "value" }),
    "/view/tot": F("sort", { list: F("groupSum", { list: F("filter", { list: P("/moves"), where: { room, type: "score" } }), by: "who", field: "pts" }), by: "value", desc: true }),
    "/view/all": F("sort", { list: F("groupSum", { list: F("filter", { list: P("/moves"), where: { type: "score" } }), by: "who", field: "pts" }), by: "value", desc: true }),
    "/view/rows": F("filter", { list: P("/moves"), where: { type: "score" } }),
    "/view/lead": F("first", { value: P("/view/tot") }),
  };
  OPTS.forEach((_, i) => {
    out[`/view/c${i}`] = F("count", { list: rp, where: { opt: i } });
    out[`/view/p${i}`] = F("if", { condition: F("or", { values: [F("eq", { a: c(i), b: 0 }), F("eq", { a: c(i), b: P("/view/np") })] }), then: 0, else: F("if", { condition: F("eq", { a: P("/view/lo"), b: P("/view/hi") }), then: 1, else: F("if", { condition: F("eq", { a: c(i), b: P("/view/lo") }), then: 3, else: F("if", { condition: F("eq", { a: c(i), b: P("/view/hi") }), then: 0, else: 1 }) }) }) });
    out[`/view/o${i}`] = F("if", { condition: P("/view/prompt"), then: P(`/view/prompt/${OPTS[i]}`), else: "" });
  });
  return out;
};
const ptsOf = (i: J) => [1, 2, 3].reduce((e: J, k) => F("if", { condition: F("eq", { a: i, b: k }), then: P(`/view/p${k}`), else: e }), P("/view/p0"));
const move = (type: string, extra: J = {}) => ({ op: "append", path: "/moves", item: { room: P("/ui/room"), type, round: P("/view/round"), who: P("/ui/me"), opt: 0, pts: 0, ...extra } });
const actions = (multi: boolean): Record<string, J[]> => ({
  host: [
    { op: "if", when: F("isEmpty", { value: P("/prompts") }), then: [{ op: "add", path: "/prompts", value: PROMPTS }] }, // a fresh app opens empty (ADR 0077): the first party brings the starter deck
    { op: "add", path: "/draft/seed", value: F("round", { value: F("random", { min: 1, max: 12 }), digits: 0 }) }, { op: "add", path: "/draft/id", value: F("concat", { values: ["g", F("random", { min: 100000, max: 999999999 })] }) },
    { op: "append", path: "/rooms", item: { id: P("/draft/id"), code: P("/draft/id"), name: F("if", { condition: F("isEmpty", { value: P("/draft/name") }), then: "Party night", else: P("/draft/name") }), seed: P("/draft/seed") } },
    { op: "add", path: "/ui/room", value: P("/draft/id") }, { op: "add", path: "/draft/name", value: "" },
    { op: "add", path: "/ui/end", value: F("addSeconds", { seconds: 20 }) }, { op: "native", name: "haptic" }, ...(multi ? [{ op: "go", screen: "room" }] : []),
  ],
  open: [{ op: "add", path: "/ui/room", value: ev("id") }, { op: "add", path: "/ui/end", value: F("addSeconds", { seconds: 20 }) }, ...(multi ? [{ op: "go", screen: "room" }] : [])],
  close: [{ op: "back", value: true }],
  pick: [{ op: "if", when: F("or", { values: [F("isEmpty", { value: P("/ui/me") }), P("/view/shown"), F("gt", { a: P("/view/mine"), b: 0 })] }), then: [{ op: "toast", message: "Add your name first, and pick once a round" }],
    else: [move("pick", { opt: ev("opt") }), { op: "native", name: "haptic" }] }],
  reveal: [{ op: "if", when: F("not", { value: P("/view/shown") }), then: [
    { op: "each", in: P("/view/rp"), do: [{ op: "append", path: "/moves", item: { room: P("/ui/room"), type: "score", round: P("/view/round"), who: ev("item/who"), opt: ev("item/opt"), pts: ptsOf(ev("item/opt")) } }] },
    move("reveal"), { op: "native", name: "play", args: { uri: P("/cfg/chime"), title: "Round result" } }, { op: "native", name: "haptic" }] }],
  next: [{ op: "if", when: P("/view/shown"), then: [move("next"), { op: "add", path: "/ui/end", value: F("addSeconds", { seconds: 20 }) }], else: [{ op: "toast", message: "Reveal the round first" }] }],
  timeup: [{ op: "native", name: "haptic" }, { op: "toast", message: "Time is up: reveal the round" }],
  savePrompt: [{ op: "append", path: "/prompts", item: { q: P("/draft/q"), a: P("/draft/a"), b: P("/draft/b"), c: P("/draft/c"), d: P("/draft/d") } }, { op: "add", path: "/draft/q", value: "" }],
  delPrompt: [{ op: "remove-item", path: "/prompts", id: ev("id") }],
  share: [{ op: "native", name: "shareFile", args: { name: "odd-pack-results.csv", text: F("concat", { values: ["who,points\n", F("join", { list: F("pluck", { list: P("/view/all"), field: "label" }), sep: "\n" })] }) } }],
  invite: [{ op: "native", name: "invite" }],
  toggleBoard: [{ op: "add", path: "/ui/big", value: F("not", { value: P("/ui/big") }) }],
});
/** The play screen: name, prompt, four answers, timer, reveal, standings. `tv` makes the big-screen form (QR, big type, no name field). */
const playParts = (tv: boolean): J[] => {
  const opt = (i: number) => [
    ...btn(`o${i}`, "", "pick", { variant: tv ? "borderless" : "primary" }, { opt: i }).slice(1),
    { id: `o${i}_t`, component: "Text", text: F("if", { condition: P("/view/shown"), then: fsx(`${LETTER[i]}: \${/view/prompt/${OPTS[i]}}  ·  \${/view/c${i}} picked · +\${/view/p${i}}`), else: fsx(`${LETTER[i]}: \${/view/prompt/${OPTS[i]}}`) }) },
  ];
  return [
    text("pq", F("if", { condition: F("not", { value: F("isEmpty", { value: P("/view/prompt/q") }) }), then: fsx(`${tv ? "# " : "## "}\${/view/prompt/q}`), else: "Start or open a party." })),
    text("pr", fsx("Round ${/view/round} · ${/view/np} picked"), { variant: "caption" }),
    [{ id: "pt", component: "Countdown", label: "Time left", to: P("/ui/end"), action: { event: { name: "timeup" } } }],
    ...[0, 1, 2, 3].flatMap(opt), col("po", ["o0", "o1", "o2", "o3"]),
    ...(tv ? [[{ id: "pqr", component: "QR", value: F("concat", { values: ["utopia-party:", P("/ui/room")] }), size: 220, "@accessibility": { label: "Scan to join the party" } }], text("pqc", fsx("Join code: ${/ui/room}"), { variant: "caption" })] : [field("pme", "Your name", "/ui/me")]),
    row("pb", ["pb_r", "pb_n"]), btn("pb_r", "Reveal", "reveal", { variant: "primary" }), btn("pb_n", "Next round", "next"),
    [{ id: "ptot", component: "Chart", variant: "columns", title: "Points this party", data: P("/view/tot"), labelKey: "label", valueKey: "value" }], names("ptn", "/view/tot"),
  ].flat();
};
const playKids = (tv: boolean) => ["pq", "pr", "pt", "po", ...(tv ? ["pqr", "pqc"] : ["pme"]), "pb", "ptot", "ptn"];
const nav = (id: string, screens: [string, string][]) => [...row(id, screens.map(([s]) => `${id}_${s}`), { wrap: true }), ...screens.flatMap(([s, label]) => btn(`${id}_${s}`, label, "go", { variant: "borderless" }, { to: s }))];
const DATA = () => ({ prompts: PROMPTS, rooms: [{ id: "g1", code: "g1", name: "Friday night", seed: 5 }], moves: MOVES, draft: { name: "", seed: "", id: "", q: "", a: "", b: "", c: "", d: "" }, ui: { room: "", me: "", end: "", big: false }, cfg: { chime: CHIME } });

type Spec = { id: string; name: string; description: string; icon: string; color: string; shares?: boolean; surfaces: J[]; extra?: Record<string, J[]>; widget?: J[]; ai?: boolean; grants?: string[] };
function app(s: Spec): J {
  const first = structuredClone(s.surfaces[0]);
  first.createSurface.dataModel = DATA();
  return {
    $schema: schemaUrl(), spec: "2", name: s.name, description: s.description, messages: [first, ...s.surfaces.slice(1)],
    utopia: {
      id: s.id, icon: s.icon, color: s.color, category: "Fun", permissions: { grants: s.grants ?? ["share"] },
      data: { ...(s.shares ? { shares: ["rooms", "moves"] } : {}), computed: computed(), schema: SCHEMA },
      actions: { ...actions(s.surfaces.length > 1), ...(s.extra ?? {}) }, ...(s.widget ? { widget: s.widget } : {}),
    },
  };
}
const roomRow = (id: string) => [...row(id, [`${id}_n`, `${id}_o`]), ...text(`${id}_n`, P("name"), { weight: 1 }), ...btn(`${id}_o`, "Open", "open", { variant: "primary" }, { id: P("code") })];
const hostForm = (): J[] => [...field("hn", "Name this party", "/draft/name"), ...btn("hb", "Host a party", "host", { variant: "primary" })];
/** The names and points in words, beside the bars: a bar alone does not say whose it is. */
const names = (id: string, path: string): J[] => [...list(id, path, `${id}_r`), ...row(`${id}_r`, [`${id}_n`, `${id}_p`]), ...text(`${id}_n`, P("label"), { weight: 1 }), ...text(`${id}_p`, fsx("${value} pts"))];
const board = (id: string, path: string): J[] => [{ id, component: "Chart", variant: "columns", title: "Leaderboard", data: P(path), labelKey: "label", valueKey: "value" }];

export function partyFamily(): Record<string, J> {
  const out: Record<string, J> = {};
  const full = (id: string, name: string, description: string, shares: boolean, pro: boolean): J => app({
    id, name, description, icon: "party-popper", color: "#d6336c", shares, grants: ["share"],
    surfaces: [
      surface("home", ["hd", "tip", "nv", "hn", "hb", "hr", "rl", "inv"], text("hd", "# Party night"), text("tip", "Host a party, share the code, and everyone picks the answer nobody else picks. On a TV, open Games → Odd Pack for phones as controllers.", { variant: "caption" }),
        nav("nv", [["room", "Play"], ["tv", "TV board"], ["scores", "Leaderboard"], ["deck", "Questions"], ...(pro ? [["warm", "Warm-up"] as [string, string]] : [])]), hostForm(), text("hr", "Parties", { variant: "caption" }),
        list("rl", "/rooms", "rl_r"), roomRow("rl_r"), btn("inv", "Invite phones", "invite")),
      surface("room", ["rh", ...playKids(false)], screenHead("rh", "Play"), playParts(false)),
      surface("tv", ["th", "tb", ...playKids(true)], screenHead("th", "TV board"), btn("tb", "Big screen on or off", "toggleBoard", { variant: "borderless" }), playParts(true)),
      surface("scores", ["sh", "sb", "sn", "sx", "sr"], screenHead("sh", "Leaderboard"), board("sb", "/view/all"), names("sn", "/view/all"), btn("sx", "Share results", "share"), text("sr", "Totals across every party; each round pays 3 for the odd one out, 1 in between, 0 for the crowd.", { variant: "caption" })),
      surface("deck", ["dh", "dl", "dq", "da", "db", "dc", "dd", "ds"], screenHead("dh", "Questions"), list("dl", "/prompts", "dl_r"), row("dl_r", ["dl_t", "dl_x"]), text("dl_t", P("q"), { weight: 1 }), iconBtn("dl_x", "delete", "delPrompt", "Remove question", { action: { event: { name: "delPrompt", context: { id: P("id") } } } }),
        field("dq", "New question", "/draft/q"), field("da", "Answer A", "/draft/a"), field("db", "Answer B", "/draft/b"), field("dc", "Answer C", "/draft/c"), field("dd", "Answer D", "/draft/d"), btn("ds", "Add question", "savePrompt", { variant: "primary" })),
      ...(pro ? [surface("warm", ["wh", "wt", "wg"], screenHead("wh", "Warm-up"), text("wt", "While phones join: tap when the bead is in the green zone.", { variant: "caption" }), [{ id: "wg", component: "Game", label: "Warm-up", width: 320, height: 300, game: warmGame() }])] : []),
    ],
  });
  out["party-game"] = full("party-game", "Party Game", "Odd Pack: a party game for friends. Everyone picks an answer in secret and the answer fewest chose scores most. Phones join by code or QR; a TV board shows rounds, timer and scores.", false, false);
  out["party-game-pro"] = full("party-game-pro", "Party Game Pro", "Everything in Party Game with your own question deck, results export and a warm-up game; the host controls rounds.", false, true);
  out["party-game-simple"] = app({ id: "party-game-simple", name: "Party Game Simple", description: "Join a party and tap your answer: one screen, four big buttons.", icon: "party-popper", color: "#d6336c",
    surfaces: [surface("home", ["h", "pq", "pt", "po", "pme", "pb_r"], text("h", "# Odd Pack"), playParts(false)), ] });
  out["party-game-ai"] = app({ id: "party-game-ai", name: "Party Game Assistant", description: "Ask for a new question and it writes four funny answers.", icon: "creation", color: "#d6336c", grants: ["share", "ai"],
    surfaces: [surface("home", ["h", "q", "b", "l"], text("h", "# New question"), field("q", "Topic, e.g. holidays or pets", "/draft/q", "longText"), btn("b", "Write one", "make", { variant: "primary" }), list("l", "/prompts", "l_r"), text("l_r", P("q")))],
    extra: { make: [{ op: "ask", prompt: F("formatString", { value: "Write one party question about ${/draft/q} with four short funny answers (under 20 characters each). Reply as JSON with q, a, b, c, d." }), into: "/draft/ai", json: true },
      { op: "if", when: F("isEmpty", { value: P("/draft/ai/q") }), then: [{ op: "toast", message: "Try another topic" }], else: [{ op: "append", path: "/prompts", item: { q: P("/draft/ai/q"), a: P("/draft/ai/a"), b: P("/draft/ai/b"), c: P("/draft/ai/c"), d: P("/draft/ai/d") } }, { op: "toast", message: "Question added" }] }] } });
  out["party-game-glance"] = app({ id: "party-game-glance", name: "Party Game Glance", description: "The party leader and round at a glance, on the home screen and the watch.", icon: "watch-variant", color: "#d6336c",
    widget: [{ label: "Leader", value: "/view/lead/label" }, { label: "Round", value: "/view/round" }, { label: "Picked", value: "/view/np" }],
    surfaces: [surface("home", ["h", "l", "r", "b"], text("h", "# Party"), stat("l", "Leader", F("if", { condition: P("/view/lead"), then: P("/view/lead/label"), else: "-" })), stat("r", "Round", P("/view/round")), btn("b", "Reveal", "reveal", { variant: "primary" }))] });
  out["party-game-shared"] = full("party-game-shared", "Party Game Together", "Play with your whole group: invite them and every phone sees the same rounds and scores live.", true, false);
  return out;
}
const screenHead = (id: string, title: string): J[] => [...row(id, [`${id}_b`, `${id}_t`]), ...iconBtn(`${id}_b`, "arrow-left", "close", "Back"), ...text(`${id}_t`, `# ${title}`, { weight: 1 })];
/** A warm-up game: the repo's own Sweet Spot game file (test/fixtures/games), read as it is. */
const warmGame = (): J => (JSON.parse(readFileSync("test/fixtures/games/sweet-spot.utopia.json", "utf8")).messages as J[]).flatMap((m) => m.createSurface.components).find((c: J) => c.component === "Game").game;
