// SC6: the Automations showcase app: rules (trigger -> steps), history, dry run, undo, and what each rule may touch in plain words.
//   npx tsx scripts/showcase/automations.mts      writes apps/automations*.utopia.json (the app and five family members) and their demo tracks
// The rules are the Workflows app's rules as words (packages/runner/flows.ts, ADR 0078 level 4); nothing here touches the core.
import { schemaUrl } from "../../src/brand";
import { mkdirSync, writeFileSync } from "node:fs";
import { F, P, btn, card, col, field, flat, iconBtn, list, member, notionList, row, save, screen, stat, surface, text, type J } from "./kit.mts";

const CAT = "https://utopia.dev/catalog/v1";
// One rule per kind of trigger the engine knows: [name, when, detail, then, permissions in words]
const RULES: [string, string, string, string, string][] = [
  ["Morning briefing", "time", "Every day at 08:00", "Notify with today's list", "Sends you a notification"],
  ["Every 15 minutes check", "time_pattern", "Every 15 minutes", "Refresh the inbox count", "Reads your inbox list"],
  ["Home arrival", "place", "When you arrive home (100 m)", "Run Home mode", "Uses your location while on; phones only"],
  ["Low battery", "battery", "Battery below 20%", "Turn on Saver mode", "Reads the battery level"],
  ["Back online", "network", "You go online", "Sync pending lists", "Reads the connection type"],
  ["New task added", "added", "A task is added to Tasks", "Add it to Today", "Reads Tasks, writes Today"],
  ["Task finished", "changed", "A task is marked done", "Log it in History", "Reads Tasks, writes History"],
  ["Task removed", "removed", "A task is deleted", "Keep a copy in the bin", "Reads Tasks, writes the bin"],
  ["New email from the shop", "connector", "A new message shows up in Mail", "Add it to Orders", "Reads Mail through your connector"],
  ["Doorbell hook", "webhook", "A message arrives at your hook address", "Notify and say it aloud", "Listens on your relay; sends a notification"],
  ["Rain tomorrow", "template", "Weather says rain is above 60%", "Tell me to take an umbrella (AI writes the text)", "Asks the AI; reads the weather connector"],
];
const WHENS = [...new Set(RULES.map((r) => r[1]))];
const LABEL: Record<string, string> = { time: "At a time", time_pattern: "Every few minutes", place: "A place", battery: "Battery", network: "Network", added: "Item added", changed: "Item changed", removed: "Item removed", connector: "New from a service", webhook: "A webhook", template: "My own check" };
const ev = (k: string) => P(`/$event/${k}`);
const sf = (value: string) => F("formatString", { value });
const items = RULES.map(([name, when, detail, then, perms], i) => ({ id: `r${i + 1}`, name, when, detail, then, perms, enabled: i < 3, runs: i < 3 ? 4 - i : 0 }));
const hist = [
  { id: "h1", at: "2026-12-15", rule: "Morning briefing", kind: "ran", result: "Sent 1 notification", undone: false },
  { id: "h2", at: "2026-12-14", rule: "Home arrival", kind: "dry run", result: "Would run Home mode; nothing changed", undone: false },
  { id: "h3", at: "2026-12-14", rule: "Morning briefing", kind: "ran", result: "Sent 1 notification", undone: true },
];
const rl = notionList({ name: ["string", "title"], when: ["string", "select"], detail: ["string", "rich_text"], then: ["string", "rich_text"], perms: ["string", "rich_text"], enabled: ["boolean", "checkbox"], runs: ["number", "number"] });
const hl = notionList({ rule: ["string", "title"], at: ["string", "date"], kind: ["string", "select"], result: ["string", "rich_text"], undone: ["boolean", "checkbox"] });

