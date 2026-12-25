// Play specs → Utopia packages: the app families built on `utopia.session` (docs/guide/sessions.md).
// A story or quest is content (scenes and choices, clues), so one spec is a whole app; the screens, sessions, history and export are shared here.
//   story: branching scenes whose choices set flags that change later scenes and choices (a story, a mystery, interactive training), with an authoring mode.
//   quest: clues found by QR code, typed code or photo, shared progress and per-person contributions, some clues locked behind others.
import type { SessionDef } from "@utopia/runtime/session/session";
import { presetOf, type Preset } from "@utopia/runtime/presets";
import { neededPerms, type UtopiaPackage } from "@utopia/runtime/package";
import { collections } from "./collection";

type Scene = { id: string; title: string; text: string; alt?: string; altIf?: string; choices?: { label: string; to: string; gives?: string; needs?: string }[] };
type Clue = { id: string; title: string; hint: string; code?: string; needs?: string; points?: number };
export type PlaySpec = { play: "story" | "quest" | "party"; id: string; name: string; icon: string; color: string; category: string; desc: string; tip: string; players?: string; scenes?: Scene[]; clues?: Clue[]; prompts?: string[]; /** other ways to use this app: the spec with these fields changed, compiled to a preset (packages/runtime/presets.ts) */ variants?: (Partial<Omit<PlaySpec, "variants">> & { id: string })[] };

const CAT = "https://utopia.dev/catalog/v1";
const P = (path: string) => ({ "@path": path });
const C = (fn: string, args: Record<string, unknown> = {}) => ({ "@call": fn, args });
const fmt = (value: string) => C("formatString", { value });
const txt = (id: string, text: unknown, variant?: string) => ({ id, component: "Text", text, ...(variant ? { variant } : {}) });
const btn = (id: string, label: string, event: string, context?: Record<string, unknown>, variant?: string) => [
  { id, component: "Button", child: `${id}_t`, action: { event: { name: event, ...(context ? { context } : {}) } }, ...(variant ? { variant } : {}) }, txt(`${id}_t`, label)];
const field = (id: string, label: string, path: string, extra: Record<string, unknown> = {}) => ({ id, component: "TextField", label, value: P(path), ...extra });
const col = (id: string, children: string[]) => ({ id, component: "Column", children });
const row = (id: string, children: string[]) => ({ id, component: "Row", align: "center", children });
const list = (id: string, path: string, tpl: string) => ({ id, component: "List", children: { componentId: tpl, path } });
const card = (id: string, child: string) => ({ id, component: "Card", child });
const tap = { native: "haptic" };
const NOT_ADDED = "Not added: that player isn't in this hunt, or it is over.";
const nonEmpty = (v: unknown) => C("not", { value: C("isEmpty", { value: v }) });
const has = (path: string) => nonEmpty(P(path));

/** A story keeps taking turns for as long as it lasts; a quest has one open phase in which anyone's find counts. */
export const SESSION: Record<PlaySpec["play"], SessionDef> = {
  story: { rounds: 1000, players: { min: 1, max: 8 }, phases: [{ id: "choose", turns: "each", label: "Choose" }] },
  quest: { rounds: 10000, players: { min: 1, max: 24 }, phases: [{ id: "hunt", turns: "one", label: "Hunt" }] },
  party: { rounds: 5, players: { min: 3, max: 12 }, phases: [{ id: "write", turns: "all", label: "Write a caption" }, { id: "vote", turns: "all", label: "Vote" }, { id: "reveal", turns: "one", label: "Reveal" }] },
};

