// Workspace showcase (SC1): the Notion-style app is the Notes app (Tiptap editor, databases, formulas, synced blocks, templates, ADR 0073) plus five
// template databases (tasks, calendar, people, money, documents) with a board, a time grid, charts, import/export and sharing; five family members are small screens over the same lists.
import { link, schemaUrl } from "@utopia/util/brand";
import { F, P, btn, card, col, field, flat, list, member, notionList, putSurface, row, screen, seedOf, stat, surface, text, uniq, type J } from "./kit.mts";

const fsx = (value: string) => F("formatString", { value });
const GRANTS = ["share", "files", "calendar", "contacts", "microphone"];
const NEW = ["tasks", "events", "people", "ledger"] as const;
const TASKS = [
  { id: "k1", title: "Plan the launch", stage: "Doing", owner: "Ana", due: "2026-12-18", priority: "High", points: 3 },
  { id: "k2", title: "Write the release notes", stage: "Todo", owner: "Raj", due: "2026-12-20", priority: "Medium", points: 2 },
  { id: "k3", title: "Book the venue", stage: "Done", owner: "Mei", due: "2026-12-10", priority: "Low", points: 1 },
  { id: "k4", title: "Send invites", stage: "Todo", owner: "Ana", due: "2026-12-19", priority: "High", points: 1 },
];
const EVENTS = [
  { id: "e1", title: "Team stand-up", date: "2026-12-16", time: "09:30", mins: 30, place: "Room 2", notes: "Daily sync" },
  { id: "e2", title: "Launch review", date: "2026-12-17", time: "14:00", mins: 60, place: "Main hall", notes: "Bring the plan" },
  { id: "e3", title: "Dinner with the team", date: "2026-12-18", time: "19:00", mins: 120, place: "Harbour Grill", notes: "" },
];
const PEOPLE = [
  { id: "c1", name: "Ana Torres", phone: "+1 555 0101", email: "ana@example.com", company: "Studio Nine", notes: "Design lead" },
  { id: "c2", name: "Raj Patel", phone: "+1 555 0102", email: "raj@example.com", company: "Studio Nine", notes: "Engineering" },
  { id: "c3", name: "Mei Chen", phone: "+1 555 0103", email: "mei@example.com", company: "Harbour Grill", notes: "Venue contact" },
];
const LEDGER = [
  { id: "m1", name: "Client retainer", amount: 2400, kind: "Income", cat: "Work", date: "2026-12-01" },
  { id: "m2", name: "Venue deposit", amount: 600, kind: "Expense", cat: "Events", date: "2026-12-05" },
  { id: "m3", name: "Software", amount: 90, kind: "Expense", cat: "Tools", date: "2026-12-06" },
  { id: "m4", name: "Printing", amount: 45, kind: "Expense", cat: "Events", date: "2026-12-09" },
];
const COLUMNS = ["Todo", "Doing", "Done"].map((n) => ({ name: n, label: n, value: n }));
const SCHEMA = {
  tasks: notionList({ title: ["string", "title"], stage: ["string", "select"], owner: ["string", "rich_text"], due: ["string", "date"], priority: ["string", "select"], points: ["number", "number"] }),
  events: notionList({ title: ["string", "title"], date: ["string", "date"], time: ["string", "rich_text"], mins: ["number", "number"], place: ["string", "rich_text"], notes: ["string", "rich_text"] }),
  people: notionList({ name: ["string", "title"], phone: ["string", "rich_text"], email: ["string", "rich_text"], company: ["string", "select"], notes: ["string", "rich_text"] }),
  ledger: notionList({ name: ["string", "title"], amount: ["number", "number"], kind: ["string", "select"], cat: ["string", "select"], date: ["string", "date"] }),
};
const SEED = { tasks: TASKS, events: EVENTS, people: PEOPLE, ledger: LEDGER };
const ev = (k: string) => P(`/$event/${k}`);
const cb = (name: string, ctx?: J) => ({ event: { name, ...(ctx ? { context: ctx } : {}) } });
/** A row button whose context carries the row id. */
const rowBtn = (id: string, label: string, event: string, o: J = {}): J[] => [{ id: `${id}_t`, component: "Text", text: label }, { id, component: "Button", child: `${id}_t`, action: cb(event, { id: P("id") }), variant: "borderless", ...o }];
const hdr = (id: string, t: string) => text(id, t, { variant: "caption" });