/** A log line: one history row for the rule at `/$event`; `kind` ran, dry run or undone. */
const logRow = (kind: string, result: unknown): J => ({ op: "append", path: "/history", top: true, item: { at: F("today"), rule: ev("name"), kind, result, undone: false } });
const actions: Record<string, J[]> = {
  new_rule: [{ op: "add", path: "/ui/draft", value: { name: "", when: ["time"], detail: "", then: "" } }, { op: "go", screen: "new" }],
  save_rule: [{ op: "if", when: F("isEmpty", { value: P("/ui/draft/name") }), then: [{ op: "toast", message: "Name the rule first" }], else: [
    { op: "append", path: "/rules", top: true, item: { name: P("/ui/draft/name"), when: F("first", { value: P("/ui/draft/when") }), detail: P("/ui/draft/detail"), then: P("/ui/draft/then"), perms: "Asks you first: new rules wait for your OK", enabled: false, runs: 0 } },
    { op: "back", value: true }, { op: "toast", message: "Rule saved, off until you turn it on" }] }],
  // on/off: a rule you turn on is reviewed first (ADR 0065), shown in plain words
  switch_rule: [{ op: "merge", path: "/rules", id: ev("id"), with: { enabled: F("not", { value: ev("enabled") }) } }, { op: "toast", message: sf("${/$event/name}: ${/$event/perms}") }],
  // dry run: say what would happen and change nothing (the rule's own words)
  dry_run: [{ op: "add", path: "/ui/plan", value: sf("If this ran now: ${/$event/then}. It would: ${/$event/perms}. Nothing has changed.") }, logRow("dry run", "Would run; nothing changed"), { op: "go", screen: "dry" }],
  // run now: counts the run, logs it, and keeps what it changed so Undo can put it back
  run_now: [{ op: "merge", path: "/rules", id: ev("id"), with: { runs: F("add", { a: ev("runs"), b: 1 }) } }, { op: "increment", path: "/ui/ran" }, { op: "add", path: "/ui/last", value: ev("name") }, logRow("ran", sf("Done: ${/$event/then}")), { op: "native", name: "notify", args: { title: sf("${/$event/name} ran") } }, { op: "native", name: "haptic" }, { op: "call", action: "call_hook", args: { name: ev("name") } }],
  undo_last: [{ op: "if", when: F("isEmpty", { value: P("/ui/last") }), then: [{ op: "toast", message: "Nothing to undo" }], else: [{ op: "append", path: "/history", top: true, item: { at: F("today"), rule: P("/ui/last"), kind: "undone", result: "Put back what the last run changed", undone: true } }, { op: "increment", path: "/ui/ran", by: -1 }, { op: "add", path: "/ui/last", value: "" }, { op: "toast", message: "Last run undone" }] }],
  drop_rule: [{ op: "remove-item", path: "/rules", id: ev("id") }, { op: "toast", message: "Rule removed" }],
  up: [{ op: "reorder", path: "/rules", id: ev("id"), by: -1 }],
  down: [{ op: "reorder", path: "/rules", id: ev("id"), by: 1 }],
  show_more: [{ op: "toggle", path: "/ui/more" }],
  // the AI step: the gateway writes the step's text from the rule; the person reads it before it is saved
  ai_step: [{ op: "ask", prompt: sf("Write one short step for an automation named \"${/ui/draft/name}\" that starts \"${/ui/draft/detail}\". One sentence, plain words."), into: "/ui/draft/then" }],
  // words for what a draft would touch, from its trigger and step
  words: [{ op: "if", when: P("/ui/draft/name"), then: [{ op: "script", body: "var w = String(args.when || ''), t = String(args.then || '').toLowerCase(), p = [];\nif (w === 'place') p.push('your location (phones only)'); if (w === 'webhook') p.push('your relay'); if (w === 'connector' || w === 'template') p.push('a connected service');\nif (/notif|tell|say/.test(t)) p.push('send you a notification'); if (/add|log|keep/.test(t)) p.push('write to a list');\nreturn p.length ? 'It would use: ' + p.join(', ') + '.' : 'It only reads and writes this app.';", args: { when: F("first", { value: P("/ui/draft/when") }), then: P("/ui/draft/then") }, into: "/ui/said" }], else: [{ op: "toast", message: "Name the rule first" }] }],
  // Siri, Shortcuts, Assistant and the car call these by name (actions with no screen needed)
  daily_check: [{ op: "merge", path: "/rules", id: ev("id"), with: { runs: F("add", { a: ev("runs"), b: 1 }) } }, { op: "append", path: "/history", top: true, item: { at: F("today"), rule: ev("name"), kind: "ran", result: "Started by voice or Shortcuts", undone: false } }],
  pause_all: [{ op: "each", in: P("/rules"), do: [{ op: "merge", path: "/rules", id: ev("item/id"), with: { enabled: false } }] }, { op: "toast", message: "Every rule paused" }],
  // a step that calls the person's own connector (an outside service, set up once in Settings)
  call_hook: [{ op: "native", name: "connector", args: { use: "hook.ping", message: sf("${/$event/name} ran") } }],
};

