// Fitness showcase (L33a, ADR 0073): the workspace app gains templates, progress by data tools, a live challenge, Health import and an AR form check;
// five family members (simple, pro, one-box AI, glance, shared) are small screens over the same lists.
import { F, P, annotate, btn, card, col, field, flat, icon, iconBtn, list, member, notionList, putComponents, putSurface, row, screen, seedOf, dataSchema, stat, surface, text, uniq, type J } from "./kit.mts";

const sum = (xs: J[], k: string) => xs.reduce((a, r) => a + (Number(r[k]) || 0), 0);
const NOW_SEED = "2026-12-15";

/** What the data tools would give on the seed lifts, so the screens are full before the tools run (and on a device without them). */
function seedStats(lifts: J[]) {
  const byDay = new Map<string, number>(), best = new Map<string, number>();
  for (const l of lifts) { byDay.set(l.date, (byDay.get(l.date) ?? 0) + l.vol); best.set(l.name, Math.max(best.get(l.name) ?? 0, l.e1rm)); }
  return {
    byDay: [...byDay].sort().map(([key, value]) => ({ key, value, count: lifts.filter((l) => l.date === key).length })),
    prs: [...best].sort((a, b) => b[1] - a[1]).map(([key, value]) => ({ key, value })),
    stat: { count: lifts.length, sum: sum(lifts, "vol"), max: Math.max(...lifts.map((l) => l.e1rm)) },
  };
}

/** Run a data tool; `into` only changes when the tool answered with rows (an offline or failed tool leaves the seed). */
const tool = (id: string, input: J, into: string, apply: J[]): J[] => [
  { op: "native", name: "tool", args: { id, input }, into: "/sx/tmp" },
  { op: "if", when: F("isEmpty", { value: P("/sx/tmp") }), else: [{ op: "if", when: F("neq", { a: P("/sx/tmp/ok"), b: false }), then: [{ op: "add", path: into, value: P("/sx/tmp") }, ...apply] }] },
];

