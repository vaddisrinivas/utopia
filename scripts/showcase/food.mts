// Food showcase (L33a, ADR 0073): the workspace app gains micros, saved meals, daily totals by the data tools, a nutrition-label reader,
// barcode from a photo (tools through `uses`) and photo logging; five family members are small screens over the same lists.
import { F, P, annotate, btn, card, col, dataSchema, field, flat, iconBtn, list, member, notionList, putComponents, putSurface, row, screen, seedOf, stat, surface, text, uniq, type J } from "./kit.mts";

const fsx = (value: string) => F("formatString", { value });
const MICROS = ["fiber", "sodium", "sugar"] as const;
const MACROS = ["kcal", "protein", "carbs", "fat", ...MICROS] as const;
/** Micro-nutrients for a seed row: stable numbers from its calories. */
const micro = (r: J) => ({ fiber: Math.round(r.carbs / 6), sodium: Math.round(r.kcal * 1.1), sugar: Math.round(r.carbs / 4) });

/** Run a tool into /fx/tmp; `apply` runs only when it answered (an offline or failed tool leaves what is there). */
const tool = (id: string, input: J, apply: J[]): J[] => [
  { op: "native", name: "tool", args: { id, input }, into: "/fx/tmp" },
  { op: "if", when: F("isEmpty", { value: P("/fx/tmp") }), else: [{ op: "if", when: F("neq", { a: P("/fx/tmp/ok"), b: false }), then: apply }] },
];
/** The daily totals: one data.stats per nutrient over the rows of the day, merged into /fx/tot; calories by meal with data.group. */
const totals = (rows: string): J[] => [
  ...MACROS.flatMap((m) => tool("data.stats", { rows: P(rows), field: m }, [{ op: "merge", path: "/fx/tot", with: { [m]: F("round", { value: P("/fx/tmp/sum"), digits: 0 }) } }])),
  ...tool("data.group", { rows: P(rows), by: "slot", op: "sum", field: "kcal" }, [{ op: "add", path: "/fx/bySlot", value: P("/fx/tmp") }]),
];
const seedTotals = (rows: J[]) => ({
  tot: Object.fromEntries(MACROS.map((m) => [m, rows.reduce((a, r) => a + (Number(r[m]) || 0), 0)])),
  bySlot: [...new Set(rows.map((r) => r.slot))].map((slot) => ({ key: slot, value: rows.filter((r) => r.slot === slot).reduce((a, r) => a + r.kcal, 0), count: rows.filter((r) => r.slot === slot).length })),
});
/** The label's numbers from its text, one text.regex-extract per nutrient (JavaScript patterns; the first number found). */
const LABEL: [string, string][] = [["kcal", "[Cc]alories\\D{0,12}(\\d+)"], ["protein", "[Pp]rotein\\D{0,8}(\\d+(?:\\.\\d+)?)"], ["carbs", "[Cc]arbohydrate\\D{0,8}(\\d+(?:\\.\\d+)?)"], ["fat", "[Tt]otal [Ff]at\\D{0,8}(\\d+(?:\\.\\d+)?)"], ["fiber", "[Ff]ib(?:er|re)\\D{0,8}(\\d+(?:\\.\\d+)?)"], ["sodium", "[Ss]odium\\D{0,8}(\\d+(?:\\.\\d+)?)"], ["sugar", "[Ss]ugars?\\D{0,8}(\\d+(?:\\.\\d+)?)"]];
const labelSteps = (): J[] => [
  { op: "merge", path: "/fx/f", with: { name: "From label" } },
  ...LABEL.flatMap(([k, pattern]) => tool("text.regex-extract", { text: P("/fx/text"), pattern, group: 1 }, [{ op: "merge", path: "/fx/f", with: { [k]: F("round", { value: P("/fx/tmp/text"), digits: 1 }) } }])),
];
const SAVED = [
  { id: "sv1", name: "Usual breakfast", items: "Greek yogurt, oats, blueberries", kcal: 340, protein: 24, carbs: 44, fat: 7, fiber: 6, sodium: 90, sugar: 14 },
  { id: "sv2", name: "Chicken rice bowl", items: "Chicken, rice, broccoli, sesame", kcal: 560, protein: 42, carbs: 62, fat: 14, fiber: 5, sodium: 620, sugar: 4 },
  { id: "sv3", name: "Protein shake", items: "Whey, oat milk, banana", kcal: 260, protein: 30, carbs: 28, fat: 4, fiber: 2, sodium: 180, sugar: 12 },
];
const slotn = F("if", { condition: F("eq", { a: F("first", { value: P("/fx/slot") }), b: "Breakfast" }), then: 1, else: F("if", { condition: F("eq", { a: F("first", { value: P("/fx/slot") }), b: "Lunch" }), then: 2, else: F("if", { condition: F("eq", { a: F("first", { value: P("/fx/slot") }), b: "Dinner" }), then: 3, else: 4 }) }) });
/** A diary row from the fields `/$event/...` (a saved meal's) or a draft at `d`. */
const entry = (from: (k: string) => J, slot: J, slotNum: J): J => ({ date: F("today"), slot, slotn: slotNum, name: from("name"), kcal: from("kcal"), protein: from("protein"), carbs: from("carbs"), fat: from("fat"), fiber: from("fiber"), sodium: from("sodium"), sugar: from("sugar") });
const ev = (k: string) => P(`/$event/${k}`);
const dr = (k: string) => P(`/fx/f/${k}`);