/** A rule's list row: its words, then only the buttons asked for (run, dry, order, rm), so a family member can show fewer. Ids start with `rr`. */
const ruleItem = (keep: ("run" | "dry" | "order" | "rm")[] = ["run", "dry", "order", "rm"], sw = true): J[] => {
  const k = (x: string) => (keep as string[]).includes(x), b1 = [k("run") && "rr_run", k("dry") && "rr_dry"].filter(Boolean) as string[], b2 = [k("order") && "rr_up", k("order") && "rr_dn", k("rm") && "rr_rm"].filter(Boolean) as string[];
  return [
    ...row("rr", sw ? ["rr_c", "rr_sw"] : ["rr_c"], { align: "center" }),
    ...col("rr_c", ["rr_n", "rr_d", "rr_p", ...(b1.length ? ["rr_b"] : []), ...(b2.length ? ["rr_b2"] : [])], { weight: 1 }),
    ...text("rr_n", P("name")), ...text("rr_d", P("detail"), { variant: "caption" }), ...text("rr_p", P("perms"), { variant: "caption" }),
    ...(sw ? [...text("rr_swt", F("if", { condition: P("enabled"), then: "On", else: "Off" })), { id: "rr_sw", component: "Button", child: "rr_swt", variant: "borderless", action: { event: { name: "switch_rule", context: { id: P("id"), name: P("name"), perms: P("perms"), enabled: P("enabled") } } } }] : []),
    ...(b1.length ? row("rr_b", b1, { align: "center" }) : []), ...(b2.length ? row("rr_b2", b2, { align: "center" }) : []),
    ...(k("run") ? btn("rr_run", "Run now", "run_now", {}, { id: P("id"), name: P("name"), then: P("then"), runs: P("runs") }) : []),
    ...(k("dry") ? btn("rr_dry", "Dry run", "dry_run", {}, { name: P("name"), then: P("then"), perms: P("perms") }) : []),
    ...(k("order") ? [...iconBtn("rr_up", "arrow-up", "up", "Move up", { action: { event: { name: "up", context: { id: P("id") } } } }), ...iconBtn("rr_dn", "arrow-down", "down", "Move down", { action: { event: { name: "down", context: { id: P("id") } } } })] : []),
    ...(k("rm") ? iconBtn("rr_rm", "delete-outline", "drop_rule", "Delete rule", { action: { event: { name: "drop_rule", context: { id: P("id") } } } }) : []),
  ];
};
const ruleRow = ruleItem();
const histRow = flat(row("hr", ["hr_c", "hr_k"]), col("hr_c", ["hr_n", "hr_r"], { weight: 1 }), text("hr_n", sf("${rule} · ${at}")), text("hr_r", P("result"), { variant: "caption" }), text("hr_k", P("kind"), { variant: "caption" }));