export function augmentFitness(app: J): J {
  const u = app.utopia, sch = dataSchema(app), dm = seedOf(app);
  const lifts = dm.lifts as J[], st = seedStats(lifts);

  // data: Notion property types on the lists, two new lists, the tools the app calls
  annotate(sch, "lifts", { name: "title", date: "date", kg: "number", reps: "number", sets: "number", muscle: "select", rpe: "number", e1rm: "number", vol: "number", warm: "checkbox" });
  annotate(sch, "sessions", { name: "title", date: "date", mins: "number", kind: "select", rounds: "number", rpe: "number", score: "number", note: "rich_text", kcal: "number", hr: "number", done: "checkbox" });
  annotate(sch, "routines", { name: "title", program: "select", order: "number", tag: "select", note: "rich_text" });
  annotate(sch, "body", { date: "date", weight: "number", waist: "number", chest: "number", arm: "number", fat: "number", note: "rich_text" });
  sch.properties.rank = notionList({ name: ["string", "title"], pts: ["number", "number"], me: ["boolean", "checkbox"], week: ["string", "date"] });
  sch.properties.forms = notionList({ lift: ["string", "title"], date: ["string", "date"], score: ["number", "number"], note: ["string", "rich_text"] });
  u.data.shares = uniq([...(u.data.shares ?? []), "rank"]);
  u.data.uses = uniq([...(u.data.uses ?? []), "data.group", "data.stats", "data.sort"]);
  u.permissions.grants = uniq([...u.permissions.grants, "ar"]);
  u.data.computed = {
    ...u.data.computed,
    "/view/sxrank": F("sort", { list: P("/rank"), by: "pts", desc: true }),
    "/view/sxme": F("sum", { list: F("filter", { list: P("/rank"), where: { me: true } }), field: "pts" }),
    "/view/sxtpl": F("sort", { list: P("/routines"), by: "order", desc: false }),
    "/view/sxtoday": F("sum", { list: F("filter", { list: P("/lifts"), where: { date: F("today") } }), field: "vol" }),
  };
  Object.assign(dm, {
    rank: [{ id: "r1", name: "You", pts: Math.round(sum(lifts, "vol") / 10), me: true, week: NOW_SEED }, { id: "r2", name: "Maya", pts: 2210, me: false, week: NOW_SEED }, { id: "r3", name: "Dev", pts: 1840, me: false, week: NOW_SEED }, { id: "r4", name: "Ines", pts: 1330, me: false, week: NOW_SEED }],
    forms: [{ id: "fc1", lift: "Back squat", date: "2026-12-10", score: 8, note: "Depth good, knees tracked in on the last rep" }, { id: "fc2", lift: "Deadlift", date: "2026-12-12", score: 7, note: "Hips rose first" }],
    sx: { byDay: st.byDay, prs: st.prs, stat: st.stat, tmp: {}, ch: { name: "December volume challenge", goal: 4000 }, hw: [], form: { lift: ["Back squat"], score: 8, note: "" }, tpl: { name: "" } },
  });

  // actions
  const A = u.actions;
  A.sx_refresh = [
    ...tool("data.group", { rows: P("/lifts"), by: "date", op: "sum", field: "vol" }, "/sx/byDay", []),
    ...tool("data.group", { rows: P("/lifts"), by: "name", op: "max", field: "e1rm" }, "/sx/prs", []),
    ...tool("data.stats", { rows: P("/lifts"), field: "vol" }, "/sx/stat", []),
  ];
  A.sx_progress = [{ op: "call", action: "sx_refresh", args: {} }, { op: "go", screen: "progress" }];
  A.sx_templates = [{ op: "go", screen: "templates" }];
  A.sx_tpl_save = [
    { op: "append", path: "/routines", top: false, item: { name: P("/sx/tpl/name"), program: "Mine", order: F("add", { a: F("count", { list: P("/routines") }), b: 1 }), tag: "#mine", note: "Saved from today's workout" } },
    { op: "add", path: "/sx/tpl/name", value: "" },
    { op: "toast", message: "Template saved" },
  ];
  A.sx_tpl_drop = [{ op: "remove-item", path: "/routines", id: P("/$event/id") }];
  A.sx_challenge = [{ op: "go", screen: "challenge" }];
  A.sx_invite = [{ op: "native", name: "invite" }];
  A.sx_post = [
    { op: "merge", path: "/rank", id: "r1", with: { pts: F("round", { value: F("div", { a: F("sum", { list: P("/lifts"), field: "vol" }), b: 10 }), digits: 0 }), week: F("today") } },
    { op: "native", name: "publish", args: { event: "challenge", data: { pts: P("/view/sxme") } } },
    { op: "toast", message: "Posted to the challenge" },
  ];
  A.sx_formcheck = [{ op: "go", screen: "formcheck" }];
  A.sx_form_save = [
    { op: "append", path: "/forms", top: true, item: { lift: F("first", { value: P("/sx/form/lift") }), date: F("today"), score: P("/sx/form/score"), note: P("/sx/form/note") } },
    { op: "add", path: "/sx/form/note", value: "" },
    { op: "toast", message: "Form check saved" },
  ];
  A.sx_form_drop = [{ op: "remove-item", path: "/forms", id: P("/$event/id") }];
  A.sx_health = [
    { op: "native", name: "health", args: { type: "workouts", days: 14 }, into: "/sx/hw" },
    { op: "if", when: F("isEmpty", { value: P("/sx/hw") }), then: [{ op: "toast", message: "No Health workouts on this device" }] },
  ];
  A.sx_hw_add = [
    { op: "append", path: "/sessions", top: true, item: { name: P("/$event/kind"), date: P("/$event/date"), mins: P("/$event/mins"), kind: "Health", rounds: 0, rpe: 0, score: 0, note: "From Health" } },
    { op: "toast", message: "Added from Health" },
  ];
  A.sx_watch = [{ op: "go", screen: "watch" }];
  A.sx_w_set = [
    { op: "append", path: "/lifts", top: true, item: { name: P("/ui/routine"), date: F("today"), kg: 60, reps: 5, sets: 1, muscle: "", rpe: 7, e1rm: 70, vol: 300, warm: false } },
    { op: "call", action: "rest_start", args: {} },
  ];
  A.sx_w_back = [{ op: "back", value: true }];

  // screens
  const tabs = putComponents(app, "home", []).components.find((c: J) => c.id === "tabs");
  const entry = [
    ...btn("sx_b_prog", "Progress charts", "sx_progress", { variant: "primary" }), ...btn("sx_b_tpl", "Workout templates", "sx_templates"), ...btn("sx_b_ch", "Challenge with friends", "sx_challenge"),
    ...btn("sx_b_form", "Form check in AR", "sx_formcheck"), ...btn("sx_b_hw", "Import from Health", "sx_health"), ...btn("sx_b_watch", "Watch view", "sx_watch"),
    ...row("sx_r1", ["sx_b_prog", "sx_b_tpl"]), ...row("sx_r2", ["sx_b_ch", "sx_b_form"]), ...row("sx_r3", ["sx_b_hw", "sx_b_watch"]),
    ...text("sx_h", "## Train smarter", { weight: 1 }),
    ...text("sx_hwh", "From Health (14 days)", { variant: "caption" }),
    ...list("sx_hwl", "/sx/hw", "sx_hwr"),
    ...row("sx_hwr", ["sx_hwk", "sx_hwm", "sx_hwa"]), ...text("sx_hwk", P("kind"), { weight: 1 }), ...text("sx_hwm", fsx("${mins} min"), { variant: "caption" }),
    ...btn("sx_hwa", "Add", "sx_hw_add", { variant: "borderless" }, { kind: P("kind"), mins: P("minutes"), date: P("start") }),
    ...col("t_sx", ["sx_h", "sx_r1", "sx_r2", "sx_r3", "sx_hwh", "sx_hwl"]),
  ];
  putComponents(app, "home", entry);
  if (!tabs.tabs.some((t: J) => t.child === "t_sx")) tabs.tabs.push({ title: "Train", child: "t_sx" });

  putSurface(app, screen("progress", "Progress", ["ps", "pc", "vc", "prh", "prl"],
    row("ps", ["ps_v", "ps_b", "ps_n"]), stat("ps_v", "Volume kg", P("/sx/stat/sum")), stat("ps_b", "Biggest set kg", P("/sx/stat/max")), stat("ps_n", "Sets", P("/sx/stat/count")),
    [{ id: "pplot", component: "Plot", variant: "bar", title: "Volume by day (kg)", data: P("/sx/byDay"), labelKey: "key", valueKey: "value" }], card("pc", "pplot"),
    [{ id: "dplot", component: "Plot", variant: "line", title: "Best e1RM by lift", data: P("/sx/prs"), labelKey: "key", valueKey: "value" }], card("vc", "dplot"),
    text("prh", "Personal records", { variant: "caption" }), list("prl", "/sx/prs", "pr_r"), row("pr_r", ["pr_n", "pr_v"]), text("pr_n", P("key"), { weight: 1 }), [{ id: "pr_v", component: "Badge", text: fsx("${value} kg"), tone: "accent" }],
  ));
  putSurface(app, screen("templates", "Workout templates", ["tl", "tn", "ts"],
    list("tl", "/view/sxtpl", "tl_r", { weight: 1 }), row("tl_r", ["tl_c", "tl_go", "tl_x"]), col("tl_c", ["tl_n", "tl_m"], { weight: 1 }), text("tl_n", P("name")), text("tl_m", fsx("${program} · ${tag}"), { variant: "caption" }),
    btn("tl_go", "Start", "start_routine", { variant: "primary" }, { name: P("name"), tag: P("tag"), order: P("order") }), iconBtn("tl_x", "delete", "sx_tpl_drop", "Remove template", {}),
    field("tn", "Name for a new template", "/sx/tpl/name"), btn("ts", "Save as template", "sx_tpl_save"),
  ));
  // the remove button needs the row id in its context
  putComponents(app, "templates", [{ id: "tl_x", component: "Button", child: "tl_x_i", action: { event: { name: "sx_tpl_drop", context: { id: P("id") } } }, variant: "borderless", "@accessibility": { label: "Remove template" } }]);
  putSurface(app, screen("challenge", "Challenge", ["cn", "cr", "cl", "cb"],
    text("cn", P("/sx/ch/name"), { variant: "caption" }), [{ id: "cr", component: "Ring", value: P("/view/sxme"), max: P("/sx/ch/goal"), label: "pts", size: 120 }],
    list("cl", "/view/sxrank", "cl_r"), row("cl_r", ["cl_n", "cl_p"]), text("cl_n", P("name"), { weight: 1 }), [{ id: "cl_p", component: "Badge", text: fsx("${pts} pts"), tone: "accent" }],
    row("cb", ["cb_i", "cb_p"]), btn("cb_i", "Invite friends", "sx_invite", { variant: "primary" }), btn("cb_p", "Post my week", "sx_post"),
  ));
  putSurface(app, screen("formcheck", "Form check", ["fh", "far", "fl", "fs", "fn", "fb", "fh2", "fx"],
    text("fh", "Place the phone, tap the floor, and compare your depth with the guide.", { variant: "caption" }),
    [{ id: "far", component: "ARScene", height: 260, planes: "horizontal", nodes: [
      { id: "bar", kind: "cylinder", size: [0.03, 1.2, 0.03], position: [0, 1.2, 0], rotation: [0, 0, 90], material: { preset: "metal" } },
      { id: "depth", kind: "box", size: [0.8, 0.01, 0.3], position: [0, 0.45, 0], material: { color: "#e11d48", opacity: 0.6 } },
      { id: "lbl", kind: "text", text: "Hip crease to here", position: [0, 0.55, 0.2] },
    ] }],
    [{ id: "fl", component: "ChoicePicker", label: "Lift", displayStyle: "chips", variant: "mutuallyExclusive", value: P("/sx/form/lift"), options: ["Back squat", "Deadlift", "Bench press", "Overhead press"].map((o) => ({ label: o, value: o })) }],
    [{ id: "fs", component: "Slider", label: "Form score", min: 1, max: 10, steps: 9, value: P("/sx/form/score") }],
    field("fn", "Note", "/sx/form/note"), btn("fb", "Save form check", "sx_form_save", { variant: "primary" }), text("fh2", "Past checks", { variant: "caption" }), list("fx", "/forms", "fx_r"),
    row("fx_r", ["fx_c", "fx_s", "fx_x"]), col("fx_c", ["fx_l", "fx_n"], { weight: 1 }), text("fx_l", P("lift")), text("fx_n", P("note"), { variant: "caption", maxLines: 1 }), [{ id: "fx_s", component: "Badge", text: fsx("${score}/10"), tone: "accent" }],
    iconBtn("fx_x", "delete", "sx_form_drop", "Remove form check"),
  ));
  putComponents(app, "formcheck", [{ id: "fx_x", component: "Button", child: "fx_x_i", action: { event: { name: "sx_form_drop", context: { id: P("id") } } }, variant: "borderless", "@accessibility": { label: "Remove form check" } }]);
  // watch-friendly: Text, Button, CheckBox, List, Row, Column, Image, Divider, Progress only
  putSurface(app, surface("watch", ["w_h", "w_p", "w_r", "w_set", "w_d", "w_l", "w_c", "w_back"],
    row("w_h", ["w_img", "w_n"]), [{ id: "w_img", component: "Image", url: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'><circle cx='16' cy='16' r='14' fill='%23e11d48'/></svg>", variant: "icon", description: "Workout" }],
    text("w_n", P("/ui/routine"), { weight: 1 }), [{ id: "w_p", component: "Progress", value: P("/view/sxtoday"), max: 4000 }],
    [{ id: "w_r", component: "CheckBox", label: "Auto rest timer", value: P("/settings/autoRest") }],
    btn("w_set", "+ Set", "sx_w_set", { variant: "primary" }), [{ id: "w_d", component: "Divider" }],
    list("w_l", "/lifts", "w_row", { weight: 1 }), row("w_row", ["w_rn", "w_rk"]), text("w_rn", P("name"), { weight: 1, maxLines: 1 }), text("w_rk", fsx("${kg}×${reps}")),
    text("w_c", fsx("${/view/sxtoday} kg today"), { variant: "caption" }), btn("w_back", "Back", "sx_w_back"),
  ));
  u.actions = A;
  void icon;
  return app;
}
const fsx = (value: string) => F("formatString", { value });


// ---- family members -------------------------------------------------------------------------------------------------------------------
// Same lists and fields as the workspace app (copied from it, seed rows included); each member has its own few screens and actions.

const GRANTS: string[] = [];
const fsx2 = fsx;
const logSet = (d = "/draft") => ({
  op: "append", path: "/lifts", top: true,
  item: { name: P(`${d}/name`), date: F("today"), kg: P(`${d}/kg`), reps: P(`${d}/reps`), sets: 1, muscle: "", rpe: P(`${d}/rpe`), warm: P(`${d}/warm`),
    e1rm: F("round", { value: F("mul", { a: P(`${d}/kg`), b: F("add", { a: 1, b: F("div", { a: P(`${d}/reps`), b: 30 }) }) }), digits: 1 }), vol: F("mul", { a: P(`${d}/kg`), b: P(`${d}/reps`) }) },
});
const DRAFT = { name: "Bench press", kg: 60, reps: 5, rpe: 7, warm: false };
const setRow = (p: string) => flat(row(p, [`${p}_a`, `${p}_b`]), text(`${p}_a`, P("name"), { weight: 1, maxLines: 1 }), text(`${p}_b`, fsx2("${kg} kg × ${reps}"), { variant: "caption" }));
const setForm = (p: string, rpe = false) => flat(
  field(`${p}_n`, "Exercise", "/draft/name"), field(`${p}_k`, "kg", "/draft/kg", "number", { weight: 1 }), field(`${p}_r`, "Reps", "/draft/reps", "number", { weight: 1 }),
  row(`${p}_kr`, [`${p}_k`, `${p}_r`]),
  ...(rpe ? [[{ id: `${p}_rpe`, component: "Slider", label: "RPE", min: 1, max: 10, steps: 9, value: P("/draft/rpe") }], [{ id: `${p}_w`, component: "CheckBox", label: "Warm-up set", value: P("/draft/warm") }]] : []),
  btn(`${p}_go`, "Log set", "log", { variant: "primary" }),
);
const ids = (p: string, rpe = false) => [`${p}_n`, `${p}_kr`, ...(rpe ? [`${p}_rpe`, `${p}_w`] : []), `${p}_go`];

export function fitnessFamily(base: J): Record<string, J> {
  const out: Record<string, J> = {};

  out["fitness-simple"] = member(base, {
    id: "fitness-simple", name: "Fitness Simple", description: "Log a set and see your week: one screen, big buttons.", icon: "arm-flex-outline", category: "Fitness",
    lists: ["lifts", "routines"], grants: GRANTS, rows: 8, ui: { draft: DRAFT },
    computed: { "/view/next": F("first", { value: F("sort", { list: P("/routines"), by: "order", desc: false }) }), "/view/n": F("count", { list: P("/lifts") }) },
    surfaces: [surface("home", ["h", "nx", "go", "f", "rl"],
      text("h", "# Today"), text("nx", fsx2("Next: ${/view/next/name} · ${/view/n} sets logged"), { variant: "caption" }), btn("go", "Start next workout", "start", { variant: "primary" }),
      col("f", ids("e")), setForm("e"), list("rl", "/lifts", "r_row", { weight: 1 }), setRow("r_row"))],
    actions: { log: [logSet(), { op: "toast", message: "Set logged" }], start: [{ op: "toast", message: "Workout started" }] },
  });

  const proTabs = [{ title: "Log", child: "t_log" }, { title: "Progress", child: "t_prog" }, { title: "Templates", child: "t_tpl" }];
  out["fitness-pro"] = member(base, {
    id: "fitness-pro", name: "Fitness Pro", description: "Every set with RPE and warm-ups, a rest timer, PRs and volume charts, workout templates.", icon: "dumbbell", category: "Fitness",
    lists: ["lifts", "routines", "body"], grants: ["notifications"], rows: 14, uses: ["data.group", "data.stats"],
    extraSeed: { sx: { byDay: seedStats(seedOf(base).lifts).byDay, prs: seedStats(seedOf(base).lifts).prs, stat: seedStats(seedOf(base).lifts).stat, tmp: {}, tpl: { name: "" } } },
    ui: { draft: DRAFT, ui: { end: "" } }, settings: { restSeconds: ["90"] },
    computed: { "/view/tpl": F("sort", { list: P("/routines"), by: "order", desc: false }) },
    surfaces: [surface("home", ["tabs"], [{ id: "tabs", component: "Tabs", tabs: proTabs }],
      col("t_log", ["lg_h", ...ids("e", true), "rest", "rest_r", "rl"]), text("lg_h", "# Log", {}), setForm("e", true),
      [{ id: "rest", component: "Countdown", label: F("if", { condition: F("isEmpty", { value: P("/ui/end") }), then: "Rest timer", else: "Rest left" }), to: P("/ui/end"), action: { event: { name: "rest_done" } } }],
      row("rest_r", ["rest_go", "rest_stop"]), btn("rest_go", "Rest", "rest_start", { variant: "primary" }), btn("rest_stop", "Stop", "rest_stop"), list("rl", "/lifts", "r_row", { weight: 1 }), setRow("r_row"),
      col("t_prog", ["ps", "pc", "prh", "prl", "refresh"]), row("ps", ["ps_v", "ps_b", "ps_n"]), stat("ps_v", "Volume kg", P("/sx/stat/sum")), stat("ps_b", "Biggest set kg", P("/sx/stat/max")), stat("ps_n", "Sets", P("/sx/stat/count")),
      [{ id: "pplot", component: "Plot", variant: "bar", title: "Volume by day (kg)", data: P("/sx/byDay"), labelKey: "key", valueKey: "value" }], card("pc", "pplot"),
      text("prh", "Personal records", { variant: "caption" }), list("prl", "/sx/prs", "pr_r"), row("pr_r", ["pr_n", "pr_v"]), text("pr_n", P("key"), { weight: 1 }), [{ id: "pr_v", component: "Badge", text: fsx2("${value} kg"), tone: "accent" }],
      btn("refresh", "Refresh with data tools", "refresh"),
      col("t_tpl", ["tl", "tn", "ts"]), list("tl", "/view/tpl", "tl_r", { weight: 1 }), row("tl_r", ["tl_n", "tl_go"]), text("tl_n", P("name"), { weight: 1 }), btn("tl_go", "Start", "start", { variant: "primary" }, { name: P("name") }),
      field("tn", "New template name", "/sx/tpl/name"), btn("ts", "Save as template", "tpl_save"))],
    actions: {
      log: [logSet(), { op: "if", when: F("gt", { a: P("/ui/auto"), b: 0 }), then: [{ op: "call", action: "rest_start", args: {} }] }, { op: "toast", message: "Set logged" }],
      rest_start: [{ op: "add", path: "/ui/end", value: F("addSeconds", { seconds: F("first", { value: P("/settings/restSeconds") }) }) }, { op: "native", name: "notify", args: { title: "Rest over", body: "Next set", at: P("/ui/end"), id: "rest" } }, { op: "native", name: "haptic" }],
      rest_stop: [{ op: "add", path: "/ui/end", value: "" }, { op: "native", name: "notify", args: { cancel: "rest" } }],
      rest_done: [{ op: "add", path: "/ui/end", value: "" }, { op: "native", name: "haptic" }, { op: "toast", message: "Rest over" }],
      refresh: [
        ...tool("data.group", { rows: P("/lifts"), by: "date", op: "sum", field: "vol" }, "/sx/byDay", []),
        ...tool("data.group", { rows: P("/lifts"), by: "name", op: "max", field: "e1rm" }, "/sx/prs", []),
        ...tool("data.stats", { rows: P("/lifts"), field: "vol" }, "/sx/stat", []),
      ],
      start: [{ op: "toast", message: "Workout started" }],
      tpl_save: [{ op: "append", path: "/routines", item: { name: P("/sx/tpl/name"), program: "Mine", order: F("add", { a: F("count", { list: P("/routines") }), b: 1 }), tag: "#mine", note: "" } }, { op: "add", path: "/sx/tpl/name", value: "" }],
    },
  });
  out["fitness-pro"].messages[0].createSurface.dataModel.ui.auto = 1;

  out["fitness-ai"] = member(base, {
    id: "fitness-ai", name: "Fitness Assistant", description: "Say what you lifted in your own words; it writes the sets. Ask about your progress.", icon: "creation", category: "Fitness",
    lists: ["lifts", "sessions"], grants: [...GRANTS, "ai"], rows: 8, ui: { ui: { q: "", answer: "", parsed: {}, busy: false } },
    surfaces: [surface("home", ["h", "q", "row", "ans", "rl"],
      text("h", "# What did you do?"), field("q", "e.g. bench 60 kg 5 reps, or: how is my squat going?", "/ui/q", "longText", { action: { event: { name: "say" } } }),
      row("row", ["b_log", "b_ask"]), btn("b_log", "Log it", "say", { variant: "primary" }), btn("b_ask", "Ask", "ask"),
      text("ans", P("/ui/answer")), list("rl", "/lifts", "r_row", { weight: 1 }), setRow("r_row"))],
    actions: {
      say: [
        { op: "ask", prompt: F("formatString", { value: "Turn this into one JSON object with name (exercise), kg, reps, rpe and nothing else: ${/ui/q}" }), into: "/ui/parsed", json: true },
        { op: "if", when: F("isEmpty", { value: P("/ui/parsed/name") }), then: [{ op: "toast", message: "I couldn't read a set in that" }], else: [
          { op: "append", path: "/lifts", top: true, item: { name: P("/ui/parsed/name"), date: F("today"), kg: P("/ui/parsed/kg"), reps: P("/ui/parsed/reps"), sets: 1, muscle: "", rpe: P("/ui/parsed/rpe"), warm: false, e1rm: F("mul", { a: P("/ui/parsed/kg"), b: 1.1 }), vol: F("mul", { a: P("/ui/parsed/kg"), b: P("/ui/parsed/reps") }) } },
          { op: "add", path: "/ui/q", value: "" }, { op: "toast", message: "Set logged" }] },
      ],
      ask: [{ op: "ask", prompt: F("formatString", { value: "You are a strength coach. In two sentences answer: ${/ui/q}. The last logged lifts are in the app; keep it practical." }), into: "/ui/answer" }],
    },
  });

  out["fitness-glance"] = member(base, {
    id: "fitness-glance", name: "Fitness Glance", description: "Today's volume and streak at a glance, on the home screen and the watch; one tap adds a set.", icon: "watch-variant", category: "Fitness",
    lists: ["lifts", "sessions"], grants: GRANTS, rows: 10, ui: { ui: { routine: "Push" } },
    computed: {
      "/view/today": F("count", { list: P("/lifts"), where: { date: F("today") } }), "/view/vol": F("sum", { list: F("filter", { list: P("/lifts"), where: { date: F("today") } }), field: "vol" }),
      "/view/days": F("count", { list: P("/sessions") }),
    },
    widget: [{ label: "Sets today", value: "/view/today" }, { label: "Volume kg", value: "/view/vol", of: "/goal" }, { label: "Workouts", value: "/view/days" }],
    surfaces: [surface("home", ["g_h", "g_r", "g_p", "g_s", "g_d", "g_set", "g_l"],
      text("g_h", "# Today"), [{ id: "g_r", component: "Ring", value: P("/view/vol"), max: P("/goal"), label: "kg", size: 120 }], [{ id: "g_p", component: "Progress", value: P("/view/vol"), max: P("/goal") }],
      text("g_s", fsx2("${/view/today} sets · ${/view/days} workouts"), { variant: "caption" }), [{ id: "g_d", component: "Divider" }], btn("g_set", "+ Set", "set", { variant: "primary" }),
      list("g_l", "/lifts", "g_row", { weight: 1 }), row("g_row", ["g_rn", "g_rk"]), text("g_rn", P("name"), { weight: 1, maxLines: 1 }), text("g_rk", fsx2("${kg}×${reps}")))],
    actions: { set: [logSet("/draft"), { op: "toast", message: "Set added" }] },
    extraSeed: { goal: 4000, draft: DRAFT },
  });

  out["fitness-shared"] = member(base, {
    id: "fitness-shared", name: "Fitness Together", description: "A live weekly challenge with friends: invite them, post your week, watch the board move.", icon: "trophy-outline", category: "Fitness",
    lists: ["lifts", "rank"], grants: GRANTS, shares: ["rank"], rows: 8, ui: { sx: { ch: { name: "December volume challenge", goal: 4000 } } },
    computed: { "/view/rank": F("sort", { list: P("/rank"), by: "pts", desc: true }), "/view/me": F("sum", { list: F("filter", { list: P("/rank"), where: { me: true } }), field: "pts" }) },
    surfaces: [surface("home", ["h", "cn", "cr", "cl", "cb"],
      text("h", "# Challenge"), text("cn", P("/sx/ch/name"), { variant: "caption" }), [{ id: "cr", component: "Ring", value: P("/view/me"), max: P("/sx/ch/goal"), label: "pts", size: 120 }],
      list("cl", "/view/rank", "cl_r"), row("cl_r", ["cl_n", "cl_p"]), text("cl_n", P("name"), { weight: 1 }), [{ id: "cl_p", component: "Badge", text: fsx2("${pts} pts"), tone: "accent" }],
      row("cb", ["cb_i", "cb_p"]), btn("cb_i", "Invite friends", "invite", { variant: "primary" }), btn("cb_p", "Post my week", "post"))],
    actions: {
      invite: [{ op: "native", name: "invite" }],
      post: [{ op: "merge", path: "/rank", id: "r1", with: { pts: F("round", { value: F("div", { a: F("sum", { list: P("/lifts"), field: "vol" }), b: 10 }), digits: 0 }), week: F("today") } }, { op: "toast", message: "Posted to the challenge" }],
    },
  });
  return out;
}