export function augmentFood(app: J): J {
  const u = app.utopia, sch = dataSchema(app), dm = seedOf(app);
  for (const l of ["log", "foods"]) for (const m of MICROS) sch.properties[l].items.properties[m] = { type: "number" };
  for (const r of dm.log as J[]) Object.assign(r, micro(r));
  for (const r of dm.foods as J[]) Object.assign(r, micro(r));
  annotate(sch, "log", { name: "title", slot: "select", date: "date", kcal: "number", protein: "number", carbs: "number", fat: "number" });
  annotate(sch, "foods", { name: "title", per: "rich_text", kcal: "number" });
  annotate(sch, "meals", { name: "title", slot: "select", date: "date", kcal: "number" });
  sch.properties.saved = notionList({ name: ["string", "title"], items: ["string", "rich_text"], kcal: ["number", "number"], protein: ["number", "number"], carbs: ["number", "number"], fat: ["number", "number"], fiber: ["number", "number"], sodium: ["number", "number"], sugar: ["number", "number"] });
  u.data.shares = uniq([...(u.data.shares ?? []), "saved"]);
  u.data.uses = uniq([...(u.data.uses ?? []), "data.filter", "data.group", "data.stats", "text.regex-extract", "util.barcode-scan"]);
  u.permissions.grants = uniq([...u.permissions.grants]);
  const today = (dm.log as J[]).filter((r) => r.date === (dm.log as J[])[0].date);
  Object.assign(dm, { saved: SAVED, fx: { ...seedTotals(today), tmp: {}, slot: ["Lunch"], f: { name: "", kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 0, sugar: 0 }, img: "", text: "", bc: "", est: {} } });

  const A = u.actions;
  A.fx_totals = totals("/view/entries");
  A.fx_open = [{ op: "call", action: "fx_totals", args: {} }, { op: "go", screen: "fx_totals" }];
  // saved meals: one tap logs it, or save the form as a new one
  A.fx_saved = [{ op: "go", screen: "fx_saved" }];
  A.fx_log_saved = [{ op: "append", path: "/log", item: entry(ev, F("first", { value: P("/fx/slot") }), slotn) }, { op: "toast", message: "Logged" }];
  A.fx_save_meal = [
    { op: "if", when: F("isEmpty", { value: P("/fx/f/name") }), then: [{ op: "toast", message: "Name the meal first" }], else: [
      { op: "append", path: "/saved", item: { name: dr("name"), items: "", kcal: dr("kcal"), protein: dr("protein"), carbs: dr("carbs"), fat: dr("fat"), fiber: dr("fiber"), sodium: dr("sodium"), sugar: dr("sugar") } }, { op: "toast", message: "Saved meal added" }] },
  ];
  A.fx_drop_saved = [{ op: "remove-item", path: "/saved", id: ev("id") }];
  // nutrition label: photo → on-device text → numbers
  A.fx_label = [{ op: "go", screen: "fx_label" }];
  A.fx_label_read = [
    { op: "native", name: "pickImage", args: {}, into: "/fx/img" },
    { op: "if", when: F("isEmpty", { value: P("/fx/img") }), then: [{ op: "toast", message: "No photo picked" }], else: [
      { op: "native", name: "ocr", args: { uri: P("/fx/img") }, into: "/fx/text" },
      ...labelSteps(),
    ] },
  ];
  A.fx_log_form = [
    { op: "if", when: F("isEmpty", { value: P("/fx/f/name") }), then: [{ op: "toast", message: "Name the food first" }], else: [{ op: "append", path: "/log", item: entry(dr, F("first", { value: P("/fx/slot") }), slotn) }, { op: "toast", message: "Logged" }] },
  ];
  // barcode from a picture of it: tool util.barcode-scan, then the digits with text.regex-extract, then the same lookup as a live scan
  A.fx_barcode_photo = [
    { op: "native", name: "pickImage", args: {}, into: "/fx/img" },
    { op: "if", when: F("isEmpty", { value: P("/fx/img") }), then: [{ op: "toast", message: "No photo picked" }], else: [
      ...tool("util.barcode-scan", { images: [P("/fx/img")] }, [{ op: "add", path: "/fx/bc", value: P("/fx/tmp/text") }]),
      ...tool("text.regex-extract", { text: P("/fx/bc"), pattern: "(\\d{8,14})", group: 1 }, [
        { op: "add", path: "/ui/code", value: P("/fx/tmp/text") },
        { op: "native", name: "fetch", args: { url: fsx("https://world.openfoodfacts.org/api/v2/product/${/ui/code}.json?fields=product_name,brands,nutriments") }, into: "/ui/scanned" },
        { op: "go", screen: "log_add" }]),
    ] },
  ];
  A.fx_scan = [{ op: "call", action: "scan", args: {} }, { op: "go", screen: "log_add" }];
  // photo logging: take the picture, say what it is (or let the AI guess from the words), log it
  A.fx_photo = [{ op: "go", screen: "fx_photo" }];
  A.fx_photo_take = [{ op: "native", name: "pickImage", args: {}, into: "/fx/img" }, { op: "if", when: F("isEmpty", { value: P("/fx/img") }), then: [{ op: "toast", message: "No photo picked" }] }];
  A.fx_photo_est = [
    { op: "if", when: F("isEmpty", { value: P("/fx/f/name") }), then: [{ op: "toast", message: "Say what is on the plate first" }], else: [
      { op: "ask", prompt: fsx("Estimate one serving of: ${/fx/f/name}. Reply with one JSON object: kcal, protein, carbs, fat, fiber, sodium (mg), sugar. Numbers only."), into: "/fx/est", json: true },
      { op: "if", when: F("isEmpty", { value: P("/fx/est/kcal") }), then: [{ op: "toast", message: "No estimate came back" }], else: [{ op: "merge", path: "/fx/f", with: { kcal: P("/fx/est/kcal"), protein: P("/fx/est/protein"), carbs: P("/fx/est/carbs"), fat: P("/fx/est/fat"), fiber: P("/fx/est/fiber"), sodium: P("/fx/est/sodium"), sugar: P("/fx/est/sugar") } }] }] },
  ];
  u.actions = A;
  u.permissions.grants = uniq([...u.permissions.grants, "camera"]);

  const tabs = putComponents(app, "home", []).components.find((c: J) => c.id === "root");
  A.fx_hub = [{ op: "go", screen: "fx_hub" }];
  putComponents(app, "home", [...btn("fxt_open", "Open Fuel: totals, saved meals, barcode, label, photo", "fx_hub", { variant: "primary" }), ...col("t_fx", ["fxt_open"])]);
  putSurface(app, screen("fx_hub", "Fuel", ["fxt_r1", "fxt_r2", "fxt_r3"],
    btn("fxt_tot", "Daily totals", "fx_open", { variant: "primary" }), btn("fxt_sv", "Saved meals", "fx_saved"),
    btn("fxt_bc", "Scan barcode", "fx_scan"), btn("fxt_bp", "Barcode from photo", "fx_barcode_photo"),
    btn("fxt_lb", "Read a label", "fx_label"), btn("fxt_ph", "Log from a photo", "fx_photo"),
    row("fxt_r1", ["fxt_tot", "fxt_sv"]), row("fxt_r2", ["fxt_bc", "fxt_bp"]), row("fxt_r3", ["fxt_lb", "fxt_ph"]),
  ));
  if (!tabs.tabs.some((t: J) => t.child === "t_fx")) tabs.tabs.push({ title: "Fuel", child: "t_fx" });

  const macroStats = (p: string, from: string) => flat(
    row(`${p}_m`, [`${p}_k`, `${p}_p`, `${p}_c`, `${p}_f`]), stat(`${p}_k`, "kcal", P(`${from}/kcal`)), stat(`${p}_p`, "Protein g", P(`${from}/protein`)), stat(`${p}_c`, "Carbs g", P(`${from}/carbs`)), stat(`${p}_f`, "Fat g", P(`${from}/fat`)),
    row(`${p}_u`, [`${p}_fi`, `${p}_so`, `${p}_su`]), stat(`${p}_fi`, "Fibre g", P(`${from}/fiber`)), stat(`${p}_so`, "Sodium mg", P(`${from}/sodium`)), stat(`${p}_su`, "Sugar g", P(`${from}/sugar`)),
  );
  putSurface(app, screen("fx_totals", "Daily totals", ["tm", "tu", "tr", "tc", "tbh", "tbl", "trf"],
    macroStats("tt", "/fx/tot").map((c: J) => ({ ...c, id: c.id.replace(/^tt_m$/, "tm").replace(/^tt_u$/, "tu") })),
    [{ id: "tr", component: "Ring", value: P("/fx/tot/kcal"), max: P("/settings/kcal"), label: "kcal", size: 120 }],
    [{ id: "tplot", component: "Plot", variant: "bar", title: "kcal by meal", data: P("/fx/bySlot"), labelKey: "key", valueKey: "value" }], card("tc", "tplot"),
    text("tbh", "Meals", { variant: "caption" }), list("tbl", "/view/entries", "tb_r"), row("tb_r", ["tb_n", "tb_k"]), text("tb_n", P("name"), { weight: 1 }), text("tb_k", fsx("${kcal} kcal"), { variant: "caption" }),
    btn("trf", "Recount with data tools", "fx_totals"),
  ));
  putSurface(app, screen("fx_saved", "Saved meals", ["sl", "ss", "sf", "sn", "sa"],
    [{ id: "ss", component: "ChoicePicker", label: "Log as", displayStyle: "chips", variant: "mutuallyExclusive", value: P("/fx/slot"), options: ["Breakfast", "Lunch", "Dinner", "Snack"].map((o) => ({ label: o, value: o })) }],
    list("sl", "/saved", "sl_r", { weight: 1 }), row("sl_r", ["sl_c", "sl_go", "sl_x"]), col("sl_c", ["sl_n", "sl_m"], { weight: 1 }), text("sl_n", P("name")), text("sl_m", fsx("${kcal} kcal · ${protein}P ${carbs}C ${fat}F"), { variant: "caption" }),
    btn("sl_go", "Log", "fx_log_saved", { variant: "primary" }, Object.fromEntries(["name", ...MACROS].map((k) => [k, P(k)]))),
    [{ id: "sl_x", component: "Button", child: "sl_x_i", action: { event: { name: "fx_drop_saved", context: { id: P("id") } } }, variant: "borderless", "@accessibility": { label: "Remove saved meal" } }, { id: "sl_x_i", component: "Icon", name: "delete" }],
    field("sf", "Name a new saved meal", "/fx/f/name"), field("sn", "kcal", "/fx/f/kcal", "number"), btn("sa", "Save meal", "fx_save_meal"),
  ));
  const formFields = (p: string) => flat(
    field(`${p}_n`, "Food", "/fx/f/name"), field(`${p}_k`, "kcal", "/fx/f/kcal", "number", { weight: 1 }), field(`${p}_p`, "Protein g", "/fx/f/protein", "number", { weight: 1 }), field(`${p}_c`, "Carbs g", "/fx/f/carbs", "number", { weight: 1 }), field(`${p}_f`, "Fat g", "/fx/f/fat", "number", { weight: 1 }),
    row(`${p}_r1`, [`${p}_k`, `${p}_p`, `${p}_c`, `${p}_f`]), field(`${p}_fi`, "Fibre g", "/fx/f/fiber", "number", { weight: 1 }), field(`${p}_so`, "Sodium mg", "/fx/f/sodium", "number", { weight: 1 }), field(`${p}_su`, "Sugar g", "/fx/f/sugar", "number", { weight: 1 }),
    row(`${p}_r2`, [`${p}_fi`, `${p}_so`, `${p}_su`]),
  );
  putSurface(app, screen("fx_label", "Nutrition label", ["lh", "lb", "li", ...["n", "r1", "r2"].map((k) => `lf_${k}`), "ll", "ls"],
    text("lh", "Photograph the label; the numbers are read on this device. Check them, then log.", { variant: "caption" }), btn("lb", "Take or pick a photo", "fx_label_read", { variant: "primary" }),
    [{ id: "li", component: "Image", url: P("/fx/img"), description: "Label photo", variant: "feature", visible: F("not", { value: F("isEmpty", { value: P("/fx/img") }) }) }],
    formFields("lf"), btn("ll", "Log it", "fx_log_form", { variant: "primary" }), btn("ls", "Save as a saved meal", "fx_save_meal"),
  ));
  putSurface(app, screen("fx_photo", "Log from a photo", ["ph", "pb", "pi", ...["n", "r1", "r2"].map((k) => `pf_${k}`), "pe", "pl"],
    text("ph", "Take a picture of the plate, say what it is, and estimate or type the numbers.", { variant: "caption" }), btn("pb", "Take a photo", "fx_photo_take", { variant: "primary" }),
    [{ id: "pi", component: "Image", url: P("/fx/img"), description: "Meal photo", variant: "feature", visible: F("not", { value: F("isEmpty", { value: P("/fx/img") }) }) }],
    formFields("pf"), btn("pe", "Estimate with AI", "fx_photo_est"), btn("pl", "Log it", "fx_log_form", { variant: "primary" }),
  ));
  void iconBtn;
  return app;
}