export function app(): J {
  const home = surface("home", ["h", "stats", "bar", "rules"],
    text("h", "# Automations"),
    row("stats", ["s_on", "s_ran", "s_last"]), stat("s_on", "Rules on", P("/view/on"), "of all your rules"), stat("s_ran", "Runs today", P("/ui/ran")), stat("s_last", "Last run", P("/ui/last")),
    row("bar", ["b_new", "b_hist", "b_undo", "b_stop", "b_more"]), btn("b_new", "New rule", "new_rule", { variant: "primary" }), btn("b_hist", "History", "show_history"), btn("b_undo", "Undo last run", "undo_last"), btn("b_stop", "Pause all", "pause_all"), btn("b_more", "Details", "show_more"),
    list("rules", "/rules", "rr", { tap: false }), ruleRow);
  const newRule = screen("new", "New rule", ["name", "when", "detail", "then", "ai", "words", "said", "save"],
    field("name", "Name", "/ui/draft/name"),
    { id: "when", component: "ChoicePicker", label: "When", displayStyle: "chips", variant: "mutuallyExclusive", value: P("/ui/draft/when"), options: WHENS.map((w) => ({ label: LABEL[w], value: w })) },
    field("detail", "Starts when (in words)", "/ui/draft/detail"), field("then", "Then do", "/ui/draft/then"),
    btn("ai", "Write the step with AI", "ai_step"), btn("words", "What will it touch?", "words"), text("said", P("/ui/said"), { variant: "caption" }), btn("save", "Save, off until I turn it on", "save_rule", { variant: "primary" }));
  const history = screen("history", "History", ["hl"], list("hl", "/history", "hr", { tap: false }), histRow);
  const dry = screen("dry", "Dry run", ["plan"], text("plan", P("/ui/plan")));
  actions.show_history = [{ op: "go", screen: "history" }];
  const dm = { rules: items, history: hist, ui: { draft: { name: "", when: ["time"], detail: "", then: "" }, plan: "", said: "", last: "", ran: 1, more: false } };
  home.createSurface.dataModel = dm;
  return {
    $schema: schemaUrl(), spec: "2", name: "Automations",
    description: "When something happens (a time, a place, the battery, an app's data, a connector, a webhook, your voice), do steps across your apps. Every rule is shown in plain words, can be dry-run, logged and undone.",
    messages: [home, history, newRule, dry],
    utopia: {
      id: "automations", icon: "robot-outline", color: "#7c3aed", category: "Tools",
      permissions: { grants: ["notifications", "ai", "flows", "web"], connectors: [{ id: "hook", name: "My webhook", base: "ask", auth: { type: "none" }, ops: { ping: { method: "POST", path: "/", body: "{message}" } } }] },
      keys: { n: { action: "new_rule", label: "New rule" }, u: { action: "undo_last", label: "Undo last run" }, h: { action: "show_history", label: "History" } },
      triggers: { schedule: [{ run: "daily_check", rrule: "FREQ=DAILY;BYHOUR=8;BYMINUTE=0" }], events: ["workflows.run", "tasks.*"] },
      data: { computed: { "/view/on": F("count", { list: P("/rules"), where: { enabled: true } }), "/view/n": F("length", { value: P("/rules") }) }, schema: { type: "object", properties: { rules: rl, history: hl } } },
      actions,
      widget: [{ label: "Rules on", value: "/view/on", of: "/view/n" }],
    },
  };
}
// ---- the family: real variants (different screens and actions over the same two lists), each a small member of the flagship ----------------------------------------------------
const pick = (...names: string[]) => Object.fromEntries(names.map((n) => [n, actions[n]]));
const UI = { draft: { name: "", when: ["time"], detail: "", then: "" }, plan: "", said: "", last: "", ran: 1, more: false, say: "", kindSel: ["all"] };
const mk = (base: J, o: { id: string; name: string; description: string; icon: string; grants: string[]; surfaces: J[]; actions: Record<string, J[]> } & Partial<Parameters<typeof member>[1]>): J =>
  member(base, { category: "Tools", lists: ["rules", "history"], rows: 11, ui: { ui: UI }, computed: { "/view/on": F("count", { list: P("/rules"), where: { enabled: true } }), "/view/n": F("length", { value: P("/rules") }) }, ...o });