/** The Workspace app: five template databases and their screens. Notes stays its own app (one editor to maintain); the hub opens it by link. */
export function workspaceApp(): J {
  const app: J = {
    $schema: schemaUrl(), spec: "2", name: "Workspace", messages: [],
    description: "Tasks, a calendar, people and money in one place, with Notes one tap away: databases, views, formulas, import, export and sharing.",
    utopia: { id: "workspace", icon: "view-dashboard-outline", color: "#6d5bd0", category: "Tools", permissions: { grants: [...GRANTS, "web"], hosts: ["utopia.dev"] }, data: { schema: { type: "object", properties: { ...SCHEMA } }, computed: {} }, actions: {}, widget: [], triggers: {} },
  };
  const u = app.utopia;
  putSurface(app, surface("home", ["wh", "wsr", "wl", "wn_h", "wn"],
    text("wh", "# Workspace"),
    row("wsr", ["ws_a", "ws_b", "ws_c"]), stat("ws_a", "Open tasks", P("/view/ws/open")), [{ id: "ws_b", component: "Stat", label: "Net", value: P("/view/ws/net"), currency: "auto" }], stat("ws_c", "People", F("length", { value: P("/people") })),
    list("wl", "/ws/tiles", "wl_r"), card("wl_r", "wl_b"),
    [{ id: "wl_b", component: "Button", child: "wl_c", action: cb("ws_open", { to: P("to") }), variant: "borderless", "@accessibility": { label: P("label") } }],
    col("wl_c", ["wl_l", "wl_n"]), text("wl_l", P("label")), text("wl_n", P("note"), { variant: "caption" }),
    text("wn_h", "Recent notes, from the Notes app", { variant: "caption" }), list("wn", "/view/ws/notes", "wn_r"), row("wn_r", ["wn_i", "wn_t"]), text("wn_i", P("icon")), text("wn_t", P("title"), { weight: 1 }),
  ));
  app.messages[0].createSurface.dataModel = {};
  Object.assign(seedOf(app), structuredClone(SEED), { columns: COLUMNS, ws: { doc: "", heard: "", edit: false, tmp: {}, picked: {}, contact: {}, found: [], files: [], span: ["3"], t: { title: "", owner: "", due: "" }, e: { title: "", date: "", time: "09:00", place: "" }, m: { name: "", amount: 0, kind: ["Expense"], cat: "" }, tiles: [
    { id: "t_tasks", label: "Tasks", to: "ws_tasks", note: "Board, owners, due dates" }, { id: "t_cal", label: "Calendar", to: "ws_cal", note: "Day, 3-day and week views, phone calendar, .ics" }, { id: "t_people", label: "People", to: "ws_people", note: "Contacts, calls, QR card" },
    { id: "t_money", label: "Money", to: "ws_money", note: "Totals and spending chart" }, { id: "t_share", label: "Share and import", to: "ws_share", note: "PDF, email, QR, files" }] } });
  u.data.shares = [...NEW];
  u.data.uses = ["notes/pages", "data.group", "data.stats"]; // Notes stays its own app: its pages are read, not copied
  u.data.computed = {
    "/view/ws/open": F("sub", { a: F("length", { value: P("/tasks") }), b: F("count", { list: P("/tasks"), where: { stage: "Done" } }) }), "/view/ws/byStage": F("groupCount", { list: P("/tasks"), field: "stage" }),
    "/view/ws/byCat": F("groupSum", { list: F("filter", { list: P("/ledger"), where: { kind: "Expense" } }), by: "cat", field: "amount" }),
    "/view/ws/in": F("sum", { list: F("filter", { list: P("/ledger"), where: { kind: "Income" } }), field: "amount" }),
    "/view/ws/out": F("sum", { list: F("filter", { list: P("/ledger"), where: { kind: "Expense" } }), field: "amount" }),
    "/view/ws/net": F("sub", { a: P("/view/ws/in"), b: P("/view/ws/out") }),
    "/view/ws/notes": F("take", { list: F("sort", { list: P("/$apps/notes/pages"), by: "updated", desc: true }), n: 3 }),
    "/view/ws/people": F("length", { value: P("/people") }),
    "/view/ws/ics": F("writeIcs", { list: P("/events") }),
    "/view/ws/vcard": fsx("BEGIN:VCARD\nVERSION:3.0\nFN:${/ws/contact/name}\nTEL:${/ws/contact/phone}\nEMAIL:${/ws/contact/email}\nEND:VCARD"),
  };
  u.widget = [{ label: "Open tasks", value: "/view/ws/open" }, { label: "People", value: "/view/ws/people" }];
  u.triggers = { events: ["workspace-shared.tasks"] };

  const A = u.actions;
  const go = (screen: string) => [{ op: "go", screen }];
  A.ws_open = ["tasks", "cal", "people", "money", "share"].map((n) => ({ op: "if", when: F("eq", { a: ev("to"), b: `ws_${n}` }), then: go(`ws_${n}`) }));
  // tasks: one place to add, finish, move and count
  A.ws_task_add = [
    { op: "append", path: "/tasks", top: true, item: { title: P("/ws/t/title"), stage: "Todo", owner: P("/ws/t/owner"), due: P("/ws/t/due"), priority: "Medium", points: 1 } },
    { op: "add", path: "/ws/t/title", value: "" }, { op: "toast", message: "Task added" },
  ];
  A.ws_task_done = [{ op: "merge", path: "/tasks", id: ev("id"), with: { stage: "Done" } }, { op: "toast", message: "Done" }];
  A.ws_task_del = [{ op: "remove-item", path: "/tasks", id: ev("id") }];
  A.ws_task_edit = [{ op: "toast", message: "Drag the card to change its column" }];
  A.ws_task_up = [{ op: "reorder", path: "/tasks", id: ev("id"), by: -1 }];
  A.ws_task_count = [
    { op: "native", name: "tool", args: { id: "data.group", input: { rows: P("/tasks"), by: "owner", op: "sum", field: "points" } }, into: "/ws/tmp" },
    { op: "toast", message: "Points counted" },
  ];
  // calendar: add, put on the phone calendar, read it back, share and read .ics
  A.ws_event_add = [
    { op: "append", path: "/events", top: true, item: { title: P("/ws/e/title"), date: P("/ws/e/date"), time: P("/ws/e/time"), mins: 60, place: P("/ws/e/place"), notes: "" } },
    { op: "add", path: "/ws/e/title", value: "" }, { op: "toast", message: "Event added" },
  ];
  A.ws_event_phone = [{ op: "native", name: "addEvent", args: { title: ev("title"), at: F("concat", { values: [ev("date"), "T", ev("time")] }), minutes: ev("mins"), place: ev("place") } }];
  A.ws_event_read = [{ op: "native", name: "events", args: { days: 14, back: 0 }, into: "/ws/found" }, { op: "toast", message: "Phone calendar read" }];
  A.ws_event_dir = [{ op: "native", name: "navigate", args: { place: ev("place") } }];
  A.ws_event_del = [{ op: "remove-item", path: "/events", id: ev("id") }];
  A.ws_ics_out = [{ op: "native", name: "shareFile", args: { name: "workspace.ics", text: P("/view/ws/ics"), mime: "text/calendar" } }];
  A.ws_ics_in = [
    { op: "native", name: "pickFile", args: { text: true }, into: "/ws/picked" },
    { op: "if", when: F("isEmpty", { value: P("/ws/picked/text") }), then: [{ op: "toast", message: "No file picked" }], else: [{ op: "add", path: "/ws/tmp", value: F("readIcs", { text: P("/ws/picked/text") }) }, { op: "toast", message: "Calendar file read" }] },
  ];
  // people
  A.ws_person_pick = [
    { op: "native", name: "pickContact", into: "/ws/contact" },
    { op: "if", when: F("isEmpty", { value: P("/ws/contact/name") }), then: [{ op: "toast", message: "No contact picked" }], else: [{ op: "append", path: "/people", top: true, item: { name: P("/ws/contact/name"), phone: P("/ws/contact/phone"), email: P("/ws/contact/email"), company: "", notes: "" } }] },
  ];
  A.ws_person_show = [{ op: "merge", path: "/ws", with: { contact: { name: ev("name"), phone: ev("phone"), email: ev("email") } } }];
  A.ws_person_call = [{ op: "native", name: "call", args: { number: ev("phone") } }];
  A.ws_person_mail = [{ op: "native", name: "email", args: { to: ev("email"), subject: "Hello" } }];
  A.ws_person_del = [{ op: "remove-item", path: "/people", id: ev("id") }];
  // money
  A.ws_money_add = [
    { op: "append", path: "/ledger", top: true, item: { name: P("/ws/m/name"), amount: P("/ws/m/amount"), kind: F("first", { value: P("/ws/m/kind") }), cat: P("/ws/m/cat"), date: F("today") } },
    { op: "add", path: "/ws/m/name", value: "" }, { op: "toast", message: "Entry added" },
  ];
  A.ws_money_del = [{ op: "remove-item", path: "/ledger", id: ev("id") }];
  A.ws_money_script = [{ op: "native", name: "tool", args: { id: "data.stats", input: { rows: P("/ledger"), field: "amount" } }, into: "/ws/tmp" }, { op: "toast", message: "Totals worked out" }];
  // share, import, export
  A.ws_copy = [{ op: "native", name: "clipboard", args: P("/ws/doc") }, { op: "toast", message: "Copied" }];
  A.ws_paste = [{ op: "native", name: "paste", into: "/ws/doc" }];
  A.ws_pdf = [{ op: "native", name: "pdf", args: { title: "Workspace summary", text: fsx("Open tasks: ${/view/ws/open}\nNet money: ${/view/ws/net}\n\n${/ws/doc}") } }];
  A.ws_mail = [{ op: "native", name: "email", args: { subject: "Workspace summary", body: P("/ws/doc") } }];
  A.ws_dictate = [{ op: "native", name: "dictate", into: "/ws/heard" }, { op: "add", path: "/ws/doc", value: F("concat", { values: [P("/ws/doc"), " ", P("/ws/heard")] }) }];
  A.ws_files = [{ op: "native", name: "folder", args: { path: "" }, into: "/ws/files" }];
  A.ws_drop = [{ op: "native", name: "dropFile", args: { uri: P("/ws/picked/uri") } }];
  A.ws_toggle_edit = [{ op: "toggle", path: "/ws/edit" }];

  const back = (id: string, title: string, kids: string[], ...parts: (J[] | J)[]) => putSurface(app, screen(id, title, kids, ...parts));
  back("ws_tasks", "Tasks", ["tb", "ta", "tr", "tc", "tn"],
    [{ id: "tb", component: "Board", data: P("/tasks"), columns: P("/columns"), field: "stage", titleKey: "title", labels: ["priority"], assignee: "owner", due: "due", open: cb("ws_task_edit"), "@accessibility": { label: "Task board: drag a card to another column" } }],
    col("ta", ["ta_t", "ta_o", "ta_d", "ta_b"]), field("ta_t", "New task", "/ws/t/title", "shortText"), field("ta_o", "Owner", "/ws/t/owner"), field("ta_d", "Due (YYYY-MM-DD)", "/ws/t/due"), btn("ta_b", "Add", "ws_task_add", { variant: "primary" }),
    list("tr", "/tasks", "tr_r"), row("tr_r", ["tr_n", "tr_d", "tr_u", "tr_x"]), text("tr_n", P("title"), { weight: 1 }), rowBtn("tr_d", "Done", "ws_task_done"), rowBtn("tr_u", "Up", "ws_task_up"), rowBtn("tr_x", "Remove", "ws_task_del"),
    [{ id: "tc", component: "Chart", title: "Tasks by stage", data: P("/view/ws/byStage") }], btn("tn", "Count points by owner", "ws_task_count"));
  back("ws_cal", "Calendar", ["csp", "cg", "ca", "cl", "cp", "cf", "cx"],
    [{ id: "csp", component: "ChoicePicker", label: "Show", displayStyle: "chips", variant: "mutuallyExclusive", value: P("/ws/span"), options: [["1", "Day"], ["3", "3 days"], ["7", "Week"]].map(([value, label]) => ({ label, value })) }],
    [{ id: "cg", component: "TimeGrid", days: F("first", { value: P("/ws/span") }), data: P("/events"), dateKey: "date", timeKey: "time", startHour: 7, endHour: 21, "@accessibility": { label: "Calendar" } }],
    col("ca", ["ca_t", "ca_d", "ca_h", "ca_b"]), field("ca_t", "Title", "/ws/e/title", "shortText"), field("ca_d", "Date (YYYY-MM-DD)", "/ws/e/date"), field("ca_h", "Time", "/ws/e/time"), btn("ca_b", "Add", "ws_event_add", { variant: "primary" }),
    list("cl", "/events", "cl_r"), row("cl_r", ["cl_n", "cl_p", "cl_g", "cl_x"]), text("cl_n", P("title"), { weight: 1 }), rowBtn("cl_p", "To my calendar", "ws_event_phone"), rowBtn("cl_g", "Directions", "ws_event_dir"), rowBtn("cl_x", "Remove", "ws_event_del"),
    row("cp", ["cp_r", "cp_o", "cp_i"]), btn("cp_r", "Read phone calendar", "ws_event_read"), btn("cp_o", "Share .ics", "ws_ics_out"), btn("cp_i", "Read .ics file", "ws_ics_in"),
    hdr("cf", "On the phone calendar"), list("cx", "/ws/found", "cx_r"), text("cx_r", P("title")));
  back("ws_people", "People", ["pl", "pb", "pq", "pqt"],
    list("pl", "/people", "pl_r"), col("pl_r", ["pl_n", "pl_k"]), text("pl_n", P("name")), row("pl_k", ["pl_s", "pl_c", "pl_m", "pl_x"]), rowBtn("pl_s", "Card", "ws_person_show"), rowBtn("pl_c", "Call", "ws_person_call"), rowBtn("pl_m", "Email", "ws_person_mail"), rowBtn("pl_x", "Remove", "ws_person_del"),
    btn("pb", "Add from my contacts", "ws_person_pick", { variant: "primary" }), [{ id: "pq", component: "QR", value: P("/view/ws/vcard"), size: 160 }], hdr("pqt", "Show a card and scan it to add the person"));
  back("ws_money", "Money", ["mr", "mc", "ma", "ml", "ms"],
    row("mr", ["mr_i", "mr_o", "mr_n"]), ...[["mr_i", "In", "in"], ["mr_o", "Out", "out"], ["mr_n", "Net", "net"]].map(([id, label, k]) => [{ id, component: "Stat", label, value: P(`/view/ws/${k}`), currency: "auto" }]),
    [{ id: "mc", component: "Chart", title: "Spending by category", data: P("/view/ws/byCat") }],
    col("ma", ["ma_n", "ma_a", "ma_b"]), field("ma_n", "What", "/ws/m/name", "shortText"), field("ma_a", "Amount", "/ws/m/amount", "number"), btn("ma_b", "Add", "ws_money_add", { variant: "primary" }),
    list("ml", "/ledger", "ml_r"), row("ml_r", ["ml_n", "ml_a", "ml_x"]), text("ml_n", P("name"), { weight: 1 }), text("ml_a", fsx("${amount}")), rowBtn("ml_x", "Remove", "ws_money_del"), btn("ms", "Work out totals", "ws_money_script"));
  back("ws_share", "Share and import", ["sd", "sr", "sf", "sm", "se", "sfl", "sl"],
    [{ id: "sd", component: "RichText", label: "Summary page", value: P("/ws/doc") }],
    row("sr", ["sr_c", "sr_p", "sr_d", "sr_pdf"]), btn("sr_c", "Copy", "ws_copy"), btn("sr_p", "Paste", "ws_paste"), btn("sr_d", "Dictate", "ws_dictate"), btn("sr_pdf", "PDF", "ws_pdf"),
    row("sf", ["sf_m", "sf_i", "sf_o"]), btn("sf_m", "Email", "ws_mail"), btn("sf_i", "Read a file", "ws_ics_in"), btn("sf_o", "Share calendar", "ws_ics_out"),
    [{ id: "sm", component: "Modal", trigger: "sm_b", content: "sm_c" }], btn("sm_b", "Share by QR", "ws_toggle_edit"), [{ id: "sm_c", component: "QR", value: link("voice/open?app=workspace"), size: 180 }],
    [{ id: "se", component: "Embed", url: "https://utopia.dev/guide/workspace", height: 120 }], row("sfl", ["sfl_a", "sfl_b"]), btn("sfl_a", "My Utopia files", "ws_files"), btn("sfl_b", "Free the picked file", "ws_drop"), list("sl", "/ws/files", "sl_r"), text("sl_r", P("name")));
  return app;
}