// ---- family members -------------------------------------------------------------------------------------------------------------------

const SLOT = ["Breakfast", "Lunch", "Dinner", "Snack"];
const slotPicker = (id: string) => [{ id, component: "ChoicePicker", label: "Log as", displayStyle: "chips", variant: "mutuallyExclusive", value: P("/fx/slot"), options: SLOT.map((o) => ({ label: o, value: o })) }];
const logRow = (p: string) => flat(row(p, [`${p}_a`, `${p}_b`]), text(`${p}_a`, P("name"), { weight: 1, maxLines: 1 }), text(`${p}_b`, fsx("${kcal} kcal"), { variant: "caption" }));
const savedRow = (p: string) => flat(row(p, [`${p}_c`, `${p}_go`]), col(`${p}_c`, [`${p}_n`, `${p}_m`], { weight: 1 }), text(`${p}_n`, P("name")), text(`${p}_m`, fsx("${kcal} kcal · ${protein}P ${carbs}C ${fat}F"), { variant: "caption" }),
  btn(`${p}_go`, "Log", "log_saved", { variant: "primary" }, Object.fromEntries(["name", ...MACROS].map((k) => [k, P(k)]))));
const logSaved = (): J[] => [{ op: "append", path: "/log", item: entry(ev, F("first", { value: P("/fx/slot") }), slotn) }, { op: "toast", message: "Logged" }];
const eatenComputed = { "/view/today": F("filter", { list: P("/log"), where: { date: F("today") } }), "/view/eaten": F("sum", { list: F("filter", { list: P("/log"), where: { date: F("today") } }), field: "kcal" }) };