export function family(main: J): Record<string, J> {
  const out: Record<string, J> = { automations: main };
  const bar = (id: string, ...bs: [string, string, string?][]) => flat(row(id, bs.map((b) => b[0])), ...bs.map(([i, l, e, v]) => btn(i, l, e ?? i, v ? { variant: v } : {})));
  // Simple: only the rules, each with On/Off and Run now
  out["automations-simple"] = mk(main, { id: "automations-simple", name: "Automations Simple", description: "Your rules, each with On or Off and Run now.", icon: "toggle-switch-outline", grants: ["notifications", "web"],
    surfaces: [surface("home", ["h", "rules"], text("h", "# My rules"), list("rules", "/rules", "rr", { tap: false }), ruleItem(["run"]))], actions: pick("switch_rule", "run_now", "call_hook"), widget: undefined });
  // Pro: every screen of the flagship, plus a history you filter by what happened
  const kinds = ["all", "ran", "dry run", "undone"];
  out["automations-pro"] = mk(main, { id: "automations-pro", name: "Automations Pro", description: "All rules, dry runs, undo, and a history you can filter by what happened.", icon: "robot-industrial-outline", grants: ["notifications", "ai", "web"],
    computed: { "/view/on": F("count", { list: P("/rules"), where: { enabled: true } }), "/view/n": F("length", { value: P("/rules") }), "/view/hist": F("if", { condition: F("eq", { a: F("first", { value: P("/ui/kindSel") }), b: "all" }), then: P("/history"), else: F("filter", { list: P("/history"), where: { kind: F("first", { value: P("/ui/kindSel") }) } }) }) },
    surfaces: [surface("home", ["h", "stats", "bar", "rules"], text("h", "# Automations Pro"), row("stats", ["s_on", "s_n"]), stat("s_on", "Rules on", P("/view/on")), stat("s_n", "Rules", P("/view/n")),
      bar("bar", ["b_new", "New rule", "new_rule", "primary"], ["b_hist", "History", "show_history"], ["b_stop", "Pause all", "pause_all"], ["b_undo", "Undo last run", "undo_last"]), list("rules", "/rules", "rr", { tap: false }), ruleRow),
      screen("history", "History", ["kf", "hl"], { id: "kf", component: "ChoicePicker", label: "Show", displayStyle: "chips", variant: "mutuallyExclusive", value: P("/ui/kindSel"), options: kinds.map((k) => ({ label: k, value: k })) }, list("hl", "/view/hist", "hr", { tap: false }), histRow),
      screen("new", "New rule", ["name", "when", "detail", "then", "ai", "save"], field("name", "Name", "/ui/draft/name"), main.messages[2].createSurface.components.find((c: J) => c.id === "when"), field("detail", "Starts when (in words)", "/ui/draft/detail"), field("then", "Then do", "/ui/draft/then"), btn("ai", "Write the step with AI", "ai_step"), btn("save", "Save, off until I turn it on", "save_rule", { variant: "primary" })),
      screen("dry", "Dry run", ["plan"], text("plan", P("/ui/plan")))],
    actions: { ...pick("new_rule", "save_rule", "switch_rule", "dry_run", "run_now", "undo_last", "drop_rule", "up", "down", "ai_step", "pause_all", "call_hook"), show_history: actions.show_history } });
  // Assistant: one box; say what you want, the AI drafts the step, you save it off
  out["automations-ai"] = mk(main, { id: "automations-ai", name: "Automations Assistant", description: "Say what should happen; the AI drafts the rule, you save it, it waits off.", icon: "creation", grants: ["ai"],
    surfaces: [surface("home", ["h", "q", "go", "draft", "save", "rules"], text("h", "# What should happen?"), field("q", "e.g. every morning tell me the weather", "/ui/say", "longText"), btn("go", "Draft the rule", "draft_ai", { variant: "primary" }),
      text("draft", F("if", { condition: F("isEmpty", { value: P("/ui/draft/then") }), then: "", else: sf("Draft: ${/ui/draft/then}") }), { variant: "caption" }), btn("save", "Save it (off until you turn it on)", "save_draft"), list("rules", "/rules", "rr", { tap: false }), ruleItem([], true))],
    actions: { ...pick("switch_rule"), draft_ai: [{ op: "ask", prompt: sf("Turn this wish into one automation. Reply with only one short sentence of what it does, plain words: ${/ui/say}"), into: "/ui/draft/then" }, { op: "add", path: "/ui/draft/name", value: P("/ui/say") }],
      save_draft: [{ op: "if", when: F("isEmpty", { value: P("/ui/draft/then") }), then: [{ op: "toast", message: "Draft it first" }], else: [{ op: "append", path: "/rules", top: true, item: { name: P("/ui/say"), when: "time", detail: "As you said", then: P("/ui/draft/then"), perms: "Asks you first: new rules wait for your OK", enabled: false, runs: 0 } }, { op: "toast", message: "Saved, off until you turn it on" }] }] } });
  // Glance: numbers, the widget, one-tap undo and pause
  out["automations-glance"] = mk(main, { id: "automations-glance", name: "Automations Glance", description: "Rules on, runs today, and one tap to undo or pause.", icon: "watch-variant", grants: [], widget: [{ label: "Rules on", value: "/view/on", of: "/view/n" }],
    surfaces: [surface("home", ["s", "bar", "hl"], row("s", ["s_on", "s_ran"]), stat("s_on", "Rules on", P("/view/on"), "of all your rules"), stat("s_ran", "Runs today", P("/ui/ran")), bar("bar", ["b_undo", "Undo last run", "undo_last"], ["b_stop", "Pause all", "pause_all"]), list("hl", "/history", "hr", { tap: false }), histRow)],
    actions: pick("undo_last", "pause_all") });
  // Together: a shared rule book; anyone can run a rule, the log is for everyone
  out["automations-shared"] = mk(main, { id: "automations-shared", name: "Automations Together", description: "A shared rule book: invite the household, anyone can run a rule, everyone sees the log.", icon: "account-group-outline", grants: ["notifications", "web"], shares: ["rules", "history"],
    surfaces: [surface("home", ["h", "inv", "rules", "hh", "hl"], text("h", "# Our rules"), btn("inv", "Invite", "invite", { variant: "primary" }), list("rules", "/rules", "rr", { tap: false }), ruleItem(["run"], false), text("hh", "Log", { variant: "caption" }), list("hl", "/history", "hr", { tap: false }), histRow)],
    actions: { invite: [{ op: "native", name: "invite" }], ...pick("run_now", "call_hook") } });
  for (const id of ["automations-simple", "automations-pro", "automations-shared"]) out[id].utopia.permissions.connectors = main.utopia.permissions.connectors; // their Run now calls the webhook step
  return out;
}
export const build = (): Record<string, J> => family(app());
if (process.argv[1]?.endsWith("automations.mts")) {
  for (const [id, a] of Object.entries(build())) save(id, a);
  mkdirSync("apps/demos", { recursive: true });
  const cap = (t: string) => ({ do: "caption", text: t }), hi = (label: string) => ({ do: "highlight", target: { label } }), tap = (label: string) => ({ do: "tap", target: { label } });
  const T: Record<string, J[]> = {
    automations: [cap("Automations: when something happens, do steps across your apps."), hi("Rules on"), tap("Dry run"), cap("A dry run says what would happen and changes nothing."), tap("Run now"), cap("Every run is logged."), tap("Undo last run"), cap("And can be undone."), tap("History"), cap("That is Automations.")],
    "automations-simple": [cap("Automations Simple: your rules."), hi("Run now"), cap("Turn a rule On or Off, or run it now.")],
    "automations-pro": [cap("Automations Pro: every rule, dry run and undo."), hi("History"), tap("History"), cap("Filter the history by what happened.")],
    "automations-ai": [cap("Automations Assistant: one box."), hi("Draft the rule"), cap("Say what should happen; the AI drafts it and it waits off.")],
    "automations-glance": [cap("Automations Glance: rules on and runs today."), hi("Undo last run"), cap("One tap to undo or pause.")],
    "automations-shared": [cap("Automations Together: a shared rule book."), hi("Invite"), cap("Invite the household; anyone can run a rule.")],
  };
  for (const id of Object.keys(build())) writeFileSync(`apps/demos/${id}.demo.json`, JSON.stringify({ version: 1, title: `${id} tour`, steps: T[id] }, null, 1) + "\n");
  console.log("wrote", Object.keys(build()).length, "apps");
}
void CAT; void card; void stat;