/** The five small members over the same lists. */
export function workspaceFamily(ws: J): Record<string, J> {
  const base = (o: Partial<Parameters<typeof member>[1]> & { id: string; name: string; description: string; icon: string; surfaces: J[]; actions: Record<string, J[]>; lists: string[] }) =>
    member(ws, { category: "Tools", grants: [], rows: 6, extraLists: {}, ...o });
  const A = ws.utopia.actions, pick = (...ks: string[]) => Object.fromEntries(ks.map((k) => [k, A[k]]));
  const taskRow = flat(row("r", ["r_n", "r_d"]), text("r_n", P("title"), { weight: 1 }), rowBtn("r_d", "Done", "done"));
  const out: Record<string, J> = {};
  out["workspace-simple"] = base({
    id: "workspace-simple", name: "Workspace Simple", description: "Your open tasks on one screen. Type a task, tap Add.", icon: "check-circle-outline", lists: ["tasks"],
    surfaces: [surface("home", ["h", "t", "b", "l"], text("h", "# To do"), field("t", "New task", "/ws/t/title"), btn("b", "Add", "ws_task_add", { variant: "primary" }), list("l", "/tasks", "r"), taskRow)],
    actions: { ...pick("ws_task_add"), done: [{ op: "merge", path: "/tasks", id: ev("id"), with: { stage: "Done" } }] }, ui: { ws: { t: { title: "", owner: "", due: "" } } },
  });
  out["workspace-pro"] = base({
    id: "workspace-pro", name: "Workspace Pro", description: "Tabs for the board, the calendar, people and money, with charts and calendar files.", icon: "view-dashboard-variant-outline", lists: [...NEW],
    grants: ["share"], computed: { "/view/ws/byStage": ws.utopia.data.computed["/view/ws/byStage"], "/view/ws/byCat": ws.utopia.data.computed["/view/ws/byCat"], "/view/ws/notes": F("take", { list: F("sort", { list: P("/$apps/notes/pages"), by: "updated", desc: true }), n: 3 }),
    "/view/ws/people": F("length", { value: P("/people") }),
    "/view/ws/ics": ws.utopia.data.computed["/view/ws/ics"] }, shares: [...NEW],
    surfaces: [surface("home", ["tabs"], [{ id: "tabs", component: "Tabs", tabs: [{ title: "Board", child: "tb" }, { title: "Calendar", child: "tc" }, { title: "Money", child: "tm" }] }],
      [{ id: "tb", component: "Board", data: P("/tasks"), columns: P("/columns"), field: "stage", titleKey: "title" }],
      [{ id: "tc", component: "TimeGrid", data: P("/events"), dateKey: "date", timeKey: "time", startHour: 7, endHour: 21 }],
      col("tm", ["mc", "mi"]), [{ id: "mc", component: "Chart", title: "Spending by category", data: P("/view/ws/byCat") }], btn("mi", "Share calendar", "ws_ics_out"))],
    actions: pick("ws_ics_out"), extraSeed: { columns: COLUMNS },
  });
  out["workspace-ai"] = base({
    id: "workspace-ai", name: "Workspace Assistant", description: "Say what you need: it adds the task, the event or the expense.", icon: "creation", lists: ["tasks", "events", "ledger"], grants: ["ai"],
    ui: { ui: { q: "", parsed: {} } },
    surfaces: [surface("home", ["h", "q", "b"], text("h", "# What do you need?"), field("q", "e.g. task: send invites by Friday", "/ui/q", "longText"), btn("b", "Do it", "say", { variant: "primary" }))],
    actions: { say: [
      { op: "ask", prompt: fsx("Turn this into one JSON object with title and due (YYYY-MM-DD) and nothing else: ${/ui/q}"), into: "/ui/parsed", json: true },
      { op: "if", when: F("isEmpty", { value: P("/ui/parsed/title") }), then: [{ op: "toast", message: "I couldn't read a task in that" }], else: [{ op: "append", path: "/tasks", top: true, item: { title: P("/ui/parsed/title"), stage: "Todo", owner: "", due: P("/ui/parsed/due"), priority: "Medium", points: 1 } }, { op: "add", path: "/ui/q", value: "" }, { op: "toast", message: "Task added" }] },
    ] },
  });
  out["workspace-glance"] = base({
    id: "workspace-glance", name: "Workspace Glance", description: "Open tasks and the next event at a glance, on the home screen and the watch.", icon: "watch-variant", lists: ["tasks", "events"],
    computed: { "/view/ws/open": ws.utopia.data.computed["/view/ws/open"], "/view/next": F("first", { value: F("sort", { list: P("/events"), by: "date" }) }) },
    widget: [{ label: "Open tasks", value: "/view/ws/open" }],
    surfaces: [surface("home", ["h", "o", "n"], text("h", "# Today"), stat("o", "Open tasks", P("/view/ws/open")), text("n", fsx("Next: ${/view/next/title} at ${/view/next/time}"), { variant: "caption" }))],
    actions: {},
  });
  out["workspace-shared"] = base({
    id: "workspace-shared", name: "Workspace Together", description: "A shared task board for a team: invite them, everyone sees the same cards.", icon: "account-group-outline", lists: ["tasks"], shares: ["tasks"],
    surfaces: [surface("home", ["h", "b", "pp", "t", "ta", "i"], text("h", "# Team board"), [{ id: "b", component: "Board", data: P("/tasks"), columns: P("/columns"), field: "stage", titleKey: "title", assignee: "owner" }],
      [{ id: "pp", component: "Chart", title: "Tasks per person", data: P("/view/ws/byOwner") }],
      field("t", "New task", "/ws/t/title"), btn("ta", "Add task", "ws_task_add"), btn("i", "Invite the team", "invite", { variant: "primary" }))],
    computed: { "/view/ws/byOwner": F("groupCount", { list: P("/tasks"), field: "owner" }) },
    actions: { ...pick("ws_task_add"), invite: [{ op: "native", name: "invite" }] }, extraSeed: { columns: COLUMNS }, ui: { ws: { t: { title: "", owner: "", due: "" } } },
  });
  return out;
}