export function foodFamily(base: J): Record<string, J> {
  const out: Record<string, J> = {}, log = seedOf(base).log as J[], day = log.filter((r) => r.date === log[0].date), seed = seedTotals(day);
  const settings = { kcal: 2000, protein: 120, carbs: 230, fat: 65 };
  const fx = { ...seed, tmp: {}, slot: ["Lunch"], f: { name: "", kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 0, sugar: 0 }, img: "", text: "", bc: "", est: {} };

  out["food-simple"] = member(base, {
    id: "food-simple", name: "Food Simple", description: "How much you have eaten today, and one tap to log what you eat often.", icon: "food-apple-outline", category: "Food",
    lists: ["log", "saved"], grants: [], rows: 10, settings, ui: { fx }, computed: eatenComputed,
    surfaces: [surface("home", ["h", "ring", "sl_h", "ss", "sl", "tl_h", "tl"],
      text("h", "# Today"), [{ id: "ring", component: "Ring", value: P("/view/eaten"), max: P("/settings/kcal"), label: "kcal", size: 120 }],
      text("sl_h", "Saved meals", { variant: "caption" }), slotPicker("ss"), list("sl", "/saved", "sv_r"), savedRow("sv_r"),
      text("tl_h", "Today", { variant: "caption" }), list("tl", "/view/today", "lg_r", { weight: 1 }), logRow("lg_r"))],
    actions: { log_saved: logSaved() },
  });

  const proTabs = [{ title: "Today", child: "t_day" }, { title: "Add", child: "t_add" }, { title: "Saved", child: "t_sv" }];
  out["food-pro"] = member(base, {
    id: "food-pro", name: "Food Pro", description: "Macros and micros with daily totals from the data tools, barcode, photo and label logging, saved meals.", icon: "nutrition", category: "Food",
    lists: ["log", "foods", "saved"], grants: ["camera", "web"], hosts: ["world.openfoodfacts.org"], rows: 14, settings, ui: { fx, ui: { code: "", scanned: {} } },
    uses: ["data.filter", "data.group", "data.stats", "text.regex-extract", "util.barcode-scan"], computed: eatenComputed,
    surfaces: [surface("home", ["tabs"], [{ id: "tabs", component: "Tabs", tabs: proTabs }],
      col("t_day", ["tt_r", "tt_m", "tt_u", "tt_plot", "tt_re", "tt_l"]), [{ id: "tt_r", component: "Ring", value: P("/fx/tot/kcal"), max: P("/settings/kcal"), label: "kcal", size: 120 }],
      row("tt_m", ["tt_k", "tt_p", "tt_c", "tt_f"]), stat("tt_k", "kcal", P("/fx/tot/kcal")), stat("tt_p", "Protein g", P("/fx/tot/protein")), stat("tt_c", "Carbs g", P("/fx/tot/carbs")), stat("tt_f", "Fat g", P("/fx/tot/fat")),
      row("tt_u", ["tt_fi", "tt_so", "tt_su"]), stat("tt_fi", "Fibre g", P("/fx/tot/fiber")), stat("tt_so", "Sodium mg", P("/fx/tot/sodium")), stat("tt_su", "Sugar g", P("/fx/tot/sugar")),
      [{ id: "tt_p0", component: "Plot", variant: "bar", title: "kcal by meal", data: P("/fx/bySlot"), labelKey: "key", valueKey: "value" }], card("tt_plot", "tt_p0"),
      btn("tt_re", "Recount with data tools", "totals"), list("tt_l", "/view/today", "lg_r", { weight: 1 }), logRow("lg_r"),
      col("t_add", ["ad_n", "ad_r1", "ad_r2", "ad_go", "ad_sc", "ad_bp", "ad_lb"]), field("ad_n", "Food", "/fx/f/name"), field("ad_k", "kcal", "/fx/f/kcal", "number", { weight: 1 }), field("ad_p", "Protein g", "/fx/f/protein", "number", { weight: 1 }), field("ad_c", "Carbs g", "/fx/f/carbs", "number", { weight: 1 }), field("ad_f", "Fat g", "/fx/f/fat", "number", { weight: 1 }),
      row("ad_r1", ["ad_k", "ad_p", "ad_c", "ad_f"]), field("ad_fi", "Fibre g", "/fx/f/fiber", "number", { weight: 1 }), field("ad_so", "Sodium mg", "/fx/f/sodium", "number", { weight: 1 }), field("ad_su", "Sugar g", "/fx/f/sugar", "number", { weight: 1 }), row("ad_r2", ["ad_fi", "ad_so", "ad_su"]),
      btn("ad_go", "Log it", "log_form", { variant: "primary" }), btn("ad_sc", "Scan a barcode", "scan"), btn("ad_bp", "Barcode from a photo", "barcode_photo"), btn("ad_lb", "Read a nutrition label", "label"),
      col("t_sv", ["sv_s", "sv_l"]), slotPicker("sv_s"), list("sv_l", "/saved", "sv_r", { weight: 1 }), savedRow("sv_r"))],
    actions: {
      totals: totals("/view/today"), log_saved: logSaved(),
      log_form: [{ op: "if", when: F("isEmpty", { value: P("/fx/f/name") }), then: [{ op: "toast", message: "Name the food first" }], else: [{ op: "append", path: "/log", item: entry(dr, F("first", { value: P("/fx/slot") }), slotn) }, { op: "toast", message: "Logged" }] }],
      scan: [{ op: "native", name: "scan", into: "/ui/code" }, { op: "if", when: F("isEmpty", { value: P("/ui/code") }), then: [{ op: "toast", message: "No barcode read" }], else: [{ op: "call", action: "lookup", args: {} }] }],
      lookup: [{ op: "native", name: "fetch", args: { url: fsx("https://world.openfoodfacts.org/api/v2/product/${/ui/code}.json?fields=product_name,brands,nutriments") }, into: "/ui/scanned" }, { op: "merge", path: "/fx/f", with: { name: P("/ui/scanned/product/product_name"), kcal: P("/ui/scanned/product/nutriments/energy-kcal_100g") } }],
      barcode_photo: [
        { op: "native", name: "pickImage", args: {}, into: "/fx/img" },
        { op: "if", when: F("isEmpty", { value: P("/fx/img") }), then: [{ op: "toast", message: "No photo picked" }], else: [
          ...tool("util.barcode-scan", { images: [P("/fx/img")] }, [{ op: "add", path: "/fx/bc", value: P("/fx/tmp/text") }]),
          ...tool("text.regex-extract", { text: P("/fx/bc"), pattern: "(\\d{8,14})", group: 1 }, [{ op: "add", path: "/ui/code", value: P("/fx/tmp/text") }, { op: "call", action: "lookup", args: {} }])] },
      ],
      label: [
        { op: "native", name: "pickImage", args: {}, into: "/fx/img" },
        { op: "if", when: F("isEmpty", { value: P("/fx/img") }), then: [{ op: "toast", message: "No photo picked" }], else: [
          { op: "native", name: "ocr", args: { uri: P("/fx/img") }, into: "/fx/text" },
          ...labelSteps()] },
      ],
    },
  });

  out["food-ai"] = member(base, {
    id: "food-ai", name: "Food Assistant", description: "Say or snap what you ate; it logs the calories and macros. Ask what to eat next.", icon: "creation", category: "Food",
    lists: ["log", "saved"], grants: ["ai", "camera"], rows: 10, settings, ui: { fx: { ...fx, q: "", answer: "", parsed: {} } }, computed: eatenComputed,
    surfaces: [surface("home", ["h", "q", "row", "ans", "sm", "tl"],
      text("h", "# What did you eat?"), field("q", "e.g. two eggs on toast with butter", "/fx/q", "longText"), row("row", ["b_log", "b_ask", "b_photo"]),
      btn("b_log", "Log it", "say", { variant: "primary" }), btn("b_ask", "What next?", "ask"), btn("b_photo", "Photo", "photo"),
      text("ans", P("/fx/answer")), text("sm", fsx("${/view/eaten} of ${/settings/kcal} kcal today"), { variant: "caption" }), list("tl", "/view/today", "lg_r", { weight: 1 }), logRow("lg_r"))],
    actions: {
      say: [
        { op: "ask", prompt: fsx("Turn this meal into one JSON object with name, kcal, protein, carbs, fat, fiber, sodium (mg), sugar and nothing else: ${/fx/q}"), into: "/fx/parsed", json: true },
        { op: "if", when: F("isEmpty", { value: P("/fx/parsed/kcal") }), then: [{ op: "toast", message: "I couldn't read a meal in that" }], else: [
          { op: "append", path: "/log", item: entry((k) => P(`/fx/parsed/${k}`), F("first", { value: P("/fx/slot") }), slotn) }, { op: "add", path: "/fx/q", value: "" }, { op: "toast", message: "Logged" }] },
      ],
      ask: [{ op: "ask", prompt: fsx("I have eaten ${/view/eaten} of ${/settings/kcal} kcal today. In two sentences, suggest what to eat next: ${/fx/q}"), into: "/fx/answer" }],
      photo: [{ op: "native", name: "pickImage", args: {}, into: "/fx/img" }, { op: "if", when: F("isEmpty", { value: P("/fx/img") }), then: [{ op: "toast", message: "No photo picked" }], else: [{ op: "toast", message: "Now say what is on the plate and tap Log it" }] }],
    },
  });
  out["food-ai"].messages[0].createSurface.dataModel.fx.slot = ["Lunch"];

  out["food-glance"] = member(base, {
    id: "food-glance", name: "Food Glance", description: "Calories left today on the home screen and the watch; saved meals one tap away.", icon: "watch-variant", category: "Food",
    lists: ["log", "saved"], grants: [], rows: 10, settings, ui: { fx },
    computed: { ...eatenComputed, "/view/left": F("sub", { a: P("/settings/kcal"), b: P("/view/eaten") }) },
    widget: [{ label: "Eaten", value: "/view/eaten", of: "/settings/kcal" }, { label: "Left", value: "/view/left" }],
    surfaces: [surface("home", ["g_r", "g_p", "g_s", "g_d", "sl"],
      [{ id: "g_r", component: "Ring", value: P("/view/eaten"), max: P("/settings/kcal"), label: "kcal", size: 120 }], [{ id: "g_p", component: "Progress", value: P("/view/eaten"), max: P("/settings/kcal") }],
      text("g_s", fsx("${/view/left} kcal left"), { variant: "caption" }), [{ id: "g_d", component: "Divider" }], list("sl", "/saved", "sv_r", { weight: 1 }), savedRow("sv_r"))],
    actions: { log_saved: logSaved() },
  });

  out["food-shared"] = member(base, {
    id: "food-shared", name: "Food Together", description: "A household's saved meals and diary: invite people, anyone can log a shared meal.", icon: "account-group-outline", category: "Food",
    lists: ["log", "saved"], grants: [], shares: ["saved", "log"], rows: 10, settings, ui: { fx },
    computed: eatenComputed,
    surfaces: [surface("home", ["h", "inv", "ss", "sl", "tl_h", "tl"],
      text("h", "# Our meals"), btn("inv", "Invite the household", "invite", { variant: "primary" }), slotPicker("ss"), list("sl", "/saved", "sv_r"), savedRow("sv_r"),
      text("tl_h", "Logged today", { variant: "caption" }), list("tl", "/view/today", "lg_r", { weight: 1 }), logRow("lg_r"))],
    actions: { invite: [{ op: "native", name: "invite" }], log_saved: logSaved() },
  });
  return out;
}