export function forgePlay(spec: PlaySpec): UtopiaPackage {
  const { variants: _v, ...s } = spec;
  const story = s.play === "story", party = s.play === "party", players = s.players ?? "Me";
  const live = P("/view/live"), cur = P("/view/cur"), me = C("if", { condition: has("/ui/meSel"), then: C("first", { value: P("/ui/meSel") }), else: P("/view/live/players/0") }), rnd = C("concat", { values: ["", C("random", { min: 100000, max: 999999999 })] });
  const lookup = (listName: string, id: unknown) => C("find", { list: P(`/${listName}`), id });
  // A move the session would refuse is never made: the typed text stays and the person is told why.
  const allowed = (among: string, ops: unknown[], why: string) => [{ set: "/ui/ok", to: false },
    { each: P(`/view/live/${among}`), do: [{ if: C("eq", { a: P("/$event/item"), b: me }), then: [{ set: "/ui/ok", to: true }] }] },
    { if: C("and", { values: [P("/ui/ok"), C("not", { value: P("/view/live/done") })] }), then: ops, else: [{ toast: why }] }];
  const scenes = (s.scenes ?? []).map((sc) => ({ id: sc.id, title: sc.title, text: sc.text, alt: sc.alt ?? "", altIf: sc.altIf ?? "" }));
  const choices = (s.scenes ?? []).flatMap((sc) => (sc.choices ?? []).map((c, i) => ({ id: `${sc.id}-${i + 1}`, scene: sc.id, label: c.label, to: c.to, gives: c.gives ?? "", needs: c.needs ?? "" })));
  const prompts = (s.prompts ?? []).map((text, i) => ({ id: String(i + 1), text }));
  const clues = (s.clues ?? []).map((c) => ({ id: c.id, title: c.title, hint: c.hint, code: c.code ?? "", needs: c.needs ?? "", points: c.points ?? 1 }));

  const computed: Record<string, unknown> = {
    "/view/cur": lookup("sessions", P("/ui/sid")),
    "/view/live": C("sessionState", { session: cur, moves: P("/moves") }),
    "/view/s": C("sessionState", { session: cur, moves: P("/moves"), upTo: P("/ui/at") }),
    "/view/past": nonEmpty(P("/ui/at")),
    "/view/mine": C("filter", { list: P("/moves"), where: { sid: P("/ui/sid") } }),
    "/view/nrej": C("length", { value: P("/view/s/rejected") }),
  };
  if (story) {
    computed["/view/scene"] = C("if", { condition: C("gt", { a: P("/view/s/step"), b: 0 }), then: lookup("scenes", P("/view/s/last/data")), else: C("first", { value: P("/scenes") }) });
    computed["/view/alt"] = C("length", { value: C("sessionGate", { list: [P("/view/scene")], field: "altIf", state: P("/view/s") }) });
    computed["/view/text"] = C("if", { condition: C("and", { values: [has("/view/scene/altIf"), C("gt", { a: P("/view/alt"), b: 0 })] }), then: P("/view/scene/alt"), else: P("/view/scene/text") });
    computed["/view/opts"] = C("sessionGate", { list: C("filter", { list: P("/choices"), where: { scene: P("/view/scene/id") } }), field: "needs", state: P("/view/s") });
    computed["/view/end"] = C("isEmpty", { value: P("/view/opts") });
  } else if (!party) {
    const open = C("sessionGate", { list: P("/clues"), field: "needs", state: P("/view/s") });
    computed["/view/todo"] = C("sessionGate", { list: open, field: "id", state: P("/view/s"), not: true });
    computed["/view/found"] = C("sessionGate", { list: P("/clues"), field: "id", state: P("/view/s") });
    computed["/view/nfound"] = C("length", { value: P("/view/found") });
    computed["/view/total"] = C("length", { value: P("/clues") });
    computed["/view/points"] = C("sum", { list: P("/view/found"), field: "points" });
    computed["/view/by"] = C("groupCount", { list: P("/view/s/accepted"), field: "by" });
    computed["/view/won"] = C("and", { values: [P("/view/total"), C("eq", { a: P("/view/nfound"), b: P("/view/total") })] });
  } else {
    const round = P("/view/s/round"), in_ = (ph: string, then: unknown) => C("if", { condition: C("eq", { a: P("/view/s/phase"), b: ph }), then, else: [] });
    const caps = C("filter", { list: P("/view/s/accepted"), where: { type: "caption", round } });
    computed["/view/prompt"] = lookup("prompts", C("concat", { values: ["", C("sessionRoll", { seed: P("/view/cur/seed"), label: C("concat", { values: ["p", round] }), sides: C("length", { value: P("/prompts") }) })] }));
    computed["/view/ballot"] = in_("vote", C("sessionShuffle", { seed: P("/view/cur/seed"), label: C("concat", { values: ["v", round] }), list: caps }));
    computed["/view/shown"] = C("if", { condition: C("or", { values: [C("eq", { a: P("/view/s/phase"), b: "reveal" }), P("/view/s/done")] }), then: caps, else: [] });
    computed["/view/tally"] = C("groupCount", { list: C("filter", { list: P("/view/s/accepted"), where: { type: "vote", round } }), field: "data" });
    computed["/view/score"] = C("sort", { by: "value", desc: true, list: C("groupCount", { list: C("filter", { list: P("/view/s/accepted"), where: { type: "vote" } }), field: "data" }) });
    computed["/view/writing"] = C("eq", { a: P("/view/s/phase"), b: "write" });
  }

  // Home: the sessions (every one kept), a new one, and everything out as JSON lines.
  const home = [
    col("root", ["head", "tip", "list", "empty", "new", "n_name", "n_players", "n_start", "export", ...(story ? ["author"] : ["clues_edit"])]),
    txt("head", `# ${s.name}`), txt("tip", s.tip, "caption"),
    list("list", "/sessions", "srow"), card("srow", "srow_b"), row("srow_b", ["srow_i", "srow_open"]),
    { id: "srow_i", component: "Column", weight: 1, children: ["srow_n", "srow_p"] },
    txt("srow_n", fmt("**${name}**")), txt("srow_p", fmt("${players}"), "caption"),
    ...btn("srow_open", "Open", "open", { id: P("id") }, "primary"),
    txt("empty", C("if", { condition: C("isEmpty", { value: P("/sessions") }), then: story ? "No stories yet — start one below." : party ? "No games yet — start one below." : "No hunts yet — start one below.", else: "Every session is kept. Open one to carry on, or look back at any step." }), "caption"),
    txt("new", "## Start a new one"),
    field("n_name", story ? "Name this reading" : party ? "Name this game" : "Name this hunt", "/draft/name", { placeholder: story ? "e.g. Friday with the twins" : party ? "e.g. Game night" : "e.g. Saturday team", "@checks": [{ condition: C("required", { value: P("/draft/name") }), message: "Give it a name" }] }),
    field("n_players", "Who is playing (names, comma between)", "/draft/players", { placeholder: "Ann, Ben" }),
    ...btn("n_start", "Start", "start", undefined, "primary"),
    ...btn("export", "Export everything (JSON lines)", "exportAll", undefined, "borderless"),
    ...(story ? btn("author", "Write or change the story", "go", { to: "author" }, "borderless") : btn("clues_edit", party ? "Write the prompts" : "Write or change the clues", "go", { to: "author" }, "borderless")),
  ];

  // Play: the live screen of one session, with its history below.
  const header = [
    row("bar", ["back", "title"]), ...btn("back", "‹ All", "close", undefined, "borderless"), { ...txt("title", fmt("## ${/view/cur/name}")), weight: 1 },
    txt("who", C("if", { condition: P("/view/s/done"), then: "The end.", else: story
      ? C("if", { condition: C("gt", { a: C("length", { value: P("/view/s/players") }), b: 1 }), then: fmt("Pass the device to **${/view/s/player}**"), else: "" })
      : C("concat", { values: ["Team: ", C("join", { list: P("/view/s/players") }), fmt(" · found ${/view/nfound} of ${/view/total}")] }) }), "caption"),
    row("past", ["past_t", "past_b"]), { ...txt("past_t", C("if", { condition: P("/view/past"), then: fmt("Looking at step ${/ui/at} of ${/view/live/step}"), else: "" }), "caption"), weight: 1 },
    ...btn("past_b", "Back to now", "now", undefined, "borderless"),
  ];
  const body = story ? [
    txt("s_title", fmt("## ${/view/scene/title}")), txt("s_text", P("/view/text")), list("opts", "/view/opts", "opt"),
    { id: "opt", component: "Button", variant: "primary", child: "opt_t", action: { event: { name: "choose", context: { to: P("to"), gives: P("gives") } } } }, txt("opt_t", P("label")),
    txt("end", C("if", { condition: P("/view/end"), then: "That is one ending. Open the history to go back to any step and take another path, or start again.", else: "" })),
  ] : [
    { id: "bar_p", component: "Progress", value: P("/view/nfound"), max: P("/view/total"), label: fmt("${/view/nfound} of ${/view/total} found · ${/view/points} points") },
    txt("cheer", C("if", { condition: P("/view/won"), then: "Everything found. Well done, team!", else: "" })),
    txt("q_h", "## Still to find"), list("todo", "/view/todo", "clue"), card("clue", "clue_b"), row("clue_b", ["clue_i", "clue_photo"]),
    { id: "clue_i", component: "Column", weight: 1, children: ["clue_n", "clue_h"] }, txt("clue_n", fmt("**${title}**")), txt("clue_h", P("hint"), "caption"),
    ...btn("clue_photo", "Photo", "photo", { id: P("id") }),
    txt("q_c", "## Found a code?"), { id: "q_me", component: "ChoicePicker", label: "I am", displayStyle: "chips", value: P("/ui/meSel"), options: P("/view/s/players") },
    field("q_code", "Code on the clue", "/draft/code"), { id: "q_btns", component: "Row", children: ["q_scan", "q_send"] },
    ...btn("q_scan", "Scan QR", "scan"), ...btn("q_send", "Add", "found", undefined, "primary"),
    txt("q_f", "## Found so far"), list("done", "/view/found", "dn"), txt("dn", fmt("${title} (+${points})")),
    txt("q_w", "## Who found what"), { id: "by", component: "Chart", variant: "columns", title: "Finds by person", data: P("/view/by") },
  ];
  const tail = [
    txt("h_h", "## History — every step is kept"), list("hist", "/view/s/accepted", "hrow"), row("hrow", ["hrow_t", "hrow_b"]),
    { ...txt("hrow_t", story ? fmt("${n}. ${by}: ${data}") : fmt("${n}. ${by} found ${type}"), "caption"), weight: 1 }, ...btn("hrow_b", "View", "view", { n: P("n") }, "borderless"),
    txt("rej", C("if", { condition: nonEmpty(P("/view/s/rejected")), then: fmt("${/view/nrej} move(s) did not fit (out of turn, or after the end) and are kept, not applied."), else: "" }), "caption"),
    row("tools", ["branch", "share"]), ...btn("branch", "Branch from this step", "branch", undefined, "borderless"), ...btn("share", "Export this session", "exportOne", undefined, "borderless"),
  ];
  const partyUi = [
    col("root", ["bar", "who", "past", "p_h", "p_prompt", "p_me", "p_cap", "p_send", "p_ballot", "p_res", "p_next", "p_tally", "p_score", "h_h", "hist", "rej", "tools"]),
    txt("who", C("concat", { values: [fmt("Round ${/view/s/round} of ${/view/s/rounds} · ${/view/s/label} · waiting for "), C("join", { list: P("/view/s/waiting") })] }), "caption"),
    txt("p_h", "## Caption this"), txt("p_prompt", C("if", { condition: P("/view/s/done"), then: "That was the last round.", else: P("/view/prompt/text") })),
    { id: "p_me", component: "ChoicePicker", label: "I am (pass the device to the next player between turns)", displayStyle: "chips", value: P("/ui/meSel"), options: P("/view/s/players") },
    field("p_cap", "Your caption (secret until the reveal)", "/draft/cap"), ...btn("p_send", "Submit caption", "caption", undefined, "primary"),
    list("p_ballot", "/view/ballot", "bal"), card("bal", "bal_b"), row("bal_b", ["bal_t", "bal_v"]), { ...txt("bal_t", P("data")), weight: 1 }, ...btn("bal_v", "Vote", "vote", { for: P("by") }),
    list("p_res", "/view/shown", "res"), txt("res", fmt("**${by}:** ${data}")), ...btn("p_next", "Next round", "next", undefined, "primary"),
    { id: "p_tally", component: "Chart", variant: "columns", title: "Votes this round", data: P("/view/tally") }, { id: "p_score", component: "Chart", variant: "columns", title: "Votes in all rounds", data: P("/view/score") },
    ...header.filter((x) => !["who", "bar_p"].includes(x.id as string)), ...tail,
  ];
  const partyAuthor = [
    col("root", ["a_back", "a_h", "a_tip", "pl", "pr_text", "pr_save"]), ...btn("a_back", "‹ Back", "back", undefined, "borderless"), txt("a_h", "## Write the prompts"),
    txt("a_tip", "Each round draws one prompt from the seed, so a replay shows the same prompt. A prompt can come up twice in one game.", "caption"),
    list("pl", "/prompts", "prr"), row("prr", ["prr_t", "prr_del"]), { ...txt("prr_t", P("text")), weight: 1 }, ...btn("prr_del", "Remove", "delPrompt", { id: P("id") }, "danger"),
    field("pr_text", "New prompt", "/draft/pr"), ...btn("pr_save", "Add prompt", "savePrompt", undefined, "primary"),
  ];
  const playKids = ["bar", "who", "past", ...(story ? ["s_title", "s_text", "opts", "end"] : ["bar_p", "cheer", "q_h", "todo", "q_c", "q_me", "q_code", "q_btns", "q_f", "done", "q_w", "by"]), "h_h", "hist", "rej", "tools"];
  const play = [col("root", playKids), ...header, ...body, ...tail];

  // Author: the story's scenes and choices, or the quest's clues; plain lists the person edits.
  const author = story ? [
    col("root", ["a_back", "a_h", "a_tip", "scenes", "sc_h", "sc_title", "sc_text", "sc_alt", "sc_altif", "sc_save", "ch_h", "ch_scene", "ch_label", "ch_to", "ch_gives", "ch_needs", "ch_save", "chs"]),
    ...btn("a_back", "‹ Back", "back", undefined, "borderless"), txt("a_h", "## Write the story"),
    txt("a_tip", "Scenes hold the text; choices lead from one scene to another. A choice can give a flag (a word), and a scene or choice can need that flag. Sessions already started keep every step.", "caption"),
    list("scenes", "/scenes", "sc"), card("sc", "sc_b"), row("sc_b", ["sc_i", "sc_edit", "sc_del"]),
    { id: "sc_i", component: "Column", weight: 1, children: ["sc_n", "sc_t"] }, txt("sc_n", fmt("**${id}** ${title}")), txt("sc_t", P("text"), "caption"),
    ...btn("sc_edit", "Edit", "editScene", { id: P("id") }, "borderless"), ...btn("sc_del", "Remove", "delScene", { id: P("id") }, "danger"),
    txt("sc_h", "### Scene"), field("sc_title", "Title", "/draft/sc/title"), field("sc_text", "What happens", "/draft/sc/text", { variant: "longText" }),
    field("sc_alt", "Different text once the flag is held (optional)", "/draft/sc/alt", { variant: "longText" }), field("sc_altif", "…that flag", "/draft/sc/altIf"), ...btn("sc_save", "Save scene", "saveScene", undefined, "primary"),
    txt("ch_h", "### Choice"), { id: "ch_scene", component: "ChoicePicker", label: "In scene", displayStyle: "chips", value: P("/draft/ch/scene"), options: C("options", { list: P("/scenes"), label: "title", value: "id" }) },
    field("ch_label", "Button text", "/draft/ch/label"), { id: "ch_to", component: "ChoicePicker", label: "Leads to", displayStyle: "chips", value: P("/draft/ch/to"), options: C("options", { list: P("/scenes"), label: "title", value: "id" }) },
    field("ch_gives", "Gives flag (optional)", "/draft/ch/gives"), field("ch_needs", "Only if the reader holds flag(s) (optional, comma between)", "/draft/ch/needs"), ...btn("ch_save", "Add choice", "saveChoice", undefined, "primary"),
    list("chs", "/choices", "chr"), row("chr", ["chr_t", "chr_del"]), { ...txt("chr_t", fmt("${scene} → ${to}: ${label}"), "caption"), weight: 1 }, ...btn("chr_del", "Remove", "delChoice", { id: P("id") }, "danger"),
  ] : [
    col("root", ["a_back", "a_h", "a_tip", "cl", "c_h", "c_title", "c_hint", "c_code", "c_needs", "c_pts", "c_save"]),
    ...btn("a_back", "‹ Back", "back", undefined, "borderless"), txt("a_h", "## Write the clues"),
    txt("a_tip", "Print each clue's code as a QR (Utopia's QR block or any QR maker) and hide it, or leave the code empty for photo-only clues. A clue can need other clues' ids (comma between) so it stays hidden until they are found.", "caption"),
    list("cl", "/clues", "cr"), card("cr", "cr_b"), row("cr_b", ["cr_i", "cr_del"]), { id: "cr_i", component: "Column", weight: 1, children: ["cr_n", "cr_h"] },
    txt("cr_n", fmt("**${id}** ${title} (${points})")), txt("cr_h", fmt("${hint}"), "caption"), ...btn("cr_del", "Remove", "delClue", { id: P("id") }, "danger"),
    txt("c_h", "### New clue"), field("c_title", "Title", "/draft/cl/title"), field("c_hint", "Hint to show", "/draft/cl/hint"), field("c_code", "Code printed on it (QR text)", "/draft/cl/code"),
    field("c_needs", "Needs clue id(s) first (optional)", "/draft/cl/needs"), field("c_pts", "Points", "/draft/cl/points", { variant: "number" }), ...btn("c_save", "Add clue", "saveClue", undefined, "primary"),
  ];

  const sid = P("/ui/sid"), nowSession = { set: "/ui/at", to: "" };
  const move = (type: unknown, data: unknown) => ({ add: "/moves", item: C("sessionMove", { state: live, by: story ? P("/view/live/player") : me, type, data }) });
  const guardPast = (then: unknown[]) => [{ if: P("/view/past"), then: [{ toast: "You are looking back: tap “Back to now” first (or branch from this step)" }], else: then }];
  const actions: Record<string, unknown[]> = {
    start: [{ set: "/draft/seed", to: rnd }, { set: "/draft/id", to: C("concat", { values: ["g", P("/draft/seed")] }) },
      { add: "/sessions", item: { id: P("/draft/id"), name: P("/draft/name"), seed: P("/draft/seed"), players: C("if", { condition: has("/draft/players"), then: P("/draft/players"), else: players }) }, submit: true },
      { set: "/ui/sid", to: P("/draft/id") }, nowSession, { set: "/ui/meSel", to: [] }, { set: "/draft/name", to: "" }, tap, { go: "play" }],
    open: [{ set: "/ui/sid", to: P("/$event/id") }, nowSession, { set: "/ui/meSel", to: [] }, { go: "play" }],
    close: [{ set: "/ui/sid", to: "" }, nowSession, { back: true }],
    view: [{ set: "/ui/at", to: P("/$event/n") }],
    now: [nowSession],
    branch: [{ set: "/draft/id", to: C("concat", { values: ["b", rnd] }) },
      { add: "/sessions", item: { id: P("/draft/id"), name: fmt("${/view/cur/name} (branch from step ${/view/s/step})"), seed: P("/view/cur/seed"), players: P("/view/cur/players") } },
      { each: C("sessionBranch", { state: P("/view/s"), to: P("/draft/id") }), do: [{ add: "/moves", item: P("/$event/item") }] },
      { set: "/ui/sid", to: P("/draft/id") }, nowSession, { toast: "Branched: the first session is untouched" }],
    exportAll: [{ native: "shareFile", args: { name: `${s.id}-all.jsonl`, text: C("concat", { values: [C("join", { list: P("/sessions"), sep: "\n" }), "\n", C("join", { list: P("/moves"), sep: "\n" })] }) } }],
    exportOne: [{ native: "shareFile", args: { name: `${s.id}-session.jsonl`, text: C("concat", { values: [C("join", { list: [P("/view/cur")], sep: "" }), "\n", C("join", { list: P("/view/mine"), sep: "\n" })] }) } }],
    ...(story ? {
      choose: guardPast([{ if: P("/view/live/done"), then: [{ toast: "The story is over" }], else: [move(P("/$event/gives"), P("/$event/to")), tap] }]),
      saveScene: [{ if: has("/draft/sc/id"), then: [{ patch: "/scenes", id: P("/draft/sc/id"), with: { title: P("/draft/sc/title"), text: P("/draft/sc/text"), alt: P("/draft/sc/alt"), altIf: P("/draft/sc/altIf") } }],
        else: [{ add: "/scenes", item: { id: C("concat", { values: ["n", C("random", { min: 1000, max: 9999 })] }), title: P("/draft/sc/title"), text: P("/draft/sc/text"), alt: P("/draft/sc/alt"), altIf: P("/draft/sc/altIf") } }] }, { reset: "/draft/sc" }],
      editScene: [{ set: "/draft/sc", to: lookup("scenes", P("/$event/id")) }],
      delScene: [{ remove: "/scenes", id: P("/$event/id") }],
      saveChoice: [{ add: "/choices", item: { scene: C("first", { value: P("/draft/ch/scene") }), label: P("/draft/ch/label"), to: C("first", { value: P("/draft/ch/to") }), gives: P("/draft/ch/gives"), needs: P("/draft/ch/needs") } }, { reset: "/draft/ch" }],
      delChoice: [{ remove: "/choices", id: P("/$event/id") }],
    } : party ? {
      caption: guardPast([{ if: C("and", { values: [P("/view/writing"), has("/draft/cap")] }), then: allowed("waiting", [move("caption", P("/draft/cap")), { set: "/draft/cap", to: "" }, tap], "Not sent: this player already sent one this round, or isn't in the game. Your text is kept."), else: [{ toast: "Write a caption in the writing phase" }] }]),
      vote: guardPast([{ if: C("neq", { a: P("/$event/for"), b: me }), then: [move("vote", P("/$event/for")), tap], else: [{ toast: "Not for yourself" }] }]),
      next: guardPast([{ if: C("eq", { a: P("/view/live/phase"), b: "reveal" }), then: [move("reveal", ""), tap], else: [{ toast: "Everyone votes first" }] }]),
      savePrompt: [{ add: "/prompts", item: { text: P("/draft/pr") } }, { set: "/draft/pr", to: "" }],
      delPrompt: [{ remove: "/prompts", id: P("/$event/id") }],
    } : {
      photo: guardPast(allowed("players", [{ native: "pickImage", args: { camera: true }, into: "/draft/photo" }, { if: has("/draft/photo"), then: [move(P("/$event/id"), P("/draft/photo")), { set: "/draft/photo", to: "" }, tap] }], NOT_ADDED)),
      scan: [{ native: "scan", into: "/draft/code" }, tap],
      found: guardPast([{ set: "/draft/hit", to: C("first", { value: C("filter", { list: P("/view/todo"), where: { code: P("/draft/code") } }) }) },
        { if: C("and", { values: [has("/draft/code"), has("/draft/hit")] }), then: allowed("players", [move(P("/draft/hit/id"), P("/draft/code")), { set: "/draft/code", to: "" }, tap, { toast: fmt("Found: ${/draft/hit/title}") }], NOT_ADDED), else: [{ toast: "No clue waiting for that code" }] }]),
      saveClue: [{ add: "/clues", item: { id: C("concat", { values: ["k", C("random", { min: 1000, max: 9999 })] }), title: P("/draft/cl/title"), hint: P("/draft/cl/hint"), code: P("/draft/cl/code"), needs: P("/draft/cl/needs"), points: P("/draft/cl/points") } }, { reset: "/draft/cl" }],
      delClue: [{ remove: "/clues", id: P("/$event/id") }],
    }),
  };
  const pkg: UtopiaPackage = {
    name: s.name, description: s.desc,
    utopia: {
      v: 1, id: s.id, icon: s.icon, color: s.color, category: s.category, permissions: ["share", ...(story || party ? [] : ["camera"])] as never,
      sample: party ? ["prompts"] : story ? ["scenes", "choices"] : ["clues"], session: SESSION[s.play], computed: computed as never, actions: actions as never,
      lists: { sessions: { name: "text", seed: "id", players: "text" }, moves: { sid: "id", n: "number", by: "text", type: "text", data: "longtext" },
        ...(party ? { prompts: { text: "text" } } : story ? { scenes: { title: "text", text: "longtext", alt: "longtext", altIf: "text" }, choices: { scene: "id", label: "text", to: "id", gives: "text", needs: "text" } } : { clues: { title: "text", hint: "text", code: "text", needs: "text", points: "number" } }) },
    },
    messages: [
      { version: "1.0", createSurface: { surfaceId: "home", catalogId: CAT, dataModel: { sessions: [], moves: [], ...(party ? { prompts } : story ? { scenes, choices } : { clues }), draft: { name: "", players: "", seed: "", id: "", code: "", photo: "", hit: null, cap: "", pr: "", sc: {}, ch: {}, cl: { points: 1 } }, ui: { sid: "", at: "", meSel: [] }, view: {} }, components: home } },
      { version: "1.0", createSurface: { surfaceId: "play", catalogId: CAT, components: party ? partyUi : play } },
      { version: "1.0", createSurface: { surfaceId: "author", catalogId: CAT, components: party ? partyAuthor : author } },
    ] as never,
  };
  const need = neededPerms(pkg);
  pkg.utopia.permissions = pkg.utopia.permissions!.filter((x) => need.has(x));
  return collections(pkg); // its lists as collections (ADR 0040), the same transform the catalog went through
}

/** The presets a play spec's `variants` describe: a variant is never a second copy of the app. */
export const playVariants = (s: PlaySpec): Record<string, Preset> => {
  const { variants = [], ...base } = s, made = forgePlay(base);
  return Object.fromEntries(variants.map((v) => [v.id, presetOf(made, forgePlay({ ...base, ...v }))]));
};
